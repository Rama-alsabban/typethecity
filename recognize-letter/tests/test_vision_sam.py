"""Cross-check and SAM 2 post-processing, without loading any model."""
import numpy as np

from recognize_letter.ocr import OcrChar, OcrLine
from recognize_letter.sam import holes, keep_counters
from recognize_letter.vision import AGREE, DISAGREE, cross_check


def ring(n=60, r_out=25, r_in=12):
    yy, xx = np.mgrid[:n, :n]
    d = np.hypot(yy - n / 2, xx - n / 2)
    return (d <= r_out) & (d >= r_in)


def disc(n=60, r=25):
    yy, xx = np.mgrid[:n, :n]
    return np.hypot(yy - n / 2, xx - n / 2) <= r


def test_holes_finds_the_counter_of_an_o():
    o = ring()
    h = holes(o)
    assert h[30, 30] and not h[0, 0] and not (h & o).any()


def test_filled_o_gets_its_counter_back():
    out = keep_counters(disc(), ring())
    assert out is not None
    assert not out[30, 30]          # the counter is open again
    assert out[30, 30 + 20]          # the stroke stays


def test_much_larger_sam_answer_is_refused():
    small = disc(r=10)
    assert keep_counters(disc(r=25), small) is None


def quad(x0, y0, x1, y1):
    return np.array([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], float)


def test_joined_vision_line_is_split_on_rapidocr_words():
    v = [OcrLine("PANINI --- FOCACCIA", 1.0, quad(0, 0, 400, 40))]
    r = [OcrLine("PANINI", 1.0, quad(0, 0, 150, 40), [OcrChar(c, 1.0, quad(i * 25, 0, i * 25 + 20, 40)) for i, c in enumerate("PANINI")]),
         OcrLine("FOCACCIA", 1.0, quad(220, 0, 400, 40), [OcrChar(c, 1.0, quad(220 + i * 22, 0, 238 + i * 22, 40)) for i, c in enumerate("FOCACCIA")])]
    out = cross_check(v, r)
    assert [l.text for l in out] == ["PANINI", "FOCACCIA"]
    assert all(s == AGREE for l in out for s in l.char_scores)
    assert len(out[1].chars) == 8     # RapidOCR letter boxes are kept per word


def test_disagreeing_letter_is_not_trusted():
    v = [OcrLine("BATO", 1.0, quad(0, 0, 100, 40))]
    r = [OcrLine("BAJO", 1.0, quad(0, 0, 100, 40))]
    (line,) = cross_check(v, r)
    assert line.char_scores[2] == DISAGREE and line.char_scores[0] == AGREE
