"""Phase 5 verification: everything that can be checked without the solvers installed."""
import json
import math
import re
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from verify import calculix, cooling_openfoam, run  # noqa: E402

DESIGNS = sorted((ROOT / "verify" / "designs").glob("*.json"))


def test_every_design_file_loads_with_cases():
    assert len(DESIGNS) >= 8
    for f in DESIGNS:
        j = run.load_design(f)
        for c in j["verification"]["cases"]:
            assert c["solver"] in run.SOLVERS and c["concept"] and c["inputs"], (f.name, c["id"])


def test_load_design_rejects_other_files(tmp_path):
    p = tmp_path / "x.json"
    p.write_text(json.dumps({"schema": "something-else"}))
    with pytest.raises(ValueError, match="not a VEDA design"):
        run.load_design(p)
    p.write_text(json.dumps({"schema": "veda-design/1", "verification": {"status": "not verified"}}))
    with pytest.raises(ValueError, match="no verification cases"):
        run.load_design(p)


def test_cantilever_deck_is_well_formed():
    deck, tip = calculix.cantilever_deck(500, 30, 2, 69000, 100, n_el=10)
    nodes = re.search(r"\*NODE\n(.*?)\n\*", deck, re.S).group(1).splitlines()
    elems = re.search(r"\*ELEMENT[^\n]*\n(.*?)\n\*", deck, re.S).group(1).splitlines()
    assert len(nodes) == 21 and len(elems) == 10 and tip == 21
    assert f"{tip}, 3, -100.000000" in deck and "SECTION=PIPE" in deck and "15.000000, 2.000000" in deck


def test_ladder_loads_add_up_and_supports_are_on_the_axles():
    deck, mid = calculix.ladder_deck(120, 4, 2880, 950, 60000, 205000)
    loads = re.search(r"\*CLOAD\n(.*?)\n\*", deck, re.S).group(1).splitlines()
    assert sum(float(l.split(",")[2]) for l in loads) == pytest.approx(-60000, rel=1e-9)
    coords = {int(l.split(",")[0]): tuple(float(x) for x in l.split(",")[1:]) for l in re.search(r"\*NODE\n(.*?)\n\*", deck, re.S).group(1).splitlines()}
    z_fixed = [int(l.split(",")[0]) for l in deck.split("*BOUNDARY\n")[1].split("*STEP")[0].splitlines() if l.split(",")[1].strip() == "3"]
    assert sorted({coords[n][0] for n in z_fixed}) == [0.0, 2880.0]
    assert coords[mid][0] == pytest.approx(1440)
    assert len(coords) == len(set(coords.values())), "cross members must share nodes with the rails"


def test_frd_and_dat_parsers():
    frd = "\n".join([
        "    1PSTRESS", " -4  STRESS      6    1",
        " -1         1" + "".join(f"{v:12.5E}" for v in (100, 0, 0, 0, 0, 0)),
        " -1         2" + "".join(f"{v:12.5E}" for v in (0, 0, 0, 10, 0, 0)),
        " -3",
        " -4  DISP        4    1", " -1         1" + "".join(f"{v:12.5E}" for v in (5e3, 0, 0, 0, 0, 0)), " -3"])
    assert calculix.parse_frd_stress(frd) == pytest.approx(100.0)   # von Mises of a uniaxial 100 MPa; DISP block ignored
    dat = "\n displacements (vx,vy,vz) for set NALL and time  0.1000000E+01\n\n         1  0.000000E+00  0.000000E+00  0.000000E+00\n        21  1.0E-03  0.0E+00 -2.5E+00\n"
    assert calculix.parse_dat_disp(dat)[21] == (1e-3, 0.0, -2.5)


def test_cylinder_mesh_blocks_and_patches():
    txt = cooling_openfoam.block_mesh(0.018)
    assert txt.count("hex (") == 12 and txt.count("arc ") == 8
    for p in ("inlet", "outlet", "sides", "cell", "frontAndBack"):
        assert re.search(rf"\n    {p}\n", txt)
    # every hex is counter-clockwise seen from +z (blockMesh rejects inside-out blocks)
    verts = [tuple(float(x) for x in m.split()) for m in re.findall(r"\n    \(([-\d.e ]+)\)", txt.split("blocks")[0])]
    for h in re.findall(r"hex \(([\d ]+)\)", txt):
        ids = [int(x) for x in h.split()][:4]
        p = [verts[i] for i in ids]
        area2 = sum(p[i][0] * p[(i + 1) % 4][1] - p[(i + 1) % 4][0] * p[i][1] for i in range(4))
        assert area2 > 0, h


def test_air_properties_and_correlation():
    a = cooling_openfoam.air(25)
    assert a["rho"] == pytest.approx(1.184, rel=0.01) and a["nu"] == pytest.approx(1.56e-5, rel=0.03) and a["Pr"] == pytest.approx(0.71, abs=0.02)
    # Incropera example range: Re 1e4, Pr 0.7 -> Nu about 50-55
    assert 45 < cooling_openfoam.churchill_bernstein(1e4, 0.7) < 60


def test_merge_keeps_results_a_later_run_skipped():
    old = {"cases": [{"id": "a", "status": "ok", "verified": {"x": 1}}], "solvers": {"pybamm": "PyBaMM 1"}, "validation": {}}
    new = {"cases": [{"id": "a", "status": "skipped"}, {"id": "b", "status": "ok", "verified": {"y": 2}}], "solvers": {"calculix": "CalculiX"}, "validation": {}}
    m = run.merge(old, new)
    assert [c["status"] for c in m["cases"]] == ["ok", "ok"] and m["fidelity"] == "verified" and set(m["solvers"]) == {"pybamm", "calculix"}


def test_published_results_match_their_designs():
    idx = json.loads((ROOT / "web" / "verified" / "index.json").read_text(encoding="utf-8"))
    keys = {run.load_design(f)["verification"]["key"] for f in DESIGNS}
    for item in idx["designs"]:
        assert item["key"] in keys, f"{item['key']} has no design file in verify/designs"
        res = json.loads((ROOT / "web" / "verified" / f"{item['key']}.json").read_text(encoding="utf-8"))
        for c in res["cases"]:
            assert c["status"] in ("ok", "warn", "skipped", "unsupported", "error")
            if c["status"] in ("ok", "warn"):
                assert c.get("verified") and c.get("note"), c["id"]


def test_pybamm_scooter_cell_runs():
    pytest.importorskip("pybamm")
    from verify import battery_pybamm
    j = run.load_design(ROOT / "verify" / "designs" / "battery-scooter.json")
    c = next(c for c in j["verification"]["cases"] if c["id"] == "cell-heat-peak")
    r = battery_pybamm.run_case(c)
    assert r["status"] == "ok" and c["inputs"]["ambientC"] < r["verified"]["tEndC"] < 80


def test_frd_displacement_fallback():
    frd = "\n".join([" -4  DISP        4    1",
                     " -1         1" + "".join(f"{v:12.5E}" for v in (0.1, 0, -2.5)),
                     " -1         2" + "".join(f"{v:12.5E}" for v in (0, 0, 1.0)), " -3"])
    assert calculix.parse_frd_disp(frd) == pytest.approx(2.5)
    assert calculix._deflection(frd, "", 41) == pytest.approx(2.5)   # an empty .dat (as on the CI build) falls back to the .frd
