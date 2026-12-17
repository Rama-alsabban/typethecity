// Type the City: Cloudflare Worker.
// Static front-end is served from ./public by Workers Static Assets.
// This Worker handles /api/* (archive index, uploads, finds) and /img/* (images from R2).
//
// R2 layout (bucket binding BUCKET):
//   index/archive.json   { letters:[], sources:[], uncut:[] }
//   index/finds.json     { finds:[] }        contributed finds waiting for review
//   index/glyphs-<etag>.tsv                  every letter's path in one file (built on demand, see getGlyphs)
//   letters/<id>.svg     one traced vector per letter
//   photos/<key>.<ext>   source photos and uncut photos
//   finds/<id>.<ext>     contributed photos (private until accepted)

const ARCHIVE_KEY = 'index/archive.json';
const FINDS_KEY = 'index/finds.json';
const EMPTY_ARCHIVE = { letters: [], sources: [], uncut: [] };
const EMPTY_FINDS = { finds: [] };

const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
const MAX_PATH_CHARS = 400_000;
const MAX_PENDING_FINDS = 200;
// ✿ = the Barcelona panot flower, the one symbol collected from the street.
// Catalan and Spanish accented capitals are their own letters: a found Ó is collected as Ó.
const CHAR_RE = /^[A-Z0-9ÑÇÀÁÈÉÍÏÒÓÚÜ✿]$/u;
const PATH_RE = /^[MLQCZmlqcz0-9 .,\-]+$/;
const IMAGE_TYPES = { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png' };

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    try {
      if (url.pathname.startsWith('/img/')) return await serveImage(request, env, url);
      if (url.pathname.startsWith('/api/')) return await routeApi(request, env, url);
      return env.ASSETS.fetch(request);
    } catch (err) {
      if (err instanceof HttpError) return json({ error: err.message }, err.status);
      console.error(err);
      return json({ error: 'Server error' }, 500);
    }
  },
};

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// ---------- routing ----------

async function routeApi(request, env, url) {
  const parts = url.pathname.replace(/^\/api\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  const method = request.method;
  const [resource, id, action] = parts;

  if (resource === 'archive' && !id && method === 'GET') return getArchive(request, env);
  if (resource === 'glyphs' && !id && method === 'GET') return getGlyphs(request, env, url);
  if (resource === 'finds' && !id && method === 'POST') return createFind(request, env);
  // The Google Maps key for Street View is a browser key: public by nature, locked to this site's address in Google Cloud.

  // Everything below needs the admin token.
  await requireAdmin(request, env);

  if (resource === 'session' && method === 'GET') return json({ ok: true });
  if (resource === 'sources' && !id && method === 'POST') return createSource(request, env);
  if (resource === 'sources' && id && !action && method === 'PATCH') return updateSource(request, env, id);
  if (resource === 'sources' && id && !action && method === 'DELETE') return deleteSource(env, id);
  if (resource === 'sources' && id && action === 'photo' && method === 'PUT') return replacePhoto(request, env, id);
  if (resource === 'letters' && !id && method === 'POST') return createLetters(request, env);
  if (resource === 'letters' && id && method === 'DELETE') return deleteLetter(env, id);
  if (resource === 'letters' && id && method === 'PUT') return updateLetterShape(request, env, id);
  if (resource === 'uncut' && !id && method === 'POST') return createUncut(request, env);
  if (resource === 'uncut' && id && method === 'DELETE') return deleteUncut(env, id);
  if (resource === 'finds' && !id && method === 'GET') return listFinds(env);
  if (resource === 'finds' && id && action === 'photo' && method === 'GET') return findPhoto(env, id);
  if (resource === 'finds' && id && action === 'accept' && method === 'POST') return acceptFind(env, id);
  if (resource === 'finds' && id && !action && method === 'DELETE') return rejectFind(env, id);

  throw new HttpError(404, 'Not found');
}

// ---------- helpers ----------

function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      ...extra,
    },
  });
}

async function requireAdmin(request, env) {
  const expected = env.ADMIN_TOKEN;
  if (!expected) throw new HttpError(503, 'Admin token not configured');
  const header = request.headers.get('authorization') || '';
  const given = header.startsWith('Bearer ') ? header.slice(7) : '';
  const enc = new TextEncoder();
  const a = enc.encode(given);
  const b = enc.encode(expected);
  const same = a.byteLength === b.byteLength && crypto.subtle.timingSafeEqual(a, b);
  if (!same) throw new HttpError(401, 'Unauthorized');
}

