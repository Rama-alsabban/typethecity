import numpy as np
import pytest
from PIL import Image

from recognize_letter.loader import MAX_SIDE, list_images, load_image

from conftest import DATA


def test_heic_roundtrip_and_downscale(tmp_path):
    import pillow_heif

    arr = np.zeros((3000, 1000, 3), np.uint8)
    arr[:, :500] = 255
    p = tmp_path / "synthetic.heic"
    pillow_heif.from_bytes(mode="RGB", size=(1000, 3000), data=arr.tobytes()).save(p, quality=90)
    rgb, scale, orig = load_image(p)
    assert orig == (1000, 3000)
    assert max(rgb.shape[:2]) == MAX_SIDE
    assert rgb.shape == (2400, 800, 3)
    assert scale == pytest.approx(0.8)
    assert rgb[:, :350].mean() > 200 and rgb[:, 450:].mean() < 50


def test_exif_orientation_applied(tmp_path):
    im = Image.new("RGB", (400, 200), "white")
    exif = Image.Exif()
    exif[0x0112] = 6  # rotate 90 CW on display
    p = tmp_path / "rot.jpg"
    im.save(p, exif=exif)
    rgb, scale, orig = load_image(p)
    assert rgb.shape[:2] == (400, 200)  # height, width swapped
    assert scale == 1.0


@pytest.mark.skipif(not DATA.is_dir(), reason="no photo folder")
def test_real_heic_loads_without_touching_file():
    heics = [p for p in list_images(DATA) if p.suffix.lower() == ".heic"]
    assert heics, "expected HEIC photos in data/images"
    p = heics[0]
    before = (p.stat().st_size, p.stat().st_mtime_ns)
    rgb, scale, orig = load_image(p)
    assert rgb.dtype == np.uint8 and rgb.ndim == 3 and rgb.shape[2] == 3
    assert max(rgb.shape[:2]) <= MAX_SIDE
    assert (p.stat().st_size, p.stat().st_mtime_ns) == before
