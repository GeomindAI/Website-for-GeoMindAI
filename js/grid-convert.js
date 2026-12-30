/* GeoMind AI: grid file viewer and converter. Opens Geosoft, Surfer, netCDF and ESRI grids in the browser with js/grid-files.js, shows them, and saves
   them as GeoTIFF, ASCII grid, XYZ or a picture. Nothing is sent anywhere. */
(function () {
  'use strict';
  var box = document.getElementById('gc'), G = window.GridFiles, Z = window.GeoFiles; if (!box || !G || !Z) return;
  var C = G.crs, $ = function (id) { return document.getElementById('gc-' + id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  var many = function (n, one) { return n.toLocaleString('en') + ' ' + one + (n === 1 ? '' : 's'); }, pause = function (ms) { return new Promise(function (r) { setTimeout(r, ms || 0); }); };
  // Only the grid on the screen is kept in memory. The others are read again when they are needed, so that a folder with hundreds of grids works too.
  var files = [], cur = null, grid = null, st = null, spare = [], busy = false, later = [], view = null, spot = null, batch = 0, count = 0;
  var opt = { ramp: 'viridis', stretch: 'equal', sun: true, from: 315, deflate: false, wide: false, empty: false, all: true }, thinned = null;
  var SIDE = /(\.aux\.xml|\.xml|\.gi|\.prj|\.gsr2?)$/i, GRIDS = /\.(grd|asc|nc|cdf|gxf)$/i;

  /* ---------- numbers on the page ---------- */
  function num(v, digits) { if (!isFinite(v)) return 'none'; var a = Math.abs(v); if (a && (a < 1e-6 || a >= 1e13)) return v.toExponential(4); return (+v.toPrecision(digits || 8)).toLocaleString('en', { maximumFractionDigits: 10 }); }
  function tick(v, span) { var a = Math.abs(v); if (a >= 1e9 || span && span < 1e-5) return v.toExponential(2); return v.toLocaleString('en', { maximumFractionDigits: span > 0 ? Math.max(0, Math.min(8, 3 - Math.ceil(Math.log10(span)))) : 6 }); }
  function degrees() { return grid && (grid.degrees || C.check(cur.epsg) === 'geographic'); }
  function title(code) { var n = C.nameOf(code); return n ? n + ' (EPSG ' + code + ')' : 'EPSG ' + code; }
  function say(html) { $('msg').innerHTML = html; }
  function dot(s) { return String(s).replace(/\.?$/, '.'); }
  function and(a) { return a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }
  function trouble(e) { return e && e.code && typeof e.code === 'string' ? e.message : e && /^Not(Found|Readable)Error$/.test(e.name) ? 'This file was moved, renamed or changed after you added it, so the browser cannot read it any more. Add it again.' : 'Something went wrong: ' + dot(e && e.message || e); }

  /* ---------- opening ---------- */
  function hold(on) { busy = on; box.setAttribute('aria-busy', on ? 'true' : 'false'); }
  function load(f, layer) { return f.example ? Promise.resolve(G.example()) : f.file.arrayBuffer().then(function (b) { return G.read(b, f.name, { layer: layer || f.layer }); }); }
  function example() { return { example: true, name: '', dir: '', epsg: 0, sides: [], why: [], say: '', nx: 0, ny: 0, square: true, notes: 0, auto: 0 }; }
  function fits(r, f) { var s = r.file.toLowerCase().replace(SIDE, ''), g = f.name.toLowerCase(); return !f.example && (s === g || s === g.replace(/\.[^.]+$/, '')); }
  async function open(list, said) {
    if (!list.length) return; if (busy) { later = later.concat(list); return; } hold(true); batch++; var side = list.filter(function (f) { return SIDE.test(f.name); }), main = list.filter(function (f) { return !SIDE.test(f.name); }), fresh = [], bad = [], first = null, i, told = Date.now();
    say('<p>Reading ' + (main.length > 1 ? main.length + ' files' : esc(list[0].name)) + '\u2026</p>'); await pause(20);
    for (i = 0; i < main.length; i++) {
      var f = known(main[i]); if (f && !(await same(f.file, main[i]))) f = null; f = f || { name: main[i].name, file: main[i], dir: folder(main[i]), epsg: 0, sides: [], why: [] }; f.batch = batch;
      try { var g = await load(f); note(f, g); if (fresh.indexOf(f) < 0) fresh.push(f); if (!first) first = g; } catch (e) { bad.push({ name: (f.dir ? f.dir + '/' : '') + f.name, e: e }); }
      if (Date.now() - told > 700) { told = Date.now(); say('<p>Read ' + (i + 1) + ' of ' + main.length + ' files\u2026</p>'); await pause(); }
    }
    if (fresh.length) { if (files.length && files[0].example) files = []; files = files.concat(fresh.filter(function (f) { return files.indexOf(f) < 0; })); }
    for (i = 0; i < side.length; i++) {
      var n = side[i].name; try {
        if (/\.gsr2?$/i.test(n)) throw new Error('this file from Surfer holds the coordinate system, but we cannot read it yet. Open the grid in Surfer to see the name of the system, then choose it below');
        var b = await side[i].arrayBuffer(), r = /\.gi$/i.test(n) ? C.fromGi(b) : /\.prj$/i.test(n) ? C.fromWkt(Z.decode(b)) : C.fromXml(Z.decode(b)); r.file = n; r.dir = folder(side[i]); r.batch = batch; r.id = ++count; spare = spare.filter(function (q) { return q.file !== r.file || q.dir !== r.dir || q.batch === batch; }).concat(r);
      } catch (e) { if (!(e.code === 'nocrs' && /\.aux\.xml$/i.test(n))) bad.push({ name: n, e: e, side: true }); }   // QGIS writes an .aux.xml for its statistics alone: nothing to report
    }
    spare = spare.filter(function (r) { var hit = owners(r); hit.forEach(function (f) { give(f, r); }); return !hit.length; });
    hold(false); if (fresh.length) await show(fresh[0], first); else if (cur) again();
    said = (said || '') + (bad.length && cur && cur.example ? '<p class="calc__msg">What you see below is still our made-up example.</p>' : '') + bad.slice(0, 8).map(tell).join('') + (bad.length > 8 ? '<p class="calc__msg">And ' + (bad.length - 8) + ' more files that could not be read.</p>' : '');
    say(said + spare.slice(0, 5).map(function (r) {
      var n = r.file.replace(SIDE, ''); return '<p class="calc__msg">' + esc(r.file) + (r.epsg || r.name ? ', which names ' + esc(r.epsg ? title(r.epsg) : '"' + r.name + '"') + ',' : '') + (r.twins ? ' fits more than one grid here, and we do not guess which.' : ' belongs to a grid that is not here. Add ' + esc(/\./.test(n) ? n : n + '.grd') + ' and we will use it.') + (cur.example ? '' : ' <button class="bv__link" type="button" data-use="' + r.id + '">Use it for the grid shown</button>') + '</p>';
    }).join('')); next(said);
  }
  async function same(a, b) {
    try { for (var at = 0, step = 4194304; at < a.size; at += step) { var x = new Uint8Array(await a.slice(at, at + step).arrayBuffer()), y = new Uint8Array(await b.slice(at, at + step).arrayBuffer()), i = 0; while (i < x.length && x[i] === y[i]) i++; if (i < x.length || x.length !== y.length) return false; } return a.size === b.size; } catch (e) { return false; }
  }
  function next(said) { if (later.length) open(later.splice(0), said); }           // files that were dropped while we were busy
  // The last thing the visitor did counts: a file added after a choice by hand replaces it, unless that file says nothing new.
  function give(f, r) {
    var old = f.sides.some(function (q) { return q.file === r.file && q.epsg === r.epsg; }); f.sides = f.sides.filter(function (q) { return q.file !== r.file || q.batch === r.batch; }).concat(r);
    if (r.epsg && !old) f.mine = false; settle(f, f.mine);
  }
  function again() { drawList(); drawSystem(true); drawStats(); drawSave(); reading(); }
  function folder(f) { return f.dir || String(f.webkitRelativePath || '').replace(/\/?[^/]*$/, ''); }
  function known(x) { return files.filter(function (f) { return f.file && f.name === x.name && f.file.size === x.size && f.file.lastModified === x.lastModified && f.dir === folder(x); })[0]; }   // the same file opened again, often together with the .gi this time
  // The grids that a side file belongs to. Folders often hold grids of the same name, so the ones that came with it from the same folder go first. Two equal names count as none.
  function owners(r) {
    var all = files.filter(function (f) { return fits(r, f) && (f.dir === r.dir || !f.dir || !r.dir); }), near = all.filter(function (f) { return f.dir === r.dir && f.batch === r.batch; }); if (near.length) all = near;
    r.twins = all.some(function (f) { return all.some(function (h) { return h !== f && h.name === f.name; }); }); return r.twins ? [] : all;
  }
  function tell(q) {                                                               // a file that did not open: what it is, and what to do with it
    var w = q.e.what, clear = w && /^(kind|empty)$/.test(q.e.code); if (q.side) return '<p class="calc__msg">' + esc(q.name) + ': ' + esc(dot(q.e.message)) + '</p>';
    return '<div class="gc__no"><p><b>' + esc(q.name) + '</b> ' + (w ? 'is ' + esc(w.say) + '.' : 'could not be opened.') + '</p><p>' + esc(clear ? w.fix : trouble(q.e)) + '</p>' + (clear ? w.code.map(function (c) { return '<pre class="code"><code>' + esc(c) + '</code></pre>'; }).join('') : '') + '</div>';
  }
  function note(f, g) {                                                            // what the list and the save buttons need to know, without the grid itself
    ['nx', 'ny', 'x0', 'y0', 'dx', 'dy', 'rot', 'layer'].forEach(function (k) { f[k] = g[k]; });
    f.layers = g.layers && g.layers.length > 1 ? g.layers : null; f.say = g.what ? g.what.say : ''; f.square = G.square(g); f.colour = !!g.rgba; f.wide = g.z instanceof Float64Array; f.wides = f.wide || !!f.layers && !!g.wides; f.odd = g.agrees === 'no'; f.notes = g.notes.length; f.sides = f.sides.filter(function (q) { return !q.own; });
    if (g.wkt) try { var r = C.fromWkt(g.wkt, g.length, 'grid file'); r.own = true; r.file = 'the grid file itself'; f.sides.push(r); } catch (e) { /* no usable text */ }
    settle(f, f.mine);
  }
  // The coordinate system from the files beside the grid. It is used only when nothing speaks against it: no other code, no other name, and no file that contradicts itself.
  // Otherwise the visitor decides. auto = the code that the files give. keep: the visitor has decided, so only the remarks are new.
  function settle(f, keep) {
    var has = f.sides.filter(function (q) { return q.epsg; }), codes = has.map(function (q) { return q.epsg; }).filter(function (c, i, a) { return a.indexOf(c) === i; }), says = has.map(function (q) { return q.file + ' says ' + title(q.epsg); }).join(', ') + '.', chosen = keep && f.epsg;
    var other = f.sides.filter(function (q) { return !q.epsg && (q.no || q.name && !has.some(function (p) { return p.name.toLowerCase() === q.name.toLowerCase(); })); });
    f.auto = codes.length === 1 && !other.length ? codes[0] : 0; f.why = []; if (f.auto && !chosen) has.forEach(function (q) { if (q.alias) f.why.push(q.file + ' calls the system "' + q.alias + '", a name that this page does not know. We use the number in the same file, EPSG ' + q.epsg + '.'); });
    if (codes.length > 1) f.why.push('The files beside this grid do not agree: ' + says + (chosen ? '' : ' Choose the right one.'));
    else if (codes.length && other.length && !chosen) f.why.push(says + ' ' + and(other.map(function (q) { return q.file; })) + (other.length > 1 ? ' do' : ' does') + ' not fit that, so we do not use it by itself. If it is right, choose it by hand.');
    else if (codes.length && keep && codes[0] !== f.epsg) f.why.push(says);
    f.sides.forEach(function (q) { f.why = f.why.concat(q.notes); if (!q.no && other.indexOf(q) >= 0) f.why.push(q.file + ' names the system "' + q.name + '".' + (chosen ? '' : ' That is not an exact EPSG name we know, so we do not guess the code. If you know the code, type it in.')); });
    if (!keep) { f.epsg = f.auto; f.from = f.auto ? has[0].file : ''; }
  }
  // What the list says about a grid that is not on the screen, so that no remark stays hidden among many files.
  function flags(f) {
    var a = [], n = f.notes - (f.odd ? 1 : 0) + f.why.length; if (f.odd) a.push('values do not agree with the header'); if (f.epsg && C.doubt(f, f.epsg)) a.push('coordinates do not fit that system');
    if (n > 0) a.push(n === 1 ? 'one remark' : n + ' remarks'); return a;
  }
  async function show(f, g) {
    var own = !g; if (own) { if (busy) return; hold(true); try { g = await load(f); note(f, g); } catch (e) { say(tell({ name: f.name, e: e })); if (f === cur) { f.layer = grid.layer; drawHead(); } } hold(false); if (!g) return next(); }
    cur = f; grid = g; st = G.stats(g); spot = null; view = null; thinned = null; f.loss = st.loss;
    $('app').hidden = false; drawHead(); again(); paint(); if (own) next();
  }

  /* ---------- words and numbers about the grid ---------- */
  function drawList() {
    $('list').hidden = files.length < 2; if (files.length < 2) return;
    $('list').innerHTML = files.map(function (f, i) { return '<button type="button" data-file="' + i + '"' + (f === cur ? ' aria-current="true"' : '') + '><b>' + esc(f.name) + '</b><small>' + (f.dir ? esc(f.dir) + ', ' : '') + esc(f.say.replace(/^an? /, '').replace(/,.*/, '')) + ', ' + f.nx.toLocaleString('en') + ' by ' + f.ny.toLocaleString('en') + ', ' + (f.epsg ? esc(title(f.epsg)) : '<i>no coordinate system</i>') + flags(f).map(function (t) { return ', <i>' + t + '</i>'; }).join('') + '</small></button>'; }).join('');
  }
  function drawHead() {
    var g = grid, h = '';
    if (cur.example) h += '<p class="calc__msg" style="color:var(--gold)">This is a made-up magnetic survey: buried bodies on a gentle slope, with an empty corner. Open your own grid to replace it.</p>';
    else h += '<p class="gc__kind"><b>' + esc(cur.name) + '</b> is ' + esc(g.what.say) + '.</p>';
    h += '<p class="gc__sub">' + many(g.nx, 'column') + ' by ' + many(g.ny, 'row') + (cur.example ? '' : ', stored as ' + esc(g.numbers)) + (g.title && !cur.example ? '. Title in the file: ' + esc(g.title) : '') + '.' + (g.agrees === 'yes' ? ' What we read agrees with the header of the file: ' + esc(and(g.checked)) + '.' : g.kind === 'geosoft' && !g.agrees && !g.rgba ? ' The header holds no statistics, so there is nothing to compare our reading with.' : '') + '</p>';
    if (g.rot) h += '<p class="gc__note">This grid is rotated by ' + num(Math.abs(g.rot), 6) + ' degrees, ' + (g.rot > 0 ? 'counter-' : '') + 'clockwise. The GeoTIFF keeps the rotation. QGIS draws a rotated raster on new square pixels, so a value you click there can come from the next cell. The numbers in the file are exact.</p>';
    if (!st.n) h += '<p class="calc__msg">Every cell in this grid is empty, so there is nothing to see.</p>'; else if (!st.colour && st.min === st.max && g.nx * g.ny > 1) h += '<p class="gc__note">Every cell has the same value, so the picture has one colour.</p>';
    g.notes.forEach(function (n) { h += '<p class="gc__note">' + esc(n) + '</p>'; });
    $('head').innerHTML = h; $('layerbox').hidden = !(g.layers && g.layers.length > 1);
    if (g.layers && g.layers.length > 1) $('layer').innerHTML = g.layers.slice(0, 200).map(function (l) { return '<option' + (l === g.layer ? ' selected' : '') + '>' + esc(l) + '</option>'; }).join('');
  }
  function drawStats() {
    var g = grid, e = G.extent(g), n = g.nx * g.ny, unit = g.unit ? ' ' + g.unit : '', deg = degrees(), q = [['Columns', num(g.nx)], ['Rows', num(g.ny)], ['Cell size' + (deg ? ', degrees' : ''), G.square(g) ? num(g.dx, 8) : num(g.dx, 6) + ' by ' + num(g.dy, 6)]];
    if (st.n && !st.colour) q.push(['Lowest', num(st.min, 8) + unit], ['Highest', num(st.max, 8) + unit], ['Mean', num(st.mean, 8) + unit], ['Standard deviation', num(st.sd, 5) + unit]);
    q.push(['Empty cells', st.empty.toLocaleString('en') + (st.empty ? ' (' + (st.empty === n ? 100 : Math.min(99.9, Math.max(0.1, st.empty / n * 100))).toFixed(st.empty === n ? 0 : 1) + '%)' : '')], ['West edge', num(e.west, 11)], ['East edge', num(e.east, 11)], ['South edge', num(e.south, 11)], ['North edge', num(e.north, 11)]);
    $('look').hidden = st.colour; $('stats').innerHTML = q.map(function (p) { return '<p><span>' + esc(p[0]) + '</span><b>' + esc(p[1]) + '</b></p>'; }).join('');
  }

  /* ---------- the coordinate system ---------- */
  var FIRST = ['NAD83|U', 'NAD27|U', 'NAD83(CSRS)|U', 'WGS 84|U', 'ETRS89|U', 'ED50|U', 'GDA2020|M', 'GDA94|M', 'AGD84|A', 'AGD66|A', 'SIRGAS 2000|U', 'SAD69|U', 'PSAD56|U', 'WGS 72|U', 'Arc 1950|U', 'Arc 1960|U', 'Adindan|U', 'NAD83|T', 'NAD27|T'], DEGREES = [4326, 4269, 4267, 4617, 4258, 7844, 4283, 4674];
  var groups = {}; C.systems.forEach(function (s) { var k = s.datum + '|' + s.grid; (groups[k] = groups[k] || []).push(s); });
  (function () {
    var label = function (k) { var p = k.split('|'); return p[0] + ' / ' + C.words[p[1]]; }, one = function (k) { return '<option value="' + esc(k) + '">' + esc(label(k)) + '</option>'; };
    $('datum').innerHTML = '<option value="">Not known</option><option value="code">Another system, by its EPSG code</option><optgroup label="Longitude and latitude">' + DEGREES.map(function (c) { return '<option value="' + c + '">' + esc(C.nameOf(c)) + ', degrees</option>'; }).join('') + '</optgroup><optgroup label="Zones, in metres">' + FIRST.map(one).join('') + '</optgroup><optgroup label="More zones">' + Object.keys(groups).filter(function (k) { return FIRST.indexOf(k) < 0; }).sort().map(one).join('') + '</optgroup>';
  })();
  function fillZones(key, code) {
    var L = groups[key]; $('zonebox').hidden = !L; if (!L) return;
    $('zone').innerHTML = '<option value="">Choose</option>' + L.map(function (s) { return s.runs.map(function (r) { var o = ''; for (var z = r[0]; z <= r[1]; z++) { var c = C.zone(s, z); o += '<option value="' + c + '"' + (c === code ? ' selected' : '') + '>' + z + s.half + '</option>'; } return o; }).join(''); }).join('');
  }
  function drawSystem(controls) {
    var c = cur.epsg, f = C.find(c), h;
    if (controls) { var key = !c ? '' : f ? f.sys.datum + '|' + f.sys.grid : DEGREES.indexOf(c) >= 0 ? String(c) : 'code'; $('datum').value = key; fillZones(key, c); $('code').value = c || ''; }
    if (c) {
      h = '<p><b>' + esc(title(c)) + '</b>' + (cur.from ? ', read from ' + esc(cur.from) : cur.mine ? ', chosen by you' : '') + '.' + (C.nameOf(c) ? '' : ' This page does not know the name of that code, so look it up before you use it.'); var e = G.extent(grid), w = C.where(c, (e.west + e.east) / 2, (e.south + e.north) / 2), d = C.doubt(grid, c);
      if (d) h += '</p><p class="calc__msg">' + esc(d) + '</p>'; else if (w && isFinite(w.lat) && isFinite(w.lon)) h += ' With it, the middle of the grid lies near ' + Math.abs(w.lat).toFixed(2) + '&deg; ' + (w.lat < 0 ? 'south' : 'north') + ', ' + Math.abs(w.lon).toFixed(2) + '&deg; ' + (w.lon < 0 ? 'west' : 'east') + '. Is that where the survey was?</p>'; else h += '</p>';
    } else {
      var kind = grid.kind || '', more = !$('zonebox').hidden && !$('zone').value ? 'Now choose the zone.' : $('datum').value === 'code' ? 'Now type the EPSG code.' : cur.example ? 'The example has none, because the place does not exist.' : cur.mine && cur.auto ? 'You set it so.' : cur.sides.length ? 'What came with this grid does not settle it, see below. If you know the system, choose it above.' : grid.degrees ? 'The file says that its coordinates are longitude and latitude, but it does not name the datum. Choose one if you know it.' : /geosoft/.test(kind) ? 'If you have the .grd.gi or .grd.xml file of this grid, drop it in too. If not, choose the system above.' : /esri/.test(kind) ? 'If you have the .prj file of this grid, drop it in too. If not, choose the system above.' : 'This file does not name one. Choose it above.';
      h = '<p><b>Not known.</b> ' + more + ' We never guess it.</p>';
    }
    var span = G.extent(grid); if (degrees() && !(c && C.doubt(grid, c)) && (span.east > 180 + grid.dx || span.west < -180 - grid.dx)) h += '<p class="gc__note">The longitudes run past 180 degrees. That is not a mistake, but some map programs draw such a grid beside the map of the world.</p>';
    cur.why.forEach(function (n) { h += '<p class="gc__note">' + esc(n) + '</p>'; });
    var n = lacking().length, rest = files.length - 1; $('system').innerHTML = h; $('forall').hidden = !(cur.mine && c && n); $('forall').textContent = 'Use this for ' + (n === rest ? 'the other ' + many(n, 'grid') : n + ' of the other ' + rest + ' grids') + ' too';
  }
  // The other grids that can take the choice made here. No file of their own decides, and their coordinates fit. They either have nothing yet and nothing beside them, or
  // the same stands beside them as here: ten grids of one survey often come with ten .gi files that name the same unusual system.
  function sign(f) { return f.sides.map(function (q) { return [q.epsg, q.name].concat(q.notes).join('|'); }).sort().join('||'); }
  function lacking() { var here = sign(cur); return files.filter(function (f) { var s = sign(f); return f !== cur && !f.auto && !(f.mine && !f.lent) && (s === here || !s && !f.epsg) && !C.doubt(f, cur.epsg); }); }
  function choose(code) { cur.epsg = code; cur.mine = true; cur.lent = false; cur.from = ''; settle(cur, true); drawSystem(); drawList(); drawSave(); drawStats(); reading(); }

  /* ---------- the picture ---------- */
  // viridis is the colour map of matplotlib (public domain). The other two are ours.
  var RAMPS = { viridis: ['440154', '482878', '3e4989', '31688e', '26828e', '1f9e89', '35b779', '6ece58', 'b5de2b', 'fde725'], rainbow: ['1a1a8c', '1f4fd8', '1ea7e8', '17c9a4', '3fd047', 'c8e020', 'ffd21a', 'ff8a1a', 'ee2d24', 'f05ac8', 'ffd0f4'], grey: ['101010', 'fafafa'] };
  function ramp(name) { var a = RAMPS[name].map(function (h) { return [0, 2, 4].map(function (i) { return parseInt(h.substr(i, 2), 16); }); }), out = new Uint8Array(768); for (var i = 0; i < 256; i++) { var p = i / 255 * (a.length - 1), k = Math.min(a.length - 2, Math.floor(p)); for (var c = 0; c < 3; c++) out[i * 3 + c] = Math.round(a[k][c] + (a[k + 1][c] - a[k][c]) * (p - k)); } return out; }
  // From a value to one of 256 colours. Equal area: every colour covers the same share of the cells. Linear: equal steps of value.
  function scale() {
    var s = st.sorted, m = s.length, at = function (q) { return q <= 0 ? st.min : q >= 1 ? st.max : s[Math.min(m - 1, Math.floor(q * m))]; };
    if (!m || st.min === st.max) return { of: function () { return 128; }, at: function () { return st.min; }, flat: true };
    if (opt.stretch === 'equal') { var b = new Float64Array(255); for (var i = 0; i < 255; i++) b[i] = at((i + 1) / 256); return { of: function (v) { var lo = 0, hi = 255; while (lo < hi) { var k = lo + hi >> 1; if (v >= b[k]) lo = k + 1; else hi = k; } return lo; }, at: at }; }
    var cut = opt.stretch === 'cut' ? 0.02 : 0, low = at(cut), high = at(1 - cut); if (!(high > low)) { low = st.min; high = st.max; }
    return { of: function (v) { var k = (v - low) / (high - low) * 255; return k < 0 ? 0 : k > 255 ? 255 : Math.round(k); }, at: function (q) { return low + (high - low) * q; }, cut: cut > 0 };
  }
  // Light from the side, 45 degrees high. The height of the relief follows the grid itself, so that weak and strong grids both show their shape.
  function shade(t) {
    var nx = t.nx, ny = t.ny, z = t.z, dx = grid.dx * t.f, dy = grid.dy * t.f, p = new Float32Array(nx * ny), q = new Float32Array(nx * ny), sum = 0, n = 0, i, j, k = 0, a = opt.from * Math.PI / 180, r = grid.rot * Math.PI / 180, E = Math.sin(a), N = Math.cos(a), lx = E * Math.cos(r) + N * Math.sin(r), ly = N * Math.cos(r) - E * Math.sin(r);
    var slope = function (v, a, b, d) { var A = a === a, B = b === b; return A && B ? (b - a) / (2 * d) : B ? (b - v) / d : A ? (v - a) / d : 0; };
    for (j = 0; j < ny; j++) for (i = 0; i < nx; i++, k++) { var v = z[k]; if (v !== v) continue; p[k] = slope(v, i ? z[k - 1] : NaN, i < nx - 1 ? z[k + 1] : NaN, dx); q[k] = slope(v, j ? z[k - nx] : NaN, j < ny - 1 ? z[k + nx] : NaN, dy); sum += p[k] * p[k] + q[k] * q[k]; n++; }
    var up = sum > 0 ? 0.45 / Math.sqrt(sum / n) : 0, out = new Float32Array(nx * ny); for (k = 0; k < out.length; k++) { var x = p[k] * up, y = q[k] * up; out[k] = Math.max(0, 1 - x * lx - y * ly) / Math.sqrt(1 + x * x + y * y); }
    return out;
  }
  // Draws the grid north up into w by h pixels, s map units to a pixel. A rotated grid is drawn rotated.
  function render(w, h, s, e, blank) {
    var g = grid, k0 = Math.max(1, Math.floor(Math.min(s / g.dx, s / g.dy))), t = thinned && thinned.of === g && thinned.f === k0 ? thinned.t : G.thin(g, k0), img = new ImageData(w, h);
    thinned = { of: g, f: k0, t: t }; var d = img.data, pal = ramp(opt.ramp), to = st.colour ? null : scale(), light = opt.sun && !st.colour && !to.flat ? shade(t) : null, a = g.rot * Math.PI / 180, cos = Math.cos(a), sin = Math.sin(a), k = 0;
    for (var py = 0; py < h; py++) for (var px = 0; px < w; px++, k += 4) {
      var x = e.west + (px + 0.5) * s - g.x0, y = e.north - (py + 0.5) * s - g.y0, c, r; if (g.rot) { var X = x * cos + y * sin; y = y * cos - x * sin; x = X; }
      c = x / g.dx + 0.5; r = y / g.dy + 0.5; if (c < 0 || r < 0 || c >= g.nx || r >= g.ny) { if (blank) d[k] = d[k + 1] = d[k + 2] = d[k + 3] = 255; continue; }
      var i = Math.floor(r / t.f) * t.nx + Math.floor(c / t.f), R, B, L;
      if (t.rgba) { i *= 4; if (t.rgba[i + 3]) { d[k] = t.rgba[i]; d[k + 1] = t.rgba[i + 1]; d[k + 2] = t.rgba[i + 2]; d[k + 3] = 255; } else if (blank) d[k] = d[k + 1] = d[k + 2] = d[k + 3] = 255; continue; }
      var v = t.z[i]; if (v !== v) { if (blank) d[k] = d[k + 1] = d[k + 2] = d[k + 3] = 255; continue; }
      var q = to.of(v) * 3; R = pal[q]; B = pal[q + 2]; L = pal[q + 1];
      if (light) { var b = light[i], m = b < 1 ? 0.42 + 0.58 * b : 1, u = b > 1 ? Math.min(0.4, (b - 1) * 0.9) : 0; R = R * m + (255 - R) * u; L = L * m + (255 - L) * u; B = B * m + (255 - B) * u; }
      d[k] = R; d[k + 1] = L; d[k + 2] = B; d[k + 3] = 255;
    }
    return img;
  }
  // The whole grid in at most w by h pixels. The middle of the picture is the middle of the grid, so that even a strip thinner than a pixel is drawn.
  function size(w, h) { var e = G.extent(grid), W = e.east - e.west, H = e.north - e.south, s = Math.max(W / w, H / h), a = Math.max(1, Math.min(w, Math.round(W / s))), b = Math.max(1, Math.min(h, Math.round(H / s))); return { e: { west: (e.west + e.east - a * s) / 2, north: (e.south + e.north + b * s) / 2 }, s: s, w: a, h: b }; }
  function paint() {
    var stage = $('stage'), room = stage.clientWidth - 2; if (room < 40 || !grid) return; var tall = Math.min(620, Math.max(260, window.innerHeight * 0.7)), dpr = Math.min(2, window.devicePixelRatio || 1), css = size(room, tall), q = size(Math.round(css.w * dpr), Math.round(css.h * dpr)), c = $('map');
    c.width = q.w; c.height = q.h; c.style.width = css.w + 'px'; c.style.height = css.h + 'px'; c.getContext('2d').putImageData(render(q.w, q.h, q.s, q.e), 0, 0); view = { e: css.e, s: css.s, w: css.w, h: css.h };
    c.setAttribute('aria-label', 'Picture of the grid, north up. Use the arrow keys to move a point and read its value. With Shift it moves one cell at a time.');
    drawBar(); cross();
  }
  function drawBar() {
    $('barbox').hidden = st.colour || !st.n; if (st.colour || !st.n) return; var to = scale(), pal = ramp(opt.ramp), stops = [], span = st.max - st.min; for (var i = 0; i <= 32; i++) { var k = Math.round(i / 32 * 255) * 3; stops.push('rgb(' + pal[k] + ',' + pal[k + 1] + ',' + pal[k + 2] + ')'); }
    $('bar').style.background = 'linear-gradient(to right,' + stops.join(',') + ')';
    $('ticks').innerHTML = (to.flat ? [0.5] : [0, 0.25, 0.5, 0.75, 1]).map(function (q) { return '<span>' + (to.cut && q === 0 ? '&lt; ' : to.cut && q === 1 ? '&gt; ' : '') + esc(tick(to.at(q), span)) + '</span>'; }).join('');
  }
  // The value under the pointer comes from the grid itself, not from the picture.
  function reading() {
    var out = $('read'); if (!spot) { out.textContent = 'Move over the picture, tap it, or use the arrow keys to read a value.'; return; }
    var p = G.place(grid, spot[0], spot[1]), k = spot[1] * grid.nx + spot[0], deg = degrees(), v = st.colour ? (grid.rgba[k * 4 + 3] ? 'red ' + grid.rgba[k * 4] + ', green ' + grid.rgba[k * 4 + 1] + ', blue ' + grid.rgba[k * 4 + 2] : null) : grid.z[k] === grid.z[k] ? num(grid.z[k], 9) + (grid.unit ? ' ' + grid.unit : '') : null;
    out.innerHTML = '<b>' + esc(v === null ? 'empty' : v) + '</b> at ' + (deg ? 'longitude ' : 'east ') + num(p[0], 10) + ', ' + (deg ? 'latitude ' : 'north ') + num(p[1], 10);
  }
  function cross() { var m = $('cross'), c = $('map'); m.hidden = !(spot && view); if (m.hidden) return; var p = G.place(grid, spot[0], spot[1]); m.style.left = c.offsetLeft + (p[0] - view.e.west) / view.s + 'px'; m.style.top = c.offsetTop + (view.e.north - p[1]) / view.s + 'px'; }
  function point(ev, quiet) {
    if (!view) return; var r = $('map').getBoundingClientRect(), q = G.locate(grid, view.e.west + (ev.clientX - r.left) * view.s, view.e.north - (ev.clientY - r.top) * view.s), c = Math.round(q[0]), w = Math.round(q[1]);
    if (c < 0 || w < 0 || c >= grid.nx || w >= grid.ny) return; spot = [c, w]; $('read').setAttribute('aria-live', quiet ? 'off' : 'polite'); reading(); cross();
  }
  function step(ev) {
    var go = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[ev.key]; if (!go || !view || ev.ctrlKey || ev.altKey || ev.metaKey) return; ev.preventDefault();
    var by = ev.shiftKey ? 1 : Math.max(1, Math.round(view.s * 6 / Math.min(grid.dx, grid.dy))); spot = spot ? [spot[0] + go[0] * by, spot[1] + go[1] * by] : [grid.nx >> 1, grid.ny >> 1];
    spot = [Math.max(0, Math.min(grid.nx - 1, spot[0])), Math.max(0, Math.min(grid.ny - 1, spot[1]))]; $('read').setAttribute('aria-live', 'polite'); reading(); cross();
  }

  /* ---------- saving ---------- */
  var KIND = { tif: ['.tif', 'GeoTIFF'], asc: ['.asc', 'ASCII grid'], csv: ['.csv', 'XYZ file'], png: ['.png', 'picture'] };
  function chosen() { return files.length > 1 && opt.all ? files : [cur]; }
  function jobs(L) { var J = []; L.forEach(function (f) { if (L.length > 1 && f.layers) f.layers.forEach(function (l) { J.push({ f: f, layer: l }); }); else J.push({ f: f, layer: f.layer }); }); return J; }
  function drawSave() {
    var L = chosen(), one = L.length === 1, without = L.filter(function (f) { return !f.epsg; }).length, h, flat = one && (cur.rot || !cur.square || cur.colour);
    $('clear').hidden = !!cur.example; $('which').hidden = files.length < 2; var all = jobs(files).length; $('whichall').textContent = 'All ' + all + ' grids' + (all > files.length ? ' of these ' + files.length + ' files' : '') + ', in a zip'; $('whichone').textContent = 'Only ' + (cur.layers ? cur.layer + ' from ' : '') + (cur.name || 'this grid');
    h = one ? (cur.epsg ? 'The GeoTIFF will carry ' + esc(title(cur.epsg)) + '.' : '<b>No coordinate system is chosen, so the GeoTIFF will not name one.</b> The position is kept. In QGIS you can still set it with Layer, Set CRS of Layer(s).') : (without ? '<b>' + (without === L.length ? 'None of these grids has' : without === 1 ? 'One of these grids has no' : without + ' of these grids have no') + (without === L.length ? ' a' : '') + ' coordinate system.</b> ' + (without === 1 ? 'Its GeoTIFF' : 'Their GeoTIFFs') + ' will not name one.' : 'Every GeoTIFF will carry the coordinate system shown in the list.');
    var marked = one ? 0 : L.filter(function (f) { return flags(f).length; }).length; if (marked) h += ' <b>' + (marked === 1 ? 'One grid has a remark in the list.' : marked + ' grids have remarks in the list.') + '</b> Read ' + (marked === 1 ? 'it' : 'them') + ' before you use the files.';
    if (flat) h += ' An ASCII grid is not possible here: ' + (cur.colour ? 'this grid holds colours, not values' : cur.rot ? 'the format cannot be rotated. Use the GeoTIFF or the XYZ file' : 'the format needs square cells, and these are ' + num(grid.dx, 6) + ' by ' + num(grid.dy, 6) + '. Use the GeoTIFF or the XYZ file') + '.';
    else h += ' An ASCII grid and an XYZ file cannot hold a coordinate system, so write it down beside them.';
    if (one && cur.layers) h += ' This file holds ' + cur.layers.length + ' grids. Only ' + esc(cur.layer) + ', the one you see, is saved.';
    $('carry').innerHTML = h; box.querySelector('[data-save="asc"]').disabled = !!flat; $('widebox').hidden = !(one ? cur.loss > 0 : L.some(function (f) { return f.wides; })); $('wideby').textContent = one && cur.loss > 0 ? 'Without it, the GeoTIFF rounds values by ' + up(cur.loss) + ' at most.' : 'Without it, the values in the GeoTIFF keep about 7 digits.'; $('wideby').textContent += ' The ASCII grid and the XYZ file always keep all digits.'; $('packbox').hidden = typeof CompressionStream !== 'function';
  }
  function up(v) { var p = Math.pow(10, 1 - Math.floor(Math.log10(v))); var n = Math.ceil(v * p - 1e-9) / p; return n >= 100 ? String(Math.round(n)) : n.toPrecision(2); }      // two digits, never less than the true number
  async function make(kind, f, g) {
    var o = { epsg: f.epsg, deflate: opt.deflate, wide: opt.wide, empty: opt.empty, stats: g === grid ? st : undefined };
    return kind === 'tif' ? G.tiff(g, o) : kind === 'asc' ? G.asc(g, o) : kind === 'csv' ? G.xyz(g, o) : picture(g, f);
  }
  // Names for the saved files. In a zip the folders stay as they were, so that two grids called mag.grd are not mixed up.
  function titles(L, end) {
    var by = Object.create(null), seen = Object.create(null), names = []; L.forEach(function (j, i) { (by[j.f.dir] = by[j.f.dir] || []).push(i); });
    Object.keys(by).forEach(function (d) {
      var n = Z.fileNames(by[d].map(function (i) { var f = L[i].f; return f.example ? 'made-up-example' : f.name.replace(/\.(grd|asc|nc|cdf|txt|dat|agr)$/i, '') + (f.layers ? '-' + L[i].layer : ''); }), end), path = d && L.length > 1 ? d.split('/').map(function (p) { return Z.fileNames([p], '')[0] + '/'; }).join('') : '';
      by[d].forEach(function (i, k) { var base = path + n[k].slice(0, -end.length), name = base, c = 2; while (seen[name.toLowerCase()]) name = base + '_' + c++; seen[name.toLowerCase()] = true; names[i] = name + end; });
    });
    return names;
  }
  async function save(kind) {
    if (busy) return; hold(true); var L = jobs(chosen()), out = $('saved'), left = [], pack = [], weight = 0, part = 0, done = 0, i, own, said = [], names = titles(L, KIND[kind][0]); out.textContent = 'Working\u2026'; await pause(20);
    var ship = async function (last) { if (!pack.length) return; part++; var blob = await Z.zip(pack); pack = []; weight = 0; Z.save(blob, 'grids-' + kind + (part > 1 || !last ? '-' + part : '') + '.zip'); };
    try {
      for (i = 0; i < L.length; i++) {
        try {
          var f = L[i].f, g = f === cur && (!f.layers || L[i].layer === grid.layer) ? grid : await load(f, L[i].layer), own = f; if (f.layers && g !== grid) { own = Object.assign({}, f); note(own, g); if (own.mine && own.epsg && C.doubt(g, own.epsg)) { said.push(f.name + ', ' + L[i].layer + ': its coordinates do not fit ' + title(own.epsg) + ', so it was saved without a coordinate system. Open that grid here to choose one.'); own.epsg = 0; own.wrong = true; } g.notes.concat(own.epsg === f.epsg || own.wrong ? [] : [own.epsg ? 'carries ' + title(own.epsg) + '.' : 'No coordinate system.']).forEach(function (n) { said.push(f.name + ', ' + L[i].layer + ': ' + n); }); } var b = await Z.sound(function () { return make(kind, own, g); }); done++;
          if (L.length === 1) Z.save(b, names[0]); else { pack.push({ name: names[i], data: new Uint8Array(await b.arrayBuffer()) }); weight += b.size; if (weight > 4e8) await ship(i === L.length - 1); }
        } catch (e) { left.push((L[i].f.dir ? L[i].f.dir + '/' : '') + L[i].f.name + (L[i].f.layers ? ', ' + L[i].layer : '') + ': ' + trouble(e)); }
        if (L.length > 1) { out.textContent = 'Converted ' + (i + 1) + ' of ' + L.length + '\u2026'; await pause(); }
      }
      await ship(true);
      out.innerHTML = (done ? 'Saved ' + (L.length === 1 ? esc(names[0]) : done + ' of ' + L.length + ' grids in ' + many(part, 'zip file')) + '.' : 'Nothing was saved.') + (kind === 'tif' && done && L.length === 1 && !cur.colour ? (opt.wide && cur.wide ? ' Values in 64 bits, unchanged.' : cur.loss > 0 ? ' Values in 32 bits, rounded by ' + up(cur.loss) + ' at most.' : ' Every value is unchanged.') : '') + said.slice(0, 6).map(function (t) { return '<span class="calc__msg">' + esc(t) + '</span>'; }).join('') + left.slice(0, 6).map(function (t) { return '<span class="calc__msg">' + esc(t) + '</span>'; }).join('') + (left.length > 6 ? '<span class="calc__msg">And ' + (left.length - 6) + ' more.</span>' : '');
    } catch (e) { out.innerHTML = '<span class="calc__msg">' + esc(trouble(e)) + '</span>'; }
    hold(false); next();
  }
  // The picture on white, with its colour bar, for a report.
  function picture(g, f) {
    var was = [grid, st], c; try {
      grid = g; st = g === was[0] ? st : G.stats(g); var most = 2400, q = size(most, most), cells = Math.max(g.nx, g.ny); if (cells < 800) q = size(1200, 1200); c = document.createElement('canvas'); var pad = 48, foot = st.colour || !st.n ? 0 : 92, W = Math.max(q.w, 640), x; c.width = W + pad * 2; c.height = q.h + pad * 2 + 44 + foot; x = c.getContext('2d');
      x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.fillStyle = '#111'; x.font = '600 26px Arial, sans-serif'; x.fillText(f.example ? 'Made-up example' : f.name, pad, pad + 8, W); x.putImageData(render(q.w, q.h, q.s, q.e, true), pad + (W - q.w >> 1), pad + 32);
      if (foot) { var y = pad + 32 + q.h + 28, pal = ramp(opt.ramp), to = scale(), i; for (i = 0; i < W; i++) { var k = Math.floor(i / W * 256) * 3; x.fillStyle = 'rgb(' + pal[k] + ',' + pal[k + 1] + ',' + pal[k + 2] + ')'; x.fillRect(pad + i, y, 1, 22); } x.fillStyle = '#111'; x.font = '20px Arial, sans-serif'; (to.flat ? [0.5] : [0, 0.25, 0.5, 0.75, 1]).forEach(function (q2) { x.textAlign = q2 === 0 ? 'left' : q2 === 1 ? 'right' : 'center'; x.fillText((to.cut && q2 === 0 ? '< ' : to.cut && q2 === 1 ? '> ' : '') + tick(to.at(q2), st.max - st.min) + (q2 === 1 && g.unit ? ' ' + g.unit : ''), pad + W * q2, y + 48); }); }
    } finally { grid = was[0]; st = was[1]; if (grid !== g) thinned = null; }
    return new Promise(function (r, no) { c.toBlob(function (b) { if (b) r(b); else no(new Error('the browser could not make the picture')); }, 'image/png'); });
  }

  /* ---------- what the visitor does ---------- */
  box.addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    if (b.dataset.file) { var f = files[+b.dataset.file]; show(f).then(function () { var n = $('list').querySelector('[data-file="' + files.indexOf(f) + '"]'); if (n) n.focus({ preventScroll: true }); }); }
    else if (b.dataset.save) save(b.dataset.save);
    else if (b.dataset.use) { var r = spare.filter(function (q) { return q.id === +b.dataset.use; })[0]; spare = spare.filter(function (q) { return q !== r; }); if (r) { cur.sides = [r]; cur.mine = false; settle(cur); again(); } b.closest('p').remove(); $('datum').focus(); }
    else if (b.id === 'gc-forall') { var c = cur.epsg, L = lacking(), not = files.filter(function (q) { return !q.auto && !q.epsg && L.indexOf(q) < 0; }).length; L.forEach(function (q) { q.epsg = c; q.mine = q.lent = true; q.from = ''; settle(q, true); }); drawList(); drawSystem(); drawSave(); b.hidden = true; $('system').insertAdjacentHTML('beforeend', '<p>Now also used for ' + many(L.length, 'other grid') + '.' + (not ? ' ' + many(not, 'grid') + (not === 1 ? ' still has' : ' still have') + ' none, because this system does not fit ' + (not === 1 ? 'it' : 'them') + '.' : '') + '</p>'); }
    else if (b.id === 'gc-clear' && !busy) { files = [example()]; spare = []; say(''); $('saved').textContent = ''; show(files[0]); $('input').focus(); }
  });
  box.addEventListener('change', function (e) {
    var t = e.target, id = t.id.replace('gc-', '');
    if (id === 'ramp' || id === 'stretch') { opt[id] = t.value; paint(); } else if (id === 'sun') { opt.sun = t.checked; $('frombox').hidden = !t.checked; paint(); }
    else if (id === 'deflate' || id === 'wide') opt[id] = t.checked; else if (id === 'skip') opt.empty = !t.checked;
    else if (t.name === 'gc-all') { opt.all = t.value === 'all'; drawSave(); }
    else if (id === 'datum') { fillZones(t.value, 0); var n = +t.value || 0; if (n || !t.value) { $('code').value = n || ''; choose(n); } else { $('code').value = ''; choose(0); if (t.value === 'code') $('code').focus(); } }
    else if (id === 'zone') { $('code').value = t.value; choose(+t.value || 0); }
    else if (id === 'code') { var c = +String(t.value).replace(/^\s*EPSG\s*:?\s*/i, '') || 0; choose(C.check(c) ? c : 0); if (C.check(c) || !t.value.trim()) drawSystem(true); else $('system').innerHTML = '<p class="calc__msg">' + esc(t.value.trim().slice(0, 30)) + ' is not the EPSG code of a map projection or of longitude and latitude. Codes look like 26917 or 4326.</p>'; }
    else if (id === 'layer') { if (busy) t.value = grid.layer; else { cur.layer = t.value; show(cur); } }
  });
  $('code').addEventListener('input', function () { var c = +this.value.replace(/^\s*EPSG\s*:?\s*/i, ''); if (c > 999 && C.check(c) && c !== cur.epsg) { var at = this.value; choose(c); drawSystem(true); this.value = at; } });   // as soon as the code is a real one, so that a click on a save button does not come too early
  var wait = 0; $('from').addEventListener('input', function () { opt.from = +this.value; $('deg').textContent = this.value; cancelAnimationFrame(wait); wait = requestAnimationFrame(paint); });
  var map = $('map'); map.addEventListener('pointermove', function (e) { if (e.pointerType !== 'touch') point(e, true); }); map.addEventListener('click', function (e) { point(e); }); map.addEventListener('keydown', step);
  $('input').addEventListener('change', function () { open([].slice.call(this.files)); this.value = ''; });
  $('dir').addEventListener('change', function () { inside([].slice.call(this.files)); this.value = ''; });
  function inside(L, lost) {                                                       // of a folder: only what could be a grid
    var all = L.length; L = L.filter(function (f) { return GRIDS.test(f.name) || SIDE.test(f.name); }); all -= L.length; lost = lost ? '<p class="calc__msg">' + many(lost, 'file') + ' in that folder could not be opened.</p>' : ''; if (all && L.length) lost += '<p>' + many(all, 'other file') + ' in that folder ' + (all === 1 ? 'has' : 'have') + ' another ending and ' + (all === 1 ? 'was' : 'were') + ' left out.</p>';
    if (L.length) open(L, lost); else if (!busy) say(lost + '<p class="calc__msg">There is no .grd, .asc or .nc file in that folder.</p>');
  }
  // Files may be dropped anywhere on the page: beside the box the browser would leave the page and open the file by itself.
  var drop = $('drop'), carries = function (e) { return e.dataTransfer && [].indexOf.call(e.dataTransfer.types || [], 'Files') >= 0; };
  ['dragover', 'dragenter'].forEach(function (n) { document.addEventListener(n, function (e) { if (!carries(e)) return; e.preventDefault(); drop.classList.add('is-over'); }); }); document.addEventListener('dragleave', function (e) { if (!e.relatedTarget) drop.classList.remove('is-over'); });
  document.addEventListener('drop', async function (e) {
    if (!carries(e)) return; e.preventDefault(); drop.classList.remove('is-over'); if (!box.contains(e.target)) box.scrollIntoView({ block: 'start' });
    var lost = 0, items = [].slice.call(e.dataTransfer.items || []).map(function (i) { return i.webkitGetAsEntry && i.webkitGetAsEntry(); }).filter(Boolean), plain = [].slice.call(e.dataTransfer.files), out = [];
    if (!items.some(function (i) { return i.isDirectory; })) return open(plain);
    var walk = async function (n) {
      if (n.isFile) { var f = await new Promise(function (r, no) { n.file(r, no); }); f.dir = n.fullPath.replace(/^\//, '').replace(/\/?[^/]*$/, ''); out.push(f); return; }
      var rd = n.createReader(), more; do { more = await new Promise(function (r, no) { rd.readEntries(r, no); }); for (var i = 0; i < more.length; i++) await each(more[i]); } while (more.length);
    }, each = async function (n) { try { await walk(n); } catch (x) { lost++; } };
    for (var i = 0; i < items.length; i++) await each(items[i]);
    inside(out, lost);
  });
  var late = 0, wide = 0; window.addEventListener('resize', function () { clearTimeout(late); late = setTimeout(function () { if ($('stage').clientWidth !== wide) { wide = $('stage').clientWidth; paint(); } }, 120); });

  // Some browsers keep the choices of the last visit when a page is loaded again. What is on the screen counts.
  opt.ramp = $('ramp').value; opt.stretch = $('stretch').value; opt.sun = $('sun').checked; opt.from = +$('from').value; opt.deflate = $('deflate').checked; opt.wide = $('wide').checked; opt.empty = !$('skip').checked; opt.all = box.querySelector('[name="gc-all"][value="all"]').checked; $('frombox').hidden = !opt.sun; $('deg').textContent = opt.from;
  files = [example()]; show(files[0]);
  window.GridView = { open: open, state: function () { return { files: files, cur: cur, grid: grid, stats: st, opt: opt, view: view, spot: spot }; } };
})();
