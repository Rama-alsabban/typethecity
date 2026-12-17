# CLAUDE.md: Type the City

Working rules for Claude on this project. Read this, then `spec.md` and `log.md`, before changing anything.

## Project

Typography-led archive and creative tool built from letters cut out of photographs of Barcelona. Stack: HTML, CSS, vanilla JavaScript (ES modules in `public/`). No frameworks, no build step. Hosted on a Cloudflare Worker; all photos and letter SVGs in R2 (see README).

## Non-negotiable rules

1. **Never invent letters.** Do not generate missing characters, do not substitute a generic font, do not use a full photo as a stand-in. A missing letter is shown as a gap.
2. **Letters stay as collected.** Do not redraw, clean up or restyle traced letters. Shape changes only on explicit request. The one exception is a visitor's own hand in Make: they may stretch, squeeze, lean and bend a letter (Wavy, Melt, Photocopy, Breathe), which only moves or wears the letter's own pixels, never redraws it. Archive and Map always show letters as collected.
3. **Typography is the interface.** Extracted letters are the hero visuals. Photographs are documentation: plain rectangles, never cut, torn or masked into shapes. They appear as the Archive's opening drum (every photo on a drum turning on a horizontal axis, turned by scrolling; the viewer inside it: one strip of panels hinged at small gaps, each the shape of its own photo, whole and uncropped; the middle photo frontal and in full colour, the panels above and below folding toward you, duotone), as the Archive's photo wall (a bleeding masonry of plain rectangles at their own proportions, ink→paper duotone, full colour on hover; when a letter is chosen the photos holding it go blue→paper and the rest fade back) or as the single full-colour document on a source page, never as a grid of cards. The Map uses no paid service (Google Street View was removed: it needs billing). Map → Look (a close click on a place) shows that place's archive photos whole, dimmed ink→cream, under a binocular viewfinder: the one exception to "never masked into shapes" is this round lens, a tool held over the whole photo, inside which the photo shows in full colour, magnified. Map dots stay rounded to 50 m; `source.street` keeps each photo's exact GPS and camera direction, for the place view. Sources marked `featured` show larger: two columns and in colour on the wall, full height on their source page.
4. **Palette:** royal blue `#1F3FBF` is the main colour (links, the active tab, the chosen letter, Make's working surface, the sea on the map). Cream `#F5E6D3` is the light ground (`--paper`), ink `#111111` the letters and text. One page is ink, full bleed: a photo's own source page (an exhibition entry), where letters and text are cream. Around them, the colours of Make's label sheets: lemon `#F3EC7B` is the one thing you hold (one at a time, on blue or ink, never on cream); wine `#7B1E2E` is what is behind (the far side of a ring, Make's bench, disabled options); each page has one accent as a flat field, never behind letters: Archive sky `#A8CBEA` (the letter index), Map olive `#A39E2E` (the search bar), Make lilac `#B8A8E6` (the chosen option); orange `#F2581C` only marks gaps (a missing letter) and warnings. The homepage's letters print in five blues, navy to sky (`#0D1A4A`, `#172C80`, `#1F3FBF`, `#3466DB`, `#6F9EDD`); the word in the centre stays ink. One striped band in these colours runs under the top bar. Make's designed posters and postcards (Make → Design) use all of them as flat colour fields, striped bands and frames. Photos are duotone ink→cream (blue→cream when a letter picks them out). Letters are never boxed one by one and never stretched, except by the visitor in Make. No gradients (hard-edged stripes only), shadows, glass, rounded cards or pill buttons. No per-neighbourhood colours.
5. **No background behind letters.** Letters are flat vector shapes, black by default (cream on the ink source page).
6. **Minimal text.** Short labels in IBM Plex Mono. No explanatory paragraphs in the UI, except the About sticker: a blue square label, upright, that opens only from the About tag (in the rail, and on the drum's panel) and says in a few true lines what the site is.
7. **Homepage is a living letter composition.** No conventional hero. Navigation is small and secondary: one rail of small square tags at the foot of every page (Archive · Map · Make, the current mode's own tags beside it); on the Archive's drum, while it fills the screen, the rail steps away for the drum's own ruled panel (Barris · Photos · Archive, tags in staggered rows, the current ones blue) with the place (left) and its letterforms (right) beside the strip, and every N° in a column on the right that folds to a narrow strip; the top bar holds only the mark: TYPE THE CITY set in archive capitals, each letter slowly turning into another version of itself (still under reduced motion).
8. **Avoid generic AI-site looks:** no dashboards, no card grids, no template layouts.

## Process

- Concept first. For a new section or a change of direction, show the idea and wait for approval before building.
- Small steps. After each change, update `log.md`.
- Run `npm run check` (node --check on every script) and `npm test` (API) before deploying.
- Say plainly when something has not been opened or tested in a browser.
- Keep replies short and direct.

## Asset system

- One SVG per letter in `letters/`, id `<CHAR><l|u>_<source>_<n>`.
- Rendering uses CSS `mask-image` with the SVG, tinted via `background-color`, so a letter can be ink, blue or paper.
- Canvas export draws tinted cached canvases (`source-in`).
- Index lives in R2 `index/archive.json` (letters, sources, uncut); SVGs in R2 `letters/`, photos in R2 `photos/`.
- Positions are stored as fractions of the stage, so layouts survive resizing.

## References (analyse the principles, never copy)

ohnotype.co, grillitype.com, and Rama's own Type-Playground: https://rama-alsabban.github.io/Type-Playground/

## Do not

- Add libraries or a build step without asking.
- Add stock photography or decorative imagery.
- Rename letter ids (they are referenced in `letters.json` and saved layouts).
