# Cut stray parts off letters, keeping id, character, source and size.
# cuts.json: {"<id>": [[[x, y], ...], ...]}  polygons in fractions of the letter box (0..1) to erase.
# After erasing, loose leftover bits under 4% of the largest piece are dropped (letter dots like i/j survive
# because they are larger than that). Originals go to shape-backup.json before anything is written.
# Usage: python clean.py cuts.json --preview out.png      (no changes)
#        ADMIN_TOKEN=... python clean.py cuts.json --apply  (local dev server unless BASE is set)
import json, os, re, sys, urllib.request, urllib.parse
import numpy as np, cv2
from PIL import Image, ImageDraw
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE); sys.path.insert(0, os.path.join(HERE, '..', '..', 'recognize-letter'))
from sheets_render import render
from recognize_letter.trace import trace_mask
BASE = os.environ.get('BASE', 'http://localhost:8787'); SIZE = 1200

def svg_of(i): return urllib.request.urlopen(f"{BASE}/img/letters/{urllib.parse.quote(i)}.svg?nocache={os.getpid()}").read().decode()

def cleaned(svg, polys):
    vb = [float(x) for x in re.search(r'viewBox="([^"]+)"', svg).group(1).split()]
    m = np.array(render(svg, SIZE)); H, W = m.shape
    cut = Image.new('1', (W, H), 0); dr = ImageDraw.Draw(cut)
    for p in polys: dr.polygon([(x * W, y * H) for x, y in p], fill=1)
    m = m & ~np.array(cut)
    n, lab, st, _ = cv2.connectedComponentsWithStats(m.astype('uint8'), 8)
    if n > 1:
        big = st[1:, 4].max()
        m = np.isin(lab, [k for k in range(1, n) if st[k, 4] >= 0.04 * big])
    k = W / vb[2]
    ys, xs = np.where(m)                       # trim the box to what is left, in whole letter units
    x0, y0 = int(xs.min() / k), int(ys.min() / k)
    x1, y1 = min(vb[2], np.ceil((xs.max() + 1) / k)), min(vb[3], np.ceil((ys.max() + 1) / k))
    m = m[round(y0 * k):, round(x0 * k):]
    d = trace_mask(m, turdsize=12)
    d = re.sub(r'-?\d*\.?\d+', lambda t: f"{float(t.group()) / k:.2f}".rstrip('0').rstrip('.'), d)
    return d, int(x1 - x0), int(y1 - y0), re.search(r' d="([^"]+)"', svg).group(1)

cuts = json.load(open(sys.argv[1])); mode = sys.argv[2]
rows = []
for i, polys in cuts.items():
    svg = svg_of(i); d, w, h, old = cleaned(svg, polys)
    new = f'<svg viewBox="0 0 {w} {h}"><path d="{d}"/></svg>'
    before = np.array(render(svg, 300)); after = np.array(render(new, 300))
    rows.append((i, before, after, (d, w, h), old))
if mode == '--preview':
    out = sys.argv[3]; pad = 30
    W = sum(max(b.shape[1], a.shape[1]) * 2 + pad * 3 for _, b, a, _, _ in rows); H = 300 + 2 * pad
    sheet = Image.new('RGB', (W, H), (241, 238, 230)); x = pad
    for i, b, a, _, _ in rows:
        for arr, col in ((b, (17, 17, 17)), (a, (31, 63, 191))):
            sheet.paste(Image.new('RGB', arr.shape[::-1], col), (x, pad), Image.fromarray((arr * 255).astype('uint8')))
            x += arr.shape[1] + pad
        x += pad
    sheet.save(out); print('preview', out)
elif mode == '--apply':
    bk_path = os.path.join(HERE, 'shape-backup.json')
    bk = json.load(open(bk_path)) if os.path.exists(bk_path) else {}
    for i, *_ , old in rows: bk.setdefault(i, old)          # keep the very first, collected outline
    json.dump(bk, open(bk_path, 'w'), indent=0)
    for i, _, _, d, _ in rows:
        req = urllib.request.Request(f"{BASE}/api/letters/{urllib.parse.quote(i)}", method='PUT', data=json.dumps(dict(zip(('d', 'w', 'h'), d))).encode(),
                                     headers={'Authorization': f"Bearer {os.environ['ADMIN_TOKEN']}", 'Content-Type': 'application/json'})
        print(i, json.load(urllib.request.urlopen(req))['letter'].get('v'))
