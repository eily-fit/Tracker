"""Writes sw.js with the list of every app file and the app version.
Run before each push: a new version means a new sw.js, so phones take the whole new set at once."""
import os, re, json
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ver = re.search(r"VERSION = '([^']+)'", open(os.path.join(ROOT, 'js/config.js')).read()).group(1)
files = ['./']
for d, _, fs in os.walk(ROOT):
    rel = os.path.relpath(d, ROOT)
    if rel.split(os.sep)[0] in ('server', 'tools', '.git'): continue
    for f in fs:
        if f == 'sw.js' or f.startswith('.') or f.endswith('.md'): continue
        p = os.path.normpath(os.path.join(rel, f)).replace(os.sep, '/')
        if p.startswith('icons/icon-'): continue
        files.append(p)
files.sort()
tpl = open(os.path.join(ROOT, 'tools/sw-template.js')).read()
open(os.path.join(ROOT, 'sw.js'), 'w').write(tpl.replace("'__VERSION__'", json.dumps(ver)).replace('__FILES__', json.dumps(files, ensure_ascii=False)))
print('sw.js', ver, len(files), 'files')
