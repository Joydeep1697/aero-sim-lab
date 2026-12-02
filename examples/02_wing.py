"""Finite wing by lifting-line theory: how taper and washout change span loading and e."""
from pathlib import Path
import sys

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from aerolab import wing, airfoils, panel, atmosphere  # noqa: E402

OUT = Path(__file__).parent / "output"
OUT.mkdir(exist_ok=True)

# section data for NACA 2412 from the panel method
x, y = airfoils.naca("2412", 161)
a, cl, _ = panel.lift_curve(x, y, [-2.0, 4.0])
a0 = np.degrees((cl[1] - cl[0]) / (a[1] - a[0]))        # per rad
aL0 = a[0] - cl[0] / ((cl[1] - cl[0]) / (a[1] - a[0]))

configs = {
    "rectangular": wing.Wing(span=10, root_chord=1.25, a0=a0, alpha_L0_deg=aL0),
    "taper 0.45": wing.Wing(span=10, root_chord=1.724, taper=0.45, a0=a0, alpha_L0_deg=aL0),
    "taper 0.45 + 3° washout": wing.Wing(span=10, root_chord=1.724, taper=0.45, twist_tip_deg=-3, a0=a0, alpha_L0_deg=aL0),
    "elliptic": wing.Wing(span=10, root_chord=1.5915, elliptic=True, a0=a0, alpha_L0_deg=aL0),
}
fig, ax = plt.subplots(1, 2, figsize=(13, 4.5), dpi=110)
for name, w in configs.items():
    r = wing.solve(w, 5.0)
    ax[0].plot(2 * r.y / w.span, r.cl_local, label=f"{name}: e={r.e:.3f}")
    print(f"{name:26s} S={w.area:.2f} m2 AR={w.aspect_ratio:.1f} CL={r.CL:.3f} CDi={r.CDi:.5f} e={r.e:.3f}")
ax[0].set_xlabel("2y/b"); ax[0].set_ylabel("local $c_l$"); ax[0].set_title("Span loading at α = 5°"); ax[0].legend(fontsize=8)

# simple performance: 600 kg light aircraft, CD0 = 0.027
W = 600 * 9.81
w = configs["taper 0.45"]
e = wing.solve(w, 5.0).e * 0.9               # ~10 % for fuselage / interference
CLs = np.linspace(0.1, 1.4, 50)
CD = wing.drag_polar(CLs, 0.027, w.aspect_ratio, e)
ax[1].plot(CD, CLs); ax[1].set_xlabel("$C_D$"); ax[1].set_ylabel("$C_L$"); ax[1].set_title("Drag polar (CD0 = 0.027)")
CLs_best, LD = wing.best_glide(0.027, w.aspect_ratio, e)
rho = atmosphere.isa(1500).density
V_best = np.sqrt(2 * W / (rho * w.area * CLs_best))
print(f"(L/D)max = {LD:.1f} at CL = {CLs_best:.2f}; best-glide speed at 1500 m = {V_best:.1f} m/s; "
      f"stall speed (CLmax 1.5, sea level) = {wing.stall_speed(W, w.area, 1.5):.1f} m/s")
for a_ in ax:
    a_.grid(alpha=0.3)
fig.savefig(OUT / "02_wing.png", bbox_inches="tight")
print("saved", OUT / "02_wing.png")
