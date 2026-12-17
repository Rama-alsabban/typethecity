"""Text detection + recognition with Apple Vision (VNRecognizeTextRequest, macOS only).

Runs on the Neural Engine, on this Mac, nothing leaves the machine. Returns the same
OcrLine / OcrChar structures as ocr.py so the rest of the pipeline is shared.
"""

from __future__ import annotations

import io

import numpy as np
from PIL import Image

from .ocr import OcrChar, OcrLine

LANGUAGES = ["es-ES", "ca-ES", "en-US", "fr-FR", "it-IT", "de-DE", "pt-BR"]


def available() -> bool:
    try:
        import Vision  # noqa: F401
        return True
    except ImportError:
        return False


def _quad(obs, w: int, h: int) -> np.ndarray:
    """Vision corners are normalised with the origin bottom-left; return 4x2 image coords TL, TR, BR, BL."""
    pts = [obs.topLeft(), obs.topRight(), obs.bottomRight(), obs.bottomLeft()]
    return np.array([[p.x * w, (1.0 - p.y) * h] for p in pts], dtype=np.float64)


def run_vision(rgb: np.ndarray, min_text_height: float = 0.008) -> list[OcrLine]:
    import Vision
    from Foundation import NSData

    h, w = rgb.shape[:2]
    buf = io.BytesIO()
    Image.fromarray(rgb).save(buf, "PNG")
    data = NSData.dataWithBytes_length_(buf.getvalue(), len(buf.getvalue()))

    req = Vision.VNRecognizeTextRequest.alloc().init()
    req.setRecognitionLevel_(Vision.VNRequestTextRecognitionLevelAccurate)
    # No language correction: it would "fix" a sign into a dictionary word,
    # and the label must match the letter that is actually painted.
    req.setUsesLanguageCorrection_(False)
    req.setRecognitionLanguages_(LANGUAGES)
    req.setMinimumTextHeight_(min_text_height)
    handler = Vision.VNImageRequestHandler.alloc().initWithData_options_(data, None)
    ok, err = handler.performRequests_error_([req], None)
    if not ok:
        raise RuntimeError(f"Vision failed: {err}")

    lines: list[OcrLine] = []
    for obs in req.results() or []:
        cands = obs.topCandidates_(1)
        if not cands:
            continue
        top = cands[0]
        text = str(top.string())
        score = float(top.confidence())
        chars: list[OcrChar] = []
        for i, c in enumerate(text):
            if c.isspace():
                chars.append(OcrChar(c, score, None))
                continue
            box, _ = top.boundingBoxForRange_error_((i, 1), None)
            chars.append(OcrChar(c, score, _quad(box, w, h) if box is not None else None))
        line_quad = _quad(obs, w, h)
        # spaces have no box: drop them from chars, the segmenter ignores spaces anyway
        lines.append(OcrLine(text, score, line_quad, [c for c in chars if not c.ch.isspace()]))
    return lines


# ---------- cross-check: Apple Vision against RapidOCR ----------

def _raw(text: str) -> str:
    from .segment import IGNORED_PUNCT
    return "".join(c for c in text if c not in IGNORED_PUNCT and not c.isspace())


def _box(q: np.ndarray) -> tuple[float, float, float, float]:
    return float(q[:, 0].min()), float(q[:, 1].min()), float(q[:, 0].max()), float(q[:, 1].max())


def _covered(inner: np.ndarray, outer: np.ndarray) -> float:
    """Overlap as a share of the smaller box (the two engines draw boxes of different tightness)."""
    a, b = _box(inner), _box(outer)
    iw = max(0.0, min(a[2], b[2]) - max(a[0], b[0]))
    ih = max(0.0, min(a[3], b[3]) - max(a[1], b[1]))
    area = max(1e-6, min((a[2] - a[0]) * (a[3] - a[1]), (b[2] - b[0]) * (b[3] - b[1])))
    return iw * ih / area


AGREE = 1.0       # both engines read this character
DISAGREE = 0.45   # engines differ: keep for review, never trusted automatically
SINGLE = 0.8      # only one engine found the line at all


def cross_check(vision: list[OcrLine], rapid: list[OcrLine]) -> list[OcrLine]:
    """Merge two engines' lines. Each character gets a trust score from agreement.

    Labels come from Apple Vision; RapidOCR's per-character boxes are reused where the
    two readings match exactly, since Vision only gives word-level boxes.
    """
    import difflib

    used: set[int] = set()
    out: list[OcrLine] = []
    for v in vision:
        vr = _raw(v.text)
        if not vr:
            continue
        # RapidOCR lines sitting inside this Vision line (Vision often joins words Rapid splits)
        mates = [i for i, r in enumerate(rapid) if i not in used and _covered(r.quad, v.quad) > 0.6]
        mates.sort(key=lambda i: _box(rapid[i].quad)[0])
        rr = "".join(_raw(rapid[i].text) for i in mates)
        if not mates:
            out.append(OcrLine(v.text, 1.0, v.quad, [], [SINGLE * max(v.score, 0.5)] * len(vr), "vision"))
            continue
        used.update(mates)
        if len(mates) > 1:
            # Vision joined words that RapidOCR kept apart ("PANINI --- FOCACCIA ---").
            # Align each word on its own box, so letters never slide into the next word;
            # a word's letters are trusted where Vision's line reads the same characters.
            for i in mates:
                r = rapid[i]
                wr = _raw(r.text)
                if not wr:
                    continue
                sm = difflib.SequenceMatcher(None, wr.upper(), vr.upper(), autojunk=False)
                scores = [DISAGREE] * len(wr)
                for blk in sm.get_matching_blocks():
                    for k in range(blk.size):
                        scores[blk.a + k] = AGREE
                rc = [c for c in r.chars if _raw(c.ch)]
                chars = [OcrChar(c.ch, AGREE, c.quad) for c in rc] if len(rc) == len(wr) else []
                out.append(OcrLine(r.text, 1.0, r.quad, chars, scores, "vision+rapidocr"))
            continue
        sm = difflib.SequenceMatcher(None, vr.upper(), rr.upper(), autojunk=False)
        scores = [DISAGREE] * len(vr)
        for blk in sm.get_matching_blocks():
            for k in range(blk.size):
                scores[blk.a + k] = AGREE
        chars: list[OcrChar] = []
        if len(mates) == 1 and vr.upper() == rr.upper():
            r = rapid[mates[0]]
            rc = [c for c in r.chars if _raw(c.ch)]
            if len(rc) == len(vr):  # same letters, same order: take Rapid's letter positions
                chars = [OcrChar(vc, AGREE, c.quad) for vc, c in zip(vr, rc)]
        out.append(OcrLine(v.text, 1.0, v.quad, chars, scores, "vision+rapidocr"))
    for i, r in enumerate(rapid):
        rr = _raw(r.text)
        if i in used or not rr:
            continue
        # Rapid-only lines: often real text Vision skipped, sometimes noise (e.g. CJK guesses on ornaments)
        out.append(OcrLine(r.text, 1.0, r.quad, r.chars, [SINGLE * r.score] * len(rr), "rapidocr"))
    return out
