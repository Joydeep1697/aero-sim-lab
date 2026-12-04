"""The landing page's CFD validation numbers must come from the run files, never typed by hand."""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "cfd"))

import publish_site  # noqa: E402


def test_site_json_matches_the_run():
    on_disk = json.loads(publish_site.OUT.read_text(encoding="utf-8"))
    assert on_disk == publish_site.build(), "run python cfd/publish_site.py to refresh web/verified/naca0012-cfd.json"


def test_landing_page_has_no_typed_results():
    html = (ROOT / "web" / "index.html").read_text(encoding="utf-8")
    assert "CFD_RESULTS=[" not in html and "CFD_NOTE=" not in html and "const REF=[" not in html
