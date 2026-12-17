# Hand cut by colour: for each letter, a box and a seed point on its face (work-image px). The face is the
# connected region of pixels within `tol` (Lab distance) of the seed colour; bulb holes smaller than `hole`
# px are filled, real counters stay. Preview: masks side by side.
import sys, json, numpy as np, cv2
from PIL import Image
D, name = sys.argv[1], sys.argv[2]
spec = json.load(open(f'{D}/{name}.json'))
im = np.array(Image.open(f'{D}/{name}.png').convert('RGB'))
lab = cv2.cvtColor(cv2.GaussianBlur(im, (5, 5), 0), cv2.COLOR_RGB2LAB).astype(float)
outs = []
for L in spec['letters']:
    x0, y0, x1, y1 = L['box']; sx, sy = L['seed']
    sub = lab[y0:y1, x0:x1]
    ref = lab[sy - 3:sy + 4, sx - 3:sx + 4].reshape(-1, 3).mean(0)
    w = np.array(L.get('w', [0.6, 1, 1]))
    dist = np.sqrt((((sub - ref) ** 2) * w).sum(-1))
    m = (dist < L.get('tol', 25)).astype(np.uint8)
    if L.get('extra'):   # also count bulb-like bright pixels inside the face
        m |= ((sub[..., 0] > L['extra']) ).astype(np.uint8)
    k = L.get('close', 7)
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k)))
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)))
    n, lbl, st, _ = cv2.connectedComponentsWithStats(m, 8)
    keep = lbl == lbl[sy - y0, sx - x0]
    # fill holes smaller than `hole`
    inv = (~keep).astype(np.uint8)
    n2, l2, s2, _ = cv2.connectedComponentsWithStats(inv, 4)
    for i in range(1, n2):
        bx, by, bw, bh, a = s2[i]
        touches = bx == 0 or by == 0 or bx + bw == inv.shape[1] or by + bh == inv.shape[0]
        if not touches and a < L.get('hole', 2500): keep[l2 == i] = True
    ys, xs = np.nonzero(keep)
    keep = keep[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    L['_box'] = [int(x0 + xs.min()), int(y0 + ys.min()), int(xs.max() - xs.min() + 1), int(ys.max() - ys.min() + 1)]
    np.save(f"{D}/{name}_{L['k']}.npy", keep)
    outs.append(keep)
json.dump(spec, open(f'{D}/{name}.json', 'w'), indent=1)
H = 220
tiles = [cv2.resize((~o).astype(np.uint8) * 255, (max(1, int(o.shape[1] * H / o.shape[0])), H), interpolation=cv2.INTER_AREA) for o in outs]
tiles = [np.pad(t, ((0, 0), (10, 10)), constant_values=255) for t in tiles]
cv2.imwrite(f'{D}/{name}_prev.png', np.hstack(tiles))
print([(L['k'], L['_box']) for L in spec['letters']])
