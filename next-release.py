"""Run once from a full Display Builder source folder before publishing a new build.
Uses Python 3, no dependencies. Deploy index.html and sw.js in the same commit,
along with the other changed files. No assets or saved displays are rewritten.
"""
from pathlib import Path
import re

root = Path(__file__).resolve().parent
page, worker = root / 'index.html', root / 'sw.js'
html, script = page.read_bytes(), worker.read_bytes()
marker = rb'const BUILD = ([0-9]+);'
numbers = re.findall(marker, script)
if len(numbers) != 1:
    raise SystemExit('Expected one build number in sw.js')
old = numbers[0]
new = str(int(old) + 1).encode('ascii')
# Check all markers before changing either file.
for pattern in (b'<meta name="app-build" content="%s">',
                b'href="manifest.webmanifest?v=%s"',
                b'</svg>v%s<span>'):
    if html.count(pattern % old) != 1:
        raise SystemExit('Build numbers disagree. Check index.html and sw.js.')
    html = html.replace(pattern % old, pattern % new)
script = re.sub(marker, b'const BUILD = ' + new + b';', script)
page.write_bytes(html)
worker.write_bytes(script)
print('Display Builder v' + new.decode() + ' ready. Publish index.html and sw.js together.')
