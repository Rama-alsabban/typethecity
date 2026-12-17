# Threshold a region, number its connected components on a preview so letters can be picked by id.
import sys, json, numpy as np, cv2
from PIL import Image, ImageDraw
D, name, rule = sys.argv[1], sys.argv[2], sys.argv[3]
x0, y0, x1, y1 = map(int, sys.argv[4:8]); minh = int(sys.argv[8]) if len(sys.argv) > 8 else 25
im = np.array(Image.open(f'{D}/{name}.png').convert('RGB'))[y0:y1, x0:x1]
lab = cv2.cvtColor(cv2.GaussianBlur(im, (3, 3), 0), cv2.COLOR_RGB2LAB).astype(float)
hsv = cv2.cvtColor(im, cv2.COLOR_RGB2HSV).astype(float)
L, A, B = lab[..., 0], lab[..., 1], lab[..., 2]; H, S, V = hsv[..., 0], hsv[..., 1], hsv[..., 2]
m = eval(rule).astype(np.uint8)
k = int(__import__("os").environ.get("OPEN", 3)); m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((k, k), np.uint8))
n, lbl, st, _ = cv2.connectedComponentsWithStats(m, 8)
np.save(f'{D}/{name}_lbl.npy', lbl); json.dump({'region': [x0, y0, x1, y1]}, open(f'{D}/{name}_region.json', 'w'))
pv = Image.fromarray(np.where(m[..., None] > 0, 40, 235).astype(np.uint8).repeat(3, 2)); d = ImageDraw.Draw(pv)
for i in range(1, n):
    x, y, w, h, a = st[i]
    if h < minh: continue
    d.rectangle([x, y, x + w, y + h], outline=(31, 63, 191)); d.text((x + 2, y + 2), str(i), fill=(220, 30, 30))
s = min(1.0, 1500 / pv.width); pv = pv.resize((int(pv.width * s), int(pv.height * s)))
pv.save(f'{D}/{name}_comps.png')
