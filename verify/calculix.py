"""Frame and arm stress with CalculiX (ccx), for the 'calculix' cases in a VEDA design JSON.

Units in every deck: mm, N, MPa (so E is in MPa and stresses come out in MPa).
Beams are quadratic B32R elements; CalculiX expands them into 3D bricks, and the nodal stresses written to the
.frd file are read back as the peak von Mises stress. Deflections come from the beam nodes in the .dat file.

validate() runs a textbook cantilever first: if CalculiX does not match P L^3 / 3EI and M c / I there,
no design result from this run is trusted.
"""
from __future__ import annotations

import math
import os
import re
import shutil
import subprocess
from pathlib import Path


def ccx_path() -> str | None:
    return shutil.which("ccx") or shutil.which("ccx_2.21") or shutil.which("ccx_2.20")


def version() -> str:
    exe = ccx_path()
    if not exe:
        return "CalculiX (not installed)"
    try:
        out = subprocess.run([exe, "-v"], capture_output=True, text=True, timeout=30).stdout
        m = re.search(r"[Vv]ersion\s*([\d.]+)", out)
        return "CalculiX " + (m.group(1) if m else "ccx")
    except Exception:
        return "CalculiX ccx"


# ------------------------------------------------------------------ decks
def _line(nodes, start, end, n_el, first_node, first_el, elset):
    """Straight run of n_el B32R elements from start to end (3D points, mm). Returns node lines, element lines, node ids."""
    ids = []
    out_n, out_e = [], []
    for k in range(2 * n_el + 1):
        f = k / (2 * n_el)
        p = [start[i] + (end[i] - start[i]) * f for i in range(3)]
        nid = nodes.get(tuple(round(x, 6) for x in p))
        if nid is None:
            nid = first_node + len(out_n)
            nodes[tuple(round(x, 6) for x in p)] = nid
            out_n.append(f"{nid}, {p[0]:.6f}, {p[1]:.6f}, {p[2]:.6f}")
        ids.append(nid)
    for e in range(n_el):
        a, m, b = ids[2 * e], ids[2 * e + 1], ids[2 * e + 2]
        out_e.append(f"{first_el + e}, {a}, {m}, {b}")
    return out_n, out_e, ids


def _consistent_loads(ids, w_per_mm, seg_len):
    """Equivalent nodal loads for a uniform line load on quadratic elements: ends L/6, middle 2L/3."""
    f = {}
    for e in range(0, len(ids) - 1, 2):
        a, m, b = ids[e], ids[e + 1], ids[e + 2]
        f[a] = f.get(a, 0) + w_per_mm * seg_len / 6
        f[m] = f.get(m, 0) + w_per_mm * seg_len * 2 / 3
        f[b] = f.get(b, 0) + w_per_mm * seg_len / 6
    return f


def cantilever_deck(length_mm, od_mm, wall_mm, e_mpa, tip_n, n_el=20) -> tuple[str, int]:
    nodes = {}
    nl, el, ids = _line(nodes, (0, 0, 0), (length_mm, 0, 0), n_el, 1, 1, "EARM")
    deck = ["*HEADING", "VEDA arm cantilever", "*NODE", *nl,
            "*ELEMENT, TYPE=B32R, ELSET=EARM", *el,
            "*MATERIAL, NAME=M", "*ELASTIC", f"{e_mpa:.1f}, 0.3",
            "*BEAM SECTION, ELSET=EARM, MATERIAL=M, SECTION=PIPE", f"{od_mm / 2:.6f}, {wall_mm:.6f}", "0., 1., 0.",
            "*BOUNDARY", f"{ids[0]}, 1, 6, 0.",
            "*STEP", "*STATIC",
            "*CLOAD", f"{ids[-1]}, 3, {-tip_n:.6f}",
            "*NODE PRINT, NSET=NALL", "U",
            "*NODE FILE", "U", "*EL FILE", "S",
            "*END STEP"]
    return "\n".join(deck) + "\n", ids[-1]


