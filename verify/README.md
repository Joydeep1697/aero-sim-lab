# VEDA verification (Phase 5)

The labs give **concept estimates**: fast, simplified physics. This folder checks them with real solvers:

| Solver | What it checks | Validation in the same run |
|---|---|---|
| **PyBaMM** (DFN + lumped heat) | Cell temperature at peak power and during fast charge | Published cell parameter sets (Chen2020 NMC, Prada2013 LFP) |
| **CalculiX** (B32R beams) | Ladder frame at 3 g; drone arm at 3 g | Textbook cantilever must match beam theory first |
| **OpenFOAM** (simpleFoam, k-omega SST) | Air-cooling heat transfer around one cell | Churchill-Bernstein correlation |

## How a design gets verified

1. In VEDA, open **Build pack** and save the `*-design.json` file.
2. Put it in `verify/designs/` (or add its preset to `tools/export_designs.js`).
3. Run the **Verify designs** workflow on GitHub (Actions tab), or locally: `python -m verify.run "verify/designs/*.json"`.
4. Results land in `web/verified/<key>.json`. The lab shows them next to the concept numbers under **High-fidelity check**, only for exactly that design and climate.

A solver that is not installed marks its cases `skipped`, never `ok`. Chemistries with no published parameter set (sodium-ion, LTO, solid-state) are marked `unsupported`.
