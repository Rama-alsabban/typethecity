# One-off import of the photos sent on 2026-12-17: hand-checked letters only (see log.md).
# Shapes are imported exactly as cut; `fix` relabels a letter the recognizer misread, by its shape.
# Photos with no clean letters go in as "photographed, not yet cut".
# Usage: ADMIN_TOKEN=... recognize-letter/.venv/bin/python -I scripts/import-2026-12-17.py [order]
import io, json, os, sys, urllib.request, urllib.parse, uuid
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'recognize-letter'))
from recognize_letter.loader import load_image  # noqa: E402
from PIL import Image  # noqa: E402

BASE = os.environ.get('BASE', 'http://localhost:8787'); TOKEN = os.environ['ADMIN_TOKEN']
OUT = ROOT / 'recognize-letter' / 'output-vision-sam'
R = lambda a, b: list(range(a, b + 1))

def call(method, path, body=None, form=None):
    headers = {'Authorization': f'Bearer {TOKEN}'}; data = None
    if form is not None:
        bd = uuid.uuid4().hex; parts = []
        for k, v in form.items():
            if isinstance(v, bytes): parts.append(f'--{bd}\r\nContent-Disposition: form-data; name="{k}"; filename="photo.jpg"\r\nContent-Type: image/jpeg\r\n\r\n'.encode() + v + b'\r\n')
            else: parts.append(f'--{bd}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode())
        data = b''.join(parts) + f'--{bd}--\r\n'.encode(); headers['Content-Type'] = f'multipart/form-data; boundary={bd}'
    elif body is not None:
        data = json.dumps(body).encode(); headers['Content-Type'] = 'application/json'
    return json.load(urllib.request.urlopen(urllib.request.Request(f'{BASE}/api/{path}', data=data, method=method, headers=headers)))

GOTIC, RIBERA = 'el Barri Gòtic', 'Sant Pere, Santa Caterina i la Ribera'
PHOTOS = {  # n: (title, place, keep indices, {index: corrected char})
    40: ('Casa Batlló', "la Dreta de l'Eixample", R(0, 12), {}),
    41: ('Horno de Sta Madrona', 'Barcelona', R(0, 10) + [13], {5: 'S', 6: 'M', 7: 'A', 8: 'D', 9: 'R', 10: 'O'}),
    42: ('Oli picant', 'Barcelona', [], {}),
    43: ('Elisava', GOTIC, [0, 1, 3, 4, 5, 6], {}),
    44: ('2026', 'Barcelona', [2, 6, 7, 8, 15, 16], {}),
    45: ('Prickly Pear', 'Barcelona', [], {}),
    46: ('DesignPlace', 'Barcelona', [0, 3], {}),
    47: ('BUS TAXI', 'Barcelona', [0, 1, 2], {}),
    48: ('Sit like a Lady', 'Barcelona', [], {}),
    49: ("OMG, I'M SO TRANQUI!", 'Barcelona', R(2, 10), {}),
    50: ('Balance Surfers', RIBERA, R(0, 12), {}),
    51: ('Dies del Drac', 'Barcelona', [], {}),
    52: ('Sant Pau 1905', 'el Baix Guinardó', [0, 1, 2, 3], {}),
    53: ('Carrer dels Enamorats', 'el Clot', [0], {}),
    54: ('STOP GENOCIDI', GOTIC, R(0, 9), {}),
    55: ('Carrer de la Cirera', RIBERA, [], {}),
    56: ('Dansa i Música', RIBERA, [], {}),
    57: ("Penso que, en l'art", RIBERA, [2, 3, 4, 5] + R(7, 14) + [23, 24, 25, 26, 28, 29, 30, 31, 32, 33], {}),
    58: ('Tira la bolaaa', 'Barcelona', [], {}),
    59: ('Hotel Catalonia Catedral', GOTIC, [], {}),
    60: ("By respecting local people's rest", 'Barcelona', [], {}),
    61: ('Spicy Honneys', RIBERA, R(4, 21) + [23], {}),
    62: ('Restaurant Nordest', 'Barcelona', [1], {}),
}

def run():
  for n, (title, place, keep, fix) in PHOTOS.items():
      file = f'bcn-1217-{n}.jpg'
      rgb, _, _ = load_image(ROOT / 'data' / 'images' / file, 2400)
      buf = io.BytesIO(); Image.fromarray(rgb).save(buf, 'JPEG', quality=88)
      form = {'title': title, 'kind': 'Street photograph', 'place': place, 'photo': buf.getvalue()}
      if not keep:
          u = call('POST', 'uncut', form=form)['uncut']; print(f'{n}: not yet cut → {u["id"]} {title}'); continue
      cands = json.loads((OUT / f'bcn-1217-{n}' / 'candidates.json').read_text())['candidates']
      letters = []
      for i in keep:
          c = cands[i]; ch = fix.get(i, c['ch'])
          letters.append({'ch': ch, 'lc': c['lc'] if i not in fix else False, 'w': c['w'], 'h': c['h'], 'd': c['d']})
      src = call('POST', 'sources', form=form)['source']['id']
      added = call('POST', 'letters', {'src': src, 'letters': letters})['letters']
      print(f'{n}: {src} +{len(added)} {"".join(l["ch"].lower() if l["lc"] else l["ch"] for l in letters)}')

# ---- reading order: one line per OCR line, words split where the OCR line has a space ----
def reading_order():
    arch = json.load(urllib.request.urlopen(f'{BASE}/api/archive'))
    by_title = {s['title']: s for s in arch['sources']}
    for n, (title, place, keep, fix) in PHOTOS.items():
        s = by_title.get(title)
        if not keep or not s: continue
        ls = [l for l in arch['letters'] if l['src'] == s['id']]          # in the order they were posted
        cands = json.loads((OUT / f'bcn-1217-{n}' / 'candidates.json').read_text())['candidates']
        lines, cur, prev, pos = [], [], None, 0
        for l, i in zip(ls, keep):
            c = cands[i]; tok = l['id'].split('_')[0] + l['id'].rsplit('_', 1)[1]
            if c['line_text'] != prev:
                if cur: lines.append(cur)
                cur, prev, pos = [[]], c['line_text'], 0
            at = c['line_text'].find(c['raw'], pos)
            if at > pos and ' ' in c['line_text'][pos:at] and cur[-1]: cur.append([])
            if at >= 0: pos = at + len(c['raw'])
            cur[-1].append(tok)
        if cur: lines.append(cur)
        seq = '/'.join(' '.join('.'.join(w) for w in line if w) for line in lines)
        call('PATCH', f"sources/{s['id']}", {'seq': seq}); print(s['id'], seq)

if __name__ == '__main__':
    reading_order() if 'order' in sys.argv else run()
