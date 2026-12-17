# Trace the hand-cut masks of one photo and file them: the uncut photo becomes a source (fromUncut),
# letters are posted in reading order, seq is set, boxes go to letter-boxes.json (original-photo px).
import sys, json, re, urllib.request, uuid, numpy as np, cv2
sys.path.insert(0, 'recognize-letter')
from recognize_letter.trace import trace_mask, path_is_valid
D, name, uncut, title = sys.argv[1:5]
seq_words = sys.argv[5]           # e.g. "B.A1.r.C.e.L.O.N.A2" with ' ' between words and '/' between lines
place = sys.argv[6] if len(sys.argv) > 6 else 'Barcelona'
T = re.search(r'ADMIN_TOKEN=(.*)', open('.dev.vars').read()).group(1).strip().strip('"')
spec = json.load(open(f'{D}/{name}.json')); meta = json.load(open(f'{D}/meta.json'))[name]
k = meta['orig'][0] / meta['work'][0]
def call(method, path, body=None, form=None):
    h = {'authorization': f'Bearer {T}'}
    if form is not None:
        b = uuid.uuid4().hex; data = b''.join(f'--{b}\r\nContent-Disposition: form-data; name="{n}"\r\n\r\n{v}\r\n'.encode() for n, v in form.items()) + f'--{b}--\r\n'.encode()
        h['content-type'] = f'multipart/form-data; boundary={b}'
    else:
        data = json.dumps(body).encode() if body is not None else None; h['content-type'] = 'application/json'
    return json.load(urllib.request.urlopen(urllib.request.Request(f'http://localhost:8787/api/{path}', data=data, method=method, headers=h)))
byk = {L['k']: L for L in spec['letters']}
order = [t for t in re.split(r'[ ./]', seq_words) if t and t != '_']
letters = []
for key in order:
    L = byk[key]; m = np.load(f'{D}/{name}_{key}.npy').astype(np.uint8)
    s = min(1.0, 240 / m.shape[0])
    if s < 1: m = (cv2.resize(m.astype(np.float32), (max(1, round(m.shape[1] * s)), max(1, round(m.shape[0] * s))), interpolation=cv2.INTER_AREA) > 0.5).astype(np.uint8)
    m = np.pad(m, 1)
    d = trace_mask(m.astype(bool)); assert path_is_valid(d), key
    letters.append({'ch': L['ch'], 'lc': bool(L.get('lc')), 'w': int(m.shape[1]), 'h': int(m.shape[0]), 'd': d})
src = call('POST', 'sources', form={'title': title, 'kind': 'Street photograph', 'place': place, 'fromUncut': uncut})['source']
got = call('POST', 'letters', {'src': src['id'], 'letters': letters})['letters']
tok = {key: g['id'].split('_')[0] + g['id'].rsplit('_', 1)[1] for key, g in zip(order, got)}
seq = re.sub(r'[^ ./]+', lambda m: tok.get(m.group(0), '_'), seq_words)
call('PATCH', f"sources/{src['id']}", {'seq': seq})
p = 'scripts/letter-review/letter-boxes.json'; boxes = json.load(open(p))
for key, g in zip(order, got):
    x, y, w, h = byk[key]['_box']; boxes[g['id']] = [meta['file'], [round(x * k, 1), round(y * k, 1), round(w * k, 1), round(h * k, 1)], g['ch']]
json.dump(boxes, open(p, 'w'), ensure_ascii=False)
st = json.load(open('scripts/.import-state.json')); b = st['http://localhost:8787']
b['sources'][meta['file']] = src['id']; b['uncut'].pop(meta['file'], None)
json.dump(st, open('scripts/.import-state.json', 'w'), indent=2)
json.dump({'src': src['id'], 'n': src['n'], 'seq': seq, 'letters': letters}, open(f'{D}/{name}_done.json', 'w'))
print(src['n'], src['id'], seq)
