# Each source's letters in the order they are read in the photo, stored on the source as `seq`
# (PATCH /api/sources/:id). Lines split by '/', words by ' ', letters by '.'; a letter is its id
# without the source ('Au3'), '_' a letter of the sign that was never cut (shown as a gap).
#
# Order comes from the recognizer: each candidate keeps the OCR line it was read from, and the
# candidates of one line come in reading order. Letters are matched to candidates through
# scripts/letter-review/letter-boxes.json (letter id -> original file + box). Hand-cut sources
# have their order written below. Letters with no known place are left out of `seq`; the source
# page sets them after it.
#
#   python3 scripts/reading-order.py [--dry-run] [source-id ...]
#   BASE=https://<worker> ADMIN_TOKEN=... python3 scripts/reading-order.py
import glob, json, os, re, sys, unicodedata, urllib.request, urllib.parse
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BASE = os.environ.get('BASE', 'http://localhost:8787')
TOKEN = os.environ.get('ADMIN_TOKEN') or re.search(r'ADMIN_TOKEN=(.*)', (ROOT / '.dev.vars').read_text()).group(1).strip().strip('"')
DRY = '--dry-run' in sys.argv
ONLY = [a for a in sys.argv[1:] if not a.startswith('--')]

# Cut by hand, so no recognizer lines: the sign as read, top to bottom.
BY_HAND = {
    'casa-mila': 'Lu1.Al1 Pu1.El1.Dl1.Rl1.El2.Rl2.Al2/Cu1.Al3.Sl1.Al4 Mu1.Il1.Ll1.Al5',
    'gaud': 'Cu1.Au1.Su1.Au2 Bu1.Au3.Tu1.Lu1.Lu2.Ou1/Gu1.Au4.Uu1.Du1.Iu1',
    # Galería Maxó / Barcelona / LEON / (P)ERICOLO / (D)I MORTE: the sign's own cuts, uncut letters as gaps
    'galeria-maxo': 'Gu2._.Ll1._._.Íl1._ Mu3._.Xl1.Ól1/Ll2/Lu2.Eu3.Ou4.Nu2/Ru1.Iu1.Cu1.Ou1.Lu1.Ou2/Iu2 Mu2.Ou3.Ru2.Tu1.Eu2',
}


def base(c):
    return unicodedata.normalize('NFD', c.upper())[0]


def token(lid):
    head, _, n = lid.rpartition('_')
    return head.split('_')[0] + n


def occurrences(cands):
    """Split one photo's candidates (in recognizer order) into single OCR lines: positions in the
    line text only move forward, and a big jump in space starts a new line."""
    occ, cur = [], None
    for c in cands:
        text = c.get('line_text') or ''
        x, y, w, h = c['bbox_original']
        cx, cy = x + w / 2, y + h / 2
        pos = None
        if cur and cur['text'] == text and abs(cx - cur['cx']) + abs(cy - cur['cy']) < 4 * max(h, cur['h']):
            pos = next((i for i in range(cur['pos'] + 1, len(text)) if base(text[i]) == base(c['raw'])), None)
        if pos is None:
            cur = {'text': text, 'at': {}, 'pos': -1, 'cx': cx, 'cy': cy, 'h': h, 'boxes': []}
            occ.append(cur)
            pos = next((i for i in range(len(text)) if base(text[i]) == base(c['raw'])), None)
            if pos is None:   # raw not in the text: keep it at the end of its own line
                cur['text'] = text = text + c['raw']; pos = len(text) - 1
        cur.update(pos=pos, cx=cx, cy=cy, h=h)
        cur['at'][pos] = c
        cur['boxes'].append((x, y, w, h))
        c['_occ'] = cur
    return occ


