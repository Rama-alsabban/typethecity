# Delete every letter listed in removed-backup.json from the archive (local dev server by default).
# Refuses to run unless each entry carries its SVG. Restore: POST /api/letters {src, letters:[{ch,lc,w,h,d}]}
# (restored letters get new ids). Usage: ADMIN_TOKEN=... python delete.py
import json, os, re, urllib.request, urllib.parse
BASE = os.environ.get('BASE', 'http://localhost:8787')
TOKEN = os.environ['ADMIN_TOKEN']
HERE = os.path.dirname(os.path.abspath(__file__))
backup = json.load(open(f'{HERE}/removed-backup.json'))
assert all(re.search(r' d="[^"]+"', b['svg']) for b in backup), 'backup incomplete'
before = len(json.load(urllib.request.urlopen(f'{BASE}/api/archive'))['letters'])
failed = []
for b in backup:
    req = urllib.request.Request(f"{BASE}/api/letters/{urllib.parse.quote(b['id'])}", method='DELETE',
                                 headers={'Authorization': f'Bearer {TOKEN}'})
    try:
        urllib.request.urlopen(req).read()
    except Exception as e:
        failed.append((b['id'], str(e)))
after = len(json.load(urllib.request.urlopen(f'{BASE}/api/archive'))['letters'])
print(f'before {before}  after {after}  dropped {before - after}  requested {len(backup)}  failed {len(failed)}')
for f in failed[:20]: print('  ', *f)
