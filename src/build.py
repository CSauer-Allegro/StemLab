#!/usr/bin/env python3
"""Assemble StemLab into one self-contained index.html.
Usage: python3 build.py [--edition student|teacher] [--out DIR]
Parts: app.css, body.html, stretch.js (Signalsmith Stretch, MIT, patched for file://), app.js
"""
import argparse, base64, os, pathlib

VERSION = "0.2.0"
HERE = pathlib.Path(__file__).parent

ap = argparse.ArgumentParser()
ap.add_argument("--edition", default="student", choices=["student", "teacher"])
ap.add_argument("--out", default=str(HERE.parent / "dist"))
a = ap.parse_args()

css = (HERE / "app.css").read_text()
body = (HERE / "body.html").read_text()
stretch = (HERE / "stretch.js").read_text()
app = (HERE / "app.js").read_text()
for name, s in [("stretch", stretch), ("app", app)]:
    assert "</script" not in s.lower(), name + " contains </script"

fav = (HERE / "favicon.svg").read_text().strip()
fav_uri = "data:image/svg+xml;base64," + base64.b64encode(fav.encode()).decode()

html = f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>StemLab Player</title>
<meta name="description" content="Practise with the band: mute, solo and slow down song stems. Free, no install, nothing uploaded.">
<meta name="theme-color" content="#16191e">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="StemLab">
<link rel="icon" type="image/svg+xml" href="{fav_uri}">
<link rel="apple-touch-icon" href="icons/apple-touch-icon.png">
<link rel="manifest" href="manifest.webmanifest">
<style>
{css}
</style>
</head>
<body>
{body}
<script>
/* Signalsmith Stretch (https://signalsmith-audio.co.uk/code/stretch/) — MIT License, (c) Geraint Luff / Signalsmith Audio */
{stretch}
</script>
<script>
{app}
</script>
</body>
</html>
"""
html = html.replace("__VERSION__", VERSION).replace("__EDITION__", a.edition)
out = pathlib.Path(a.out); out.mkdir(parents=True, exist_ok=True)
(out / "index.html").write_text(html)
import shutil, subprocess
for f in (HERE / "site").iterdir():
    shutil.copy(f, out / f.name)
# splitter assets: loaded only when someone starts a split
sp = out / "split"
if sp.exists(): shutil.rmtree(sp)
shutil.copytree(HERE / "vendor" / "unblend", sp / "unblend")
shutil.copytree(HERE / "vendor" / "ort", sp / "ort")
sw = (out / "sw.js").read_text().replace("stemlab-v0.1.0", "stemlab-v" + VERSION); (out / "sw.js").write_text(sw)
icons = out / "icons"; icons.mkdir(exist_ok=True)
svg = HERE / "favicon.svg"
for size, name in [(192, "icon-192.png"), (512, "icon-512.png"), (180, "apple-touch-icon.png")]:
    subprocess.run(["rsvg-convert", "-w", str(size), "-h", str(size), str(svg), "-o", str(icons / name)], check=True)
mask = fav.replace('rx="112"', 'rx="0"').replace('<g ', '<g transform="translate(51.2 51.2) scale(0.8)" ').replace('<rect x="330"', '<rect transform="translate(51.2 51.2) scale(0.8)" x="330"')
subprocess.run(["rsvg-convert", "-w", "512", "-h", "512", "-o", str(icons / "icon-maskable-512.png")], input=mask.encode(), check=True)
print(f"built {a.edition} v{VERSION}: {out/'index.html'} ({len(html.encode())/1024:.0f} KB)")
