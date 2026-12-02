# Cloud CFD jobs

Drop a `.cfd.json` exported from the Aero Design Studio (CFD Lab → Export 3D CFD case)
into this folder, through the GitHub website (Add file → Upload files) or `git push`.
The **3D CFD (OpenFOAM)** workflow meshes and solves it on a free GitHub runner
(medium mesh, about 15–25 minutes) and commits `runs/3d_<name>_medium/` with
`results.json`, `report.md`, `convergence.png` and `cp_top.png`.

Import `results.json` into the studio (CFD Lab → Import OpenFOAM results) to see the
CFD pressure field on the 3D aircraft and the CFD lift and drag next to the studio's.

Run other mesh levels from the Actions tab (Run workflow → level coarse / medium / fine).
