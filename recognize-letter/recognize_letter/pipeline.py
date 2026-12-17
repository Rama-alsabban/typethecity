"""Per-image pipeline and output writing."""

from __future__ import annotations

import json
import re
import shutil
import time
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from .loader import load_image
from .ocr import run_ocr
from .segment import ALLOWED, segment_line
from .trace import path_is_valid, svg_document, trace_mask

ID_RE = re.compile(r"^[A-Z0-9ÑÇ][lu]_[a-z0-9]+_[1-9][0-9]*$")
UPLOAD_MAX = 120


UUID_RE = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-", re.I)


def make_slug(stem: str) -> str:
    """Short lowercase [a-z0-9] slug: IMG_3811 -> img3811, UUID names -> first 8 hex,
    'WhatsApp Image 2026-12-12 at 15.01.25-2' -> wh1501252 (2 letters + time + copy number)."""
    s = re.sub(r"[^a-z0-9]", "", stem.lower())
    if len(s) <= 12:
        return s or "src"
    if UUID_RE.match(stem):
        return s[:8]
    m = re.search(r"(\d{1,2})[.:](\d{2})[.:](\d{2})(?:-(\d+))?$", stem)
    if m:  # chat-app exports named by time: keep hhmmss (+ copy number)
        return re.sub(r"[^a-z]", "", stem.lower())[:2] + "".join(g for g in m.groups() if g)
    letters = re.sub(r"[^a-z]", "", stem.lower())[:2]
    digits = re.sub(r"[^0-9]", "", stem)[-7:]
    return (letters + digits) or s[:8]


def unique_slugs(stems: list[str]) -> dict[str, str]:
    out, used = {}, set()
    for stem in sorted(stems):
        base = make_slug(stem)
        s, k = base, 2
        while s in used:
            s, k = f"{base}{k}", k + 1
        used.add(s)
        out[stem] = s
    return out


def letter_id(ch: str, lc: bool, slug: str, n: int) -> str:
    return f"{ch}{'l' if lc else 'u'}_{slug}_{n}"


def _font(size: int):
    try:
        return ImageFont.load_default(size=size)
    except TypeError:  # pragma: no cover - old Pillow
        return ImageFont.load_default()


