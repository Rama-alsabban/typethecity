# Type the City

*Collect · Discover · Compose · Experiment · Generate*

An interactive archive and playground of Barcelona's vernacular typography. Letters are cut out of real photographs of the city (shopfronts, painted signs, tiles, totes, cans, prints), saved as vector shapes, and then used as the material to build words, posters and postcards.

Final vibe-coding project. Plain HTML, CSS and JavaScript (ES modules, no framework, no build step), served by a **Cloudflare Worker**. Every photo and every letter SVG is stored in **Cloudflare R2**.

## What it does

| Mode | What happens |
|---|---|
| **Home** | A living letter composition: a word set from archive letters, missing letters as gaps. |
| **Archive** | One editorial spread per source photo, with its cut letters beside it. Click a letter to open its entry and send it to the bench. |
| **Discover** | Browse the city by source. **Send a find**: photo, title, place, optional location. It joins the archive after review. |
| **Create** | Type, or pick letters from the bench, to set words on the stage. A missing letter shows "NO X IN THE ARCHIVE YET". |
| **Experiment** | Drag, scale and rotate handles, skew, recolour (ink / blue / paper), layer, duplicate, repeat, undo/redo. |
| **Generate** | Poster (A3) or postcard (A6) preview with a caption line. Export a PNG at 300 dpi, or share it. |
| **Workshop** | Admin only. Cut letters from a photo in the browser, review finds, manage sources. |

### The Workshop cutter (Collect)

The original pipeline (segmentation → connected components → label by hand → trace) now runs in the browser, in a Web Worker:

1. Pick a photo: a new one, an existing source, or a "photographed, not yet cut" photo.
2. Letters are **dark**, **light**, or a **colour** (pick it from the photo). Adjust threshold, tolerance and minimum size. Draw a **region** to work on one area; the view zooms to it.
3. Click a shape and type its character (`a` → lowercase, `A` → uppercase). Shift-click and **Merge** parts (Á + accent, i + dot). **Split** cuts touching letters. **Tab** goes to the next shape.
4. Each labelled shape is traced to a flat SVG path from its real pixels. Nothing is drawn or generated.
5. **Save** uploads the photo (if new) and the letters to R2, and they appear across the site.

## Design (direction C, Taller)

- Workshop / bench feel. Typography is the interface; photos are supporting documentation.
- Three colours only: paper `#F1EEE6`, ink `#111111`, blue `#1F3FBF`. No gradients, shadows or glass.
- Labels in IBM Plex Mono. Letters are flat black vector shapes with no background or keyline.
- Missing letters show as gaps. Nothing is generated or replaced by a generic font.

## Files

```
public/                 static front-end (served by Workers Static Assets)
  index.html            shell + nav
  css/lab.css           all styles
  js/app.js             router (hash routes, View Transitions)
  js/store.js           archive / bench / composition state (localStorage)
  js/ui.js              DOM + glyph helpers, API client, photo compression
  js/stage.js           stage rendering shared by Create, Experiment, Generate
  js/export.js          PNG export (canvas, sharp at print size)
  js/trace-worker.js    Web Worker: segmentation, components, vector tracing
  js/views/*.js         one module per mode
  _headers              security headers (CSP etc.)
src/worker.js           Cloudflare Worker: /api/* and /img/* (R2)
wrangler.jsonc          Worker config: assets + R2 binding
test/api.test.js        API tests (node:test)
recognize-letter/       Python letter recognizer for data/images (separate tool)
data/images/            original photos (not deployed)
CLAUDE.md · spec.md · log.md
```

### Storage in R2 (bucket `typelab-images`)

```
index/archive.json   { letters:[{id,ch,lc,w,h,src}], sources:[{id,n,title,kind,place,photo}], uncut:[...] }
index/finds.json     contributed finds waiting for review
letters/<id>.svg     one traced vector per letter
photos/<key>         source and not-yet-cut photos
finds/<key>          contributed photos (private until accepted)
```

Letter ids: `<CHAR><l|u>_<source>_<n>`, e.g. `Au_tote_1` (uppercase A, tote bag, first one).

### API

| Route | Who | What |
|---|---|---|
| `GET /api/archive` | public | the archive index (ETag) |
| `POST /api/finds` | public | send a find (multipart: photo, title, place, note, lat, lng) |
| `GET /img/letters/<id>.svg`, `GET /img/photos/<key>` | public | images from R2 (immutable cache) |
| `GET /api/session` | admin | check the token |
| `POST /api/sources` · `PATCH`/`DELETE /api/sources/<id>` | admin | sources (multipart with photo, or `fromUncut`) |
| `POST /api/letters` · `DELETE /api/letters/<id>` | admin | `{src, letters:[{ch, lc, w, h, d}]}`; the SVG is built server-side from validated path data |
| `POST /api/uncut` · `DELETE /api/uncut/<id>` | admin | photographed, not yet cut |
| `GET /api/finds` · `POST /api/finds/<id>/accept` · `DELETE /api/finds/<id>` | admin | review finds |

Admin calls send `Authorization: Bearer <ADMIN_TOKEN>`.

## Run it locally

Node.js is needed for Wrangler. A local copy is in `.tools/node` (not committed); with your own Node 20+ just use `npm`.

```bash
export PATH="$PWD/.tools/node/bin:$PATH"
```

```bash
npm install
```

```bash
cp .dev.vars.example .dev.vars
```

```bash
npm run dev
```

Open http://localhost:8787. The local R2 bucket lives in `.wrangler/state`. The Workshop token is the value in `.dev.vars`.

Tests (with `npm run dev` running in another terminal):

```bash
npm run check
```

```bash
npm test
```


## Deploy to Cloudflare

```bash
npx wrangler login
```

```bash
npx wrangler r2 bucket create typelab-images
```

```bash
npx wrangler secret put ADMIN_TOKEN
```

```bash
npm run deploy
```

Use a long random value for `ADMIN_TOKEN` (for example `openssl rand -hex 24`). For public launch, also add a Cloudflare rate-limiting rule on `POST /api/finds`.

## Status

The archive starts empty in R2: the letters described in earlier logs were not in this folder, and letters are never invented. Cut them again in the Workshop from the photos in `data/images`. See `log.md`.