async function readJson(request, limit = 2_000_000) {
  const len = Number(request.headers.get('content-length') || 0);
  if (len > limit) throw new HttpError(413, 'Too large');
  const text = await request.text();
  if (text.length > limit) throw new HttpError(413, 'Too large');
  try { return JSON.parse(text); } catch { throw new HttpError(400, 'Invalid JSON'); }
}

async function readForm(request, max = MAX_PHOTO_BYTES) {
  const len = Number(request.headers.get('content-length') || 0);
  if (len > max + 64 * 1024) throw new HttpError(413, `Photo too large (max ${max / 1048576} MB)`);
  const type = request.headers.get('content-type') || '';
  if (!type.includes('multipart/form-data')) throw new HttpError(415, 'Expected multipart/form-data');
  try { return await request.formData(); } catch { throw new HttpError(400, 'Invalid form data'); }
}

function cleanText(value, max = 80) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function slug(text) {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24).replace(/-+$/, '') || 'source';
}

function randomId(n = 10) {
  const bytes = crypto.getRandomValues(new Uint8Array(n));
  return Array.from(bytes, (b) => 'abcdefghijkmnpqrstuvwxyz23456789'[b % 32]).join('');
}

// Checks the real file signature, not only the declared type.
async function readPhoto(file, max = MAX_PHOTO_BYTES) {
  if (!file || typeof file === 'string') throw new HttpError(400, 'Photo is required');
  if (file.size > max) throw new HttpError(413, `Photo too large (max ${max / 1048576} MB)`);
  if (file.size < 100) throw new HttpError(400, 'Photo is empty');
  const buf = await file.arrayBuffer();
  const b = new Uint8Array(buf, 0, 12);
  let type = null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) type = 'image/jpeg';
  else if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) type = 'image/png';
  else if (String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP') type = 'image/webp';
  if (!type) throw new HttpError(415, 'Photo must be JPEG, PNG or WebP');
  return { buf, type, ext: IMAGE_TYPES[type] };
}

// Read-modify-write on a JSON index with an etag check, retried on conflict.
async function mutate(env, key, fallback, fn) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const obj = await env.BUCKET.get(key);
    const data = obj ? await obj.json() : structuredClone(fallback);
    const result = await fn(data);
    const onlyIf = obj ? { etagMatches: obj.etag } : new Headers({ 'if-none-match': '*' });
    const put = await env.BUCKET.put(key, JSON.stringify(data), {
      httpMetadata: { contentType: 'application/json' },
      onlyIf,
    });
    if (put) return result;
    await new Promise((r) => setTimeout(r, 30 + Math.random() * 120));
  }
  throw new HttpError(409, 'Busy, try again');
}

async function loadIndex(env, key, fallback) {
  const obj = await env.BUCKET.get(key);
  return obj ? obj.json() : structuredClone(fallback);
}

// ---------- archive ----------

async function getArchive(request, env) {
  const obj = await env.BUCKET.get(ARCHIVE_KEY);
  const etag = obj ? obj.httpEtag : '"empty"';
  if (request.headers.get('if-none-match') === etag) {
    return new Response(null, { status: 304, headers: { etag, 'cache-control': 'no-cache' } });
  }
  const body = obj ? await obj.text() : JSON.stringify(EMPTY_ARCHIVE);
  return new Response(body, {
    headers: { 'content-type': 'application/json; charset=utf-8', etag, 'cache-control': 'no-cache' },
  });
}

// ---------- glyph pack ----------
// The opening overview draws every letter at once, and one request per letter is far too slow.
// This returns each letter's traced path, unchanged, one line per letter ("id<TAB>d"), in archive
// order. It is built from letters/*.svg the first time it is asked for after the archive changes,
// then kept in R2 under the archive's etag; older packs are removed.
const GLYPHS_PREFIX = 'index/glyphs-';
const GLYPH_BATCH = 48;

