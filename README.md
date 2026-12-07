# VEDA Design

[![Tests](https://github.com/Joydeep1697/aero-sim-lab/actions/workflows/tests.yml/badge.svg)](https://github.com/Joydeep1697/aero-sim-lab/actions/workflows/tests.yml)

**An AI agent that designs machines, stress-tests them in the climate you pick, and hands over a build pack you can buy parts from.**

Entry for the Dubai Chamber of Digital Economy *Create AI Agents Championship*, category **Best Business AI Agent**.

| | Link |
|---|---|
| Live prototype (free, no sign-in, works on a phone) | https://joydeep1697.github.io/aero-sim-lab/ |
| VEDA labs: batteries, motors and engines, vehicles, drones | https://joydeep1697.github.io/aero-sim-lab/forge/ |
| Aircraft studio (3D, up to Mach 12) | https://joydeep1697.github.io/aero-sim-lab/studio/ |
| Pitch deck (live numbers; PDF in [`docs/pitch/veda-pitch.pdf`](docs/pitch/veda-pitch.pdf)) | https://joydeep1697.github.io/aero-sim-lab/pitch/ |
| 2-minute demo video | [`videos/veda-demo.mp4`](videos/veda-demo.mp4), script in [`docs/demo-script.md`](docs/demo-script.md) |
| First real build: a 48 V e-bike pack, with drawings | https://joydeep1697.github.io/aero-sim-lab/first-build/ |

## What it does

Type one sentence, the way a fleet manager would say it:

> Design a battery pack for Dubai delivery scooters: 50 °C summers, 150 km a day, under $800.

VEDA then works by itself, and you watch every step on a timeline:

1. **Plan**: turns the sentence into targets (range, heat, budget, climate).
2. **Explore**: builds and scores thousands of designs in the browser.
3. **Stress-test** the best five in the chosen climate: 50 °C heat, sandstorm, Shamal wind, flooded street, hill climb, crash, thermal runaway and more.
4. **Diagnose** each failure in plain words, **fix** it, and **retest**.
5. **Verify** the winner in hotter air and report what it could *not* fix instead of hiding it.
6. **Hand over a build pack**: spec sheet, bill of materials with real parts and prices, wiring diagram, assembly guide, test plan, CadQuery CAD script, standards pre-check (UN 38.3, AIS-156, IS 16046, IEC 60529 and others), design FMEA, requirements traceability and a model-credibility report.

The same parts are shared across machines: the drone and the scooter use the same battery and motor models.

Bold ideas are welcome, and the physics decides what passes. Ask for *"a UFO-style flying saucer that carries 2 kg across Dubai in 50 °C summers"* and VEDA designs a disc VTOL (eight ducted fans inside a composite disc), then tells you plainly that ducts swallow the oncoming air, so a disc is a slow craft in a Shamal wind, and that a flat disc needs a tethered flight test before free flight.

## Why it matters for business

Dubai has about 46,600 delivery bikes and the RTA plans to move the sector to electric bikes. Batteries there must survive 50 °C summers, sandstorms and Shamal winds. Today a small fleet operator or workshop has no engineer to size a pack for that. VEDA gives them a first design, the risks in plain words and a parts list in minutes, for free. Sources for every outside fact are on the pitch's second slide.

## Honest numbers

- Every result is labelled **concept estimate** (fast lumped physics) or **verified** (a real solver or a measurement). A failing check is never hidden or softened.
- **High-fidelity checks** run on GitHub Actions: PyBaMM (cell heat), CalculiX (frames and drone arms), OpenFOAM (air cooling). Results sit next to the concept value in the app. Examples: Dubai delivery pack at 50 °C, cell temperature at peak power, concept 52.3 °C vs PyBaMM 52.1 °C; delivery drone arm at 3 g, concept 62.4 MPa vs CalculiX 62.8 MPa. Where the concept model is off, the app says so: car ladder-frame stress is about 1.9 times CalculiX's (on the safe side), and the air-cooling coefficient is about half of OpenFOAM's.
- **Uncertainty bands** in every lab: a Monte Carlo run gives a 90% band for each key number and flags stress tests that "could go either way".
- **Sim-to-real**: import a measured CSV, see predicted vs measured, and VEDA fits correction factors back into its model. (The example test in the repo is simulated and labelled so; the first pack's data will replace it.)
- **Number check**: when the online assistant explains a result, every number in its reply must trace back to VEDA's own results.
- The aero pipeline matches NASA's NACA 0012 reference lift within 4% (details in [`docs/aero-toolkit.md`](docs/aero-toolkit.md)).

## How it works

- **Static site** on GitHub Pages, no paid servers. Every lab works **offline** with a deterministic planner and a typed command parser. An online reasoning model (through a small Cloudflare Worker relay that keeps the API key server-side, see [`relay/`](relay/)) explains results, and a question cannot change the design.
- **Every physics model is a pure function** in a `*-core.js` file, tested in Node against real reference designs (for example a long-range EV pack about 80 kWh / 468 kg, a 2.0 turbo petrol engine about 166 kW / 349 Nm, an EV drive motor about 226 kW / 400 Nm).
- **Phone-first**: every screen works at 390 px with 44 px touch targets. VEDA can speak, but everything works by typing.

| Path | What it is |
|---|---|
| `web/forge/` | VEDA labs: battery, engine/motor, vehicle, drone (incl. disc VTOL) physics (`*-core.js`), the design agent (`agent-core.js`) and the UI |
| `web/studio/` | Aircraft studio: sizing, aerodynamics, structure, weather stress tests, autonomous aircraft design |
| `web/parts/` | Real parts library (each value has a source and a confidence) and the build-pack generator |
| `web/shared/` | Shared shell, project store, uncertainty bands, standards pre-check, calibration, number check, relay client |
| `verify/`, `web/verified/` | High-fidelity solver runs and their results |
| `docs/first-build/` | The first real pack: guide and a complete build pack |
| `docs/industry-readiness.md` | What is done and what is left before the hardware is industry ready |
| `aerolab/`, `cfd/` | Python aero toolkit and OpenFOAM pipeline ([details](docs/aero-toolkit.md)) |
| `relay/` | Cloudflare Worker relay for online reasoning |

## Run it yourself

```bash
python -m http.server 8765 --directory web     # then open http://localhost:8765/
node --test "tests/js/*.test.js"               # physics, agent, parts, uncertainty, relay
pip install -r requirements.txt && python -m pytest -q tests
```

## Safety

High-voltage battery packs, motors, engines and propellers can cause fire, burns, electrocution and cuts. VEDA's standards pre-check is a screen, never a certificate: only an accredited lab certifies. Build real hardware only in a fire-safe area with a BMS, a fuse and someone experienced supervising.

## Author

Joydeep Das: B.E. Aeronautical Engineering, former drone design engineer, AI systems engineer. [LinkedIn](https://linkedin.com/in/joydeep1611) · [GitHub](https://github.com/Joydeep1697)
