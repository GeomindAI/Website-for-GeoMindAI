// Checks js/prospectivity-data.js and the block files against answers computed
// straight from the model's CSV.
//
//   1. py -3 -I _src/data/build_demo_data.py --only none --write-test-cases <cases.json>
//      (keep <cases.json> outside the repository; it is rebuilt each time)
//   2. node _src/data/test_grid.mjs <cases.json>
//
// For every case it compares, with the blocks read from disk:
//   - project() / unproject() with the Python projection
//   - the square that query() picks (first column and row, corners)
//   - cells, flagged and both: must be equal
//   - maxProb and meanProb: within the 1/255 rounding of the stored bytes
// Exit code 0 when everything passes, 1 otherwise.

import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const site = path.join(here, '..', '..');
const require = createRequire(import.meta.url);
const grid = require(path.join(site, 'js', 'prospectivity-data.js'));

const casesFile = process.argv[2];
if (!casesFile) {
  console.error('usage: node _src/data/test_grid.mjs <cases.json>');
  process.exit(2);
}
const { cases } = JSON.parse(await readFile(casesFile, 'utf8'));

const gridDir = path.join(site, 'assets', 'MPM', 'grid');
let blockReads = 0;
grid.configure({
  loadBlock: async (bx, by) => {
    blockReads++;
    return new Uint8Array(await readFile(path.join(gridDir, `b${bx}_${by}.bin`)));
  },
});

const PROB_TOLERANCE = 0.5 / 255 + 1e-9;   // a stored byte is at most half a step off
const METRE = 1e-6;                        // projection agreement, metres
const DEGREE = 1e-9;                       // about 0.1 mm on the ground

const failures = [];
const byKind = {};
let worstProjection = 0, worstUnprojection = 0, worstProb = 0;

for (const [i, c] of cases.entries()) {
  const problems = [];
  const tally = (byKind[c.kind] ??= { total: 0, failed: 0 });
  tally.total++;

  // The projection, both ways.
  const [e, n] = grid.project(c.lat, c.lng);
  const dProj = Math.hypot(e - c.e, n - c.n);
  worstProjection = Math.max(worstProjection, dProj);
  if (!(dProj < METRE)) problems.push(`project off by ${dProj} m`);
  const [lat, lng] = grid.unproject(c.e, c.n);
  const dUnproj = Math.max(Math.abs(lat - c.lat), Math.abs(lng - c.lng));
  worstUnprojection = Math.max(worstUnprojection, dUnproj);
  if (!(dUnproj < DEGREE)) problems.push(`unproject off by ${dUnproj} deg`);

  const r = await grid.query(c.lat, c.lng, c.sizeKm);

  // The square.
  if (r.sizeKm !== c.sizeKm || r.totalCells !== c.sizeKm * c.sizeKm) problems.push('sizeKm / totalCells');
  if (r.lattice.col0 !== c.col0 || r.lattice.row0 !== c.row0 || r.lattice.n !== c.sizeKm) {
    problems.push(`lattice ${JSON.stringify(r.lattice)} expected col0 ${c.col0} row0 ${c.row0}`);
  }
  if (r.corners.length !== 4) problems.push('corners length');
  r.corners.forEach((corner, k) => {
    const d = Math.max(Math.abs(corner[0] - c.corners[k][0]), Math.abs(corner[1] - c.corners[k][1]));
    if (!(d < DEGREE)) problems.push(`corner ${k} off by ${d} deg`);
  });

  // The statistics.
  if (r.cells !== c.expect.cells) problems.push(`cells ${r.cells} expected ${c.expect.cells}`);
  for (const metal of grid.meta.metals) {
    const got = r.metals[metal];
    const want = c.expect.metals[metal];
    if (!got) { problems.push(`${metal} missing`); continue; }
    if (got.flagged !== want.flagged) problems.push(`${metal} flagged ${got.flagged} expected ${want.flagged}`);
    if (got.both !== want.both) problems.push(`${metal} both ${got.both} expected ${want.both}`);
    const dMax = Math.abs(got.maxProb - want.maxProb);
    const dMean = Math.abs(got.meanProb - want.meanProb);
    worstProb = Math.max(worstProb, dMax, dMean);
    if (!(dMax <= PROB_TOLERANCE)) problems.push(`${metal} maxProb ${got.maxProb} expected ${want.maxProb}`);
    if (!(dMean <= PROB_TOLERANCE)) problems.push(`${metal} meanProb ${got.meanProb} expected ${want.meanProb}`);
  }

  if (problems.length) {
    tally.failed++;
    failures.push({ i, kind: c.kind, lat: c.lat, lng: c.lng, sizeKm: c.sizeKm, problems });
  }
}

