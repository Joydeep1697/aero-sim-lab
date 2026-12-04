"""Air-cooling check with OpenFOAM: heat transfer coefficient around one cylindrical cell in cross-flow.

The concept battery model assumes one fixed h for "forced air" cooling. This case measures h for the design's
real cell diameter and an assumed duct air speed:

  mesh     blockMesh O-grid around the cell (2D, one cell deep), first cell well inside y+ = 1
  flow     simpleFoam, steady RANS, k-omega SST resolved to the wall
  heat     temperature as a passive scalar (scalarTransport, Pr = 0.71, Pr_t = 0.85): cell wall 1, inlet air 0
  h        energy balance: heat carried out of the outlet = h * (cell surface) * (wall - air)

Check: the Churchill-Bernstein correlation for a single cylinder (about +/-20% against experiments).
If the CFD and the correlation disagree by more than 30%, the case is marked 'warn' rather than trusted.
"""
from __future__ import annotations

import math
import shutil
import subprocess
from pathlib import Path

HEADER = """FoamFile
{{
    version     2.0;
    format      ascii;
    class       {cls};
    object      {obj};
}}
"""


def available() -> bool:
    return shutil.which("simpleFoam") is not None and shutil.which("blockMesh") is not None


def version() -> str:
    if not available():
        return "OpenFOAM (not installed)"
    try:
        out = subprocess.run("simpleFoam -help", shell=True, capture_output=True, text=True, timeout=60).stdout
        for line in out.splitlines():
            if "Using:" in line or "OpenFOAM-" in line:
                return "OpenFOAM " + line.split()[-1]
    except Exception:
        pass
    return "OpenFOAM"


def air(t_c: float) -> dict:
    """Dry air at 1 atm: ideal-gas density, Sutherland viscosity, conductivity from a standard fit."""
    T = t_c + 273.15
    rho = 101325 / (287.05 * T)
    mu = 1.716e-5 * (T / 273.15) ** 1.5 * (273.15 + 110.4) / (T + 110.4)
    k = 0.0241 * (T / 273.15) ** 0.81
    cp = 1007.0
    return {"rho": rho, "mu": mu, "nu": mu / rho, "k": k, "cp": cp, "Pr": mu * cp / k}


def churchill_bernstein(re: float, pr: float) -> float:
    """Average Nusselt number for a cylinder in cross-flow (Churchill & Bernstein, 1977)."""
    return 0.3 + 0.62 * re ** 0.5 * pr ** (1 / 3) / (1 + (0.4 / pr) ** (2 / 3)) ** 0.25 * (1 + (re / 282000) ** 0.625) ** 0.8


# ------------------------------------------------------------------ mesh
def block_mesh(d: float, n_circ: int = 40, n_rad: int = 60, grow: float = 60.0) -> str:
    """O-grid around a cylinder of diameter d inside a [-2d, 2d] square, then eight blocks out to
    x = -8d .. 20d, y = -8d .. 8d. One cell deep (2D)."""
    r = d / 2
    dz = d / 10
    xs, ys = [-8 * d, -2 * d, 2 * d, 20 * d], [-8 * d, -2 * d, 2 * d, 8 * d]
    ang = [225, 315, 45, 135]
    pts = [(r * math.cos(math.radians(a)), r * math.sin(math.radians(a))) for a in ang]
    pts += [(x, y) for x in xs for y in ys]
    g = lambda i, j: 4 + i * 4 + j          # grid point index
    sq = [g(1, 1), g(2, 1), g(2, 2), g(1, 2)]  # square corners in the same angular order as the cylinder points
    n = len(pts)
    verts = [f"    ({x:.9g} {y:.9g} 0)" for x, y in pts] + [f"    ({x:.9g} {y:.9g} {dz:.9g})" for x, y in pts]

    blocks, edges = [], []
    for k in range(4):   # O-blocks: x1 runs round the cell (c_{k+1} -> c_k), x2 runs outwards
        c0, c1, s0, s1 = k, (k + 1) % 4, sq[k], sq[(k + 1) % 4]
        v = [c1, c0, s0, s1]
        blocks.append(f"    hex ({' '.join(str(x) for x in v)} {' '.join(str(x + n) for x in v)}) ({n_circ} {n_rad} 1) simpleGrading (1 {grow} 1)")
        mid = math.radians(ang[k] + 45)
        for off in (0, n):
            edges.append(f"    arc {c0 + off} {c1 + off} ({r * math.cos(mid):.9g} {r * math.sin(mid):.9g} {dz if off else 0:.9g})")
    nx, ny = [36, n_circ, 90], [30, n_circ, 30]
    gx, gy = [0.15, 1, 6], [0.15, 1, 6.67]
    for i in range(3):
        for j in range(3):
            if (i, j) == (1, 1):
                continue
            v = [g(i, j), g(i + 1, j), g(i + 1, j + 1), g(i, j + 1)]
            blocks.append(f"    hex ({' '.join(str(x) for x in v)} {' '.join(str(x + n) for x in v)}) ({nx[i]} {ny[j]} 1) simpleGrading ({gx[i]} {gy[j]} 1)")

    def quad(a, b):  # side face from two plane-0 points
        return f"            ({a} {b} {b + n} {a + n})"
    inlet = [quad(g(0, j + 1), g(0, j)) for j in range(3)]
    outlet = [quad(g(3, j), g(3, j + 1)) for j in range(3)]
    bottom = [quad(g(i, 0), g(i + 1, 0)) for i in range(3)]
    top = [quad(g(i + 1, 3), g(i, 3)) for i in range(3)]
    cyl = [quad(k, (k + 1) % 4) for k in range(4)]
    fb = []
    for b in blocks:
        ids = [int(x) for x in b.split("(")[1].split(")")[0].split()]
        fb.append(f"            ({ids[0]} {ids[3]} {ids[2]} {ids[1]})")
        fb.append(f"            ({ids[4]} {ids[5]} {ids[6]} {ids[7]})")
    patch = lambda name, typ, faces: f"    {name}\n    {{\n        type {typ};\n        faces\n        (\n" + "\n".join(faces) + "\n        );\n    }"
    return (HEADER.format(cls="dictionary", obj="blockMeshDict") + "\nscale 1;\n\nvertices\n(\n" + "\n".join(verts) + "\n);\n\nblocks\n(\n"
            + "\n".join(blocks) + "\n);\n\nedges\n(\n" + "\n".join(edges) + "\n);\n\nboundary\n(\n"
            + "\n".join([patch("inlet", "patch", inlet), patch("outlet", "patch", outlet), patch("sides", "symmetry", top + bottom),
                         patch("cell", "wall", cyl), patch("frontAndBack", "empty", fb)]) + "\n);\n")


