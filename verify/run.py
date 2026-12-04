"""Run the high-fidelity checks on exported VEDA designs and write the results the site shows.

    python -m verify.run verify/designs/*.json             # every solver that is installed
    python -m verify.run my-design.json --only pybamm      # one solver
    python -m verify.run my-design.json --out web/verified --work build/verify

Input: the design JSON from a VEDA build pack (schema veda-design/1). Its "verification" block lists the cases,
with every solver input and the concept estimate. Output: web/verified/<key>.json per design and
web/verified/index.json listing them. A solver that is missing marks its cases 'skipped', never 'ok'.
"""
from __future__ import annotations

import argparse
import datetime as dt
import glob
import json
import sys
import traceback
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOLVERS = ("pybamm", "calculix", "openfoam")


def load_design(path: Path) -> dict:
    j = json.loads(Path(path).read_text(encoding="utf-8"))
    if j.get("schema") != "veda-design/1":
        raise ValueError(f"{path}: not a VEDA design file (schema {j.get('schema')!r})")
    v = j.get("verification") or {}
    if not v.get("key") or not isinstance(v.get("cases"), list):
        raise ValueError(f"{path}: no verification cases; export it again from VEDA (build pack -> design JSON)")
    return j


def _pybamm_ok() -> bool:
    try:
        import pybamm  # noqa: F401
        return True
    except Exception:
        return False


def run_design(j: dict, work: Path, only: set[str], log=print) -> dict:
    from . import calculix, cooling_openfoam

    have = {"pybamm": _pybamm_ok(), "calculix": calculix.ccx_path() is not None, "openfoam": cooling_openfoam.available()}
    versions, out_cases, validation = {}, [], {}
    key = j["verification"]["key"]
    if have["calculix"] and "calculix" in only and any(c["solver"] == "calculix" for c in j["verification"]["cases"]):
        try:
            validation["calculix"] = calculix.validate(work / key)
            log(f"  calculix validation: {validation['calculix']['status']} {validation['calculix']}")
        except Exception as e:
            validation["calculix"] = {"status": "error", "note": str(e)[-400:]}
    for c in j["verification"]["cases"]:
        res = {"id": c["id"], "solver": c["solver"], "title": c["title"], "concept": c["concept"], "units": c.get("units", {}), "labels": c.get("labels", {})}
        if c["solver"] not in only:
            continue
        if not have.get(c["solver"]):
            res.update(status="skipped", note=f"{c['solver']} is not installed here; the verify workflow on GitHub runs it.")
        elif c["solver"] == "calculix" and validation.get("calculix", {}).get("status") != "ok":
            res.update(status="error", note="CalculiX failed its own cantilever check, so this result is not trusted.")
        else:
            try:
                if c["solver"] == "pybamm":
                    from . import battery_pybamm
                    r = battery_pybamm.run_case(c); versions["pybamm"] = battery_pybamm.version()
                elif c["solver"] == "calculix":
                    r = calculix.run_case(c, work / key); versions["calculix"] = calculix.version()
                else:
                    r = cooling_openfoam.run_case(c, work / key); versions["openfoam"] = cooling_openfoam.version()
                res.update(r)
            except Exception as e:
                res.update(status="error", note=f"{type(e).__name__}: {str(e)[-400:]}")
                traceback.print_exc()
        log(f"  {c['id']}: {res.get('status')} concept {c['concept']} verified {res.get('verified')}")
        out_cases.append(res)
    ran = [c for c in out_cases if c.get("status") in ("ok", "warn")]
    return {
        "schema": "veda-verified/1", "key": key, "lab": j.get("lab"), "title": j.get("title"),
        "fidelity": "verified" if ran else "concept estimate",
        "ran": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
        "design": j.get("design"), "climate": j.get("climate"),
        "solvers": versions, "validation": validation, "cases": out_cases,
    }


def merge(old: dict | None, new: dict) -> dict:
    """Keep earlier results for cases this run skipped (e.g. PyBaMM run locally, CalculiX later on CI)."""
    if not old:
        return new
    prev = {c["id"]: c for c in old.get("cases", [])}
    cases = []
    for c in new["cases"]:
        p = prev.pop(c["id"], None)
        cases.append(p if c.get("status") == "skipped" and p and p.get("status") in ("ok", "warn") else c)
    cases += list(prev.values())
    out = dict(new, cases=cases, solvers=dict(old.get("solvers", {}), **new.get("solvers", {})),
               validation=dict(old.get("validation", {}), **new.get("validation", {})))
    out["fidelity"] = "verified" if any(c.get("status") in ("ok", "warn") for c in cases) else "concept estimate"
    return out


def write_index(out: Path) -> None:
    items = []
    for f in sorted(out.glob("*.json")):
        if f.name in ("index.json",) or f.name.endswith("-cfd.json"):
            continue
        j = json.loads(f.read_text(encoding="utf-8"))
        if j.get("schema") != "veda-verified/1" or not j.get("key"):
            continue
        items.append({"key": j["key"], "lab": j.get("lab"), "title": j.get("title"), "ran": j.get("ran"),
                      "cases": {c["id"]: c.get("status") for c in j.get("cases", [])}})
    (out / "index.json").write_text(json.dumps({"schema": "veda-verified-index/1", "designs": items}, indent=1) + "\n", encoding="utf-8")


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("designs", nargs="+")
    ap.add_argument("--out", default=str(ROOT / "web" / "verified"))
    ap.add_argument("--work", default=str(ROOT / "build" / "verify"))
    ap.add_argument("--only", action="append", choices=SOLVERS)
    a = ap.parse_args(argv)
    only = set(a.only or SOLVERS)
    out, work = Path(a.out), Path(a.work)
    out.mkdir(parents=True, exist_ok=True)
    files = [Path(p) for pat in a.designs for p in (glob.glob(pat) or [pat])]
    bad = 0
    for f in files:
        j = load_design(f)
        print(f"{f}: {j['verification']['key']} ({j.get('title')})")
        res = run_design(j, work, only)
        target = out / f"{res['key']}.json"
        old = json.loads(target.read_text(encoding="utf-8")) if target.exists() else None
        res = merge(old, res)
        target.write_text(json.dumps(res, indent=1) + "\n", encoding="utf-8")
        bad += sum(1 for c in res["cases"] if c.get("status") == "error")
    write_index(out)
    print(f"wrote {out}")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
