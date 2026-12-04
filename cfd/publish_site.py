"""Write the NACA 0012 validation result the landing page shows, straight from the run files.

    python cfd/publish_site.py            # writes web/verified/naca0012-cfd.json

The page used to carry these numbers (and a hand-written accuracy note) inside its HTML.
Now it reads this JSON, and tests/test_publish_site.py fails if the JSON drifts from the run.
"""
from __future__ import annotations

import csv
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RUN = ROOT / "runs" / "tmr0012_SA_Re6e06" / "results.csv"
REF = ROOT / "validation" / "naca0012_tmr_sa.csv"
OUT = ROOT / "web" / "verified" / "naca0012-cfd.json"


def build(run: Path = RUN, ref: Path = REF) -> dict:
    with open(run, newline="") as f:
        rows = list(csv.DictReader(f))
    with open(ref, newline="") as f:
        refs = list(csv.DictReader(line for line in f if not line.startswith("#")))
    return {
        "schema": "veda-verified/1",
        "kind": "cfd-validation",
        "fidelity": "verified",
        "title": "NACA 0012 at Re = 6 million, Spalart-Allmaras",
        "solver": "OpenFOAM simpleFoam (2D, steady RANS)",
        "reference": "NASA Langley Turbulence Modeling Resource, case 2DN00 (CFL3D, FUN3D, NTS)",
        "referenceUrl": "https://tmbwg.github.io/turbmodels/naca0012_val_sa.html",
        "runDir": str(run.parent.relative_to(ROOT)).replace("\\", "/"),
        "runs": [
            {
                "level": r["level"], "cells": int(r["cells"]), "alpha": float(r["alpha"]),
                "iterations": int(r["iterations"]),
                "cl": round(float(r["cl"]), 5), "cd": round(float(r["cd"]), 6), "cm": round(float(r["cm"]), 5),
            }
            for r in rows
        ],
        "ref": [
            {"code": r["code"], "alpha": float(r["alpha"]), "cl": float(r["cl"]), "cd": float(r["cd"])}
            for r in refs
        ],
    }


def main(argv: list[str]) -> int:
    out = Path(argv[1]) if len(argv) > 1 else OUT
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(build(), indent=1) + "\n", encoding="utf-8")
    print(f"wrote {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
