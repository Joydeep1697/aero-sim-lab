#!/usr/bin/env python3
"""Post-process a sweep: lift curve, drag polar, Cp, convergence, grid study.

  python cfd/post.py runs/tmr0012_SA_Re6e06

Writes PNG figures and report.md into the run folder. Overlays NASA TMR
reference data (validation/), the panel method and thin-airfoil theory.
"""
from __future__ import annotations

import csv
import sys
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "cfd"))
from aerolab import airfoils, panel  # noqa: E402
from run_sweep import read_coefficients  # noqa: E402
from mesh import surfaces  # noqa: E402


def load_results(run: Path):
    with open(run / "results.csv") as fh:
        rows = list(csv.DictReader(fh))
    for r in rows:
        for k, v in r.items():
            if k != "level":
                r[k] = float(v)
    return rows


def load_reference():
    f = ROOT / "validation" / "naca0012_tmr_sa.csv"
    lines = [l for l in f.read_text().splitlines() if l and not l.startswith("#")]
    rows = list(csv.DictReader(lines))
    return [{"code": r["code"], "alpha": float(r["alpha"]), "cl": float(r["cl"]), "cd": float(r["cd"])} for r in rows]


def load_ladson():
    """Optional: Ladson tripped data file from NASA TMR (alpha, CL, CD columns)."""
    f = ROOT / "validation" / "CLCD_Ladson_expdata.dat"
    if not f.exists():
        return None
    vals = []
    for line in f.read_text().splitlines():
        parts = line.replace(",", " ").split()
        try:
            nums = [float(p) for p in parts]
        except ValueError:
            continue
        if len(nums) >= 3:
            vals.append(nums[:3])
    return np.array(vals) if vals else None


def _panel_geometry(airfoil: str):
    if airfoil.lower().startswith("tmr"):
        (xu, yu), (xl, yl) = surfaces("tmr0012", 161)
        return np.concatenate([xu[::-1], xl[1:]]), np.concatenate([yu[::-1], yl[1:]])
    return airfoils.naca(airfoil, 161)


def _surface_cp(case: Path):
    files = sorted((case / "postProcessing" / "surfaceData").glob("*/p_airfoil.raw"))
    if not files:
        return None
    d = np.loadtxt(files[-1], comments="#")
    x, y, p = d[:, 0], d[:, 1], d[:, 3]
    keep = d[:, 2] < d[:, 2].max() - 1e-9 if np.ptp(d[:, 2]) > 0 else np.ones_like(x, bool)
    return x[keep], y[keep], 2.0 * p[keep]     # Cp = p / (0.5 U^2), U = 1


