"""Per-character segmentation inside an OCR text line.

The OCR engine gives a text line (quad + string + rough per-character positions).
Here we:
  1. rectify the line into an axis-aligned crop (rotation only, plus a mild resample
     so text is 64..240 px tall),
  2. build several foreground masks (Otsu both polarities, colour k-means in Lab,
     adaptive threshold) and keep the one whose connected components best agree
     with the recognized string,
  3. group components into glyphs (dots, tildes, cedillas join their letter),
  4. align glyphs to characters left-to-right; where blobs are merged (touching
     letters) split them at vertical-projection minima near the expected cut,
  5. validate each glyph (size, aspect, fill) and give it a confidence.

Nothing here draws or synthesises a shape: every glyph mask is a subset of
thresholded photo pixels.
"""

from __future__ import annotations

from dataclasses import dataclass, field

import cv2
import numpy as np

from .ocr import OcrLine

ALLOWED = set("ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789ÑÇ")
# Characters the OCR may emit that do not form a "major" component of their own.
BAR_CHARS = set("IlL1ijJftrÍíÌìÏï!|/")
IGNORED_PUNCT = set(" .,:;'\"`´‘’“”-_·~^¨°*")

TARGET_MIN_H = 64.0
TARGET_MAX_H = 240.0


@dataclass
class Glyph:
    ch: str            # uppercase character
    lc: bool           # glyph is lowercase
    raw: str           # character as recognized
    mask: np.ndarray   # bool, tight crop with 1 px margin, True = ink
    confidence: float
    rect: tuple[float, float, float, float]  # x0, y0, x1, y1 in rectified line coords
    quad_img: np.ndarray  # 4x2 corners of the glyph rect in processed-image coords
    method: str
    line_text: str
    src_h: float = 0.0   # glyph height in processed-image px (before line resampling)


@dataclass
class LineFrame:
    M: np.ndarray        # 2x3, rectified (x, y) -> image (x, y)
    size: tuple[int, int]  # W, H
    text_h: float        # det box height in rectified px
    char_x: list[float] | None  # expected char centers (rectified x), aligned with chars
    scale: float = 1.0   # rectified px per image px


def _unit(v):
    n = float(np.hypot(*v))
    return v / n if n > 1e-9 else np.array([1.0, 0.0])


def line_frame(line: OcrLine, glyph_chars: list[str], centers_img: list[np.ndarray] | None) -> LineFrame:
    q = line.quad
    e01 = q[1] - q[0]
    e12 = q[2] - q[1]
    l01, l12 = np.hypot(*e01), np.hypot(*e12)
    u = None
    if centers_img and len(centers_img) >= 2:
        d = centers_img[-1] - centers_img[0]
        if np.hypot(*d) > 0.5 * max(1e-6, min(l01, l12)):
            # reading direction from the OCR character sequence, snapped to the box edge
            cand = _unit(e01) if abs(np.dot(_unit(d), _unit(e01))) >= abs(np.dot(_unit(d), _unit(e12))) else _unit(e12)
            u = cand if np.dot(cand, d) >= 0 else -cand
    if u is None:
        # one character (or no positions): the box edge closest to horizontal, left to right
        u = _unit(e01) if abs(_unit(e01)[0]) >= abs(_unit(e12)[0]) else _unit(e12)
        if u[0] < 0:
            u = -u
    v = np.array([-u[1], u[0]])
    pu, pv = q @ u, q @ v
    u0, u1, v0, v1 = pu.min(), pu.max(), pv.min(), pv.max()
    th = max(1.0, v1 - v0)
    s = 1.0
    if th < TARGET_MIN_H:
        s = min(4.0, TARGET_MIN_H / th)
    elif th > TARGET_MAX_H:
        s = TARGET_MAX_H / th
    pad_v, pad_u = 0.25 * th, 0.15 * th
    W = int(np.ceil((u1 - u0 + 2 * pad_u) * s))
    H = int(np.ceil((v1 - v0 + 2 * pad_v) * s))
    origin = (u0 - pad_u) * u + (v0 - pad_v) * v
    M = np.array([[u[0] / s, v[0] / s, origin[0]], [u[1] / s, v[1] / s, origin[1]]], dtype=np.float64)
    char_x = None
    if centers_img and len(centers_img) == len(glyph_chars):
        char_x = [float((c - origin) @ u * s) for c in centers_img]
    return LineFrame(M, (max(W, 1), max(H, 1)), th * s, char_x, s)


