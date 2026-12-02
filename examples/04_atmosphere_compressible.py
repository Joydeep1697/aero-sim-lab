"""ISA atmosphere, Reynolds/Mach of a flight condition, shocks and y+ sizing for CFD."""
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from aerolab import atmosphere, compressible, boundary_layer as bl  # noqa: E402

print(" alt[m]   T[K]     p[Pa]    rho     a[m/s]")
for h in (0, 2000, 5000, 11000, 20000):
    s = atmosphere.isa(h)
    print(f"{h:7d} {s.temperature:7.2f} {s.pressure:9.1f} {s.density:7.4f} {s.speed_of_sound:7.2f}")

V, c, h = 230.0, 3.5, 11000          # airliner cruise wing section
s = atmosphere.isa(h)
M, Re = V / s.speed_of_sound, V * c / s.kinematic_viscosity
print(f"\nCruise: M = {M:.3f}, Re = {Re:.3e}")
print("Cp = -0.6 corrected:  PG {:.3f}  KT {:.3f}  Laitone {:.3f}".format(
    compressible.prandtl_glauert(-0.6, M), compressible.karman_tsien(-0.6, M), compressible.laitone(-0.6, M)))
print("Normal shock at M=2:", {k: round(v, 4) for k, v in compressible.normal_shock(2.0).items()})
print(f"Oblique shock, M=2.5 over a 12 deg wedge: beta = {compressible.oblique_shock_beta(2.5, 12):.2f} deg")
h1 = bl.first_cell_height(1.0, V, c, s.kinematic_viscosity)
print(f"First cell height for y+ = 1 on that wing: {h1 * 1e6:.2f} micrometres")
