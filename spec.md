# spec.md: Type the City

## 1. Purpose

A living archive of Barcelona's vernacular typography, and a tool for reusing it. The city's letters become the material for new words, posters and postcards. It works as a memory of the city: what was seen, where, and what could be made from it.

## 2. Functions

### Archive (Collect)
- One editorial spread per source: source photo (hairline caption: N°, title, kind, place) beside a cluster of its cut letters at varied sizes with slight overlap.
- Spreads alternate left/right on a 12-column grid.
- Click a letter: entry panel with the letter, source title, kind, place and a small source photo, plus **Send to bench** and **Close**.
- Header lists letters not yet collected.
- Bottom strip: "photographed, not yet cut".

### Discover
- One row per source: title, a few of its letters, place and letter count.
- Click a row: jump to that source's spread in the Archive.
- "Send a find": upload photo, title, place, optional location. Stored privately in R2; joins "photographed, not yet cut" after review in the Workshop.

### Create (Compose)
- Bench of letters at the bottom. Click to place on the stage.
- Typing places the matching letter (uppercase preferred, then lowercase, cycling through variants).
- A missing letter shows "NO X IN THE ARCHIVE YET".

### Experiment
- Select an item: drag, scale and rotate handles, skew, recolour (ink / blue / paper), duplicate, delete.
- Layering by order. Repetition by duplication.

### Generate
- Preview frame (poster or postcard ratio) with a caption line.
- Export as PNG on paper background with the item layout preserved.

## 3. Data

R2 `index/archive.json` → `letters`: array of `{ id, ch, lc, w, h, src }`
- `ch` uppercase character, `lc` true if the source glyph is lowercase, `w`/`h` SVG size, `src` source id.

R2 `index/archive.json` → sources and uncut:
- `sources`: `{ id, n, title, kind, place, photo }`
- `uncut`: `{ photo, title, kind }`

## 4. Visual system

- Palette: paper `#F1EEE6`, ink `#111111`, blue `#1F3FBF`.
- Type: letters from the archive; IBM Plex Mono for labels.
- Letters are flat black vector shapes, no background, no keyline.
- Depth only through scale, cropping, overlap and grid disruption.
- Direction C, Taller: workshop bench, hairline rules, mono labels, sticker-like cut letters.

## 5. Sources (current)

| N° | Source | Kind |
|---|---|---|
| 01 | Las Fritas | Tiled shopfront sign, El Born |
| 02 | La Pizza del Born | Painted shop sign, El Born |
| 03 | Farmacia Laboratorio | Mosaic shopfront |
| 04 | Más amor por favor | Painted tote bag |
| 05 | Tell people you love them | Framed hand-lettered print |
| 06 | I wanna love you every day and every night | Painted cans |
| 07 | Mistral | Raised shop-sign letters |

Photographed, not yet cut: La Central, Rispetto!, El Jueves, La Curiosa, Barcelona brand sheet, tin shelves.

## 6. Constraints

- Cloudflare Worker + R2. Static front-end, small JSON API, images in R2. Admin actions need a token.
- Letters must be traced vectors. Raster fallbacks are not allowed.
- Accessible labels on all letter buttons; keyboard word-setting in Create.

## 7. Open questions

- ~~Where do contributed finds live?~~ R2 `finds/`, reviewed in the Workshop.
- Poster and postcard sizes: now A3 and A6 at 300 dpi. Confirm.
- Do cut-out photos (transparent backgrounds) replace the original JPGs for all spreads?
