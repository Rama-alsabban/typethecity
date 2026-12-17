# Import letters cut by the Apple Vision + SAM 2 recognizer (recognize-letter/output-vision-sam) for
# chosen photos. Only trusted letters (both engines agree, clean cut, h >= 60 px) are added.
# A photo that is already a source gets the letters; a photo still "uncut" becomes a source first,
# then leaves the uncut list. Progress goes to scripts/.import-state.json like import-candidates.mjs.
# Usage: ADMIN_TOKEN=... [ONLY=id,id] python import-vision-sam.py FILE [FILE ...]   (BASE defaults to the local server)
# ONLY: hand-checked candidate ids; when given, these are imported even if not marked trusted.
import io, json, os, re, sys, urllib.request, uuid
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'recognize-letter'))
from recognize_letter.loader import load_image  # noqa: E402
from PIL import Image  # noqa: E402

BASE = os.environ.get('BASE', 'http://localhost:8787')
TOKEN = os.environ['ADMIN_TOKEN']
OUT = ROOT / 'recognize-letter' / 'output-vision-sam'
STATE = ROOT / 'scripts' / '.import-state.json'
ONLY = set(filter(None, os.environ.get('ONLY', '').split(',')))
PATH_RE = re.compile(r'^[MLQCZmlqcz0-9 .,\-]+$')


def call(method, path, body=None, form=None):
    headers = {'Authorization': f'Bearer {TOKEN}'}
    data = None
    if form is not None:
        boundary = uuid.uuid4().hex
        parts = []
        for k, v in form.items():
            if isinstance(v, bytes):
                parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"; filename="photo.jpg"\r\nContent-Type: image/jpeg\r\n\r\n'.encode() + v + b'\r\n')
            else:
                parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode())
        data = b''.join(parts) + f'--{boundary}--\r\n'.encode()
        headers['Content-Type'] = f'multipart/form-data; boundary={boundary}'
    elif body is not None:
        data = json.dumps(body).encode()
        headers['Content-Type'] = 'application/json'
    req = urllib.request.Request(f'{BASE}/api/{path}', data=data, method=method, headers=headers)
    return json.load(urllib.request.urlopen(req))


def title_of(cands):
    lines = Counter(c['line_text'] for c in cands)
    words = lambda t: len(re.findall(r'[^\W\d_]', t))
    best = sorted(lines.items(), key=lambda kv: (words(kv[0]) >= 3, kv[1]), reverse=True)
    t = re.sub(r'\s+', ' ', re.sub(r"[^\w &'·.-]+", ' ', best[0][0])).strip() if best else ''
    return t[:48] if words(t) >= 3 else 'Untitled'


def main():
    state = json.loads(STATE.read_text())
    st = state.setdefault(BASE, {'sources': {}, 'uncut': {}})
    st.setdefault('vision_sam', {})
    for file in sys.argv[1:]:
        if st['vision_sam'].get(file):
            print(f'{file}: already imported'); continue
        f = OUT / Path(file).stem / 'candidates.json'
        if not f.exists():
            print(f'{file}: no recognizer output'); continue
        cands = [c for c in json.loads(f.read_text())['candidates']
                 if (c['id'] in ONLY if ONLY else not c['low_confidence'] and c['h'] >= 60) and c['w'] >= 10 and PATH_RE.match(c['d']) and len(c['d']) < 400_000]
        if not cands:
            print(f'{file}: no trusted letters'); st['vision_sam'][file] = 'none'; continue
        src = st['sources'].get(file)
        if not src:
            rgb, _, _ = load_image(ROOT / 'data' / 'images' / file, 2400)
            buf = io.BytesIO(); Image.fromarray(rgb).save(buf, 'JPEG', quality=88)
            title = title_of(cands)
            src = call('POST', 'sources', form={'title': title, 'kind': 'Street photograph', 'place': 'Barcelona', 'photo': buf.getvalue()})['source']['id']
            st['sources'][file] = src
            if st['uncut'].get(file):
                try: call('DELETE', f"uncut/{st['uncut'][file]}")
                except Exception as e: print(f'  uncut entry not removed: {e}')
                del st['uncut'][file]
        letters = [{k: c[k] for k in ('ch', 'lc', 'w', 'h', 'd')} for c in cands]
        added = sum(len(call('POST', 'letters', {'src': src, 'letters': letters[i:i + 100]})['letters']) for i in range(0, len(letters), 100))
        st['vision_sam'][file] = src
        STATE.write_text(json.dumps(state, indent=2))
        print(f'{file}: +{added} letters → {src}: {"".join(c["ch"].lower() if c["lc"] else c["ch"] for c in cands)}')
    STATE.write_text(json.dumps(state, indent=2))


if __name__ == '__main__':
    main()
