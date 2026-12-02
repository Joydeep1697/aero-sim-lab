"""Compare NACA sections with the panel method: Cp distributions and lift curves."""
from pathlib import Path
import sys

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from aerolab import airfoils, panel, thin_airfoil, compressible  # noqa: E402

OUT = Path(__file__).parent / "output"
OUT.mkdir(exist_ok=True)
codes = ["0012", "2412", "4415", "23012"]

fig, ax = plt.subplots(1, 3, figsize=(16, 4.5), dpi=110)
for code in codes:
    x, y = airfoils.naca(code, 161)
    ax[0].plot(x, y, label=f"NACA {code}")
    a, cl, cm = panel.lift_curve(x, y, np.arange(-6, 13, 1.0))
    ax[1].plot(a, cl, label=f"NACA {code}")
    r = panel.solve(x, y, 4.0)
    ax[2].plot(r.x_cp, r.cp, label=f"NACA {code}")
    t = thin_airfoil.thin_airfoil(code)
    m_crit = compressible.critical_mach(panel.solve(x, y, 2.0).cp.min())
    print(f"NACA {code}: alpha_L0 thin-airfoil {t['alpha_L0_deg']:+.2f} deg, "
          f"panel Cl(4deg) {r.cl:.3f}, Cm_c/4 {r.cm_c4:+.4f}, M_crit(2deg) {m_crit:.3f}")
ax[0].set_aspect("equal"); ax[0].set_title("Sections"); ax[0].legend()
ax[1].set_title("Inviscid lift curve"); ax[1].set_xlabel("α [deg]"); ax[1].set_ylabel("$C_l$")
ax[2].invert_yaxis(); ax[2].set_title("$C_p$ at α = 4°"); ax[2].set_xlabel("x/c")
for a_ in ax:
    a_.grid(alpha=0.3)
fig.savefig(OUT / "01_airfoils.png", bbox_inches="tight")
print("saved", OUT / "01_airfoils.png")
