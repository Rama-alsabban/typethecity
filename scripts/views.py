# Small colour copies of every whole photo, for the Archive's list (the photo field) and the card ring.
# R2 key: views/<the photo's own file name>, so a new photo means a new file and old caches never show.
# Usage: recognize-letter/.venv/bin/python -I scripts/views.py OUTDIR   (then upload OUTDIR/* to R2 views/)
import io, json, os, sys, urllib.parse, urllib.request
from pathlib import Path
from PIL import Image, ImageOps

BASE = os.environ.get('BASE', 'http://localhost:8787')
OUT = Path(sys.argv[1]); OUT.mkdir(parents=True, exist_ok=True)
SIDE = 760

archive = json.load(urllib.request.urlopen(f'{BASE}/api/archive'))
n = 0
for s in archive['sources']:
    if not s.get('photo'):
        continue
    name = s['photo'].split('/')[-1]
    if (OUT / name).exists():
        continue
    data = urllib.request.urlopen(f"{BASE}/img/{urllib.parse.quote(s['photo'])}").read()
    im = ImageOps.exif_transpose(Image.open(io.BytesIO(data))).convert('RGB')
    im.thumbnail((SIDE, SIDE), Image.LANCZOS)
    im.save(OUT / name, 'JPEG', quality=76, optimize=True, progressive=True)
    n += 1
print(f'{n} views written to {OUT}')