async function getGlyphs(request, env, url) {
  const head = await env.BUCKET.head(ARCHIVE_KEY);
  const tag = head ? head.etag.replace(/[^\w-]/g, '') : 'empty';
  const etag = `"g-${tag}"`;
  const headers = {
    'content-type': 'text/tab-separated-values; charset=utf-8',
    'x-content-type-options': 'nosniff',
    // Asked for by version (?v=<tag>): the content can never change, so it may be cached for good.
    'cache-control': url.searchParams.get('v') === tag ? 'public, max-age=31536000, immutable' : 'no-cache',
    etag,
    'x-archive-version': tag,
  };
  if (request.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers });
  if (!head) return new Response('', { headers });

  const key = `${GLYPHS_PREFIX}${tag}.tsv`;
  const cached = await env.BUCKET.get(key);
  if (cached) return new Response(cached.body, { headers });

  const archive = await loadIndex(env, ARCHIVE_KEY, EMPTY_ARCHIVE);
  const ids = archive.letters.map((l) => l.id);
  const lines = new Array(ids.length).fill('');
  for (let i = 0; i < ids.length; i += GLYPH_BATCH) {
    await Promise.all(ids.slice(i, i + GLYPH_BATCH).map(async (id, k) => {
      const obj = await env.BUCKET.get(`letters/${id}.svg`);
      const m = obj && (await obj.text()).match(/\sd="([^"]+)"/);
      if (m && PATH_RE.test(m[1])) lines[i + k] = `${id}\t${m[1]}`;
    }));
  }
  const body = lines.filter(Boolean).join('\n');
  await env.BUCKET.put(key, body, { httpMetadata: { contentType: 'text/tab-separated-values; charset=utf-8' } });
  const old = await env.BUCKET.list({ prefix: GLYPHS_PREFIX });
  const stale = old.objects.map((o) => o.key).filter((k) => k !== key);
  if (stale.length) await env.BUCKET.delete(stale);
  return new Response(body, { headers });
}

async function createSource(request, env) {
  const form = await readForm(request);
  const title = cleanText(form.get('title'));
  if (!title) throw new HttpError(400, 'Title is required');
  const kind = cleanText(form.get('kind'));
  const place = cleanText(form.get('place'));
  const fromUncut = cleanText(form.get('fromUncut'), 40);

  let photoKey = null;
  if (!fromUncut) {
    const photo = await readPhoto(form.get('photo'));
    photoKey = `photos/${slug(title)}-${randomId(6)}.${photo.ext}`;
    await env.BUCKET.put(photoKey, photo.buf, {
      httpMetadata: { contentType: photo.type, cacheControl: 'public, max-age=31536000, immutable' },
    });
  }

  const source = await mutate(env, ARCHIVE_KEY, EMPTY_ARCHIVE, (a) => {
    let photo = photoKey;
    if (fromUncut) {
      const i = a.uncut.findIndex((u) => u.id === fromUncut);
      if (i < 0) throw new HttpError(404, 'Uncut photo not found');
      photo = a.uncut[i].photo;
      a.uncut.splice(i, 1);
    }
    const base = slug(title);
    let id = base;
    for (let i = 2; a.sources.some((s) => s.id === id); i++) id = `${base}-${i}`;
    const n = String(a.sources.reduce((m, s) => Math.max(m, Number(s.n) || 0), 0) + 1).padStart(2, '0');
    const s = { id, n, title, kind, place, photo, created: new Date().toISOString() };
    a.sources.push(s);
    return s;
  });
  return json({ source }, 201);
}

