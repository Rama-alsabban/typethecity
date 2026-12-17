"""Letter masks with SAM 2 (Segment Anything 2, Meta), run locally on the Mac GPU (MPS).

The classic threshold segmenter finds roughly where each letter is. SAM 2 then cuts the
letter again from a close-up crop, prompted with the letter's box and one point on its
stroke. This separates letters from shadows, outlines, bevels and textured walls far
better than a global threshold. The shape is the photo's, nothing is redrawn.
"""

from __future__ import annotations

import os

import cv2
import numpy as np

MODEL_ID = os.environ.get("SAM2_MODEL", "facebook/sam2.1-hiera-base-plus")
PAD = 0.3          # crop margin around the letter, as a share of its height
BATCH = int(os.environ.get("SAM2_BATCH", 4))   # close-up crops encoded together (small: Mac GPU memory is shared)


class SamRefiner:
    def __init__(self, model_id: str = MODEL_ID, device: str | None = None):
        import torch
        from sam2.sam2_image_predictor import SAM2ImagePredictor

        if device is None:
            device = "mps" if torch.backends.mps.is_available() else "cpu"
        self.device = device
        self.torch = torch
        self.predictor = SAM2ImagePredictor.from_pretrained(model_id, device=device)

    def _run(self, crops, chunk):
        with self.torch.inference_mode():
            self.predictor.set_image_batch(crops)
            res, _, _ = self.predictor.predict_batch(
                point_coords_batch=[pt[None] for _, _, pt in chunk],
                point_labels_batch=[np.array([[1]]) for _ in chunk],
                box_batch=[b[None] for _, b, _ in chunk],
                multimask_output=False)
        return res

    def _free(self):
        if self.device == "mps":
            self.torch.mps.empty_cache()

    def _predict(self, crops, chunk):
        """Run on the GPU; if its shared memory runs out, free it and continue on the CPU."""
        try:
            res = self._run(crops, chunk)
            self._free()
            return res
        except RuntimeError as e:
            if "out of memory" not in str(e) or self.device == "cpu":
                raise
            self._free()
            print("SAM 2: GPU memory full, continuing on the CPU", flush=True)
            self.predictor.model.to("cpu")
            self.device = "cpu"
            return self._run(crops, chunk)

    def refine(self, image: np.ndarray, masks: list[np.ndarray], boxes: list[tuple[int, int, int, int]]) -> list[np.ndarray | None]:
        """For each rough letter mask (full image size) and its box (x0, y0, x1, y1),
        return a SAM 2 mask (full image size, bool) or None when SAM's answer looks wrong."""
        H, W = image.shape[:2]
        jobs = []
        for m, (x0, y0, x1, y1) in zip(masks, boxes):
            p = int(round(PAD * max(y1 - y0, 8)))
            cx0, cy0, cx1, cy1 = max(0, x0 - p), max(0, y0 - p), min(W, x1 + p), min(H, y1 + p)
            sub = m[y0:y1, x0:x1]
            # positive point: the deepest pixel of the stroke (always inside the letter, also for O)
            dt = cv2.distanceTransform(np.pad(sub, 1).astype(np.uint8), cv2.DIST_L2, 3)[1:-1, 1:-1]
            py, px = np.unravel_index(int(dt.argmax()), dt.shape)
            jobs.append(((cx0, cy0, cx1, cy1), np.array([x0 - cx0, y0 - cy0, x1 - cx0, y1 - cy0], float),
                         np.array([[px + x0 - cx0, py + y0 - cy0]], float)))
        out: list[np.ndarray | None] = []
        for i in range(0, len(jobs), BATCH):
            chunk = jobs[i:i + BATCH]
            crops = [np.ascontiguousarray(image[c[1]:c[3], c[0]:c[2]]) for c, _, _ in chunk]
            res = self._predict(crops, chunk)
            for (c, b, _), m_sam in zip(chunk, res):
                m_sam = np.asarray(m_sam).reshape(-1, *m_sam.shape[-2:])[0] > 0.5
                full = np.zeros((H, W), dtype=bool)
                # keep SAM's answer inside the prompt box (a little slack for overhangs)
                bx0, by0, bx1, by1 = b.astype(int)
                s = max(2, int(0.08 * (by1 - by0)))
                keep = np.zeros_like(m_sam)
                keep[max(0, by0 - s):by1 + s, max(0, bx0 - s):bx1 + s] = True
                full[c[1]:c[3], c[0]:c[2]] = m_sam & keep
                out.append(full)
        return out


def agrees(rough: np.ndarray, refined: np.ndarray) -> bool:
    """SAM's mask is used only if it is clearly the same letter as the rough one,
    not the sign panel, a neighbour or a fragment."""
    inter = np.logical_and(rough, refined).sum()
    union = np.logical_or(rough, refined).sum()
    if union == 0 or refined.sum() < 0.3 * rough.sum():
        return False
    return inter / union >= 0.55


def clean(mask: np.ndarray, rough: np.ndarray) -> np.ndarray:
    """Keep SAM components that touch the rough letter; fill pin-holes, keep real counters."""
    n, lab = cv2.connectedComponents(mask.astype(np.uint8), connectivity=8)
    keep = np.zeros_like(mask)
    for k in range(1, n):
        comp = lab == k
        if np.logical_and(comp, rough).sum() >= 0.3 * comp.sum():
            keep |= comp
    # tiny holes from texture (not the counters of A, O, B…) are closed
    inv = (~keep).astype(np.uint8)
    n, lab, stats, _ = cv2.connectedComponentsWithStats(inv, connectivity=4)
    area = keep.sum()
    for k in range(1, n):
        x, y, w, h, a = stats[k]
        if x > 0 and y > 0 and x + w < keep.shape[1] and y + h < keep.shape[0] and a < 0.004 * area:
            keep[lab == k] = True
    return keep


def holes(mask: np.ndarray) -> np.ndarray:
    """Background pixels enclosed by the letter (the counters of A, O, B, e...)."""
    inv = np.pad(~mask, 1, constant_values=True).astype(np.uint8)   # a background frame joins all outside areas
    cv2.floodFill(inv, None, (0, 0), 0)          # clear everything reachable from outside
    return inv[1:-1, 1:-1].astype(bool)


def keep_counters(refined: np.ndarray, rough: np.ndarray) -> np.ndarray | None:
    """SAM 2 tends to fill letter counters (an O becomes a disc). The rough cut's holes are
    the photo's own, so they are carved back out; a SAM answer that still loses a counter,
    or grows far past the rough letter, is refused (None) and the rough cut is kept."""
    from .segment import count_holes
    rh = holes(rough)
    if rh.any():
        # carve the rough counters back, shrunk by 1px so SAM's smoother edge survives
        k = cv2.erode(rh.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool)
        refined = refined & ~k
    if refined.sum() > 1.35 * max(1, rough.sum()):
        return None
    ys, xs = np.where(rough)
    if ys.size:
        sub_r = rough[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
        sub_s = refined[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
        if count_holes(sub_s) < count_holes(sub_r):
            return None
    return refined
