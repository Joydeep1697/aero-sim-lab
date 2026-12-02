#!/usr/bin/env python3
"""Automated OpenFOAM airfoil sweeps: mesh -> initialise -> solve -> extract.

Examples
--------
  # NASA TMR NACA 0012 validation points, Spalart-Allmaras, Re = 6e6
  python cfd/run_sweep.py --airfoil tmr0012 --alphas 0 10 15

  # cambered section, full lift curve, k-omega SST, run 2 cases at a time
  python cfd/run_sweep.py --airfoil 2412 --alphas -4 0 4 8 12 --model SST --jobs 2

  # grid-independence study at one angle (coarse / medium / fine)
  python cfd/run_sweep.py --alphas 10 --levels coarse medium fine

Results go to runs/<name>/results.csv; plot them with cfd/post.py.
Needs OpenFOAM (ESI/OpenFOAM.com v2206 or newer) sourced in the shell.
"""
from __future__ import annotations

import argparse
import csv
import re
import shutil
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from case import write_case  # noqa: E402
from mesh import MeshSpec  # noqa: E402


def _need_openfoam():
    if shutil.which("simpleFoam") is None or shutil.which("blockMesh") is None:
        sys.exit("OpenFOAM not found on PATH. Source it first, e.g.\n"
                 "  source /usr/lib/openfoam/openfoam2412/etc/bashrc\n"
                 "See README.md -> 'Install OpenFOAM'.")


def _run(cmd, case: Path, log: str):
    with open(case / f"log.{log}", "w") as fh:
        r = subprocess.run(cmd, cwd=case, stdout=fh, stderr=subprocess.STDOUT)
    if r.returncode != 0:
        raise RuntimeError(f"{' '.join(cmd)} failed in {case} (see log.{log})")


def read_coefficients(case: Path):
    """Parse forceCoeffs output -> dict of numpy arrays keyed by column name."""
    files = sorted((case / "postProcessing" / "forceCoeffs").glob("*/coefficient*.dat"))
    if not files:
        raise FileNotFoundError(f"no forceCoeffs output in {case}")
    header, rows = None, []
    for f in files:
        for line in f.read_text().splitlines():
            if line.startswith("#"):
                if "Time" in line:
                    header = line.lstrip("#").split()
                continue
            if line.strip():
                rows.append([float(v) for v in line.split()])
    data = np.array(rows)
    return {name: data[:, i] for i, name in enumerate(header)}


def summarise(case: Path, n_avg: int):
    c = read_coefficients(case)
    k = min(n_avg, len(c["Time"]))
    out = {"iterations": int(c["Time"][-1])}
    for key, name in (("Cl", "cl"), ("Cd", "cd"), ("CmPitch", "cm")):
        tail = c[key][-k:]
        out[name] = float(np.mean(tail))
        out[name + "_std"] = float(np.std(tail))
    return out


def latest_time(case: Path) -> Path:
    times = [d for d in case.iterdir() if d.is_dir() and d.name.replace(".", "", 1).isdigit() and d.name != "0"]
    if not times:
        raise FileNotFoundError(f"no solution written in {case}")
    return max(times, key=lambda d: float(d.name))


def init_from(case: Path, prev: Path):
    """Angle continuation: copy the converged internal fields of ``prev`` into
    ``case/0`` while keeping this case's boundary conditions (new freestream)."""
    src = latest_time(prev)
    for f in (case / "0").iterdir():
        old = src / f.name
        if not old.exists() or f.name == "nut":
            continue
        new_txt, old_txt = f.read_text(), old.read_text()
        m_new = re.search(r"internalField\s+[^;]*;", new_txt, re.S)
        m_old = re.search(r"internalField\s+[^;]*;", old_txt, re.S)
        if m_new and m_old:
            f.write_text(new_txt[:m_new.start()] + m_old.group(0) + new_txt[m_new.end():])


