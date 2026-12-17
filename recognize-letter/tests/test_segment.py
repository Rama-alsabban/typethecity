"""Segmentation on small synthetic black-on-white images generated here (never written to output/)."""
import numpy as np
from PIL import Image, ImageDraw, ImageFont

from recognize_letter.ocr import OcrChar, OcrLine
from recognize_letter.segment import count_holes, segment_line


def render(text, size=110, spacing=None, color=(0, 0, 0), bg=(255, 255, 255)):
    font = ImageFont.load_default(size=size)
    im = Image.new("RGB", (120 + int(len(text) * size * 0.9), size * 2), bg)
    dr = ImageDraw.Draw(im)
    x, y = 60, size // 2
    boxes = []
    for ch in text:
        dr.text((x, y), ch, font=font, fill=color)
        b = dr.textbbox((x, y), ch, font=font)
        boxes.append(b)
        adv = font.getlength(ch)
        x += adv + (spacing if spacing is not None else 0)
    return np.asarray(im).copy(), boxes


def fake_line(text, boxes, with_chars=True, pad=8):
    x0 = min(b[0] for b in boxes) - pad
    y0 = min(b[1] for b in boxes) - pad
    x1 = max(b[2] for b in boxes) + pad
    y1 = max(b[3] for b in boxes) + pad
    quad = np.array([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], float)
    chars = []
    if with_chars:
        for ch, b in zip(text, boxes):
            chars.append(OcrChar(ch, 0.99, np.array([[b[0], y0], [b[2], y0], [b[2], y1], [b[0], y1]], float)))
    return OcrLine(text, 0.98, quad, chars)


def test_separate_letters_in_order():
    rgb, boxes = render("HOLA", spacing=12)
    glyphs, info = segment_line(rgb, fake_line("HOLA", boxes))
    assert [g.ch for g in glyphs] == list("HOLA")
    assert not any(g.lc for g in glyphs)
    assert all(0 < g.confidence <= 1 for g in glyphs)
    # glyph boxes land on the drawn letters (left-to-right order and position)
    for g, b in zip(glyphs, boxes):
        gx0, gy0 = g.quad_img.min(0)
        gx1, gy1 = g.quad_img.max(0)
        cx = (gx0 + gx1) / 2
        assert b[0] - 3 <= cx <= b[2] + 3
    # the mask is ink only: O has its counter, H has none
    o = glyphs[1].mask
    assert count_holes(o) == 1
    assert count_holes(glyphs[0].mask) == 0


def test_lowercase_flag_and_without_ocr_positions():
    rgb, boxes = render("Bona", spacing=14)
    glyphs, _ = segment_line(rgb, fake_line("Bona", boxes, with_chars=False))
    assert [g.raw for g in glyphs] == list("Bona")
    assert [g.lc for g in glyphs] == [False, True, True, True]
    assert [g.ch for g in glyphs] == list("BONA")


def test_touching_letters_are_split_at_projection_minimum():
    rgb, boxes = render("HN", spacing=-20)  # overlap so H and N touch
    # sanity: the two letters really form one connected blob
    import cv2
    ink = (rgb.mean(2) < 128).astype(np.uint8)
    n, _ = cv2.connectedComponents(ink)
    assert n - 1 == 1
    glyphs, info = segment_line(rgb, fake_line("HN", boxes))
    assert [g.ch for g in glyphs] == ["H", "N"]
    assert glyphs[0].rect[2] <= glyphs[1].rect[0] + 1  # disjoint columns
    assert all("+align" in g.method for g in glyphs)


def test_light_on_dark_and_colour_sign():
    rgb, boxes = render("SOL", spacing=12, color=(240, 230, 60), bg=(170, 30, 40))
    glyphs, _ = segment_line(rgb, fake_line("SOL", boxes))
    assert [g.ch for g in glyphs] == list("SOL")


def test_punctuation_and_unknown_chars_do_not_shift_alignment():
    rgb, boxes = render("A.B", spacing=12)
    glyphs, _ = segment_line(rgb, fake_line("A.B", boxes))
    assert [g.ch for g in glyphs] == ["A", "B"]


def test_blank_region_gives_nothing():
    rgb = np.full((200, 400, 3), 255, np.uint8)
    line = OcrLine("AB", 0.9, np.array([[50, 50], [350, 50], [350, 150], [50, 150]], float), [])
    glyphs, _ = segment_line(rgb, line)
    assert glyphs == []
