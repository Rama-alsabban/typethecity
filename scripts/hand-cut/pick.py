# Build letter masks from picked component ids: name.json gets letters [{k,ch,lc,ids}]; masks saved like seedcut.
import sys, json, numpy as np, cv2
D, name = sys.argv[1], sys.argv[2]
lbl = np.load(f'{D}/{name}_lbl.npy'); x0, y0, _, _ = json.load(open(f'{D}/{name}_region.json'))['region']
spec = json.load(open(f'{D}/{name}.json')); outs = []
for L in spec['letters']:
    m = np.isin(lbl, L['ids'])
    if L.get('close'): m = cv2.morphologyEx(m.astype(np.uint8), cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (L['close'],) * 2)) > 0
    ys, xs = np.nonzero(m); m = m[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    L['_box'] = [int(x0 + xs.min()), int(y0 + ys.min()), int(m.shape[1]), int(m.shape[0])]
    np.save(f"{D}/{name}_{L['k']}.npy", m); outs.append(m)
json.dump(spec, open(f'{D}/{name}.json', 'w'), indent=1)
H = 200
tiles = [np.pad(cv2.resize((~o).astype(np.uint8) * 255, (max(1, int(o.shape[1] * H / o.shape[0])), H), interpolation=cv2.INTER_AREA), ((0, 0), (10, 10)), constant_values=255) for o in outs]
cv2.imwrite(f'{D}/{name}_prev.png', np.hstack(tiles))
