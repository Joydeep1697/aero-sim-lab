"""Multirotor hover sizing with BEMT: RPM, power and efficiency per rotor.

The numbers below describe a generic agricultural hexacopter. Replace them
with your own airframe (mass, rotor count, propeller size and pitch).
"""
from pathlib import Path
import sys

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from aerolab import rotor, atmosphere  # noqa: E402

OUT = Path(__file__).parent / "output"
OUT.mkdir(exist_ok=True)

MASS_KG = 25.0          # take-off mass incl. spray payload  (example value)
N_ROTORS = 6
PROP_D_IN, PROP_P_IN = 30.0, 9.5   # 30 x 9.5 inch propeller   (example value)
INCH = 0.0254

prop = rotor.Rotor.from_prop_pitch(PROP_D_IN * INCH, PROP_P_IN * INCH, n_blades=2, chord_frac=0.11)
T_req = MASS_KG * 9.81 / N_ROTORS
print(f"Thrust per rotor for hover: {T_req:.1f} N")

alts = [0, 1000, 2000, 3000]
fig, ax = plt.subplots(1, 3, figsize=(16, 4.5), dpi=110)
for h in alts:
    rho = atmosphere.isa(h).density
    rpm = rotor.rpm_for_thrust(prop, T_req, rho=rho)
    r = rotor.solve(prop, rpm, rho=rho)
    print(f"  {h:5d} m: rho={rho:.3f}  rpm={rpm:6.0f}  P/rotor={r.power:7.1f} W  "
          f"total={N_ROTORS * r.power / 1000:.2f} kW  FM={r.figure_of_merit:.2f}  tip Mach={rpm * np.pi / 30 * prop.radius / 340:.2f}")
    ax[0].plot(r.r / prop.radius, r.dT_dr, label=f"{h} m")
    ax[1].plot(r.r / prop.radius, r.alpha_deg, label=f"{h} m")

rpms = np.linspace(1000, 5000, 25)
res = [rotor.solve(prop, n) for n in rpms]
ax[2].plot(rpms, [x.thrust for x in res], label="thrust [N]")
ax2 = ax[2].twinx()
ax2.plot(rpms, [x.power for x in res], "r--", label="power [W]")
ax[2].axhline(T_req, color="k", lw=0.7, ls=":")
ax[0].set_title("Thrust loading dT/dr [N/m]"); ax[0].set_xlabel("r/R"); ax[0].legend()
ax[1].set_title("Blade angle of attack [deg]"); ax[1].set_xlabel("r/R")
ax[2].set_title("Sea-level thrust & power vs RPM"); ax[2].set_xlabel("RPM")
for a_ in ax:
    a_.grid(alpha=0.3)
fig.savefig(OUT / "03_drone_rotor.png", bbox_inches="tight")
print("saved", OUT / "03_drone_rotor.png")
