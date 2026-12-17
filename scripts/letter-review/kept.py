# Write kept.html: every letter marked keep, drawn from its SVG, grouped by character (with an index).
# Usage: python kept.py <cache-dir>
import json, os, sys, html, collections
D = sys.argv[1]
HERE = os.path.dirname(os.path.abspath(__file__))
v = json.load(open(f'{HERE}/verdicts.json'))
arch = json.load(open(f'{D}/archive.json'))['letters']
lab = lambda l: l['ch'].lower() if l['lc'] else l['ch']
kept = [l for l in arch if v[l['id']]['verdict'] == 'keep']
groups = collections.defaultdict(list)
for l in kept: groups[lab(l)].append(l)
def key(c):  # A a B b ... then digits, then the rest
    return (0 if c.isalpha() and c.isascii() else 1 if c.isdigit() else 2, c.upper(), c.islower())
chars = sorted(groups, key=key)
out = ['<!DOCTYPE html><meta charset="utf-8"><title>Letters to keep</title><style>',
       'body{background:#F1EEE6;color:#111;font:12px "IBM Plex Mono",monospace;margin:24px}',
       'nav{position:sticky;top:0;background:#F1EEE6;padding:6px 0;border-bottom:1px solid #111;z-index:1}nav a{color:#1F3FBF;margin-right:8px;text-decoration:none}',
       'h2{color:#1F3FBF;font-size:20px;margin:28px 0 8px}h2 small{font-size:11px;color:#111}',
       '.g{display:flex;flex-wrap:wrap}.c{width:84px;border:1px solid #111;margin:-1px 0 0 -1px;padding:4px}',
       '.c svg{display:block;width:100%;height:64px}.i{word-break:break-all;font-size:8px;height:2.4em;overflow:hidden}</style>',
       f'<h1 style="font-size:14px">{len(kept)} letters to keep</h1><nav>' +
       ''.join(f'<a href="#c{i}">{html.escape(c)}</a>' for i, c in enumerate(chars)) + '</nav>']
for i, c in enumerate(chars):
    out.append(f'<h2 id="c{i}">{html.escape(c)} <small>{len(groups[c])}</small></h2><div class="g">')
    for l in groups[c]:
        svg = open(f"{D}/svg/{l['id']}.svg").read().replace('<svg ', '<svg loading="lazy" preserveAspectRatio="xMidYMid meet" ', 1)
        out.append(f'<div class="c" title="{html.escape(l["id"])}">{svg}<div class="i">{html.escape(l["id"])}</div></div>')
    out.append('</div>')
open(f'{HERE}/kept.html', 'w').write('\n'.join(out))
print(len(kept), 'kept,', len(chars), 'characters')
