// Import recognized letters (recognize-letter/output/candidates.json) into the archive via the Worker API.
// Only the strongest candidates go in: every shape is traced from real pixels, nothing is generated.
//
//   node scripts/import-candidates.mjs [--dry-run] [--per-source 24] [--min-conf 0.9] [--min-h 60]
//   BASE=https://<your-worker>.workers.dev ADMIN_TOKEN=... node scripts/import-candidates.mjs
//
// Photos are converted from HEIC/JPEG to JPEG (max 2000 px) with macOS `sips` before upload.
// Progress is kept in scripts/.import-state.json so a re-run never imports a photo twice.
import { readFileSync, writeFileSync, existsSync, mkdtempSync, rmSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : def;
};
const DRY = process.argv.includes('--dry-run');
// --all: every candidate the recognizer kept (still traced from real pixels), every photo that has one.
const ALL = process.argv.includes('--all');
const PER_SOURCE = ALL ? Infinity : Number(arg('per-source', 24));
const MIN_CONF = Number(arg('min-conf', 0.9));
const MIN_H = Number(arg('min-h', 60));
const MAX_UNCUT = Number(arg('uncut', 12));
const BASE = process.env.BASE || 'http://localhost:8787';
const TOKEN = process.env.ADMIN_TOKEN
  || readFileSync(join(root, '.dev.vars'), 'utf8').match(/ADMIN_TOKEN=(.*)/)?.[1]?.trim();
const OUT = join(root, 'recognize-letter', 'output');
const IMAGES = join(root, 'data', 'images');
const STATE_FILE = join(root, 'scripts', '.import-state.json');

const state = existsSync(STATE_FILE) ? JSON.parse(readFileSync(STATE_FILE, 'utf8')) : {};
state[BASE] ??= { sources: {}, uncut: {} };
const done = state[BASE];
const saveState = () => writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));

const auth = { authorization: `Bearer ${TOKEN}` };
const PATH_RE = /^[MLQCZmlqcz0-9 .,\-]+$/;

function cleanTitle(text, fallback) {
  const t = String(text || '').replace(/[^\p{L}\p{N} &'·.-]+/gu, ' ').replace(/\s+/g, ' ').trim()
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
  return t.length >= 3 ? t.slice(0, 48) : fallback;
}

function good(c) {
  const ratio = c.w / c.h;
  if (ALL) return c.w >= 1 && c.h >= 1 && c.w <= 5000 && c.h <= 5000 && PATH_RE.test(c.d) && c.d.length < 400_000;
  return !c.low_confidence && c.confidence >= MIN_CONF && c.h >= MIN_H && c.w >= 10
    && ratio >= 0.12 && ratio <= 2.5 && PATH_RE.test(c.d) && c.d.length < 400_000;
}

// Spread picks across characters: best of each character first, then second best, and so on.
function pick(list, n) {
  const byCh = new Map();
  for (const c of [...list].sort((a, b) => b.confidence - a.confidence)) {
    const k = `${c.ch}${c.lc ? 'l' : 'u'}`;
    if (!byCh.has(k)) byCh.set(k, []);
    byCh.get(k).push(c);
  }
  const out = [];
  for (let round = 0; out.length < n; round++) {
    let added = false;
    for (const arr of byCh.values()) {
      if (arr[round] && out.length < n) { out.push(arr[round]); added = true; }
    }
    if (!added) break;
  }
  return out;
}

function toJpeg(file, dir) {
  const out = join(dir, `${file.replace(/\.[^.]+$/, '')}.jpg`);
  execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '82', '-Z', '2000', join(IMAGES, file), '--out', out], { stdio: 'ignore' });
  return out;
}