async function updateSource(request, env, id) {
  const body = await readJson(request);
  const source = await mutate(env, ARCHIVE_KEY, EMPTY_ARCHIVE, (a) => {
    const s = a.sources.find((x) => x.id === id);
    if (!s) throw new HttpError(404, 'Source not found');
    if (body.title !== undefined) {
      const t = cleanText(body.title);
      if (!t) throw new HttpError(400, 'Title is required');
      s.title = t;
    }
    if (body.kind !== undefined) s.kind = cleanText(body.kind);
    if (body.place !== undefined) s.place = cleanText(body.place);
    if (body.district !== undefined) s.district = cleanText(body.district, 40);
    // What the photo shows, written by hand: a short note, the street, the material and how it was lettered.
    // Empty clears a field. Shown on the drum and the photo's page; never filled in by machine.
    for (const [k, max] of [['about', 600], ['address', 80], ['material', 60], ['technique', 60]]) {
      if (body[k] === undefined) continue;
      const v = body[k] === null ? '' : cleanText(body[k], max);
      if (v) s[k] = v; else delete s[k];
    }
    // Map position: ETRS89 / UTM 31N metres, rounded to 50 m so no exact spot is published.
    if (body.at !== undefined) {
      if (body.at === null) delete s.at;
      else {
        const [x, y] = Array.isArray(body.at) ? body.at.map(Number) : [];
        if (!(x >= 415000 && x <= 440000 && y >= 4570000 && y <= 4595000)) throw new HttpError(400, 'Position outside Barcelona');
        s.at = [Math.round(x / 50) * 50, Math.round(y / 50) * 50];
      }
    }
    // Street View: where the photo was taken and which way the camera faced, from the photo's own GPS
    // (exact, unlike `at`). Optional `pitch` and `pano` (a Street View panorama id) fix the opening view.
    if (body.street !== undefined) {
      if (body.street === null) delete s.street;
      else {
        const b = body.street || {};
        const lat = Number(b.lat), lng = Number(b.lng), heading = Number(b.heading ?? 0), pitch = Number(b.pitch ?? 0);
        if (!(lat >= 41.25 && lat <= 41.5 && lng >= 1.95 && lng <= 2.3)) throw new HttpError(400, 'Street position outside Barcelona');
        if (!(heading >= 0 && heading <= 360) || !(pitch >= -60 && pitch <= 60)) throw new HttpError(400, 'Bad street view');
        const st = { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6, heading: Math.round(heading * 10) / 10 };
        if (pitch) st.pitch = Math.round(pitch * 10) / 10;
        if (b.pano) { const id = String(b.pano); if (!/^[A-Za-z0-9_-]{8,80}$/.test(id)) throw new HttpError(400, 'Bad panorama id'); st.pano = id; }
        if (b.fixed) st.fixed = true;
        s.street = st;
      }
    }
    // Where the letters sit in the photo, as fractions [x0, y0, x1, y1]: the Archive sheet cuts the photo there.
    if (body.crop !== undefined) {
      if (body.crop === null) delete s.crop;
      else {
        const c = Array.isArray(body.crop) && body.crop.length === 4 ? body.crop.map(Number) : [];
        if (!(c.length === 4 && c.every((v) => v >= 0 && v <= 1) && c[2] - c[0] >= 0.02 && c[3] - c[1] >= 0.02)) throw new HttpError(400, 'Bad crop');
        s.crop = c.map((v) => Math.round(v * 1000) / 1000);
      }
    }
    // Reading order of the letters as they stand in the photo: lines split by '/', words by ' ',
    // letters by '.'; a letter is '<char><l|u><n>' (its id without the source), '_' a letter never cut.
    // The sharper copy of the photo (photos-hd/, put there by scripts/hd_photos.py); null removes the link.
    if (body.hd !== undefined) {
      if (body.hd === null) delete s.hd;
      else {
        const k = String(body.hd);
        if (!/^photos-hd\/[a-z0-9-]{1,60}\.jpg$/.test(k)) throw new HttpError(400, 'Bad hd key');
        s.hd = k;
      }
    }
    if (body.featured !== undefined) {
      if (typeof body.featured !== 'boolean') throw new HttpError(400, 'featured must be true or false');
      if (body.featured) s.featured = true; else delete s.featured;
    }
    if (body.seq !== undefined) {
      if (body.seq === null) delete s.seq;
      else {
        const seq = String(body.seq);
        if (seq.length > 40000) throw new HttpError(400, 'Sequence too long');
        const own = new Set(a.letters.filter((l) => l.src === id).map((l) => l.id));
        for (const t of seq.split(/[/ .]/)) {
          if (t === '_') continue;
          const m = /^(.)([lu])(\d{1,4})$/u.exec(t);
          if (!m || !own.has(`${m[1]}${m[2]}_${id}_${m[3]}`)) throw new HttpError(400, `Unknown letter in sequence: ${t.slice(0, 12)}`);
        }
        s.seq = seq;
      }
    }
    return s;
  });
  return json({ source });
}

