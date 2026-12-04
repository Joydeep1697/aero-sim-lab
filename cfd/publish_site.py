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


def _vertices(text: str) -> str:
    """Only the vertices list of a blockMeshDict (grading triples look like points too)."""
    i = text.find("vertices")
    if i < 0:
        return ""
    j = text.find("(", i)
    depth, k = 0, j
    while k < len(text):
        depth += {"(": 1, ")": -1}.get(text[k], 0)
        if depth == 0:
            return text[j:k + 1]
        k += 1
    return ""


def _run_facts(run_dir: Path) -> dict:
    """Solver version, turbulence model, wall y+ and far-field distance, read from the run's own files."""
    import re
    facts = {}
    cases = sorted(p for p in run_dir.iterdir() if p.is_dir())
    for c in cases:
        log = c / "log.simpleFoam"
        if log.exists() and "openfoam" not in facts:
            m = re.search(r"Build\s*:\s*(\S+)", log.read_text(errors="replace"))
            if m:
                facts["openfoam"] = m.group(1)
        tp = c / "constant" / "turbulenceProperties"
        if tp.exists() and "model" not in facts:
            m = re.search(r"RASModel\s+(\w+);", tp.read_text())
            if m:
                facts["model"] = m.group(1)
        bm = c / "system" / "blockMeshDict"
        if bm.exists() and "farfieldChords" not in facts:
            pts = [tuple(float(v) for v in t) for t in re.findall(r"\(\s*([-\d.eE+]+)\s+([-\d.eE+]+)\s+[-\d.eE+]+\s*\)", _vertices(bm.read_text()))]
            if pts:
                facts["farfieldChords"] = round(max(abs(y) for _, y in pts))
    yp = []
    for c in cases:
        files = sorted((c / "postProcessing" / "yPlus").glob("*/yPlus.dat"), key=lambda f: float(f.parent.name))
        if files:
            last = [l.split() for l in files[-1].read_text().splitlines() if l.strip() and not l.startswith("#")][-1]
            yp.append(float(last[-1]))
    if yp:
        facts["yPlusAvg"] = round(sum(yp) / len(yp), 2)
    return facts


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
        "reference": "NASA Langley Turbulence Modeling Resource, case 2DN00 (CFL3D, FUN3D and NTS with SA on an 897×257 grid)",
        "referenceUrl": "https://tmbwg.github.io/turbmodels/naca0012_val_sa.html",
        "runDir": str(run.parent.relative_to(ROOT)).replace("\\", "/"),
        "facts": _run_facts(run.parent),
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
