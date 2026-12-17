"""QA over the real pipeline output in output/ (skipped until the CLI has been run)."""
import json

import pytest

from conftest import OUTPUT
from test_cli import check_output

pytestmark = pytest.mark.skipif(not (OUTPUT / "summary.json").is_file(), reason="run the CLI first")


def test_full_output_is_consistent():
    n = json.loads((OUTPUT / "summary.json").read_text())["images"]
    cands, summary = check_output(OUTPUT, n)
    assert all(c["status"] == "candidate" for c in cands)