// A new photo for a source: the letters stay, the old photo is removed, the crop is cleared.
async function replacePhoto(request, env, id) {
  const form = await readForm(request);
  const photo = await readPhoto(form.get('photo'));
  const key = `photos/${slug(id)}-${randomId(6)}.${photo.ext}`;
  await env.BUCKET.put(key, photo.buf, {
    httpMetadata: { contentType: photo.type, cacheControl: 'public, max-age=31536000, immutable' },
  });
  let prev;
  try {
    prev = await mutate(env, ARCHIVE_KEY, EMPTY_ARCHIVE, (a) => {
      const s = a.sources.find((x) => x.id === id);
      if (!s) throw new HttpError(404, 'Source not found');
      const old = s.photo, oldHd = s.hd; s.photo = key; delete s.crop; delete s.hd;
      return { old, oldHd, source: s };
    });
  } catch (e) { await env.BUCKET.delete(key); throw e; }
  if (prev.old && prev.old !== key) await env.BUCKET.delete(prev.old);
  // the sharper copy was of the old photo: it goes too
  if (prev.oldHd) await env.BUCKET.delete(prev.oldHd);
  return json({ source: prev.source });
}

async function deleteSource(env, id) {
  const removed = await mutate(env, ARCHIVE_KEY, EMPTY_ARCHIVE, (a) => {
    const s = a.sources.find((x) => x.id === id);
    if (!s) throw new HttpError(404, 'Source not found');
    const letters = a.letters.filter((l) => l.src === id);
    a.letters = a.letters.filter((l) => l.src !== id);
    a.sources = a.sources.filter((x) => x.id !== id);
    return { source: s, letters };
  });
  const keys = removed.letters.map((l) => `letters/${l.id}.svg`);
  if (removed.source.photo) keys.push(removed.source.photo);
  if (removed.source.hd) keys.push(removed.source.hd);
  if (keys.length) await env.BUCKET.delete(keys);
  return json({ deleted: id, letters: removed.letters.length });
}