# ------------------------------------------------------------------ case
def _w(path: Path, cls: str, body: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(HEADER.format(cls=cls, obj=path.name) + "\n" + body.strip() + "\n")


def _field(case: Path, name: str, cls: str, dims: str, internal: str, inlet: str, outlet: str, wall: str) -> None:
    _w(case / "0" / name, cls, f"""
dimensions      {dims};
internalField   {internal};
boundaryField
{{
    inlet {{ {inlet} }}
    outlet {{ {outlet} }}
    cell {{ {wall} }}
    sides {{ type symmetry; }}
    frontAndBack {{ type empty; }}
}}""")


INTENSITY = 0.05   # inlet turbulence intensity behind a cooling fan (assumed)


def write_case(case: Path, d: float, u: float, nu: float, iters: int = 4000, intensity: float = INTENSITY) -> None:
    case = Path(case)
    (case / "system").mkdir(parents=True, exist_ok=True)
    (case / "system" / "blockMeshDict").write_text(block_mesh(d))
    k_in = 1.5 * (intensity * u) ** 2
    om_in = math.sqrt(k_in) / (0.09 ** 0.25 * 0.1 * d)
    _w(case / "constant" / "transportProperties", "dictionary", f"transportModel Newtonian;\nnu {nu:.6g};")
    _w(case / "constant" / "turbulenceProperties", "dictionary", "simulationType RAS;\nRAS { RASModel kOmegaSST; turbulence on; printCoeffs on; }")
    _field(case, "U", "volVectorField", "[0 1 -1 0 0 0 0]", f"uniform ({u} 0 0)",
           f"type fixedValue; value uniform ({u} 0 0);", f"type inletOutlet; inletValue uniform (0 0 0); value uniform ({u} 0 0);", "type noSlip;")
    _field(case, "p", "volScalarField", "[0 2 -2 0 0 0 0]", "uniform 0", "type zeroGradient;", "type fixedValue; value uniform 0;", "type zeroGradient;")
    _field(case, "k", "volScalarField", "[0 2 -2 0 0 0 0]", f"uniform {k_in:.6g}",
           f"type fixedValue; value uniform {k_in:.6g};", f"type inletOutlet; inletValue uniform {k_in:.6g}; value uniform {k_in:.6g};", "type fixedValue; value uniform 1e-12;")
    _field(case, "omega", "volScalarField", "[0 0 -1 0 0 0 0]", f"uniform {om_in:.6g}",
           f"type fixedValue; value uniform {om_in:.6g};", f"type inletOutlet; inletValue uniform {om_in:.6g}; value uniform {om_in:.6g};", f"type omegaWallFunction; value uniform {om_in:.6g};")
    _field(case, "nut", "volScalarField", "[0 2 -1 0 0 0 0]", "uniform 0", "type calculated; value uniform 0;", "type calculated; value uniform 0;", "type nutLowReWallFunction; value uniform 0;")
    _field(case, "T", "volScalarField", "[0 0 0 0 0 0 0]", "uniform 0", "type fixedValue; value uniform 0;",
           "type inletOutlet; inletValue uniform 0; value uniform 0;", "type fixedValue; value uniform 1;")
    _w(case / "system" / "controlDict", "dictionary", f"""
application simpleFoam;
startFrom startTime; startTime 0; stopAt endTime; endTime {iters}; deltaT 1;
writeControl timeStep; writeInterval {iters}; purgeWrite 1; writeFormat ascii; writePrecision 8; runTimeModifiable true;
functions
{{
    heat
    {{
        type            scalarTransport;
        libs            ("libsolverFunctionObjects.so");
        field           T;
        alphaD          {1 / 0.71:.6g};
        alphaDt         {1 / 0.85:.6g};
        schemesField    T;
    }}
    heatOut
    {{
        type            surfaceFieldValue;
        libs            ("libfieldFunctionObjects.so");
        regionType      patch;
        name            outlet;
        operation       weightedSum;
        weightField     phi;
        fields          (T);
        writeFields     false;
        writeControl    timeStep;
        writeInterval   1;
    }}
    yPlus {{ type yPlus; libs ("libfieldFunctionObjects.so"); writeControl writeTime; }}
}}""")
    _w(case / "system" / "fvSchemes", "dictionary", """
ddtSchemes { default steadyState; }
gradSchemes { default Gauss linear; grad(U) cellLimited Gauss linear 1; grad(k) cellLimited Gauss linear 1; grad(omega) cellLimited Gauss linear 1; }
divSchemes
{
    default none;
    div(phi,U) bounded Gauss linearUpwind grad(U);
    div(phi,k) bounded Gauss upwind;
    div(phi,omega) bounded Gauss upwind;
    div(phi,T) bounded Gauss linearUpwind grad(T);
    div((nuEff*dev2(T(grad(U))))) Gauss linear;
}
laplacianSchemes { default Gauss linear corrected; }
interpolationSchemes { default linear; }
snGradSchemes { default corrected; }
wallDist { method meshWave; }""")
    _w(case / "system" / "fvSolution", "dictionary", """
solvers
{
    p { solver GAMG; smoother GaussSeidel; tolerance 1e-8; relTol 0.05; }
    "(U|k|omega|T)" { solver smoothSolver; smoother symGaussSeidel; tolerance 1e-9; relTol 0.1; }
}
SIMPLE { nNonOrthogonalCorrectors 0; consistent yes; residualControl { p 1e-6; U 1e-7; } }
relaxationFactors { equations { U 0.8; ".*" 0.7; } }""")


def _sh(cmd: str, case: Path, log: str) -> None:
    with open(case / f"log.{log}", "w") as fh:
        r = subprocess.run(cmd, shell=True, cwd=case, stdout=fh, stderr=subprocess.STDOUT)
    if r.returncode != 0:
        raise RuntimeError(f"{cmd} failed: " + (case / f"log.{log}").read_text()[-800:])


def read_heat(case: Path, last: int = 500) -> float:
    files = sorted((case / "postProcessing" / "heatOut").rglob("surfaceFieldValue.dat"))
    if not files:
        raise RuntimeError("no heatOut output")
    rows = [l.split() for l in files[-1].read_text().splitlines() if l.strip() and not l.startswith("#")]
    vals = [float(r[1]) for r in rows if len(r) >= 2]
    tail = vals[-last:]
    return sum(tail) / len(tail)


def run_case(case: dict, work: Path) -> dict:
    inp = case["inputs"]
    if not available():
        return {"status": "skipped", "note": "OpenFOAM is not installed on this machine; the verify workflow runs it."}
    d, u = inp["dMm"] / 1000, inp["airSpeed"]
    props = air((inp["ambientC"] + inp["wallC"]) / 2)
    cdir = Path(work) / case["id"]
    if cdir.exists():
        shutil.rmtree(cdir)
    write_case(cdir, d, u, props["nu"])
    _sh("blockMesh", cdir, "blockMesh")
    _sh("checkMesh", cdir, "checkMesh")
    _sh("simpleFoam", cdir, "simpleFoam")
    dz = d / 10
    flux = read_heat(cdir)                       # sum(phi * T) at the outlet, m^3/s, T scaled so wall - air = 1
    h_cfd = props["rho"] * props["cp"] * flux / (math.pi * d * dz)
    re = u * d / props["nu"]
    h_cb = churchill_bernstein(re, props["Pr"]) * props["k"] / d
    gap = (h_cfd - h_cb) / h_cb * 100
    return {"status": "ok" if abs(gap) <= 30 else "warn",
            "verified": {"hW": round(h_cfd, 1)},
            "check": {"hCorrelation": round(h_cb, 1), "gapPct": round(gap, 1), "re": round(re)},
            "note": (f"OpenFOAM simpleFoam, k-omega SST, {inp['dMm']} mm cell, {u} m/s air with {INTENSITY * 100:.0f}% turbulence (assumed), Re {re:.0f}. "
                     f"Churchill-Bernstein correlation gives {h_cb:.0f} W/m²K ({gap:+.0f}% from the CFD). "
                     f"A single cell in free cross-flow; a tightly packed bank and its duct change h, so treat this as the order of magnitude.")}
