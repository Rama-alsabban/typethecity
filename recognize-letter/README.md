# recognize-letter

Finds letters in the Barcelona street photos (`../data/images`), recognizes them, and traces
each one into a flat black SVG for Type the City.

**The results are candidates for human review. They are not final archive entries.** Every
shape is traced from real pixels in your photos. Nothing is drawn from a font or made up. When
the tool is unsure about a character, it drops it or marks it `low_confidence`. Some candidates
will still be wrong (see "Limits"), so look at `preview.jpg` and the SVGs before you add
anything to `letters.json`.

## Setup

You need Python 3.14 (python.org build, macOS arm64). Everything installs into a local venv,
nothing system-wide, and you don't need Homebrew or tesseract.

```sh
cd recognize-letter
/Library/Frameworks/Python.framework/Versions/3.14/bin/python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
```

Dependencies (all pip wheels):

- `rapidocr` + `onnxruntime`: text detection and recognition (PP-OCR models on ONNX). The
  model files ship inside the `rapidocr` wheel (about 15 MB), so nothing downloads at run time.
  No PyTorch.
- `pillow` + `pillow-heif`: reads HEIC/JPEG and applies EXIF orientation.
- `opencv-python-headless`, `numpy`: thresholding, colour clustering, connected components.
- `potracer`: a pure-Python port of potrace that turns the bitmap of each letter into Bézier curves.
- `pytest`: runs the tests.

## Usage

```sh
.venv/bin/python -m recognize_letter                 # all photos in ../data/images -> ./output
.venv/bin/python -m recognize_letter --workers 6     # parallel (about 2 min for 143 photos on 6 workers)
.venv/bin/python -m recognize_letter --only IMG_3803.HEIC --only IMG_1961.HEIC
.venv/bin/python -m recognize_letter --limit 5 --min-confidence 0.85 --output /tmp/out
```

| flag | default | meaning |
|---|---|---|
| `--input` | `../data/images` | photo folder (only read, never changed) |
| `--output` | `./output` | output folder (must not be inside the input folder) |
| `--limit N` | all | only the first N photos (sorted by name) |
| `--only FILE` | | only this file name or stem (you can repeat it) |
| `--min-confidence` | 0.7 | drop characters below this score |
| `--min-height` | 24 | drop glyphs shorter than this, in px of the downscaled photo (fine print traces badly) |
| `--workers N` | half the CPU cores, max 6 | worker processes |

Each run rewrites the folders of the photos it processes. The combined `candidates.json`,
`summary.json` and `by-letter/` are rebuilt from every `output/<stem>/candidates.json` in the
output folder. So a `--only` run updates one photo and keeps the others.

## How it works

1. **Load.** Opens HEIC/JPEG, applies EXIF orientation and downscales to a longest side of
   2400 px.
2. **OCR.** RapidOCR finds text lines (as quads) and reads them. It also gives a rough
   position for each character.
3. **Rectify.** Each line is rotated so its text is horizontal. The direction comes from the
   OCR character order, so rotated and upside-down text comes out upright. The line is
   resampled to a text height of 64–240 px.
4. **Segment.** The tool builds several foreground masks: Otsu (dark-on-light and
   light-on-dark), colour k-means in Lab (k = 2 and k = 3, each cluster tried), and a wide
   adaptive threshold. For each mask it finds the connected components and groups them into
   glyphs: dots, tildes and cedillas join their letter, and specks are dropped. Each mask is
   scored by how well its glyphs line up with the recognized string and the OCR character
   positions. The best mask wins.
5. **Align.** If there is one glyph per character and the positions agree, the tool pairs
   them left to right. Otherwise each character goes to the glyph under its OCR position. A
   glyph holding several characters (touching letters) is cut at the lowest column of its
   vertical projection near the expected boundary.
6. **Validate.** A glyph is rejected if it is too small, too wide or thin, too sparse, a
   solid block, a bar labelled as a non-bar letter, an inverted "box" (background tile with
   the letter as a hole), or an outline-only ring. Glyphs whose number of holes is wrong for
   the letter (an `A` with no counter, an `L` with a hole) are marked down. Confidence is
   `sqrt(line score) × char score × segmentation factor`.
7. **Trace.** potrace (turdsize 4, alphamax 1.0) turns the glyph mask into a path. Holes are
   separate subpaths, rendered with `fill-rule="evenodd"`.

Only `A–Z`, `0–9`, `Ñ` and `Ç` are written out. Lowercase glyphs are kept with `lc: true` and
`ch` in uppercase.

## Output

```
output/
  candidates.json              all candidates (list)
  summary.json                 per-image counts, A-Z found / missing, counts by char
  <image-stem>/
    preview.jpg                photo with numbered boxes: green >= 0.85, orange below; blue = OCR lines
    candidates.json            this photo's candidates + OCR lines + drop reasons
    letters/<id>.svg           one flat black vector per letter
  by-letter/<CHAR>/<id>.svg    the same SVGs grouped by character, for browsing
  upload/<image-stem>.json     body for POST /api/letters (see below)
```

