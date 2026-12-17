# Where the letters sit in each photo: one crop per source, for the Archive sheet's cut-outs.
# Reads scripts/letter-review/letter-boxes.json (letter id -> [original file, [x, y, w, h], char],
# boxes in the upright original photo) and PATCHes each source with crop = [x0, y0, x1, y1] as
# fractions of the photo. Sources with no known boxes are left alone (the sheet then cuts the middle).
# Usage: ADMIN_TOKEN=... [BASE=...] recognize-letter/.venv/bin/python scripts/crops.py [source-id ...]
# With ids, only those sources are cropped (casa-mila and gaud have hand-set crops: leave them out).
import json, os, sys, urllib.request
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'recognize-letter'))
from recognize_letter.loader import load_image  # noqa: E402

BASE = os.environ.get('BASE', 'http://localhost:8787')
TOKEN = os.environ['ADMIN_TOKEN']
BOXES = json.loads((ROOT / 'scripts/letter-review/letter-boxes.json').read_text())
IMAGES = ROOT / 'data/images'


def patch(sid, body):
    req = urllib.request.Request(f'{BASE}/api/sources/{sid}', data=json.dumps(body).encode(), method='PATCH',
                                 headers={'Authorization': f'Bearer {TOKEN}', 'Content-Type': 'application/json'})
    return urllib.request.urlopen(req).status


archive = json.load(urllib.request.urlopen(f'{BASE}/api/archive'))
by_src = {}
for l in archive['letters']:
    if l['id'] in BOXES:
        by_src.setdefault(l['src'], []).append(BOXES[l['id']])

sizes = {}
done = skipped = 0
ONLY = set(sys.argv[1:])
for s in archive['sources']:
    if ONLY and s['id'] not in ONLY: continue
    boxes = by_src.get(s['id'])
    if not boxes:
        skipped += 1
        continue
    file = Counter(b[0] for b in boxes).most_common(1)[0][0]
    if file not in sizes:
        sizes[file] = load_image(IMAGES / file, max_side=64)[2]   # upright original size (w, h); boxes are in that frame
    W, H = sizes[file]
    bs = [b[1] for b in boxes if b[0] == file]
    x0 = min(b[0] for b in bs); y0 = min(b[1] for b in bs)
    x1 = max(b[0] + b[2] for b in bs); y1 = max(b[1] + b[3] for b in bs)
    hs = sorted(b[3] for b in bs)
    pad = hs[len(hs) // 2] * 0.6
    x0, y0, x1, y1 = max(0, x0 - pad), max(0, y0 - pad), min(W, x1 + pad), min(H, y1 + pad)
    # never a sliver: at least a third of the photo each way, grown around the letters' centre
    for lo, hi, full, i in ((x0, x1, W, 0), (y0, y1, H, 1)):
        need = full / 3
        if hi - lo < need:
            c = (lo + hi) / 2
            lo, hi = max(0, c - need / 2), min(full, c + need / 2)
            if i == 0: x0, x1 = lo, hi
            else: y0, y1 = lo, hi
    crop = [round(x0 / W, 3), round(y0 / H, 3), round(x1 / W, 3), round(y1 / H, 3)]
    patch(s['id'], {'crop': crop})
    done += 1
print(f'{done} sources cropped, {skipped} without letter boxes')
