# Shared SVG path rasteriser (absolute M/L/C/Z, evenodd) for the letter review scripts.
import re
import numpy as np
from PIL import Image, ImageDraw, ImageChops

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

def render_full(svg, size):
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

def render(svg, size):
    return render_full(svg, size)[0]

