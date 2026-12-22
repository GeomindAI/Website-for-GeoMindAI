#!/usr/bin/env python3
"""Make the small brand images used by the site.

    py -3 -I _src/tools/make_images.py

Writes into assets/images/:
  contours.svg          seamless contour-line pattern (background texture)
  rami-haider.webp      founder photo, cropped from assets/rami-haider.png
  favicon-48.png, apple-touch-icon.png, logo-512.png   from assets/Logo.svg
"""
import io
import pathlib

import numpy as np
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = ROOT / "assets" / "images"
OUT.mkdir(parents=True, exist_ok=True)


def contours(width=1200, height=900, levels=15, seed=11):
    """Contour lines of a smooth periodic surface, so the tile repeats without seams."""
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    rng = np.random.default_rng(seed)
    nx, ny = 361, 271
    x = np.linspace(0, 1, nx)
    y = np.linspace(0, 1, ny)
    X, Y = np.meshgrid(x, y)
    Z = np.zeros_like(X)
    for k in range(0, 4):
        for l in range(-3, 4):
            if k == 0 and l <= 0:
                continue
            amp = rng.normal() / (k * k + l * l) ** 1.05
            phase = rng.uniform(0, 2 * np.pi)
            Z += amp * np.sin(2 * np.pi * (k * X + l * Y) + phase)
    lo, hi = np.percentile(Z, [1, 99])
    lv = np.linspace(lo, hi, levels)
    fig = plt.figure()
    cs = plt.contour(X, Y, Z, levels=lv)
    segs_by_level = cs.allsegs
    plt.close(fig)

    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="0 0 {width} {height}" '
        'fill="none" stroke="#7cc4a3" stroke-linecap="round" stroke-linejoin="round">'
    ]
    for i, segs in enumerate(segs_by_level):
        index_line = i % 5 == 2
        d = []
        for seg in segs:
            if len(seg) < 4:
                continue
            pts = seg[::2] if len(seg) > 12 else seg
            if not np.allclose(pts[-1], seg[-1]):
                pts = np.vstack([pts, seg[-1]])
            coords = " ".join(f"{px * width:.1f} {py * height:.1f}" for px, py in pts)
            d.append("M" + coords)
        if d:
            parts.append(
                f'<path stroke-opacity="{0.26 if index_line else 0.13}" stroke-width="{1.15 if index_line else 0.8}" d="{" ".join(d)}"/>'
            )
    parts.append("</svg>")
    svg = "".join(parts)
    (OUT / "contours.svg").write_text(svg, encoding="utf-8")
    print("contours.svg", round(len(svg) / 1024, 1), "KB")


def founder_photo():
    src = Image.open(ROOT / "assets" / "rami-haider.png").convert("RGB")
    # portrait crop around the face; leaves out the corner mark at the bottom right of the source
    box = (200, 60, 904, 834)
    im = src.crop(box)
    im.save(OUT / "rami-haider.webp", "WEBP", quality=84, method=6)
    print("rami-haider.webp", im.size, round((OUT / "rami-haider.webp").stat().st_size / 1024, 1), "KB")


def logo_pngs():
    import fitz  # PyMuPDF renders the SVG

    doc = fitz.open(str(ROOT / "assets" / "Logo.svg"))
    page = doc[0]
    zoom = 1024 / max(page.rect.width, page.rect.height)
    pix = page.get_pixmap(matrix=fitz.Matrix(zoom, zoom), alpha=True)
    logo = Image.open(io.BytesIO(pix.tobytes("png"))).convert("RGBA")

    def square(size, pad, bg=None):
        canvas = Image.new("RGBA", (size, size), bg or (0, 0, 0, 0))
        inner = size - 2 * pad
        im = logo.copy()
        im.thumbnail((inner, inner), Image.LANCZOS)
        canvas.alpha_composite(im, ((size - im.width) // 2, (size - im.height) // 2))
        return canvas

    square(48, 1).save(OUT / "favicon-48.png")
    square(180, 18, (11, 16, 18, 255)).convert("RGB").save(OUT / "apple-touch-icon.png")
    square(512, 16).save(OUT / "logo-512.png")
    print("favicon-48.png, apple-touch-icon.png, logo-512.png written")


if __name__ == "__main__":
    contours()
    founder_photo()
    logo_pngs()
