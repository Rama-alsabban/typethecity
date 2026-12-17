"""Path data validity and SVG well-formedness (synthetic masks only; nothing is written to output/)."""
import re
import xml.etree.ElementTree as ET

import cv2
import numpy as np

from recognize_letter.trace import MAX_PATH_LEN, PATH_RE, path_is_valid, svg_document, trace_mask

WORKER_RE = re.compile(r"^[MLQCZmlqcz0-9 .,\-]+$")  # copied from the Worker contract


def ring_mask():
    m = np.zeros((120, 100), np.uint8)
    cv2.circle(m, (50, 60), 45, 1, -1)
    cv2.circle(m, (50, 60), 20, 0, -1)
    return m.astype(bool)


def numbers(d):
    return [float(x) for x in re.findall(r"-?\d+(?:\.\d+)?", d)]


def test_path_matches_worker_regex():
    d = trace_mask(ring_mask())
    assert d and WORKER_RE.match(d)
    assert PATH_RE.pattern == WORKER_RE.pattern
    assert path_is_valid(d)
    assert set(re.findall(r"[A-Za-z]", d)) <= set("MLCQZ")


def test_coordinates_inside_box_and_hole_is_separate_subpath():
    m = ring_mask()
    h, w = m.shape
    d = trace_mask(m)
    xs, ys = numbers(d)[0::2], numbers(d)[1::2]
    assert min(xs) >= 0 and max(xs) <= w
    assert min(ys) >= 0 and max(ys) <= h
    assert d.count("M") == 2  # outer contour + hole (rendered with evenodd)


def test_orientation_x_is_column_y_is_row():
    m = np.zeros((100, 60), bool)
    m[10:90, 5:15] = True  # tall bar on the left
    d = trace_mask(m)
    xs, ys = numbers(d)[0::2], numbers(d)[1::2]
    assert max(xs) <= 16 and min(xs) >= 4
    assert min(ys) <= 11 and max(ys) >= 89


def test_empty_mask_gives_empty_path_and_is_invalid():
    assert trace_mask(np.zeros((10, 10), bool)) == ""
    assert not path_is_valid("")


def test_invalid_paths_rejected():
    assert not path_is_valid("M0 0 A 1 1 0 0 0 5 5Z")
    assert not path_is_valid("M0 0L1e5 3Z")
    assert not path_is_valid("M0 0L1 1Z" * (MAX_PATH_LEN // 8 + 1))


def test_svg_well_formed():
    m = ring_mask()
    h, w = m.shape
    doc = svg_document(trace_mask(m), w, h)
    root = ET.fromstring(doc)
    assert root.tag == "{http://www.w3.org/2000/svg}svg"
    assert root.get("viewBox") == f"0 0 {w} {h}"
    assert root.get("width") == str(w) and root.get("height") == str(h)
    paths = list(root)
    assert len(paths) == 1
    p = paths[0]
    assert p.get("fill") == "#000" and p.get("fill-rule") == "evenodd"
    assert WORKER_RE.match(p.get("d"))