def run_case(case: Path, spec: MeshSpec, alpha: float, args, mesh_from: Path | None = None,
             start_from: Path | None = None):
    write_case(case, spec, alpha, model=args.model, max_iter=args.iters,
               n_proc=args.np, write_interval=args.iters)
    if start_from is not None:
        init_from(case, start_from)
    if mesh_from is not None:
        shutil.copytree(mesh_from / "constant" / "polyMesh", case / "constant" / "polyMesh")
    else:
        _run(["blockMesh"], case, "blockMesh")
        subprocess.run(["checkMesh"], cwd=case, stdout=open(case / "log.checkMesh", "w"),
                       stderr=subprocess.STDOUT)
    if args.np > 1:
        _run(["decomposePar", "-force"], case, "decomposePar")
        mpi = ["mpirun", "-np", str(args.np)]
        if start_from is None:
            _run(mpi + ["potentialFoam", "-writep", "-parallel"], case, "potentialFoam")
        _run(mpi + ["simpleFoam", "-parallel"], case, "simpleFoam")
        _run(["reconstructPar", "-latestTime"], case, "reconstructPar")
    else:
        if start_from is None:
            _run(["potentialFoam", "-writep"], case, "potentialFoam")
        _run(["simpleFoam"], case, "simpleFoam")
    return summarise(case, args.avg)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--airfoil", default="tmr0012", help="tmr0012 or a NACA 4/5-digit code (default tmr0012)")
    ap.add_argument("--alphas", type=float, nargs="+", default=[0.0, 10.0, 15.0])
    ap.add_argument("--re", type=float, default=6e6, help="chord Reynolds number")
    ap.add_argument("--model", choices=["SA", "SST"], default="SA")
    ap.add_argument("--levels", nargs="+", default=["medium"], choices=["coarse", "medium", "fine"])
    ap.add_argument("--farfield", type=float, default=50.0,
                    help="farfield radius and wake length in chords (default 50; larger reduces "
                         "the farfield drag error but needs more iterations)")
    ap.add_argument("--iters", type=int, default=3000, help="max SIMPLE iterations per case")
    ap.add_argument("--avg", type=int, default=500, help="average forces over the last N iterations")
    ap.add_argument("--np", type=int, default=1, help="MPI processes per case")
    ap.add_argument("--jobs", type=int, default=1, help="cases to run at the same time (only with --no-continuation)")
    ap.add_argument("--no-continuation", dest="continuation", action="store_false",
                    help="start every angle from potential flow instead of the neighbouring solution")
    ap.add_argument("--out", type=Path, default=None, help="output folder (default runs/<airfoil>_<model>_Re<re>)")
    args = ap.parse_args(argv)
    _need_openfoam()

    out = args.out or Path("runs") / f"{args.airfoil}_{args.model}_Re{args.re:.0e}".replace("+", "")
    out.mkdir(parents=True, exist_ok=True)
    rows = []
    for level in args.levels:
        spec = MeshSpec.level(level, airfoil=args.airfoil, reynolds=args.re,
                               farfield_radius=args.farfield, wake_length=args.farfield)
        cases = [(out / f"{level}_a{a:+05.1f}", a) for a in args.alphas]
        # Build the mesh once per level. Angles run in order of distance from
        # the first one; with --continuation (default) each angle starts from
        # the nearest converged neighbour, which is faster and avoids the
        # spurious separation an impulsive start can cause at high alpha.
        order = sorted(args.alphas, key=lambda x: abs(x - args.alphas[0]))
        cases = {a: out / f"{level}_a{a:+05.1f}" for a in order}
        results = {}
        first = order[0]
        t0 = time.time()
        print(f"[{level}] meshing + alpha={first:g} ...", flush=True)
        results[first] = run_case(cases[first], spec, first, args)
        print(f"    done in {time.time() - t0:.0f}s: cl={results[first]['cl']:.4f} cd={results[first]['cd']:.5f}", flush=True)

        def job(a):
            t = time.time()
            done = [x for x in results if x != a]
            prev = cases[min(done, key=lambda x: abs(x - a))] if (args.continuation and done) else None
            r = run_case(cases[a], spec, a, args, mesh_from=cases[first], start_from=prev)
            print(f"[{level}] alpha={a:g} done in {time.time() - t:.0f}s: cl={r['cl']:.4f} cd={r['cd']:.5f}", flush=True)
            return a, r

        rest = order[1:]
        if args.continuation or args.jobs == 1:
            for a in rest:                       # sequential: each needs its neighbour
                results[a] = job(a)[1]
        else:
            with ThreadPoolExecutor(max_workers=args.jobs) as ex:
                for a, r in ex.map(job, rest):
                    results[a] = r
        first_case = cases[first]
        cells = 0
        log =(first_case / "log.checkMesh").read_text() if (first_case / "log.checkMesh").exists() else ""
        for line in log.splitlines():
            if line.strip().startswith("cells:"):
                cells = int(line.split()[-1])
        for a in sorted(results):
            rows.append({"level": level, "cells": cells, "alpha": a, **results[a]})

    csv_path = out / "results.csv"
    with open(csv_path, "w", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)
    print(f"\nwrote {csv_path}")
    for r in rows:
        print(f"  {r['level']:>6}  alpha {r['alpha']:6.2f}  Cl {r['cl']:8.4f} ±{r['cl_std']:.4f}   "
              f"Cd {r['cd']:.5f} ±{r['cd_std']:.5f}   Cm {r['cm']:+.4f}")


if __name__ == "__main__":
    main()
