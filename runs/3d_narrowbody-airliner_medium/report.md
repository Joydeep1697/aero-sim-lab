# 3D CFD: Narrowbody airliner

Condition: cruise CL at sea level (incompressible), U = 131.85 m/s (Mach 0.387), alpha = 5.05 deg,
rho = 1.225 kg/m3, nu = 1.4607e-05 m2/s. Half model, 327,690 cells, 500 iterations.

| | OpenFOAM (k-omega SST) | Studio (conceptual) |
|---|---|---|
| CL | 0.5310 ± 0.0000 | 0.5096 |
| CD | 0.04815 ± 0.00001 | 0.03042 |
| L/D | 11.0 | 16.8 |
| Cm (about CG) | 0.0792 | |

Reading the comparison: lift (CL) and pitching moment are the robust numbers. Drag is the
hardest quantity in CFD: on coarse and medium meshes with wall functions, numerical
dissipation typically over-predicts it by 30-60 %, while the studio's drag includes
engines, nacelles and interference that the exported surface omits. Use the fine level,
or a mesh-convergence study (coarse -> medium -> fine), before trusting drag.
