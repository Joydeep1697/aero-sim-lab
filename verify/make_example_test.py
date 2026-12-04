"""Make the example test file for the Phase 6 "measured data" panel, with PyBaMM, NOT a real measurement.

    python verify/make_example_test.py      # writes web/verified/examples/scooter-ride-pybamm.csv

A 45-minute stop-and-go scooter ride on the Scooter pack preset (NMC 18650, 14s16p, forced air) in 35 °C air,
simulated with the DFN electrochemical model and lumped heat (verify/battery_pybamm.py set-up).
It lets anyone try the import, fit and chart before Joydeep's prototype data exists, and it is a fair test of the
concept model, which knows nothing about electrochemistry. The file says in its first line that it is simulated.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from verify import battery_pybamm  # noqa: E402

DESIGN = ROOT / "verify" / "designs" / "battery-scooter.json"
OUT = ROOT / "web" / "verified" / "examples" / "scooter-ride-pybamm.csv"
AMBIENT = 35.0
# one 3-minute block of city riding, per cell (pack current / 16): pull away, cruise, brake, wait at a light
BLOCK = [(20, 9.0), (70, 4.5), (20, 7.0), (40, 3.0), (30, 0.0)]


def main() -> int:
    j = json.loads(DESIGN.read_text(encoding="utf-8"))
    case = next(c for c in j["verification"]["cases"] if c["id"] == "cell-heat-peak")
    inp = dict(case["inputs"], ambientC=AMBIENT)
    p = j["design"]["p"]
    pybamm, params, model, _ = battery_pybamm._setup(inp)
    steps = []
    for _ in range(15):
        for sec, amps in BLOCK:
            steps.append(f"Rest for {sec} seconds" if amps == 0 else f"Discharge at {amps} A for {sec} seconds or until 3.0 V")
    sim = pybamm.Simulation(model, parameter_values=params, experiment=pybamm.Experiment(steps, period="5 seconds"))
    sol = sim.solve(initial_soc=1.0)
    t, T = sol["Time [s]"].entries, sol["Volume-averaged cell temperature [C]"].entries
    I, V = sol["Current [A]"].entries, sol["Voltage [V]"].entries
    rows, last = [], -1e9
    for k in range(len(t)):
        if t[k] - last >= 10 - 1e-6 or k == len(t) - 1:
            rows.append(f"{t[k]:.0f},{T[k]:.2f},{I[k] * p:.2f},{V[k] * j['design']['s']:.2f},{AMBIENT:.1f}")
            last = t[k]
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(
        "# SIMULATED with PyBaMM (DFN + lumped heat), not a measurement. Scooter pack preset, 45 min city ride, 35 C air.\n"
        "time_s,cell_temp_C,pack_current_A,pack_voltage_V,ambient_C\n" + "\n".join(rows) + "\n", encoding="utf-8")
    print(f"wrote {OUT} ({len(rows)} rows, peak {max(T):.1f} C)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
