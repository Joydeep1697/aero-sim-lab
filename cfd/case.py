"""Writes a complete OpenFOAM (simpleFoam, steady RANS) airfoil case.

Non-dimensional set-up: chord c = 1, |U_inf| = 1, nu = 1/Re. Angle of attack
is applied by rotating the freestream, so one mesh serves every alpha.
Supported turbulence models: Spalart-Allmaras ("SA") and k-omega SST ("SST").
"""
from __future__ import annotations

import math
from pathlib import Path

from mesh import MeshSpec, block_mesh_dict

HEADER = """FoamFile
{{
    version     2.0;
    format      ascii;
    class       {cls};
    location    "{loc}";
    object      {obj};
}}
"""


def _write(path: Path, cls: str, body: str):
    path.parent.mkdir(parents=True, exist_ok=True)
    loc = path.parent.name
    path.write_text(HEADER.format(cls=cls, loc=loc, obj=path.name) + "\n" + body.strip() + "\n")


def _field(case: Path, name: str, cls: str, dims: str, internal: str, airfoil: str, farfield: str,
           outlet: str = "        type            zeroGradient;"):
    body = f"""
dimensions      {dims};
internalField   {internal};

boundaryField
{{
    airfoil
    {{
{airfoil}
    }}
    farfield
    {{
{farfield}
    }}
    outlet
    {{
{outlet}
    }}
    frontAndBack
    {{
        type            empty;
    }}
}}
"""
    _write(case / "0" / name, cls, body)