async function post(path, body) {
  const res = await fetch(`${BASE}/api/${path}`, { method: 'POST', headers: body instanceof FormData ? auth : { ...auth, 'content-type': 'application/json' }, body: body instanceof FormData ? body : JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${path}: ${res.status} ${data.error || ''}`);
  return data;
}

async function main() {
  const all = JSON.parse(readFileSync(join(OUT, 'candidates.json'), 'utf8'));
  const groups = new Map();
  for (const c of all) {
    if (!groups.has(c.source)) groups.set(c.source, { all: [], good: [] });
    const g = groups.get(c.source);
    g.all.push(c);
    if (good(c)) g.good.push(c);
  }
  // Photos with no candidates at all still belong in the archive, as not yet cut.
  if (ALL) {
    for (const f of readdirSync(IMAGES)) {
      if (/\.(heic|jpe?g|png)$/i.test(f) && !groups.has(f)) groups.set(f, { all: [], good: [] });
    }
  }
  const minLetters = ALL ? 1 : 3;
  const plan = [...groups].filter(([, g]) => g.good.length >= minLetters)
    .map(([file, g]) => {
      const letters = pick(g.good, PER_SOURCE);
      // Title: the text line that contributed most letters.
      const lines = new Map();
      for (const c of g.good) lines.set(c.line_text, (lines.get(c.line_text) || 0) + 1);
      // Prefer lines with real words (3+ letters) over numbers and times.
      const words = (t) => (String(t).match(/\p{L}/gu) || []).length;
      const best = [...lines].sort((a, b) => (words(b[0]) >= 3) - (words(a[0]) >= 3) || b[1] - a[1])[0]?.[0];
      return { file, letters, title: words(best) >= 3 ? cleanTitle(best, 'Untitled') : 'Untitled' };
    })
    .sort((a, b) => a.file.localeCompare(b.file));
  const uncut = [...groups].filter(([, g]) => g.good.length < minLetters).map(([file]) => file).slice(0, ALL ? Infinity : MAX_UNCUT);

  console.log(`${plan.length} sources, ${plan.reduce((s, p) => s + p.letters.length, 0)} letters, ${uncut.length} uncut photos → ${BASE}${DRY ? ' (dry run)' : ''}`);
  if (DRY) { for (const p of plan) console.log(`  ${p.file}  "${p.title}"  ${p.letters.map((l) => (l.lc ? l.ch.toLowerCase() : l.ch)).join('')}`); return; }

  const tmp = mkdtempSync(join(tmpdir(), 'tl-import-'));
  try {
    for (const p of plan) {
      if (done.sources[p.file] || done.vision_sam?.[p.file] || !existsSync(join(IMAGES, p.file))) continue;
      const fd = new FormData();
      fd.append('title', p.title);
      fd.append('kind', 'Street photograph');
      fd.append('place', 'Barcelona');
      fd.append('photo', new Blob([readFileSync(toJpeg(p.file, tmp))], { type: 'image/jpeg' }), 'photo.jpg');
      const { source } = await post('sources', fd);
      // The API takes at most 120 letters per request.
      const letters = [];
      for (let i = 0; i < p.letters.length; i += 100) {
        const res = await post('letters', { src: source.id, letters: p.letters.slice(i, i + 100).map(({ ch, lc, w, h, d }) => ({ ch, lc, w, h, d })) });
        letters.push(...res.letters);
      }
      done.sources[p.file] = source.id;
      saveState();
      console.log(`  N° ${source.n}  ${source.title}  +${letters.length}`);
    }
    for (const file of uncut) {
      // already in, or taken out of data/images since the recognizer ran
      if (done.uncut[file] || done.sources[file] || done.vision_sam?.[file] || !existsSync(join(IMAGES, file))) continue;
      const fd = new FormData();
      fd.append('title', file.replace(/\.[^.]+$/, ''));
      fd.append('kind', 'Street photograph');
      fd.append('photo', new Blob([readFileSync(toJpeg(file, tmp))], { type: 'image/jpeg' }), 'photo.jpg');
      const { uncut: u } = await post('uncut', fd);
      done.uncut[file] = u.id;
      saveState();
    }
    console.log('Done.');
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

main().catch((e) => { console.error(e.message); process.exit(1); });
