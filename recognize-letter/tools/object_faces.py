"""Cut an object's visible face out of its photo with SAM 2 and straighten it into a flat texture.

The background goes; whatever covers the object (a thumb, a shelf edge) leaves a transparent gap:
nothing is painted in. Rectangular faces are un-tilted with a 4-corner perspective warp, round lids
with an ellipse-to-circle warp.

Usage: PYTHONPATH=. python tools/object_faces.py faces.json OUT_DIR
faces.json: [{"id": "milk-front", "photo": "path.jpg", "box": [x0, y0, x1, y1], "shape": "quad"|"round",
              "turn": 0|1|2|3 (quarter turns clockwise after straightening), "px": 1400 (long side)}]
Prints each face's width/height ratio, so the object's real proportions can follow the photo.
"""
import json
import sys
from pathlib import Path

import cv2
import numpy as np
import torch
from PIL import Image
from sam2.sam2_image_predictor import SAM2ImagePredictor


def quad_of(mask: np.ndarray) -> np.ndarray:
    cnt = max(cv2.findContours(mask.astype("uint8"), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)[0], key=cv2.contourArea)
    hull = cv2.convexHull(cnt)
    peri = cv2.arcLength(hull, True)
    for eps in np.linspace(0.005, 0.1, 60):
        q = cv2.approxPolyDP(hull, eps * peri, True).reshape(-1, 2)
        if len(q) == 4:
            break
    else:
        q = cv2.boxPoints(cv2.minAreaRect(cnt))
    q = q.astype(np.float32)
    # clockwise from the corner nearest the photo's top-left
    c = q.mean(0)
    q = q[np.argsort(np.arctan2(q[:, 1] - c[1], q[:, 0] - c[0]))]
    start = int(np.argmin(q.sum(1)))
    return np.roll(q, -start, axis=0)


def main():
    faces = json.loads(Path(sys.argv[1]).read_text())
    out = Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    pred = SAM2ImagePredictor.from_pretrained("facebook/sam2.1-hiera-base-plus", device="mps")
    for f in faces:
        img = np.array(Image.open(f["photo"]).convert("RGB"))
        with torch.inference_mode():
            pred.set_image(img)
            masks, scores, _ = pred.predict(box=np.array(f["box"], float), multimask_output=True)
        m = masks[int(np.argmax(scores))].astype(bool)
        n, lab, st, _ = cv2.connectedComponentsWithStats(m.astype("uint8"), 8)
        m = lab == 1 + int(np.argmax(st[1:, 4]))
        rgba = np.dstack([img, (m * 255).astype("uint8")])
        long_side = f.get("px", 1400)
        if f["shape"] == "round":
            cnt = max(cv2.findContours(m.astype("uint8"), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)[0], key=cv2.contourArea)
            (cx, cy), (a, b), ang = cv2.fitEllipse(cnt)
            t = np.deg2rad(ang)
            u, v = np.array([np.cos(t), np.sin(t)]), np.array([-np.sin(t), np.cos(t)])
            src = np.float32([[cx, cy] + u * a / 2, [cx, cy] + v * b / 2, [cx, cy] - u * a / 2, [cx, cy] - v * b / 2])
            r = long_side / 2
            dst = np.float32([[2 * r, r], [r, 2 * r], [0, r], [r, 0]])
            W = H = long_side
        else:
            src = quad_of(m)
            top, right = np.linalg.norm(src[1] - src[0]), np.linalg.norm(src[2] - src[1])
            bottom, left = np.linalg.norm(src[3] - src[2]), np.linalg.norm(src[0] - src[3])
            w, h = (top + bottom) / 2, (left + right) / 2
            k = long_side / max(w, h)
            W, H = int(round(w * k)), int(round(h * k))
            dst = np.float32([[0, 0], [W, 0], [W, H], [0, H]])
        M = cv2.getPerspectiveTransform(src.astype(np.float32), dst)
        flat = cv2.warpPerspective(rgba, M, (W, H), flags=cv2.INTER_CUBIC, borderValue=(0, 0, 0, 0))
        if f["shape"] == "round":  # nothing outside the lid
            yy, xx = np.mgrid[:H, :W]
            flat[..., 3] = np.where(np.hypot(xx - W / 2, yy - H / 2) <= W / 2 - 1, flat[..., 3], 0)
        flat = np.rot90(flat, k=-f.get("turn", 0))
        Image.fromarray(np.ascontiguousarray(flat)).save(out / f"{f['id']}.webp", quality=88, method=6)
        h2, w2 = flat.shape[:2]
        print(f"{f['id']}: score {scores.max():.3f}, {w2}x{h2}, ratio w/h {w2 / h2:.3f}, covered {flat[..., 3].mean() / 255:.2f}", flush=True)


if __name__ == "__main__":
    main()