// A block the grid does not list must never be asked for, and bad input must throw.
const extra = [];
const before = blockReads;
const empty = await grid.query(40, -90, 10);
if (blockReads !== before) extra.push('a query outside the grid read a block file');
if (empty.cells !== 0) extra.push('a query outside the grid found cells');
for (const bad of [[NaN, -70, 10], [50, undefined, 10], [50, -70, 0], [50, -70, 1000]]) {
  try {
    await grid.query(...bad);
    extra.push(`query(${bad.join(', ')}) did not throw`);
  } catch { /* expected */ }
}
// The default loader (fetch), with fetch replaced by a reader of the local files:
// it must ask for /assets/MPM/grid/b{bx}_{by}.bin, a failed download must reject,
// and the same block must load on the next try.
const asked = [];
let failNext = true;
const realFetch = globalThis.fetch;
globalThis.fetch = async (url) => {
  asked.push(url);
  if (failNext) {
    failNext = false;
    return { ok: false, status: 503, arrayBuffer: async () => new ArrayBuffer(0) };
  }
  const bytes = await readFile(path.join(site, url.replace(/^\//, '')));
  return {
    ok: true,
    status: 200,
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  };
};
grid.configure({ loadBlock: null, baseUrl: '/assets/MPM/grid/' });
const sample = cases.find((c) => c.kind === 'inside' && c.sizeKm === 10 && c.expect.cells > 0);
let rejected = false;
try { await grid.query(sample.lat, sample.lng, 10); } catch { rejected = true; }
if (!rejected) extra.push('a failed download did not reject');
const again = await grid.query(sample.lat, sample.lng, 10);
if (again.cells !== sample.expect.cells) extra.push(`fetch path: ${again.cells} cells, expected ${sample.expect.cells}`);
if (!asked.length || !asked.every((u) => /^\/assets\/MPM\/grid\/b\d+_\d+\.bin$/.test(u))) {
  extra.push(`fetch path: unexpected URL ${asked[0]}`);
}
globalThis.fetch = realFetch;

// The meta block must agree with the files on disk.
const { readdir } = await import('node:fs/promises');
const onDisk = (await readdir(gridDir)).filter((f) => /^b\d+_\d+\.bin$/.test(f)).map((f) => f.slice(1, -4)).sort();
const listed = [...grid.meta.blocks].sort();
if (JSON.stringify(onDisk) !== JSON.stringify(listed)) {
  extra.push(`meta.blocks lists ${listed.length} blocks, ${onDisk.length} files on disk`);
}

console.log(`cases: ${cases.length}, passed: ${cases.length - failures.length}, failed: ${failures.length}`);
for (const [kind, t] of Object.entries(byKind)) {
  console.log(`  ${kind.padEnd(15)} ${t.total - t.failed}/${t.total}`);
}
console.log(`worst project() difference:   ${worstProjection.toExponential(2)} m`);
console.log(`worst unproject() difference: ${worstUnprojection.toExponential(2)} deg`);
console.log(`worst probability difference: ${worstProb.toFixed(5)} (allowed ${PROB_TOLERANCE.toFixed(5)})`);
console.log(`block files read: ${blockReads}; blocks listed in meta: ${listed.length}; on disk: ${onDisk.length}`);
console.log(`extra checks: ${extra.length ? 'FAILED' : 'passed'}`);
for (const line of extra) console.log(`  ${line}`);
for (const f of failures.slice(0, 20)) {
  console.log(`FAIL #${f.i} ${f.kind} (${f.lat}, ${f.lng}) ${f.sizeKm} km: ${f.problems.join('; ')}`);
}
process.exit(failures.length || extra.length ? 1 : 0);
