# Rasterise cached letter SVGs, score them with cheap heuristics, and draw numbered contact sheets.
# Usage: python sheets.py <cache-dir>   (cache-dir from fetch.py; writes features.json, sheets/*.png, sheets/index.json)
import json, re, sys, os
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageChops
import cv2

D = sys.argv[1]
CELL, GRID, BOX = 150, 10, 112
arch = json.load(open(f'{D}/archive.json'))
NUM = re.compile(r'[MLCZ]|-?\d*\.?\d+(?:e-?\d+)?')

def subpaths(d):
    toks, out, cur, cmd, i = NUM.findall(d), [], [], None, 0
    pt = (0, 0)
    while i < len(toks):
        t = toks[i]
        if t in 'MLCZ':
            cmd = t; i += 1
            if t == 'Z':
                if cur: out.append(cur); cur = []
            continue
        if cmd == 'M':
            if cur: out.append(cur)
            pt = (float(toks[i]), float(toks[i+1])); cur = [pt]; i += 2; cmd = 'L'
        elif cmd == 'L':
            pt = (float(toks[i]), float(toks[i+1])); cur.append(pt); i += 2
        elif cmd == 'C':
            p1, p2, p3 = [(float(toks[i+k]), float(toks[i+k+1])) for k in (0, 2, 4)]
            for s in np.linspace(0.125, 1, 8):
                u = 1 - s
                cur.append((u**3*pt[0] + 3*u*u*s*p1[0] + 3*u*s*s*p2[0] + s**3*p3[0],
                            u**3*pt[1] + 3*u*u*s*p1[1] + 3*u*s*s*p2[1] + s**3*p3[1]))
            pt = p3; i += 6
        else: i += 1
    if cur: out.append(cur)
    return out

def render(svg, size):
    vb = [float(x) for x in re.search(r'viewBox="([^"]+)"', svg).group(1).split()]
    d = re.search(r' d="([^"]+)"', svg).group(1)
    w, h = vb[2], vb[3]
    k = size / max(w, h)
    W, H = max(1, round(w * k)), max(1, round(h * k))
    m = Image.new('1', (W, H), 0)
    subs = subpaths(d)
    for sp in subs:  # evenodd: XOR each subpath
        if len(sp) < 3: continue
        t = Image.new('1', (W, H), 0)
        ImageDraw.Draw(t).polygon([((x - vb[0]) * k, (y - vb[1]) * k) for x, y in sp], fill=1)
        m = ImageChops.logical_xor(m, t)
    return m, len(subs), d.count('C') + d.count('L')

HOLES = {**{c: 1 for c in 'ADOPQRadeopqb'}, 'B': 2, 'g': 1, '0': 1, '6': 1, '9': 1, '8': 2, 'Ñ': 0, 'ñ': 0}
MULTI = set('ijñÑ:;!?%"=ÀÁÈÉÍÒÓÚÇàáèéíòóúçüï')

feats = []
for l in arch['letters']:
    svg = open(f"{D}/svg/{l['id']}.svg").read()
    m, nsub, ncmd = render(svg, 200)
    a = np.array(m, dtype=np.uint8)
    fill = a.mean()
    ncomp, lab, stats, _ = cv2.connectedComponentsWithStats(a, connectivity=8)
    areas = sorted(stats[1:, cv2.CC_STAT_AREA], reverse=True)
    sig = [x for x in areas if x > 0.02 * a.sum()]
    inv = np.pad(1 - a, 1, constant_values=1)
    nh, _, hst, _ = cv2.connectedComponentsWithStats(inv, connectivity=4)
    holes = sum(1 for x in hst[2:, cv2.CC_STAT_AREA] if x > 0.003 * a.size)
    ch = l['ch'].lower() if l['lc'] else l['ch']
    exp = HOLES.get(ch, 0)
    # thinnest stroke estimate: distance transform max
    dt = cv2.distanceTransform(a, cv2.DIST_L2, 3)
    stroke = float(np.median(dt[dt > 0]) * 2 / max(a.shape)) if a.any() else 0
    asp = l['w'] / max(1, l['h'])
    score = 0.0
    score += 2 * max(0, fill - 0.62) / 0.38          # solid block
    score += 2 * max(0, 0.12 - fill) / 0.12          # hairline / outline
    score += 1.0 * min(3, abs(holes - exp))          # holes don't match label
    score += 0 if ch in MULTI else 0.8 * min(4, len(sig) - 1)  # broken into pieces
    score += 1.0 if (asp > 2.2 or asp < 0.18) else 0
    score += 0.8 if max(l['w'], l['h']) < 40 else 0
    score += 0.6 * min(3, max(0, nsub - 6) / 4)       # many subpaths = noisy
    score += 1.0 if stroke < 0.025 else 0           # very thin strokes
    feats.append(dict(id=l['id'], ch=ch, src=l['src'], w=l['w'], h=l['h'], fill=round(fill, 3), holes=holes, exp=exp,
                      comps=len(sig), nsub=nsub, ncmd=ncmd, stroke=round(stroke, 3), score=round(score, 2)))
json.dump(feats, open(f'{D}/features.json', 'w'))

feats.sort(key=lambda f: -f['score'])
os.makedirs(f'{D}/sheets', exist_ok=True)
font = ImageFont.truetype('/System/Library/Fonts/Menlo.ttc', 15)
big = ImageFont.truetype('/System/Library/Fonts/Menlo.ttc', 22)
index = {}
per = GRID * GRID
for s in range(0, len(feats), per):
    n = s // per + 1
    img = Image.new('RGB', (CELL * GRID, CELL * GRID), 'white')
    dr = ImageDraw.Draw(img)
    index[n] = []
    for j, f in enumerate(feats[s:s + per]):
        cx, cy = (j % GRID) * CELL, (j // GRID) * CELL
        m, _, _ = render(open(f"{D}/svg/{f['id']}.svg").read(), BOX)
        img.paste((0, 0, 0), (cx + (CELL - m.width) // 2, cy + 30 + (BOX - m.height) // 2), m)
        dr.rectangle([cx, cy, cx + CELL - 1, cy + CELL - 1], outline=(190, 190, 190))
        dr.text((cx + 4, cy + 3), str(j + 1), fill=(120, 120, 120), font=font)
        dr.text((cx + CELL - 28, cy + 1), f['ch'], fill=(31, 63, 191), font=big)
        index[n].append(f['id'])
    img.save(f'{D}/sheets/sheet_{n:02d}.png')
json.dump(index, open(f'{D}/sheets/index.json', 'w'), ensure_ascii=False)
print(len(index), 'sheets')
