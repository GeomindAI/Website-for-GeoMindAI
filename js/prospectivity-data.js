/*!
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
 *                              0 = neither model positive, 1 = one model, 2 = both
 *       planes 2-6  fused probability x 255 (uint8) for AU, AG, CU, CO, NI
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

  var META = {
    crs: 'EPSG:32198',
    // Centre of the south-west cell (col 0, row 0), metres
    e0: -829339.904,
    n0: 123797.119,
    cell: 1000,                 // lattice spacing, metres
    block: 64,                  // cells per block side
    cols: 1615,
    rows: 1953,
    metals: ['AU', 'AG', 'CU', 'CO', 'NI'],
    totalCells: 1106972,         // cells that have a prediction
    // Extent of those cells (outer edges), degrees
    bounds: { south: 44.98782, west: -79.57975, north: 62.4961, east: -56.93458 },
    // Whole grid: cells where at least one model (flagged) or both models are positive
    counts: {
      AU: { flagged: 13259, both: 6 },
      AG: { flagged: 79181, both: 547 },
      CU: { flagged: 19791, both: 31 },
      CO: { flagged: 37195, both: 133 },
      NI: { flagged: 57245, both: 1273 }
    },
    // Image overlays in /assets/MPM/overlays/ (Web Mercator, for L.imageOverlay)
    overlay: {
      bounds: [[44.98, -79.58], [62.5, -56.93]],   // [[south, west], [north, east]]
      width: 2048, height: 2729,                 // au, ag, cu, co, ni .webp
      contextWidth: 3072, contextHeight: 4094,   // geology.webp
      // Smaller copies for the zoomed-out map, {metal}-{width}.webp: [width, height].
      // Each pixel shows the highest probability of the cells inside it.
      overviews: [[512, 682], [1024, 1365]],
      // Colour ramp of the metal overlays: [probability, R, G, B, alpha 0-255],
      // linear between stops, constant above the last one
      stops: [
        [0.0, 148, 163, 184, 40],
        [0.2, 236, 226, 180, 70],
        [0.35, 251, 191, 36, 165],
        [0.45, 239, 108, 35, 210],
        [0.55, 200, 30, 45, 232],
        [0.75, 120, 10, 90, 242]
      ]
    },
    // Blocks that hold data, as 'bx_by'. Anything else is empty and never requested.
    blocks: [
      '5_0', '6_0', '7_0', '8_0', '2_1', '3_1', '5_1', '6_1', '7_1', '8_1', '1_2', '2_2',
      '3_2', '6_2', '7_2', '8_2', '9_2', '10_2', '0_3', '1_3', '2_3', '3_3', '4_3', '8_3',
      '9_3', '10_3', '11_3', '12_3', '0_4', '1_4', '2_4', '3_4', '4_4', '5_4', '6_4', '7_4',
      '8_4', '9_4', '10_4', '11_4', '12_4', '13_4', '14_4', '20_4', '21_4', '0_5', '1_5',
      '2_5', '3_5', '4_5', '5_5', '6_5', '7_5', '8_5', '9_5', '10_5', '11_5', '12_5', '13_5',
      '14_5', '15_5', '16_5', '17_5', '21_5', '0_6', '1_6', '2_6', '3_6', '4_6', '5_6', '6_6',
      '7_6', '8_6', '9_6', '10_6', '11_6', '12_6', '13_6', '14_6', '15_6', '16_6', '17_6',
      '0_7', '1_7', '2_7', '3_7', '4_7', '5_7', '6_7', '7_7', '8_7', '9_7', '10_7', '11_7',
      '12_7', '13_7', '14_7', '15_7', '16_7', '17_7', '0_8', '1_8', '2_8', '3_8', '4_8', '5_8',
      '6_8', '7_8', '8_8', '9_8', '10_8', '11_8', '12_8', '13_8', '14_8', '15_8', '16_8',
      '17_8', '18_8', '20_8', '0_9', '1_9', '2_9', '3_9', '4_9', '5_9', '6_9', '7_9', '8_9',
      '9_9', '10_9', '11_9', '12_9', '13_9', '14_9', '15_9', '16_9', '17_9', '18_9', '19_9',
      '20_9', '21_9', '22_9', '23_9', '0_10', '1_10', '2_10', '3_10', '4_10', '5_10', '6_10',
      '7_10', '8_10', '9_10', '10_10', '11_10', '12_10', '13_10', '14_10', '15_10', '16_10',
      '17_10', '18_10', '19_10', '20_10', '21_10', '22_10', '23_10', '0_11', '1_11', '2_11',
      '3_11', '4_11', '5_11', '6_11', '7_11', '8_11', '9_11', '10_11', '11_11', '12_11',
      '13_11', '14_11', '15_11', '16_11', '17_11', '18_11', '19_11', '20_11', '21_11', '22_11',
      '23_11', '24_11', '25_11', '1_12', '2_12', '3_12', '4_12', '5_12', '6_12', '7_12',
      '8_12', '9_12', '10_12', '11_12', '12_12', '13_12', '14_12', '15_12', '16_12', '17_12',
      '18_12', '19_12', '20_12', '21_12', '22_12', '23_12', '24_12', '25_12', '2_13', '3_13',
      '4_13', '5_13', '6_13', '7_13', '8_13', '9_13', '10_13', '11_13', '12_13', '13_13',
      '14_13', '15_13', '18_13', '19_13', '20_13', '21_13', '22_13', '23_13', '24_13', '25_13',
      '2_14', '3_14', '4_14', '5_14', '6_14', '7_14', '8_14', '9_14', '10_14', '11_14',
      '13_14', '14_14', '2_15', '3_15', '4_15', '5_15', '6_15', '7_15', '8_15', '9_15',
      '10_15', '11_15', '13_15', '3_16', '4_16', '5_16', '6_16', '7_16', '8_16', '9_16',
      '10_16', '11_16', '12_16', '14_16', '15_16', '16_16', '17_16', '2_17', '3_17', '4_17',
      '5_17', '6_17', '7_17', '8_17', '9_17', '10_17', '11_17', '12_17', '13_17', '14_17',
      '15_17', '16_17', '17_17', '18_17', '3_18', '4_18', '5_18', '6_18', '7_18', '8_18',
      '9_18', '10_18', '11_18', '12_18', '13_18', '14_18', '15_18', '16_18', '17_18', '18_18',
      '5_19', '10_19', '11_19', '12_19', '13_19', '14_19', '15_19', '16_19', '17_19', '11_20',
      '12_20', '13_20', '14_20', '15_20', '16_20', '17_20', '6_21', '7_21', '11_21', '12_21',
      '13_21', '14_21', '15_21', '16_21', '17_21', '4_22', '5_22', '6_22', '7_22', '11_22',
      '12_22', '13_22', '14_22', '15_22', '16_22', '17_22', '4_23', '5_23', '6_23', '7_23',
      '8_23', '9_23', '10_23', '11_23', '12_23', '13_23', '14_23', '15_23', '16_23', '4_24',
      '5_24', '6_24', '7_24', '8_24', '9_24', '10_24', '11_24', '12_24', '4_25', '5_25',
      '6_25', '7_25', '8_25', '9_25', '10_25', '11_25', '12_25', '4_26', '5_26', '6_26',
      '7_26', '8_26', '9_26', '10_26', '11_26', '12_26', '4_27', '5_27', '6_27', '9_27',
      '10_27', '11_27', '12_27', '5_28', '6_28', '7_28', '8_28', '9_28', '10_28', '5_29',
      '6_29', '7_29', '8_29', '9_29', '5_30', '6_30', '7_30', '8_30', '9_30'
    ]
  };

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
   * flagged = cells where at least one model is positive, both = cells where
   * both are; maxProb and meanProb are 0..1 over the cells with a prediction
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
