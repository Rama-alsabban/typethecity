# log.md: Type the City

Newest first.

## 2026-12-13 (opening motion: the cutting log)

- Three review agents (motion, interaction, art direction) judged three drafts: cutting log, sorting table, wall zoom. Wall zoom dropped (texture at 375px, needs every letter on frame one). Rama chose the cutting log.
- First visit on the homepage only (localStorage `tl.opening`): every letter in the archive is laid photo by photo, in reading order, into one page of type. The first three photos are slow, with a blue cut line under each letter; the other 125 accelerate. Mono counter "N°001 T-MOBILITAT · 0038" ends on the homepage's count line and moves into the footer. Then the rest of the page falls away left to right and the homepage's word and satellites lift from where they lie into their places. About 5.5 s.
- Any click, key, wheel or touch skips into a 0.4× hand-off (about 0.9 s). "Replay opening" in the home footer. Reduced motion: the finished page held still, then a fade (about 1.2 s). Resize ends it. Canvas is aria-hidden; one status line gives the count.
- Speed: one SVG request per letter took about 40 s locally (8 ms each), so the Worker now serves `GET /api/glyphs`: every letter's traced path, unchanged, one line per letter, built from `letters/*.svg` the first time after the archive changes and kept in R2 as `index/glyphs-<etag>.tsv` (2.7 MB, 1.07 MB gzipped; 20 ms once built). Drawn as Path2D while it streams. Not yet tried on Cloudflare: the first build reads every SVG in one request, which may hit the subrequest limit on the free plan; if the pack fails, the opening just closes.
- The 272 letters marked incomplete in the review (`public/js/incomplete.js`, from `scripts/letter-review/verdicts.json`) stay in the opening, but the homepage word and satellites never use them.
- `npm run check` OK, `npm test` 11/11 (new glyph pack test). Browser QA: desktop 1440×900 and 375×812, timing, skip, return visit, reduced-motion path (called directly, not via the OS setting).

## 2026-12-13 (letter review, nothing deleted)

- Visual review of all 4,854 letters: heuristic-sorted contact sheets, judged by 7 subagents, plus my spot-check. Scripts in `scripts/letter-review/` (fetch, sheets, merge, kept, list, delete).
- 272 marked remove (64 fragment, 59 wrong-char, 57 noise, 47 merged, 37 outline, 8 block), 4,582 keep. Every A–Z keeps versions in both cases.
- Results: `verdicts.json`, `overrides.json`, `removed.html`/`removed.csv`, `kept.html`, and a full SVG backup in `removed-backup.json`.
- User decided not to delete for now. `delete.py` is ready but has not been run; the archive is unchanged.

## 2026-12-13 (design jury pass)

- Six review agents (UX researcher, art director, motion designer, typographer, graphic designer, interaction designer) judged the site from code + 10 screenshots. Average scores before: Design 7.3, Usability 5.5, Creativity 7.3, Content 7.2.
- Fixed what several agreed on:
  - Palette: no opacity greys or lavender. Muted text is full ink at 10px/.1em caps; disabled buttons are dashed; placeholders blue; missing characters struck through.
  - Tools never open empty: first visit seeds "LLETRES / DEL / CARRER" from real archive letters (once per browser, editable, undoable).
  - Mobile: nav wraps to its own row and fits; home footer sits on paper above the letters; Create bench stacks.
  - Archive: index on one line aligned to the gutter; spreads show one hero letter + up to 17 others with "+N more"; photos greyscale (colour on hover).
  - Typesetting in Create: lowercase at x-height (0.68), descenders below the baseline, optical tracking by shape (rounds/diagonals closer).
  - Motion: home word peels in from its baseline, left to right, with a blue cut line; Next word peels out right to left; word anchored, satellites drift by depth; pointer lean reads no layout; gestures run from JS and finish instead of snapping back (flip removed); press feedback; sequenced page transition; reduced-motion re-read live.
  - Blue has one meaning on Home: satellites from the same photo as a letter in the word.
- Signature: provenance. Home has a credit line with each word letter's source N°; the exported poster and its preview carry a colophon (caption, letter/source count) and a source ledger ("B N°38  A N°55 …").
- Not done (needs a decision): merging Create + Experiment into one stage, drag from bench, swapping a placed letter's version, gap objects that export, barrio metadata for sources.
- SAM 2 / Apple Vision work in recognize-letter/ paused mid-way (code in place, 22 tests pass, not yet run end to end).
- `npm run check` OK, `npm test` 10/10. Browser QA: Home, Create, Generate, Archive (desktop + 375px).

## 2026-12-13 (all recognized letters + design pass)

- Imported every letter from `recognize-letter/output/candidates.json` with `node scripts/import-candidates.mjs --all`: 4,854 letters, 128 sources, 15 uncut photos (all 143 photos). Traced SVGs only, no redrawing. OCR labels can be wrong on graffiti/script; fix in the archive entry (Delete) or re-cut in the Workshop.
- Design review (UX, UI, type, art direction, interaction, jury) → fixes:
  - Every letter has its own hover gesture (jump, wobble, stretch, squash, lean, flip, shake, pop), fixed per id; off under reduced motion.
  - Letter SVGs load lazily (IntersectionObserver); spreads use `content-visibility:auto`.
  - Archive: sticky A–Z index, specimen view per character (`#/archive?ch=A`), letters sized by their size in the photo, photo narrower.
  - Entry: other versions of the same character, link to the specimen.
  - Create: bench "All" filtered by character; typing starts at a random version; placed letters drop in.
  - Home: denser, larger clean traces, letters lean away from the pointer, kept clear of the nav.
  - Workshop link hidden until signed in. Main actions (Export, Send find, Save) are blue.
- Test: source numbers may have 3 digits. `npm run check` OK, `npm test` 10/10. Browser QA: Home, Archive, specimen, Create bench.

## 2026-12-13 (Cloudflare build)
- Rebuilt as a Cloudflare Worker + R2 app. Front-end stays plain HTML/CSS/JS (ES modules, no build step), split into modules in `public/`.
- All photos and letter SVGs now live in R2 (`typelab-images`). Archive index in `index/archive.json`, written with etag checks so parallel saves never lose entries.
- New Workshop (admin): in-browser cutter. Dark/light/colour segmentation, region, merge, split, label by typing, vector tracing in a Web Worker. Saves to R2.
- Discover "Send a find" is real: photo upload, place, optional location. Finds wait for review in the Workshop; accepted ones go to "photographed, not yet cut".
- Experiment: handles for scale/rotate, skew, colour, layer, duplicate, repeat, undo/redo (also restores the caret), keyboard nudging.
- Generate: poster A3 (3508×4961) and postcard A6 (1748×1240) at 300 dpi, caption line, PNG export and share.
- The letter files described below (99 letters, `letters/*.svg`, `photos/`) were not in the folder. Nothing was invented: the archive starts empty and letters are cut again in the Workshop.
- QA: 10 API tests pass (auth, validation, uploads, finds, traversal, concurrency). Every mode checked in a browser on desktop and mobile. Fixed: `[hidden]` overridden by button styles, a stray "null" text node, label case with Shift, cutter auto-scroll moving shapes under the pointer, undo not restoring the caret, new lines not aligning, archive scroll position, plural labels.
- Tested the cutter on the real "Más amor por favor" tote photo (local only): 7 letters cut, traced, saved, used in Create/Experiment, exported.
- Added `recognize-letter/` (Python) for letter recognition on `data/images`.

## 2026-12-13
- Letters changed to flat black vector shapes. Removed the keyline/background layer that rendered as black boxes. Entry panel is now paper with black letters.
- Added Mistral as source 07: M, I, S, T, R, A, L cut from the red sign. Archive total: 99 letters.
- Replaced photos with Rama's PNG cut-outs (transparent background) for Las Fritas, La Pizza del Born, tote, Tell People print, and the uncut strip.
- Archive rebuilt as editorial spreads (one per source). Discover rows jump to spreads.
- Direction C, Taller, confirmed by Rama.

## 2026-12-12
- Cut 92 letters from six sources: tote, Tell People print, I wanna love you cans, Las Fritas, La Pizza del Born, Farmacia Laboratorio.
- Las Fritas letters touch, so they are split by hand-set vertical ranges. Partial glyphs (b, t, d) skipped.
- Pipeline: colour/threshold segmentation, connected components, label by hand, potrace tracing to SVG.

## Earlier
- Three directions shown (A Fachada, B Carrer, C Taller, plus hybrid). C chosen.
- First prototype with 56 letters (flat, no keyline).
- Decision: letters are vector SVG, not PNG, so they scale, recolour and export cleanly.

## Status

- Archive in R2 starts empty; letters must be cut again in the Workshop (photos in `data/images`).
- Deployed: not yet. Needs `wrangler login`, the R2 bucket and the `ADMIN_TOKEN` secret (see README).
- Verified locally in a browser: all modes, on desktop and mobile.

## Next

1. Deploy (README → Deploy), then cut the seven sources again in the Workshop.
2. Review `recognize-letter/` candidates; upload the good ones.
3. Cut El Jueves (J, V, U) and La Curiosa letters; find J, K, Q, X.
4. Decide final print sizes (now A3 poster, A6 postcard at 300 dpi).

## 2026-12-15 · Unreadable letters removed, hover box gone

- Removed the 272 letters the letter review marked unreadable (fragments, blobs, merged pieces, outlines, wrong characters) from the local archive: 4,854 → 4,582. All eight of Rama's examples matched letters on that list by shape. Full backup with every SVG path in `scripts/letter-review/removed-backup.json` (+ dated copy); restore through `POST /api/letters` (restored letters get new ids). Production R2 untouched: not deployed yet, run `delete.py` there after deploying.
- Hover box: the general `button:hover` (ink background) outranked `.letter-btn:hover`, so letters sat on a black box. Letter buttons now never get a hover background; the gesture and blue tint stay. Archive specimen cells lose their ink hover too.
- Discover rows keep their letters on narrow screens (own line under the title).
- Recognizer: SAM 2 keeps letter counters, Apple Vision lines split per RapidOCR word, smaller GPU batches with CPU fallback; `tools/run_vision_sam.py`. Six-photo test: 142 letters, 103 trusted (old: 119 / 104). 27 tests pass.

## 2026-12-15 · Extra parts cut off letters (shape change on Rama's request)

- New admin route `PUT /api/letters/:id {d, w?, h?}` replaces a letter's outline keeping its id; the box may only shrink. Each change bumps `v` in the index and the front end asks for `…svg?v=N`, so cached files are not reused (ui.js `letterUrl`, export.js).
- `scripts/letter-review/clean.py`: cut polygons (fractions of the box) → erase → drop loose bits < 4% → retrace with the recognizer's potrace → trim the box. `--preview` draws before/after, `--apply` saves. First outline of every changed letter kept in `shape-backup.json`.
- Cleaned 10 letters: Au_gaud_1 (blob under the right foot), Mu_gaud_1 (stray stroke and hook on the left), Ou_baguette_3 (blob in the counter) and specks on Mu_parc-del-centre_2, Tl_eat-better_3, Tu_bar-restaurante_3, Ou_put-your-goggles-on_6, Yu_ronda-de-sant-pere_1, Ru_paradiso_1, Ru_lapizzadelborn_1.
- Checked every multi-piece letter (24 besides i/j): the other second pieces belong to the letter (tildes, cedillas, ball terminals, broken arms) and were kept.
- Attached extras on single-piece letters can't be found reliably by shape rules; they need a visual pass. Local archive only; re-run the cuts on production after deploying.

