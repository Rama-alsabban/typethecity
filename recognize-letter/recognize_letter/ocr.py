"""Text detection + recognition with RapidOCR (PP-OCR models on ONNX Runtime)."""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np

_ENGINE = None


@dataclass
class OcrChar:
    ch: str
    score: float
    quad: np.ndarray | None  # 4x2 in image coords, approximate (from CTC columns)


@dataclass
class OcrLine:
    text: str
    score: float
    quad: np.ndarray  # 4x2 float, image coords
    chars: list[OcrChar] = field(default_factory=list)
    # Per-character trust (one per non-space, non-punctuation char), set when two engines are compared.
    char_scores: list[float] | None = None
    engines: str = "rapidocr"


def get_engine(threads: int | None = None):
    global _ENGINE
    if _ENGINE is None:
        from rapidocr import RapidOCR

        params = {
            "Global.log_level": "error",
            "Global.return_word_box": True,
            "Global.return_single_char_box": True,
            "Global.text_score": 0.3,
            "Global.max_side_len": 2400,
        }
        if threads:
            params["EngineConfig.onnxruntime.intra_op_num_threads"] = int(threads)
            params["EngineConfig.onnxruntime.inter_op_num_threads"] = 1
        _ENGINE = RapidOCR(params=params)
    return _ENGINE


def run_ocr(rgb: np.ndarray, threads: int | None = None) -> list[OcrLine]:
    engine = get_engine(threads)
    bgr = np.ascontiguousarray(rgb[:, :, ::-1])
    res = engine(bgr)
    if res is None or res.txts is None or res.boxes is None:
        return []
    words = res.word_results if getattr(res, "word_results", None) else None
    lines: list[OcrLine] = []
    for i, (box, txt, score) in enumerate(zip(res.boxes, res.txts, res.scores)):
        chars: list[OcrChar] = []
        if words is not None and i < len(words) and words[i]:
            for item in words[i]:
                try:
                    c, s, q = item[0], float(item[1]), item[2]
                    q = np.asarray(q, dtype=np.float64).reshape(-1, 2) if q is not None else None
                except Exception:  # pragma: no cover - defensive against API drift
                    continue
                chars.append(OcrChar(str(c), s, q))
        lines.append(OcrLine(str(txt), float(score), np.asarray(box, dtype=np.float64).reshape(4, 2), chars))
    return lines
