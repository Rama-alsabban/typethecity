# Street View: give every source the exact spot its photo was taken from and the way the camera faced,
# from the photo's own GPS (GPSLatitude/GPSLongitude, GPSImgDirection). The site opens Google Street
# View at the nearest panorama and turns it toward a point a few metres ahead of the camera: the sign.
# A view set by hand in the site ("Open facing here", stored with fixed: true) is never overwritten.
# Usage: ADMIN_TOKEN=... python scripts/street.py [--dry]
import json, os, sys, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BASE = os.environ.get('BASE', 'http://localhost:8787')
DRY = '--dry' in sys.argv


def exif_gps(path):
    from PIL import Image
    try:
        import pillow_heif; pillow_heif.register_heif_opener()
    except ImportError: pass
    try: g = Image.open(path).getexif().get_ifd(0x8825)
    except Exception: return None
    if not g or 2 not in g or 4 not in g: return None
    dms = lambda v, r: (float(v[0]) + float(v[1]) / 60 + float(v[2]) / 3600) * (-1 if r in ('S', 'W') else 1)
    out = {'lat': dms(g[2], g[1]), 'lng': dms(g[4], g[3])}
    if 17 in g: out['heading'] = float(g[17]) % 360
    return out


def main():
    archive = json.loads(urllib.request.urlopen(f'{BASE}/api/archive').read())
    current = {s['id']: s for s in archive['sources']}
    state = json.loads((ROOT / 'scripts/.import-state.json').read_text())[BASE]
    files = {**state.get('vision_sam', {}), **state['sources']}
    token = os.environ.get('ADMIN_TOKEN', '')
    done = facing = 0
    for file, src in sorted(files.items()):
        if not src or src == 'none' or src.startswith('removed:') or src not in current: continue
        if (current[src].get('street') or {}).get('fixed'): continue
        p = ROOT / 'data/images' / file
        g = exif_gps(p) if p.exists() else None
        if not g: print(f'  {src}: no GPS'); continue
        facing += 'heading' in g
        body = {'street': {'lat': g['lat'], 'lng': g['lng'], 'heading': round(g.get('heading', 0), 1)}}
        if not DRY:
            req = urllib.request.Request(f'{BASE}/api/sources/{src}', data=json.dumps(body).encode(), method='PATCH',
                                         headers={'Authorization': f'Bearer {token}', 'Content-Type': 'application/json'})
            try: urllib.request.urlopen(req).read()
            except urllib.error.HTTPError as e: print(f'  {src}: {e.read().decode()[:80]}'); continue
        done += 1
    print(f'{done} sources with a street position, {facing} with the camera direction' + (' (dry run)' if DRY else ''))


if __name__ == '__main__':
    main()
