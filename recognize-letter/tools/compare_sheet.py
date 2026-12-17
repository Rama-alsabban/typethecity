"""Build a self-contained HTML sheet: old pipeline (RapidOCR + threshold) vs new
(Apple Vision cross-checked with RapidOCR + SAM 2 masks), per photo.
Usage: python tools/compare_sheet.py [output-dir-new] [sheet.html]"""
import base64, html, io, json, sys
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OLD = ROOT / "output"
NEW = ROOT / (sys.argv[1] if len(sys.argv) > 1 else "output-vision-sam")
DEST = Path(sys.argv[2]) if len(sys.argv) > 2 else NEW / "compare.html"

def jpg64(p, side=900):
    im = Image.open(p); im.thumbnail((side, side))
    b = io.BytesIO(); im.convert("RGB").save(b, "JPEG", quality=72)
    return "data:image/jpeg;base64," + base64.b64encode(b.getvalue()).decode()

def cells(cands, base):
    out = []
    for c in cands:
        f = base / c["svg"]
        if not f.exists():
            continue
        svg = f.read_text()
        svg = svg.replace('fill="#000"', 'fill="currentColor"').replace("<svg ", '<svg preserveAspectRatio="xMidYMax meet" ', 1)
        trust = "low" if c["low_confidence"] else "ok"
        sam = " sam" if "+sam" in c.get("method", "") else ""
        label = c["raw"]
        out.append(f'<figure class="{trust}{sam}" title="{html.escape(c["id"])} · {c["confidence"]:.2f} · {html.escape(c.get("method",""))}">{svg}<figcaption>{html.escape(label)}</figcaption></figure>')
    return "".join(out)

sections, tot = [], {"old": 0, "new": 0, "old_ok": 0, "new_ok": 0, "sam": 0}
for f in sorted(NEW.glob("*/candidates.json")):
    new = json.loads(f.read_text()); stem = new["stem"]
    if not (NEW / stem / "preview.jpg").exists():
        continue  # half-written run
    oldf = OLD / stem / "candidates.json"
    old = json.loads(oldf.read_text()) if oldf.exists() else {"candidates": []}
    oc, nc = old["candidates"], new["candidates"]
    tot["old"] += len(oc); tot["new"] += len(nc)
    tot["old_ok"] += sum(not c["low_confidence"] for c in oc); tot["new_ok"] += sum(not c["low_confidence"] for c in nc)
    tot["sam"] += sum("+sam" in c.get("method", "") for c in nc)
    lines = " · ".join(f'{html.escape(l["text"])} <i>{l.get("engines","")}</i>' for l in new["ocr_lines"][:14])
    sections.append(f"""
<section>
  <h2>{html.escape(new["source"])}</h2>
  <div class="pair">
    <div><h3>Old · RapidOCR + threshold</h3><img src="{jpg64(OLD/stem/'preview.jpg') if (OLD/stem/'preview.jpg').exists() else ''}"><p>{len(oc)} letters · {sum(not c['low_confidence'] for c in oc)} trusted</p><div class="grid">{cells(oc, OLD)}</div></div>
    <div><h3>New · Apple Vision ✕ RapidOCR + SAM 2</h3><img src="{jpg64(NEW/stem/'preview.jpg')}"><p>{len(nc)} letters · {sum(not c['low_confidence'] for c in nc)} trusted · {sum('+sam' in c.get('method','') for c in nc)} cut by SAM 2</p><div class="grid">{cells(nc, NEW)}</div></div>
  </div>
  <p class="lines">Lines read: {lines}</p>
</section>""")

DEST.write_text(f"""<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Letter recognizer: old vs Apple Vision + SAM 2</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
:root{{--paper:#F1EEE6;--ink:#111;--blue:#1F3FBF}}
body{{margin:0;background:var(--paper);color:var(--ink);font:13px/1.45 "IBM Plex Mono",ui-monospace,Menlo,monospace;padding:24px}}
h1{{font-size:15px;font-weight:500;text-transform:uppercase;letter-spacing:.06em;margin:0 0 6px}}
.key{{margin:0 0 24px}} .key b{{color:var(--blue)}}
section{{border-top:1px solid var(--ink);padding:18px 0 28px}}
h2{{font-size:13px;font-weight:500;margin:0 0 12px}} h3{{font-size:10px;letter-spacing:.1em;text-transform:uppercase;margin:0 0 8px;font-weight:500}}
.pair{{display:grid;grid-template-columns:1fr 1fr;gap:24px}} .pair img{{width:100%;display:block;border:1px solid var(--ink)}}
.grid{{display:flex;flex-wrap:wrap;gap:0;border-top:1px solid var(--ink);border-left:1px solid var(--ink)}}
figure{{margin:0;width:64px;height:86px;border-right:1px solid var(--ink);border-bottom:1px solid var(--ink);display:grid;grid-template-rows:1fr auto;padding:6px 6px 2px}}
figure svg{{width:100%;height:100%}} figcaption{{font-size:10px;text-align:center}}
figure.low{{color:var(--blue)}} figure.low figcaption::after{{content:" ?"}}
.lines{{font-size:11px}} .lines i{{font-style:normal;color:var(--blue)}}
@media(max-width:800px){{.pair{{grid-template-columns:1fr}}}}
</style></head><body>
<h1>Letter recognizer · old vs Apple Vision + SAM 2</h1>
<p class="key">Ink = trusted (both engines agree, clean cut). <b>Blue ?</b> = sent to review. Hover a letter for its id, confidence and method.<br>
Totals so far: old {tot['old']} letters ({tot['old_ok']} trusted) · new {tot['new']} letters ({tot['new_ok']} trusted, {tot['sam']} cut by SAM 2) · {len(sections)} photo(s).</p>
{''.join(sections)}
</body></html>""")
print(DEST, len(sections), "photos", tot)
