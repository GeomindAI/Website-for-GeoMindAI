#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Static data for the Quebec prospectivity demo (no database needed).

Reads the model's grid (map2026_fused.csv: one row per 1 km lattice point in
EPSG:32198, with a rank from 0 to 1 among all cells in {metal}_prob, and in
{metal}_pred 0, 1 = best 10% or 2 = best 2%, for AU, AG, CU, CO, NI) and writes everything the map page loads:

  assets/MPM/grid/b{bx}_{by}.bin               64 x 64 cell blocks for "analyse an area"
  js/prospectivity-data.js                     the module that reads those blocks
  assets/MPM/overlays/{au,ag,cu,co,ni}.webp    probability overlays (Web Mercator)
  assets/MPM/overlays/{metal}-{1024,512}.webp  the same, smaller, for the zoomed-out map
  assets/MPM/overlays/geology.webp             bedrock geology, same bounds
  assets/MPM/overlays/faults.txt               fault traces as lines, thinned for the browser
  assets/images/prospectivity-preview.webp     teaser image (Lambert, north up)

Usage (from anywhere):
  py -3 -I _src/data/build_demo_data.py                        everything
  py -3 -I _src/data/build_demo_data.py --only validate        only the projection checks
  py -3 -I _src/data/build_demo_data.py --only blocks,js       some steps
  py -3 -I _src/data/build_demo_data.py --only none --write-test-cases cases.json
        expected answers for _src/data/test_grid.mjs, computed straight from the CSV

Steps: validate, blocks, js, overlays, overviews, context, teaser.
Needs numpy, pandas, Pillow (scipy only for --write-test-cases). pyproj is not
needed: EPSG:32198 is implemented below and checked in the validate step.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import re
import sys
import time

import numpy as np
import pandas as pd
from PIL import Image, ImageDraw

Image.MAX_IMAGE_PIXELS = None

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.abspath(os.path.join(HERE, "..", ".."))
# Made by final_train2.py and merge2.py in GeoMind-outreach. The old output_fused.csv holds probabilities, not ranks: do not use it.
DEFAULT_CSV = os.path.abspath(os.path.join(
    SITE, "..", "GeoMind-outreach", "mpm-retest", "map2026", "map2026_fused.csv"))

METALS = ["AU", "AG", "CU", "CO", "NI"]
CELL = 1000.0            # lattice spacing in metres
BLOCK = 64               # cells per block side
PLANE = BLOCK * BLOCK    # cells per block
BLOCK_BYTES = 7 * PLANE  # 2 flag planes + 5 probability planes

OVERLAY_WIDTH = 2048     # probability overlays
OVERLAY_LEVELS = 128     # colour steps in the probability overlays (a power of two up to 256)
OVERVIEW_WIDTHS = (1024, 512)   # smaller copies for the zoomed-out map (highest value per pixel)
CONTEXT_WIDTH = 3072     # geology
FAULT_TOLERANCE_M = 120.0   # fault traces are thinned to this (Douglas-Peucker) for the browser
TEASER_SIZE = (940, 1040)
TEASER_METAL = "NI"      # nickel: the Raglan belt and the Labrador Trough stand out
TEASER_BG = (12, 17, 19)
TEASER_FOOTPRINT = (30, 41, 46)

# Colour ramp of the overlays: (rank of the cell in Quebec, R, G, B, alpha).
# Linear between stops, constant above the last one. The same stops are used
# for all five metals so the maps can be compared with each other.
# The lower half is a faint slate wash that only shows where the model has an
# answer. Strong colour starts at the best 10%.
STOPS = [
    (0.00, 148, 163, 184, 40),
    (0.50, 148, 163, 184, 40),
    (0.80, 236, 226, 180, 80),
    (0.90, 251, 191, 36, 165),
    (0.95, 239, 108, 35, 210),
    (0.98, 200, 30, 45, 232),
    (1.00, 120, 10, 90, 242),
]


# --------------------------------------------------------------------------
# EPSG:32198  NAD83 / Quebec Lambert
# Lambert Conformal Conic with two standard parallels on GRS80
# (Snyder, "Map Projections: A Working Manual", eq. 15-1 to 15-11).
# --------------------------------------------------------------------------
GRS80_A = 6378137.0
GRS80_F = 1.0 / 298.257222101
E2 = 2.0 * GRS80_F - GRS80_F * GRS80_F
ECC = math.sqrt(E2)
LAT_1 = math.radians(60.0)
LAT_2 = math.radians(46.0)
LAT_0 = math.radians(44.0)
LON_0 = math.radians(-68.5)


def _m(phi):
    s = np.sin(phi)
    return np.cos(phi) / np.sqrt(1.0 - E2 * s * s)


def _t(phi):
    s = np.sin(phi)
    return np.tan(np.pi / 4.0 - phi / 2.0) / ((1.0 - ECC * s) / (1.0 + ECC * s)) ** (ECC / 2.0)


LCC_N = float(np.log(_m(LAT_1) / _m(LAT_2)) / np.log(_t(LAT_1) / _t(LAT_2)))
LCC_F = float(_m(LAT_1) / (LCC_N * _t(LAT_1) ** LCC_N))
LCC_RHO0 = float(GRS80_A * LCC_F * _t(LAT_0) ** LCC_N)


def lcc_forward(lat_deg, lng_deg):
    """Degrees -> (easting, northing) in metres."""
    phi = np.radians(np.asarray(lat_deg, dtype=float))
    lam = np.radians(np.asarray(lng_deg, dtype=float))
    rho = GRS80_A * LCC_F * _t(phi) ** LCC_N
    theta = LCC_N * (lam - LON_0)
    return rho * np.sin(theta), LCC_RHO0 - rho * np.cos(theta)


def lcc_inverse(easting, northing):
    """(easting, northing) in metres -> (lat, lng) in degrees."""
    x = np.asarray(easting, dtype=float)
    dy = LCC_RHO0 - np.asarray(northing, dtype=float)
    rho = np.hypot(x, dy)                      # the cone constant is positive here
    theta = np.arctan2(x, dy)
    t = (rho / (GRS80_A * LCC_F)) ** (1.0 / LCC_N)
    phi = np.pi / 2.0 - 2.0 * np.arctan(t)
    for _ in range(8):                         # converges to machine precision in 4-5 rounds
        s = np.sin(phi)
        phi = np.pi / 2.0 - 2.0 * np.arctan(t * ((1.0 - ECC * s) / (1.0 + ECC * s)) ** (ECC / 2.0))
    return np.degrees(phi), np.degrees(theta / LCC_N + LON_0)


def merc_y(lat_deg):
    """Web Mercator y (unit sphere) of a latitude in degrees."""
    return np.log(np.tan(np.pi / 4.0 + np.radians(np.asarray(lat_deg, dtype=float)) / 2.0))


