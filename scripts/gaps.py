# Fill a photo's gaps with the letters actually painted there: never invented (CLAUDE.md rule 1).
# A gap is a "_" in a source's reading (seq): a letter of the sign that was not cut. For each word with
# gaps, the word's region is found from its cut neighbours (letter-boxes.json, original-photo px), read
# with Apple Vision (per-character boxes, no language correction), the missing letters' boxes taken
# from that reading, and each letter cut with SAM 2 from the full-size original. Nothing is filed
# without a look: `propose` writes a review sheet; `commit` files only the ones named.
#
#   recognize-letter/.venv/bin/python -I scripts/gaps.py propose N [N ...]   -> scratch/gaps/<n>.png + .json
#   recognize-letter/.venv/bin/python -I scripts/gaps.py commit N keys        -> keys like 0,2,5 or all
import json, re, sys, uuid, urllib.request
from pathlib import Path
import numpy as np, cv2
from PIL import Image, ImageDraw, ImageFont, ImageOps
import pillow_heif; pillow_heif.register_heif_opener()

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'recognize-letter'))
OUT = Path('/private/tmp/claude-501/s/916800174647/scratchpad/gaps')
OUT.mkdir(parents=True, exist_ok=True)
BOXES = ROOT / 'scripts/letter-review/letter-boxes.json'
BASE = 'http://localhost:8787'
TOKEN = re.search(r'ADMIN_TOKEN=(.*)', (ROOT / '.dev.vars').read_text()).group(1).strip().strip('"')
CHAR_OK = re.compile(r'^[A-Z0-9ÑÇÀÁÈÉÍÏÒÓÚÜ]$')


def call(method, path, body=None):
    h = {'authorization': f'Bearer {TOKEN}', 'content-type': 'application/json'}
    data = json.dumps(body).encode() if body is not None else None
    return json.load(urllib.request.urlopen(urllib.request.Request(f'{BASE}/api/{path}', data=data, method=method, headers=h)))


def archive():
    return json.load(urllib.request.urlopen(f'{BASE}/api/archive'))


def tok_of(lid):
    return lid.split('_')[0] + lid[lid.rfind('_') + 1:]


def parse(seq):
    """lines -> words -> tokens ('_' for a gap), with a flat index per token."""
    out, i = [], 0
    for li, line in enumerate(seq.split('/')):
        for wi, w in enumerate(line.split(' ')):
            toks = w.split('.')
            out.append({'line': li, 'word': wi, 'toks': toks, 'start': i})
            i += len(toks)
    return out


def norm(c):
    return c.upper()


_SAM = None
def get_sam():
    global _SAM
    if _SAM is None:
        from recognize_letter.sam import SamRefiner
        _SAM = SamRefiner()
    return _SAM


