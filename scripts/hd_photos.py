# Sharper photos: each archive photo's own original from data/images, turned upright, 3200 px on the
# long side, JPEG q88, with every bit of metadata removed (no GPS, camera or date in the file).
#   match    -> scratch/hd/match.json + scratch/hd/sheet-*.jpg (site photo | original, for a look)
#   convert  -> scratch/hd/out/<source id>.jpg for every matched pair not on the hold list
#   upload   -> local R2 photos-hd/ and PATCH {hd} on each source (local only; --persist-to qa-state)
# Never sent: La Pedrera and Casa Batlló (Rama's clean images stay private), anything in data/replaced.
import json, io, os, re, sys, subprocess, urllib.request
from pathlib import Path
import numpy as np
from PIL import Image, ImageOps, ImageDraw, ImageFont, ImageCms
import pillow_heif; pillow_heif.register_heif_opener()

ROOT = Path(__file__).resolve().parent.parent
OUT = Path('/private/tmp/claude-501/s/916800174647/scratchpad/hd'); (OUT / 'out').mkdir(parents=True, exist_ok=True)
BASE = 'http://localhost:8787'
NEVER = {'casa-mila', 'casa-batllo'}
LONG = 3200


def archive():
    return json.load(urllib.request.urlopen(f'{BASE}/api/archive'))


def sig(im):
    im = ImageOps.exif_transpose(im)
    im.draft('L', (256, 256)) if hasattr(im, 'draft') else None
    g = np.asarray(im.convert('L').resize((32, 32), Image.BILINEAR), float)
    return ((g - g.mean()) / (g.std() + 1e-6)).ravel()


def match():
    a = archive()
    boxes = json.loads((ROOT / 'scripts/letter-review/letter-boxes.json').read_text())
    by = {}
    for lid, (f, b, ch) in boxes.items():
        by.setdefault(lid.split('_', 1)[1].rsplit('_', 1)[0], {}).setdefault(f, 0)
        by[lid.split('_', 1)[1].rsplit('_', 1)[0]][f] += 1
    files = sorted(p for p in (ROOT / 'data/images').iterdir() if p.suffix.lower() in ('.jpg', '.jpeg', '.heic', '.png'))
    cache = OUT / 'sigs.npz'
    if cache.exists():
        z = np.load(cache, allow_pickle=True); sigs = dict(zip(z['names'], z['sigs']))
    else:
        sigs = {}
    for p in files:
        if p.name not in sigs:
            with Image.open(p) as im:
                if im.format == 'JPEG': im.draft('RGB', (512, 512))
                sigs[p.name] = sig(im)
    np.savez(cache, names=np.array(list(sigs)), sigs=np.array(list(sigs.values())))
    names = list(sigs); S = np.stack([sigs[n] for n in names])
    res = []
    for s in a['sources']:
        site = Image.open(io.BytesIO(urllib.request.urlopen(f"{BASE}/img/{s['photo']}").read()))
        v = sig(site)
        scores = S @ v / len(v)
        top = int(np.argmax(scores))
        rec = by.get(s['id'], {})
        pref = max(rec, key=rec.get) if rec else None
        pick, how = names[top], 'similar'
        if pref and pref in sigs and float(sigs[pref] @ v / len(v)) > 0.8: pick, how = pref, 'cut from'
        sc = float(sigs[pick] @ v / len(v))
        hold = s['id'] in NEVER or sc < 0.8
        res.append({'n': s['n'], 'id': s['id'], 'photo': s['photo'], 'orig': pick, 'how': how, 'score': round(sc, 3),
                    'hold': 'private' if s['id'] in NEVER else ('no match' if sc < 0.8 else '')})
    json.dump(res, open(OUT / 'match.json', 'w'), indent=1)
    sheet(res)
    ok = [r for r in res if not r['hold']]
    print('matched', len(ok), 'held', [(r['n'], r['hold'], r['score']) for r in res if r['hold']])


