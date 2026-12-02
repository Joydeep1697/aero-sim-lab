"""Full-aircraft 3D CFD with OpenFOAM, driven from the Aero Design Studio.

    python cfd/aircraft3d.py my-plane.cfd.json            # write the case only
    python cfd/aircraft3d.py my-plane.cfd.json --run      # mesh + solve + post-process
    python cfd/aircraft3d.py my-plane.cfd.json --run --level medium --np 4

The studio's "Export 3D CFD case" button writes the .cfd.json file: a watertight
half-model surface (STL, metres) plus the flight condition (speed, angle of attack,
air density and viscosity at altitude, reference area/chord/span, CG).

Pipeline (same steps an ANSYS Fluent user follows, with open-source tools):
  1. blockMesh             background hexahedral box around the half model
  2. surfaceFeatureExtract sharp edges (trailing edges, wing tips) for snapping
  3. snappyHexMesh         castellate, refine near the surface and in the wake box,
                           snap to the geometry (optionally add prism layers)
  4. checkMesh             quality report
  5. simpleFoam            steady incompressible RANS, k-omega SST, wall functions,
                           symmetry plane at y = 0, free-stream far field
  6. post-processing       force coefficients (CL, CD, Cm), convergence history and
                           the surface pressure coefficient Cp sampled on the aircraft

Outputs in the case folder: results.json (import it into the studio to paint the
CFD pressure field on the 3D model), report.md and convergence.png.

Notes on fidelity
  * Incompressible: fine for take-off/landing and below about Mach 0.5. At transonic
    cruise the solution misses shock waves; compare trends, not absolute drag.
  * Wall functions (y+ 30-300 target) keep the cell count laptop-sized; the "fine"
    level adds prism layers. Expect CL within ~5-10 % and CD within ~15-25 % of
    wind-tunnel data on the medium level for attached flow.
  * Engines and nacelles are not modelled in the exported surface.

Requires OpenFOAM v2206+ (openfoam.com) sourced in the shell; see README.md.
"""
from __future__ import annotations

import argparse
import json
import math
import re
import shutil
import subprocess
import sys
from pathlib import Path

HEADER = """FoamFile
{{
    version     2.0;
    format      ascii;
    class       {cls};
    object      {obj};
}}
"""

LEVELS = {   # surface refinement (min max), wake/near-body box level, prism layers
    "coarse": dict(surf=(4, 5), box=3, layers=0, base=4.0),
    "medium": dict(surf=(5, 6), box=4, layers=0, base=4.0),
    "fine":   dict(surf=(6, 7), box=5, layers=3, base=4.0),
}