def write_case(case: Path, spec: MeshSpec, alpha_deg: float, model: str = "SA",
               max_iter: int = 6000, n_proc: int = 1, write_interval: int = 1000):
    case = Path(case)
    a = math.radians(alpha_deg)
    ux, uy = math.cos(a), math.sin(a)
    U = f"uniform ({ux:.12g} {uy:.12g} 0)"
    nu = 1.0 / spec.reynolds

    # ---------------- constant ----------------
    _write(case / "constant" / "transportProperties", "dictionary",
           f"transportModel  Newtonian;\nnu              {nu:.9g};")
    rasmodel = {"SA": "SpalartAllmaras", "SST": "kOmegaSST"}[model]
    _write(case / "constant" / "turbulenceProperties", "dictionary",
           f"simulationType RAS;\nRAS\n{{\n    RASModel {rasmodel};\n    turbulence on;\n    printCoeffs on;\n}}")

    # ---------------- system ----------------
    (case / "system").mkdir(parents=True, exist_ok=True)
    (case / "system" / "blockMeshDict").write_text(block_mesh_dict(spec))
    lift = f"({-math.sin(a):.12g} {math.cos(a):.12g} 0)"
    drag = f"({math.cos(a):.12g} {math.sin(a):.12g} 0)"
    _write(case / "system" / "controlDict", "dictionary", f"""
application     simpleFoam;
startFrom       latestTime;
startTime       0;
stopAt          endTime;
endTime         {max_iter};
deltaT          1;
writeControl    timeStep;
writeInterval   {write_interval};
purgeWrite      1;
writeFormat     ascii;
writePrecision  8;
timeFormat      general;
runTimeModifiable true;

functions
{{
    forceCoeffs
    {{
        type            forceCoeffs;
        libs            ("libforces.so");
        writeControl    timeStep;
        writeInterval   1;
        patches         (airfoil);
        rho             rhoInf;
        rhoInf          1;
        liftDir         {lift};
        dragDir         {drag};
        CofR            (0.25 0 0);
        pitchAxis       (0 0 1);
        magUInf         1;
        lRef            1;
        Aref            {spec.span};
    }}
    yPlus
    {{
        type            yPlus;
        libs            ("libfieldFunctionObjects.so");
        writeControl    writeTime;
    }}
    wallShearStress
    {{
        type            wallShearStress;
        libs            ("libfieldFunctionObjects.so");
        patches         (airfoil);
        writeControl    writeTime;
    }}
    surfaceData
    {{
        type            surfaces;
        libs            ("libsampling.so");
        writeControl    writeTime;
        surfaceFormat   raw;
        fields          (p wallShearStress);
        interpolationScheme cellPoint;
        surfaces
        (
            airfoil
            {{
                type        patch;
                patches     (airfoil);
                interpolate false;
            }}
        );
    }}
    residuals
    {{
        type            solverInfo;
        libs            ("libutilityFunctionObjects.so");
        fields          (U p);
        writeResidualFields no;
    }}
}}
""")
    turb_div = ("div(phi,nuTilda) bounded Gauss linearUpwind grad(nuTilda);" if model == "SA" else
                "div(phi,k)       bounded Gauss linearUpwind grad(k);\n    div(phi,omega)   bounded Gauss linearUpwind grad(omega);")
    _write(case / "system" / "fvSchemes", "dictionary", f"""
ddtSchemes      {{ default steadyState; }}
gradSchemes
{{
    default         Gauss linear;
    grad(U)         cellLimited Gauss linear 1;
    grad(nuTilda)   cellLimited Gauss linear 1;
    grad(k)         cellLimited Gauss linear 1;
    grad(omega)     cellLimited Gauss linear 1;
}}
divSchemes
{{
    default         none;
    div(phi,U)      bounded Gauss linearUpwind grad(U);
    {turb_div}
    div((nuEff*dev2(T(grad(U))))) Gauss linear;
    div(div(phi,U)) Gauss linear;   // potentialFoam initialisation
}}
laplacianSchemes {{ default Gauss linear corrected; }}
interpolationSchemes {{ default linear; }}
snGradSchemes   {{ default corrected; }}
wallDist        {{ method meshWave; }}
""")
    turb_fields = "nuTilda" if model == "SA" else "k|omega"
    _write(case / "system" / "fvSolution", "dictionary", f"""
solvers
{{
    p
    {{
        solver          GAMG;
        smoother        GaussSeidel;
        tolerance       1e-8;
        relTol          0.05;
    }}
    Phi
    {{
        solver          GAMG;
        smoother        GaussSeidel;
        tolerance       1e-8;
        relTol          0.01;
    }}
    "(U|{turb_fields})"
    {{
        solver          smoothSolver;
        smoother        symGaussSeidel;
        tolerance       1e-10;
        relTol          0.1;
    }}
}}
SIMPLE
{{
    nNonOrthogonalCorrectors 1;
    consistent      yes;
    residualControl
    {{
        p               1e-6;
        U               1e-7;
        "({turb_fields})"  1e-7;
    }}
}}
relaxationFactors
{{
    equations
    {{
        U               0.9;
        "({turb_fields})" 0.8;
    }}
}}
potentialFlow
{{
    nNonOrthogonalCorrectors 5;
}}
""")
    _write(case / "system" / "decomposeParDict", "dictionary",
           f"numberOfSubdomains {n_proc};\nmethod scotch;")

    # ---------------- 0/ ----------------
    _field(case, "U", "volVectorField", "[0 1 -1 0 0 0 0]", U,
           "        type            noSlip;",
           f"        type            freestreamVelocity;\n        freestreamValue {U};\n        value           {U};",
           f"        type            inletOutlet;\n        inletValue      {U};\n        value           {U};")
    _field(case, "p", "volScalarField", "[0 2 -2 0 0 0 0]", "uniform 0",
           "        type            zeroGradient;",
           "        type            freestreamPressure;\n        freestreamValue uniform 0;\n        value           uniform 0;",
           "        type            fixedValue;\n        value           uniform 0;")
    if model == "SA":
        nt = 3.0 * nu          # TMR recommendation: nuTilda_inf / nu = 3
        chi3 = 27.0
        nut = nt * chi3 / (chi3 + 7.1**3)
        _field(case, "nuTilda", "volScalarField", "[0 2 -1 0 0 0 0]", f"uniform {nt:.9g}",
               "        type            fixedValue;\n        value           uniform 0;",
               f"        type            freestream;\n        freestreamValue uniform {nt:.9g};\n        value           uniform {nt:.9g};")
        _field(case, "nut", "volScalarField", "[0 2 -1 0 0 0 0]", f"uniform {nut:.9g}",
               "        type            nutUSpaldingWallFunction;\n        value           uniform 0;",
               f"        type            freestream;\n        freestreamValue uniform {nut:.9g};\n        value           uniform {nut:.9g};")
    else:
        Tu = 0.001                    # 0.1 % turbulence intensity
        k = 1.5 * Tu**2
        omega = k / (1.0 * nu)       # nut/nu = 1
        _field(case, "k", "volScalarField", "[0 2 -2 0 0 0 0]", f"uniform {k:.9g}",
               "        type            fixedValue;\n        value           uniform 1e-14;",
               f"        type            inletOutlet;\n        inletValue      uniform {k:.9g};\n        value           uniform {k:.9g};")
        # resolved wall (y+ ~ 1): omega wall value from Menter's near-wall solution
        _field(case, "omega", "volScalarField", "[0 0 -1 0 0 0 0]", f"uniform {omega:.9g}",
               "        type            omegaWallFunction;\n        value           uniform 1e3;",
               f"        type            inletOutlet;\n        inletValue      uniform {omega:.9g};\n        value           uniform {omega:.9g};")
        _field(case, "nut", "volScalarField", "[0 2 -1 0 0 0 0]", f"uniform {nu:.9g}",
               "        type            nutUSpaldingWallFunction;\n        value           uniform 0;",
               "        type            calculated;\n        value           uniform 0;")
    (case / "case.foam").touch()   # lets ParaView open the case
    return case
