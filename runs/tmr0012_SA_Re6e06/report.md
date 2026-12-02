# tmr0012: OpenFOAM SA sweep

| grid | cells | α [deg] | Cl | ±σ | Cd | ±σ | Cm c/4 | ref Cl | ref Cd | ΔCl % | ΔCd % |
|---|---|---|---|---|---|---|---|---|---|---|---|
| medium | 60000 | 0 | -0.0015 | 0.0330 | 0.00861 | 0.00021 | -0.0005 | 0.0000 | 0.00819 | — | +5.1 |
| medium | 60000 | 10 | 1.0526 | 0.0001 | 0.01594 | 0.00001 | +0.0079 | 1.0909 | 0.01231 | -3.5 | +29.5 |
| medium | 60000 | 15 | 1.4902 | 0.0016 | 0.02878 | 0.00015 | +0.0153 | 1.5461 | 0.02124 | -3.6 | +35.5 |

Figures: `lift_curve.png`, `drag_polar.png`, `cp.png`, `convergence.png`

Reference: NASA Langley Turbulence Modeling Resource, 2DN00 NACA 0012 validation case (SA).
