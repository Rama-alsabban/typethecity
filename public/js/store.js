// Shared state: archive (from the Worker), bench and composition (kept in localStorage).

const BENCH_KEY = 'tl.bench';
const COMP_KEY = 'tl.comp';
const TOKEN_KEY = 'tl.token';

export const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
export const COLOURS = { ink: '#111111', blue: '#1F3FBF', paper: '#F5E6D3' };
// Label sheets only (Make → Labels): a market-stall palette. Never used elsewhere on the site.
export const LABEL_COLOURS = { olive: '#A39E2E', lilac: '#B8A8E6', sky: '#A8CBEA', wine: '#7B1E2E', orange: '#F2581C', cream: '#F5E6D3', lemon: '#F3EC7B' };
Object.assign(COLOURS, LABEL_COLOURS);
export const BASE_COLOURS = ['ink', 'blue', 'paper'];
// The homepage's blues, deep navy to sky: its letters print in these instead of ink (CLAUDE.md rule 4).
export const BLUES = { b1: '#0D1A4A', b2: '#172C80', b3: '#1F3FBF', b4: '#3466DB', b5: '#6F9EDD' };
export const FORMATS = {
  postcard: { label: 'Postal A6', ratio: 148 / 105, px: [1748, 1240], mm: [148, 105] },
  ticket: { label: 'Ticket A6', ratio: 148 / 105, px: [1748, 1240], mm: [148, 105], receipt: 0.3 },   // right 30%: the receipt
  poster: { label: 'Cartell A3', ratio: 297 / 420, px: [3508, 4961], mm: [297, 420] },
};

export const state = {
  archive: { letters: [], sources: [], uncut: [] },
  byId: new Map(),
  sourceById: new Map(),
  loaded: false,
  bench: read(BENCH_KEY, []),
  comp: normaliseComp(read(COMP_KEY, null)),
};

const listeners = new Set();
export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function emit(what) { for (const fn of listeners) fn(what); }

function read(key, fallback) {
  try { const v = JSON.parse(localStorage.getItem(key)); return v ?? fallback; } catch { return fallback; }
}
function write(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full or blocked */ }
}

function normaliseComp(c) {
  const comp = { format: 'poster', caption: '', items: [] };
  if (c && typeof c === 'object') {
    if (FORMATS[c.format]) comp.format = c.format;
    if (typeof c.caption === 'string') comp.caption = c.caption.slice(0, 120);
    if (Array.isArray(c.items)) comp.items = c.items.filter(validItem).slice(0, 600);
  }
  return comp;
}
function validItem(it) {
  if (!it || ![it.x, it.y, it.s, it.r, it.k].every(Number.isFinite) || !COLOURS[it.c]) return false;
  if (it.kind === 'burst' || it.kind === 'box') return Number.isFinite(it.seed) && Number.isFinite(it.a);
  if (it.kind === 'panel') return Number.isFinite(it.a) && (it.st == null || typeof it.st === 'string');
  return !it.kind && typeof it.letter === 'string';   // faces are never stored, so never read back
}
// What is written to storage: the composition minus any face, which stays in this tab only.
const storable = (c) => ({ ...c, items: c.items.filter((it) => it.kind !== 'face') });

// ---------- archive ----------

let archiveEtag = null;
// The archive's version, as the glyph pack (/api/glyphs?v=) names it.
export const archiveTag = () => (archiveEtag || '').replace(/[^\w-]/g, '');
export async function loadArchive({ force = false } = {}) {
  const headers = {};
  if (archiveEtag && !force && state.loaded) headers['if-none-match'] = archiveEtag;
  const res = await fetch('/api/archive', { headers, cache: 'no-cache' });
  if (res.status === 304) return state.archive;
  if (!res.ok) throw new Error(`Archive failed to load (${res.status})`);
  archiveEtag = res.headers.get('etag');
  setArchive(await res.json());
  return state.archive;
}

