"""Trace a binary glyph mask to SVG path data (potrace algorithm, pure-Python `potracer`)."""

from __future__ import annotations

import re

import numpy as np
import potrace

PATH_RE = re.compile(r"^[MLQCZmlqcz0-9 .,\-]+$")
MAX_PATH_LEN = 400_000


def _fmt(v: float) -> str:
    s = f"{v:.2f}".rstrip("0").rstrip(".")
    return "0" if s in ("-0", "") else s


def trace_mask(mask: np.ndarray, turdsize: int = 4, alphamax: float = 1.0, opttolerance: float = 0.2) -> str:
    """Return path data using only M, C, L, Z with absolute coords clamped to [0, w] x [0, h].

    mask: bool array, True = ink. Coordinates: x = column, y = row (SVG convention).
    Holes come out as separate subpaths; render with fill-rule="evenodd".
    """
    mask = np.asarray(mask, dtype=bool)
    h, w = mask.shape
    if not mask.any():
        return ""
    # potracer's Bitmap inverts its input: False pixels are traced.
    bm = potrace.Bitmap(~mask)
    plist = bm.trace(turdsize=turdsize, alphamax=alphamax, opticurve=True, opttolerance=opttolerance)

    def pt(p) -> str:
        x = min(max(float(p.x), 0.0), float(w))
        y = min(max(float(p.y), 0.0), float(h))
        return f"{_fmt(x)} {_fmt(y)}"

    parts: list[str] = []
    for curve in plist:
        parts.append("M" + pt(curve.start_point))
        for seg in curve.segments:
            if seg.is_corner:
                parts.append("L" + pt(seg.c) + "L" + pt(seg.end_point))
            else:
                parts.append("C" + pt(seg.c1) + " " + pt(seg.c2) + " " + pt(seg.end_point))
        parts.append("Z")
    return "".join(parts)


def path_is_valid(d: str) -> bool:
    return bool(d) and len(d) <= MAX_PATH_LEN and PATH_RE.match(d) is not None


def svg_document(d: str, w: int, h: int) -> str:
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}">'
        f'<path fill="#000" fill-rule="evenodd" d="{d}"/></svg>\n'
    )