def svg_mask(lid, w, h):
    """A cut letter's own shape, drawn at w x h (even-odd fill: holes stay holes)."""
    svg = urllib.request.urlopen(f'{BASE}/img/letters/{urllib.request.quote(lid)}.svg').read().decode()
    vw, vh = [float(v) for v in re.search(r'viewBox="0 0 ([\d.]+) ([\d.]+)"', svg).groups()]
    d = re.search(r' d="([^"]+)"', svg).group(1)
    sx, sy = w / vw, h / vh
    out = np.zeros((h, w), bool)
    for sub in re.findall(r'M[^M]+', d):
        nums = [float(v) for v in re.findall(r'-?[\d.]+', sub)]
        cmds = re.findall(r'[MLCZ]', sub)
        pts, i, cur = [], 0, None
        for cmd in cmds:
            if cmd in 'ML':
                cur = (nums[i], nums[i + 1]); i += 2; pts.append(cur)
            elif cmd == 'C':
                p1, p2, p3 = (nums[i], nums[i + 1]), (nums[i + 2], nums[i + 3]), (nums[i + 4], nums[i + 5]); i += 6
                for t in np.linspace(0.1, 1, 8):
                    u = 1 - t
                    pts.append((u**3 * cur[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t**3 * p3[0],
                                u**3 * cur[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t**3 * p3[1]))
                cur = p3
        if len(pts) > 2:
            img = Image.new('1', (w, h), 0)
            ImageDraw.Draw(img).polygon([(x * sx, y * sy) for x, y in pts], fill=1)
            out ^= np.asarray(img, bool)
    return out


def ink_model(rgb, toks, by_tok, boxes):
    """The sign's ink and ground colours (Lab), from the cut neighbours' own shapes."""
    inks, grounds = [], []
    for t in toks:
        l = by_tok.get(t) if t != '_' else None
        if not l or l['id'] not in boxes: continue
        x, y, w, h = [int(round(v)) for v in boxes[l['id']][1]]
        if w < 4 or h < 4: continue
        try: m = svg_mask(l['id'], w, h)
        except Exception: continue
        sub = rgb[y:y + h, x:x + w]
        if sub.shape[:2] != m.shape: continue
        lab = cv2.cvtColor(np.ascontiguousarray(sub), cv2.COLOR_RGB2LAB).reshape(-1, 3).astype(np.float32)
        mm = m.reshape(-1)
        er = cv2.erode(m.astype(np.uint8), np.ones((3, 3), np.uint8)).reshape(-1).astype(bool)
        di = cv2.dilate(m.astype(np.uint8), np.ones((5, 5), np.uint8)).reshape(-1).astype(bool)
        if er.sum() > 10: inks.append(np.median(lab[er], axis=0))
        if (~di).sum() > 10: grounds.append(np.median(lab[~di], axis=0))
    if not inks or not grounds: return None
    return [np.median(inks, axis=0).tolist(), np.median(grounds, axis=0).tolist()]


def slot(toks, i, by_tok, boxes):
    """Where the i-th letter of a word stands: between its cut neighbours, in original-photo px."""
    kb = {k: boxes[by_tok[t]['id']][1] for k, t in enumerate(toks) if t != '_' and by_tok.get(t) and by_tok[t]['id'] in boxes}
    if not kb: return None
    ks = sorted(kb)
    ws = [kb[k][2] for k in ks]; hs = [kb[k][3] for k in ks]
    lw, lh = float(np.median(ws)), float(np.median(hs))
    gaps = [kb[b][0] - (kb[a][0] + kb[a][2]) for a, b in zip(ks, ks[1:]) if b == a + 1]
    sp = float(np.median(gaps)) if gaps else 0.12 * lh
    left = max([k for k in ks if k < i], default=None); right = min([k for k in ks if k > i], default=None)
    if left is not None and right is not None:
        L, R = kb[left], kb[right]; g = right - left - 1
        span = R[0] - (L[0] + L[2]); sw = (span - (g + 1) * sp) / g
        if sw < lw * 0.18: return 'crowded'   # the cut neighbours don't leave room: the reading is off here
        x0 = L[0] + L[2] + sp + (i - left - 1) * (sw + sp)
        f = (i - left) / (right - left)
        cy = (L[1] + L[3] / 2) * (1 - f) + (R[1] + R[3] / 2) * f
        hh = max(L[3], R[3])
    elif left is not None:
        L = kb[left]; sw = lw
        x0 = L[0] + L[2] + sp + (i - left - 1) * (sw + sp); cy = L[1] + L[3] / 2; hh = max(L[3], lh)
    else:
        R = kb[right]; sw = lw
        x0 = R[0] - (right - i) * (sw + sp); cy = R[1] + R[3] / 2; hh = max(R[3], lh)
    hh *= 1.15
    return [float(x0), float(cy - hh / 2), float(x0 + sw), float(cy + hh / 2)]


def propose(n):
    a = archive()
    s = next(x for x in a['sources'] if x['n'] == str(n))
    if not s.get('seq') or '_' not in re.split(r'[ ./]', s['seq']):
        print(n, 'no gaps'); return
    boxes = json.loads(BOXES.read_text())
    by_tok = {tok_of(l['id']): l for l in a['letters'] if l['src'] == s['id']}
    words = parse(s['seq'])
    files = {boxes[l['id']][0] for l in by_tok.values() if l['id'] in boxes}
    if len(files) != 1:
        print(n, 'original photo unknown or mixed:', files); return
    file = files.pop()
    with Image.open(ROOT / 'data/images' / file) as im:
        rgb = np.asarray(ImageOps.exif_transpose(im).convert('RGB'))
    H, W = rgb.shape[:2]
    from recognize_letter.vision import run_vision
    props = []
    for w in words:
        if '_' not in w['toks']:
            continue
        known = [(k, by_tok.get(t)) for k, t in enumerate(w['toks']) if t != '_' and by_tok.get(t) and by_tok[t]['id'] in boxes]
        if not known:
            continue
        bs = [boxes[l['id']][1] for _, l in known]
        hh = float(np.median([b[3] for b in bs]))
        x0 = min(b[0] for b in bs); x1 = max(b[0] + b[2] for b in bs)
        y0 = min(b[1] for b in bs); y1 = max(b[1] + b[3] for b in bs)
        # room for the missing letters before, between and after the cut ones
        nmiss = w['toks'].count('_')
        x0 -= hh * 1.0 * (known[0][0] + 0.5); x1 += hh * 1.0 * (len(w['toks']) - 1 - known[-1][0] + 0.5)
        pad = hh * 0.6
        cx0, cy0, cx1, cy1 = int(max(0, x0 - pad)), int(max(0, y0 - pad)), int(min(W, x1 + pad)), int(min(H, y1 + pad))
        crop = np.ascontiguousarray(rgb[cy0:cy1, cx0:cx1])
        if crop.size == 0:
            continue
        # upscale small words so Vision can read them
        k = max(1.0, 64 / hh)
        big = cv2.resize(crop, None, fx=k, fy=k, interpolation=cv2.INTER_CUBIC) if k > 1 else crop
        lines = run_vision(big, min_text_height=0.05)
        want = [norm(by_tok[t]['ch']) if t != '_' else None for t in w['toks']]
        best = None
        for L in lines:
            chars = [c for c in L.chars if c.ch.strip() and c.quad is not None]
            txt = [norm(c.ch) for c in chars]
            # slide the word over the reading; score by known letters that agree
            for off in range(-len(want) + 1, len(txt)):
                sc = sum(1 for i, ch in enumerate(want) if ch and 0 <= off + i < len(txt) and txt[off + i] == ch)
                cover = sum(1 for i, ch in enumerate(want) if ch is None and 0 <= off + i < len(txt))
                if cover and (not best or (sc, cover) > best[0]):
                    best = ((sc, cover), chars, off, L.text)
        nknown = sum(1 for c in want if c)
        if not best or best[0][0] < max(1, (nknown + 1) // 2):
            for i, t in enumerate(w['toks']):
                if t == '_':
                    props.append({'pos': w['start'] + i, 'word': ''.join(c or '_' for c in want), 'ch': None, 'why': 'not read'})
            continue
        _, chars, off, text = best
        for i, t in enumerate(w['toks']):
            if t != '_':
                continue
            j = off + i
            if not (0 <= j < len(chars)):
                props.append({'pos': w['start'] + i, 'word': ''.join(c or '_' for c in want), 'ch': None, 'why': 'outside reading'}); continue
            c = chars[j]
            # where it stands: between its cut neighbours (Vision reads the letter; its boxes are too loose)
            box = slot(w['toks'], i, by_tok, boxes)
            if box is None or box == 'crowded':
                props.append({'pos': w['start'] + i, 'word': ''.join(c or '_' for c in want), 'ch': norm(c.ch), 'read': text, 'why': 'no room' if box else 'no neighbours'}); continue
            props.append({'pos': w['start'] + i, 'word': ''.join(c or '_' for c in want), 'read': text, 'ch': norm(c.ch), 'lc': c.ch.islower() and c.ch.upper() != c.ch,
                          'box': box, 'hh': hh, 'ink': ink_model(rgb, w['toks'], by_tok, boxes)})
    # cut each by the ink of its own sign: pixels nearer the neighbours' ink colour than their ground
    for p in props:
        if not p.get('box') or not p.get('ink'):
            continue
        bx0, by0, bx1, by1 = p['box']
        ink, ground = np.array(p['ink'][0]), np.array(p['ink'][1])
        m = 0.3 * (by1 - by0)
        c0, r0, c1, r1 = int(max(0, bx0 - m)), int(max(0, by0 - m)), int(min(W, bx1 + m)), int(min(H, by1 + m))
        lab = cv2.cvtColor(np.ascontiguousarray(rgb[r0:r1, c0:c1]), cv2.COLOR_RGB2LAB).astype(np.float32)
        di = np.linalg.norm(lab - ink, axis=2); dg = np.linalg.norm(lab - ground, axis=2)
        mm = (di < dg).astype(np.uint8)
        r = max(1, int(round((by1 - by0) / 60)))
        mm = cv2.morphologyEx(mm, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1)))
        # keep the pieces whose middle stands in the slot (not the neighbours spilling in)
        nlab, labs, st, cen = cv2.connectedComponentsWithStats(mm)
        sx0, sy0, sx1, sy1 = bx0 - c0, by0 - r0, bx1 - c0, by1 - r0
        keep = [i for i in range(1, nlab) if sx0 <= cen[i][0] <= sx1 and sy0 - m * 0.5 <= cen[i][1] <= sy1 + m * 0.5 and st[i, 4] >= 0.002 * (sx1 - sx0) * (sy1 - sy0)]
        mm = np.isin(labs, keep) if keep else np.zeros_like(mm, bool)
        area = sum(st[i, 4] for i in keep)
        big = max((st[i, 4] for i in keep), default=0)
        if not keep or len(keep) > 3 or big < 0.6 * area:
            # textured or worn paint: ask SAM 2 for the letter in its slot, prompted on its inkiest spot
            sam = get_sam()
            crop = np.ascontiguousarray(rgb[r0:r1, c0:c1])
            prompt = (di - dg) * ((np.arange(di.shape[1])[None, :] >= sx0) & (np.arange(di.shape[1])[None, :] <= sx1)
                                  & (np.arange(di.shape[0])[:, None] >= sy0) & (np.arange(di.shape[0])[:, None] <= sy1))
            py, px = np.unravel_index(int(np.argmin(np.where(prompt != 0, prompt, 1e9))), prompt.shape)
            with sam.torch.inference_mode():
                sam.predictor.set_image(crop)
                res, sc, _ = sam.predictor.predict(point_coords=np.array([[px, py]], float), point_labels=np.array([1]),
                                                   box=np.array([sx0, sy0, sx1, sy1]), multimask_output=True)
            best = None
            for cand, ss in zip(res, sc):
                cand = cand > 0.5
                fill = cand[int(sy0):int(sy1), int(sx0):int(sx1)].mean() if cand.any() else 0
                score = ss - (1 if fill > 0.8 or fill < 0.04 else 0)
                if best is None or score > best[0]: best = (score, cand)
            mm = best[1]
            sl = np.zeros_like(mm); sl[int(max(0, sy0 - m * .3)):int(sy1 + m * .3), int(max(0, sx0 - m * .15)):int(sx1 + m * .15)] = True
            mm &= sl
            p['by'] = 'sam'
        if not mm.any():
            p['why'] = 'no ink'; continue
        ys, xs = np.nonzero(mm)
        p['mask'] = f'{n}_{p["pos"]}.npy'
        np.save(OUT / p['mask'], mm[ys.min():ys.max() + 1, xs.min():xs.max() + 1])
        p['cut'] = [int(c0 + xs.min()), int(r0 + ys.min()), int(xs.max() - xs.min() + 1), int(ys.max() - ys.min() + 1)]
        p['crop'] = [c0, r0, c1, r1]
        p.pop('ink', None)
    json.dump({'n': n, 'id': s['id'], 'file': file, 'props': props}, open(OUT / f'{n}.json', 'w'), ensure_ascii=False, indent=1)
    sheet(n, rgb, props)
    print(n, s['title'], '·', len(props), 'gaps ·', sum(1 for p in props if p.get('mask')), 'cut')


def sheet(n, rgb, props):
    """One row per gap: the photo around it | the cut, black on white | key, letter, word."""
    rows = []
    try: font = ImageFont.truetype('/System/Library/Fonts/Menlo.ttc', 18)
    except Exception: font = ImageFont.load_default()
    for k, p in enumerate(props):
        row = Image.new('RGB', (760, 170), 'white')
        d = ImageDraw.Draw(row)
        if p.get('crop'):
            c0, r0, c1, r1 = p['crop']
            ph = Image.fromarray(rgb[r0:r1, c0:c1]); ph.thumbnail((300, 160)); row.paste(ph, (5, 5))
            m = np.load(OUT / p['mask'])
            mi = Image.fromarray(((~m) * 255).astype(np.uint8)).convert('RGB'); mi.thumbnail((260, 160)); row.paste(mi, (315, 5))
        d.text((585, 10), f'#{k}', fill='black', font=font)
        d.text((585, 40), f"{(p.get('ch') or '?').lower() if p.get('lc') else (p.get('ch') or '?')}", fill='red', font=ImageFont.truetype('/System/Library/Fonts/Menlo.ttc', 48) if p.get('ch') else font)
        d.text((585, 105), p['word'][:16], fill='black', font=font)
        d.text((585, 130), ((p.get('why') or p.get('read') or '') + (' · sam' if p.get('by') == 'sam' else ''))[:22], fill='gray', font=font)
        rows.append(row)
    if not rows: return
    for i in range(0, len(rows), 8):
        part = rows[i:i + 8]
        out = Image.new('RGB', (760, 170 * len(part)), 'white')
        for j, r in enumerate(part): out.paste(r, (0, 170 * j))
        out.save(OUT / f'{n}-{i // 8}.png')


def commit(n, keys, fix):
    from recognize_letter.trace import trace_mask, path_is_valid
    P = json.load(open(OUT / f'{n}.json'))
    props = P['props']
    pick = range(len(props)) if keys == 'all' else [int(x) for x in keys.split(',') if x]
    letters, chosen = [], []
    for k in pick:
        p = props[k]
        ch = fix.get(k, p.get('ch'))
        if not p.get('mask') or not ch or not CHAR_OK.match(ch):
            print('skip', k, ch); continue
        m = np.load(OUT / p['mask']).astype(np.uint8)
        s = min(1.0, 240 / m.shape[0])
        if s < 1: m = (cv2.resize(m.astype(np.float32), (max(1, round(m.shape[1] * s)), max(1, round(m.shape[0] * s))), interpolation=cv2.INTER_AREA) > 0.5).astype(np.uint8)
        m = np.pad(m, 1)
        d = trace_mask(m.astype(bool)); assert path_is_valid(d)
        letters.append({'ch': ch, 'lc': bool(p.get('lc')), 'w': int(m.shape[1]), 'h': int(m.shape[0]), 'd': d}); chosen.append((k, p))
    if not letters: return
    got = call('POST', 'letters', {'src': P['id'], 'letters': letters})['letters']
    a = archive(); s = next(x for x in a['sources'] if x['id'] == P['id'])
    # put each new letter in its gap: the pos-th token of the reading
    parts = re.split(r'([ ./])', s['seq']); ti = -1
    want = {p['pos']: tok_of(g['id']) for (k, p), g in zip(chosen, got)}
    for i, t in enumerate(parts):
        if t in ' ./': continue
        ti += 1
        if ti in want: assert t == '_', (ti, t); parts[i] = want[ti]
    call('PATCH', f"sources/{P['id']}", {'seq': ''.join(parts)})
    boxes = json.loads(BOXES.read_text())
    for (k, p), g in zip(chosen, got):
        boxes[g['id']] = [P['file'], [float(v) for v in p['cut']], g['ch']]
    BOXES.write_text(json.dumps(boxes, ensure_ascii=False))
    log = ROOT / 'scripts/letter-review/gap-fills.json'
    L = json.loads(log.read_text()) if log.exists() else []
    L += [{'id': g['id'], 'src': P['id'], 'pos': p['pos'], 'read': p.get('read'), 'box': p['cut']} for (k, p), g in zip(chosen, got)]
    log.write_text(json.dumps(L, ensure_ascii=False, indent=1))
    print(n, 'filed', len(got), [g['id'] for g in got])


if __name__ == '__main__':
    if sys.argv[1] == 'propose':
        import traceback
        for n in sys.argv[2:]:
            try: propose(n)
            except Exception: print(n, 'failed'); traceback.print_exc()
    else:
        fix = {int(a): b for a, b in (x.split('=') for x in sys.argv[4:])} if len(sys.argv) > 4 else {}
        commit(sys.argv[2], sys.argv[3], fix)