# --------------------------------------------------------------------------
# The grid
# --------------------------------------------------------------------------
class Grid:
    """The lattice as arrays indexed [row, col]; row grows north, col grows east."""

    def __init__(self, df):
        need = ["Easting", "Northing"] + [m + s for m in METALS for s in ("_pred", "_prob")]
        missing = [c for c in need if c not in df.columns]
        if missing:
            sys.exit("CSV is missing columns: " + ", ".join(missing))
        self.df = df
        e = df["Easting"].to_numpy(float)
        n = df["Northing"].to_numpy(float)
        self.e0, self.n0 = float(e.min()), float(n.min())
        col = np.rint((e - self.e0) / CELL).astype(np.int64)
        row = np.rint((n - self.n0) / CELL).astype(np.int64)
        off = max(float(np.abs(e - (self.e0 + col * CELL)).max()),
                  float(np.abs(n - (self.n0 + row * CELL)).max()))
        if off > 0.01:
            sys.exit("The points are not on a regular %g m lattice (worst offset %.3f m)" % (CELL, off))
        self.cols, self.rows = int(col.max()) + 1, int(row.max()) + 1
        # A few lattice positions occur two or three times in the model output
        # (same predictions, probabilities equal or nearly so). A cell holds one
        # value: keep the first row of each position, in file order.
        _, first = np.unique(row * self.cols + col, return_index=True)
        first.sort()
        self.rows_read = len(df)
        self.duplicates = len(df) - len(first)
        if self.duplicates:
            df = df.iloc[first].reset_index(drop=True)
            col, row = col[first], row[first]
            self.df = df
        self.col, self.row = col, row
        self.has = np.zeros((self.rows, self.cols), bool)
        self.has[row, col] = True
        assert int(self.has.sum()) == len(df)
        self.pred = np.zeros((len(METALS), self.rows, self.cols), np.uint8)
        self.prob8 = np.zeros((len(METALS), self.rows, self.cols), np.uint8)
        for k, metal in enumerate(METALS):
            pred = df[metal + "_pred"].to_numpy()
            prob = df[metal + "_prob"].to_numpy(float)
            if not np.isin(pred, (0, 1, 2)).all():
                sys.exit(metal + "_pred holds values other than 0, 1, 2")
            if prob.min() < 0.0 or prob.max() > 1.0:
                sys.exit(metal + "_prob is outside 0..1")
            if abs((pred >= 1).mean() - 0.1) > 0.005:
                sys.exit(metal + "_pred does not mark the best 10%: this is not the ranked file")
            self.pred[k, row, col] = pred
            self.prob8[k, row, col] = np.floor(prob * 255.0 + 0.5).astype(np.uint8)
        self.total = len(df)

    def data_bounds(self):
        """south, west, north, east of the cell footprints (outer edges), degrees."""
        e = self.e0 + self.col * CELL
        n = self.n0 + self.row * CELL
        lats, lngs = [], []
        for de, dn in ((-0.5, -0.5), (0.5, -0.5), (0.5, 0.5), (-0.5, 0.5)):
            lat, lng = lcc_inverse(e + de * CELL, n + dn * CELL)
            lats.append((lat.min(), lat.max()))
            lngs.append((lng.min(), lng.max()))
        return (float(min(a for a, _ in lats)), float(min(a for a, _ in lngs)),
                float(max(b for _, b in lats)), float(max(b for _, b in lngs)))

    def overlay_bounds(self):
        """Data bounds rounded outward to 0.01 degree: south, west, north, east."""
        s, w, n, e = self.data_bounds()
        return (math.floor(s * 100) / 100.0, math.floor(w * 100) / 100.0,
                math.ceil(n * 100) / 100.0, math.ceil(e * 100) / 100.0)

    def counts(self):
        out = {}
        for k, metal in enumerate(METALS):
            p = self.pred[k][self.has]
            out[metal] = {"flagged": int((p >= 1).sum()), "both": int((p == 2).sum())}
        return out


def load_grid(csv_path):
    t = time.time()
    if not os.path.isfile(csv_path):
        sys.exit("Prediction grid not found: " + csv_path)
    grid = Grid(pd.read_csv(csv_path))
    grid.csv_path = csv_path
    print("grid: %d rows read, %d repeated positions dropped, %d cells; lattice %d cols x %d rows, "
          "e0=%.3f n0=%.3f  (%.1f s)"
          % (grid.rows_read, grid.duplicates, grid.total, grid.cols, grid.rows, grid.e0, grid.n0,
             time.time() - t))
    return grid


def mercator_axes(bounds, width):
    """Pixel-centre latitudes and longitudes of a Web Mercator image over bounds."""
    south, west, north, east = bounds
    ys, yn = float(merc_y(south)), float(merc_y(north))
    height = int(round(width * (yn - ys) / math.radians(east - west)))
    lng = west + (np.arange(width) + 0.5) / width * (east - west)
    y = yn - (np.arange(height) + 0.5) / height * (yn - ys)
    lat = np.degrees(2.0 * np.arctan(np.exp(y)) - np.pi / 2.0)
    return lat, lng, height


def lonlat_to_pixels(lon, lat, bounds, width, height):
    """Continuous pixel coordinates (pixel centres at .5) in a Web Mercator image."""
    south, west, north, east = bounds
    ys, yn = float(merc_y(south)), float(merc_y(north))
    x = (np.asarray(lon, dtype=float) - west) / (east - west) * width
    y = (yn - merc_y(lat)) / (yn - ys) * height
    return x, y


def ramp_lut(levels=256):
    """RGBA colour of each uint8 probability level."""
    p = np.arange(levels) / 255.0
    xs = [s[0] for s in STOPS]
    lut = np.zeros((levels, 4), np.uint8)
    for ch in range(4):
        lut[:, ch] = np.rint(np.interp(p, xs, [s[ch + 1] for s in STOPS])).astype(np.uint8)
    return lut


def save_webp(img, path, **options):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.save(path, "WEBP", **options)
    return os.path.getsize(path)


def simplify_line(points, tolerance_m):
    """Douglas-Peucker on a lon/lat line; the tolerance is in metres."""
    n = len(points)
    if n <= 2:
        return points
    kx = 111320.0 * math.cos(math.radians(points[0][1]))      # metres per degree, good enough for one fault
    ky = 110540.0
    xy = [(p[0] * kx, p[1] * ky) for p in points]
    keep = [False] * n
    keep[0] = keep[-1] = True
    stack = [(0, n - 1)]
    while stack:
        a, b = stack.pop()
        if b <= a + 1:
            continue
        ax, ay = xy[a]
        dx, dy = xy[b][0] - ax, xy[b][1] - ay
        d2 = dx * dx + dy * dy
        worst, index = -1.0, -1
        for i in range(a + 1, b):
            px, py = xy[i]
            if d2 == 0.0:
                d = math.hypot(px - ax, py - ay)
            else:
                u = min(1.0, max(0.0, ((px - ax) * dx + (py - ay) * dy) / d2))
                d = math.hypot(px - (ax + u * dx), py - (ay + u * dy))
            if d > worst:
                worst, index = d, i
        if worst > tolerance_m:
            keep[index] = True
            stack.append((a, index))
            stack.append((index, b))
    return [p for p, k in zip(points, keep) if k]


def save_preview(img, preview_dir, name, max_side=1000, background=(255, 255, 255)):
    """Small JPG for a quick look; only when --preview-dir is given."""
    if not preview_dir:
        return
    os.makedirs(preview_dir, exist_ok=True)
    im = img.convert("RGBA")
    im.thumbnail((max_side, max_side), Image.LANCZOS)
    flat = Image.new("RGBA", im.size, background + (255,))
    flat.alpha_composite(im)
    flat.convert("RGB").save(os.path.join(preview_dir, name), quality=88)


