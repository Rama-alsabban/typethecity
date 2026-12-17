# Review page for scripts/gaps.py proposals: every gap with the photo around it, the cut, and the
# letter read. Claude's pre-check ticks the cuts that look like one clean letter of the right size;
# Rama confirms or changes the ticks, then "Copy the list" gives the keys to file.
#   recognize-letter/.venv/bin/python -I scripts/gap_review.py  -> scripts/letter-review/gap-review.html
import json, html, sys
from pathlib import Path
import numpy as np, cv2
from PIL import Image, ImageOps
import pillow_heif; pillow_heif.register_heif_opener()

ROOT = Path(__file__).resolve().parent.parent
G = Path('/private/tmp/claude-501/s/916800174647/scratchpad/gaps')
OUT = ROOT / 'scripts/letter-review/gap-review'
OUT.mkdir(parents=True, exist_ok=True)
NARROW = set('IÍÏ1J')


def check(p, m):
    """Claude's pre-check: one clean piece (or a letter with a dot or accent), a letter's size."""
    if p.get('by') == 'sam': return False, 'textured: cut by SAM, check closely'
    n, lab, st, _ = cv2.connectedComponentsWithStats(m.astype(np.uint8))
    areas = sorted(st[1:, 4], reverse=True)
    if not areas: return False, 'empty'
    if len(areas) > 3 or areas[0] < 0.75 * sum(areas): return False, 'in pieces'
    h, w = m.shape; hh = p.get('hh') or h
    if h < 0.45 * hh or h > 1.35 * hh: return False, 'wrong height'
    asp = w / h
    if p['ch'] not in NARROW and not (0.25 <= asp <= 1.6): return False, 'wrong width'
    if p['ch'] in NARROW and asp > 0.6: return False, 'too wide for ' + p['ch']
    fill = m.mean()
    if fill < 0.12 or fill > 0.85: return False, 'not a letter shape'
    return True, ''


rows, total, ticked = [], 0, 0
photos = {}
for f in sorted(G.glob('*.json'), key=lambda f: int(f.stem) if f.stem.isdigit() else 0):
    if not f.stem.isdigit(): continue
    P = json.loads(f.read_text())
    items = []
    rgb = None
    for k, p in enumerate(P['props']):
        total += 1
        key = f"{P['n']}:{k}"
        if not p.get('mask'):
            items.append((key, p, None, False, p.get('why') or 'not cut')); continue
        m = np.load(G / p['mask'])
        ok, why = check(p, m)
        if rgb is None:
            with Image.open(ROOT / 'data/images' / P['file']) as im:
                rgb = np.asarray(ImageOps.exif_transpose(im).convert('RGB'))
        c0, r0, c1, r1 = p['crop']
        ph = Image.fromarray(rgb[r0:r1, c0:c1]); ph.thumbnail((180, 140))
        ph.save(OUT / f"{P['n']}-{k}-p.jpg", quality=80)
        mi = Image.fromarray(((~m) * 255).astype(np.uint8)); mi.thumbnail((140, 140))
        mi.save(OUT / f"{P['n']}-{k}-m.png")
        items.append((key, p, True, ok, why))
        ticked += ok
    photos[P['n']] = (P, items)

esc = html.escape
parts = []
for n, (P, items) in photos.items():
    cells = []
    for key, p, has, ok, why in items:
        ch = (p.get('ch') or '?')
        ch = ch.lower() if p.get('lc') else ch
        if has:
            k = key.split(':')[1]
            cells.append(f'''<label class="g{' ok' if ok else ''}"><input type="checkbox" data-k="{key}"{' checked' if ok else ''}>
<img src="gap-review/{n}-{k}-p.jpg" alt=""><img class="m" src="gap-review/{n}-{k}-m.png" alt=""><b>{esc(ch)}</b>
<i>{esc(p['word'])}</i><s>{esc(why or 'looks clean')}</s></label>''')
        else:
            cells.append(f'<div class="g off"><b>{esc(ch)}</b><i>{esc(p["word"])}</i><s>{esc(why)}</s></div>')
    parts.append(f'<section><h2>N° {esc(n)} · {esc(P["id"])} <span>{len(items)} gaps</span></h2><div class="row">{"".join(cells)}</div></section>')

page = f'''<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Gaps to fill · review</title>
<style>
body{{margin:0;padding:24px;background:#F5E6D3;color:#111;font:12px/1.4 "IBM Plex Mono",ui-monospace,monospace}}
header{{position:sticky;top:0;background:#F5E6D3;padding:10px 0;border-bottom:1px solid #111;display:flex;gap:16px;align-items:center;z-index:2}}
button{{font:inherit;background:#111;color:#F5E6D3;border:0;padding:6px 10px;cursor:pointer}} button:hover{{background:#1F3FBF}}
h2{{font-size:12px;font-weight:500;margin:22px 0 8px;text-transform:uppercase;letter-spacing:.05em}} h2 span{{opacity:.5}}
.row{{display:flex;flex-wrap:wrap;gap:8px}}
.g{{display:grid;grid-template-columns:180px 140px;grid-template-rows:140px auto auto auto;gap:2px 6px;padding:6px;border:1px solid #111;background:#fff;cursor:pointer;position:relative}}
.g.off{{display:block;width:120px;background:none;border-style:dashed;cursor:default;opacity:.6}}
.g img{{max-width:180px;max-height:140px;object-fit:contain}} .g img.m{{max-width:140px}}
.g b{{font-size:22px;color:#1F3FBF}} .g i{{font-style:normal}} .g s{{text-decoration:none;opacity:.6}}
.g input{{position:absolute;right:6px;bottom:6px;width:18px;height:18px}}
.g:has(input:checked){{outline:3px solid #1F3FBF}}
textarea{{width:100%;height:60px;font:inherit;margin-top:6px}}
</style></head><body>
<header><b>Gaps to fill · {total} gaps · {sum(1 for _,(P,it) in photos.items() for x in it if x[2])} cut · {ticked} ticked by Claude's pre-check</b>
<button id="copy">Copy the list</button><span id="n"></span></header>
<p>Tick the cuts that are the sign's own letter, cleanly. Untick anything wrong: the wrong letter, a piece of a neighbour, a blob. Then "Copy the list" and paste it back in the chat.</p>
<textarea id="out" readonly></textarea>
{"".join(parts)}
<script>
const boxes=[...document.querySelectorAll('input[data-k]')];
const sum=()=>{{const on=boxes.filter(b=>b.checked).map(b=>b.dataset.k); document.getElementById('n').textContent=on.length+' ticked'; document.getElementById('out').value='file: '+on.join(' '); return on}};
boxes.forEach(b=>b.addEventListener('change',sum)); sum();
document.getElementById('copy').onclick=()=>{{const t=document.getElementById('out'); t.select(); navigator.clipboard?.writeText(t.value).catch(()=>{{}}); document.execCommand('copy');}};
</script></body></html>'''
(ROOT / 'scripts/letter-review/gap-review.html').write_text(page)
print('gaps', total, 'ticked', ticked, 'photos', len(photos))
