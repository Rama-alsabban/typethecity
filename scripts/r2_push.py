# Copy every object in the local R2 bucket (wrangler dev --persist-to STATE) to the real Cloudflare
# R2 bucket, keeping each object's content type and cache header. Resumable: keys already sent are
# listed in scripts/.r2-pushed.txt and skipped. The archive index goes last, so the live site never
# names a letter or photo that is not uploaded yet.
# Needs `npx wrangler login` first. Usage: python scripts/r2_push.py [STATE] [--dry]
import json, os, sqlite3, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
args = [a for a in sys.argv[1:] if not a.startswith('--')]
STATE = ROOT / (args[0] if args else '.wrangler/qa-state')
DRY = '--dry' in sys.argv
BUCKET = 'typelab-images'
DONE = ROOT / 'scripts' / '.r2-pushed.txt'
R2 = STATE / 'v3' / 'r2'
db_file = next(p for p in (R2 / 'miniflare-R2BucketObject').glob('*.sqlite') if p.name != 'metadata.sqlite')
rows = sqlite3.connect(f'file:{db_file}?mode=ro', uri=True).execute(
    'select key, blob_id, size, http_metadata from _mf_objects').fetchall()
done = set(DONE.read_text().split('\n')) if DONE.exists() else set()
todo = [r for r in rows if r[0] not in done]
todo.sort(key=lambda r: r[0].startswith('index/'))           # the index last
print(f'{len(rows)} objects, {len(todo)} to send, {sum(r[2] for r in todo) / 1e6:.0f} MB')
if DRY: sys.exit()

env = dict(os.environ, PATH=f"{ROOT / '.tools/node/bin'}:{os.environ['PATH']}")
tmp = Path(tempfile.mkdtemp())


def put(row):
    key, blob, _, meta = row
    meta = json.loads(meta or '{}')
    f = tmp / blob
    f.write_bytes((R2 / BUCKET / 'blobs' / blob).read_bytes())
    cmd = ['npx', 'wrangler', 'r2', 'object', 'put', f'{BUCKET}/{key}', '--file', str(f), '--remote']
    if meta.get('contentType'): cmd += ['--content-type', meta['contentType']]
    if meta.get('cacheControl'): cmd += ['--cache-control', meta['cacheControl']]
    r = subprocess.run(cmd, cwd=ROOT, env=env, capture_output=True, text=True)
    f.unlink()
    return key, r.returncode == 0, (r.stderr or r.stdout)[-300:]


def run(batch, workers):
    failed = []
    with ThreadPoolExecutor(workers) as ex, DONE.open('a') as log:
        for i, (key, ok, err) in enumerate(ex.map(put, batch), 1):
            if ok: log.write(key + '\n'); log.flush()
            else: failed.append(key); print('FAIL', key, err.strip().splitlines()[-1:] if err else '')
            if i % 100 == 0: print(f'{i}/{len(batch)}', flush=True)
    return failed


body = [r for r in todo if not r[0].startswith('index/')]
failed = run(body, 8)
if failed:
    print(f'{len(failed)} failed; the index was not sent. Run again to retry.'); sys.exit(1)
failed = run([r for r in todo if r[0].startswith('index/')], 2)
print('done' if not failed else f'{len(failed)} index files failed; run again')
