# Write removed.html (every letter marked remove, drawn from its SVG, grouped by reason) and removed.csv.
import json, os, html, csv
HERE = os.path.dirname(os.path.abspath(__file__))
v = json.load(open(f'{HERE}/verdicts.json'))
b = json.load(open(f'{HERE}/removed-backup.json'))
order = ['fragment', 'wrong-char', 'noise', 'merged', 'outline', 'block']
b.sort(key=lambda x: (order.index(x['reason']), x['ch'].lower(), x['id']))
with open(f'{HERE}/removed.csv', 'w', newline='') as f:
    w = csv.writer(f); w.writerow(['id', 'label', 'source', 'reason', 'note'])
    for x in b: w.writerow([x['id'], x['ch'].lower() if x['lc'] else x['ch'], x['src'], x['reason'], v[x['id']].get('note', '')])
out = ['<!DOCTYPE html><meta charset="utf-8"><title>Letters to delete</title><style>',
       'body{background:#F1EEE6;color:#111;font:12px "IBM Plex Mono",monospace;margin:24px}h2{color:#1F3FBF;font-size:13px;margin:28px 0 8px}',
       '.g{display:flex;flex-wrap:wrap;gap:0}.c{width:132px;border:1px solid #111;margin:-1px 0 0 -1px;padding:6px}',
       '.c svg{display:block;width:100%;height:96px}.l{color:#1F3FBF;font-size:16px}.i{word-break:break-all;font-size:10px}</style>',
       f'<h1 style="font-size:14px">{len(b)} letters to delete</h1>']
for r in order:
    grp = [x for x in b if x['reason'] == r]
    out.append(f'<h2>{r} · {len(grp)}</h2><div class="g">')
    for x in grp:
        svg = x['svg'].replace('<svg ', '<svg preserveAspectRatio="xMidYMid meet" ', 1)
        lab = x['ch'].lower() if x['lc'] else x['ch']
        note = html.escape(v[x['id']].get('note', ''))
        out.append(f'<div class="c" title="{note}"><span class="l">{html.escape(lab)}</span>{svg}<div class="i">{html.escape(x["id"])}</div><div>{note}</div></div>')
    out.append('</div>')
open(f'{HERE}/removed.html', 'w').write('\n'.join(out))
print(len(b))