def rect_to_image(M: np.ndarray, pts: np.ndarray) -> np.ndarray:
    pts = np.asarray(pts, dtype=np.float64).reshape(-1, 2)
    return pts @ M[:, :2].T + M[:, 2]


def warp_line(rgb: np.ndarray, frame: LineFrame) -> np.ndarray:
    W, H = frame.size
    return cv2.warpAffine(rgb, frame.M, (W, H), flags=cv2.INTER_CUBIC | cv2.WARP_INVERSE_MAP,
                          borderMode=cv2.BORDER_REPLICATE)


# --------------------------------------------------------------------- masks

def candidate_masks(crop_rgb: np.ndarray, text_h: float) -> list[tuple[str, np.ndarray]]:
    out: list[tuple[str, np.ndarray]] = []
    gray = cv2.cvtColor(crop_rgb, cv2.COLOR_RGB2GRAY)
    g = cv2.GaussianBlur(gray, (3, 3), 0)
    _, otsu = cv2.threshold(g, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    out.append(("otsu-dark", otsu == 0))
    out.append(("otsu-light", otsu > 0))

    lab = cv2.cvtColor(cv2.GaussianBlur(crop_rgb, (3, 3), 0), cv2.COLOR_RGB2LAB).reshape(-1, 3).astype(np.float32)
    n = lab.shape[0]
    rng = np.random.default_rng(0)
    sample = lab[rng.choice(n, size=min(n, 6000), replace=False)] if n > 6000 else lab
    for k in (2, 3):
        if sample.shape[0] < k * 10:
            continue
        crit = (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 30, 0.5)
        cv2.setRNGSeed(1)
        _, _, centers = cv2.kmeans(sample, k, None, crit, 3, cv2.KMEANS_PP_CENTERS)
        d = ((lab[:, None, :] - centers[None, :, :]) ** 2).sum(-1)
        lbl = d.argmin(1).reshape(crop_rgb.shape[:2])
        for j in range(k):
            out.append((f"color{k}-{j}", lbl == j))

    block = int(max(31, (text_h * 2.0) // 2 * 2 + 1))
    for name, mode in (("adapt-dark", cv2.THRESH_BINARY_INV), ("adapt-light", cv2.THRESH_BINARY)):
        a = cv2.adaptiveThreshold(g, 255, cv2.ADAPTIVE_THRESH_MEAN_C, mode, block, 8)
        out.append((name, a > 0))
    return out


# ------------------------------------------------------------------- groups

@dataclass
class Group:
    x0: int
    y0: int
    x1: int  # exclusive
    y1: int
    labels: list[int]
    minor: list[int] = field(default_factory=list)  # small parts (dots, tildes, cedillas, specks)
    area: int = 0  # ink pixels of the major parts

    @property
    def w(self):
        return self.x1 - self.x0

    @property
    def h(self):
        return self.y1 - self.y0

    @property
    def cx(self):
        return (self.x0 + self.x1) / 2


def _xoverlap(a0, a1, b0, b1):
    return max(0, min(a1, b1) - max(a0, b0))


def find_groups(mask: np.ndarray, text_h: float, band: tuple[float, float] | None = None) -> tuple[np.ndarray, list[Group]]:
    """Connected components -> glyph groups, sorted left to right.

    band: (top, bottom) of the OCR text box in crop coords. Major parts must sit in it,
    which keeps letters of neighbouring lines out.
    """
    H, W = mask.shape
    if band is None:
        band = (0.0, float(H))
    btop, bbot = band
    n, labels, stats, _ = cv2.connectedComponentsWithStats(mask.astype(np.uint8), connectivity=8)
    majors, minors = [], []
    min_area = max(4.0, 0.002 * text_h * text_h)
    for i in range(1, n):
        x, y, w, h, area = (int(v) for v in stats[i])
        if area < min_area:
            continue
        touches_tb = y <= 0 or y + h >= H
        touches_lr = x <= 0 or x + w >= W
        if touches_tb or touches_lr:
            continue  # background, neighbour line, or clipped glyph
        if h > 1.3 * text_h or w > 0.95 * W:
            continue
        cy = y + h / 2
        if h >= 0.2 * text_h:
            if not (btop <= cy <= bbot):
                continue
            majors.append(Group(x, y, x + w, y + h, [i], area=area))
        else:
            if not (btop - 0.3 * text_h <= cy <= bbot + 0.3 * text_h):
                continue
            minors.append(Group(x, y, x + w, y + h, [i]))
    majors.sort(key=lambda g: g.x0)
    groups: list[Group] = []
    for g in majors:
        merged = False
        for t in groups:
            ov = _xoverlap(g.x0, g.x1, t.x0, t.x1)
            if ov >= 0.6 * min(g.w, t.w):
                t.x0, t.y0, t.x1, t.y1 = min(t.x0, g.x0), min(t.y0, g.y0), max(t.x1, g.x1), max(t.y1, g.y1)
                t.labels += g.labels
                t.area += g.area
                merged = True
                break
        if not merged:
            groups.append(g)
    for m in minors:
        best, best_ov = None, 0
        for t in groups:
            ov = _xoverlap(m.x0, m.x1, t.x0, t.x1)
            vgap = max(0, t.y0 - m.y1, m.y0 - t.y1)
            if ov >= 0.5 * m.w and vgap <= 0.25 * max(t.h, 1) and ov > best_ov:
                best, best_ov = t, ov
        if best is not None:
            best.minor += m.labels
    groups.sort(key=lambda g: g.cx)
    return labels, groups


# characters whose glyph is normally built from several parts
MULTIPART = set("ijñÑçÇ!?;:%=\"ÄËÏÖÜäëïöüÁÉÍÓÚáéíóúÀÈÌÒÙàèìòùÂÊÎÔÛâêîôû")


def group_mask(labels: np.ndarray, g: Group, xa: int | None = None, xb: int | None = None,
               with_minor: bool = False) -> np.ndarray:
    """Full-size bool mask of the group's pixels, optionally restricted to columns [xa, xb)."""
    labs = g.labels + (g.minor if with_minor else [])
    full = np.zeros(labels.shape, dtype=bool)
    if with_minor and g.minor:
        # minor parts may sit outside the major bbox
        full = np.isin(labels, labs)
    else:
        full[g.y0:g.y1, g.x0:g.x1] = np.isin(labels[g.y0:g.y1, g.x0:g.x1], labs)
    if xa is not None or xb is not None:
        xa = 0 if xa is None else max(0, xa)
        xb = labels.shape[1] if xb is None else xb
        full[:, :xa] = False
        full[:, xb:] = False
    return full


# ---------------------------------------------------------------- alignment

def _expected_centers(groups: list[Group], n: int, char_x: list[float] | None) -> list[float]:
    if char_x is not None and len(char_x) == n:
        return list(char_x)
    if not groups:
        return []
    a, b = groups[0].x0, groups[-1].x1
    step = (b - a) / max(n, 1)
    return [a + step * (i + 0.5) for i in range(n)]


def _assign(groups: list[Group], centers: list[float], pitch: float) -> list[int | None]:
    out: list[int | None] = []
    for cx in centers:
        best, bd = None, 1e18
        for gi, g in enumerate(groups):
            d = 0.0 if g.x0 <= cx <= g.x1 else min(abs(cx - g.x0), abs(cx - g.x1))
            if d < bd:
                best, bd = gi, d
        out.append(best if best is not None and bd <= 0.5 * pitch else None)
    return out


def score_groups(groups: list[Group], n: int, char_x: list[float] | None, text_h: float) -> float:
    """How well a mask's glyph groups explain the recognized string (higher is better)."""
    if not groups or n == 0:
        return -1e9
    centers = _expected_centers(groups, n, char_x)
    pitch = _pitch(centers, text_h)
    bonus = _shape_bonus(groups, text_h)
    if char_x is None:
        # no OCR positions: the component count is the main evidence
        if len(groups) == n:
            return 10.0 + bonus
        return -abs(len(groups) - n) + bonus
    assign = _assign(groups, centers, pitch)
    per_group: dict[int, int] = {}
    for gi in assign:
        if gi is not None:
            per_group[gi] = per_group.get(gi, 0) + 1
    unique = sum(1 for gi in assign if gi is not None and per_group[gi] == 1)
    shared = sum(1 for gi in assign if gi is not None and per_group[gi] > 1)
    unused = len(groups) - len(per_group)
    score = 10.0 * unique / n + 4.0 * shared / n - 2.0 * unused / n
    if len(groups) == n and unique == n:
        score += 1.0
    return score + bonus


def _shape_bonus(groups, text_h):
    hs = np.array([g.h for g in groups], dtype=float)
    fills = np.array([g.area / max(1, g.w * g.h) for g in groups], dtype=float)
    # glyphs from a good mask tend to have consistent heights filling the det box,
    # and solid strokes (an outline-only "ring" mask has a low fill)
    return (0.5 * float(np.clip(np.median(hs) / text_h, 0, 1))
            - 0.5 * float(np.std(hs) / (np.mean(hs) + 1e-6))
            + 0.6 * float(np.clip(np.median(fills), 0, 0.8)))


def _pitch(centers: list[float], text_h: float) -> float:
    if len(centers) >= 2:
        p = (centers[-1] - centers[0]) / (len(centers) - 1)
        if p > 1:
            return abs(p)
    return 0.6 * text_h


def _best_cut(labels, g: Group, ideal: float, pitch: float) -> int:
    m = np.isin(labels[g.y0:g.y1, g.x0:g.x1], g.labels)
    prof = m.sum(0).astype(float)
    lo = int(max(1, ideal - g.x0 - 0.3 * pitch))
    hi = int(min(g.w - 1, ideal - g.x0 + 0.3 * pitch))
    if hi <= lo:
        return int(round(ideal))
    win = prof[lo:hi + 1]
    # prefer the lowest column, tie-break towards the ideal position
    pos = np.arange(lo, hi + 1)
    cost = win + 0.01 * np.abs(pos - (ideal - g.x0))
    return int(g.x0 + pos[int(cost.argmin())])


def segment_line(rgb: np.ndarray, line: OcrLine, refiner=None) -> tuple[list[Glyph], dict]:
    """Return accepted glyphs for one OCR line (all characters, filtering by allowed set later)."""
    info: dict = {"text": line.text, "score": line.score}
    raw = [c for c in line.text if c not in IGNORED_PUNCT and not c.isspace()]
    if not raw:
        return [], info
    # OCR char boxes (if they line up with the string) give expected positions
    centers_img = None
    ocr_chars = [c for c in line.chars if c.ch not in IGNORED_PUNCT and not c.ch.isspace()]
    char_scores = [line.score] * len(raw)
    if ocr_chars and [c.ch for c in ocr_chars] == raw and all(c.quad is not None for c in ocr_chars):
        centers_img = [c.quad.mean(0) for c in ocr_chars]
        char_scores = [c.score for c in ocr_chars]
    if line.char_scores is not None and len(line.char_scores) == len(raw):
        char_scores = list(line.char_scores)
    frame = line_frame(line, raw, centers_img)
    W, H = frame.size
    if W < 8 or H < 8 or W * H > 6_000_000:
        info["skip"] = "size"
        return [], info
    crop = warp_line(rgb, frame)
    n = len(raw)

    best = None
    for name, mask in candidate_masks(crop, frame.text_h):
        labels, groups = find_groups(mask, frame.text_h, (0.25 * frame.text_h, 1.25 * frame.text_h))
        sc = score_groups(groups, n, frame.char_x, frame.text_h)
        if best is None or sc > best[0]:
            best = (sc, name, labels, groups)
    if best is None or not best[3]:
        info["skip"] = "no-components"
        return [], info
    sc, method, labels, groups = best
    info["method"], info["n_groups"], info["n_chars"] = method, len(groups), n

    centers = _expected_centers(groups, n, frame.char_x)
    pitch = _pitch(centers, frame.text_h)
    pieces: list[tuple] = []  # (char index, group, cut x0, cut x1, seg factor)
    cons = 1.0
    if len(groups) == n and frame.char_x is not None:
        cons = float(np.mean([g.x0 - 0.3 * pitch <= c <= g.x1 + 0.3 * pitch for g, c in zip(groups, centers)]))
    if len(groups) == n and cons >= 0.8:
        # one component group per character, in reading order, agreeing with OCR positions
        f = 1.0 if frame.char_x is not None else 0.9
        for i, g in enumerate(groups):
            pieces.append((i, g, None, None, f))
    else:
        assign = _assign(groups, centers, pitch)
        by_group: dict[int, list[int]] = {}
        for ci, gi in enumerate(assign):
            if gi is not None:
                by_group.setdefault(gi, []).append(ci)
        for gi, cis in by_group.items():
            g = groups[gi]
            if len(cis) == 1:
                pieces.append((cis[0], g, None, None, 0.85))
                continue
            # merged / touching letters: cut at projection minima between expected centers
            cuts = [g.x0]
            for a, b in zip(cis[:-1], cis[1:]):
                ideal = min(max((centers[a] + centers[b]) / 2, g.x0 + 1), g.x1 - 1)
                cuts.append(max(cuts[-1] + 1, _best_cut(labels, g, ideal, pitch)))
            cuts.append(g.x1)
            for k, ci in enumerate(cis):
                pieces.append((ci, g, cuts[k], cuts[k + 1], 0.7))

    # line-level reference heights
    pieces = [(ci, group_mask(labels, g, xa, xb, with_minor=raw[ci] in MULTIPART), f, g)
              for ci, g, xa, xb, f in pieces]

    # SAM 2: cut each letter again from a close-up, prompted by the rough mask's box and stroke.
    sam_used = [False] * len(pieces)
    if refiner is not None and pieces:
        from .sam import agrees, clean, keep_counters
        boxes, idx = [], []
        for k, (_, m, _, _) in enumerate(pieces):
            ys, xs = np.where(m)
            if ys.size:
                boxes.append((int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1))
                idx.append(k)
        refined = refiner.refine(crop, [pieces[k][1] for k in idx], boxes)
        for k, rm in zip(idx, refined):
            ci, m, f, g = pieces[k]
            if rm is not None and agrees(m, rm):
                kept = keep_counters(clean(rm, m), m)
                if kept is not None:
                    pieces[k] = (ci, kept, f, g)
                    sam_used[k] = True
    info["sam"] = sum(sam_used)
    hs = []
    for _, m, _, _ in pieces:
        ys = np.where(m.any(1))[0]
        if ys.size:
            hs.append(ys[-1] - ys[0] + 1)
    ref_h = float(np.max(hs)) if hs else frame.text_h

    glyphs: list[Glyph] = []
    rejects: list[str] = []
    for k, (ci, m, f, g) in enumerate(pieces):
        c = raw[ci]
        if len(g.labels) > 1 and c not in MULTIPART:
            f *= 0.8  # letter built from several big parts: broken stroke or merged junk
        ys = np.where(m.any(1))[0]
        xs = np.where(m.any(0))[0]
        if ys.size == 0:
            rejects.append(f"{c}:empty")
            continue
        y0, y1, x0, x1 = ys[0], ys[-1] + 1, xs[0], xs[-1] + 1
        gh, gw = y1 - y0, x1 - x0
        sub = m[y0:y1, x0:x1]
        fill = float(sub.mean())
        reason = validate(c, gw, gh, fill, ref_h, frame.text_h) or check_frame(sub, c)
        if reason:
            rejects.append(f"{c}:{reason}")
            continue
        f *= hole_factor(sub, c)
        tight = np.zeros((gh + 2, gw + 2), dtype=bool)
        tight[1:-1, 1:-1] = sub
        conf = float(np.sqrt(max(line.score, 0)) * char_scores[ci] * f)
        corners = np.array([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], dtype=float)
        glyphs.append(Glyph(
            ch=c.upper(), lc=c.islower(), raw=c, mask=tight, confidence=round(conf, 4),
            rect=(float(x0), float(y0), float(x1), float(y1)), quad_img=rect_to_image(frame.M, corners),
            method=method + ("" if len(groups) == n and cons >= 0.8 else "+align") + ("+sam" if sam_used[k] else ""),
            line_text=line.text,
            src_h=float(gh) / frame.scale,
        ))
    info["rejects"] = rejects
    return glyphs, info


def validate(c: str, gw: int, gh: int, fill: float, ref_h: float, text_h: float) -> str | None:
    if gh < 12 or gw < 2:
        return "tiny"
    aspect = gw / gh
    if aspect > 2.2:
        return "too-wide"
    if aspect < 0.04:
        return "too-thin"
    slim = gh / max(gw, 1) > 3.0
    if fill < 0.08:
        return "sparse"
    if fill > (0.995 if slim else 0.93):
        return "solid-block"
    # a plain bar or near-solid block can only be one of the stroke-like characters
    if (fill > 0.85 or gh / max(gw, 1) > 4.5) and c not in BAR_CHARS:
        return "bar-shape"
    small_ok = c.islower() or c in "~"
    if gh < (0.3 if small_ok else 0.5) * ref_h:
        return "fragment"
    if gh < 0.2 * text_h:
        return "fragment"
    return None


def check_frame(sub: np.ndarray, c: str) -> str | None:
    """Reject inverted picks: background tile/panel with the letter cut out as a hole.

    Such a mask covers almost the whole perimeter of its own bounding box.
    """
    if sub.shape[0] < 3 or sub.shape[1] < 3:
        return None
    # outline-only "ring" masks (anti-aliased edges picked instead of the stroke)
    dt = cv2.distanceTransform(np.pad(sub, 1).astype(np.uint8), cv2.DIST_L2, 3)
    if sub.shape[0] >= 40 and float(dt.max()) < 0.022 * sub.shape[0]:
        return "hairline"
    if c in BAR_CHARS:
        return None
    sides = [sub[0, :].mean(), sub[-1, :].mean(), sub[:, 0].mean(), sub[:, -1].mean()]
    per = np.concatenate([sub[0, :], sub[-1, :], sub[:, 0], sub[:, -1]])
    if per.mean() > 0.9 or min(sides) > 0.7:
        return "inverted-box"
    return None


# number of enclosed counters a glyph normally has (most typefaces)
HOLES = {**{c: 1 for c in "ADOPQR069abdegopq"}, **{c: 2 for c in "B8"},
         **{c: 0 for c in "CEFGHIJKLMNSTUVWXYZ12357cfhijklmnrstuvwxyz"}}


def count_holes(sub: np.ndarray, min_frac: float = 0.01) -> int:
    """Enclosed background regions bigger than min_frac of the bbox area."""
    m = np.pad(sub, 1).astype(np.uint8)
    contours, hier = cv2.findContours(m, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE)
    if hier is None:
        return 0
    area = sub.shape[0] * sub.shape[1]
    return sum(1 for i, h in enumerate(hier[0]) if h[3] >= 0 and cv2.contourArea(contours[i]) > min_frac * area)


def hole_factor(sub: np.ndarray, c: str) -> float:
    """Confidence factor from topology: a letter that should have a counter but is a solid
    blob (or has a big hole where it should have none) is probably mis-segmented."""
    exp = HOLES.get(c)
    if exp is None:
        return 1.0
    got = count_holes(sub)
    if exp > 0 and got == 0:
        return 0.68
    if exp == 0 and count_holes(sub, 0.04) > 0:
        return 0.68
    return 1.0