def ladder_deck(rail_mm, wall_mm, wb_mm, gap_mm, total_n, e_mpa, n_el=24) -> tuple[str, int]:
    """Two box rails on the axles, three cross members (front, middle, rear), total_n spread evenly on both rails."""
    nodes, nl_all, el_all = {}, [], []
    rails = []
    for side, y in (("L", -gap_mm / 2), ("R", gap_mm / 2)):
        nl, el, ids = _line(nodes, (0, y, 0), (wb_mm, y, 0), n_el, 1 + len(nodes), 1 + len(el_all), "ERAIL")
        nl_all += nl; el_all += el; rails.append(ids)
    n_rail_el = len(el_all)
    cross_ids = []
    for x in (0, wb_mm / 2, wb_mm):
        nl, el, ids = _line(nodes, (x, -gap_mm / 2, 0), (x, gap_mm / 2, 0), 4, 1 + len(nodes), 1 + len(el_all), "ECROSS")
        nl_all += nl; el_all += el; cross_ids.append(ids)
    seg = wb_mm / n_el
    loads = {}
    for ids in rails:
        for k, v in _consistent_loads(ids, total_n / 2 / wb_mm, seg).items():
            loads[k] = loads.get(k, 0) + v
    mid = rails[0][len(rails[0]) // 2]
    deck = ["*HEADING", "VEDA ladder frame", "*NODE", *nl_all,
            "*ELEMENT, TYPE=B32R, ELSET=ERAIL", *el_all[:n_rail_el],
            "*ELEMENT, TYPE=B32R, ELSET=ECROSS", *el_all[n_rail_el:],
            "*MATERIAL, NAME=M", "*ELASTIC", f"{e_mpa:.1f}, 0.3",
            # BOX: width a, height b, then the four wall thicknesses
            "*BEAM SECTION, ELSET=ERAIL, MATERIAL=M, SECTION=BOX", f"{rail_mm:.4f}, {rail_mm:.4f}, {wall_mm:.4f}, {wall_mm:.4f}, {wall_mm:.4f}, {wall_mm:.4f}", "0., 1., 0.",
            "*BEAM SECTION, ELSET=ECROSS, MATERIAL=M, SECTION=BOX", f"{rail_mm:.4f}, {rail_mm:.4f}, {wall_mm:.4f}, {wall_mm:.4f}, {wall_mm:.4f}, {wall_mm:.4f}", "1., 0., 0.",
            "*BOUNDARY",
            # rails rest on the axles (vertical support at the four corners); two more pins stop rigid sliding and spin
            *[f"{ids[0]}, 3, 3, 0." for ids in rails], *[f"{ids[-1]}, 3, 3, 0." for ids in rails],
            f"{rails[0][0]}, 1, 2, 0.", f"{rails[0][-1]}, 2, 2, 0.",
            "*STEP", "*STATIC", "*CLOAD", *[f"{n}, 3, {-v:.6f}" for n, v in sorted(loads.items())],
            "*NODE PRINT, NSET=NALL", "U",
            "*NODE FILE", "U", "*EL FILE", "S",
            "*END STEP"]
    return "\n".join(deck) + "\n", mid


# ------------------------------------------------------------------ results
def parse_frd_stress(text: str) -> float:
    """Peak von Mises stress over all nodal stress records in a .frd file (MPa in these decks)."""
    peak, inside = 0.0, False
    for line in text.splitlines():
        if line.startswith("    1PSTRESS") or line.lstrip().startswith("-4  STRESS"):
            inside = True
            continue
        if inside and line.startswith(" -3"):
            inside = False
            continue
        if inside and line.startswith(" -1"):
            body = line[13:]
            vals = [float(body[i:i + 12]) for i in range(0, len(body.rstrip()), 12) if body[i:i + 12].strip()]
            if len(vals) >= 6:
                sx, sy, sz, sxy, syz, szx = vals[:6]
                vm = math.sqrt(0.5 * ((sx - sy) ** 2 + (sy - sz) ** 2 + (sz - sx) ** 2) + 3 * (sxy ** 2 + syz ** 2 + szx ** 2))
                peak = max(peak, vm)
    return peak


def parse_frd_disp(text: str) -> float:
    """Largest vertical (z) displacement over all nodes in the DISP block of a .frd file (mm here).
    CalculiX expands beams into 3D bricks; the beam's sag is the largest z movement of any node."""
    peak, inside = 0.0, False
    for line in text.splitlines():
        if line.lstrip().startswith("-4  DISP"):
            inside = True
            continue
        if inside and line.startswith(" -3"):
            break
        if inside and line.startswith(" -1"):
            body = line[13:]
            vals = [float(body[i:i + 12]) for i in range(0, len(body.rstrip()), 12) if body[i:i + 12].strip()]
            if len(vals) >= 3:
                peak = max(peak, abs(vals[2]))
    return peak


def parse_dat_disp(text: str) -> dict[int, tuple[float, float, float]]:
    out, inside = {}, False
    for line in text.splitlines():
        if "displacements (vx,vy,vz)" in line:
            inside = True
            continue
        if inside:
            parts = line.split()
            if len(parts) == 4:
                try:
                    out[int(parts[0])] = (float(parts[1]), float(parts[2]), float(parts[3]))
                    continue
                except ValueError:
                    pass
            if parts and out:
                inside = False
    return out


def _run(deck: str, work: Path, name: str) -> tuple[str, str]:
    exe = ccx_path()
    if not exe:
        raise RuntimeError("CalculiX (ccx) is not installed")
    work.mkdir(parents=True, exist_ok=True)
    (work / f"{name}.inp").write_text(deck)
    env = dict(os.environ, OMP_NUM_THREADS="1")
    p = subprocess.run([exe, "-i", name], cwd=work, capture_output=True, text=True, timeout=600, env=env)
    (work / f"log.ccx_{name}").write_text(p.stdout + p.stderr)
    if p.returncode != 0 or not (work / f"{name}.frd").exists():
        raise RuntimeError("ccx failed: " + (p.stdout + p.stderr)[-600:])
    return (work / f"{name}.frd").read_text(errors="replace"), (work / f"{name}.dat").read_text(errors="replace")


def _deflection(frd: str, dat: str, node: int) -> float:
    beam = parse_dat_disp(dat)
    if node in beam:
        return abs(beam[node][2])
    u = parse_frd_disp(frd)
    if u <= 0:
        raise RuntimeError("no displacements in the CalculiX output")
    return u


# ------------------------------------------------------------------ cases
def validate(work: Path) -> dict:
    """Textbook cantilever: 500 mm aluminium tube, 30 x 2 mm, 100 N at the tip."""
    L, D, t, E, P = 500.0, 30.0, 2.0, 69000.0, 100.0
    I = math.pi / 64 * (D ** 4 - (D - 2 * t) ** 4)
    want_tip, want_s = P * L ** 3 / (3 * E * I), P * L * (D / 2) / I
    deck, tip = cantilever_deck(L, D, t, E, P)
    frd, dat = _run(deck, work / "validate", "cantilever")
    got_tip = _deflection(frd, dat, tip)
    got_s = parse_frd_stress(frd)
    ok = abs(got_tip / want_tip - 1) < 0.05 and abs(got_s / want_s - 1) < 0.10
    return {"status": "ok" if ok else "fail", "tipMm": [round(got_tip, 4), round(want_tip, 4)], "stressMpa": [round(got_s, 2), round(want_s, 2)],
            "note": "Cantilever check against beam theory (CalculiX vs textbook): tip deflection within 5%, root stress within 10%."}


def run_case(case: dict, work: Path) -> dict:
    inp = case["inputs"]
    if case["id"] == "arm-3g":
        if not inp.get("eGpa"):
            return {"status": "unsupported", "note": "Unknown arm material."}
        deck, tip = cantilever_deck(inp["lengthM"] * 1000, inp["odMm"], inp["wallMm"], inp["eGpa"] * 1000, inp["tipLoadN"])
        frd, dat = _run(deck, work / case["id"], "arm")
        s, u = parse_frd_stress(frd), _deflection(frd, dat, tip)
        sf = inp["strengthMpa"] / s if s > 0 else None
        return {"status": "ok", "verified": {"stressMpa": round(s, 2), "tipMm": round(u, 3)},
                "note": f"CalculiX B32R pipe beam, root clamped, {inp['tipLoadN']:.1f} N at the motor. Safety factor {sf:.1f} on {inp['strengthMpa']:.0f} MPa." if sf else "CalculiX B32R pipe beam."}
    if case["id"] == "frame-3g":
        W = inp["testMassKg"] * 9.81 * inp["gLoad"]
        deck, mid = ladder_deck(inp["railMm"], inp["wallMm"], inp["wheelbaseM"] * 1000, max(300.0, inp["railGapM"] * 1000), W, inp["eGpa"] * 1000)
        frd, dat = _run(deck, work / case["id"], "frame")
        s, u = parse_frd_stress(frd), _deflection(frd, dat, mid)
        return {"status": "ok", "verified": {"stressMpa": round(s, 1), "deflMm": round(u, 2)},
                "note": f"CalculiX B32R box-section ladder ({inp['railMm']} x {inp['wallMm']} mm rails, three cross members). {inp['loadCase']}. "
                        f"The concept puts the whole load at mid-wheelbase, which gives twice the bending moment of an even spread."}
    return {"status": "unsupported", "note": f"No CalculiX model for case {case['id']}."}
