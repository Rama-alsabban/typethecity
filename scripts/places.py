# Give every source its neighbourhood (barri) and a map position from the photo's GPS, and write the
# simplified neighbourhood outlines the map draws.
# Data: BarcelonaCiutat_Barris.csv, Ajuntament de Barcelona open data, CC BY 4.0
#   https://opendata-ajuntament.barcelona.cat/data/en/dataset/20170706-districtes-barris
# Positions are ETRS89 / UTM 31N metres; the server rounds them to 50 m.
# Usage: ADMIN_TOKEN=... python scripts/places.py path/to/BarcelonaCiutat_Barris.csv [--dry]
import csv, json, math, os, re, sys, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BASE = os.environ.get('BASE', 'http://localhost:8787')
DRY = '--dry' in sys.argv
csv.field_size_limit(10**9)


def rings(wkt):
    """POLYGON / MULTIPOLYGON WKT → list of polygons, each a list of rings [(x, y), ...]."""
    polys = []
    for poly in re.findall(r'\(\(.*?\)\)', wkt.replace('MULTIPOLYGON (', '')):
        polys.append([[tuple(map(float, p.split())) for p in r.split(',')] for r in re.findall(r'\(([^()]+)\)', poly)])
    return polys


def inside(pt, poly):
    x, y = pt; hit = False
    for ring in poly:
        for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
            if (y1 > y) != (y2 > y) and x < x1 + (y - y1) * (x2 - x1) / (y2 - y1):
                hit = not hit
    return hit


def simplify(pts, tol):
    if len(pts) < 4: return pts
    (x1, y1), (x2, y2) = pts[0], pts[-1]
    dx, dy = x2 - x1, y2 - y1; n = math.hypot(dx, dy) or 1
    dists = [abs(dy * (x - x1) - dx * (y - y1)) / n for x, y in pts[1:-1]]
    i = max(range(len(dists)), key=dists.__getitem__)
    if dists[i] <= tol: return [pts[0], pts[-1]]
    return simplify(pts[:i + 2], tol)[:-1] + simplify(pts[i + 1:], tol)


def simplify_ring(ring, tol):
    # A closed ring starts and ends on the same point: split it at the farthest point first.
    far = max(range(len(ring)), key=lambda i: math.dist(ring[0], ring[i]))
    return simplify(ring[:far + 1], tol)[:-1] + simplify(ring[far:], tol)


def utm31(lat, lon):
    """WGS84 → UTM zone 31N metres (ETRS89 is the same to well under a metre here)."""
    a, f, k0 = 6378137.0, 1 / 298.257223563, 0.9996
    e2 = f * (2 - f); ep2 = e2 / (1 - e2)
    la, lo, lo0 = math.radians(lat), math.radians(lon), math.radians(3)
    N = a / math.sqrt(1 - e2 * math.sin(la) ** 2); T = math.tan(la) ** 2; C = ep2 * math.cos(la) ** 2
    A = math.cos(la) * (lo - lo0)
    M = a * ((1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256) * la - (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024) * math.sin(2 * la)
             + (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024) * math.sin(4 * la) - (35 * e2 ** 3 / 3072) * math.sin(6 * la))
    x = k0 * N * (A + (1 - T + C) * A ** 3 / 6 + (5 - 18 * T + T * T + 72 * C - 58 * ep2) * A ** 5 / 120) + 500000
    y = k0 * (M + N * math.tan(la) * (A * A / 2 + (5 - T + 9 * C + 4 * C * C) * A ** 4 / 24 + (61 - 58 * T + T * T + 600 * C - 330 * ep2) * A ** 6 / 720))
    return x, y


def gps(path):
    from PIL import Image
    try:
        import pillow_heif; pillow_heif.register_heif_opener()
    except ImportError: pass
    try: g = Image.open(path).getexif().get_ifd(0x8825)
    except Exception: return None
    if not g or 2 not in g: return None
    f = lambda v, r: (float(v[0]) + float(v[1]) / 60 + float(v[2]) / 3600) * (-1 if r in ('S', 'W') else 1)
    return f(g[2], g[1]), f(g[4], g[3])


def main():
    rows = list(csv.DictReader(open(sys.argv[1], encoding='utf-8-sig')))
    barris = [{'name': r['nom_barri'], 'district': r['nom_districte'],
               'wgs': rings(r['geometria_wgs84']), 'utm': rings(r['geometria_etrs89'])} for r in rows]

    # Outlines for the map: metres, simplified to 6 m, rounded to 1 m.
    out = [{'name': b['name'], 'district': b['district'],
            'rings': [[[round(x), round(y)] for x, y in simplify_ring(ring, 6)] for poly in b['utm'] for ring in poly]} for b in barris]
    dest = ROOT / 'public/data/barris.json'
    dest.parent.mkdir(exist_ok=True)
    dest.write_text(json.dumps({'source': 'Ajuntament de Barcelona, open data, CC BY 4.0', 'crs': 'EPSG:25831', 'barris': out}, separators=(',', ':')))
    print(f'outlines → {dest.relative_to(ROOT)} ({dest.stat().st_size // 1024} KB)')

    state = json.loads((ROOT / 'scripts/.import-state.json').read_text())[BASE]
    files = {**state.get('vision_sam', {}), **state['sources']}
    token = os.environ.get('ADMIN_TOKEN', '')
    done = 0
    for file, src in sorted(files.items()):
        if not src or src == 'none' or src.startswith('removed:'): continue   # removed sources keep their file as done
        p = ROOT / 'data/images' / file
        g = gps(p) if p.exists() else None
        if not g: print(f'  {src}: no GPS'); continue
        lat, lon = g
        hit = next((b for b in barris if any(inside((lon, lat), poly) for poly in b['wgs'])), None)
        body = {'at': [round(v) for v in utm31(lat, lon)], 'place': hit['name'] if hit else 'Barcelona', 'district': hit['district'] if hit else ''}
        if not hit: print(f'  {src}: outside the city limits, kept as Barcelona')
        if not DRY:
            req = urllib.request.Request(f'{BASE}/api/sources/{src}', data=json.dumps(body).encode(), method='PATCH',
                                         headers={'Authorization': f'Bearer {token}', 'Content-Type': 'application/json'})
            urllib.request.urlopen(req).read()
        done += 1
    print(f'{done} sources placed' + (' (dry run)' if DRY else ''))


if __name__ == '__main__':
    main()