# --------------------------------------------------------------------------
# Step: validate
# --------------------------------------------------------------------------
def validate_projection(grid, site):
    print("\n== projection checks (EPSG:32198, own implementation) ==")
    print("cone constant n=%.12f  F=%.12f  rho0=%.4f m" % (LCC_N, LCC_F, LCC_RHO0))
    ok = True

    # 1. Round trips on 10,000 random points.
    rng = np.random.default_rng(32198)
    lat = rng.uniform(44.0, 63.0, 10000)
    lng = rng.uniform(-80.5, -56.0, 10000)
    e, n = lcc_forward(lat, lng)
    lat2, lng2 = lcc_inverse(e, n)
    ground = np.hypot((lat2 - lat) * 111320.0, (lng2 - lng) * 111320.0 * np.cos(np.radians(lat)))
    e2, n2 = lcc_forward(lat2, lng2)
    plane = np.hypot(e2 - e, n2 - n)
    print("1. round trip, 10,000 random points: lat/lng -> E/N -> lat/lng max %.3e m on the ground; "
          "E/N -> lat/lng -> E/N max %.3e m" % (ground.max(), plane.max()))
    ok &= bool(ground.max() < 1e-3 and plane.max() < 1e-3)

    # 2. Origin and standard parallels.
    oe, on = lcc_forward(44.0, -68.5)
    print("2. origin (44, -68.5) -> E=%.6e N=%.6e m" % (float(oe), float(on)))
    ok &= bool(abs(float(oe)) < 1e-6 and abs(float(on)) < 1e-6)
    for lat_sp in (46.0, 60.0):
        phi = math.radians(lat_sp)
        k = GRS80_A * LCC_F * float(_t(phi)) ** LCC_N * LCC_N / (GRS80_A * float(_m(phi)))
        print("   scale factor on the standard parallel %.0f N: %.12f" % (lat_sp, k))
        ok &= abs(k - 1.0) < 1e-12

    # 3. Independent geometry: a small step on the ellipsoid must have the same
    #    length on the map times the local scale, in both directions (conformal),
    #    and that scale must be 1 on the standard parallels. The meridian arc
    #    uses the meridional radius of curvature, which the projection code
    #    never touches.
    def scales(lat_d, lng_d):
        phi = math.radians(lat_d)
        d = 1e-6
        e_a, n_a = lcc_forward(lat_d, lng_d)
        e_b, n_b = lcc_forward(lat_d, lng_d + math.degrees(d))
        e_c, n_c = lcc_forward(lat_d + math.degrees(d), lng_d)
        s = math.sin(phi)
        prime = GRS80_A / math.sqrt(1 - E2 * s * s)                      # radius of the parallel / cos
        merid = GRS80_A * (1 - E2) / (1 - E2 * s * s) ** 1.5              # meridional radius
        k_par = math.hypot(float(e_b - e_a), float(n_b - n_a)) / (prime * math.cos(phi) * d)
        k_mer = math.hypot(float(e_c - e_a), float(n_c - n_a)) / (merid * d)
        return k_par, k_mer
    worst_sp, worst_conf = 0.0, 0.0
    for lat_sp in (46.0, 60.0):
        for lng_d in (-79.0, -68.5, -58.0):
            k_par, k_mer = scales(lat_sp, lng_d)
            worst_sp = max(worst_sp, abs(k_par - 1), abs(k_mer - 1))
    for lat_d, lng_d in zip(rng.uniform(45, 62.5, 200), rng.uniform(-79.5, -57, 200)):
        k_par, k_mer = scales(float(lat_d), float(lng_d))
        worst_conf = max(worst_conf, abs(k_par - k_mer))
    print("3. finite-difference scale on the standard parallels: worst |k-1| = %.2e; "
          "conformality at 200 random points: worst |k_parallel - k_meridian| = %.2e"
          % (worst_sp, worst_conf))
    ok &= worst_sp < 5e-6 and worst_conf < 5e-6

    # 4. Against coordinates written by QGIS/PROJ: two old layers of the demo
    #    hold grid points with their Easting/Northing and their lon/lat.
    #    QGIS applies a NAD83 -> WGS84 datum shift from a correction grid when it
    #    exports (it varies from place to place, a few metres at most); this code
    #    treats NAD83 and WGS84 as the same. So the two agree to a few metres,
    #    not to the millimetre: under 1% of a 1 km cell is the pass mark.
    for name in ("Co-2", "Co-1"):
        path = os.path.join(site, "assets", "MPM", "tiles", name + ".geojson")
        if not os.path.isfile(path):
            print("4. %s.geojson not found, check skipped" % name)
            continue
        with open(path, encoding="utf-8") as fh:
            feats = json.load(fh)["features"]
        pe = np.array([f["properties"]["Easting"] for f in feats], float)
        pn = np.array([f["properties"]["Northing"] for f in feats], float)
        plng = np.array([f["geometry"]["coordinates"][0] for f in feats], float)
        plat = np.array([f["geometry"]["coordinates"][1] for f in feats], float)
        ilat, ilng = lcc_inverse(pe, pn)
        inv = np.hypot((ilat - plat) * 111320.0, (ilng - plng) * 111320.0 * np.cos(np.radians(plat)))
        fe, fn = lcc_forward(plat, plng)
        fwd = np.hypot(fe - pe, fn - pn)
        print("4. %s.geojson, %d points exported by QGIS: lat/lng differ by median %.2f m, max %.2f m; "
              "E/N by median %.2f m, max %.2f m (smallest %.3f m)"
              % (name, len(feats), np.median(inv), inv.max(), np.median(fwd), fwd.max(), fwd.min()))
        ok &= bool(inv.max() < 10.0 and fwd.max() < 10.0)

    # 5. Extent of the data in degrees.
    lat_c, lng_c = lcc_inverse(grid.e0 + grid.col * CELL, grid.n0 + grid.row * CELL)
    print("5. data extent, cell centres: lat %.4f to %.4f, lng %.4f to %.4f"
          % (lat_c.min(), lat_c.max(), lng_c.min(), lng_c.max()))
    print("   data extent, cell edges:   south %.5f west %.5f north %.5f east %.5f" % grid.data_bounds())
    print("   old overlay bounds in the live demo: [44.993, -79.572] to [62.491, -56.943]")
    print("   overlay bounds used now (rounded outward to 0.01): south %.2f west %.2f north %.2f east %.2f"
          % grid.overlay_bounds())
    print("projection checks: %s" % ("ALL PASSED" if ok else "FAILED"))
    if not ok:
        sys.exit("Projection validation failed; nothing written.")


# --------------------------------------------------------------------------
# Step: blocks
# --------------------------------------------------------------------------
def block_ids(grid):
    ids = []
    for by in range(math.ceil(grid.rows / BLOCK)):
        for bx in range(math.ceil(grid.cols / BLOCK)):
            if grid.has[by * BLOCK:(by + 1) * BLOCK, bx * BLOCK:(bx + 1) * BLOCK].any():
                ids.append((bx, by))
    return ids


def write_blocks(grid, site):
    out_dir = os.path.join(site, "assets", "MPM", "grid")
    os.makedirs(out_dir, exist_ok=True)
    for name in os.listdir(out_dir):                       # blocks of an earlier run
        if re.fullmatch(r"b\d+_\d+\.bin", name):
            os.remove(os.path.join(out_dir, name))
    flags = grid.has.astype(np.uint16) << 15
    for k in range(len(METALS)):
        flags |= grid.pred[k].astype(np.uint16) << (2 * k)
    total = 0
    ids = block_ids(grid)
    for bx, by in ids:
        r0, c0 = by * BLOCK, bx * BLOCK
        f = flags[r0:r0 + BLOCK, c0:c0 + BLOCK]
        h, w = f.shape                                     # smaller on the north and east edges
        buf = np.zeros((7, BLOCK, BLOCK), np.uint8)
        buf[0, :h, :w] = f & 0xFF
        buf[1, :h, :w] = f >> 8
        for k in range(len(METALS)):
            buf[2 + k, :h, :w] = grid.prob8[k, r0:r0 + BLOCK, c0:c0 + BLOCK]
        data = buf.tobytes()
        assert len(data) == BLOCK_BYTES
        with open(os.path.join(out_dir, "b%d_%d.bin" % (bx, by)), "wb") as fh:
            fh.write(data)
        total += len(data)
    print("blocks: %d files, %.1f MB in %s" % (len(ids), total / 1e6, os.path.relpath(out_dir, site)))


