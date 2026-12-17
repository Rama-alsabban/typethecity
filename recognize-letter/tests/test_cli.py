"""End-to-end CLI on real photos (2 with --limit, 1 HEIC with --only) into a temp folder."""
import hashlib
import json
import re
import xml.etree.ElementTree as ET

import pytest

from recognize_letter.cli import main
from recognize_letter.loader import list_images
from recognize_letter.pipeline import ID_RE

from conftest import DATA

pytestmark = pytest.mark.skipif(not DATA.is_dir(), reason="no photo folder")
WORKER_RE = re.compile(r"^[MLQCZmlqcz0-9 .,\-]+$")


def digest(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()


def check_output(out, n_images):
    cands = json.loads((out / "candidates.json").read_text())
    summary = json.loads((out / "summary.json").read_text())
    assert summary["images"] == n_images
    assert summary["total_letters"] == len(cands)
    assert set(summary["found_AZ"]) | set(summary["missing_AZ"]) == set("ABCDEFGHIJKLMNOPQRSTUVWXYZ")
    ids = [c["id"] for c in cands]
    assert len(ids) == len(set(ids))
    for c in cands:
        assert ID_RE.match(c["id"]), c["id"]
        assert c["id"].startswith(c["ch"] + ("l" if c["lc"] else "u") + "_" + c["src"] + "_")
        assert "_" not in c["src"]
        assert c["ch"] in "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789ÑÇ"
        assert WORKER_RE.match(c["d"]) and len(c["d"]) <= 400_000
        nums = [float(x) for x in re.findall(r"-?\d+(?:\.\d+)?", c["d"])]
        assert min(nums[0::2]) >= 0 and max(nums[0::2]) <= c["w"]
        assert min(nums[1::2]) >= 0 and max(nums[1::2]) <= c["h"]
        assert 0 < c["confidence"] <= 1
        assert len(c["bbox"]) == 4 and c["source"]
        svg = ET.parse(out / c["svg"]).getroot()
        assert svg.get("viewBox") == f"0 0 {c['w']} {c['h']}"
        assert list(svg)[0].get("d") == c["d"]
        assert (out / "by-letter" / c["ch"] / f"{c['id']}.svg").is_file()
    for r in summary["per_image"]:
        stem = r["source"].rsplit(".", 1)[0]
        assert (out / stem / "preview.jpg").is_file()
        up = out / "upload" / f"{stem}.json"
        if r["letters"]:
            body = json.loads(up.read_text())
            assert set(body) == {"src", "letters"} and body["src"] == r["src"]
            assert 0 < len(body["letters"]) <= 120
            for L in body["letters"]:
                assert set(L) == {"ch", "lc", "w", "h", "d"}
                assert WORKER_RE.match(L["d"])
    return cands, summary


def test_cli_limit_two_images(tmp_path):
    imgs = list_images(DATA)[:2]
    before = {p: digest(p) for p in imgs}
    code = main(["--input", str(DATA), "--output", str(tmp_path), "--limit", "2", "--workers", "2"])
    assert code == 0
    cands, summary = check_output(tmp_path, 2)
    assert summary["total_letters"] > 0
    assert {p: digest(p) for p in imgs} == before  # inputs untouched


def test_cli_only_heic(tmp_path):
    heic = next(p for p in list_images(DATA) if p.suffix.lower() == ".heic")
    code = main(["--input", str(DATA), "--output", str(tmp_path), "--only", heic.name, "--workers", "1",
                 "--min-confidence", "0.5"])
    assert code == 0
    check_output(tmp_path, 1)


def test_cli_rejects_output_inside_input(tmp_path):
    assert main(["--input", str(tmp_path), "--output", str(tmp_path / "x")]) == 2