def w(path: Path, cls: str, body: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(HEADER.format(cls=cls, obj=path.name) + "\n" + body.strip() + "\n")


def stl_bounds(stl: str):
    xs, ys, zs = [], [], []
    for m in re.finditer(r"vertex\s+(\S+)\s+(\S+)\s+(\S+)", stl):
        xs.append(float(m.group(1))); ys.append(float(m.group(2))); zs.append(float(m.group(3)))
    return (min(xs), max(xs)), (min(ys), max(ys)), (min(zs), max(zs))


def write_case(cfg: dict, case: Path, level: str, iters: int, nproc: int) -> dict:
    L = LEVELS[level]
    if case.exists():
        shutil.rmtree(case)
    (case / "constant" / "triSurface").mkdir(parents=True)
    (case / "constant" / "triSurface" / "aircraft.stl").write_text(cfg["stl"])
    (bx0, bx1), (by0, by1), (bz0, bz1) = stl_bounds(cfg["stl"])
    span = max(bx1 - bx0, by1, bz1 - bz0)
    R = 1.0 * max(span, 2 * by1)                       # far-field scale
    x0, x1 = bx0 - 2.0 * R, bx1 + 4.0 * R
    y1 = by1 + 2.5 * R
    zc = 0.5 * (bz0 + bz1)
    z0, z1 = zc - 3.0 * R, zc + 3.0 * R
    h = R / L["base"]                                  # background cell size
    nx, ny, nz = (max(4, round((x1 - x0) / h)), max(4, round(y1 / h)), max(4, round((z1 - z0) / h)))

    U, a = cfg["U"], math.radians(cfg["alpha_deg"])
    Ux, Uz = U * math.cos(a), U * math.sin(a)
    nu = float(cfg["nu"])
    k_inf = 1.5 * (U * 0.001) ** 2                     # 0.1 % free-stream turbulence
    om_inf = k_inf / nu                                # eddy viscosity ratio 1

    w(case / "system" / "blockMeshDict", "dictionary", f"""
scale 1;
vertices
(
    ({x0} 0 {z0}) ({x1} 0 {z0}) ({x1} {y1} {z0}) ({x0} {y1} {z0})
    ({x0} 0 {z1}) ({x1} 0 {z1}) ({x1} {y1} {z1}) ({x0} {y1} {z1})
);
blocks ( hex (0 1 2 3 4 5 6 7) ({nx} {ny} {nz}) simpleGrading (1 1 1) );
edges ();
boundary
(
    farfield {{ type patch; faces ( (0 4 7 3) (2 6 5 1) (3 7 6 2) (0 3 2 1) (4 5 6 7) ); }}
    symmetry {{ type symmetryPlane; faces ( (1 5 4 0) ); }}
);
""")
    w(case / "system" / "surfaceFeatureExtractDict", "dictionary", """
aircraft.stl
{
    extractionMethod    extractFromSurface;
    includedAngle       150;
    writeObj            no;
}
""")
    pad = 0.15 * span
    layers = L["layers"]
    w(case / "system" / "snappyHexMeshDict", "dictionary", f"""
castellatedMesh true;
snap            true;
addLayers       {'true' if layers else 'false'};

geometry
{{
    aircraft.stl {{ type triSurfaceMesh; name aircraft; }}
    nearBody
    {{
        type searchableBox;
        min ({bx0 - pad} 0 {bz0 - pad});
        max ({bx1 + 1.5 * (bx1 - bx0)} {by1 + pad} {bz1 + pad});
    }}
}}

castellatedMeshControls
{{
    maxLocalCells       2000000;
    maxGlobalCells      8000000;
    minRefinementCells  10;
    maxLoadUnbalance    0.10;
    nCellsBetweenLevels 3;
    features ( {{ file "aircraft.eMesh"; level {L['surf'][1]}; }} );
    refinementSurfaces {{ aircraft {{ level ({L['surf'][0]} {L['surf'][1]}); patchInfo {{ type wall; }} }} }}
    resolveFeatureAngle 30;
    refinementRegions {{ nearBody {{ mode inside; levels ((1E15 {L['box']})); }} }}
    locationInMesh ({x0 + 0.37 * (bx0 - x0)} {0.5 * y1 + 0.013} {z1 - 0.31 * (z1 - bz1)});
    allowFreeStandingZoneFaces true;
}}

snapControls
{{
    nSmoothPatch 3;
    tolerance 2.0;
    nSolveIter 50;
    nRelaxIter 5;
    nFeatureSnapIter 10;
    implicitFeatureSnap false;
    explicitFeatureSnap true;
    multiRegionFeatureSnap false;
}}

addLayersControls
{{
    relativeSizes true;
    layers {{ aircraft {{ nSurfaceLayers {layers}; }} }}
    expansionRatio 1.25;
    finalLayerThickness 0.4;
    minThickness 0.1;
    nGrow 0;
    featureAngle 130;
    nRelaxIter 3;
    nSmoothSurfaceNormals 1;
    nSmoothNormals 3;
    nSmoothThickness 10;
    maxFaceThicknessRatio 0.5;
    maxThicknessToMedialRatio 0.3;
    minMedialAxisAngle 90;
    nBufferCellsNoExtrude 0;
    nLayerIter 50;
}}

meshQualityControls
{{
    maxNonOrtho 65;
    maxBoundarySkewness 20;
    maxInternalSkewness 4;
    maxConcave 80;
    minVol 1e-13;
    minTetQuality 1e-15;
    minArea -1;
    minTwist 0.02;
    minDeterminant 0.001;
    minFaceWeight 0.05;
    minVolRatio 0.01;
    minTriangleTwist -1;
    nSmoothScale 4;
    errorReduction 0.75;
    relaxed {{ maxNonOrtho 75; }}
}}

mergeTolerance 1e-6;
""")

    def field(name, cls, dims, internal, far, wall):
        w(case / "0.orig" / name, cls, f"""
dimensions      {dims};
internalField   {internal};
boundaryField
{{
    farfield {{ {far} }}
    symmetry {{ type symmetryPlane; }}
    aircraft {{ {wall} }}
}}
""")
    uvec = f"uniform ({Ux:.6g} 0 {Uz:.6g})"
    field("U", "volVectorField", "[0 1 -1 0 0 0 0]", uvec, f"type freestreamVelocity; freestreamValue {uvec};", "type noSlip;")
    field("p", "volScalarField", "[0 2 -2 0 0 0 0]", "uniform 0", "type freestreamPressure; freestreamValue uniform 0;", "type zeroGradient;")
    field("k", "volScalarField", "[0 2 -2 0 0 0 0]", f"uniform {k_inf:.6g}", f"type inletOutlet; inletValue uniform {k_inf:.6g}; value uniform {k_inf:.6g};", f"type kqRWallFunction; value uniform {k_inf:.6g};")
    field("omega", "volScalarField", "[0 0 -1 0 0 0 0]", f"uniform {om_inf:.6g}", f"type inletOutlet; inletValue uniform {om_inf:.6g}; value uniform {om_inf:.6g};", f"type omegaWallFunction; value uniform {om_inf:.6g};")
    field("nut", "volScalarField", "[0 2 -1 0 0 0 0]", "uniform 0", "type calculated; value uniform 0;", "type nutUSpaldingWallFunction; value uniform 0;")

    w(case / "constant" / "transportProperties", "dictionary", f"transportModel Newtonian;\nnu {nu:.6g};")
    w(case / "constant" / "turbulenceProperties", "dictionary", "simulationType RAS;\nRAS { RASModel kOmegaSST; turbulence on; printCoeffs off; }")

    lift = f"({-math.sin(a):.6f} 0 {math.cos(a):.6f})"
    drag = f"({math.cos(a):.6f} 0 {math.sin(a):.6f})"
    w(case / "system" / "controlDict", "dictionary", f"""
application     simpleFoam;
startFrom       latestTime;
startTime       0;
stopAt          endTime;
endTime         {iters};
deltaT          1;
writeControl    timeStep;
writeInterval   {iters};
purgeWrite      1;
writeFormat     binary;
writePrecision  8;
runTimeModifiable true;

functions
{{
    forceCoeffs
    {{
        type            forceCoeffs;
        libs            (forces);
        writeControl    timeStep;
        writeInterval   1;
        patches         (aircraft);
        rho             rhoInf;
        rhoInf          {cfg['rho']};
        liftDir         {lift};
        dragDir         {drag};
        CofR            ({cfg['xref']} 0 0);
        pitchAxis       (0 1 0);
        magUInf         {U};
        lRef            {cfg['cref']};
        Aref            {cfg['Sref_half']};
    }}
    surfaceCp
    {{
        type            surfaces;
        libs            (sampling);
        writeControl    writeTime;
        surfaceFormat   raw;
        fields          (p);
        interpolationScheme cellPoint;
        surfaces        ( aircraft {{ type patch; patches (aircraft); interpolate false; }} );
    }}
    residuals
    {{
        type            solverInfo;
        libs            (utilityFunctionObjects);
        fields          (U p k omega);
    }}
}}
""")
    w(case / "system" / "fvSchemes", "dictionary", """
ddtSchemes { default steadyState; }
gradSchemes { default Gauss linear; grad(U) cellLimited Gauss linear 1; grad(k) cellLimited Gauss linear 1; grad(omega) cellLimited Gauss linear 1; }
divSchemes
{
    default none;
    div(phi,U) bounded Gauss linearUpwind grad(U);
    div(phi,k) bounded Gauss upwind;
    div(phi,omega) bounded Gauss upwind;
    div((nuEff*dev2(T(grad(U))))) Gauss linear;
}
laplacianSchemes { default Gauss linear limited 0.5; }
interpolationSchemes { default linear; }
snGradSchemes { default limited 0.5; }
wallDist { method meshWave; }
""")
    w(case / "system" / "fvSolution", "dictionary", """
solvers
{
    p { solver GAMG; smoother GaussSeidel; tolerance 1e-7; relTol 0.05; }
    "(U|k|omega)" { solver smoothSolver; smoother symGaussSeidel; tolerance 1e-8; relTol 0.1; }
}
SIMPLE
{
    nNonOrthogonalCorrectors 1;
    consistent yes;
    residualControl { p 1e-5; U 1e-6; "(k|omega)" 1e-6; }
}
relaxationFactors { equations { U 0.7; ".*" 0.6; } fields { p 0.3; } }
potentialFlow { nNonOrthogonalCorrectors 3; }
""")
    w(case / "system" / "decomposeParDict", "dictionary", f"numberOfSubdomains {nproc};\nmethod scotch;")
    w(case / "system" / "meshQualityDict", "dictionary", "#includeEtc \"caseDicts/mesh/generation/meshQualityDict\"")
    return dict(background=(nx, ny, nz), h=h, domain=dict(x=(x0, x1), y=(0, y1), z=(z0, z1)))


def sh(cmd: str, case: Path, log: str) -> None:
    print(f"  {cmd}", flush=True)
    with open(case / f"log.{log}", "w") as fh:
        r = subprocess.run(cmd, shell=True, cwd=case, stdout=fh, stderr=subprocess.STDOUT)
    if r.returncode:
        tail = (case / f"log.{log}").read_text().splitlines()[-25:]
        sys.exit(f"{log} failed (see {case}/log.{log}):\n" + "\n".join(tail))


def run(case: Path, nproc: int) -> None:
    sh("blockMesh", case, "blockMesh")
    sh("surfaceFeatureExtract", case, "surfaceFeatureExtract")
    if nproc > 1:
        sh("decomposePar -force", case, "decomposePar.mesh")
        sh(f"mpirun -np {nproc} snappyHexMesh -overwrite -parallel", case, "snappyHexMesh")
        sh("reconstructParMesh -constant", case, "reconstructParMesh")
        for d in case.glob("processor*"):
            shutil.rmtree(d)
    else:
        sh("snappyHexMesh -overwrite", case, "snappyHexMesh")
    # boundary fields are written to 0.orig so the mesher never sees the aircraft patch early
    if (case / "0").exists():
        shutil.rmtree(case / "0")
    shutil.copytree(case / "0.orig", case / "0")
    sh("checkMesh -latestTime", case, "checkMesh")
    if nproc > 1:
        sh("decomposePar -force", case, "decomposePar")
        sh(f"mpirun -np {nproc} simpleFoam -parallel", case, "simpleFoam")
        sh("reconstructPar -latestTime", case, "reconstructPar")
    else:
        sh("simpleFoam", case, "simpleFoam")


def post(case: Path, cfg: dict, info: dict) -> dict:
    f = sorted(case.glob("postProcessing/forceCoeffs/*/coefficient.dat"))
    if not f:
        sys.exit("No force coefficients found; did simpleFoam run?")
    rows, cols = [], None
    for line in f[-1].read_text().splitlines():
        if line.startswith("#"):
            hdr = line.lstrip("#").split()
            if "Cd" in hdr:
                cols = hdr
            continue
        if line.strip():
            rows.append([float(v) for v in line.split()])
    ix = {k: cols.index(k) for k in ("Time", "Cd", "Cl", "CmPitch") if k in cols}
    n = len(rows); tail = rows[int(0.8 * n):]
    mean = lambda k: sum(r[ix[k]] for r in tail) / len(tail)
    std = lambda k: (sum((r[ix[k]] - mean(k)) ** 2 for r in tail) / len(tail)) ** 0.5
    CL, CD, CM = mean("Cl"), mean("Cd"), mean("CmPitch") if "CmPitch" in ix else 0.0

    cells = 0
    m = re.search(r"cells:\s+(\d+)", (case / "log.checkMesh").read_text())
    if m:
        cells = int(m.group(1))

    # surface pressure: raw format, columns x y z p (kinematic, gauge to free stream)
    q = 0.5 * cfg["U"] ** 2
    surf = []
    raw = sorted(case.glob("postProcessing/surfaceCp/*/p_aircraft.raw")) or sorted(case.glob("postProcessing/surfaceCp/*/aircraft*.raw"))
    if raw:
        pts = []
        for line in raw[-1].read_text().splitlines():
            if line.startswith("#") or not line.strip():
                continue
            v = line.split()
            if len(v) >= 4:
                pts.append((float(v[0]), float(v[1]), float(v[2]), float(v[3]) / q))
        step = max(1, len(pts) // 12000)
        surf = [[round(p[0], 3), round(p[1], 3), round(p[2], 3), round(p[3], 3)] for p in pts[::step]]

    res = dict(name=cfg["name"], condition=cfg["condition"], U=cfg["U"], alpha_deg=cfg["alpha_deg"], mach=cfg["mach"],
               CL=CL, CD=CD, Cm=CM, CL_std=std("Cl"), CD_std=std("Cd"), iterations=int(rows[-1][ix["Time"]]),
               cells=cells, cref=cfg["cref"], Sref_half=cfg["Sref_half"], studio=cfg["studio"], surface=surf,
               solver="OpenFOAM simpleFoam, k-omega SST, wall functions, half model")
    (case / "results.json").write_text(json.dumps(res))

    try:
        import matplotlib
        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
        it = [r[ix["Time"]] for r in rows]
        fig, ax = plt.subplots(1, 2, figsize=(10, 3.6))
        ax[0].plot(it, [r[ix["Cl"]] for r in rows]); ax[0].set_title("CL history"); ax[0].set_xlabel("iteration")
        ax[1].plot(it, [r[ix["Cd"]] for r in rows], color="tab:orange"); ax[1].set_title("CD history"); ax[1].set_xlabel("iteration")
        for a_ in ax:
            a_.grid(alpha=0.3)
        fig.tight_layout(); fig.savefig(case / "convergence.png", dpi=120)
        if surf:
            fig, ax = plt.subplots(figsize=(9, 4.5))
            up = sorted(surf, key=lambda p: p[2])            # draw the top-most surface last
            sc = ax.scatter([p[0] for p in up], [p[1] for p in up], c=[p[3] for p in up], cmap="jet", vmin=-1.2, vmax=1.0, s=2)
            ax.set_aspect("equal"); ax.set_title("Cp on the aircraft, viewed from above"); fig.colorbar(sc, label="Cp")
            fig.tight_layout(); fig.savefig(case / "cp_top.png", dpi=120)
    except Exception as e:  # plotting is optional
        print("plots skipped:", e)

    s = cfg["studio"]
    (case / "report.md").write_text(f"""# 3D CFD: {cfg['name']}

Condition: {cfg['condition']}, U = {cfg['U']} m/s (Mach {cfg['mach']}), alpha = {cfg['alpha_deg']} deg,
rho = {cfg['rho']} kg/m3, nu = {cfg['nu']} m2/s. Half model, {cells:,} cells, {res['iterations']} iterations.

| | OpenFOAM (k-omega SST) | Studio (conceptual) |
|---|---|---|
| CL | {CL:.4f} ± {std('Cl'):.4f} | {s['CL']:.4f} |
| CD | {CD:.5f} ± {std('Cd'):.5f} | {s['CD']:.5f} |
| L/D | {CL / CD:.1f} | {s['LD']:.1f} |
| Cm (about CG) | {CM:.4f} | |

Reading the comparison: lift (CL) and pitching moment are the robust numbers. Drag is the
hardest quantity in CFD: on coarse and medium meshes with wall functions, numerical
dissipation typically over-predicts it by 30-60 %, while the studio's drag includes
engines, nacelles and interference that the exported surface omits. Use the fine level,
or a mesh-convergence study (coarse -> medium -> fine), before trusting drag.
""")
    return res


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("package", help=".cfd.json exported from the Aero Design Studio")
    ap.add_argument("--case", help="case folder (default runs/3d_<name>_<level>)")
    ap.add_argument("--level", choices=LEVELS, default="coarse")
    ap.add_argument("--iters", type=int, default=600)
    ap.add_argument("--np", type=int, default=1, help="MPI processes")
    ap.add_argument("--run", action="store_true", help="mesh, solve and post-process")
    ap.add_argument("--post", action="store_true", help="only post-process an existing case")
    a = ap.parse_args()
    cfg = json.loads(Path(a.package).read_text())
    slug = re.sub(r"[^a-z0-9]+", "-", cfg["name"].lower()).strip("-")
    case = Path(a.case or f"work/{slug}_{a.level}")      # full OpenFOAM case (large, git-ignored)
    summary = Path(f"runs/3d_{slug}_{a.level}")             # small outputs worth keeping
    if not a.post:
        info = write_case(cfg, case, a.level, a.iters, a.np)
        print(f"Case written to {case}  (background {info['background']}, cell {info['h']:.2f} m)")
    if a.run or a.post:
        if not a.post:
            if shutil.which("simpleFoam") is None:
                sys.exit("OpenFOAM not on PATH; source its etc/bashrc first (see README).")
            run(case, a.np)
        res = post(case, cfg, {})
        print(f"CL {res['CL']:.4f}  CD {res['CD']:.5f}  L/D {res['CL'] / res['CD']:.1f}  ({res['cells']:,} cells)")
        summary.mkdir(parents=True, exist_ok=True)
        for fn in ("results.json", "report.md", "convergence.png", "cp_top.png", "log.checkMesh"):
            if (case / fn).exists():
                shutil.copy(case / fn, summary / fn)
        print(f"Summary in {summary}/. Import {summary / 'results.json'} into the studio (CFD Lab -> Import OpenFOAM results).")


if __name__ == "__main__":
    main()