def sheet(res):
    font = ImageFont.truetype('/System/Library/Fonts/Menlo.ttc', 14)
    cells = []
    for r in res:
        c = Image.new('RGB', (250, 200), 'white'); d = ImageDraw.Draw(c)
        a = Image.open(io.BytesIO(urllib.request.urlopen(f"{BASE}/img/{r['photo']}").read())); a = ImageOps.exif_transpose(a); a.thumbnail((120, 160))
        c.paste(a, (2, 2))
        if not r['hold'] or r['hold'] == 'no match':
            with Image.open(ROOT / 'data/images' / r['orig']) as b:
                if b.format == 'JPEG': b.draft('RGB', (400, 400))
                b = ImageOps.exif_transpose(b); b.thumbnail((120, 160)); c.paste(b, (127, 2))
        d.text((4, 166), f"N° {r['n']} {r['score']:.2f}", fill='black', font=font)
        d.text((4, 182), r['hold'] or r['how'], fill='red' if r['hold'] else 'gray', font=font)
        cells.append(c)
    per = 30
    for i in range(0, len(cells), per):
        part = cells[i:i + per]; cols = 6
        out = Image.new('RGB', (250 * cols, 200 * ((len(part) + cols - 1) // cols)), 'white')
        for j, c in enumerate(part): out.paste(c, (250 * (j % cols), 200 * (j // cols)))
        out.save(OUT / f'sheet-{i // per}.jpg', quality=85)


def convert():
    res = json.load(open(OUT / 'match.json'))
    for r in res:
        if r['hold']: continue
        dst = OUT / 'out' / f"{r['id']}.jpg"
        if dst.exists(): continue
        with Image.open(ROOT / 'data/images' / r['orig']) as im:
            icc = im.info.get('icc_profile')
            im = ImageOps.exif_transpose(im).convert('RGB')
        # only when it is sharper than the 2000 px photo already on the site
        if max(im.size) <= 2400: continue
        # iPhone colour (Display P3) into plain sRGB, so the file needs no profile and keeps its colour
        if icc:
            try: im = ImageCms.profileToProfile(im, ImageCms.ImageCmsProfile(io.BytesIO(icc)), ImageCms.createProfile('sRGB'), outputMode='RGB')
            except Exception as e: print('colour kept as is:', r['id'], e)
        if max(im.size) > LONG:
            k = LONG / max(im.size); im = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
        clean = Image.new('RGB', im.size); clean.paste(im)   # a fresh image: no EXIF, XMP, ICC or GPS carried over
        clean.save(dst, 'JPEG', quality=88, optimize=True, progressive=True, subsampling=0)
    outs = list((OUT / 'out').glob('*.jpg'))
    print('converted', len(outs), 'MB', round(sum(p.stat().st_size for p in outs) / 1e6))


def upload():
    token = re.search(r'ADMIN_TOKEN=(.*)', (ROOT / '.dev.vars').read_text()).group(1).strip().strip('"')
    res = json.load(open(OUT / 'match.json'))
    done = 0
    for r in res:
        p = OUT / 'out' / f"{r['id']}.jpg"
        if r['hold'] or not p.exists(): continue
        key = f"photos-hd/{r['id']}-{os.urandom(3).hex()}.jpg"   # a new name per upload: the file is cached for a year
        subprocess.run(['npx', 'wrangler', 'r2', 'object', 'put', f'typelab-images/{key}', '--file', str(p), '--content-type', 'image/jpeg',
                        '--cache-control', 'public, max-age=31536000, immutable', '--local', '--persist-to', '.wrangler/qa-state'],
                       cwd=ROOT, check=True, capture_output=True)
        req = urllib.request.Request(f"{BASE}/api/sources/{r['id']}", data=json.dumps({'hd': key}).encode(), method='PATCH',
                                     headers={'authorization': f'Bearer {token}', 'content-type': 'application/json'})
        urllib.request.urlopen(req).read()
        done += 1
    print('uploaded', done)


if __name__ == '__main__':
    {'match': match, 'convert': convert, 'upload': upload}[sys.argv[1]]()