// The SVG is built here from validated path data, so no uploaded markup is ever stored.
function buildSvg(d, w, h) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><path fill="#000" fill-rule="evenodd" d="${d}"/></svg>`;
}

async function createLetters(request, env) {
  const body = await readJson(request, 4_000_000);
  const src = cleanText(body.src, 40);
  const items = Array.isArray(body.letters) ? body.letters : [];
  if (!items.length) throw new HttpError(400, 'No letters');
  if (items.length > 120) throw new HttpError(400, 'Too many letters in one save');

  const clean = items.map((l, i) => {
    const ch = String(l.ch ?? '').toUpperCase();
    if (!CHAR_RE.test(ch)) throw new HttpError(400, `Letter ${i + 1}: character must be A–Z, 0–9, Ñ, Ç, an accented vowel (À Á È É Í Ï Ò Ó Ú Ü) or ✿`);
    const w = Math.round(Number(l.w));
    const h = Math.round(Number(l.h));
    if (!(w >= 1 && w <= 5000 && h >= 1 && h <= 5000)) throw new HttpError(400, `Letter ${i + 1}: bad size`);
    const d = String(l.d ?? '');
    if (!d || d.length > MAX_PATH_CHARS || !PATH_RE.test(d)) throw new HttpError(400, `Letter ${i + 1}: bad path data`);
    const lc = Boolean(l.lc) && /[A-ZÑÇÀÁÈÉÍÏÒÓÚÜ]/u.test(ch);
    return { ch, lc, w, h, d };
  });

  const saved = await mutate(env, ARCHIVE_KEY, EMPTY_ARCHIVE, (a) => {
    if (!a.sources.some((s) => s.id === src)) throw new HttpError(404, 'Source not found');
    const out = [];
    for (const l of clean) {
      const prefix = `${l.ch}${l.lc ? 'l' : 'u'}_${src}_`;
      const n = a.letters.concat(out)
        .filter((x) => x.id.startsWith(prefix))
        .reduce((m, x) => Math.max(m, Number(x.id.slice(prefix.length)) || 0), 0) + 1;
      // v: a fresh stamp, so a file under a reused id (after a delete) is never served from an old cache.
      out.push({ id: `${prefix}${n}`, ch: l.ch, lc: l.lc, w: l.w, h: l.h, src, d: l.d, v: Date.now().toString(36) });
    }
    // SVG files are written before the index is committed (see below); ids are reserved here.
    a.letters.push(...out.map(({ d, ...rest }) => rest));
    return out;
  });

  // Write the vector files. If one fails, roll the index back so it never points to a missing file.
  try {
    await Promise.all(saved.map((l) => env.BUCKET.put(`letters/${l.id}.svg`, buildSvg(l.d, l.w, l.h), {
      httpMetadata: { contentType: 'image/svg+xml', cacheControl: 'public, max-age=31536000, immutable' },
    })));
  } catch (err) {
    const ids = new Set(saved.map((l) => l.id));
    await mutate(env, ARCHIVE_KEY, EMPTY_ARCHIVE, (a) => { a.letters = a.letters.filter((l) => !ids.has(l.id)); });
    throw err;
  }
  return json({ letters: saved.map(({ d, ...rest }) => rest) }, 201);
}

// Replace a letter's outline (e.g. a stray piece cut away), keeping its id, character and source.
// `v` rises with each change so clients ask for the new file instead of the cached one.
async function updateLetterShape(request, env, id) {
  const body = await readJson(request, 1_000_000);
  const d = String(body.d ?? '');
  if (!d || d.length > MAX_PATH_CHARS || !PATH_RE.test(d)) throw new HttpError(400, 'Bad path data');
  // A cut can make the box smaller; it never grows past the original.
  const w = body.w == null ? null : Math.round(Number(body.w));
  const h = body.h == null ? null : Math.round(Number(body.h));
  let letter;
  await mutate(env, ARCHIVE_KEY, EMPTY_ARCHIVE, (a) => {
    letter = a.letters.find((l) => l.id === id);
    if (!letter) throw new HttpError(404, 'Letter not found');
    if (w != null && !(w >= 1 && w <= letter.w)) throw new HttpError(400, 'Bad width');
    if (h != null && !(h >= 1 && h <= letter.h)) throw new HttpError(400, 'Bad height');
    if (w != null) letter.w = w;
    if (h != null) letter.h = h;
    letter.v = Date.now().toString(36); // new file address on every reshape (see createLetters)
  });
  await env.BUCKET.put(`letters/${id}.svg`, buildSvg(d, letter.w, letter.h), {
    httpMetadata: { contentType: 'image/svg+xml', cacheControl: 'public, max-age=31536000, immutable' },
  });
  return json({ letter });
}

async function deleteLetter(env, id) {
  await mutate(env, ARCHIVE_KEY, EMPTY_ARCHIVE, (a) => {
    const before = a.letters.length;
    a.letters = a.letters.filter((l) => l.id !== id);
    if (a.letters.length === before) throw new HttpError(404, 'Letter not found');
  });
  await env.BUCKET.delete(`letters/${id}.svg`);
  return json({ deleted: id });
}

async function createUncut(request, env) {
  const form = await readForm(request);
  const title = cleanText(form.get('title'));
  if (!title) throw new HttpError(400, 'Title is required');
  const photo = await readPhoto(form.get('photo'));
  const key = `photos/${slug(title)}-${randomId(6)}.${photo.ext}`;
  await env.BUCKET.put(key, photo.buf, {
    httpMetadata: { contentType: photo.type, cacheControl: 'public, max-age=31536000, immutable' },
  });
  const item = { id: randomId(8), photo: key, title, kind: cleanText(form.get('kind')), place: cleanText(form.get('place')) };
  await mutate(env, ARCHIVE_KEY, EMPTY_ARCHIVE, (a) => { a.uncut.push(item); });
  return json({ uncut: item }, 201);
}

async function deleteUncut(env, id) {
  const item = await mutate(env, ARCHIVE_KEY, EMPTY_ARCHIVE, (a) => {
    const i = a.uncut.findIndex((u) => u.id === id);
    if (i < 0) throw new HttpError(404, 'Not found');
    return a.uncut.splice(i, 1)[0];
  });
  await env.BUCKET.delete(item.photo);
  return json({ deleted: id });
}

// ---------- finds (public contributions) ----------

async function createFind(request, env) {
  const form = await readForm(request);
  const title = cleanText(form.get('title'));
  if (!title) throw new HttpError(400, 'Title is required');
  const photo = await readPhoto(form.get('photo'));
  const lat = Number(form.get('lat'));
  const lng = Number(form.get('lng'));
  const hasGeo = form.get('lat') !== null && Number.isFinite(lat) && Number.isFinite(lng)
    && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

  const current = await loadIndex(env, FINDS_KEY, EMPTY_FINDS);
  if (current.finds.length >= MAX_PENDING_FINDS) throw new HttpError(503, 'Review queue is full, try later');

  const id = randomId(10);
  const key = `finds/${id}.${photo.ext}`;
  await env.BUCKET.put(key, photo.buf, { httpMetadata: { contentType: photo.type } });
  const find = {
    id, photo: key, title,
    place: cleanText(form.get('place')),
    note: cleanText(form.get('note'), 280),
    geo: hasGeo ? { lat: Math.round(lat * 1e5) / 1e5, lng: Math.round(lng * 1e5) / 1e5 } : null,
    created: new Date().toISOString(),
  };
  try {
    await mutate(env, FINDS_KEY, EMPTY_FINDS, (f) => {
      if (f.finds.length >= MAX_PENDING_FINDS) throw new HttpError(503, 'Review queue is full, try later');
      f.finds.push(find);
    });
  } catch (err) {
    await env.BUCKET.delete(key);
    throw err;
  }
  return json({ received: id }, 201);
}

async function listFinds(env) {
  return json(await loadIndex(env, FINDS_KEY, EMPTY_FINDS));
}

async function findPhoto(env, id) {
  const { finds } = await loadIndex(env, FINDS_KEY, EMPTY_FINDS);
  const find = finds.find((f) => f.id === id);
  if (!find) throw new HttpError(404, 'Find not found');
  const obj = await env.BUCKET.get(find.photo);
  if (!obj) throw new HttpError(404, 'Photo missing');
  const headers = new Headers({ 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' });
  obj.writeHttpMetadata(headers);
  return new Response(obj.body, { headers });
}

async function acceptFind(env, id) {
  const { finds } = await loadIndex(env, FINDS_KEY, EMPTY_FINDS);
  const find = finds.find((f) => f.id === id);
  if (!find) throw new HttpError(404, 'Find not found');
  const obj = await env.BUCKET.get(find.photo);
  if (!obj) throw new HttpError(404, 'Photo missing');
  const ext = find.photo.split('.').pop();
  const key = `photos/${slug(find.title)}-${randomId(6)}.${ext}`;
  await env.BUCKET.put(key, await obj.arrayBuffer(), {
    httpMetadata: { contentType: obj.httpMetadata?.contentType || 'image/jpeg', cacheControl: 'public, max-age=31536000, immutable' },
  });
  const item = { id: randomId(8), photo: key, title: find.title, kind: 'Contributed find', place: find.place };
  await mutate(env, ARCHIVE_KEY, EMPTY_ARCHIVE, (a) => { a.uncut.push(item); });
  await mutate(env, FINDS_KEY, EMPTY_FINDS, (f) => { f.finds = f.finds.filter((x) => x.id !== id); });
  await env.BUCKET.delete(find.photo);
  return json({ uncut: item });
}

async function rejectFind(env, id) {
  const find = await mutate(env, FINDS_KEY, EMPTY_FINDS, (f) => {
    const i = f.finds.findIndex((x) => x.id === id);
    if (i < 0) throw new HttpError(404, 'Find not found');
    return f.finds.splice(i, 1)[0];
  });
  await env.BUCKET.delete(find.photo);
  return json({ deleted: id });
}

// ---------- images ----------

async function serveImage(request, env, url) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
  const key = decodeURIComponent(url.pathname.slice('/img/'.length));
  // Only published prefixes (photos-hd/ = the sharper copy of a photo, from its original; = straightened faces cut from photos; thumbs/ = greyscale crops; views/ = small colour copies of each whole photo); finds/ stay private until accepted.
  if (!/^(letters|photos|photos-hd|objects|thumbs|views)\/[^/]+$/u.test(key) || key.includes('..')) return new Response('Not found', { status: 404 });

  const obj = await env.BUCKET.get(key, { onlyIf: request.headers });
  if (!obj) return new Response('Not found', { status: 404 });

  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set('etag', obj.httpEtag);
  headers.set('x-content-type-options', 'nosniff');
  headers.set('cache-control', 'public, max-age=31536000, immutable');
  if (key.endsWith('.svg')) headers.set('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
  // A conditional request that matched returns metadata without a body.
  if (!('body' in obj)) return new Response(null, { status: 304, headers });
  return new Response(request.method === 'HEAD' ? null : obj.body, { headers });
}
