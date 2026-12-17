// API tests against a running Worker: `npm run dev` in one terminal, `npm test` in another.
// BASE and ADMIN_TOKEN can be overridden with env vars. Everything created here is deleted at the end.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const BASE = process.env.BASE || 'http://localhost:8787';
const TOKEN = process.env.ADMIN_TOKEN
  || readFileSync(new URL('../.dev.vars', import.meta.url), 'utf8').match(/ADMIN_TOKEN=(.*)/)?.[1]?.trim();
const auth = { authorization: `Bearer ${TOKEN}` };

// A plain grey PNG used as a stand-in upload. It is not a letter and is deleted after the run.
function pngBytes(w = 24, h = 24) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0;
  });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let i = 0; i < raw.length; i++) raw[i] = (i * 2654435761) >>> 24; // noise, so it does not compress to nothing
  for (let y = 0; y < h; y++) raw[y * (w * 3 + 1)] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const photo = () => new Blob([pngBytes()], { type: 'image/png' });

async function form(path, fields, { admin = true, method = 'POST' } = {}) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) { if (v instanceof Blob) fd.append(k, v, 'p.png'); else fd.append(k, v); }
  return fetch(`${BASE}/api/${path}`, { method, body: fd, headers: admin ? auth : {} });
}
const jsonReq = (path, body, method = 'POST') => fetch(`${BASE}/api/${path}`, { method, headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify(body) });

const created = { sources: [], uncut: [], finds: [] };
const SQUARE = 'M0 0L10 0L10 20L0 20ZM3 3L7 3L7 17L3 17Z';

before(async () => {
  const r = await fetch(`${BASE}/api/archive`).catch(() => null);
  assert.ok(r && r.ok, `Worker not reachable at ${BASE}. Start it with npm run dev`);
});

after(async () => {
  for (const id of created.sources) await fetch(`${BASE}/api/sources/${id}`, { method: 'DELETE', headers: auth });
  for (const id of created.uncut) await fetch(`${BASE}/api/uncut/${id}`, { method: 'DELETE', headers: auth });
  for (const id of created.finds) await fetch(`${BASE}/api/finds/${id}`, { method: 'DELETE', headers: auth });
});

test('static front-end is served with security headers', async () => {
  const r = await fetch(`${BASE}/`);
  assert.equal(r.status, 200);
  assert.match(await r.text(), /TYPE THE CITY/);
  assert.match(r.headers.get('content-security-policy') || '', /default-src 'self'/);
});

test('archive has the right shape and supports ETag', async () => {
  const r = await fetch(`${BASE}/api/archive`);
  const a = await r.json();
  for (const k of ['letters', 'sources', 'uncut']) assert.ok(Array.isArray(a[k]), k);
  const etag = r.headers.get('etag');
  assert.ok(etag);
  const r2 = await fetch(`${BASE}/api/archive`, { headers: { 'if-none-match': etag } });
  assert.equal(r2.status, 304);
});

test('admin routes reject a missing or wrong token', async () => {
  assert.equal((await fetch(`${BASE}/api/session`)).status, 401);
  assert.equal((await fetch(`${BASE}/api/session`, { headers: { authorization: 'Bearer nope' } })).status, 401);
  assert.equal((await fetch(`${BASE}/api/session`, { headers: auth })).status, 200);
  assert.equal((await form('sources', { title: 'X', photo: photo() }, { admin: false })).status, 401);
});