SVG:

```xml
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 w h" width="w" height="h"><path fill="#000" fill-rule="evenodd" d="..."/></svg>
```

Candidate entry (`candidates.json`):

```json
{
  "id": "Mu_img3803_1", "ch": "M", "lc": false, "raw": "M",
  "w": 126, "h": 133, "d": "M69.08 129.59C66.93 127.3 ...Z",
  "confidence": 0.9904, "low_confidence": false,
  "bbox": [648.9, 810.2, 127.4, 134.3],
  "bbox_original": [1544.4, 1928.3, 303.3, 319.5],
  "quad": [[648.9, 813.5], [772.9, 810.2], [776.4, 941.2], [652.4, 944.5]],
  "source": "IMG_3803.HEIC", "src": "img3803",
  "line_text": "MISTRAL", "method": "color3-1", "svg": "IMG_3803/letters/Mu_img3803_1.svg",
  "status": "candidate"
}
```

- `bbox` is x, y, w, h in the processed (longest side 2400 px) image. `bbox_original` is the
  same box in the oriented full-resolution photo. `quad` is the rotated glyph box in the
  processed image.
- `id` follows `<CHAR><l|u>_<source>_<n>`. `n` counts per character, case and source,
  starting at 1.
- `src` is a short slug of the photo name with no underscores: `IMG_3803` → `img3803`, UUID
  names → the first 8 hex digits, `WhatsApp Image … at 15.01.25-2` → `wh1501252`.
- Path data uses only `M`, `L`, `C` and `Z` with absolute numbers. Coordinates are clamped to
  `0..w` and `0..h`, and the path matches the Worker regex `^[MLQCZmlqcz0-9 .,\-]+$`.
- `w`/`h` is the crop size of the traced letter, in pixels of the rectified line (1 px margin
  each side). Lines whose text was under 64 px tall were upsampled before thresholding, so
  small letters come out a bit larger than in the photo.
- `Ñ` and `Ç` keep the non-ASCII character in the id and file name.

## Uploading candidates (later, by hand)

The tool never contacts a server. `output/upload/<image-stem>.json` has exactly the body the
Worker accepts:

```json
{ "src": "img3803", "letters": [ { "ch": "M", "lc": false, "w": 126, "h": 133, "d": "..." } ] }
```

At most 120 letters go in one file. Extra letters go to `<image-stem>.part2.json` and so on.
Review first: delete bad entries from the JSON, or rebuild it from the candidates you keep.
Then:

```sh
curl -X POST "https://<your-worker>/api/letters" \
  -H "Authorization: Bearer $ADMIN_TOKEN" -H "Content-Type: application/json" \
  --data-binary @output/upload/IMG_3803.json
```

The upload files include every candidate at or above `--min-confidence`. For a stricter set,
run again with `--min-confidence 0.85`.

## Tests

```sh
.venv/bin/python -m pytest -q
```

- `test_trace_svg.py`: path regex, coordinate bounds, hole subpaths, SVG well-formedness
  (on synthetic masks).
- `test_ids.py`: slugs and the id format.
- `test_loader.py`: HEIC decode and downscale (a synthetic HEIC in a temp folder), EXIF
  rotation, and a real HEIC from `data/images` (checks the file is left untouched).
- `test_segment.py`: segmentation on synthetic black-on-white and coloured text drawn inside
  the test. Covers order, lowercase flag, touching letters split at the projection minimum,
  punctuation, and an empty region.
- `test_cli.py`: the CLI on real photos (`--limit 2`, `--only <HEIC>`) into a temp folder.
  Checks every output file and the upload body shape, and that the inputs are byte-identical
  afterwards.
- `test_output_dir.py`: the same consistency checks over the real `output/` (skipped until you
  have run the CLI).

The synthetic test images live only in memory or pytest temp folders. They never go to
`output/`.

## Limits

- **Recognition errors pass through.** If OCR misreads a word (graffiti, script, stylised
  shop lettering), the shape is real but the label can be wrong.
- **Script and connected handwriting** (`Bon Nadal`, `Casolanes`) segments poorly, because
  joined strokes are one component. Those letters are usually dropped or partial.
- **Outlined or 3D sign letters** may be traced with their keyline, shadow or side faces,
  because those pixels are part of the letter in the photo. Examples: the drop-shadow on
  Las Fritas, and the extruded sides of the Mistral letters.
- **Partial letters.** A thin or low-contrast part can fall out of the mask (white letters
  with grey shading, light paint on light walls).
- **Touching letters** are split at a straight vertical cut. This is fine for upright type and
  rough for italics.
- **Fine print** (book pages, posters, menus) gives many small candidates. Raise
  `--min-height` to skip it.
- **Duplicates.** The same sign photographed twice gives duplicate candidates.
- **Sample accuracy** (one manual pass over random samples, judged by eye): about 88–92% of
  candidates at confidence ≥ 0.85, and about 75% between 0.7 and 0.85, had the right label
  and a usable shape. This is a rough estimate, not a benchmark.
