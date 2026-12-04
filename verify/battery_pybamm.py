"""Cell electrochemistry and heat with PyBaMM, for the battery cases in a VEDA design JSON.

Model: Doyle-Fuller-Newman (DFN) with a lumped thermal model.
Cell: a published parameter set of the same chemistry (Chen2020 = LG M50 NMC 21700, Prada2013 = A123 LFP 26650),
scaled to the design's capacity through the electrode width, then given the design's real can size, cooling
coefficient and air temperature. The concept model only counts I^2 R heat in a fixed resistance; this one adds
reaction and entropic heat, and lets resistance change with temperature and state of charge.
"""
from __future__ import annotations

import math


def _setup(inp: dict):
    import pybamm

    params = pybamm.ParameterValues(inp["paramSet"])
    # Some published sets (e.g. Prada2013) omit the current-collector and heat data the thermal model needs.
    # Fill only those gaps, from Chen2020, and record which ones were borrowed.
    borrowed = []
    if inp["paramSet"] != "Chen2020":
        base = pybamm.ParameterValues("Chen2020")
        for k in base.keys():
            if k not in params.keys() and ("current collector" in k or "specific heat" in k or "thermal conductivity" in k or "density [kg" in k):
                params.update({k: base[k]}, check_already_exists=False)
                borrowed.append(k)
    params._veda_borrowed = borrowed
    nominal = params["Nominal cell capacity [A.h]"]
    scale = inp["cellAh"] / nominal
    params.update({
        "Electrode width [m]": params["Electrode width [m]"] * scale,
        "Nominal cell capacity [A.h]": inp["cellAh"],
    })
    g = inp.get("geom")
    if g:   # real cylinder: side plus both ends
        r, h = g["dMm"] / 2000, g["hMm"] / 1000
        area, vol = 2 * math.pi * r * h + 2 * math.pi * r * r, math.pi * r * r * h
    else:
        area, vol = inp["areaM2"], inp["cellKg"] / 2500
    amb = inp["ambientC"] + 273.15
    params.update({
        "Cell cooling surface area [m2]": area,
        "Cell volume [m3]": vol,
        "Total heat transfer coefficient [W.m-2.K-1]": inp["hW"],
        "Ambient temperature [K]": amb,
        "Initial temperature [K]": amb,
    }, check_already_exists=False)
    model = pybamm.lithium_ion.DFN(options={"thermal": "lumped"})
    return pybamm, params, model, scale


def run_case(case: dict) -> dict:
    inp = case["inputs"]
    if not inp.get("paramSet"):
        return {"status": "unsupported", "note": f"No published PyBaMM parameter set for {inp.get('chemName', inp.get('chem'))} cells yet."}
    pybamm, params, model, scale = _setup(inp)
    vmin, vmax = params["Lower voltage cut-off [V]"], params["Upper voltage cut-off [V]"]
    sec, amps = float(inp["seconds"]), float(inp["cellA"])
    if inp["mode"] == "discharge":
        steps = [f"Discharge at {amps:.4f} A for {sec:.0f} seconds or until {vmin} V"]
    else:   # constant current, then constant voltage at the top, like a real charger
        steps = [f"Charge at {amps:.4f} A for {sec:.0f} seconds or until {vmax} V",
                 f"Hold at {vmax} V for {sec:.0f} seconds or until {amps / 20:.4f} A"]
    exp = pybamm.Experiment(steps, period=f"{max(1, sec / 400):.1f} seconds")
    sim = pybamm.Simulation(model, parameter_values=params, experiment=exp)
    sol = sim.solve(initial_soc=float(inp.get("startSoc", 1)))
    t = sol["Time [s]"].entries
    keep = [i for i, x in enumerate(t) if x - t[0] <= sec + 1e-6]
    T = sol["Volume-averaged cell temperature [C]"].entries[keep]
    V = sol["Voltage [V]"].entries[keep]
    t = t[keep]
    ran = float(t[-1] - t[0])
    cv_at = None
    if inp["mode"] == "charge":
        hit = [i for i, v in enumerate(V) if v >= vmax - 1e-3]
        cv_at = float(t[hit[0]] - t[0]) if hit else None
    out = {"tEndC": round(float(T[-1]), 1), "tMaxC": round(float(max(T)), 1)}
    out["vMinV" if inp["mode"] == "discharge" else "vMaxV"] = round(float(min(V) if inp["mode"] == "discharge" else max(V)), 3)
    note = (f"DFN + lumped heat, {inp['paramSet']} cell scaled x{scale:.2f} to {inp['cellAh']} Ah, "
            f"h = {inp['hW']} W/m²K, air {inp['ambientC']} °C.")
    if getattr(params, "_veda_borrowed", None):
        note += f" {len(params._veda_borrowed)} current-collector and heat values borrowed from Chen2020 (missing in {inp['paramSet']})."
    if not inp.get("geom"):
        note += " Not a cylinder: cooling area from the concept model, volume from mass at 2.5 kg/L."
    if cv_at is not None and cv_at < sec:
        note += f" Reached {vmax} V after {cv_at:.0f} s, then held {vmax} V (constant-voltage phase) for the rest."
    elif ran < sec * 0.98:
        note += f" Stopped at the voltage limit after {ran:.0f} of {sec:.0f} s: the cell cannot hold this current that long."
    return {"status": "ok", "verified": out, "note": note, "series": {
        "t": [round(float(x), 1) for x in t[:: max(1, len(t) // 60)]],
        "T": [round(float(x), 2) for x in T[:: max(1, len(T) // 60)]],
        "V": [round(float(x), 4) for x in V[:: max(1, len(V) // 60)]],
    }}


def version() -> str:
    import pybamm
    return "PyBaMM " + pybamm.__version__