export function setArchive(a) {
  state.archive = {
    letters: Array.isArray(a.letters) ? a.letters : [],
    sources: Array.isArray(a.sources) ? a.sources : [],
    uncut: Array.isArray(a.uncut) ? a.uncut : [],
  };
  state.byId = new Map(state.archive.letters.map((l) => [l.id, l]));
  state.sourceById = new Map(state.archive.sources.map((s) => [s.id, s]));
  state.loaded = true;
  // Drop anything that points at a letter that no longer exists.
  const bench = state.bench.filter((id) => state.byId.has(id));
  if (bench.length !== state.bench.length) setBench(bench);
  const items = state.comp.items.filter((it) => it.kind || state.byId.has(it.letter));
  if (items.length !== state.comp.items.length) { state.comp.items = items; saveComp(); }
  emit('archive');
}

export function lettersOf(srcId) { return state.archive.letters.filter((l) => l.src === srcId); }

export function missingLetters() {
  const have = new Set(state.archive.letters.map((l) => l.ch));
  return ALPHABET.filter((c) => !have.has(c));
}

// Uppercase variants first, then lowercase: the order typing cycles through.
export function variantsFor(ch) {
  const up = ch.toUpperCase();
  const all = state.archive.letters.filter((l) => l.ch === up);
  return [...all.filter((l) => !l.lc), ...all.filter((l) => l.lc)];
}

// ---------- bench ----------

export function setBench(ids) { state.bench = ids; write(BENCH_KEY, ids); emit('bench'); }
export function addToBench(id) {
  if (!state.byId.has(id) || state.bench.includes(id)) return false;
  setBench([...state.bench, id]);
  return true;
}
export function removeFromBench(id) { setBench(state.bench.filter((x) => x !== id)); }

// ---------- composition ----------

let saveTimer = 0;
export function saveComp() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => write(COMP_KEY, storable(state.comp)), 120);
}
export function flushComp() { clearTimeout(saveTimer); write(COMP_KEY, storable(state.comp)); }
addEventListener('pagehide', flushComp);

// ---------- admin token (session only) ----------

export const token = {
  get: () => sessionStorage.getItem(TOKEN_KEY) || '',
  set: (v) => sessionStorage.setItem(TOKEN_KEY, v),
  clear: () => sessionStorage.removeItem(TOKEN_KEY),
};

// ---------- first visit: a real word on the stage ----------
// The tools never open on an empty rectangle. Seeded once per browser, from archive
// letters only (a missing character stays a gap), and fully editable like typed letters.
const SEED_KEY = 'tl.seeded';
const SEED_LINES = ['LLETRES', 'DEL', 'CARRER'];
let seedN = 0;
const newUid = () => `s${Date.now().toString(36)}${(seedN++).toString(36)}`;

export function seedComp() {
  const comp = state.comp;
  if (comp.items.length || !state.archive.letters.length) return false;
  try { if (localStorage.getItem(SEED_KEY)) return false; } catch { /* storage off: still seed */ }
  const ratio = FORMATS[comp.format].ratio;
  const pick = (ch) => {
    const vs = variantsFor(ch).filter((l) => !l.lc && l.h >= 80);
    const all = vs.length ? vs : variantsFor(ch).filter((l) => !l.lc);
    return all.length ? all[Math.floor(Math.random() * all.length)] : null;
  };
  setCompLines(SEED_LINES.map((w) => [...w].map(pick)));
  try { localStorage.setItem(SEED_KEY, '1'); } catch { /* ignore */ }
  return true;
}

// Sets lines of letters (null = a gap) on the stage, centred, at one size: the longest line fills 84%
// of the width. Used by the first-visit seed and by the map's "walk to write".
export function setCompLines(lines) {
  const comp = state.comp;
  const ratio = FORMATS[comp.format].ratio;
  const track = 0.06;
  // one size for every line: the longest line fills 84% of the width
  const widest = Math.max(...lines.map((ls) => ls.reduce((a, l) => a + (l ? l.w / l.h : 0.6) + track, 0)));
  const s = Math.min(0.2, (0.84 * ratio) / widest);
  let y = 0.5 - (lines.length * s * 1.08) / 2;
  const items = [];
  for (const ls of lines) {
    let x = 0.08;
    for (const l of ls) {
      const wF = (s * (l ? l.w / l.h : 0.6)) / ratio;
      if (l) items.push({ uid: newUid(), letter: l.id, x: x + wF / 2, y: y + s / 2, s, r: 0, k: 0, c: 'ink' });
      x += wF + (s * track) / ratio;
    }
    y += s * 1.08;
  }
  comp.items = items;
  flushComp();
}