def main(run: Path):
    run = Path(run)
    rows = load_results(run)
    airfoil = run.name.split("_")[0]
    levels = sorted({r["level"] for r in rows}, key=["coarse", "medium", "fine"].index)
    best = levels[-1]
    sel = [r for r in rows if r["level"] == best]
    a = np.array([r["alpha"] for r in sel])
    cl = np.array([r["cl"] for r in sel])
    cd = np.array([r["cd"] for r in sel])
    is0012 = airfoil.lower() in ("tmr0012", "0012")
    ref = load_reference() if is0012 else []
    lad = load_ladson() if is0012 else None
    X, Y = _panel_geometry(airfoil)
    ap = np.linspace(min(a.min(), -2), max(a.max(), 16), 40)
    _, clp, _ = panel.lift_curve(X, Y, ap)
    figs = []

    # ---- lift curve ----
    fig, ax = plt.subplots(figsize=(6.5, 4.5), dpi=130)
    ax.plot(ap, clp, "--", color="0.55", lw=1, label="Panel method (inviscid)")
    if ref:
        for code, m in (("CFL3D", "s"), ("FUN3D", "^"), ("NTS", "v")):
            rr = [r for r in ref if r["code"] == code]
            ax.plot([r["alpha"] for r in rr], [r["cl"] for r in rr], m, mfc="none", color="#c0392b",
                    label=f"NASA TMR SA ({code})" if code == "CFL3D" else None)
    if lad is not None:
        ax.plot(lad[:, 0], lad[:, 1], "o", ms=3, color="k", label="Ladson exp. (tripped)")
    ax.errorbar(a, cl, yerr=[r["cl_std"] for r in sel], fmt="o-", color="#1f6feb", ms=5, capsize=3,
                label=f"OpenFOAM simpleFoam ({best} grid)")
    ax.set_xlabel("Angle of attack α [deg]"); ax.set_ylabel("Lift coefficient $C_l$")
    ax.grid(alpha=0.3); ax.legend(fontsize=8)
    ax.set_title(f"Lift curve, {airfoil}")
    p = run / "lift_curve.png"; fig.savefig(p, bbox_inches="tight"); plt.close(fig); figs.append(p)

    # ---- drag ----
    fig, ax = plt.subplots(figsize=(6.5, 4.5), dpi=130)
    if ref:
        rr = [r for r in ref if r["code"] == "CFL3D"]
        ax.plot([r["cl"] for r in rr], [r["cd"] for r in rr], "s", mfc="none", color="#c0392b", label="NASA TMR SA (CFL3D)")
    if lad is not None:
        ax.plot(lad[:, 1], lad[:, 2], "o", ms=3, color="k", label="Ladson exp. (tripped)")
    ax.plot(cl, cd, "o-", color="#1f6feb", label="OpenFOAM")
    ax.set_xlabel("$C_l$"); ax.set_ylabel("$C_d$"); ax.grid(alpha=0.3); ax.legend(fontsize=8)
    ax.set_title(f"Drag polar, {airfoil}")
    p = run / "drag_polar.png"; fig.savefig(p, bbox_inches="tight"); plt.close(fig); figs.append(p)

    # ---- Cp distributions ----
    fig, ax = plt.subplots(figsize=(6.5, 4.5), dpi=130)
    for r in sel:
        case = run / f"{best}_a{r['alpha']:+05.1f}"
        s = _surface_cp(case)
        if s is None:
            continue
        x, y, cp = s
        line, = ax.plot(x, cp, ".", ms=2, label=f"CFD α={r['alpha']:g}°")
        pr = panel.solve(X, Y, r["alpha"])
        ax.plot(pr.x_cp, pr.cp, "-", lw=0.8, color=line.get_color(), alpha=0.6)
    ax.invert_yaxis(); ax.set_xlabel("x/c"); ax.set_ylabel("$C_p$"); ax.grid(alpha=0.3)
    ax.set_title("Surface pressure: dots CFD, lines panel method"); ax.legend(fontsize=8)
    p = run / "cp.png"; fig.savefig(p, bbox_inches="tight"); plt.close(fig); figs.append(p)

    # ---- convergence ----
    fig, ax = plt.subplots(2, 1, figsize=(6.5, 5.5), dpi=130, sharex=True)
    for r in sel:
        case = run / f"{best}_a{r['alpha']:+05.1f}"
        c = read_coefficients(case)
        ax[0].plot(c["Time"], c["Cl"], lw=0.8, label=f"α={r['alpha']:g}°")
        ax[1].plot(c["Time"], c["Cd"], lw=0.8)
    ax[0].set_ylabel("$C_l$"); ax[1].set_ylabel("$C_d$"); ax[1].set_xlabel("SIMPLE iteration")
    ax[1].set_ylim(0, max(0.05, 3 * cd.max())); ax[0].legend(fontsize=8)
    for x in ax:
        x.grid(alpha=0.3)
    ax[0].set_title("Force convergence")
    p = run / "convergence.png"; fig.savefig(p, bbox_inches="tight"); plt.close(fig); figs.append(p)

    # ---- report ----
    model = run.name.split("_")[1] if "_" in run.name else ""
    lines = [f"# {airfoil}: OpenFOAM {model} sweep\n",
             "| grid | cells | α [deg] | Cl | ±σ | Cd | ±σ | Cm c/4 | ref Cl | ref Cd | ΔCl % | ΔCd % |",
             "|---|---|---|---|---|---|---|---|---|---|---|---|"]
    for r in rows:
        rr = [x for x in ref if x["code"] == "CFL3D" and abs(x["alpha"] - r["alpha"]) < 1e-6]
        if rr:
            rc, rd = rr[0]["cl"], rr[0]["cd"]
            dcl = f"{100 * (r['cl'] - rc) / rc:+.1f}" if abs(rc) > 1e-6 else "—"
            dcd = f"{100 * (r['cd'] - rd) / rd:+.1f}"
            refs = (f"{rc:.4f}", f"{rd:.5f}", dcl, dcd)
        else:
            refs = ("—", "—", "—", "—")
        lines.append(f"| {r['level']} | {int(r['cells'])} | {r['alpha']:g} | {r['cl']:.4f} | {r['cl_std']:.4f} | "
                     f"{r['cd']:.5f} | {r['cd_std']:.5f} | {r['cm']:+.4f} | " + " | ".join(refs) + " |")
    # grid convergence index (Roache) when three levels exist
    if len(levels) == 3:
        lines += ["", "## Grid convergence (Roache GCI, safety factor 1.25)", "",
                  "| α | quantity | coarse | medium | fine | observed order p | extrapolated | GCI fine % |",
                  "|---|---|---|---|---|---|---|---|"]
        cells = {lv: next(r["cells"] for r in rows if r["level"] == lv) for lv in levels}
        r21 = np.sqrt(cells["fine"] / cells["medium"]); r32 = np.sqrt(cells["medium"] / cells["coarse"])
        for alpha in sorted({r["alpha"] for r in rows}):
            for q in ("cl", "cd"):
                f = {r["level"]: r[q] for r in rows if r["alpha"] == alpha}
                if len(f) < 3:
                    continue
                f1, f2, f3 = f["fine"], f["medium"], f["coarse"]
                e21, e32 = f2 - f1, f3 - f2
                if e21 == 0 or e32 / e21 <= 0:
                    lines.append(f"| {alpha:g} | {q} | {f3:.5f} | {f2:.5f} | {f1:.5f} | oscillatory | — | — |")
                    continue
                pobs = abs(np.log(abs(e32 / e21))) / np.log(r21)  # assumes r21 ~ r32
                fext = f1 + (f1 - f2) / (r21**pobs - 1)
                gci = 1.25 * abs((f1 - f2) / f1) / (r21**pobs - 1) * 100
                lines.append(f"| {alpha:g} | {q} | {f3:.5f} | {f2:.5f} | {f1:.5f} | {pobs:.2f} | {fext:.5f} | {gci:.2f} |")
    lines += ["", "Figures: " + ", ".join(f"`{p.name}`" for p in figs), "",
              "Reference: NASA Langley Turbulence Modeling Resource, 2DN00 NACA 0012 validation case (SA)."]
    (run / "report.md").write_text("\n".join(lines) + "\n")
    print("\n".join(lines))
    return figs


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    main(Path(sys.argv[1]))