## 2026-12-15 · Objects: things from the photos, in 3D and flat

- New section **Objects** (`#/objects`, nav link). A pile of six physical things from the archive's photos: oat milk carton (bebida de), T-mobilitat card, rice drink carton (arroz), sardine tin (sardinhas), cockle tin (berberechos), Glovo box. Reference: twomuch.studio's heap of objects (principle only).
- Each object is printed only with letters cut from its own photo (missing characters are gaps: "G ovo" has no l). Front: the word; back: every letter the photo gave, in cut order; sides: N° and count labels in Plex Mono; top: one large letter. Flat colours only: paper, ink, blue; volume by tinting faces, no shading.
- Built with CSS 3D (no library): `public/js/objects3d.js` builds flat nets whose faces hinge and fold (boxes; the tin is a 20-sided strip with lid and base). Open an object to drag-turn it, fold it with the slider or Flatten, pick other letters, and export the flat net as SVG at real size (1 unit = 1 mm) with ink cut lines, dashed blue fold lines and a glue tab.
- Archive: a photo that has an object keeps it tucked behind its edge as a flat card (the T-mobilitat card peeks out of the wallet photo). Drag it out of the photo; click to open the folding object.
- Postcard and poster left as they are for now (Rama's call).
- Checked in the browser at 1280 and 375 wide: pile, fold/flatten, tin, card pull-out drag. SVG exports parse; not yet printed and folded for real.

## 2026-12-15 · Objects wear their real photographs (Rama's call)

- Each object now shows the side the camera saw as it really is: cut out of the photo with SAM 2 (background removed), straightened with a 4-corner perspective warp (round lids: ellipse → circle). Whatever covered the object stays a transparent gap, nothing is painted in. Tool: `recognize-letter/tools/object_faces.py`, settings in `tools/object_faces.json`. Textures in R2 `objects/*.webp` (served at `/img/objects/…`; upload with `wrangler r2 object put typelab-images/objects/<name>.webp`).
- Real colour always in Objects (exception to the three-colour rule, this section only). Sides the camera never saw keep the photo's own letters. Object proportions follow the photographed face.
- SVG net export embeds the photo faces, so the printed net carries the real packaging front.
- Note: the T-mobilitat face shows Rama's name as printed on the card.
- Glovo: the real object is a bike with the yellow bag; the bike photo is not in data/images yet. Until it is, the Glovo object is the bag (box).
- `scripts/import-vision-sam.py`: imports trusted letters from the Apple Vision + SAM 2 run for chosen photos; uncut photos become sources.

## 2026-12-15 · Letters from the 21 photos that had none

- Ran Apple Vision + SAM 2 on the 21 bare photos (6 zero-letter sources, 15 uncut). 83 cut-outs; most are rough (hand-painted, mirrored through glass, rotated, outline lettering), and several "trusted" ones carried the wrong label.
- Hand-checked: kept 8 that read as their label, as cut: C (cabana), P (paellos), 5 (tes), a (nadal-al-porort), and M Y K A from IMG_2044, a second MYKA cup photo, now source N° 129 (left the uncut list).
- 13 photos still give no usable letters (several have none to cut). Archive: 4,590 letters, 129 sources, 14 uncut. Local only; replay on production with `BASE=… ONLY=… python scripts/import-vision-sam.py …`.

## 2026-12-16 · Rama's corrections: C, E, panot flower

- Removed `Cu_favor_1` (broken C) and `Eu_eres-mi-oasis-lo-juro-po_4` (E with a wrong foot), found by shape match against Rama's screenshots. Also removed the two rings `0u_untitled_1/2` from the panot photo. All four added to `removed-backup.json` with their SVGs (replay with delete.py on production).
- New symbol ✿ (Barcelona panot flower), `✿u_untitled_1`, from photo N° 07. The relief is stone on stone, so no mask could be cut: the five rings were measured on the photo (centres, inner edges by edge strength; band width from the centre ring) and drawn at those sizes. Worker accepts ✿; Archive lists it after the digits; `*` types it in Create; screen readers read "Barcelona flower".

## 2026-12-16 · Jury round 2 → places, spreads, weak letters, the Map

Six-role jury (UX, art direction, motion, type, graphic, interaction): about 7/10. Shared verdict: the city is the subject but never a place; spreads ignore case and spacing; weak glyphs in hero spots; mobile nav; three look-alike tools. Built, in Rama's approved order:

- **Places from GPS.** `scripts/places.py` reads each photo's GPS and the 73 neighbourhood outlines (BarcelonaCiutat_Barris.csv, Ajuntament de Barcelona open data, CC BY 4.0, downloaded with Rama's OK). 115 of 129 sources now have `place` (barri), `district` and `at` (UTM 31N metres, rounded to 50 m by the server so no exact spot is published). 14 have no GPS. Outlines simplified to `public/data/barris.json` (75 KB). Worker: PATCH /api/sources accepts `at` (inside Barcelona only) and `district`; test added.
- **Archive spreads typeset.** `metrics()` moved to ui.js (shared with Objects). Hero = tallest capital (not the biggest cut); others on one cap height, lowercase on the x-height, descenders below the line, 6% side-bearing (no more touching letters).
- **Weak letters.** 20 letters measured as ragged (outline 1.32× a smoothed copy), outline/inline cuts with extra holes, or 3+ stray pieces → `public/js/weak.js`. They stay in the archive; Home and Discover never lead with them (the CABANA C left the Home word).
- **Mobile.** Real-device check: the Home word fits (headless screenshots had laid out wider than 390 px); the nav now wraps to a second line so every section shows.
- **Map (#/map).** One canvas, the plan turned 45° (Eixample grid square to the screen, sea below; sea = lower edge of the coastal neighbourhoods). Neighbourhood hairlines; names set in letters that neighbourhood gave (gaps shown; under half found → mono label). Three steps: city (one letter per place), barri (each photo's title set in its own letters), close (all letters, each a link to the archive). Type one character: every copy lights blue with a count. Type a word: it is walked across the city, nearest place per letter, one letter per place, route drawn in blue, word set below with each N°; "Set in Create" puts it on the stage. Photos without GPS sit in a "Sense lloc" tray. Drag, wheel, pinch, +/−, arrow keys; state in the URL; a hidden list of places for screen readers. Glyph pack loader moved to `glyphpack.js` (shared with the opening).
- Not done yet from the jury list: merging Create/Experiment/Generate into one MAKE page; motion tokens and shared-element transitions.

## 2026-12-16 · Make: Create, Experiment and Generate are one page

- Nav is now Archive · Map · Discover · Make · Objects. `#/make` is the one composer (compose.js); `generate.js` removed.
- One stage: type to set letters at the caret; click a letter to select it (handles, size, rotate, skew, colour, layer, repeat); typing lets go of the selection. Bench letters always set at the caret.
- With nothing selected the side panel is the export (caption line, resolution, Export PNG, Share). The caption line and letter ledger are drawn on the stage itself, so the stage is the poster.
- Old links `#/create`, `#/experiment`, `#/generate` redirect to `#/make`. The Map's "Set in Make" lands there.
- Testing note: the store writes the composition from memory on `pagehide`, so restoring localStorage then reloading is undone. Restore through `import('/js/store.js')` instead. A browser test overwrote the local starting composition this way; it was re-seeded (LLETRES DEL CARRER).

## 2026-12-16 · Motion: one set of timings, carried letters

- Tokens: `--ease-out` (arrive), `--ease-in` (leave), `--ease-soft` (hover), `--t-quick` .16s, `--t-base` .26s, `--t-slow` .42s in lab.css, mirrored as `EASE`/`DUR` in `public/js/motion.js`. Every one-off curve and duration in CSS, ui.js (hover gestures), home.js and opening.js now uses them.
- Carried letters: the letters inside the link or button you click are named before the page swaps; after the new page mounts, the same letters (by id: glyphs now carry `data-id`) take the same names, so they travel instead of fading. Discover row → its letters fly into the source spread; a Home letter → it lands in the large letter of its Archive entry (the entry now opens at once, not after the fade). One copy in flight, no cross-fade. Letters not on screen at either end just fade.
- The Archive scrolls to a source during mount, not next frame: the browser pauses frames while a page transition is prepared (waiting for one blanked the page; fixed).
- Reduced motion: no page transitions at all (as before), so nothing travels.
- Not covered: the Map is a canvas, so its letters can't travel yet; same-page moves (Archive → another source) don't animate.

## 2026-12-16 · Rama's picks: La Pedrera L and P, MISTRAL M

- Cut by hand at Rama's request: `Lu_casa-mila_1`, `Pu_casa-mila_1` (the capitals of "La Pedrera", N° 79) and `Mu_mistral_1` (N° 108, the photo with the Bon Nadal sign).
- Method: SAM 2 box cuts took in neighbouring letters (a, e, IS), so the cut is by colour against the local ground (Lab distance; red a* for the sign on the dark shutter), keeping only the connected shape under the letter's stroke. Pinholes under 30 px filled; nothing redrawn. The M keeps the sign's red side returns, as photographed.
- Saved for the production replay in `scripts/letter-review/added-by-hand.json` (POST each src's letters to /api/letters).
- Archive spreads: the big letter now always leads its spread (before, with 18 letters or fewer it stayed where it was added, so the new La Pedrera L sat below the fold). Photos with no letters are handled.

## 2026-12-16 · Casa Milà re-cut from a clean image

- Rama supplied a clean La Pedrera – Casa Milà image (not published, not stored in R2) and asked for its letters. All 11 rough Casa Milà cuts (incl. today's L and P) were removed (backed up in removed-backup.json) and 17 clean letters added: L a P e d r e r a · C a s a M i l a. The i keeps its dot; the à keeps only its a (accents are filed under the base letter). The dash is not a letter. Cut by tracing the image upscaled 6× with smooth interpolation, threshold 50%; nothing redrawn.
- Worker: new and reshaped letters get `v` = a time stamp, so a letter file under a reused id (ids are re-used after a delete) gets a new URL and is never served from the one-year browser cache.
- Replay after deploy: run delete.py BEFORE re-adding added-by-hand.json (the new ids reuse removed ones).

## 2026-12-16 · Casa Batlló re-cut from a clean image

- Source `gaud` (N° 05) is the Casa Batlló façade; its title was a misread "GAUD", now "Casa Batlló". Its 2 rough cuts (A, M) were removed (backed up) and 24 clean capitals added from an image Rama supplied (not published): C A S A B A T L L O · G A U D I B A R C E L O N A. Accents on Ó and Í left out (filed under the base letter). Same method as Casa Milà. Saved in added-by-hand.json for the production replay (after delete.py; also PATCH the title).
- Then, at Rama's request, N° 05 keeps only the words on the façade itself: CASA BATLLO GAUDI (15 letters). The 9 BARCELONA letters were removed (they never had a photo of their own; the clean image is not published). Replay file updated to match.

## 2026-12-16 · Jury build, phases 1–2: structure and the Archive sheet

- **Objects removed.** `objects.js`/`objects3d.js` moved to `retired/objects/`; the Archive pull-out is gone. `#/objects` → `#/archive`.
- **Discover folded into Archive** as the List view (`#/archive?view=list`); `#/discover` redirects there. Nav is now Archive · Map · Make.
- **Archive sheet** (`public/js/sheet.js`, `public/js/halftone.js`): every source is a halftone cut-out (ink dots on paper, rough scissor edge, never a rectangle), with up to three of its letters laid around it and an `N°` on a hairline leader. Grouped by barri between large Plex Mono brackets. One source a day prints blue.
- **Filter:** `?ch=R` turns every R on the sheet blue and fades photos without one; "Every R, large →" is the specimen, now at `?spec=R`.
- **Source page:** `#/archive/<id>` shows that photo's spread alone, with ← / → neighbours and "Set these letters in Make".
- **Crops:** sources carry `crop` [x0,y0,x1,y1] (fractions, PATCH validated, tested). `scripts/crops.py` derives them from the letter boxes (`scripts/letter-review/letter-boxes.json`); casa-mila and gaud set by hand (in `added-by-hand.json`).
- **Thumbs:** `scripts/thumbs.py` writes 640 px greyscale crops to `data/thumbs/` (5.8 MB, 129 files), served from R2 `thumbs/` (new allowed prefix). Name follows the crop, so caches never go stale. Falls back to the full photo.
- Make on phones: toolbar and bench no longer run off the right edge.
- Checked in the browser: sheet at 1440 and 375 px, R filter. `npm run check` ok, `npm test` 12/12.
- **Replay after deploy:** `crops.py` (+ the two hand crops), then `thumbs.py` and upload `data/thumbs/*` to R2 `thumbs/`.

## 2026-12-16 · Jury build, phase 3: the camera postcard

- **Templates:** Postal A6, Ticket A6 (right 30% is a receipt), Cartell A3. Same format keys as before (`postcard`, `poster`) plus `ticket`, so saved layouts keep working.
- **+ Face** (`public/js/camera.js`): notice "Camera stays on this device" → front camera with an oval guide → 3·2·1 in found numerals → drag 18 points to cut the face → ink or blue halftone on the stage. "Use a photo" works with no camera, or if the camera is refused.
  - Privacy: the frame never leaves the browser. Tracks stop the moment the shot is taken and when the dialog closes. Faces live in a memory map (`shapes.js`), are left out of `tl.comp` (`storable()` in store.js), and disappear on reload. The export re-prints the face locally at full size.
- **+ Burst:** flat spiky polygon, seeded (New shape), blue by default. **+ Box:** square-cornered speech box, outline only, tail left/right; the caret moves inside so you type the words in found letters.
- `halftone.js` is the shared press (archive prints and the face). Shapes draw from the same geometry on the stage (SVG) and in the PNG (canvas).
- **Receipt:** one line per letter (letter, N°, barri), total, date; 2.4% of page height ≈ 7 pt on a printed A6. Same layout on the stage and in the PNG.
- Checked in the browser: photo fallback → cut → blue face on stage; burst, box, Ticket receipt; PNG export with face, shapes and receipt; storage holds burst and box but not the face; phone at 375 px with no overflow. **Not tested:** the live camera path (getUserMedia, countdown), which needs a real camera and permission.

## 2026-12-16 · Jury build, phase 4: system

- **Two button styles:** ink outline, and blue fill (primary and pressed). Disabled drops the frame (outline) or the fill (blue); the dashed style is gone, and so is the blue text on the Add buttons.
- **One gap style:** a missing letter is a blank on the baseline, a 1 px ink hairline, everywhere: Home, the Map canvas and the Map walk (both were blue boxes). The halftone placeholder outline is gone (unprinted cut-outs are just paper).
- **Timings on tokens:** `DUR.stagger` / `--t-stagger` (30 ms) added. Gestures, the Home peel and fades, the opening and the CSS flash/press all use `DUR`/`EASE` (`--t-*`/`--ease-*`). Left off-scale on purpose: Home's ambient drift (6–10 s loops), the caret blink (1 s), and debounce timers (not motion).
- **Ledger legible:** the colophon is set in real points from each format's paper size (`FORMATS.mm`): caption 8 pt, ledger 7 pt, up to 4 lines, on the stage (`--pt`) and in the PNG. Was about 2 pt on a printed postcard.
- **One header rule and one gutter:** only the bar has a full-width rule under it (Archive head and Make toolbar rules removed). Side panels, the entry dialog and the camera dialog pad by `--gut`.
- Checked in the browser: Make, Home, Archive, Map at 1280 px. Not seen: the Map's new baseline gap (needs a walk with an unlocated letter). `npm run check` ok, `npm test` 12/12.
- Note: at 7 pt the colophon is taller; on a postcard, letters set near the bottom can touch its rule.

## 2026-12-16 · Rama's round: no dots, rare letters, Galería Maxó, two reviews

- Archive sheet: halftone dots replaced by greyscale cut-outs (scissor edge; featured source gets a blue edge line). Map barri-name gaps now the ink baseline hairline (missed in phase 4).
- 13 hand-checked rare letters (Q Z K V W Y J) added from photos already in the archive (`added-by-hand.json` → rare-letters-2026-12-16).
- Galería Maxó photo added as a source; trusted recognizer cuts imported (not hand-reviewed yet). Accented í/ó not stored: CHAR_RE has no accents.
- Designer and art-director reviews received (art director 7/10). Not built yet: sheet row/baseline layout with one large letter per print, centred spread without the dead column, phone header, Make toolbar, sources spelling their own word, colophon.

## 2026-12-17 · Designer round: sheet, source page, phone header

- **Archive sheet** (`sheet.js`): one row unit (`--row`, 120–168 px; 112 on phone). Every print is one row tall on a shared bottom line; the barri's richest source opens at two rows. Pale greyscale prints with a rougher scissor edge; the featured source is a blue-on-paper duotone. One letter per print, the source's best capital, half outside the print's lower right corner (space kept for it). N° as a paper tag inside the print. Brackets set at the row's size, "(" before the first print and ")" after the last. Group label is a plain line above. Phone: each barri is a horizontal swipe strip.
- **Source page:** one centred object instead of the 4/8 column split: the photo as a cut-out (CSS clip-path scissor edge, greyscale), its letters as one line across the photo's lower edge, then one caption line. No empty column.
- **Sources spell their own words** where the letters allow (art director's first point): e.g. MISTRAL instead of "Alsrtim". Unused letters follow; words never break across lines.
- **Phone header:** bar on one line; archive count and Sheet/List on one line; "Every letter A–Z collected" hidden when nothing is missing. First barri starts ~120 px higher.
- Checked in the browser at 1440 and 375 px. `npm run check` ok, `npm test` 12/12.
- Still open: Make toolbar regroup (FORMAT · ADD · SIZE), Home word fitting on phone, colophon/about, postcard back, accented letters, the last ~22 recognizer photos, hand-cutting Maxó's PERICOLO DI MORTE / LEON / CARTES.

## 2026-12-17 · Galería Maxó signs, cut by hand

- Colour-cut from the Galería Maxó photo (scratchpad `maxo/cut.py`, traced with `trace_mask` at 2–3× for smooth curves), each checked by eye:
  - PERICOLO DI MORTE (dark on yellow): R I C O L O · I M O R T E (12).
  - LEON (red on black, the O keeps the poster's figure as its counter): L E O N (4).
  - Galería Maxó (pale pink on red): G M x (3). The pale a l e r came out as blobs or broken, so left out; í and ó wait for accented letters.
- Not cut: CARTES (embossed brass, no colour difference), NO GRACIAS (about 25 px tall), Barcelona (too broken).
- Source retitled "Galería Maxó"; 25 letters in all. Replay batch in `added-by-hand.json` → galeria-maxo-2026-12-17.
- Source page: letters not used by the title now wrap freely instead of sitting in one unbreakable word.

## 2026-12-17 · Accented letters

- Rama's call: accented vowels are collected as their own letters. Worker `CHAR_RE` now allows À Á È É Í Ï Ò Ó Ú Ü (with Ñ, Ç), lowercase included; other accents are refused (tested). Workshop accepts them too.
- Archive index lists an accented letter once the archive has one (Í, Ó so far). Make typing, the Map's word search and the source-page spelling use an accented cut when one exists, else the plain vowel (as before). Ñ and Ç never fall back.
- First accented letters: í and ó from Galería Maxó, cut with their accents merged (`added-by-hand.json` → galeria-maxo-accents-2026-12-17). **Replay only after deploying the new worker.**
- `npm run check` ok, `npm test` passes (accent tests added). Checked in the browser: index shows Í Ó; the Maxó page spells GLERí MXó.

## 2026-12-17 · Fix: letters flashing as black blocks

- Found by the designer review: a lazily loaded letter painted its full box in ink until its SVG mask was attached (visible on slow loads, e.g. source pages). `.glyph[data-m]` is now transparent, and `ui.js` drops `data-m` once the mask is set. Checked on #/archive/mistral.

## 2026-12-17 · Archive opens on a turning ring

- Designer agent studied Rama's reference (a 3D ring of cards that spins, flips and leads into a detail panel) and reviewed the Archive: it read as a uniform photo gallery, with photos beating letters and nothing to hold.
- Rama lifted the three-colour rule. New palette (CLAUDE.md rule 4): paper, ink, blue, plus night blue `#142A85` and taxi yellow `#F4C20D`, both only on blue ground.
- `public/js/ring.js`: a blue stage at the top of `#/archive` with a CSS-3D ring of real cut letters. A–Z by default (one strong capital each, spread across neighbourhoods); `?ch=X` shows up to 32 versions (18 on phone), one per photo, ordered by neighbourhood, with the total large behind. Far side is night blue and mirrored, the front letter is yellow.
- Drag (with inertia), sideways wheel or arrow keys turn it; a side letter turns to the front; the front letter flips to its scissor-cut photo with a yellow N° tag; pressed again it opens that letter's ring, or the photo's page. Escape flips back / returns to A–Z. Slow drift only while on screen; reduced motion: no drift, no easing.
- The neighbourhood sheet stays below as the full index. Prototype page removed.
- Checked in the browser at desktop and 375 px (no overflow): turning, flipping, A → letter ring → filter. Reduced motion not tested in the browser.

## 2026-12-17 · Photo floor, plain rectangles

- Designer + art director agent judged Rama's two photo references (a turning oval of edge-on photos grouped by project; a twisted image ribbon). Took the oval's principle, dropped the ribbon (louder than the letters, no grouping, needs WebGL).
- `public/js/floor.js`: under the blue letter ring, on paper, every photo (60 on phone) stands as a plain 4:5 panel on a wide oval seen from ~62° above, turning slowly; arcs per barri with gaps, names floating around it (barris with 3+ photos showing; the rest stay in a screen-reader list). Drag / sideways wheel / arrows turn it; it only drifts while half or more of it is on screen.
- Colour baked in canvas per thumb: ink→paper duotone by default, blue→paper for matches, full colour on hover. Click a barri name: the others fly out and its photos fill the oval in blue (click again, "All ×", to return). `?ch=X`: only photos holding X, blue, with their X in front. The letter ring's front letter lights its photo in blue.
- Torn edges removed everywhere: sheet prints, the ring's flip (now full colour), and the source page photo (now whole, uncropped, full colour). `scissorClip` deleted.
- CLAUDE.md rule 3 reworded: photos are plain rectangles, never shaped, never a grid of cards.
- Checked in the browser at 1280 and ~630 px: turning, barri filter and back, ?ch=R, source page. Not checked: real phone touch, reduced motion. The barri sheet still sits below the floor.

## 2026-12-17 · Sheet moves to List

- `#/archive` (now labelled "Ring") is the letter ring + photo floor; `?ch=X` filters both. The neighbourhood sheet, the "not yet cut" strip and the send-a-find form now live in List (`?view=list`). The old Discover rows are no longer shown (the sheet covers them); `findForm` is exported from discover.js for this.
- Checked in the browser: Ring shows ring and floor with no sheet; List shows 14 barri groups and the form.

## 2026-12-16 · Curation, La Pedrera photo, letters in reading order

- **Curation** (Art Director / Curator agent reviewed all 130 sources + 14 uncut photos). Removed at Rama's request: receipt `total`, milk `arroz` + `bebida-de`, cherries `tomatecherry`, `glovo`, tins `baguette` + `tes`, Agencia Tributaria ticket `delegacion-de-poblenou` (8 sources, 288 letters; no character lost from the archive). `sardinhas`, `arroyabe`, `berberechos` were removed and then restored at Rama's word ("i like these"), with their original letter ids; their numbers changed to N° 131–133. Full backup (records, letter SVGs, photos): `scripts/letter-review/removed-sources-2026-12-16/`.
- Agent's further suggestions, removed at Rama's word ("Remove all 12"; 465 letters, no character lost, same backup folder): remove `marcilla`, `t-mobilitat` (shows Rama's printed name), `area-de-barcelona`, `myka`, `myka-2`, `hot-dog`, `en-el-port-olimpic`, `barcelona`, `ihave`, `renoir`, `epica-remontada`, `elreyfelipe`; several borderline print/indoor items; uncut photos worth cutting: `2mrst53q` (BARCELONA marquee), `geq5admj`, `ivtvqvdh`, `s7zi2gvt`, `zj64kz7y`.
- **La Pedrera:** `casa-mila` photo replaced with Rama's street photo (Image 01, kept in `data/replaced/la-pedrera-image-01.jpg`); the old ticket photo is backed up with the removed sources. Crop set on the "La Pedrera" totem, place corrected to la Dreta de l'Eixample (district Eixample, 50 m position), thumb regenerated. Worker: new `PUT /api/sources/:id/photo` (letters kept, old photo deleted, crop cleared).
- **Reading order:** sources carry `seq` (PATCH, validated: every letter must belong to the source). `scripts/reading-order.py` builds it from the recognizer's OCR lines (lines, words, repeats; inner letters never cut become gaps); hand-cut sources (casa-mila, gaud, galeria-maxo) are written in the script. 119 sources, 4335 of 4354 letters placed. The source page sets the letters line by line from `seq` (first ~24 letters, "+N more" shows every line, then the few unplaced letters); `spell()` is now only the fallback.
- Tests: 13/13 (new: seq + photo replace). Checked in the browser: La Pedrera, Galería Maxó, a 530-letter wall text.
- Archive now 3889 letters · 110 sources.
- **Production replay:** deploy worker → delete the 8 + 12 sources → `PUT casa-mila/photo` with Image 01 + PATCH crop/place → thumb → `python3 scripts/reading-order.py` (BASE/ADMIN_TOKEN).

## 2026-12-16 · Rama's new photos cut, folder synced

- Rama took photos out of `data/images` and added 23. Synced the archive to the folder:
  - Removed (photo no longer in the folder; backed up in `removed-sources-2026-12-16/`): sources `inseparable-from-the-anx`, `no-m-hauria-sorpres-gens`, `das-naturbild`; uncut `2zt8s9ff`, `dntikihv`, `hbsgx5nr`, `mmggw4he`. `casa-mila` kept (it already uses Image 01, which is `IMG_3898.jpg` in the folder).
  - `IMG_9380.JPG` is the Galería Maxó photo again: marked as that source, not imported twice.
- Recognizer run on the 23 new photos, imported with `--min-conf 0.8 --min-h 40 --per-source 999`. 19 new sources, N° 134–152 (Açaí me, trapped inside, Pau Casals, Gràcies, SOS, L'era atòmica, Hokei, Haiku, Obelisc, Dumpling House, Labori Ceràmics, Carcagente, Cachitos, Riera fotografia, Tablao Flamenco, METRO, Chocolate Amatller, Vedella de Girona, L'Ovella Negra). L'Ovella Negra came from the Vision + SAM cutter (4 trusted letters).
  - Checked by eye: 9 junk or mislabelled cuts deleted (backed up); OCR titles corrected.
  - Places from GPS for the 5 photos that carry it; WhatsApp photos have no GPS and stay "Barcelona".
  - Letter boxes added to `letter-boxes.json`, crops (`crops.py` now takes source ids), reading order, thumbs.
- `import-candidates.mjs` now skips files no longer in `data/images` and files already imported by Vision + SAM. A second `--all` run had re-added 6 old photos to uncut; those were removed again.
- Not yet cut: 12 photos. The recognizer finds nothing usable in them, so they need hand-cutting.
  - Worth cutting: BARCELONA marquee `2mrst53q`, FCB `ivtvqvdh`, Mesón Castilla `zj64kz7y`, HOHOHO `s7zi2gvt`, escola `geq5admj`, El Corte Inglés `mwrypwib`.
  - Little or no type: `9dxy37ze`, `a6iqj8ut`, `4kr6p5ep`, `xg462r6y`, `wicny7pz`, `awxmx38q`.
  - Captions show file names.
- Fix: on source pages the longest word is now sized to fit the page width (CACHITOS ran off a phone screen). All 126 source pages checked at 634 px: nothing overflows.
- Archive: 3508 letters · 126 sources · 12 uncut. Tests 13/13.

## 2026-12-16 · Not-yet-cut photos: 5 cut by hand, 6 dropped

- Dropped at Rama's word ("Cut 6, drop 6"; backed up): `9dxy37ze` heart in bark, `a6iqj8ut` and `4kr6p5ep` gallery walls, `xg462r6y` Arabic posters, `wicny7pz` street corner, `awxmx38q` T-shirt shop.
- Cut by hand (colour masks from seed points or numbered components, traced with `trace_mask`, every letter checked by eye; nothing redrawn). Each photo became a source via `fromUncut`, with its reading order:
  - N° 153 BARCELONA, the marquee letters. Front faces only; bulbs filled, the O keeps its heart counter. The tilted A and the sideways R are kept as they stand.
  - N° 154 FCB. The C is partly hidden by a pillar in the photo, so only its visible curve is cut.
  - N° 155 MESÓN CASTILLA: 11 letters. The I and first L are fused with the sign's edge, so they stay gaps (CAST··LA).
  - N° 156 HOHOHO: bulb letters, kept as dots.
  - N° 157 escola: road paint, read sideways, rotated upright.
- Not cut: El Corte Inglés (`mwrypwib`). Stone letters on a stone wall, about 30 px tall, visible only as shadow, so tracing would invent shape. Needs a closer photo.
- Tools kept in `scripts/hand-cut/` (seedcut.py, comps.py, pick.py, commit.py, grid.py + the per-photo specs). `*_done.json` hold the traced letters and seq for replay in production (source from the uncut photo, then POST letters, then PATCH seq).
- Fix: `.import-state.json` still mapped removed photos to their old source ids, and the new BARCELONA source reused one of them. Removed sources are now marked `removed:<id>` and `places.py` skips them; BARCELONA's place reset to Barcelona (WhatsApp photo, no GPS).
- Archive: 3543 letters · 131 sources · 1 uncut. Checks ok, tests 13/13.

## 2026-12-16 · Art Director round 2, typing, no dots

- **Curation (Art Director agent, read-only review).** Removed 10 sources, local only, with backups in `scripts/letter-review/removed-sources-2026-12-16/` (round "Art Director review 2"): hokei (sushi box in hand), a-cloud-s-day (book), rispetta (table card), susmie-s + designed (brand bag and flyer), analati-anidod + frederic (selfies), al-tour-since-1987 (T-shirt on a stranger), mfh + bnn (motorbike licence plates: privacy). No character lost. Archive now 3412 letters · 121 sources. Borderline list (duplicates, CCCB series, tote bags, faces in torrons / busca-elcaganer) left for Rama. Production: replay the same DELETEs after deploy.
- **Make, typing.** A letter that does not fit now moves its whole word to the next line, and its baseline is taken after the wrap (before, the wrapped letter kept the old line's height and landed on top of the line above). Leading is cap + descender + air (1.38× size, was 1.18×). At the bottom of the page no more lines are piled on top of each other: a toast asks for a smaller size. Browser-checked: 63 letters, two lines and wraps, no overlapping boxes.
- **No dots.** The face on the Make stage now prints as a flat one-colour tone (ink or blue, clear where the photo is light) instead of a halftone; same function for stage and export. `halftone.js` is no longer imported.
- **Duplicates removed** (Rama: "Remove duplicates"): mas, mas-2, favor (kept amor), vivari (kept vivari-2, closer), bar-veni (kept bar-veni-2, no passer-by), mistral-2 (kept mistral), generes-de-punt (kept 63-latorre, same shopfront). Backed up as round "duplicates"; no character lost. Archive now 3342 letters · 114 sources. Production: replay the DELETEs.

## 2026-12-17 · Welcome page: the letter loop

- After Rama's reference video (images in a turning ring → cloud → one image → row → full grid with a hole), done with letters, not photos (photos stay off the homepage). `public/js/views/home.js`: about 210 archive letters (110 on phones) run ring (turning) → cloud (drifting) → collapse into the word's first letter, large → the word with its source N° credit line → a field of letters filling the page around the word → fade, next word. Blue = letters from the word's own photos, as before. Each piece is drawn at its largest size and only scaled down, so letters stay sharp. The loop waits while a letter is pointed at; Next word skips; the first-visit opening lands on the field. Reduced motion: the field and word, still.
- Browser-checked at 634 px and 1280 × 800: all five formations, no console errors. Reduced motion not checked in the browser.

## 2026-12-17 · Map: no gaps in names

- Rama: "fill up all the missing letters in the map". Barri names and photo titles on the map now borrow real letters when their own place/photo did not give one: own photo → own barri → nearest located places → anywhere in the archive (`borrow()` in `map.js`). Nothing drawn or set in a font; a character the archive never collected is still a gap. Walk-a-word still needs located letters (its gaps unchanged).
- Browser-checked: barri names (Gràcia Nova, Sagrada Família, Eixample, Ribera, Raval, Gòtic, Poblenou) and titles at z 0.42 have no gaps; no console errors.
- **Removed `untitled`** (N° 07, pavement tiles with feet, no lettering; Rama: "Remove it"). Backed up. Its one letter was the archive's only panot flower ✿ (typed as `*` in Make), so Make now shows "No ✿ in the archive yet". Restore from the backup if the flower should stay. 3341 letters · 113 sources.
- **Panot flower restored** (Rama: "Restore the flower"): source re-created as `untitled` → title "Panot", N° 158, photo cropped to the tiles (feet cut off), same place/GPS; letter back under its old id `✿u_untitled_1`, so saved layouts still find it. 3342 letters · 114 sources. Production: the original N° 07 source still exists there; on replay just PUT the cropped photo and retitle instead of delete/re-create.

## 2026-12-17 · Three redesigns built (Rama: "Build all three")

- **Archive photo wall** (`public/js/wall.js`, replaces the photo floor under the ring): every photo at its sign's proportions in a bleeding, endless masonry; ink→paper duotone (SVG filters in `index.html`), full colour on hover with a blue plate carrying the sign's own letters; fixed blue letter rail at the bottom (chosen letter taxi yellow; photos holding it go blue→paper, the rest fade to 10%). Touch: first tap shows the plate, second opens. `floor.js` is no longer used.
- **Source page as a spread** (`sourcePage()` in `archive.js`, old centred `spread/solo/readLines` removed): photo left, sticky, with a ruled caption table; right a large N°, the sign re-set in reading order sized to the column, "Set these letters in Make", the full set; neighbours below named in their own letters. Phone: letters first.
- **Make on blue ground** (`compose.js` DOM + `public/css/pages.css`): tools as a text rail (format, sizes at growing sizes, add, edit), poster the only paper object, a type line under it showing what was typed with the yellow caret and ↵ Line / ⌫, export/selected panel on the right, bench as a night-blue strip. All real features kept.
- CLAUDE.md rules 3 and 4 updated for the wall and the blue working surface. Prototypes moved out of `public/` to `scripts/design-review/proto/`.
- Browser-checked at 1280 × 800 and 375 × 812: wall, source spread (you-love, barcelona), Make typing + selection; Rama's composition restored after the test. Not checked: touch taps on a real phone, reduced motion.

## 2026-12-17: Featured photos, the photo-card ring, label sheets

- **Bar Veni**: the wider shot is back (N° 159, original letter ids, seq and crop restored).
- **Featured**: `PATCH /api/sources/:id {featured: true|false}` (test added). Featured: Farmacia Laboratorio (armacia), Tablao Flamenco (miaudalnasfs), both Bar Veni shots, Las Fritas (cerveceria-beer-bar), La Pizza del Born, Riera fotografia. On the wall they span two columns in full colour with an N° tab (the masonry is now absolutely placed, so two-column tiles fit). On their source page the photo runs full height above the letters.
- **Archive opening**: the letter ring is replaced by `cards.js`, a ring of upright photo cards seen from above, turned by scroll (one full turn over the section). The front card is outlined in blue and shown large at the top left in colour with N° and title; its name is set below in its own letters (gaps where a letter was never cut). "Scroll" label bottom right (top right on phones). The wall's letter rail now hides while the ring is on screen. `ring.js` is no longer imported.
- **Make → Labels**: one button sets an ink sheet of eight labels from the last words typed (topped up with city words): olive tall label with a word up its length, lilac stack, stepping letters, cream one-letter column with a striped band, lilac menu with a wine spine, sky label with a climbing word, wine label in a striped frame, orange label in a lemon frame. New item kind `panel` (flat fields + striped bands, square corners), drawn in the stage and the PNG export. New colours apply to label sheets only (rule 4). Letters are never stretched or boxed singly; an uncut letter is a gap.
- Checked in the browser at 1280×800 and 375×812: ring turns, preview follows, wall loads 230 tiles with featured ones in colour, featured source page, label sheet renders and exports a PNG. User's composition backed up and restored.
- Not tested: real phone scrolling, reduced motion for the ring (it only moves on scroll), label sheet at Postal/Ticket (it switches to Cartell).

## 2026-12-17: Make → Design, posters and postcards

- `labels.js` is replaced by `designs.js`: shared primitives (panel, line, stack, column, steps) and six designs set from the last ~10 words typed (topped up with city words). Poster (Cartell): **Sheet** (the eight-label sheet), **Big word** (one word climbing a full-page label with striped ends, small words above and below), **Menu** (a word down a spine, a list stacked beside it, a label strip on top). Postcard and Ticket: **Climb** (a word climbing across a field, small words in two corners), **Steps** (letters stepping down a card with a striped foot), **Frame** (two or three lines inside a striped frame). On the Ticket the design keeps to the left 70% so the receipt stays.
- Four colour schemes, each a ground plus fill/text pairs so text always reads on its field; label colours only. **Shuffle** gives other letters and the next scheme; pressing the current design again gives other letters.
- Make rail: a **Design** group under Format lists the designs for the current format. Switching format with a design on the page sets the matching design for the new shape. Undo now also restores the format.
- Panel bands gain `b` (foot only) and `t` (top only). Small words never repeat the design's big word. Letters are never stretched or boxed singly; an uncut character is a gap.
- Checked in the browser at 1280×800: all six designs, Shuffle, format switch + Undo, Ticket, PNG export; the user's composition was backed up and restored. Not checked on a phone.
- To do: CLAUDE.md rule 4 still says "Make → Labels"; it should read "Make → Design (posters and postcards)".

## 2026-12-17: Archive list like a photo field, ring with weight, museum photos out, 23 new photos

- **List view** (`explore.js`): every photo, whole and in colour, in a masonry that bleeds off both edges with staggered column starts; a square search line on top (a word, a barri, or one letter → the photos that gave it). Pressing a photo holds it: it travels to the middle at full size (FLIP, measured on screen), its name set below in its own letters with **Open ↗** to its page, and the photos most like it (same barri, shared letters) gather round. `?view=list&near=<id>` keeps it, so Back steps out. Replaces the neighbourhood sheet there.
- **Colour copies**: `scripts/views.py` makes `views/<photo file>` (760 px, colour); the worker now serves the `views/` prefix. Used by the list and the card ring (thumbs/ stay greyscale crops). Local R2 only: replay after deploy.
- **Ring**: scroll sets a target, the ring follows with eased weight (one and a half turns over the section); while moving it tips, leans and each card sways on a wave; at rest it straightens. Reduced motion: no lean.
- **Removed** 8 photos shot inside the CCCB exhibition *L'era atòmica* (N° 98 99 100 101 102 104 105 106, 417 letters; no character form lost). Backup: `scripts/letter-review/removed-sources-2026-12-17/`.
- **Casa Batlló**: old source `gaud` (N° 05, CASA BATLLÓ GAUDÍ letters) replaced by the new photo as `casa-batllo` (N° 160, SIMBOLIC STORE, 13 letters). Old one backed up in the same folder. The name letters on the new sign were not cut by the recognizer.
- **New photos** (`scripts/import-2026-12-17.py`, cut with Vision + SAM 2, every letter checked by eye; a few misread letters relabelled by their shape, shapes untouched): Horno de Sta Madrona, Elisava, 2026, DesignPlace, BUS TAXI, SO TRANQUI, Balance Surfers, Sant Pau 1905, Carrer dels Enamorats, STOP GENOCIDI, Penso que en l'art, Spicy Honneys, Restaurant Nordest: 121 letters. Not yet cut (no clean letters): Oli picant, Prickly Pear, Sit like a Lady, Dies del Drac, Carrer de la Cirera, Dansa i Música, Tira la bolaaa, Hotel Catalonia Catedral, By respecting local people's rest. Barris set by hand from the signs (no GPS in the photos), so none of these are on the map yet.
- Make → Design (posters and postcards) built in its own session; CLAUDE.md rule 4 now names Make → Design.
- Not tested: real phone, reduced motion for the ring lean.
- **Hand cut** (same day, `scripts/hand-cut/`): Dansa i Música (12, stencil, Ú with its accent), Sit like a Lady (SIT LIKE, 7; the script "a Lady" left as gaps), Hotel Catalonia Catedral (SALOMON shop sign: ALOMON, 6, small and coarse; the S hidden by the arch is a gap; L and O split where they touch). Still not cut, text too small or too blurred to cut faithfully: Oli picant, Prickly Pear, Dies del Drac, Carrer de la Cirera (SELTEN sticker tried: merges with the sticker edge or breaks apart), Tira la bolaaa, By respecting local people's rest.

## 2026-12-17: Ring holds the photo in its middle; list follows the cursor

- **Ring**: the front photo now stands in the centre of the ring (width ≈ the ring's radius), and the ring always passes in front of it (same grid cell, ring above).
- **List**: the field is 20% wider than the page each side and slides toward the cursor as it moves left or right (eased); off on touch screens, with reduced motion and while a photo is held. Every tile is the colour copy (`views/`), no filter.
- Not tested: phone, reduced motion.

## 2026-12-17: Make → Design rebuilt as label sheets

Rethought from the label-sheet reference, within the rules (no stretching, no letter tiles, no depth or outlines; agreed with Rama).
- **One sign per word**: each word is set from the photo that spells most of it; a letter it lacks comes from the next sign that has it. Picked once per design, so what is measured is what is set.
- **Scale**: every hero word fills its label (by scale and turn only); corner words are a tenth of the label's short side.
- **Ways to set a word**: run (straight or climbing), up the long side, stacked lines each the full width, a column of upright letters, steps, a spine with a menu beside it, a pair with a small word between.
- **Poster = a sheet of labels** on a dark ground: Market (tall label left, the reference's layout), Awning (wide label on top), Shelf (tall label in the middle). The biggest label takes the first word you type; the rest take sign names from the archive (heroes and small words from separate halves, so a label never repeats itself).
- **Postcard = one label**: Climb, Stack, Menu, Steps, Pair.
- The foot of every design is left to the credit line, which now prints in cream on a dark ground (preview and PNG).
- Fixed: striped bands were missing on most labels (the band spec lost its `tb:` prefix).
- Tested in the browser: all 3 sheets, all 5 cards, typed words, A3 PNG export. Not tested: Ticket format, phone.

## 2026-12-17: Ring composition

- The front photo's caption moved out from under the ring to the top-left, level with the count (top-right). "Scroll" is now a small label bottom-right with a 72 px hairline that fills as the ring turns (was 56 px light type). Phone: Scroll sits under the count.

## 2026-12-17: Site palette from the label sheets (royal blue stays main)

Approved by Rama; CLAUDE.md rule 4 rewritten.
- Royal blue `#1F3FBF` stays the main colour. Paper becomes cream `#F5E6D3` (same `--paper` token, also in store.js COLOURS, the workshop canvas, theme-color, favicon, dialog backdrops). Taxi yellow → lemon `#F3EC7B` (`--taxi`); night blue → wine `#7B1E2E` (`--night`: Make's bench, disabled options, far side).
- One accent per page as a flat field (`--accent`, set by the body's route class): Archive sky (letter index bar), Map olive (search chips), Make lilac (the chosen option).
- Orange `#F2581C` marks gaps only: index gaps, gap marks, credit gaps, walk and wall gaps, the map's gap blank.
- A 5 px striped band in blue, sky, ink, lemon, wine, olive and lilac under the top bar (hard-edged stripes, drawn with a repeating linear gradient with no blending).
- Duotones: ink→cream and blue→cream.
- Checked in the browser: home, archive (ring, wall, list), map, make. Not checked: workshop, phone. Exported PNGs now have a cream ground.

## 2026-12-17: Art direction, motion (items 1–5, 7 of the proposal)
- Page changes: the old page drops away fast, the new one wipes up from below (from above when going back along the nav). The top bar stays put through the change. Same-page changes still fade.
- Ring: choosing a letter throws the cards out (nearest first), then the new ring lands from above, then the photo and the name.
- Chips: nav, letter index, views and Make options are small solid chips (ink on hover, blue when on; lilac for Make's chosen option). No underlines or ■ markers.
- Source page: the sign's first line shrinks evenly as it nears the bar and docks under it with its N°. Short pages get just enough room at the end to dock.
- Ring caption: hovering the name opens a ruled table (barri, district, letters, kind), and the ring slides aside.
- List: holding a photo moves the field in a wave out from it (720 ms, up to 240 ms later for the far ones).
- Motion tokens in lab.css and motion.js: --ease-move, --ease-throw, --t-throw .38s, --t-move .56s, --t-land .72s. Reduced motion turns all of it off.
- thumbs.py default crop now matches the wall's (0.08–0.92). The 21 missing thumbs were made and put in local R2.

## 2026-12-17: Make, format layouts and Characters
- Designs per format. Each format has its own designs, drawn for its proportions:
  - Poster: Market, Awning, Shelf (A3, the foot left to the credit).
  - Postcard: Climb, Duo, Menu, Row, Pair (a 1.85:1 band above the credit and ledger).
  - Ticket: Climb, Stack, Menu, Split, Steps (a square at full height beside the receipt; the empty band under the old single label is gone).
- Market's lower labels now fill the sheet.
- Climb picks its own slant: the steepest that keeps the word within a tenth of its largest size.
- Small words that would print under 6 pt capitals are left out.
- A check (`faults()` in designs.js) counts overlapping letters, letters off the page and letters off their label. `design()` draws up to 6 times and keeps the first clean draw. Audit: 15 designs × 6 seeds × 5 word sets gave 0 faults.
- Switching format keeps the design's place in the new format's list.
- Make → Characters (`#/postcard`, views/postcard.js, characters.js). A postcard with one figure of Barcelona:
  - The figures: Gaudí, Dalí, Flamenco, Casteller, Florista, Músic, Cuinera, Sardana. They are flat cut-paper SVG, known by clothes and props, each head an empty hole.
  - Your face: the camera (or a photo from this device) shows through the head in black and white; drag and slide to place it, 3·2·1 to take. The camera goes off on capture. Faces stay in memory only, never stored.
  - Words are set in archive letters, one sign per word (`setWord`); a missing letter is an orange gap.
  - Archive photos go in whole or cut out by hand: take a colour (flood fill with a colour range), paint, erase, invert. The mask is kept with the card.
  - Colour fields (plain, bands, all-over stripes) and the ground come from the palette.
  - Move, scale and turn by handles or keys, layer forward and back, undo and redo.
  - Export: PNG at A6, 300 dpi (1748 × 1240), or Print at 148 × 105 mm.
  - Reached from Make's rail (Make: Type · Characters) and from "+ Character" beside "+ Face".
- CLAUDE.md rule 3: cut-out photos are allowed only in Make → Characters.
- Checked in the browser:
  - the designs in all three formats;
  - the Characters stage, swatches and selection;
  - the face from a file (a drawn stand-in);
  - a cut-out (take colour, invert);
  - drag; turn, scale and layer by keys;
  - the A6 render.
- Not checked: the live camera (blocked in the test browser), the print dialog, a real download, phones.

## 2026-12-17: Characters removed
- Make → Characters is gone: views/postcard.js, characters.js, their CSS, `setWord`, the Type/Characters switch and "+ Character". Copies are kept in the session scratchpad (removed-characters/).
- Old `#/postcard` links now land on Make.
- CLAUDE.md rule 3 is back as before: photos are always plain rectangles.
- Kept: Make's "+ Face" (camera or a photo from the device, cut out, kept in the tab only), for the coming direction.
- Make's format layouts (Poster, Postcard, Ticket) are unchanged.

## 2026-12-17: Letter bends in Make, and our own Street View
- Make: letters can now be stretched and bent, after Type Playground.
  - Select a letter. Its side handle stretches or squeezes it sideways; its bottom handle stretches it up or down, keeping its width on the page. There is also a Stretch slider (0.2–5×), and Skew is renamed Lean.
  - Bends: Wavy, Melt, Photocopy and Breathe. Click a bend again to stack it stronger (6 at most). The stack shows as numbered chips; × removes one, and Reset clears stretch and bends.
  - bends.js only moves or wears the letter's own pixels; nothing is redrawn. Breathe is stage motion only, so a print holds the letter still.
  - Stretched or bent letters are drawn on a canvas, because a CSS mask keeps the SVG's own proportions. The export prints the same bends at full size.
  - New item fields: `w` (stretch) and `fx` (the bend list). Old compositions are unchanged.
- Left out from Type Playground: Draw, Air and the AI prompt, because they make new letters (rule 1).
- Map → Street: the archivist's own 360° photos. No Google and no outside service.
  - Worker routes on `sources/:id/pano`: PUT uploads one (25 MB max, R2 `panos/`), PATCH sets where it opens (yaw and pitch), DELETE removes it. Deleting a source removes it too. API test added: 14/14 pass.
  - Our own WebGL viewer (pano.js): drag to look, wheel or pinch to zoom, arrows and +/−. A full sphere is a 2:1 picture; a phone panorama sets how many degrees across it covers, and the view stops at its edges.
  - Places with a 360° photo get a square around their point on the map. Clicking one at close zoom opens the street over the map, with the archive photo beside it.
  - The street has links "← Map" and "Archive →", plus the place's other photos. It lives in the URL as `#/map?street=<id>`, so Back works. A source page links to it with "Stand in the street, 360°".
  - Archivist only: upload, Replace and Remove on the source page, with how many degrees the photo covers. "Open facing here" in the street saves the current direction as where it opens.
- CLAUDE.md rules 2, 3 and 4 updated for both.
- Checked in the browser:
  - Stretch handles, the bends stack, each bend at a large size, and the export with a stretched, bent letter.
  - The street with a drawn test panorama (not a real place, removed afterwards): drag, zoom, the map marker, the click from the map, ← Map, Archive →, the source-page link and admin row, "Open facing here" saving, and the phone layout.
- Not checked: a real 360° photo, a partial phone panorama, pinch on a real touch screen.
- No real 360° photos exist yet: they have to be shot on site.

## 2026-12-17: Real Street View (Google), the drawn street removed
- Removed: our own 360° viewer (pano.js), the drawn test street, the upload routes for 360° photos (`sources/:id/pano`) and the archivist's upload row. Copies are kept in the session scratchpad (removed-pano/).
- Each source now has `street: {lat, lng, heading}`: the exact spot and the camera's direction, from the photo's own GPS (GPSImgDirection). Set by the new `scripts/street.py`: 84 of 111 sources locally, all with a direction. Map dots stay rounded to 50 m; the exact spot is used only for Street View.
- Map → Street: Google Street View at the nearest outdoor panorama (within 30, then 60, then 120 m). It turns toward a point 12 m ahead of where the camera stood, which is the sign.
  - Visitors can walk the streets (arrows, click to go), turn 360° and zoom. The archive photo stays beside it; "← Map" and "Archive →" link back.
  - Archivist only: "Open facing here" saves Google's panorama id and the current view (`fixed: true`), so the script never overwrites it.
- The worker has a new public route `GET /api/config` giving `mapsKey` (env `GOOGLE_MAPS_KEY`, a browser key). Without a key, Street View is hidden everywhere and the map works as before.
- The security policy (`_headers`) now allows Google Maps scripts, images, connections and frames.
- API test: the street field is exact, validated and removable, and the config route answers. 14/14 pass.
- README: "Street View (Google)" has the key setup step by step.
- Checked: without a key, the map and source pages work with no errors and show no Street View. Not checked: Street View itself, which needs the key. Also not checked: that Google's script runs under the new security policy.
- Noticed: `_headers` has `Permissions-Policy: camera=()`, which may block Make's "+ Face" camera on the live site. Not changed.
- Later the same day: the Google Maps key was added to `.dev.vars` (local only) and the local server restarted. Street View is now checked in the browser:
  - it loads under the security policy with no console errors;
  - it opens at N° 24 Armacia, N° 32 Fontilles and N° 26 Parc del Centre, turned toward the camera's direction, with the archive photo beside it.
  - The aim follows the phone's GPS, so some views need a small turn; "Open facing here" fixes one for good.
  - The live site still needs `wrangler secret put GOOGLE_MAPS_KEY` at deploy.
- Billing: the key lives in Google's "Maps Platform Demo Project", which had billing disabled, so Google showed "For development purposes only". At the user's request, their billing account was linked to that project. After about 2 minutes Street View loads clean (checked at N° 24 Armacia).
- N° 72 VENS PER NADAL: the photo was replaced with Rama's clean night shot of the same BARCELONA neon street (no person in it), via `PUT /api/sources/vens-per-nadal/photo`. The letters stay. The crop is cleared, so the letter boxes no longer point into the photo. The new colour view `views/vens-per-nadal-zqhdz3.jpg` is uploaded. The old photo and record are backed up in `scripts/letter-review/replaced-photos-2026-12-17/`. Local R2 only: replay after deploy.

## 2026-12-17: Archive list moves in every direction; Street View removed

- **List (endless field, after cosmos.so/public-work)**: with every photo showing, the field fills the page under the search line and never ends. Trackpad and wheel move it both ways (shift+wheel goes sideways), a drag moves it and a quick let-go throws it, the arrow keys move it (shift for further), and a photo reached with Tab comes into view. Photos wrap round at the edges: sideways by the block, down each column by that column's height, and each column is offset so rows never line up. A drag never opens a photo; a click still holds it, and Back returns to the field with that photo where it was. Search results too few to fill the page fall back to the still masonry. The old cursor-follow slide is gone. `public/js/explore.js`, `pages.css` (.ex-field.free).
- **Street View removed**: Google needs a billing account with a card; it is free only up to a monthly allowance, then charged per view. Removed `views/street.js`, the Map's squares and `?street=` overlay (a close click opens the archive page again), the source page's "Stand in the street, 360°", `/api/config`, the Google entries in the CSP, and the README section. CLAUDE.md rule 3 is updated. Kept: `source.street` (exact GPS and camera direction) and its validation, for the free place view. Copies are in the session scratchpad (removed-streetview/).
- Tests 14/14, check OK. Browser-checked: list wheel (both axes), drag, click-to-hold, Back; Map loads with no errors; an old `?street=` link opens the plain map. Not checked: real phone touch, reduced motion.

## 2026-12-17: Source page as an exhibition entry; the tag rail

Built from the art director's concept (`scripts/design-review/concept-2026-12-17.md`), approved by Rama. CLAUDE.md rules 4, 5 and 7 are updated.
- **Source page** (`archive.js` sourcePage, `pages.css`):
  - Ink, full bleed, cream letters; the one you point at turns lemon; gaps are orange.
  - The sign is set large across the top in its own letters: at most its first two lines (about 16 letters), at one cap height. A hairline marks the sign's line break. "+ n more lines" shows the rest. The N° sits on the right.
  - The first line docks under the bar as you scroll, as before; the shrink now starts only when you scroll.
  - Three columns, 3/6/3, between hairlines:
    - left: ● N°, title, barri; then the ledger, set as one dense justified paragraph (sign, kind, barri, district, cut, gaps in orange, how it reads, 50 m position, date added, featured, links to the other photos in the same barri); then the set.
    - centre: the photo, a plain rectangle in full colour, sticky, fading in.
    - right: ● captions; "Set these letters in Make" (blue), "Photos like it", "Back to the archive"; the next and previous signs named in their own letters.
  - Featured photos get a wider centre (2.4/7.2/2.4).
  - The ← and → keys step between photos.
  - Phone: the sign, then tabs Photo · Letters · Ledger (one at a time), then the captions and links.
- **Tag rail** (`rail.js`, `index.html`, `app.js`, `lab.css`):
  - The mode links have left the top bar, which now holds only the mark and the current mode's name.
  - The rail runs along the foot of every page in square 1 px tags: ARCHIVE · MAP · MAKE (and Workshop when signed in). The current mode is blue, and its own tags sit beside it on the page's accent.
    - Archive: Ring, List.
    - Source page: ← previous, N° and title, next →, Ring, List.
  - The right end of the rail shows where you are (11 / 123, or the letter and photo counts).
  - The rail turns ink on the source page.
  - Room is made for the rail: full-height pages subtract `--rail-h`, the wall's letter bar and home's foot sit above it, and the endless list field ends at it.
- Not built from the concept:
  - the BCN TYPE LAB mark set in collected letters (it stays in Plex Mono);
  - the photo crossfade between signs (the photo fades in instead);
  - moving the letter index and Make's options into the rail;
  - "On the map" (the map has no way yet to open at one photo).
- Browser-checked at 1280 × 800 and 375 × 812:
  - source pages for Armacia (featured), Ronda de Sant Pere (a long sign) and Vens per Nadal;
  - phone tabs, the dock on scroll and the → key;
  - the rail on Home, Archive, Map and Make;
  - no console errors.
- Not checked: a real phone, reduced motion, Workshop.
- N° 73 Nadal al Porort: the photo is replaced with Rama's straight-on night shot of the "Nadal al Port" sign, the same way as N° 72 (letters kept, crop cleared, a new colour view in `views/`). The old photo and record are backed up in `scripts/letter-review/replaced-photos-2026-12-17/`. Local only.
- N° 73: title corrected to "Nadal al Port" (was "Nadal al Porort"). The id `nadal-al-porort` stays, because letter ids use it. Local only.

## 2026-12-17: Make designs always readable

- Cause: some colour pairs were too close in brightness: cream or lemon letters on olive (2.3:1) and orange (2.8:1), and one scheme used a cream ground.
- `designs.js`:
  - The weak pairs now use ink letters. The fourth scheme's ground is blue instead of cream, so every design sits on a coloured ground.
  - New `legible()`: after a design is drawn, each letter is checked against the field painted under its centre (WCAG contrast, at least 4.5:1). A letter below that takes the colour that reads best (ink, cream, lemon, wine or blue).
  - `contrast()` and `readable()` are exported.
  - The credit line takes cream or ink, whichever reads better on the ground.
- `compose.js`: a design saved before this fix gets the same check when Make opens. Rama's current poster had 15 cream letters on orange; they are now ink.
- Audit in the browser: every design × format × 4 schemes × 3 draws (156 designs, 9,336 letters) gave 0 letters below 4.5:1 and 0 cream grounds.
- Not checked: a letter's colour picked by hand after a design is made. The check runs only when a design is drawn or Make opens.

## 2026-12-17: Map → Look, a binocular viewfinder (replaces Street View)

From Rama's reference, approved with a rule 3 exception (CLAUDE.md updated).
- `public/js/views/viewfinder.js` (new), `map.js`, `pages.css` (.vf).
- **Opening it:** a close click on a place opens `#/map?look=<id>`, an ink layer over the map. It holds the place's photos, up to 6: the one clicked, the others taken at the same spot, then the nearest in the same barri. They are laid out whole as plain rectangles, in 1–3 rows, as large as fits, dimmed ink→cream (the `views/` copies).
- **The lens:** two overlapping round lenses on one canvas. Inside them the full-size photos show in full colour, magnified about the lens's centre. Each lens has a cream rim and a small cross. The lens follows with a little weight (none with reduced motion).
- **Moving and zooming:**
  - Mouse: the lens follows the pointer, and a click sends it there.
  - Touch and pen: drag it from where it is; pinch to zoom.
  - The wheel or a trackpad pinch zooms from ×1.5 to ×6 (starts at ×2.5).
  - Keys: arrows (shift for further), + and −. Esc closes.
- **The bar:** ← Map, the barri and photo count, the zoom, and the photo under the lens as a blue "N° … · Archive →" link.
- Screen readers get a list of the photos as links.
- Free: our own photos, drawn in the browser.
- Browser-checked at 1280 × 800 and 375 × 812 (Arc de Triomf, Lluís el Piadós, Prou): layout, lens, wheel zoom to ×6, the link under the lens, ← Map back to a full-size map; no console errors. Not checked: real touch and pinch on a phone, reduced motion.

## 2026-12-17: Type the City (name, living mark, blue homepage)

- **Name:** the site is now **Type the City**. Updated the page title, tab titles, the mark, the noscript line, Make's credit line, receipt and share title, the export receipt, the API test, and the README, spec, CLAUDE and log headings. Kept on purpose: the R2 bucket `typelab-images` (renaming it would break storage), the folder name, and old log entries and design prototypes (history).
- **Living mark** (`public/js/mark.js`, `lab.css` .mark-*): TYPE THE CITY set in archive capitals.
  - Only clear capitals are used: no weak cuts, at least 40 px tall, ratio 0.32–1.25.
  - Each letter has a slot of the same width on one baseline, so the name never moves.
  - Each letter waits its own 2.6–6.8 s, then fades (180 ms) to another version of itself. The next file is loaded first, and nothing changes while the tab is hidden.
  - The letters hold still under reduced motion.
  - Ink; cream on the source page; blue (lemon on ink) on hover.
  - Screen readers hear "Type the City".
- **Blue homepage** (`store.js` BLUES, `home.js`, `opening.js`, `lab.css` .tint-b1…b5):
  - The letters print in five blues: navy #0D1A4A, #172C80, royal #1F3FBF, cobalt #3466DB, sky #6F9EDD.
  - The word is navy. The crowd is weighted towards the deep blues (22/27/22/18/11 %) and spread at random so overlaps part; the letters from the word's own photos are royal.
  - Animation, composition and the cream ground are unchanged.
- Browser-checked: the mark cycles with no shift; the ring, scatter and word in blues; no console errors. Not checked: phone, reduced motion.

- Follow-up (same day): at Rama's request the centre word prints in ink again; only the crowd around it is blue.

## 2026-12-17: N° 177 Torre de Sant Pau (local R2)

- New source `torre-de-sant-pau`, el Baix Guinardó. The photo was sent in chat (the tower with the tiled "P" medallion); a copy is kept at `data/images/sant-pau-p.jpg`.
- One letter: `Pu_torre-de-sant-pau_1`, cut from the red P on the yellow tile disc.
  - The P is about 48 × 44 px in the photo. It was enlarged ×6 (cubic), and the red was taken where R−G > 45.
  - A small close bridges the tile grout, and only the largest piece is kept. Then traced.
  - Box in `letter-review/letter-boxes.json`. Seq `Pu1`.
- Colour view and thumbnail made and uploaded.
- No GPS in the photo. At Rama's request it is pinned at the Recinte Modernista de Sant Pau (41.4116, 2.1747 → UTM 431000, 4584800, rounded to 50 m), from the landmark rather than the photo; no `street` (no exact camera position).
- Replay on production after deploy.

## 2026-12-17: Archive → Drum (replaces the photo-card Ring)

From Rama's reference video, approved ("Build it, replace Ring").
- `public/js/drum.js` (new). `archive.js` uses it, and the rail tags are now Drum · List.
- `cards.js` and the `.cr` CSS were removed. Backups are in the scratchpad (`cards.removed.js`, `archive.before-drum.js`, `pages.before-drum.css`).
- **The drum:** every photo with letters, as plain rectangles at their own proportions, on a drum turning on a horizontal axis.
  - The middle photo is frontal and in full colour. The others fold back above and below (34° apart, fading), duotone.
  - Order: featured photos first, then by barri. `?ch=X` keeps only the photos that gave an X.
- **Motion:**
  - The page's scroll turns it (84 px a photo, 64 on a phone; a sticky section just below the letter index). It follows with weight and folds tighter while it moves (up to +10°).
  - When the scroll stops between two photos, it eases to the nearer one.
  - A mouse drag turns it; touch scrolls the page.
  - Keys: ↑ ↓ ← → PageUp/PageDown Home End. Enter opens the middle photo.
  - Clicking a side photo turns it to the middle; clicking the middle photo opens its page.
  - Under reduced motion it follows straight away with no extra fold.
- **Left:** the photo's N° and k / N, its name in its own cut letters (gaps in orange), barri and letter count.
  - "+ More" opens the ledger (title, kind, barri, district, cut, added, "Open the page →").
  - The column widens and the drum steps aside and shrinks (×0.84), both eased.
- **Right:** every N°, the middle one blue and kept centred. Click one to turn there.
- **Phone:** the drum fills the width; the info strip sits below and grows with "+ More". There is no N° column.
- Browser-checked at 1280 × 800 and 375 × 812: turning, settling, the N° column, "+ More" open and close, no console errors. Not checked: a real trackpad and touch, reduced motion.

## 2026-12-17: Drum navigation after the reference; N° 22 new photo

- **N° 22 HAPPY HOUR:** the photo was replaced with Rama's new shot of the same La Central sign.
  - Now `photos/happy-hour-am5qtm.jpg`; colour view and thumbnail uploaded.
  - The old photo and its JSON are backed up in `scripts/letter-review/replaced-photos-2026-12-17/`.
  - The 123 letters are unchanged, but their boxes in `letter-boxes.json` refer to the old photo.
- **Drum navigation, as in the reference** (`drum.js`, `pages.css` .dr-*, `archive.js`):
  - **The panel:** one fixed panel at the foot with three columns split by hairlines, each with a centred heading over a rule. The columns hold small square ink tags in staggered rows (seeded offsets), the current ones blue:
    - **Barris:** click to turn to that barri.
    - **Photos:** the photos of the barri in the middle; it changes as the drum walks.
    - **Archive:** Drum, List, Ledger, Map, Make.
  - **Captions:** bottom left, the name in its own letters and "N° · title · k / N". Bottom right, a dot list (barri, letters, characters).
  - **Ledger:** opens the photo's text as a column on the left, and the drum steps aside (×0.86).
  - **N° column:** kept on the right, at Rama's request.
  - **The rail and the head:** while the drum fills the screen, the rail (and the wall's letter bar) step away. The head's counts no longer show above the drum; they stay in the rail.
  - **Phone:** three rows (Barris, Photos, Archive), each a sideways strip of tags; the ledger opens over the top of the drum.
- CLAUDE.md rule 7 updated.
- Browser-checked at 1280 × 800 and 375 × 812, with no console errors. Not checked: a real trackpad and touch, reduced motion.

## 2026-12-17: Drum folds like the reference (concave, seamless)

From Rama's three reference frames.
- **Concave:** the viewer is inside the drum now. Panels above and below fold toward you and grow larger, instead of falling away.
- **Seamless:** the panels are one strip. Each sits at the apothem H / (2·tan(θ/2)) from the axis, so neighbours meet exactly at their edges. This is recomputed every frame, so the strip stays closed while it folds tighter in motion.
- **Same size:** every panel is the same size: 40 % of the stage high, at most 50 % wide (×1.45 the height); on a phone 34 % and 80 %. Each photo fills its panel as a plain rectangle. Side panels are duotone and dimmed 14 %. 38° between panels, three either side.
- **Phone:** the captions get their own strip under the drum. The drum area is clipped above it, and perspective moved to `.dr-zoom` so the clip keeps the 3D.
- CLAUDE.md rule 3 updated. Browser-checked at 1280 × 800 and 375 × 812; the panel edges meet to the pixel.

## 2026-12-17: Filling gaps from their own photos (pilot: N° 121)

Rama chose "Cut from own photos": rule 1 holds, and only letters painted on the sign are filed.
- **The tool:** `scripts/gaps.py`.
  - `propose N` finds each "_" in a source's reading.
  - It reads the word with Apple Vision (no language correction) to learn which letter is missing.
  - It places the letter between its cut neighbours (`letter-boxes.json`, original-photo px).
  - It cuts the letter from the full-size original in `data/images/`, by the sign's own ink colour (Lab). That colour is learned from the neighbours' own traced shapes. SAM 2 takes over for textured paint.
  - It writes a review sheet: the photo | the cut | the letter read.
  - `commit N keys` files only the ones named, puts each into its "_" in the reading, records its box, and logs it in `letter-review/gap-fills.json`.
  - Backup: `letter-boxes.before-gaps.json`.
- **N° 121:** filed R and Í (CERVECERÍA is now whole).
- **Not filed:**
  - "Las Fritas": textured, speckled paint; the cuts were wrong.
  - PATATES: the reading has the second T where the first should be, so there is no room between the cut letters. It needs a hand fix of the reading first.
- **What this shows:** clean flat paint cuts well. Textured, worn or misread words need a hand cut, and stay gaps until then.

## 2026-12-17: The drum as an editorial spread

From Rama's reference (Pinterest video and three frames) and brief "Archive: Art Direction, Navigation & Editorial Layout".
- **Strip:**
  - The middle photo is about 44% of the viewport wide.
  - It is a chain of flat panels hinged at small cream gaps. Each panel's tilt rises steeply with distance (about 71°, then 83°, up to 86°). The panels fold toward you and darken as they tilt.
  - The eye sits further back, so neighbours read as thin bands.
  - A spring, just past critical, replaces the plain lerp: the strip gathers speed, then lands without a bounce. It folds tighter while moving.
  - A sideways trackpad swipe turns it too.
- **Left column, the place:** N°, the name in its own letters, title, barri, district, GPS rounded to 3 decimals, and the camera direction.
- **Right column, the letterforms:** set in (capitals / lowercase / mixed), letters cut, characters, counts by case, numerals, gaps, and every character once.
- **Only what the archive holds is shown.** There is no description, street name, material or technique field, so none is shown.
- **The N° column** folds to a narrow strip that shows the current N° vertically. It opens with "N°" or "N° index", and the choice is remembered (`tl.drumIndex`).
- **The foot panel** sits on the spread's own grid (subgrid). Headings carry counts (Barris 13, Photos 122). Ledger is gone, since the left column is the ledger now.
- **Widths:** 720–1099 px drops the right column. On a phone, one caption sits under the strip, and the photo tags scroll sideways to the current one.
- **Checked in the browser** at 1440×900, 1024×768 and 375×812.
- **Not tested:** a real trackpad and touch momentum, and reduced motion.

## 2026-12-17: Hand-written notes per photo

- **Four optional fields** on a source: `about` (≤600 chars), `address` (street, ≤80), `material` (≤60) and `technique` (shown as "Lettering", ≤60). They are written by hand and never filled in by machine. `PATCH /api/sources/:id` takes them; an empty value or null clears one. New API test (15/15).
- **Shown on the drum:** `about` and Street in the left column; Material and Lettering in the right.
- **Shown on the source page:** Street, Material and Lettering in the ledger, with `about` as a short paragraph under it.
- **Edited** on each photo's own page, in a "Notes · admin" form shown only while the workshop is unlocked.
- **The List search** also matches these fields.
- **Checked in the browser** with temporary notes on N° 21, then cleared. The form was rendered but not submitted from the browser; saving was tested through the API.

## 2026-12-17: The drum at each photo's own proportions

- **Each panel takes the shape of its own photo,** whole and uncropped. 120 of 124 photos are upright; 4 are landscape. The shape is learnt from the photo as it loads and remembered for the session.
- **The middle photo** fits a box 70% of the stage high (60% on a phone) and at most 44% of the screen wide. For a 3:4 photo that is about 490×650 px at 1440×900.
- **The hinged chain** now steps by each panel's own half-height plus the gap.
- **The drum loads the full stored photo** (`photos/`, mostly 1500×2000) instead of the landscape crop in `views/` made for the old wall. Nothing is upscaled.
- **The originals** in `data/images/` (3120×4160 and HEIC) are not on the server. Sending them would mean uploading larger files.
- **Stronger depth:** the eye moved closer (perspective 3.2× the box height, was 4.6×). The folded neighbours widen toward their outer edge.
- **CLAUDE.md rule 3** now describes the panels as each photo's own shape.
- **Checked in the browser** at 1440×900 and 375×812.
- **Not checked:** a landscape photo in the middle; it fits to the box width by the same code.

## 2026-12-17: Sharper photos from the originals

- **The tool:** `scripts/hd_photos.py` (`match`, `convert`, `upload`).
- **Matching:** each photo was matched to its original in `data/images/`, by the file its letters were cut from and by image likeness. Rama checked the sheet (`scripts/letter-review/hd-pairs.jpg`).
- **91 photos now have `hd`:** a copy at 3024–3200 px on the long side (the site's photos are 2000 px), JPEG q88.
  - The copies are turned upright and converted from Display P3 to sRGB.
  - All metadata is stripped: no GPS, camera, date or profile in the file.
  - They are stored in `photos-hd/<id>-<hex>.jpg` (158 MB).
  - Local copies for the deploy replay are in `data/hd-photos/`, with `keys.json` and `match.json`.
- **Not upgraded:**
  - La Pedrera (N° 79) and Casa Batlló (N° 160): Rama's clean images stay private.
  - N° 22: the original on disk is the earlier shot, not the replacement photo.
  - N° 72 and N° 158: no original found.
  - 28 photos whose original is no bigger than 2400 px.
- **Worker:**
  - `PATCH {hd}` accepts only a `photos-hd/` key; null unlinks it.
  - `/img/photos-hd/` is served.
  - Replacing or deleting a photo removes its hd copy.
  - New test: 16/16.
- **Front end:** the drum's middle photo swaps to its hd copy once the drum settles; folded neighbours keep the 2000 px file. A photo's own page shows the hd copy.
- **Checked in the browser:** the drum (Granier, 2400×3200 in the middle, neighbours light) and the photo pages for Granier (hd) and N° 22 (held).
- **Production:** run `upload` against production after deploy, without `--local`.

## 2026-12-17: Send a find on the Drum view; the About sticker

- **"Send a find"** (the same form as on Archive → List, into the Workshop review queue) now sits at the foot of the Drum view too, after the photo wall.
  - The wall now stops after 3 rounds (it was 12, about 25,000 px). Its last round ends on one straight line, with the taller columns cut there, so the form can be reached.
  - The form clears the blue letter bar and the rail.
- **About:** an "About" tag at the end of the rail on every page, and in the drum's Archive column. It presses a blue sticker onto the page (`public/js/about.js`).
  - The sticker is square, turned −2.5°, with the name in archive capitals in paper.
  - Its text, in a few lines and true to the site: letters cut from photographs of Barcelona's streets; traced, never drawn, never a font; a missing letter stays a gap; what Archive, Map and Make are; live counts; where to send a find.
  - It closes on ×, Esc, a click elsewhere or leaving the page.
- **CLAUDE.md rule 6** now names the sticker as the one exception to "no explanatory paragraphs".
- **Checked in the browser:** the Map, the drum (its own About tag, Esc, reopening) and Make on a phone (words kept whole, inside the screen).
- **Not tested:** reduced motion.

- **About sticker** now sits upright (no tilt), in the open/close motion too (Rama).

## 2026-12-17: Two photos replaced, two added (Rama's images 01–04)

- **N° 116 TORRONS** and **N° 175 Hotel Catalonia Catedral** now show Rama's new shots of the same signs: `photos/torrons-jxik5u.jpg` and `photos/hotel-catalonia-catedral-858vcb.jpg`.
  - Their letters (13 and 6) are kept as they were. Their boxes in `letter-boxes.json` still refer to the old photos.
  - Their crops are cleared, and their sharper (hd) copies went with the old photos.
  - The old photos and records are backed up in `scripts/letter-review/replaced-photos-2026-12-17/`. The new originals are in `data/images/`: `torrons-2.webp` and `hotel-catalonia-catedral-2.jpg`.
- **N° 178 Go Vegan** (`data/images/bcn-1217-63.jpg`, an ice-cream shop window): letters cut with Vision + SAM 2 and hand-checked.
  - Only **A** and **N** from the "go VEGAN" flag are clean. They read V E G A N, with V, E and G as gaps.
  - The script lettering ("We ♥ vegans", "Gluten free") came out in broken strokes and was not filed.
- **N° 179 SUPER&REGALS** (`data/images/bcn-1217-64.jpg`, a lit shop sign at night): **U P R R E G L** filed.
  - The glow fused both S's, the A and the E of SUPER into blobs, so they stay gaps.
- **Place:** neither new photo has GPS, so both are filed under "Barcelona" and are not on the map.
- **Views and thumbs:** colour views and thumbnails uploaded for all four.
- **Local only:** replay after deploy.
