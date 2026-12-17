# Merge per-sheet verdicts into scripts/letter-review/verdicts.json, write a backup of every "remove" letter,
# and draw a contact sheet of the removals (grouped by reason).
# Usage: python merge.py <cache-dir>
import json, sys, os, glob, collections
from PIL import Image, ImageDraw, ImageFont
sys.path.insert(0, os.path.dirname(__file__))
D = sys.argv[1]
HERE = os.path.dirname(os.path.abspath(__file__))
index = json.load(open(f'{D}/sheets/index.json'))
arch = {l['id']: l for l in json.load(open(f'{D}/archive.json'))['letters']}
verdicts = {i: {'verdict': 'keep'} for i in arch}
missing = [n for n in index if not os.path.exists(f'{D}/verdicts/sheet_{int(n):02d}.json')]
assert not missing, f'missing verdict files: {missing}'
for n, ids in index.items():
    v = json.load(open(f'{D}/verdicts/sheet_{int(n):02d}.json'))
    for cell, (reason, note) in v.items():
        lid = ids[int(cell) - 1]
        verdicts[lid] = {'verdict': 'remove', 'reason': reason, 'note': note, 'sheet': int(n), 'cell': int(cell)}
for lid, o in json.load(open(f'{HERE}/overrides.json')).items():
    verdicts[lid] = {**o, 'override': True}
json.dump(verdicts, open(f'{HERE}/verdicts.json', 'w'), ensure_ascii=False, indent=1)
rm = [i for i, v in verdicts.items() if v['verdict'] == 'remove']
backup = []
for i in rm:
    l = arch[i]
    backup.append({**{k: l[k] for k in ('id', 'ch', 'lc', 'src', 'w', 'h')}, 'reason': verdicts[i]['reason'],
                   'svg': open(f'{D}/svg/{i}.svg').read()})
json.dump(backup, open(f'{HERE}/removed-backup.json', 'w'), ensure_ascii=False, indent=1)
print('remove', len(rm), 'of', len(arch), collections.Counter(verdicts[i]['reason'] for i in rm))

# Contact sheet of removals, ordered by reason, many per page.
from sheets_render import render  # noqa
CELL, COLS = 110, 16
rm.sort(key=lambda i: (verdicts[i]['reason'], arch[i]['ch']))
font = ImageFont.truetype('/System/Library/Fonts/Menlo.ttc', 11)
big = ImageFont.truetype('/System/Library/Fonts/Menlo.ttc', 16)
rows_per = 12
os.makedirs(f'{D}/removed', exist_ok=True)
for p in range(0, len(rm), COLS * rows_per):
    chunk = rm[p:p + COLS * rows_per]
    img = Image.new('RGB', (CELL * COLS, CELL * ((len(chunk) + COLS - 1) // COLS)), 'white')
    dr = ImageDraw.Draw(img)
    for j, i in enumerate(chunk):
        cx, cy = (j % COLS) * CELL, (j // COLS) * CELL
        m = render(open(f'{D}/svg/{i}.svg').read(), 78)
        img.paste((0, 0, 0), (cx + (CELL - m.width) // 2, cy + 26 + (78 - m.height) // 2), m)
        dr.rectangle([cx, cy, cx + CELL - 1, cy + CELL - 1], outline=(200, 200, 200))
        dr.text((cx + 3, cy + 2), verdicts[i]['reason'][:9], fill=(160, 40, 40), font=font)
        ch = arch[i]['ch'].lower() if arch[i]['lc'] else arch[i]['ch']
        dr.text((cx + CELL - 16, cy + 1), ch, fill=(31, 63, 191), font=big)
    img.save(f'{D}/removed/removed_{p // (COLS * rows_per) + 1:02d}.png')
print('removed sheets in', f'{D}/removed')
