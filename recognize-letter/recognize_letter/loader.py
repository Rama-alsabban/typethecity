"""Image loading: HEIC/JPEG, EXIF orientation, downscaling. Read-only on inputs."""

from __future__ import annotations

from pathlib import Path

import numpy as np
from PIL import Image, ImageOps

try:
    import pillow_heif

    pillow_heif.register_heif_opener()
except ImportError:  # pragma: no cover
    pillow_heif = None

IMAGE_EXTS = {".heic", ".heif", ".jpg", ".jpeg", ".png", ".tif", ".tiff", ".webp"}
MAX_SIDE = 2400


def list_images(folder: Path) -> list[Path]:
    return sorted(
        p for p in Path(folder).iterdir()
        if p.is_file() and p.suffix.lower() in IMAGE_EXTS and not p.name.startswith(".")
    )


def load_image(path: Path, max_side: int = MAX_SIDE) -> tuple[np.ndarray, float, tuple[int, int]]:
    """Return (RGB uint8 array, scale, oriented original size (w, h)).

    scale = processed px / original px (<= 1). The file is opened read-only.
    """
    with Image.open(path) as im:
        im = ImageOps.exif_transpose(im)
        im = im.convert("RGB")
        orig_size = im.size
        scale = 1.0
        if max(im.size) > max_side:
            scale = max_side / max(im.size)
            new = (max(1, round(im.size[0] * scale)), max(1, round(im.size[1] * scale)))
            im = im.resize(new, Image.LANCZOS)
        return np.asarray(im).copy(), scale, orig_size
