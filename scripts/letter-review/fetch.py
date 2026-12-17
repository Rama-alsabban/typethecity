# Fetch the archive index and every letter SVG from the local dev server into a cache dir.
import json, os, sys, urllib.request, urllib.parse
from concurrent.futures import ThreadPoolExecutor
BASE = os.environ.get('BASE', 'http://localhost:8787')
out = sys.argv[1]
os.makedirs(f'{out}/svg', exist_ok=True)
arch = json.load(urllib.request.urlopen(f'{BASE}/api/archive'))
json.dump(arch, open(f'{out}/archive.json', 'w'))
def get(l):
    p = f"{out}/svg/{l['id']}.svg"
    if not os.path.exists(p):
        open(p, 'wb').write(urllib.request.urlopen(f"{BASE}/img/letters/{urllib.parse.quote(l["id"])}.svg").read())
with ThreadPoolExecutor(16) as ex: list(ex.map(get, arch['letters']))
print(len(arch['letters']), 'letters cached')
