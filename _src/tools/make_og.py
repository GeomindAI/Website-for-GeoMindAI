#!/usr/bin/env python3
"""
Render the share card (_src/tools/og.html) to assets/images/og-card.jpg, 1200 x 630.

Needs the local preview server and Chrome:
    py -3 -I -m http.server 8791 --bind 127.0.0.1        (from the site folder, in another terminal)
    py -3 -I _src/tools/make_og.py [work folder]

Chrome runs headless with its own throw-away profile in the work folder, so it does
not touch the browser you use.
"""
import os
import subprocess
import sys
import tempfile

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.abspath(os.path.join(HERE, "..", ".."))
URL = "http://127.0.0.1:8791/_src/tools/og.html"
CHROME = [
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
]


def main():
    work = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else tempfile.mkdtemp(prefix="og-")
    os.makedirs(work, exist_ok=True)
    browser = next((p for p in CHROME if os.path.isfile(p)), None)
    if not browser:
        sys.exit("Chrome or Edge not found")
    shot = os.path.join(work, "og.png")
    if os.path.exists(shot):
        os.remove(shot)
    subprocess.run([
        browser, "--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run",
        "--no-default-browser-check", "--user-data-dir=" + os.path.join(work, "profile"),
        "--window-size=1200,630", "--force-device-scale-factor=2", "--virtual-time-budget=8000",
        "--screenshot=" + shot, URL,
    ], check=True, timeout=120, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    if not os.path.isfile(shot):
        sys.exit("the browser wrote no screenshot")
    img = Image.open(shot).convert("RGB")
    print("screenshot:", img.size)
    img = img.resize((1200, 630), Image.LANCZOS)
    out = os.path.join(SITE, "assets", "images", "og-card.jpg")
    img.save(out, "JPEG", quality=88, optimize=True, progressive=True)
    print("wrote %s  %d x %d  %.0f KB" % (os.path.relpath(out, SITE), img.width, img.height, os.path.getsize(out) / 1024.0))


if __name__ == "__main__":
    main()