def draw_preview(rgb: np.ndarray, lines_info: list[dict], cands: list[dict], path: Path, max_side: int = 1800):
    im = Image.fromarray(rgb)
    k = 1.0
    if max(im.size) > max_side:
        k = max_side / max(im.size)
        im = im.resize((round(im.size[0] * k), round(im.size[1] * k)), Image.LANCZOS)
    dr = ImageDraw.Draw(im)
    fs = max(14, int(max(im.size) / 70))
    font = _font(fs)
    for li in lines_info:
        q = [(float(x) * k, float(y) * k) for x, y in li["quad"]]
        dr.line(q + [q[0]], fill=(120, 120, 255), width=1)
    for i, c in enumerate(cands, 1):
        q = [(x * k, y * k) for x, y in c["quad"]]
        col = (0, 200, 60) if c["confidence"] >= 0.85 else (255, 150, 0)
        dr.line(q + [q[0]], fill=col, width=max(2, fs // 8))
        label = f"{i}:{c['raw']}"
        x = min(p[0] for p in q)
        y = min(p[1] for p in q) - fs - 2
        if y < 0:
            y = max(p[1] for p in q) + 2
        tb = dr.textbbox((x, y), label, font=font)
        dr.rectangle(tb, fill=(0, 0, 0))
        dr.text((x, y), label, fill=col, font=font)
    im.save(path, "JPEG", quality=85)


def find_lines(rgb: np.ndarray, engine: str, threads: int | None = None):
    """engine: 'rapidocr' (old), 'vision' (Apple Vision alone) or 'both' (Vision cross-checked by RapidOCR)."""
    if engine == "rapidocr":
        return run_ocr(rgb, threads=threads)
    from .vision import cross_check, run_vision
    v = run_vision(rgb)
    if engine == "vision":
        from .vision import _raw
        for l in v:
            l.char_scores = [max(l.score, 0.5)] * len(_raw(l.text))
            l.score, l.chars, l.engines = 1.0, [], "vision"
        return v
    return cross_check(v, run_ocr(rgb, threads=threads))


def process_image(path: Path, out_dir: Path, slug: str, min_conf: float, threads: int | None = None,
                  min_height: float = 24.0, engine: str = "rapidocr", refiner=None) -> dict:
    t0 = time.time()
    rgb, scale, orig_size = load_image(path)
    lines = find_lines(rgb, engine, threads)
    stem = path.stem
    img_dir = out_dir / stem
    letters_dir = img_dir / "letters"
    if letters_dir.exists():
        shutil.rmtree(letters_dir)
    letters_dir.mkdir(parents=True, exist_ok=True)

    counters: dict[tuple[str, bool], int] = {}
    cands: list[dict] = []
    lines_info: list[dict] = []
    dropped = {"too_small": 0, "low_confidence": 0, "not_allowed": 0, "rejected_shape": 0, "bad_path": 0}
    for line in lines:
        glyphs, info = segment_line(rgb, line, refiner)
        lines_info.append({"text": line.text, "score": round(line.score, 4), "quad": line.quad.round(1).tolist(),
                           "method": info.get("method"), "groups": info.get("n_groups"), "chars": info.get("n_chars"),
                           "rejects": info.get("rejects", []), "engines": line.engines, "sam": info.get("sam", 0)})
        dropped["rejected_shape"] += len(info.get("rejects", []))
        for g in glyphs:
            if g.ch not in ALLOWED:
                dropped["not_allowed"] += 1
                continue
            if g.src_h < min_height:
                dropped["too_small"] += 1
                continue
            if g.confidence < min_conf:
                dropped["low_confidence"] += 1
                continue
            d = trace_mask(g.mask)
            if not path_is_valid(d):
                dropped["bad_path"] += 1
                continue
            h, w = g.mask.shape
            key = (g.ch, g.lc)
            counters[key] = counters.get(key, 0) + 1
            lid = letter_id(g.ch, g.lc, slug, counters[key])
            svg_rel = f"{stem}/letters/{lid}.svg"
            (out_dir / svg_rel).write_text(svg_document(d, w, h), encoding="utf-8")
            q = g.quad_img
            x0, y0 = q.min(0)
            x1, y1 = q.max(0)
            inv = 1.0 / scale
            cands.append({
                "id": lid, "ch": g.ch, "lc": g.lc, "raw": g.raw, "w": int(w), "h": int(h), "d": d,
                "confidence": g.confidence, "low_confidence": g.confidence < 0.85,
                "bbox": [round(float(x0), 1), round(float(y0), 1), round(float(x1 - x0), 1), round(float(y1 - y0), 1)],
                "bbox_original": [round(float(x0 * inv), 1), round(float(y0 * inv), 1),
                                  round(float((x1 - x0) * inv), 1), round(float((y1 - y0) * inv), 1)],
                "quad": q.round(1).tolist(),
                "source": path.name, "src": slug, "line_text": g.line_text, "method": g.method, "engine": engine,
                "svg": svg_rel, "status": "candidate",
            })

    draw_preview(rgb, lines_info, cands, img_dir / "preview.jpg")
    result = {
        "source": path.name, "stem": stem, "src": slug,
        "image_size": [int(rgb.shape[1]), int(rgb.shape[0])], "original_size": list(orig_size),
        "scale": round(scale, 6), "ocr_lines": lines_info, "dropped": dropped,
        "candidates": cands, "seconds": round(time.time() - t0, 2),
    }
    (img_dir / "candidates.json").write_text(json.dumps(result, ensure_ascii=False, indent=1), encoding="utf-8")
    return result


def write_upload_files(out_dir: Path, result: dict) -> list[Path]:
    up = out_dir / "upload"
    up.mkdir(parents=True, exist_ok=True)
    stem = result["stem"]
    for old in up.glob(f"{stem}.json"):
        old.unlink()
    for old in up.glob(f"{stem}.part*.json"):
        old.unlink()
    letters = [{"ch": c["ch"], "lc": c["lc"], "w": c["w"], "h": c["h"], "d": c["d"]} for c in result["candidates"]]
    if not letters:
        return []
    chunks = [letters[i:i + UPLOAD_MAX] for i in range(0, len(letters), UPLOAD_MAX)]
    paths = []
    for i, chunk in enumerate(chunks):
        name = f"{stem}.json" if i == 0 else f"{stem}.part{i + 1}.json"
        p = up / name
        p.write_text(json.dumps({"src": result["src"], "letters": chunk}, ensure_ascii=False), encoding="utf-8")
        paths.append(p)
    return paths


def write_aggregates(out_dir: Path) -> dict:
    """Rebuild candidates.json, summary.json and by-letter/ from every per-image result in out_dir."""
    results = []
    for f in sorted(out_dir.glob("*/candidates.json")):
        try:
            results.append(json.loads(f.read_text(encoding="utf-8")))
        except (OSError, json.JSONDecodeError):
            continue
    all_c = [c for r in results for c in r["candidates"]]
    (out_dir / "candidates.json").write_text(json.dumps(all_c, ensure_ascii=False, indent=1), encoding="utf-8")

    by = out_dir / "by-letter"
    if by.exists():
        shutil.rmtree(by)
    for c in all_c:
        dst = by / c["ch"] / f"{c['id']}.svg"
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(out_dir / c["svg"], dst)

    alphabet = [chr(i) for i in range(ord("A"), ord("Z") + 1)]
    counts: dict[str, int] = {}
    for c in all_c:
        counts[c["ch"]] = counts.get(c["ch"], 0) + 1
    summary = {
        "note": "Candidates for human review, not final archive entries.",
        "images": len(results),
        "total_letters": len(all_c),
        "high_confidence": sum(1 for c in all_c if not c["low_confidence"]),
        "found_AZ": [a for a in alphabet if a in counts],
        "missing_AZ": [a for a in alphabet if a not in counts],
        "found_other": sorted(k for k in counts if k not in alphabet),
        "counts_by_char": dict(sorted(counts.items())),
        "per_image": [
            {"source": r["source"], "src": r["src"], "letters": len(r["candidates"]),
             "ocr_lines": len(r["ocr_lines"]), "dropped": r["dropped"], "seconds": r["seconds"],
             "chars": "".join(c["ch"] if not c["lc"] else c["ch"].lower() for c in r["candidates"])}
            for r in results
        ],
    }
    (out_dir / "summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=1), encoding="utf-8")
    return summary