test('source → letters → svg → delete, full cycle', async () => {
  const r = await form('sources', { title: 'QA Test Sign', kind: 'Test', place: 'Nowhere', photo: photo() });
  assert.equal(r.status, 201);
  const { source } = await r.json();
  created.sources.push(source.id);
  assert.equal(source.id, 'qa-test-sign');
  assert.match(source.n, /^\d{2,}$/);

  const p = await fetch(`${BASE}/img/${source.photo}`);
  assert.equal(p.status, 200);
  assert.equal(p.headers.get('content-type'), 'image/png');

  const lr = await jsonReq('letters', { src: source.id, letters: [
    { ch: 'A', lc: false, w: 10, h: 20, d: SQUARE },
    { ch: 'a', lc: true, w: 10, h: 20, d: SQUARE },
    { ch: 'A', lc: false, w: 10, h: 20, d: SQUARE },
    { ch: '7', lc: true, w: 10, h: 20, d: SQUARE },
  ] });
  assert.equal(lr.status, 201);
  const { letters } = await lr.json();
  assert.deepEqual(letters.map((l) => l.id), ['Au_qa-test-sign_1', 'Al_qa-test-sign_1', 'Au_qa-test-sign_2', '7u_qa-test-sign_1']);
  assert.equal(letters[3].lc, false, 'digits are never lowercase');

  const svg = await fetch(`${BASE}/img/letters/Au_qa-test-sign_1.svg`);
  assert.equal(svg.status, 200);
  assert.equal(svg.headers.get('content-type'), 'image/svg+xml');
  assert.match(svg.headers.get('content-security-policy'), /sandbox/);
  const body = await svg.text();
  assert.ok(body.startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 20"'));
  assert.ok(body.includes(`d="${SQUARE}"`));

  const etag = svg.headers.get('etag');
  assert.equal((await fetch(`${BASE}/img/letters/Au_qa-test-sign_1.svg`, { headers: { 'if-none-match': etag } })).status, 304);

  const a = await (await fetch(`${BASE}/api/archive`)).json();
  assert.equal(a.letters.filter((l) => l.src === source.id).length, 4);
  assert.ok(!('d' in a.letters[0]), 'path data is not duplicated into the index');

  assert.equal((await fetch(`${BASE}/api/letters/Au_qa-test-sign_2`, { method: 'DELETE', headers: auth })).status, 200);
  assert.equal((await fetch(`${BASE}/img/letters/Au_qa-test-sign_2.svg`)).status, 404);
  // Next A gets a new number, never reusing a deleted one while a higher one exists.
  const again = await (await jsonReq('letters', { src: source.id, letters: [{ ch: 'A', w: 10, h: 20, d: SQUARE }] })).json();
  assert.equal(again.letters[0].id, 'Au_qa-test-sign_2');

  const second = await (await form('sources', { title: 'QA Test Sign', photo: photo() })).json();
  created.sources.push(second.source.id);
  assert.equal(second.source.id, 'qa-test-sign-2', 'duplicate titles get unique ids');

  const del = await fetch(`${BASE}/api/sources/${source.id}`, { method: 'DELETE', headers: auth });
  assert.equal(del.status, 200);
  assert.equal((await del.json()).letters, 4);
  assert.equal((await fetch(`${BASE}/img/letters/Au_qa-test-sign_1.svg`)).status, 404);
  assert.equal((await fetch(`${BASE}/img/${source.photo}`)).status, 404);
  created.sources.shift();
});

test('photo position: exact, validated, removable', async () => {
  const { source } = await (await form('sources', { title: 'QA Street', photo: photo() })).json();
  created.sources.push(source.id);
  const patch = (body) => jsonReq(`sources/${source.id}`, body, 'PATCH');
  const r = await patch({ street: { lat: 41.3926781, lng: 2.1640119, heading: 215.44 } });
  assert.equal(r.status, 200);
  assert.deepEqual((await r.json()).source.street, { lat: 41.392678, lng: 2.164012, heading: 215.4 });
  assert.equal((await patch({ street: { lat: 40.4, lng: -3.7, heading: 0 } })).status, 400, 'outside Barcelona');
  assert.equal((await patch({ street: { lat: 41.39, lng: 2.16, heading: 0, pano: 'x"><' } })).status, 400, 'bad panorama id');
  const fixed = await (await patch({ street: { lat: 41.39, lng: 2.16, heading: 90, pitch: 6, pano: 'AbCdEfGh_123-xyz', fixed: true } })).json();
  assert.deepEqual(fixed.source.street, { lat: 41.39, lng: 2.16, heading: 90, pitch: 6, pano: 'AbCdEfGh_123-xyz', fixed: true });
  assert.equal((await patch({ street: null })).status, 200);
});

test('letters: bad input is rejected', async () => {
  const { source } = await (await form('sources', { title: 'QA Validation', photo: photo() })).json();
  created.sources.push(source.id);
  const bad = async (letter) => (await jsonReq('letters', { src: source.id, letters: [letter] })).status;
  assert.equal(await bad({ ch: 'A', w: 10, h: 10, d: 'M0 0"/><script>alert(1)</script>' }), 400, 'markup in path');
  assert.equal(await bad({ ch: '!', w: 10, h: 10, d: SQUARE }), 400, 'bad char');
  assert.equal(await bad({ ch: 'AB', w: 10, h: 10, d: SQUARE }), 400, 'two chars');
  assert.equal(await bad({ ch: 'A', w: 0, h: 10, d: SQUARE }), 400, 'zero width');
  assert.equal(await bad({ ch: 'A', w: 10, h: 99999, d: SQUARE }), 400, 'huge');
  assert.equal(await bad({ ch: 'A', w: 10, h: 10, d: '' }), 400, 'empty path');
  assert.equal((await jsonReq('letters', { src: 'nope', letters: [{ ch: 'A', w: 1, h: 1, d: SQUARE }] })).status, 404);
  assert.equal((await jsonReq('letters', { src: source.id, letters: [] })).status, 400);
  const r = await fetch(`${BASE}/api/letters`, { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: '{bad json' });
  assert.equal(r.status, 400);
  assert.equal((await jsonReq('letters', { src: source.id, letters: [{ ch: 'ñ', w: 10, h: 10, d: SQUARE }] })).status, 201, 'Ñ allowed');
  assert.equal((await jsonReq('letters', { src: source.id, letters: [{ ch: '✿', w: 10, h: 10, d: SQUARE }] })).status, 201, 'panot flower allowed');
  assert.equal((await jsonReq('letters', { src: source.id, letters: [{ ch: 'Ó', lc: true, w: 10, h: 10, d: SQUARE }] })).status, 201, 'accented vowel allowed');
  assert.equal((await jsonReq('letters', { src: source.id, letters: [{ ch: 'Ő', w: 10, h: 10, d: SQUARE }] })).status, 400, 'other accents refused');
});

test('sources: map position is kept inside Barcelona and rounded to 50 m', async () => {
  const { source } = await (await form('sources', { title: 'QA Place', photo: photo() })).json();
  created.sources.push(source.id);
  const patch = (body) => jsonReq(`sources/${source.id}`, body, 'PATCH');
  assert.equal((await patch({ at: [1, 2] })).status, 400, 'outside the city');
  const r = await patch({ at: [430123, 4583371], place: 'el Raval', district: 'Ciutat Vella' });
  assert.equal(r.status, 200);
  const { source: s } = await r.json();
  assert.deepEqual(s.at, [430100, 4583350]);
  assert.equal(s.place, 'el Raval');
  assert.equal(s.district, 'Ciutat Vella');
  assert.equal((await patch({ crop: [0.5, 0.5, 0.2, 0.9] })).status, 400, 'crop inside out');
  const c = await (await patch({ crop: [0.1, 0.2, 0.51234, 0.9] })).json();
  assert.deepEqual(c.source.crop, [0.1, 0.2, 0.512, 0.9]);
});

test('sources: hand-written notes are cleaned, capped and cleared', async () => {
  const { source } = await (await form('sources', { title: 'QA Notes', photo: photo() })).json();
  created.sources.push(source.id);
  const patch = (body) => jsonReq(`sources/${source.id}`, body, 'PATCH');
  const r = await patch({ about: 'A tiled <b>sign</b>  from 1920.', address: 'Carrer de Ferran', material: 'Ceramic tile', technique: 'x'.repeat(200) });
  assert.equal(r.status, 200);
  const { source: s } = await r.json();
  assert.equal(s.about, 'A tiled bsign/b from 1920.');
  assert.equal(s.address, 'Carrer de Ferran');
  assert.equal(s.material, 'Ceramic tile');
  assert.equal(s.technique.length, 60);
  const { source: t } = await (await patch({ about: '', material: null })).json();
  assert.equal(t.about, undefined);
  assert.equal(t.material, undefined);
  assert.equal(t.address, 'Carrer de Ferran');
});

test('sources: the hd link takes only a photos-hd key', async () => {
  const { source } = await (await form('sources', { title: 'QA HD', photo: photo() })).json();
  created.sources.push(source.id);
  const patch = (body) => jsonReq(`sources/${source.id}`, body, 'PATCH');
  assert.equal((await patch({ hd: 'finds/secret.jpg' })).status, 400, 'private prefix');
  assert.equal((await patch({ hd: 'photos-hd/../x.jpg' })).status, 400, 'climbing out');
  const { source: s } = await (await patch({ hd: 'photos-hd/qa-hd-a1b2c3.jpg' })).json();
  assert.equal(s.hd, 'photos-hd/qa-hd-a1b2c3.jpg');
  const { source: t } = await (await patch({ hd: null })).json();
  assert.equal(t.hd, undefined);
});

test('uploads: only real images are accepted', async () => {
  const fake = new Blob([Buffer.from('<html>not an image</html>'.repeat(20))], { type: 'image/png' });
  assert.equal((await form('sources', { title: 'Fake', photo: fake })).status, 415);
  assert.equal((await form('sources', { title: '', photo: photo() })).status, 400);
  assert.equal((await form('sources', { title: 'No photo' })).status, 400);
  const big = new Blob([new Uint8Array(11 * 1024 * 1024)], { type: 'image/png' });
  assert.equal((await form('sources', { title: 'Big', photo: big })).status, 413);
});

test('finds: public submit, private photo, accept → uncut → source', async () => {
  const r = await form('finds', { title: 'QA Find', place: 'Gràcia', note: 'Test', lat: '41.40', lng: '2.15', photo: photo() }, { admin: false });
  assert.equal(r.status, 201);
  const { received } = await r.json();
  created.finds.push(received);

  assert.equal((await fetch(`${BASE}/api/finds`)).status, 401, 'list is admin only');
  const { finds } = await (await fetch(`${BASE}/api/finds`, { headers: auth })).json();
  const f = finds.find((x) => x.id === received);
  assert.ok(f);
  assert.deepEqual(f.geo, { lat: 41.4, lng: 2.15 });
  assert.equal((await fetch(`${BASE}/img/${f.photo}`)).status, 404, 'pending photos are not public');
  assert.equal((await fetch(`${BASE}/api/finds/${received}/photo`, { headers: auth })).status, 200);

  const acc = await fetch(`${BASE}/api/finds/${received}/accept`, { method: 'POST', headers: auth });
  assert.equal(acc.status, 200);
  const { uncut } = await acc.json();
  created.finds.pop();
  assert.equal((await fetch(`${BASE}/img/${uncut.photo}`)).status, 200);

  // Cutting an uncut photo turns it into a source and removes it from the strip.
  const sr = await form('sources', { title: 'QA Find', fromUncut: uncut.id });
  assert.equal(sr.status, 201);
  const { source } = await sr.json();
  created.sources.push(source.id);
  assert.equal(source.photo, uncut.photo);
  const a = await (await fetch(`${BASE}/api/archive`)).json();
  assert.ok(!a.uncut.some((u) => u.id === uncut.id));

  const r2 = await form('finds', { title: 'QA Reject', photo: photo() }, { admin: false });
  const id2 = (await r2.json()).received;
  assert.equal((await fetch(`${BASE}/api/finds/${id2}`, { method: 'DELETE', headers: auth })).status, 200);
  assert.equal((await fetch(`${BASE}/api/finds/${id2}`, { method: 'DELETE', headers: auth })).status, 404);
});

test('uncut photos: add and delete', async () => {
  const r = await form('uncut', { title: 'QA Uncut', kind: 'Tin shelf', photo: photo() });
  assert.equal(r.status, 201);
  const { uncut } = await r.json();
  assert.equal((await fetch(`${BASE}/api/uncut/${uncut.id}`, { method: 'DELETE', headers: auth })).status, 200);
  assert.equal((await fetch(`${BASE}/img/${uncut.photo}`)).status, 404);
});

test('image route refuses traversal and unknown prefixes', async () => {
  for (const p of ['/img/index/archive.json', '/img/letters/../index/archive.json', '/img/finds/x.png', '/img/letters/a/b.svg', '/img/%2e%2e/x']) {
    assert.equal((await fetch(`${BASE}${p}`)).status, 404, p);
  }
  assert.equal((await fetch(`${BASE}/img/letters/x.svg`, { method: 'POST' })).status, 405);
  assert.equal((await fetch(`${BASE}/api/nothing`, { headers: auth })).status, 404);
});

test('concurrent letter saves do not lose entries', async () => {
  const { source } = await (await form('sources', { title: 'QA Race', photo: photo() })).json();
  created.sources.push(source.id);
  const results = await Promise.all(Array.from({ length: 6 }, () => jsonReq('letters', { src: source.id, letters: [{ ch: 'R', w: 10, h: 20, d: SQUARE }] })));
  const ok = results.filter((r) => r.status === 201).length;
  const a = await (await fetch(`${BASE}/api/archive`)).json();
  const ids = a.letters.filter((l) => l.src === source.id).map((l) => l.id);
  assert.equal(ids.length, ok, 'every successful save is in the index');
  assert.equal(new Set(ids).size, ids.length, 'no duplicate ids');
  assert.ok(ok >= 5, `at least 5 of 6 concurrent saves succeed (got ${ok})`);
});

test('glyph pack: one line per letter, versioned by the archive etag', async () => {
  const archive = await fetch(`${BASE}/api/archive`);
  const { letters } = await archive.json();
  const tag = (archive.headers.get('etag') || '').replace(/[^\w-]/g, '');
  const res = await fetch(`${BASE}/api/glyphs?v=${tag}`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('x-archive-version'), tag);
  assert.match(res.headers.get('cache-control'), /immutable/);
  const lines = (await res.text()).split('\n').filter(Boolean);
  assert.equal(lines.length, letters.length);
  const ids = new Set(letters.map((l) => l.id));
  for (const line of lines.slice(0, 50)) {
    const [id, d] = line.split('\t');
    assert.ok(ids.has(id), `unknown id ${id}`);
    assert.match(d, /^[MLQCZmlqcz0-9 .,\-]+$/);
  }
  const again = await fetch(`${BASE}/api/glyphs`, { headers: { 'if-none-match': res.headers.get('etag') } });
  assert.equal(again.status, 304);
});

test('sources: reading order and a new photo', async () => {
  const { source } = await (await form('sources', { title: 'QA Order', photo: photo() })).json();
  created.sources.push(source.id);
  await jsonReq('letters', { src: source.id, letters: [{ ch: 'A', w: 10, h: 20, d: SQUARE }, { ch: 'B', lc: true, w: 10, h: 20, d: SQUARE }] });
  const patch = (seq) => fetch(`${BASE}/api/sources/${source.id}`, { method: 'PATCH', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify({ seq }) });
  const ok = await patch('Au1._.Bl1/Au1');
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).source.seq, 'Au1._.Bl1/Au1');
  assert.equal((await patch('Au1.Cu1')).status, 400, 'letter not in this source');
  assert.equal((await patch('Au1.<b>')).status, 400, 'junk token');
  const feat = (featured) => fetch(`${BASE}/api/sources/${source.id}`, { method: 'PATCH', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify({ featured }) });
  assert.equal((await (await feat(true)).json()).source.featured, true);
  assert.equal((await (await feat(false)).json()).source.featured, undefined);
  assert.equal((await feat('yes')).status, 400, 'featured is a boolean');
  const r = await form(`sources/${source.id}/photo`, { photo: photo() }, { method: 'PUT' });
  assert.equal(r.status, 200);
  const { source: s2 } = await r.json();
  assert.notEqual(s2.photo, source.photo);
  assert.equal(s2.seq, 'Au1._.Bl1/Au1', 'letters and order stay');
  assert.equal((await fetch(`${BASE}/img/${source.photo}`)).status, 404, 'old photo removed');
  assert.equal((await fetch(`${BASE}/img/${s2.photo}`)).status, 200);
});