# --------------------------------------------------------------------------
# Step: js
# --------------------------------------------------------------------------
JS_TEMPLATE = r'''/*!
 * GeoMind AI - Quebec prospectivity grid, read from static files (no database).
 *
 * GENERATED FILE: written by _src/data/build_demo_data.py (JS_TEMPLATE in that
 * script). Change the code there and run it again; META changes with the data.
 *
 * What is in the files
 *   The model's predictions sit on a 1 km lattice in EPSG:32198 (NAD83 / Quebec
 *   Lambert). The lattice is cut into blocks of 64 x 64 cells, one file each:
 *     {baseUrl}b{bx}_{by}.bin     28,672 bytes = 7 planes x 4,096 cells
 *       planes 0-1  flags, low byte then high byte (uint16)
 *                   bit 15     the cell has a prediction
 *                   bits 0-9   two bits per metal in the order AU, AG, CU, CO, NI:
 *                              0 = below the best 10%, 1 = best 10%, 2 = best 2%
 *       planes 2-6  rank of the cell in Quebec, 0 to 1, x 255 (uint8) for AU, AG, CU, CO, NI
 *     cell index inside a plane = localRow * 64 + localCol. Rows run south to
 *     north, columns west to east:
 *       col = round((E - e0) / 1000),  row = round((N - n0) / 1000)
 *       bx = floor(col / 64),  by = floor(row / 64)
 *
 * API (window.GeoMindGrid in a browser, module.exports in Node)
 *   meta                          constants of the grid, see META below
 *   project(lat, lng)             -> [E, N] in metres
 *   unproject(E, N)               -> [lat, lng] in degrees
 *   configure({baseUrl, loadBlock})
 *   query(lat, lng, sizeKm = 10)  -> Promise of the statistics of a square
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.GeoMindGrid = api;
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var META = __META__;

  var CELL = META.cell;                  // metres
  var B = META.block;                    // cells per block side
  var PLANE = B * B;                     // cells per block
  var BLOCK_BYTES = 7 * PLANE;
  var MAX_SIZE_KM = 256;                 // largest square query() accepts

  // ---- EPSG:32198: Lambert Conformal Conic, two standard parallels, GRS80 ----
  // (Snyder, Map Projections: A Working Manual, eq. 15-1 to 15-11)
  var RAD = Math.PI / 180;
  var A = 6378137.0;
  var F = 1 / 298.257222101;
  var E2 = 2 * F - F * F;
  var ECC = Math.sqrt(E2);
  var LAT_1 = 60 * RAD, LAT_2 = 46 * RAD, LAT_0 = 44 * RAD, LON_0 = -68.5 * RAD;

  function m(phi) {
    var s = Math.sin(phi);
    return Math.cos(phi) / Math.sqrt(1 - E2 * s * s);
  }
  function t(phi) {
    var s = Math.sin(phi);
    return Math.tan(Math.PI / 4 - phi / 2) / Math.pow((1 - ECC * s) / (1 + ECC * s), ECC / 2);
  }
  var CONE = Math.log(m(LAT_1) / m(LAT_2)) / Math.log(t(LAT_1) / t(LAT_2));
  var BIG_F = m(LAT_1) / (CONE * Math.pow(t(LAT_1), CONE));
  var RHO_0 = A * BIG_F * Math.pow(t(LAT_0), CONE);

  /** Degrees -> [easting, northing] in metres. */
  function project(lat, lng) {
    var rho = A * BIG_F * Math.pow(t(lat * RAD), CONE);
    var theta = CONE * (lng * RAD - LON_0);
    return [rho * Math.sin(theta), RHO_0 - rho * Math.cos(theta)];
  }

  /** Metres -> [lat, lng] in degrees. */
  function unproject(e, n) {
    var dy = RHO_0 - n;
    var rho = Math.sqrt(e * e + dy * dy);
    var theta = Math.atan2(e, dy);
    var tt = Math.pow(rho / (A * BIG_F), 1 / CONE);
    var phi = Math.PI / 2 - 2 * Math.atan(tt);
    for (var i = 0; i < 8; i++) {
      var s = Math.sin(phi);
      phi = Math.PI / 2 - 2 * Math.atan(tt * Math.pow((1 - ECC * s) / (1 + ECC * s), ECC / 2));
    }
    return [phi / RAD, (theta / CONE + LON_0) / RAD];
  }

  // ---- loading blocks ----
  var config = { baseUrl: '/assets/MPM/grid/', loadBlock: null };
  var cache = {};                        // "bx_by" -> Promise<Uint8Array>
  var exists = {};                       // "bx_by" -> true for blocks that hold data
  META.blocks.forEach(function (id) { exists[id] = true; });

  /**
   * baseUrl:   folder of the block files, with a trailing slash.
   * loadBlock: optional async (bx, by) => Uint8Array, replaces fetch (used by
   *            the Node test). Pass null to go back to fetch.
   */
  function configure(options) {
    options = options || {};
    if (typeof options.baseUrl === 'string') { config.baseUrl = options.baseUrl; }
    if ('loadBlock' in options) { config.loadBlock = options.loadBlock || null; }
    cache = {};
    return api;
  }

  function fetchBlock(bx, by) {
    var url = config.baseUrl + 'b' + bx + '_' + by + '.bin';
    return fetch(url).then(function (response) {
      if (!response.ok) { throw new Error('Could not load ' + url + ' (HTTP ' + response.status + ')'); }
      return response.arrayBuffer();
    }).then(function (buffer) { return new Uint8Array(buffer); });
  }

  /** Bytes of one block, or null where the grid has no data. Loaded once. */
  function getBlock(bx, by) {
    var id = bx + '_' + by;
    if (!exists[id]) { return Promise.resolve(null); }      // never requested
    if (!cache[id]) {
      var load = config.loadBlock || fetchBlock;
      var pending = Promise.resolve().then(function () { return load(bx, by); }).then(function (bytes) {
        if (!bytes || bytes.length !== BLOCK_BYTES) {
          throw new Error('Grid block ' + id + ' is missing or has the wrong size');
        }
        return bytes;
      });
      cache[id] = pending;
      pending.catch(function () { if (cache[id] === pending) { delete cache[id]; } });   // allow a retry
    }
    return cache[id];
  }

  /**
   * Statistics of the square of sizeKm x sizeKm cells around a point.
   * The square holds the cells whose centres fall in [E - half, E + half) x
   * [N - half, N + half) around the projected point, so always sizeKm * sizeKm
   * lattice positions.
   *
   * Resolves to {
   *   sizeKm,
   *   corners:    [[lat, lng] x 4]  outer edge of the square: SW, SE, NE, NW
   *   lattice:    {col0, row0, n}   first column and row, cells per side
   *   cells:      cells in the square that have a prediction
   *   totalCells: sizeKm * sizeKm
   *   metals:     {AU: {flagged, both, maxProb, meanProb}, AG: ..., CU, CO, NI}
   * }
   * flagged = cells in the best 10%, both = cells in the best 2%;
   * maxProb and meanProb are 0..1 over the cells with a prediction
   * (0 when there are none).
   */
  async function query(lat, lng, sizeKm) {
    lat = Number(lat);
    lng = Number(lng);
    if (!isFinite(lat) || !isFinite(lng)) { throw new TypeError('query(lat, lng): two numbers expected'); }
    var n = Math.round(sizeKm === undefined || sizeKm === null ? 10 : Number(sizeKm));
    if (!(n >= 1 && n <= MAX_SIZE_KM)) { throw new RangeError('sizeKm must be between 1 and ' + MAX_SIZE_KM); }

    var en = project(lat, lng);
    var half = n * CELL / 2;
    var col0 = Math.ceil((en[0] - half - META.e0) / CELL);
    var row0 = Math.ceil((en[1] - half - META.n0) / CELL);
    if (!isFinite(col0) || !isFinite(row0)) { throw new RangeError('The point is outside the projection'); }

    var west = META.e0 + (col0 - 0.5) * CELL, east = west + n * CELL;
    var south = META.n0 + (row0 - 0.5) * CELL, north = south + n * CELL;
    var result = {
      sizeKm: n,
      corners: [unproject(west, south), unproject(east, south), unproject(east, north), unproject(west, north)],
      lattice: { col0: col0, row0: row0, n: n },
      cells: 0,
      totalCells: n * n,
      metals: {}
    };

    var wanted = [];
    var bx, by;
    for (by = Math.floor(row0 / B); by <= Math.floor((row0 + n - 1) / B); by++) {
      for (bx = Math.floor(col0 / B); bx <= Math.floor((col0 + n - 1) / B); bx++) {
        if (exists[bx + '_' + by]) { wanted.push([bx, by]); }
      }
    }
    var loaded = await Promise.all(wanted.map(function (b) { return getBlock(b[0], b[1]); }));

    var count = META.metals.length;
    var flagged = [], both = [], sum = [], max = [];
    var k;
    for (k = 0; k < count; k++) { flagged.push(0); both.push(0); sum.push(0); max.push(0); }

    for (var i = 0; i < wanted.length; i++) {
      var bytes = loaded[i];
      if (!bytes) { continue; }
      var firstCol = wanted[i][0] * B, firstRow = wanted[i][1] * B;   // lattice index of the block's first cell
      var c0 = Math.max(col0, firstCol), c1 = Math.min(col0 + n, firstCol + B);
      var r0 = Math.max(row0, firstRow), r1 = Math.min(row0 + n, firstRow + B);
      for (var r = r0; r < r1; r++) {
        for (var c = c0; c < c1; c++) {
          var index = (r - firstRow) * B + (c - firstCol);
          var flags = bytes[index] | (bytes[PLANE + index] << 8);
          if (!(flags & 0x8000)) { continue; }               // no prediction here
          result.cells++;
          for (k = 0; k < count; k++) {
            var pred = (flags >> (2 * k)) & 3;
            if (pred >= 1) { flagged[k]++; }
            if (pred === 2) { both[k]++; }
            var p = bytes[(2 + k) * PLANE + index];
            sum[k] += p;
            if (p > max[k]) { max[k] = p; }
          }
        }
      }
    }

    for (k = 0; k < count; k++) {
      result.metals[META.metals[k]] = {
        flagged: flagged[k],
        both: both[k],
        maxProb: max[k] / 255,
        meanProb: result.cells ? sum[k] / (255 * result.cells) : 0
      };
    }
    return result;
  }

  var api = {
    meta: META,
    project: project,
    unproject: unproject,
    configure: configure,
    query: query
  };
  return api;
});
'''