def line_tokens(o, mine):
    """mine: line position -> letter token. Inner letters never cut become '_'; the line is
    trimmed to its first and last cut letter."""
    ps = sorted(mine)
    words, w = [], []
    for i in range(ps[0], ps[-1] + 1):
        ch = o['text'][i]
        if ch.isspace():
            if w: words.append(w); w = []
        elif i in mine: w.append(mine[i])
        elif ch.isalnum(): w.append('_')
    if w: words.append(w)
    return ' '.join('.'.join(w) for w in words)


def main():
    archive = json.load(urllib.request.urlopen(f'{BASE}/api/archive'))
    boxes = json.loads((ROOT / 'scripts/letter-review/letter-boxes.json').read_text())

    by_file = {}
    for f in sorted(glob.glob(str(ROOT / 'recognize-letter/output*/*/candidates.json'))):
        d = json.loads(Path(f).read_text())
        cs = d['candidates'] if isinstance(d, dict) else d
        for c in cs:
            if c.get('bbox_original'): by_file.setdefault((f, c['source']), []).append(c)
    flat = json.loads((ROOT / 'recognize-letter/output/candidates.json').read_text())
    for c in flat: by_file.setdefault(('flat', c['source']), []).append(c)
    for cs in by_file.values(): occurrences(cs)
    per_source_file = {}
    for (f, src), cs in by_file.items(): per_source_file.setdefault(src, []).extend(cs)

    def find(lid):
        f, b, _ = boxes[lid]
        best = min(per_source_file.get(f, []), default=None,
                   key=lambda c: sum(abs(p - q) for p, q in zip(c['bbox_original'], b)))
        if best and sum(abs(p - q) for p, q in zip(best['bbox_original'], b)) < 2: return best
        return None

    letters = {}
    for l in archive['letters']: letters.setdefault(l['src'], []).append(l)
    out = {}
    for s in archive['sources']:
        sid = s['id']
        if ONLY and sid not in ONLY: continue
        if sid in BY_HAND: out[sid] = BY_HAND[sid]; continue
        lines = {}   # occurrence id -> (occ, {pos: token})
        for l in letters.get(sid, []):
            if l['id'] not in boxes: continue
            c = find(l['id'])
            if not c: continue
            o = c['_occ']
            pos = next(p for p, x in o['at'].items() if x is c)
            lines.setdefault(id(o), (o, {}))[1].setdefault(pos, token(l['id']))
        if not lines: continue
        # top to bottom; lines whose middles sit within half a letter of each other share a row, left to right
        geo = []
        for o, mine in lines.values():
            xs = [b[0] for b in o['boxes']]; ys = [b[1] + b[3] / 2 for b in o['boxes']]
            hs = sorted(b[3] for b in o['boxes'])
            geo.append((sum(ys) / len(ys), min(xs), hs[len(hs) // 2], o, mine))
        geo.sort(key=lambda g: g[0])
        rows = []
        for g in geo:
            if rows and abs(g[0] - rows[-1][0][0]) < 0.5 * max(g[2], rows[-1][0][2]): rows[-1].append(g)
            else: rows.append([g])
        ordered = [g for r in rows for g in sorted(r, key=lambda g: g[1])]
        out[sid] = '/'.join(line_tokens(g[3], g[4]) for g in ordered)

    n_letters = 0
    for sid, seq in out.items():
        n_letters += sum(1 for t in re.split(r'[/ .]', seq) if t != '_')
        if DRY:
            print(f'{sid:28} {seq[:160]}')
            continue
        req = urllib.request.Request(f'{BASE}/api/sources/{urllib.parse.quote(sid)}', method='PATCH',
                                     data=json.dumps({'seq': seq}).encode(),
                                     headers={'authorization': f'Bearer {TOKEN}', 'content-type': 'application/json'})
        urllib.request.urlopen(req).read()
    total = sum(len(v) for k, v in letters.items() if not ONLY or k in ONLY)
    print(f'{len(out)} sources, {n_letters} of {total} letters placed in reading order' + (' (dry run)' if DRY else ''))


main()
