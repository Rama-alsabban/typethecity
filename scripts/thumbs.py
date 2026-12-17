# Small greyscale prints of each source's crop, for the Archive sheet's halftones.
# The sheet asks for R2 thumbs/<id>-<key>.jpg, where <key> is made from the crop (same rule as
# public/js/sheet.js thumbKey), so a new crop means a new file and old caches never show.
# Usage: recognize-letter/.venv/bin/python scripts/thumbs.py OUTDIR   (then upload OUTDIR/* to R2 thumbs/)
import io, json, os, sys, urllib.parse, urllib.request
from pathlib import Path
from PIL import Image, ImageOps

BASE = os.environ.get('BASE', 'http://localhost:8787')
OUT = Path(sys.argv[1]); OUT.mkdir(parents=True, exist_ok=True)
SIDE = 640
DEFAULT = [0.08, 0.08, 0.92, 0.92]   # the wall's default (public/js/floor.js DEFAULT_CROP)


def thumb_key(s):
    c = s.get('crop') or DEFAULT
    return '-'.join(str(round(v * 1000)) for v in c)


archive = json.load(urllib.request.urlopen(f'{BASE}/api/archive'))
n = 0
for s in archive['sources']:
    if not s.get('photo'):
        continue
    name = f"{s['id']}-{thumb_key(s)}.jpg"
    if (OUT / name).exists():
        continue
    data = urllib.request.urlopen(f"{BASE}/img/{urllib.parse.quote(s['photo'])}").read()
    im = ImageOps.exif_transpose(Image.open(io.BytesIO(data))).convert('L')
    c = s.get('crop') or DEFAULT
    W, H = im.size
    im = im.crop((round(c[0] * W), round(c[1] * H), round(c[2] * W), round(c[3] * H)))
    im.thumbnail((SIDE, SIDE), Image.LANCZOS)
    im.save(OUT / name, 'JPEG', quality=72, optimize=True)
    n += 1
print(f'{n} thumbs written to {OUT}')