def build_meta(grid):
    s, w, n, e = grid.data_bounds()
    os_, ow, on, oe = grid.overlay_bounds()
    _, _, overlay_h = mercator_axes((os_, ow, on, oe), OVERLAY_WIDTH)
    _, _, context_h = mercator_axes((os_, ow, on, oe), CONTEXT_WIDTH)
    return {
        "crs": "EPSG:32198",
        "e0": grid.e0, "n0": grid.n0,
        "cell": int(CELL), "block": BLOCK,
        "cols": grid.cols, "rows": grid.rows,
        "metals": METALS,
        "totalCells": grid.total,
        "bounds": {"south": round(s, 5), "west": round(w, 5), "north": round(n, 5), "east": round(e, 5)},
        "counts": grid.counts(),
        "overlay": {
            "bounds": [[os_, ow], [on, oe]],
            "width": OVERLAY_WIDTH, "height": overlay_h,
            "contextWidth": CONTEXT_WIDTH, "contextHeight": context_h,
            "overviews": [[w, mercator_axes((os_, ow, on, oe), w)[2]] for w in sorted(OVERVIEW_WIDTHS)],
            "stops": [list(stop) for stop in STOPS],
        },
        "blocks": ["%d_%d" % b for b in block_ids(grid)],
    }


def meta_to_js(meta):
    """META as a readable JS object literal."""
    def wrap(items, indent, width=96):
        lines, line = [], indent
        for item in items:
            piece = item + ", "
            if len(line) + len(piece) > width:
                lines.append(line.rstrip())
                line = indent
            line += piece
        lines.append(line.rstrip().rstrip(","))
        return "\n".join(lines)

    b, o = meta["bounds"], meta["overlay"]
    counts = ",\n".join(
        "      %s: { flagged: %d, both: %d }" % (m, meta["counts"][m]["flagged"], meta["counts"][m]["both"])
        for m in meta["metals"])
    stops = ",\n".join("        [%s]" % ", ".join(repr(v) for v in stop) for stop in o["stops"])
    blocks = wrap(["'%s'" % b_ for b_ in meta["blocks"]], "      ")
    return "\n".join([
        "{",
        "    crs: '%s'," % meta["crs"],
        "    // Centre of the south-west cell (col 0, row 0), metres",
        "    e0: %r," % meta["e0"],
        "    n0: %r," % meta["n0"],
        "    cell: %d,                 // lattice spacing, metres" % meta["cell"],
        "    block: %d,                  // cells per block side" % meta["block"],
        "    cols: %d," % meta["cols"],
        "    rows: %d," % meta["rows"],
        "    metals: [%s]," % ", ".join("'%s'" % m for m in meta["metals"]),
        "    totalCells: %d,         // cells that have a prediction" % meta["totalCells"],
        "    // Extent of those cells (outer edges), degrees",
        "    bounds: { south: %r, west: %r, north: %r, east: %r }," % (b["south"], b["west"], b["north"], b["east"]),
        "    // Whole grid: cells in the best 10% (flagged) and in the best 2% (both)",
        "    counts: {",
        counts,
        "    },",
        "    // Image overlays in /assets/MPM/overlays/ (Web Mercator, for L.imageOverlay)",
        "    overlay: {",
        "      bounds: [[%r, %r], [%r, %r]],   // [[south, west], [north, east]]"
        % (o["bounds"][0][0], o["bounds"][0][1], o["bounds"][1][0], o["bounds"][1][1]),
        "      width: %d, height: %d,                 // au, ag, cu, co, ni .webp" % (o["width"], o["height"]),
        "      contextWidth: %d, contextHeight: %d,   // geology.webp"
        % (o["contextWidth"], o["contextHeight"]),
        "      // Smaller copies for the zoomed-out map, {metal}-{width}.webp: [width, height].",
        "      // Each pixel shows the highest rank of the cells inside it.",
        "      overviews: [%s]," % ", ".join("[%d, %d]" % (w, h) for w, h in o["overviews"]),
        "      // Colour ramp of the metal overlays: [rank, R, G, B, alpha 0-255],",
        "      // linear between stops, constant above the last one",
        "      stops: [",
        stops,
        "      ]",
        "    },",
        "    // Blocks that hold data, as 'bx_by'. Anything else is empty and never requested.",
        "    blocks: [",
        blocks,
        "    ]",
        "  }",
    ])


