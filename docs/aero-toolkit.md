# Aero toolkit (aerolab + OpenFOAM pipeline)

This is the aerodynamics base that VEDA Design grew from. Back to the [main README](../README.md).

[![Tests](https://github.com/Joydeep1697/aero-sim-lab/actions/workflows/tests.yml/badge.svg)](https://github.com/Joydeep1697/aero-sim-lab/actions/workflows/tests.yml)

**Live web lab:** https://joydeep1697.github.io/aero-sim-lab/  
**3D Aircraft Design Studio:** https://joydeep1697.github.io/aero-sim-lab/studio/

An aerodynamics toolkit and CFD automation pipeline in Python and OpenFOAM, validated against NASA reference data.

| Part | What it does |
|---|---|
| `aerolab/` | Python toolkit: ISA atmosphere, NACA 4/5-digit geometry, vortex panel method, thin-airfoil theory, lifting-line wing, BEMT rotor/propeller, compressible flow (corrections, isentropic, normal and oblique shocks), boundary layer and y+ sizing |
| `cfd/` | OpenFOAM pipeline: structured C-mesh generator (blockMesh), case writer (simpleFoam, Spalart–Allmaras or k-ω SST), automated angle-of-attack / Reynolds sweeps, force averaging, grid-convergence study (Roache GCI), plots and a markdown report |
| `validation/` | NASA Langley TMR NACA 0012 reference results (SA model, Re = 6 million) |
| `examples/` | Four worked scripts: airfoil comparison, wing design, drone rotor sizing, atmosphere and compressibility |
| `web/index.html` | Browser version of the toolkit (same algorithms, ported to JavaScript), plus the CFD validation chart |
| `web/studio/` | 3D aircraft design studio: parametric airframe (fuselage, cranked wing, tails, engines), conceptual sizing (Raymer + Breguet), drag build-up, vortex-lattice lift and neutral point, stability and field checks, wing optimiser, OBJ export, and a VEDA assistant |
| `tests/` | 23 pytest checks against textbook and closed-form results |

## Quick start (no CFD needed)

```bash
pip install numpy scipy matplotlib pytest
python -m pytest -q tests          # 23 passed
python examples/01_airfoils.py     # figures go to examples/output/
python examples/03_drone_rotor.py
```

```python
from aerolab import airfoils, panel, wing, rotor, atmosphere
x, y = airfoils.naca("2412")
print(panel.solve(x, y, alpha_deg=5).cl)                    # 0.856
w = wing.Wing(span=10, root_chord=1.724, taper=0.45)
print(wing.solve(w, 5.0).e)                                 # 0.986
prop = rotor.Rotor.from_prop_pitch(0.762, 0.241)            # 30x9.5 in
print(rotor.rpm_for_thrust(prop, 40.9))                     # ~3020 rpm
print(atmosphere.isa(11000).density)                        # 0.3639
```

## CFD pipeline

### Install OpenFOAM

Use **OpenFOAM.com v2406 or newer** (tested with v2412).

> **Avoid `sudo apt install openfoam` on Ubuntu 22.04/24.04.** That package is the old v1912 build, and on current compilers every function object (forces, y+, sampling) crashes with `error in IOstream "sha1"`. This pipeline needs function objects.

**Windows:** install WSL with Ubuntu (`wsl --install -d Ubuntu-24.04`) and follow the Linux steps inside it.

**Linux / WSL, either way:**

```bash
# A) official packages
curl -s https://dl.openfoam.com/add-debian-repo.sh | sudo bash
sudo apt install openfoam2412-default
source /usr/lib/openfoam/openfoam2412/etc/bashrc

# B) conda (no sudo; what this lab was tested with)
micromamba create -p ~/of2412 -c conda-forge openfoam=2412
source ~/of2412/etc/bashrc
# for --np > 1 with the conda build, point OpenFOAM at its MPICH library:
ln -sfn ~/of2412/lib/mpich-3.3 ~/of2412/lib/sys-mpich
```

### Run the NASA validation case

```bash
python cfd/run_sweep.py --airfoil tmr0012 --alphas 0 10 15
python cfd/post.py runs/tmr0012_SA_Re6e06
```

`post.py` writes `lift_curve.png`, `drag_polar.png`, `cp.png`, `convergence.png` and `report.md`, comparing against NASA's CFL3D, FUN3D and NTS results.

More examples:

```bash
# cambered section, full polar, k-omega SST
python cfd/run_sweep.py --airfoil 2412 --alphas -4 0 4 8 12 --model SST

# low Reynolds number (small drone wing)
python cfd/run_sweep.py --airfoil 4415 --re 3e5 --alphas 0 4 8

# grid-independence study with GCI
python cfd/run_sweep.py --alphas 10 --levels coarse medium fine
python cfd/plot_mesh.py runs/tmr0012_SA_Re6e06/medium_a+00.0 -0.5 1.6 -0.6 0.6
```

### How it works

1. **Mesh** (`cfd/mesh.py`): a two-layer, 12-block structured C-mesh with 60,000 cells on the medium level. The inner layer, out to 1 chord, has wall-normal grid lines and a first-cell height from the target y+ (`aerolab.boundary_layer.first_cell_height`); the validation runs reached y+ 0.44 on average. The outer layer blends that clustering into a uniform far field 50 chords away (`--farfield`), so cell sizes never jump between blocks. Wake-normal spacing relaxes toward the outlet. `cfd/plot_mesh.py` draws it.
2. **Case** (`cfd/case.py`): incompressible, non-dimensional set-up (c = 1, U∞ = 1, ν = 1/Re). Angle of attack rotates the freestream, so one mesh serves every angle. Far field uses `freestreamVelocity`/`freestreamPressure`; the outlet is a separate fixed-pressure patch (without it the wake slowly flaps and lift never settles). SIMPLEC, second-order upwind, `nuTilda∞ = 3ν` as NASA TMR recommends.
3. **Solve** (`cfd/run_sweep.py`): blockMesh and checkMesh once per grid level, then potentialFoam initialisation of the first angle. Each further angle starts from its converged neighbour (angle continuation). Runs in serial or MPI (`--np`).
4. **Extract**: lift, drag and moment averaged over the last 500 iterations, with their standard deviation reported as a convergence check.

### Validation results

NACA 0012, Re = 6 million, Spalart–Allmaras, medium grid (60,000 cells, y+ ≈ 0.5):

| α | Cl (this lab) | Cl (NASA) | ΔCl | Cd (this lab) | Cd (NASA) | ΔCd |
|---|---|---|---|---|---|---|
| 0° | −0.001 ± 0.033 | 0 | — | 0.00861 | 0.00819 | +5% |
| 10° | 1.0526 | 1.0909 | −3.5% | 0.01594 | 0.01231 | +30% |
| 15° | 1.4902 | 1.5461 | −3.6% | 0.02878 | 0.02124 | +36% |

Lift is within 4% at every angle. Drag matches at 0° but is too high at 10° and 15°. Two causes are likely, and the run data points to both:

- **Leading-edge resolution.** At 15° the computed suction peak reaches Cp ≈ −10.4, against about −12.7 from the inviscid panel method. A smeared peak costs lift and adds pressure drag. The `fine` level (2.4× the cells, LE spacing 0.001 c) targets this.
- **Far-field distance.** NASA's boundary is at 500 chords, this mesh's at 50. In 2D the airfoil's circulation still tilts the flow slightly at 50 chords, which shows up mainly as extra drag. `--farfield 100` roughly halves the effect, but the outer wake cells become very stretched (non-orthogonality ~75°), so expect slower convergence.

α = 0° keeps a small residual wake oscillation (lift ±0.03). The ± values are the standard deviation over the last 500 iterations, which is how the pipeline flags unconverged runs. Figures and the full table are in `runs/tmr0012_SA_Re6e06/`.

Reference: NASA Langley Turbulence Modeling Resource, case 2DN00 (CFL3D, FUN3D, NTS; 897×257 grid, far field at 500 chords).

Next step to close the drag gap: `python cfd/run_sweep.py --alphas 10 --levels coarse medium fine --np 4`, then read the GCI table in `report.md`.

## Aircraft Design Studio

A browser design table for whole aircraft. Pick a class (narrowbody, widebody, blended wing body, business jet, delta fighter, turboprop, light aircraft) or shape your own. Every change re-runs:

- **Sizing:** take-off weight solved from payload, range and Mach with Raymer's statistical empty-weight fraction, wing-weight sensitivity to thickness and sweep, and Breguet mission fuel with reserves.
- **Aerodynamics:** component drag build-up, Oswald efficiency, Korn drag-divergence Mach, and a vortex-lattice solve of wing and tail for lift slope, spanwise loading and neutral point.
- **Stability and performance:** component centre of gravity, static margin, tail volumes, take-off field length, approach speed, cruise thrust and airport gate span limits.
- **Optimiser:** pattern search on span, chord, sweep, thickness and wing position under all the checks. For example, it stretches a widebody's span to the 65 m gate limit.

**Inside the aircraft (X-ray mode):**
- **Structure:** wing box sized from the ultimate bending moment (limit load factor × 1.5) for the chosen material (Al 2024/7075, Al-Li, CFRP, titanium), with spars coloured by required skin thickness, ribs at your spacing, fuselage frames and stringers, floor, pressure bulkheads, hoop-stress skin thickness and 1 g wing-tip deflection.
- **Cabin:** seats abreast from cabin width, rows × pitch, business rows, lavatories, galleys, exit pairs (CS-25.807 capacities), whether the cabin fits the fuselage, and underfloor cargo volume, plus a seat map.
- **Fuel:** usable volume between the spars (wing, centre and auxiliary tanks) against the mission fuel.
- **Landing gear:** main gear placed from the aft CG and tip-back angle, wheel count from weight, nose-wheel load share, tail-strike angle and engine ground clearance.
- **Engine core:** bypass and pressure ratio set cruise TSFC (empirical fit to CFM56/GEnx/LEAP-class engines), fan diameter and engine weight, all fed back into sizing, plus a fan/compressor/combustor/turbine cutaway.

**Weather stress tests:** monsoon storm, hot & high airport, winter icing, jet-stream headwind or custom (elevation, temperature, wind, crosswind, gust, runway length and surface, icing). Checks gust load factor with the Pratt-Walker formula against the wing design limit, runway-limited take-off weight in thin hot air, wet/snow landing distance, crosswind limit from fin authority, and range in wind. The 3D view adds rain, snow or lightning, and the wing flexes at true scale under the gust load.

Calibration against real aircraft classes, take-off weight: narrowbody 73.6 t (A320 class 73.5–78 t), widebody 240 t at 13,500 km (787-9: 254 t), business jet 44.5 t (G650 class 45 t), turboprop 26.8 t (ATR 72 class 23 t), light aircraft 1.1 t (C172: 1.1 t). The presets are generic class examples, not any manufacturer's design.

**High speed (supersonic to hypersonic):** cruise Mach to 12 and altitude to 40 km. Engines: turbofan, turboprop, piston, buried afterburning jets, ramjet (Mach 2–6), scramjet (4.5–12), dual-mode ramjet/scramjet (2.5–10) and turbine-based combined cycle (runway to Mach 10), each with its own specific-impulse curve for kerosene/JP-7 or liquid hydrogen. Supersonic wave drag (Sears-Haack area rule, Raymer 12.51), drag due to lift without leading-edge suction, the Küchemann L/D barrier 4(M+3)/M, energy-method acceleration fuel, the air-breathing dynamic-pressure corridor, rocket-booster sizing for engines with no static thrust, radiation-equilibrium skin and Sutton-Graves leading-edge temperatures checked against titanium, Inconel and C/SiC limits, thermal-protection weight and insulated hydrogen tankage. The *Hypersonic cruiser (Mach 6)* preset closes at 31.8 t with a combined-cycle engine.

**Pressure map:** the *Pressure* view colours the whole aircraft by surface pressure coefficient Cp: thin-airfoil thickness velocities plus the vortex-lattice section loading on the wings (simple sweep theory, Prandtl-Glauert), slender-body theory on the fuselage, Ackeret linear theory above Mach 1 and modified Newtonian theory above Mach 4.

**CFD Lab:** a live 2D flow solver running on the graphics card: lattice Boltzmann (D2Q9) with a Smagorinsky large-eddy model, around the wing-root airfoil. Shows speed, vorticity, pressure or smoke streaklines; measures lift and drag by momentum exchange and surface Cp from the flow itself; runs an angle-of-attack sweep and plots the lift curve against thin-airfoil theory. It is a low-Reynolds-number tunnel (500–20,000), good for seeing separation, stall and vortex shedding.

**Full 3D CFD (OpenFOAM):** *Export 3D CFD case* writes a watertight half-model surface plus the flight condition. Then

```bash
python cfd/aircraft3d.py my-plane.cfd.json --run --level medium --np 4
```

meshes it (blockMesh → surfaceFeatureExtract → snappyHexMesh), solves steady RANS (simpleFoam, k-ω SST, wall functions, symmetry plane) and writes `results.json`, `report.md`, `convergence.png` and `cp_top.png`. *Import OpenFOAM results* paints the CFD pressure field on the 3D model and compares CFD lift and drag with the studio's. No OpenFOAM on your laptop? Upload the `.cfd.json` into `cfd/jobs/` on GitHub and the **3D CFD (OpenFOAM)** workflow runs it on a free cloud runner and commits the results.

Example (`runs/3d_narrowbody-airliner_medium/`, 328k cells, 500 iterations, about 6 minutes on 2 cores): at the cruise lift condition the CFD gives CL 0.531 against the studio's 0.510 (4 % apart). CFD drag is higher (0.048 vs 0.030) as expected for a medium mesh with wall functions; see the report for how to read drag.

**Autonomous design agent (VEDA):** type a goal such as *"design a 180-seat airliner for 5,000 km that handles monsoon storms and hot and high airports"*. VEDA turns it into requirements, picks a concept and sizes the wing for the weight, then runs the loop by itself: evaluate every check (sizing, aerodynamics, stability, structure, cabin, fuel, landing gear, heating and each weather case), rank what fails most fundamentally, try an engineering fix, keep it only if it helps (otherwise roll it back and try the next idea), repeat, then optimise the wing for the stated priority. You watch the aircraft change in 3D, and it ends with a design report listing every decision, the weather results and what still needs a specialist. The loop is deterministic (`web/studio/agent.js`, testable in Node); the language model reads the goal and explains the result.

VEDA: on GitHub Pages it understands typed commands ("span to 40", "4 engines", "make it a blended wing body", "optimise for fuel"). Opened inside Claude it becomes a full assistant that reads and changes the design and can speak.

## Limitations (read before trusting a number)

- Panel method and lifting line are inviscid and linear: no stall, no drag (except induced drag). Use them for trends and sizing, and use CFD near stall.
- The rotor model uses a generic section polar and ignores swirl. Treat its power as ±15%. Replace `rotor.Polar` with your section's data for real design work.
- RANS (SA/SST) is unreliable past stall. Results beyond about 15° on the NACA 0012 are qualitative.
- The CFD is 2D and incompressible. Above Mach ≈ 0.3, use `rhoSimpleFoam`.
- The Design Studio is conceptual-design level (about ±10–15 %). Airflow streaks in the 3D view are illustrative; the lift colouring comes from the vortex-lattice solution.
- Hypersonic sizing uses published engine-cycle trends and linear/Newtonian aerodynamics: a first look, not a vehicle design. Real Mach 8+ leading edges need active cooling.
- The CFD Lab is 2D, incompressible and low-Reynolds-number. The 3D OpenFOAM pipeline is incompressible (flies the cruise lift coefficient at a sea-level speed above Mach 0.5), omits engines and nacelles, and over-predicts drag on coarse and medium meshes.

## Author

Joydeep Das: B.E. Aeronautical Engineering, former drone design engineer, AI systems engineer. [LinkedIn](https://linkedin.com/in/joydeep1611) · [GitHub](https://github.com/Joydeep1697)
