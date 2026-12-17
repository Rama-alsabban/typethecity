// The whole archive as Path2D outlines (/api/glyphs, one cached request), filled while it streams.
// Shared by the opening and the map. Letter units: each path sits in its own 0..w x 0..h box.
import { archiveTag } from './store.js';

export const paths = new Map();
let pack = null;
let packTag = null;
export function loadPack() {
  const tag = archiveTag();
  if (pack && packTag === tag) return pack;
  packTag = tag;
  pack = (async () => {
    const res = await fetch(`/api/glyphs?v=${encodeURIComponent(tag)}`);
    if (!res.ok || !res.body) throw new Error(`Glyphs failed to load (${res.status})`);
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let rest = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      const lines = (rest + value).split('\n');
      rest = lines.pop();
      for (const line of lines) addPath(line);
    }
    addPath(rest);
  })();
  pack.catch(() => { pack = null; });
  return pack;
}
function addPath(line) {
  const t = line.indexOf('\t');
  if (t > 0) paths.set(line.slice(0, t), new Path2D(line.slice(t + 1)));
}