def write_js(grid, site):
    path = os.path.join(site, "js", "prospectivity-data.js")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    text = JS_TEMPLATE.replace("__META__", meta_to_js(build_meta(grid)))
    with open(path, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(text)
    print("js: %s (%.1f KB)" % (os.path.relpath(path, site), os.path.getsize(path) / 1024.0))


# --------------------------------------------------------------------------
# Step: overlays
# --------------------------------------------------------------------------
def pixel_lookup(grid, bounds, width):
    """Nearest lattice cell of every pixel of a Web Mercator image."""
    lat, lng, height = mercator_axes(bounds, width)
    lat2d, lng2d = np.meshgrid(lat, lng, indexing="ij")
    e, n = lcc_forward(lat2d, lng2d)
    col = np.rint((e - grid.e0) / CELL).astype(np.int32)
    row = np.rint((n - grid.n0) / CELL).astype(np.int32)
    inside = (col >= 0) & (col < grid.cols) & (row >= 0) & (row < grid.rows)
    col = np.clip(col, 0, grid.cols - 1)
    row = np.clip(row, 0, grid.rows - 1)
    return row, col, inside & grid.has[row, col], height


def write_overlays(grid, site, preview_dir=None):
    bounds = grid.overlay_bounds()
    row, col, valid, height = pixel_lookup(grid, bounds, OVERLAY_WIDTH)
    lut = ramp_lut()
    # Probabilities are drawn in OVERLAY_LEVELS steps (centre of each step). The
    # eye cannot tell 64 from 256, and the lossless file is about 30% smaller.
    step = 256 // OVERLAY_LEVELS
    print("overlays: %d x %d px, bounds [[%.2f, %.2f], [%.2f, %.2f]], %.1f%% of pixels hold data, "
          "%d colour steps" % (OVERLAY_WIDTH, height, bounds[0], bounds[1], bounds[2], bounds[3],
                               100.0 * valid.mean(), OVERLAY_LEVELS))
    for k, metal in enumerate(METALS):
        level = grid.prob8[k][row, col]
        if step > 1:
            level = (level // step) * step + step // 2
        rgba = lut[level]
        rgba[~valid] = 0
        img = Image.fromarray(rgba, "RGBA")
        path = os.path.join(site, "assets", "MPM", "overlays", metal.lower() + ".webp")
        size = save_webp(img, path, lossless=True, quality=100, method=6)
        print("  %s  %.0f KB" % (os.path.relpath(path, site), size / 1024.0))
        # Looked at over a light street-map tone and over a dark imagery tone.
        save_preview(img, preview_dir, "overlay_%s_on_light.jpg" % metal.lower(), 1100, (242, 239, 233))
        if metal == "AU":
            save_preview(img, preview_dir, "overlay_au_on_dark.jpg", 1100, (58, 68, 56))


# --------------------------------------------------------------------------
# Step: overviews (smaller overlays for the zoomed-out map)
# --------------------------------------------------------------------------
def write_overviews(grid, site, preview_dir=None):
    """Half and quarter size copies of the probability overlays.

    When the browser shrinks the full overlay it averages neighbouring cells,
    so a single high cell fades away at province scale. These copies keep the
    HIGHEST probability of the cells inside each pixel instead, with the same
    colour ramp. The map page says so under its legend.
    """
    bounds = grid.overlay_bounds()
    lut = ramp_lut()
    step = 256 // OVERLAY_LEVELS
    lat, lng = lcc_inverse(grid.e0 + grid.col * CELL, grid.n0 + grid.row * CELL)   # cell centres
    for width in sorted(OVERVIEW_WIDTHS, reverse=True):
        row, col, valid, height = pixel_lookup(grid, bounds, width)
        x, y = lonlat_to_pixels(lng, lat, bounds, width, height)
        ix = np.clip(np.floor(x).astype(np.int64), 0, width - 1)
        iy = np.clip(np.floor(y).astype(np.int64), 0, height - 1)
        covered = valid.copy()
        covered[iy, ix] = True
        print("overviews: %d x %d px, %.1f%% of pixels hold data" % (width, height, 100.0 * covered.mean()))
        for k, metal in enumerate(METALS):
            # the cell nearest the pixel centre, then the highest cell whose centre falls in the pixel
            level = np.where(valid, grid.prob8[k][row, col], 0).astype(np.uint8)
            np.maximum.at(level, (iy, ix), grid.prob8[k][grid.row, grid.col])
            if step > 1:
                level = (level // step) * step + step // 2
            rgba = lut[level]
            rgba[~covered] = 0
            img = Image.fromarray(rgba, "RGBA")
            path = os.path.join(site, "assets", "MPM", "overlays", "%s-%d.webp" % (metal.lower(), width))
            size = save_webp(img, path, lossless=True, quality=100, method=6)
            print("  %s  %.0f KB" % (os.path.relpath(path, site), size / 1024.0))
            if width == min(OVERVIEW_WIDTHS):
                save_preview(img, preview_dir, "overview_%s_on_light.jpg" % metal.lower(), 1100, (226, 230, 231))


# --------------------------------------------------------------------------
# Step: context (geology and faults)
# --------------------------------------------------------------------------
def write_context(grid, site, preview_dir=None):
    bounds = grid.overlay_bounds()
    width = CONTEXT_WIDTH
    _, _, height = mercator_axes(bounds, width)
    tiles = os.path.join(site, "assets", "MPM", "tiles")

    def ring_xy(ring, scale=1.0):
        arr = np.asarray(ring, dtype=float)[:, :2]
        x, y = lonlat_to_pixels(arr[:, 0], arr[:, 1], bounds, width, height)
        # Pillow samples pixel (c, r) at coordinate (c, r): shift by half a pixel.
        return x * scale - 0.5, y * scale - 0.5

    # ---- bedrock geology: one flat colour per polygon, holes respected ----
    path = os.path.join(tiles, "Geology.geojson")
    with open(path, encoding="utf-8") as fh:
        feats = json.load(fh)["features"]
    img = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    drawn = holes = skipped = 0
    for feat in feats:
        geom = feat.get("geometry")
        if not geom or geom["type"] not in ("Polygon", "MultiPolygon"):
            skipped += 1
            continue
        try:
            rgb = tuple(int(v) for v in str(feat["properties"].get("RVB")).split(","))
            assert len(rgb) == 3 and all(0 <= v <= 255 for v in rgb)
        except (ValueError, AssertionError):
            skipped += 1
            continue
        polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
        for poly in polys:
            rings = [ring_xy(r) for r in poly if len(r) >= 3]
            if not rings:
                continue
            ext_x, ext_y = rings[0]
            if len(rings) == 1:
                draw.polygon(np.column_stack((ext_x, ext_y)).ravel().tolist(), fill=rgb + (255,))
            else:
                # Polygon with holes: build its own mask (outer ring on, holes off)
                # so a hole never erases or hides what another polygon put there.
                x0 = max(int(math.floor(ext_x.min())) - 1, 0)
                y0 = max(int(math.floor(ext_y.min())) - 1, 0)
                x1 = min(int(math.ceil(ext_x.max())) + 2, width)
                y1 = min(int(math.ceil(ext_y.max())) + 2, height)
                if x1 <= x0 or y1 <= y0:
                    continue
                mask = Image.new("L", (x1 - x0, y1 - y0), 0)
                mdraw = ImageDraw.Draw(mask)
                mdraw.polygon(np.column_stack((ext_x - x0, ext_y - y0)).ravel().tolist(), fill=255)
                for hx, hy in rings[1:]:
                    mdraw.polygon(np.column_stack((hx - x0, hy - y0)).ravel().tolist(), fill=0)
                    holes += 1
                img.paste(rgb + (255,), (x0, y0), mask)
            drawn += 1
    out = os.path.join(site, "assets", "MPM", "overlays", "geology.webp")
    size = save_webp(img, out, lossless=True, quality=100, method=6)
    covered = float((np.asarray(img)[..., 3] > 0).mean())
    print("context: geology %d x %d px, %d polygons (%d holes, %d features skipped), "
          "%.1f%% of pixels covered, lossless, %.0f KB"
          % (width, height, drawn, holes, skipped, 100.0 * covered, size / 1024.0))
    save_preview(img, preview_dir, "context_geology.jpg", 1100, (255, 255, 255))
    geology_alpha = np.asarray(img)[..., 3] > 0

    # How much of the prediction grid falls on mapped geology (a registration check).
    lat_c, lng_c = lcc_inverse(grid.e0 + grid.col * CELL, grid.n0 + grid.row * CELL)
    px, py = lonlat_to_pixels(lng_c, lat_c, bounds, width, height)
    ix = np.clip(px.astype(int), 0, width - 1)
    iy = np.clip(py.astype(int), 0, height - 1)
    print("         %.2f%% of the grid cells fall on a geology polygon" % (100.0 * geology_alpha[iy, ix].mean()))

    # ---- faults: lines, thinned, one per row of a text file ----
    # The browser draws them as vectors, so they stay sharp at every zoom.
    # Row format: "lng,lat lng,lat ..." in degrees with 4 decimals (about 10 m).
    path = os.path.join(tiles, "faults.geojson")
    with open(path, encoding="utf-8") as fh:
        feats = json.load(fh)["features"]
    rows, lines, before, after = [], 0, 0, 0
    preview = Image.new("L", (width, height), 0)
    pdraw = ImageDraw.Draw(preview)
    for feat in feats:
        geom = feat.get("geometry")
        if not geom or geom["type"] not in ("LineString", "MultiLineString"):
            continue
        parts = geom["coordinates"] if geom["type"] == "MultiLineString" else [geom["coordinates"]]
        for part in parts:
            if len(part) < 2:
                continue
            before += len(part)
            thin = simplify_line(part, FAULT_TOLERANCE_M)
            cells = ["%.4f,%.4f" % (c[0], c[1]) for c in thin]
            cells = [c for i, c in enumerate(cells) if i == 0 or c != cells[i - 1]]   # rounding can repeat a point
            if len(cells) < 2:
                continue
            rows.append(" ".join(cells))
            after += len(cells)
            lines += 1
            x, y = ring_xy(thin)
            pdraw.line(np.column_stack((x, y)).ravel().tolist(), fill=255, width=1)
    out = os.path.join(site, "assets", "MPM", "overlays", "faults.txt")
    with open(out, "w", encoding="ascii", newline="\n") as fh:
        fh.write("\n".join(rows) + "\n")
    print("         faults %d lines, %d points thinned to %d at %.0f m, %.0f KB"
          % (lines, before, after, FAULT_TOLERANCE_M, os.path.getsize(out) / 1024.0))
    rgba = np.zeros((height, width, 4), np.uint8)
    rgba[..., 0], rgba[..., 1], rgba[..., 2] = 20, 24, 28
    rgba[..., 3] = np.asarray(preview)
    fimg = Image.fromarray(rgba, "RGBA")
    save_preview(fimg, preview_dir, "context_faults.jpg", 1100, (255, 255, 255))
    both = img.copy()
    both.alpha_composite(fimg)
    save_preview(both, preview_dir, "context_geology_faults.jpg", 1100, (255, 255, 255))


# --------------------------------------------------------------------------
# Step: teaser
# --------------------------------------------------------------------------
def write_teaser(grid, site, preview_dir=None):
    """One metal's probability on the native lattice (Lambert, north up), 2 km per pixel."""
    k = METALS.index(TEASER_METAL)
    rows2, cols2 = (grid.rows + 1) // 2 * 2, (grid.cols + 1) // 2 * 2
    prob = np.zeros((rows2, cols2), np.uint8)
    has = np.zeros((rows2, cols2), bool)
    prob[:grid.rows, :grid.cols] = grid.prob8[k]
    has[:grid.rows, :grid.cols] = grid.has
    # 2 x 2 cells per pixel: the highest probability of the four, so single hot cells survive.
    prob = prob.reshape(rows2 // 2, 2, cols2 // 2, 2).max(axis=(1, 3))
    has = has.reshape(rows2 // 2, 2, cols2 // 2, 2).any(axis=(1, 3))
    prob, has = prob[::-1], has[::-1]                           # north up
    step = 256 // OVERLAY_LEVELS                                # same colour steps as the overlays
    if step > 1:
        prob = (prob // step) * step + step // 2

    lut = ramp_lut().astype(np.float32)
    colour = lut[prob]
    a = colour[..., 3:4] / 255.0
    blended = colour[..., :3] * a + np.array(TEASER_FOOTPRINT, np.float32) * (1.0 - a)
    w, h = TEASER_SIZE
    canvas = np.empty((h, w, 3), np.uint8)
    canvas[...] = TEASER_BG
    mh, mw = prob.shape
    if mh > h or mw > w:
        sys.exit("teaser: the map (%d x %d) does not fit the canvas" % (mw, mh))
    y0, x0 = (h - mh) // 2, (w - mw) // 2
    region = canvas[y0:y0 + mh, x0:x0 + mw]
    region[has] = np.rint(blended[has]).astype(np.uint8)
    img = Image.fromarray(canvas, "RGB")
    path = os.path.join(site, "assets", "images", "prospectivity-preview.webp")
    # Lossless: the background stays exactly TEASER_BG, so the picture melts into a page of that colour.
    size = save_webp(img, path, lossless=True, quality=100, method=6)
    print("teaser: %s  %d x %d px (map %d x %d at x=%d y=%d, 2 km per pixel), lossless, %.0f KB"
          % (os.path.relpath(path, site), w, h, mw, mh, x0, y0, size / 1024.0))
    save_preview(img, preview_dir, "teaser.jpg", 1200, TEASER_BG)


# --------------------------------------------------------------------------
# Expected answers for the Node test, straight from the CSV rows
# --------------------------------------------------------------------------
def write_test_cases(grid, path, seed=7):
    """
    Click locations with the answer query() must give. The answers come from
    filtering the CSV rows by Easting/Northing; the lattice arrays and the block
    files are not used.
    """
    from scipy import ndimage

    rng = np.random.default_rng(seed)
    # Read the CSV again and drop repeated positions with pandas (first row wins),
    # so the expected answers do not depend on how Grid built its arrays.
    df = pd.read_csv(grid.csv_path).drop_duplicates(["Easting", "Northing"], keep="first").reset_index(drop=True)
    if len(df) != grid.total:
        sys.exit("test cases: %d distinct positions in the CSV but %d cells in the grid" % (len(df), grid.total))
    E = df["Easting"].to_numpy(float)
    N = df["Northing"].to_numpy(float)
    preds = {m: df[m + "_pred"].to_numpy() for m in METALS}
    probs = {m: df[m + "_prob"].to_numpy(float) for m in METALS}
    cases = []

    def add(kind, e, n, size):
        half = size * CELL / 2.0
        fe, fn = (e - half - grid.e0) / CELL, (n - half - grid.n0) / CELL
        # Stay clear of exact cell boundaries: there the two sides may round differently.
        if abs(fe - round(fe)) < 1e-6 or abs(fn - round(fn)) < 1e-6:
            return False
        lat, lng = lcc_inverse(e, n)
        inside = (E >= e - half) & (E < e + half) & (N >= n - half) & (N < n + half)
        cells = int(inside.sum())
        metals = {}
        for m in METALS:
            pr, pb = preds[m][inside], probs[m][inside]
            metals[m] = {
                "flagged": int((pr >= 1).sum()), "both": int((pr == 2).sum()),
                "maxProb": float(pb.max()) if cells else 0.0,
                "meanProb": float(pb.mean()) if cells else 0.0,
            }
        col0, row0 = math.ceil(fe), math.ceil(fn)
        west, south = grid.e0 + (col0 - 0.5) * CELL, grid.n0 + (row0 - 0.5) * CELL
        east, north = west + size * CELL, south + size * CELL
        corners = [[float(v) for v in lcc_inverse(x, y)]
                   for x, y in ((west, south), (east, south), (east, north), (west, north))]
        cases.append({
            "kind": kind, "lat": float(lat), "lng": float(lng), "sizeKm": size,
            "e": float(e), "n": float(n), "col0": col0, "row0": row0,
            "corners": corners, "expect": {"cells": cells, "metals": metals},
        })
        return True

    def cell_centre(i):
        return float(E[i]), float(N[i])

    # 300 clicks inside the data, off-centre, mostly 10 km squares.
    sizes = [10] * 7 + [5, 20, 3, 1, 15]
    while sum(c["kind"] == "inside" for c in cases) < 300:
        e, n = cell_centre(int(rng.integers(len(df))))
        add("inside", e + rng.uniform(-3000, 3000), n + rng.uniform(-3000, 3000), int(rng.choice(sizes)))

    # Squares that straddle block borders: along a column border, a row border, and a corner.
    on_col = np.flatnonzero(grid.col % BLOCK == 0)
    on_row = np.flatnonzero(grid.row % BLOCK == 0)
    on_both = np.flatnonzero((grid.col % BLOCK == 0) & (grid.row % BLOCK == 0))
    for idx, de, dn in ((on_col, -500.0, 0.0), (on_row, 0.0, -500.0), (on_both, -500.0, -500.0)):
        done = 0
        while done < 12 and len(idx):
            e, n = cell_centre(int(rng.choice(idx)))
            done += add("block-edge", e + de + rng.uniform(-200, 200), n + dn + rng.uniform(-200, 200), 10)

    # Squares that start exactly on a block's first cell, or end on its last cell.
    done = 0
    while done < 12:
        i = int(rng.choice(on_both))
        e, n = cell_centre(i)                                # this cell is (64a, 64b)
        if done % 2 == 0:
            done += add("block-aligned", e + 4.5 * CELL + 100.0, n + 4.5 * CELL + 100.0, 10)   # cols 64a .. 64a+9
        else:
            done += add("block-aligned", e - 5.5 * CELL + 100.0, n - 5.5 * CELL + 100.0, 10)   # cols 64a-10 .. 64a-1

    # Large squares that take in several blocks.
    done = 0
    while done < 8:
        e, n = cell_centre(int(rng.integers(len(df))))
        done += add("large", e + rng.uniform(-400, 400), n + rng.uniform(-400, 400), int(rng.choice([64, 100, 130])))

    # Border of the lattice: the square runs past the first or last row or column.
    border = np.flatnonzero((grid.col <= 2) | (grid.col >= grid.cols - 3) | (grid.row <= 2) | (grid.row >= grid.rows - 3))
    done = 0
    while done < 12 and len(border):
        e, n = cell_centre(int(rng.choice(border)))
        done += add("lattice-border", e + rng.uniform(-400, 400), n + rng.uniform(-400, 400), 10)

    # Inside the lattice but far from any data.
    far = ndimage.distance_transform_edt(~grid.has) > 30
    rr, cc = np.nonzero(far)
    done = 0
    while done < 12 and len(rr):
        j = int(rng.integers(len(rr)))
        done += add("no-data", grid.e0 + cc[j] * CELL + rng.uniform(-400, 400),
                    grid.n0 + rr[j] * CELL + rng.uniform(-400, 400), 10)

    # Outside the lattice altogether.
    for lat, lng in ((40.0, -90.0), (65.5, -50.0), (30.0, -68.5), (70.0, -100.0), (62.9, -56.0), (43.0, -79.9)):
        e, n = lcc_forward(lat, lng)
        add("outside", float(e), float(n), 10)

    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    with open(path, "w", encoding="utf-8") as fh:
        json.dump({"source": "map2026_fused.csv rows filtered by Easting/Northing", "cases": cases}, fh)
    kinds = {}
    for c in cases:
        kinds[c["kind"]] = kinds.get(c["kind"], 0) + 1
    print("test cases: %d written to %s  %s" % (len(cases), path, kinds))


# --------------------------------------------------------------------------
def report_statistics(grid):
    print("\n== grid statistics ==")
    print("cells with a prediction: %d" % grid.total)
    df = grid.df
    for m in METALS:
        prob = df[m + "_prob"].to_numpy(float)
        pred = df[m + "_pred"].to_numpy()
        pct = np.percentile(prob, [50, 75, 90, 95, 99, 99.9])
        print("%s  flagged (pred>=1) %6d (%.2f%%)  both (pred=2) %5d   prob p50 %.3f p75 %.3f p90 %.3f "
              "p95 %.3f p99 %.3f p99.9 %.3f max %.3f"
              % (m, int((pred >= 1).sum()), 100.0 * (pred >= 1).mean(), int((pred == 2).sum()),
                 pct[0], pct[1], pct[2], pct[3], pct[4], pct[5], prob.max()))


def main():
    steps = ["validate", "blocks", "js", "overlays", "overviews", "context", "teaser"]
    ap = argparse.ArgumentParser(description="Static data for the Quebec prospectivity demo.")
    ap.add_argument("csv", nargs="?", default=DEFAULT_CSV, help="map2026_fused.csv (default: %(default)s)")
    ap.add_argument("--site", default=SITE, help="root of the website repository")
    ap.add_argument("--only", default="all", help="comma list of steps (%s), 'all' or 'none'" % ", ".join(steps))
    ap.add_argument("--preview-dir", default=None, help="write small JPG previews of the images here")
    ap.add_argument("--write-test-cases", default=None, metavar="FILE",
                    help="write the expected answers for _src/data/test_grid.mjs to FILE")
    args = ap.parse_args()

    wanted = steps if args.only == "all" else [] if args.only == "none" else [s.strip() for s in args.only.split(",")]
    unknown = [s for s in wanted if s not in steps]
    if unknown:
        ap.error("unknown step: " + ", ".join(unknown))

    grid = load_grid(args.csv)
    report_statistics(grid)
    if "validate" in wanted:
        validate_projection(grid, args.site)
    if "blocks" in wanted:
        write_blocks(grid, args.site)
    if "js" in wanted:
        write_js(grid, args.site)
    if "overlays" in wanted:
        write_overlays(grid, args.site, args.preview_dir)
    if "overviews" in wanted:
        write_overviews(grid, args.site, args.preview_dir)
    if "context" in wanted:
        write_context(grid, args.site, args.preview_dir)
    if "teaser" in wanted:
        write_teaser(grid, args.site, args.preview_dir)
    if args.write_test_cases:
        write_test_cases(grid, args.write_test_cases)


if __name__ == "__main__":
    main()
