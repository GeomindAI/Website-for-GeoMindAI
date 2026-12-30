/* GeoMind AI: reads 3D model files in the browser. OMF 1, DXF, OBJ, STL, PLY and GOCAD text files.
   Written from the public descriptions of each format. No library, nothing is uploaded.

   read(name, buffer, mtl) gives { format, name, units, notes: [text], parts: [part] }. A part is one thing in the model:
     { name, kind: 'surface' | 'lines' | 'points' | 'blocks', color: '#rrggbb' or null, v: Float64Array of x y z,
       t: Uint32Array of triangles (surface), s: Uint32Array of segments (lines), hole: true for a drill hole trace,
       grid: { size: [nu, nv, nw], steps: [u, v, w], axes: [u, v, w], origin } (blocks),
       data: [{ name, on: 'vertices' | 'faces' | 'segments' | 'cells', type: 'number' | 'class' | 'color' | 'text', values, names, colors, limits }] }
   Whatever is left out, guessed or changed is told in the notes. */
(function (root) {
  'use strict';
  var node = typeof module !== 'undefined' && module.exports, OWN = 'Colour in the file', GREY = '#969696';

  function fail(code, text) { var e = new Error(text); e.code = code; return e; }
  function many(n, w) { return n.toLocaleString('en-US') + ' ' + w + (n === 1 ? '' : 's'); }
  function some(l) { l = l.filter(function (q, i) { return l.indexOf(q) === i; }).map(function (q) { return '"' + q + '"'; }); return l.length > 6 ? l.slice(0, 5).join(', ') + ' and ' + (l.length - 5) + ' more' : l.length > 1 ? l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1] : l.join(''); }
  function counted(o) { return Object.keys(o).map(function (k) { return o[k].toLocaleString('en-US') + ' ' + k; }).join(', '); }
  function hex(r, g, b) { return '#' + [r, g, b].map(function (q) { return ('0' + Math.max(0, Math.min(255, Math.round(q))).toString(16)).slice(-2); }).join(''); }
  function num(s) { return s === undefined || s === '' || /^\s*$/.test(s) ? NaN : +s; } // an empty place is not a zero
  // numbers are added one by one without knowing how many will come
  function List(Type) { this.a = new Type(1024); this.n = 0; }
  List.prototype.add = function (x) { if (this.n === this.a.length) { var b = new this.a.constructor(this.n * 2); b.set(this.a); this.a = b; } this.a[this.n++] = x; };
  List.prototype.all = function () { return this.a.slice(0, this.n); };
  function part(name, kind, color) { return { name: name || '', kind: kind, color: color || null, v: new List(Float64Array), t: new List(Uint32Array), s: new List(Uint32Array), data: [] }; }
  function point(p, x, y, z) { p.v.add(x); p.v.add(y); p.v.add(z); return p.v.n / 3 - 1; }
  function finish(p) { p.v = p.v.all ? p.v.all() : p.v; if (p.kind === 'surface') p.t = p.t.all ? p.t.all() : p.t; else delete p.t; if (p.kind === 'lines') p.s = p.s.all ? p.s.all() : p.s; else delete p.s; return p; }
  function good(p) { return p.kind === 'blocks' || p.v.length > 0 && (p.kind === 'surface' ? p.t.length : p.kind === 'lines' ? p.s.length : 1) > 0; }
  function text(buf) { var b = new Uint8Array(buf), s = new TextDecoder('utf-8').decode(b); return s.indexOf('\uFFFD') < 0 ? s : new TextDecoder('windows-1252').decode(b); }
  // goes through the lines of a long text without making a list of millions of lines
  function eachLine(s, f) { var i = 0, n = s.length, k = 0; while (i < n) { var j = s.indexOf('\n', i); if (j < 0) j = n; if (f(s.charCodeAt(j - 1) === 13 ? s.slice(i, j - 1) : s.slice(i, j), k++) === false) return; i = j + 1; } }

  // ------------------------------------------------------------------ a face with more than three corners, cut into triangles
  // S holds x y z of its n corners. Calls f(i, j, k) for each triangle, by the place in S. False: the edges cross each other, so the shape is not certain.
  // A face without a dent is cut from its first corner. A dent is found because one of those triangles then looks the other way.
  var S = [];
  function cut(n, f) {
    if (n < 4) { if (n === 3) f(0, 1, 2); return true; }
    var i, a, b, c, N = [0, 0, 0], fine = true, area = 0;
    function way(a, b, c) { // direction and twice the area of one triangle
      var ax = S[a * 3], ay = S[a * 3 + 1], az = S[a * 3 + 2], ux = S[b * 3] - ax, uy = S[b * 3 + 1] - ay, uz = S[b * 3 + 2] - az, wx = S[c * 3] - ax, wy = S[c * 3 + 1] - ay, wz = S[c * 3 + 2] - az; return [uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx];
    }
    function dot(p, q) { return p[0] * q[0] + p[1] * q[1] + p[2] * q[2]; }
    if (n === 4) {
      a = way(0, 1, 2); b = way(0, 2, 3); if (dot(a, b) >= 0) { f(0, 1, 2); f(0, 2, 3); return true; }
      fine = dot(way(1, 2, 3), way(1, 3, 0)) > 0; if (fine) { f(1, 2, 3); f(1, 3, 0); } else { f(0, 1, 2); f(0, 2, 3); } return fine;
    }
    for (i = 2; i < n; i++) { c = way(0, i - 1, i); N[0] += c[0]; N[1] += c[1]; N[2] += c[2]; area += Math.sqrt(dot(c, c)); }
    for (i = 2; i < n && fine; i++) fine = dot(way(0, i - 1, i), N) > 1e-12 * area * area; if (!(area > 0)) fine = true;
    function fan() { for (var i = 2; i < n; i++) f(0, i - 1, i); } if (fine) { fan(); return true; }
    // seen from the side from which it looks largest, corners are cut off one after the other
    var k = Math.abs(N[0]) > Math.abs(N[1]) ? Math.abs(N[0]) > Math.abs(N[2]) ? 0 : 2 : Math.abs(N[1]) > Math.abs(N[2]) ? 1 : 2, u = (k + 1) % 3, w = (k + 2) % 3, turn = N[k] < 0 ? -1 : 1, X = [], Y = [], l = [], out = [], work = 0, tiny = 1e-12 * area, miss = 0, flat = false, at = 0;
    for (i = 0; i < n; i++) { X.push((S[i * 3 + u] - S[u]) * turn); Y.push(S[i * 3 + w] - S[w]); l.push(i); }
    function side(a, b, c) { return (X[b] - X[a]) * (Y[c] - Y[a]) - (Y[b] - Y[a]) * (X[c] - X[a]); }
    function same(a, b) { return X[a] === X[b] && Y[a] === Y[b]; }
    while (l.length > 3 && miss <= l.length * 2 && work < 3e7) {
      at %= l.length; a = l[(at + l.length - 1) % l.length]; b = l[at]; c = l[(at + 1) % l.length]; var q = side(a, b, c), ear = q > tiny;
      if (ear) for (i = 0; i < l.length && ear; i++) { var p = l[i]; work++; if (p !== a && p !== b && p !== c && !same(p, a) && !same(p, b) && !same(p, c) && side(a, b, p) >= 0 && side(b, c, p) >= 0 && side(c, a, p) >= 0) ear = false; }
      flat = miss > l.length && Math.abs(q) <= tiny; // a corner in the middle of a straight edge takes no area with it
      if (ear) out.push(a, b, c); if (ear || flat) { l.splice(at, 1); miss = 0; } else { at++; miss++; } work++;
    }
    if (l.length !== 3 || side(l[0], l[1], l[2]) < -tiny) { fan(); return false; } if (side(l[0], l[1], l[2]) > tiny) out.push(l[0], l[1], l[2]);
    for (i = 0; i < out.length; i += 3) f(out[i], out[i + 1], out[i + 2]); return true;
  }
  // one face of a part by the numbers of its corners; false when its edges cross
  function face(p, ids) {
    var n = ids.length, i, k, t = p.t, v = p.v.a; if (n === 3) { t.add(ids[0]); t.add(ids[1]); t.add(ids[2]); return true; }
    for (i = 0; i < n; i++) { k = ids[i] * 3; S[i * 3] = v[k]; S[i * 3 + 1] = v[k + 1]; S[i * 3 + 2] = v[k + 2]; } return cut(n, function (a, b, c) { t.add(ids[a]); t.add(ids[b]); t.add(ids[c]); });
  }
  function crossed(n) { return many(n, 'face') + (n === 1 ? ' has' : ' have') + ' edges that cross each other. Their shape is not certain, so look at them closely.'; }

  // ------------------------------------------------------------------ OMF, version 1
  async function inflate(bytes) {
    var d = new DecompressionStream('deflate'), w = d.writable.getWriter(); w.write(bytes).catch(function () { }); w.close().catch(function () { }); return new Uint8Array(await new Response(d.readable).arrayBuffer());
  }
  async function omf(buf, name) {
    var v = new DataView(buf), b = new Uint8Array(buf), json, notes = [], at = Number(v.getBigUint64(52, true)), ver = String.fromCharCode.apply(null, b.subarray(4, 36)).replace(/\0.*$/, '');
    if (at < 60 || at >= buf.byteLength) throw fail('cut', 'the file is cut short: its list of contents is missing');
    try { json = JSON.parse(new TextDecoder('utf-8').decode(b.subarray(at))); } catch (e) { throw fail('cut', 'the file is damaged: its list of contents cannot be read'); }
    var get = function (id) { return id && typeof id === 'object' ? id : json[id]; }, cls = function (o) { return o && o.__class__ || ''; }, project = Object.keys(json).map(function (k) { return json[k]; }).filter(function (o) { return cls(o) === 'Project'; })[0]; if (!project) throw fail('empty', 'the file has no project in it');
    var axis = function (a, d) { if (Array.isArray(a) && a.length === 3) return a.map(Number); var w = { X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1], EAST: [1, 0, 0], NORTH: [0, 1, 0], UP: [0, 0, 1], WEST: [-1, 0, 0], SOUTH: [0, -1, 0], DOWN: [0, 0, -1] }[String(a).toUpperCase()]; return w || d; }, zero = [0, 0, 0], base = axis(project.origin, zero);
    var cache = {}, array = async function (id) {
      if (id == null) return null; if (typeof id === 'string' && cache[id]) return cache[id]; var o = get(id), a = o && o.array !== undefined ? o.array : o, out; if (a == null) return null; if (Array.isArray(a)) out = a;
      else { if (!(a.start >= 60) || a.start + a.length > buf.byteLength) throw fail('cut', 'the file is cut short: some numbers are missing'); var raw; try { raw = await inflate(b.subarray(a.start, a.start + a.length)); } catch (e) { throw fail('damaged', 'the file is damaged: some numbers cannot be unpacked'); }
        var n = raw.byteLength >> 3, d = new DataView(raw.buffer, raw.byteOffset, raw.byteLength); if (a.dtype === '<i8') { out = new Float64Array(n); for (var i = 0; i < n; i++) out[i] = d.getInt32(i * 8 + 4, true) * 4294967296 + d.getUint32(i * 8, true); } else if (a.dtype === '<f8') out = new Float64Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + n * 8)); else throw fail('type', 'the file has numbers of an unknown kind (' + a.dtype + ')'); }
      if (typeof id === 'string') cache[id] = out; return out;
    };
    var colour = function (c) { return Array.isArray(c) && c.length > 2 ? hex(c[0], c[1], c[2]) : /^#[0-9a-f]{6}$/i.test(c || '') ? c.toLowerCase() : null; }, arrows = [], strange = [], homeless = [], nameless = [], pictures = [];
    // classes without a name get one, so that they are not taken for "no value"
    function named(r) {
      var top = -1, used = false, i, l = r.names || (r.names = []), miss = function (k) { return l[k] === undefined || l[k] === null || String(l[k]).trim() === ''; }; for (i = 0; i < r.values.length; i++) { var q = Math.round(r.values[i]); if (q >= 0 && q < 32767) { if (q > top) top = q; if (!used && miss(q)) used = true; } }
      if (used) { nameless.push(r.name); for (i = 0; i <= Math.max(top, (r.colors || []).length - 1); i++) if (miss(i)) l[i] = 'Class ' + (i + 1); }
    }
    async function data(el, sizes) {
      var out = [], list = el.data || [], of = function (d) { return (d.name || 'a value without a name') + (el.name ? ' (' + el.name + ')' : ''); };
      for (var i = 0; i < list.length; i++) {
        var d = get(list[i]), c = cls(d), on = d && d.location, r = { name: d && d.name || '', on: on }; if (!d) continue; if (/^Vector[23]Data$/.test(c)) { arrows.push(of(d)); continue; } if (!/^(Scalar|Mapped|Color|String|DateTime)Data$/.test(c)) { strange.push(of(d)); continue; } if (sizes[on] === 0) continue;
        var vals = sizes[on] ? await array(d.array) : null; if (!vals) { homeless.push(of(d)); continue; }
        if (c === 'ScalarData') { r.type = 'number'; r.values = vals; var m = get(d.colormap); if (m && m.limits) { r.limits = m.limits.map(Number); var g = await array(m.gradient); if (g) r.ramp = Array.from(g).map(colour).filter(Boolean); } }
        else if (c === 'MappedData') { r.type = 'class'; r.values = vals; for (var k = 0; k < (d.legends || []).length; k++) { var l = get(d.legends[k]), w = l && get(l.values), q = l && await array(l.values); if (!q) continue; if (cls(w) === 'ColorArray') r.colors = Array.from(q).map(colour); else if (!r.names) r.names = Array.from(q).map(function (x) { return x == null ? '' : String(x); }); } }
        else if (c === 'ColorData') { r.type = 'color'; r.values = vals.length && Array.isArray(vals[0]) ? Array.from(vals).map(colour) : vals.length === sizes[on] * 3 ? Array.from({ length: sizes[on] }, function (_, j) { return hex(vals[j * 3], vals[j * 3 + 1], vals[j * 3 + 2]); }) : Array.from(vals).map(colour); }
        else { r.type = 'text'; r.values = Array.from(vals).map(String); }
        if (r.values.length !== sizes[on]) { notes.push('"' + r.name + '" has ' + r.values.length.toLocaleString('en-US') + ' values for ' + sizes[on].toLocaleString('en-US') + ' places, so it is left out.'); continue; } if (r.type === 'class') named(r); out.push(r);
      } return out;
    }
    var moved = function (a, o) { var out = new Float64Array(a.length); for (var i = 0; i < a.length; i++) out[i] = a[i] + o[i % 3]; return out; }, sum = function (a) { var c = [0]; for (var i = 0; i < a.length; i++) c.push(c[i] + a[i]); return c; }, parts = [], other = {};
    for (var e = 0; e < (project.elements || []).length; e++) {
      var el = get(project.elements[e]), kind = cls(el), g = el && get(el.geometry), gc = cls(g); if (!g) { if (el) other[(kind || 'Element') + ' without a shape'] = 1; continue; } var o = axis(g.origin, zero).map(function (q, i) { return q + base[i]; }), p = { name: el.name || '', color: colour(el.color), data: [] };
      if (kind === 'PointSetElement') { p.kind = 'points'; p.v = moved(await array(g.vertices), o); p.data = await data(el, { vertices: p.v.length / 3 }); }
      else if (kind === 'LineSetElement') { p.kind = 'lines'; p.v = moved(await array(g.vertices), o); p.s = Uint32Array.from(await array(g.segments)); p.hole = el.subtype === 'borehole'; p.data = await data(el, { vertices: p.v.length / 3, segments: p.s.length / 2 }); }
      else if (gc === 'SurfaceGeometry') { p.kind = 'surface'; p.v = moved(await array(g.vertices), o); p.t = Uint32Array.from(await array(g.triangles)); p.data = await data(el, { vertices: p.v.length / 3, faces: p.t.length / 3 }); }
      else if (gc === 'SurfaceGridGeometry') {
        // a grid of nodes: the first direction runs fastest, and each node is pushed off the plane by its own offset
        var su = sum(await array(g.tensor_u)), sv = sum(await array(g.tensor_v)), a = axis(g.axis_u, [1, 0, 0]), c2 = axis(g.axis_v, [0, 1, 0]), w = [a[1] * c2[2] - a[2] * c2[1], a[2] * c2[0] - a[0] * c2[2], a[0] * c2[1] - a[1] * c2[0]], off = await array(g.offset_w), nu = su.length, nv = sv.length, pv = new Float64Array(nu * nv * 3), tt = new Uint32Array((nu - 1) * (nv - 1) * 6), k = 0;
        for (var j = 0; j < nv; j++) for (var i = 0; i < nu; i++) { var id = j * nu + i, h = off ? off[id] == null ? NaN : off[id] : 0; for (var x = 0; x < 3; x++) pv[id * 3 + x] = o[x] + a[x] * su[i] + c2[x] * sv[j] + w[x] * h; if (i < nu - 1 && j < nv - 1) { tt[k++] = id; tt[k++] = id + 1; tt[k++] = id + nu; tt[k++] = id + 1; tt[k++] = id + nu + 1; tt[k++] = id + nu; } }
        p.kind = 'surface'; p.v = pv; p.t = tt; p.data = (await data(el, { vertices: nu * nv, faces: (nu - 1) * (nv - 1) })).map(function (d) { if (d.on === 'faces') { var two = []; for (var q = 0; q < d.values.length; q++) two.push(d.values[q], d.values[q]); d.values = d.type === 'number' || d.type === 'class' ? Float64Array.from(two) : two; } return d; });
      } else if (gc === 'VolumeGridGeometry') {
        var st = [await array(g.tensor_u), await array(g.tensor_v), await array(g.tensor_w)].map(function (q) { return Float64Array.from(q || []); }), size = st.map(function (q) { return q.length; }), cells = size[0] * size[1] * size[2]; p.kind = 'blocks'; p.v = new Float64Array(0); p.grid = { size: size, steps: st, axes: [axis(g.axis_u, [1, 0, 0]), axis(g.axis_v, [0, 1, 0]), axis(g.axis_w, [0, 0, 1])], origin: o }; p.data = await data(el, { cells: cells });
      } else { other[kind] = 1; continue; }
      if ((el.textures || []).length) pictures.push(p.name || 'a part without a name');
      if (p.t) for (var ti = 0, top = p.v.length / 3; ti < p.t.length; ti++) if (p.t[ti] >= top) throw fail('damaged', 'the file is damaged: a triangle in "' + p.name + '" points at a corner that is not there');
      if (p.s) for (var si = 0, end = p.v.length / 3; si < p.s.length; si++) if (p.s[si] >= end) throw fail('damaged', 'the file is damaged: a line in "' + p.name + '" points at a point that is not there');
      parts.push(p);
    }
    notes = inOrder(parts.filter(function (p) { return p.kind === 'blocks' && p.data.length; })).concat(notes);
    if (nameless.length) notes.push('Classes without a name in the file: ' + some(nameless) + '. We call them Class 1, Class 2 and so on, in the order of the file.');
    if (arrows.length) notes.push('Left out, because this page does not show directions: ' + some(arrows) + '.'); if (strange.length) notes.push('Left out, because this page does not know this kind of value: ' + some(strange) + '.'); if (homeless.length) notes.push('Left out, because the numbers or their place are missing in the file: ' + some(homeless) + '.');
    if (pictures.length) notes.push('The file has a picture for ' + some(pictures) + '. This page does not show pictures on a part.');
    if (Object.keys(other).length) notes.push('Left out, because this page does not know them: ' + Object.keys(other).join(', ') + '.');
    return { format: 'OMF' + (ver ? ' (' + ver.replace(/^OMF-?/, '') + ')' : ''), name: project.name || name, units: project.units || '', notes: notes, parts: parts };
  }

  /* The order of the blocks. OMF 1 does not say it, and two public readers disagree: either the first direction runs fastest, or the vertical one.
     One answer is worked out for the whole file, from all values of all its block models together, because one program wrote them.
     In the right order two things are seen in the plain list of values. Where a row of blocks ends, the next value belongs to the far side of the model, so the step
     from value to value is unusual there ("ends"). And the block one row further on is more alike than the values a little before and after it ("rows").
     Both are measured for the two orders, and also for made-up models with other row lengths. These show how large such a difference gets by chance. */
  function evidence(p) { // { e: how much better the first order fits, w: how much better the winner fits than chance, s: the size of chance }, or null when the order makes no difference
    var G = p.grid.size, N = G[0] * G[1] * G[2], seed = 7, big = function (q) { return q > 1; }, A = G.filter(big), B = A.slice().reverse(), n = Math.min(N, 1500), T = [], lists = [], sums = [], each = [], W = 0, i, v; if (A.length < 2) return null;
    function rnd(n) { seed = (seed * 16807) % 2147483647; return Math.floor(seed / 2147483647 * n); }
    function add(l, x, w) { return x.map(function (q, i) { return (l ? l[i] : 0) + (q === q ? q : 0) * w; }); }
    for (i = 0; i < n; i++) T.push(N > n ? rnd(N) : i);
    // The surest sign: a value that is exactly one part for east plus one for north plus one for height, such as a coordinate, a trend or flat layers, but only in one of the two orders
    function exact(x, last) { var lo = Infinity, hi = -Infinity, step = last ? [G[2] * G[1], G[2], 1] : [1, G[0], G[0] * G[1]], c = 0, i, j, t, y, m = Math.min(N, 20000); for (; c < m; c++) { t = N > m ? (c * 7919 + 13) % N : c; i = [Math.floor(t / step[0]) % G[0], Math.floor(t / step[1]) % G[1], Math.floor(t / step[2]) % G[2]]; for (j = 0, y = -2 * x[0]; j < 3; j++) y += x[i[j] * step[j]]; if (!(Math.abs(y - x[t]) <= 1e-6 * Math.max(Math.abs(x[t]), Math.abs(x[0])))) return false; if (x[t] < lo) lo = x[t]; if (x[t] > hi) hi = x[t]; } return hi > lo; }
    var votes = [0, 0]; p.data.forEach(function (d) { if (d.type !== 'number') return; var a = exact(d.values, false), b = exact(d.values, true); if (a && !b) votes[0]++; else if (b && !a) votes[1]++; });
    if (votes[0] || votes[1]) return { e: votes[0] && votes[1] ? 0 : votes[0] ? 2 : -2, w: 2, s: 0.05 };
    v = Math.min.apply(null, A) / 1.3; var wide = Math.log(Math.max.apply(null, A) * 1.3 / v); for (i = 0; i < 24; i++) { var l = A.map(function () { return Math.max(2, Math.round(v * Math.exp(wide * rnd(10000) / 10000))); }); if (l.length > 2 && l[0] * l[1] > N / 2) l[1] = Math.max(2, Math.floor(N / 2 / l[0])); lists.push(l); }
    function shifts(size) { var l = [], i, st = Math.max(1, Math.floor((size - 3) / 9)); for (i = 2; i < size - 1; i += st) l.push(i); return l; } // the same places a little further on, where nothing special should be seen
    function measure(D, sill) {
      var known = {};
      function mean(l, f) { var s = 0, c = 0, m = Math.min(l.length, 2000), i, q; for (i = 0; i < m; i++) { q = f(l.length > m ? l[rnd(l.length)] : l[i]); if (q === q) { s += q; c++; } } return c ? s / c / sill : NaN; }
      function apart(h) { return known[h] === undefined ? known[h] = mean(T, function (t) { return t + h < N ? D(t, t + h) : t >= h ? D(t - h, t) : NaN; }) : known[h]; }
      function rows(h) { var w = Math.max(1, Math.min(8, Math.floor((h - 1) / 2))), s = 0, c = 0, q, a; for (q = 1; q <= w; q++) { a = (apart(h - q) + apart(h + q)) / 2; if (a === a && h + q < N) { s += a; c++; } } return c ? s / c - apart(h) : 0; }
      function step(t, r) { return t < r || t + 2 * r >= N ? NaN : D(t, t + r) - (D(t - r, t) + D(t + r, t + 2 * r)) / 2; }
      function ends(r, size) { var P = r * size, all = (Math.floor(N / P) - 1) * r, l = [], i, t; for (i = 0; i < Math.min(all, 2000); i++) { t = all > 2000 ? rnd(all) : i; l.push((Math.floor(t / r) + 1) * P - r + t % r); } return mean(l, function (t) { return step(t, r); }); }
      function only(size, not, too, shift) { var l = [], i, k = Math.floor(N / size) - 1, st = Math.max(1, Math.floor(k / 20000)); for (i = 1; i <= k; i += st) if (!(not && i * size % not === 0) && !(too && i * size % too)) l.push(i * size - 1 + (shift || 0)); return mean(l, function (t) { return step(t, 1); }); }
      function both(s) { var out = [], r = 1, q; for (q = 0; q < s.length - 1; q++) { out.push(ends(r, s[q])); r *= s[q]; out.push(rows(r)); } return out; }
      // the ends of rows count only where one of the two orders alone sees an end; when one row length is a multiple of the other, the longer one has none of its own
      var a = both(A), b = both(B), ra = [A[0], A[0] % B[0] ? B[0] : 0, A[0] % B[0] ? 0 : B[0]], rb = [B[0], B[0] % A[0] ? A[0] : 0, B[0] % A[0] ? 0 : A[0]]; a[0] = only.apply(null, ra); b[0] = only.apply(null, rb);
      return [a, b].concat(lists.map(both), [ra, rb].map(function (r) { return shifts(r[0]).map(function (q) { return only(r[0], r[1], r[2], q); }); }));
    }
    p.data.map(function (q) { // how alike neighbours in the list are: values without any pattern get little weight
      var x = q.values, l = [], D, i, m = Math.min(4000, N), sill = 0, near = 0, w, place = function (y) { var a = 0, b = l.length, c, e; while (a < b) { c = (a + b) >> 1; if (l[c] < y) a = c + 1; else b = c; } e = a; b = l.length; while (e < b) { c = (e + b) >> 1; if (l[c] <= y) e = c + 1; else b = c; } return (a + e) / 2 / l.length; };
      if (q.type !== 'number') D = function (a, b) { return x[a] === x[b] ? 0 : 1; };
      else { // by rank, so that a few very high grades do not decide
        for (i = 0; i < m; i++) { w = x[N > m ? rnd(N) : i]; if (w === w) l.push(w); } l.sort(function (a, b) { return a - b; });
        D = function (a, b) { a = x[a]; b = x[b]; if (a !== a || b !== b) return a !== a && b !== b ? 0 : 1; if (a === b) return 0; a = place(a) - place(b); return 3 * a * a; };
      }
      for (i = 0; i < m; i++) { sill += D(rnd(N), rnd(N)) / m; w = rnd(N - 1); near += D(w, w + 1) / m; } return sill > 0 ? { D: D, sill: sill, w: 0.1 + Math.max(0, 1 - near / sill) } : null;
    }).filter(Boolean).sort(function (a, b) { return b.w - a.w; }).slice(0, 8).forEach(function (q) { seed = 11; W += q.w; q = [q.w, measure(q.D, q.sill)]; q[1].forEach(function (l, i) { sums[i] = add(sums[i], l, q[0]); }); each.push(q[1]); });
    if (!W || A[0] === B[0]) return W ? { e: 0, w: 0, s: 1 } : null; // equal lengths: turning the model over changes nothing in the pattern
    var wa = B[0] % A[0] ? 1 : 2, wb = A[0] % B[0] ? 1 : 2, size = Math.sqrt(wa * wa + wb * wb), at = function (l, f) { l.sort(function (a, b) { return a - b; }); return l[Math.floor((l.length - 1) * f)]; };
    function judge(l) {
      var e = [0, 0], s = [0, 0], one = 0, two = 0; l[0].forEach(function (_, i) { var m = l.slice(2, -2).map(function (q) { return q[i] || 0; }), c = at(m, 0.5), a = (l[0][i] || 0) - c, b = (l[1][i] || 0) - c, k = i > 1 ? 1 : 0; e[k] += (wa * a - wb * b) / size; one += a; two += b; m = at(m.map(function (q) { return Math.abs(q - c); }), 0.75); if (!i) l.slice(-2).forEach(function (q) { if (q.length) m = Math.max(m, at(q.map(function (x) { return Math.abs(x || 0); }), 0.75)); }); s[k] += Math.pow(m / 1.15 + 0.02, 2); });
      one = { e: e[0] + e[1], w: e[0] + e[1] > 0 ? one : two, s: Math.sqrt(s[0] + s[1]) }; [0, 1].forEach(function (k) { if (e[k] * one.e < 0 && Math.abs(e[k]) > 1.5 * Math.sqrt(s[k])) one.clash = true; }); return one; // rows and layers must not contradict each other
    }
    v = judge(sums.map(function (l) { return l.map(function (q) { return q / W; }); })); each = each.map(judge); if (v.clash || each.some(function (q) { return q.e * v.e < 0 && Math.abs(q.e) > 3 * q.s; })) v.e = 0; return v; // nor may one value contradict the others
  }
  function inOrder(vols) {
    var e = 0, w = 0, V = 0, name = function (p) { return p.name || 'the model'; }, seen = [];
    function each(G, f) { for (var k = 0, n = 0; k < G[2]; k++) for (var j = 0; j < G[1]; j++) for (var i = 0; i < G[0]; i++, n++) if (f(n, k + G[2] * (j + G[1] * i)) === false) return; }
    vols.forEach(function (p) { var q = evidence(p), v; if (!q) return; v = 1 / q.s / q.s; seen.push(p); e += q.e * v; w += q.w * v; V += v; }); if (!seen.length) return []; e /= Math.sqrt(V); w /= Math.sqrt(V);
    if (e < -2.5 && w > 2) {
      seen.forEach(function (p) { p.data.forEach(function (d) { var x = d.values, out = d.type === 'number' || d.type === 'class' ? new Float64Array(x.length) : new Array(x.length); each(p.grid.size, function (n, m) { out[n] = x[m]; }); d.values = out; d.turned = true; }); });
      return ['The blocks of ' + some(seen.map(name)) + ' are stored with the vertical direction first. That is our guess, worked out from all values together, because the format does not say it. Compare one block that you know. You can turn the order under "Your files".'];
    }
    if (e > 3 && w > 2) return [];
    seen = seen.filter(function (p) { var other = false; each(p.grid.size, function (n, m) { if (n !== m) other = p.data.some(function (d) { var a = d.values[n], b = d.values[m]; return a !== b && (a === a || b === b); }); return !other; }); return other; }); // values that are the same in both orders need no word
    return seen.length ? ['The values of ' + some(seen.map(name)) + ' may stand in the wrong blocks. The format does not say in which order the blocks are stored, and these values do not show it clearly. We took the first direction as the fastest, which is a guess. Compare one block that you know. If it is wrong, turn the order under "Your files".'] : [];
  }

  // ------------------------------------------------------------------ DXF, as text
  var ACI = { 1: '#ff0000', 2: '#ffff00', 3: '#00ff00', 4: '#00ffff', 5: '#0000ff', 6: '#ff00ff', 7: '#ffffff', 8: '#808080', 9: '#c0c0c0' };
  // colours 10 to 249 are 24 hues, each in five strengths and two depths; 250 to 255 are greys
  function aci(n) { n = Math.abs(n); if (ACI[n]) return ACI[n]; if (n >= 250 && n < 256) { var g = [51, 80, 105, 130, 190, 255][n - 250]; return hex(g, g, g); } if (n < 10 || n > 249) return null; var h = Math.floor(n / 10 - 1) * 15 / 60, s = n % 2 ? 0.5 : 1, v = [1, 0.8, 0.6, 0.5, 0.3][Math.floor(n % 10 / 2)], i = Math.floor(h), f = h - i, p = v * (1 - s), q = v * (1 - s * f), t = v * (1 - s * (1 - f)), c = [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i % 6]; return hex(c[0] * 255, c[1] * 255, c[2] * 255); }
  function rgb24(q) { return '#' + ('00000' + (+q & 0xFFFFFF).toString(16)).slice(-6); }
  // the units that $INSUNITS can name
  var UNITS = ['', 'in', 'ft', 'miles', 'mm', 'cm', 'm', 'km', 'microinches', 'mils', 'yards', 'angstroms', 'nanometres', 'microns', 'dm', 'decametres', 'hectometres', 'gigametres', 'astronomical units', 'light years', 'parsecs', 'US survey feet', 'US survey inches', 'US survey yards', 'US survey miles'];
  // the points of a curve that is given by control points, knots and weights (de Boor), or null when these do not fit together
  function curve(C, K, W, d) {
    var n = C.length, out = [], i, j, k, r, s, t, q, a; if (!(d >= 1 && d <= 15) || n <= d || K.length !== n + d + 1 || W.length && W.length !== n || W.some(function (w) { return !(w > 0); })) return null;
    for (i = 0; i < K.length; i++) if (!isFinite(K[i]) || i && K[i] < K[i - 1]) return null; if (!(K[n] > K[d])) return null; var each = Math.max(2, Math.min(d === 1 ? 1 : 12, Math.ceil(60000 / n)));
    function put(t, k) { q = []; for (j = 0; j <= d; j++) { a = C[k - d + j]; r = W.length ? W[k - d + j] : 1; q.push([a[0] * r, a[1] * r, a[2] * r, r]); } for (r = 1; r <= d; r++) for (j = d; j >= r; j--) { s = K[j + k - d]; a = K[j + 1 + k - r] - s; a = a > 0 ? (t - s) / a : 0; for (i = 0; i < 4; i++) q[j][i] = (1 - a) * q[j - 1][i] + a * q[j][i]; } a = q[d]; out.push([a[0] / a[3], a[1] / a[3], a[2] / a[3]]); }
    for (k = d; k < n; k++) if (K[k + 1] > K[k]) for (s = 0, t = 0; t < each; t++) put(K[k] + (K[k + 1] - K[k]) * t / each, k); for (k = n - 1; K[k] === K[n]; k--); put(K[n], k); return out;
  }
  function dxf(s, name) {
    if (/^AutoCAD Binary DXF/.test(s)) throw fail('binary', 'this is a binary DXF. Save it again as an ordinary (text) DXF');
    // one record is an entity with its codes, in the order in which they stand
    var i = 0, n = s.length, code = 0, val = '', sec = '', layers = {}, blocks = {}, block = null, open = null, cur = null, notes = [], skipped = {}, units = '', main = [], count = 0, want = '', ended = false, hurt = false, sheet = 0, unseen = 0, from = 0;
    var line = function () { var j = s.indexOf('\n', i); if (j < 0) j = n; var t = s.slice(i, s.charCodeAt(j - 1) === 13 ? j - 1 : j); i = j + 1; return t; };
    var done = function () {
      if (!cur) return; var e = cur; cur = null; if (sec === 'TABLES') { if (e.type === 'LAYER' && e.g[2]) layers[e.g[2]] = { color: +(e.g[62] || 7), rgb: e.g[420], off: +e.g[62] < 0 || (+e.g[70] & 1) === 1 }; return; }
      if (e.type === 'VERTEX') { if (open) open.points.push(e.g); return; } open = null; if (e.type === 'SEQEND') return;
      if (e.type === 'BLOCK') { block = { base: [+e.g[10] || 0, +e.g[20] || 0, +e.g[30] || 0], list: [], outside: (+e.g[70] & 12) > 0 }; blocks[(e.g[2] || '').toUpperCase()] = block; return; } if (e.type === 'ENDBLK') { block = null; return; }
      if (sec !== 'ENTITIES' && sec !== 'BLOCKS') return; if (e.type === 'POLYLINE') { e.points = []; open = e; }
      if (!block && e.g[67] === '1') { if (e.type !== 'VIEWPORT') sheet++; return; } if (e.g[60] === '1') { unseen++; return; } (block ? block.list : main).push(e); count++; // 67: it stands on the printed sheet. 60: it is hidden
    };
    while (i < n) {
      from = i; code = parseInt(line(), 10); if (isNaN(code) && (i > n || !/\S/.test(s.slice(from)))) break; val = line(); if (isNaN(code)) { if (!cur && !sec) throw fail('not', 'this is not a DXF file'); notes.push('The file is damaged near character ' + i.toLocaleString('en-US') + ', so it was read only up to there.'); hurt = true; break; }
      if (code === 0) { done(); val = val.trim(); if (val === 'SECTION') want = 'section'; else if (val === 'ENDSEC') { sec = ''; block = null; } else if (val === 'EOF') { ended = true; break; } else cur = { type: val, g: {}, all: /^(LWPOLYLINE|MESH|SPLINE)$/.test(val) ? [] : null }; continue; }
      if (want === 'section' && code === 2) { sec = val.trim(); want = ''; continue; }
      if (sec === 'HEADER') { if (code === 9) want = val.trim(); else if (want === '$INSUNITS' && code === 70) { units = +val ? UNITS[+val] || 'unit number ' + val.trim() : ''; want = ''; } continue; }
      if (cur) { if (cur.all) cur.all.push(code, val); if (cur.g[code] === undefined) cur.g[code] = val.trim(); }
    }
    if (!ended) { // the shape at the end may lack some of its numbers, so it is not drawn
      var last = (sec === 'ENTITIES' || sec === 'BLOCKS') && (open && (!cur || cur.type !== 'SEQEND') ? open : cur && /^[0-9A-Z_]{4,}$/.test(cur.type) && !/^(SEQEND|ENDBLK|ENDS|ENDSE|BLOCK|VERTEX|SECT|SECTI|SECTIO)$/.test(cur.type) ? cur : null); cur = null;
      if (last) [block ? block.list : main].forEach(function (l) { if (l[l.length - 1] === last) { l.pop(); count--; } });
      last = last ? 'The last shape (' + last.type + (last.g[8] ? ' on the layer "' + plainWord(last.g[8]) + '"' : '') + ') may not be complete, so it is left out. ' : ''; if (hurt) { if (last) notes.push(last.trim()); } else { if (!count && (sec || Object.keys(layers).length)) throw fail('cut', 'the file is cut short: it ends before the first whole shape'); notes.push('The file is cut short: the mark for its end (EOF) is missing. ' + last + 'What came after that place is not in the file.'); }
    }
    done(); if (!count && sheet) throw fail('empty', 'the file holds only a printed sheet (paper space) and no model'); if (!count) throw fail('empty', sec || Object.keys(layers).length ? 'the file has no drawing in it that this page can show' : 'this is not a DXF file');
    // One part for each kind and layer. The colour of every triangle, piece and point is kept, because one layer can hold several.
    var inserted = 0, parts = {}, order = [], away = {}, off = {}, odd = 0, holes = 0, bends = { fit: 0, control: 0 };
    var paint = function (p) { var n = p.kind === 'surface' ? p.t.n / 3 : p.kind === 'lines' ? p.s.n / 2 : p.v.n / 3; while (p.hue.n < n) p.hue.add(p.now); };
    var of = function (kind, layer, col) { var k = kind + '\u0000' + layer, p = parts[k]; if (!p) { p = parts[k] = part(layer === '0' ? '' : plainWord(layer), kind, null); p.seen = {}; p.hue = new List(Uint32Array); p.cols = []; p.at = {}; order.push(k); if ((layers[layer] || {}).off) off[p.name || '0'] = 1; } else paint(p); p.seen[col] = (p.seen[col] || 0) + 1; if (p.at[col] === undefined) { p.at[col] = p.cols.length; p.cols.push(col); } p.now = p.at[col]; return p; };
    // flat shapes keep their points in their own plane; its direction stands in codes 210 to 230
    var ocs = function (g) { var x = +(g[210] || 0), y = +(g[220] || 0), z = g[230] === undefined ? 1 : +g[230], l = Math.sqrt(x * x + y * y + z * z) || 1; x /= l; y /= l; z /= l; if (z > 0.999999) return null; var a = Math.abs(x) < 1 / 64 && Math.abs(y) < 1 / 64 ? [z, 0, -x] : [-y, x, 0], m = Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]); a = a.map(function (q) { return q / m; }); var b = [y * a[2] - z * a[1], z * a[0] - x * a[2], x * a[1] - y * a[0]]; return function (p) { return [a[0] * p[0] + b[0] * p[1] + x * p[2], a[1] * p[0] + b[1] * p[1] + y * p[2], a[2] * p[0] + b[2] * p[1] + z * p[2]]; }; };
    var P = function (g, d) { return [num(g[10 + d]), num(g[20 + d]), g[30 + d] === undefined ? 0 : num(g[30 + d])]; }; // a flat drawing may leave out the height, never east or north
    // the points of an arc between two corners of a flat line
    var bulge = function (a, b, k) { var out = [], ang = 4 * Math.atan(k), dx = b[0] - a[0], dy = b[1] - a[1], ch = Math.sqrt(dx * dx + dy * dy), m = Math.max(2, Math.ceil(Math.abs(ang) / 0.2)); if (!ch) return out; var r = ch / (2 * Math.sin(ang / 2)), h = r * Math.cos(ang / 2), cx = (a[0] + b[0]) / 2 - dy / ch * h, cy = (a[1] + b[1]) / 2 + dx / ch * h, from = Math.atan2(a[1] - cy, a[0] - cx); for (var i = 1; i < m; i++) { var t = from + ang * i / m; out.push([cx + Math.abs(r) * Math.cos(t), cy + Math.abs(r) * Math.sin(t), a[2]]); } return out; };
    // the colour that a shape names itself: a true colour, a number, or 0 for "as the block"
    var tint = function (g, color0) { return g[420] !== undefined ? rgb24(g[420]) : +g[62] > 0 && +g[62] < 256 ? aci(+g[62]) : g[62] === '0' && color0 ? color0 : null; };
    function draw(list, move, layer0, color0, deep) {
      list.forEach(function (e) {
        var g = e.g, layer = g[8] || '0', L = layer === '0' && layer0 != null ? layer0 : layer, c = tint(g, color0) || ((layers[L] || {}).rgb !== undefined ? rgb24(layers[L].rgb) : layers[L] ? aci(layers[L].color) : null), plane = null;
        var put = function (p, q) { if (plane) q = plane(q); if (move) q = move(q); return point(p, q[0], q[1], q[2]); }, chain = function (pts, closed) { if (pts.length < 2) return; var p = of('lines', L, c), first = 0, last = 0; pts.forEach(function (q, i) { var k = put(p, q); if (i) { p.s.add(last); p.s.add(k); } else first = k; last = k; }); if (closed && pts.length > 2) { p.s.add(last); p.s.add(first); } }, side = function (p, ids) { if (!face(p, ids)) odd++; }, sheetOf = function (pts) { var p = of('surface', L, c); side(p, pts.map(function (q) { return put(p, q); })); };
        var same = function (a, b) { return a[0] === b[0] && a[1] === b[1] && a[2] === b[2]; };
        if (e.type === '3DFACE') { var f = [P(g, 0), P(g, 1), P(g, 2)], d = g[13] === undefined ? f[2] : P(g, 3); if (!same(d, f[2]) && !same(d, f[0])) f.push(d); if (same(f[0], f[1]) || same(f[1], f[2]) && f.length < 4) { if (!same(f[0], f[2])) chain([f[0], f[2]]); return; } sheetOf(f); }
        else if (e.type === 'SOLID' || e.type === 'TRACE') { plane = ocs(g); var z = [P(g, 0), P(g, 1), g[13] === undefined ? P(g, 2) : P(g, 3), P(g, 2)]; sheetOf(same(z[2], z[3]) ? z.slice(0, 3) : z); }
        else if (e.type === 'LINE') chain([P(g, 0), P(g, 1)]);
        else if (e.type === 'POINT') { put(of('points', L, c), P(g, 0)); }
        else if (e.type === 'LWPOLYLINE') { plane = ocs(g); var z0 = +(g[38] || 0), pts = [], b = []; for (var q = 0; q < e.all.length; q += 2) { var k = e.all[q], w = num(e.all[q + 1]); if (k === 10) { pts.push([w, NaN, z0]); b.push(0); } else if (k === 20 && pts.length) pts[pts.length - 1][1] = w; else if (k === 42 && pts.length) b[b.length - 1] = w; } var shut = (+g[70] & 1) === 1, out = []; pts.forEach(function (p, i) { out.push(p); if (b[i] && (i < pts.length - 1 || shut)) out = out.concat(bulge(p, pts[(i + 1) % pts.length], b[i])); }); chain(out, shut); }
        else if (e.type === 'POLYLINE') {
          var fl = +(g[70] || 0), V = e.points;
          if (fl & 64) { // corners first, then faces that name them; a face can have a colour of its own
            var ids = [0], pf = of('surface', L, c); V.forEach(function (q) { if (+q[70] & 64) ids.push(put(pf, P(q, 0))); });
            V.forEach(function (q) { if (+q[70] & 128 && !(+q[70] & 64)) { var r = [71, 72, 73, 74].map(function (x) { return Math.abs(+(q[x] || 0)); }).filter(function (x) { return x > 0; }); if (r.length < 3) return; if (r.some(function (x) { return !(x < ids.length); })) { holes++; return; } of('surface', L, tint(q, c) || c); side(pf, r.map(function (x) { return ids[x]; })); } });
          } else if (fl & 16) { // a net of nodes. When it was smoothed (4), the smooth nodes count, and their number stands in 73 and 74
            var soft = (fl & 4) > 0, m = +((soft ? g[73] : g[71]) || 0), h = +((soft ? g[74] : g[72]) || 0), net = V.filter(function (q) { return !(+q[70] & 16); }), M = fl & 1 ? m : m - 1, N = fl & 32 ? h : h - 1; if (!(m > 1 && h > 1) || net.length < m * h) { holes++; return; }
            var pm = of('surface', L, c), nodes = net.map(function (q) { return put(pm, P(q, 0)); }); for (var a = 0; a < M; a++) for (var u = 0; u < N; u++) side(pm, [nodes[a * h + u], nodes[a * h + (u + 1) % h], nodes[((a + 1) % m) * h + (u + 1) % h], nodes[((a + 1) % m) * h + u]]);
          } else { var three = fl & 8, lift = +(g[30] || 0), line3 = []; if (!three) plane = ocs(g); V = V.filter(function (q) { return !(+q[70] & 16); }); V.forEach(function (q, i) { var p = P(q, 0); if (!three) p[2] = lift; line3.push(p); if (!three && +q[42] && (i < V.length - 1 || fl & 1)) { var nx = P(V[(i + 1) % V.length], 0); nx[2] = lift; line3 = line3.concat(bulge(p, nx, +q[42])); } }); chain(line3, fl & 1); }
        }
        else if (e.type === 'MESH') { var stage = '', vs = [], fs = [], left = 0; for (var y = 0; y < e.all.length; y += 2) { var cd = e.all[y], vl = num(e.all[y + 1]); if (cd === 92) { stage = 'v'; } else if (cd === 93) { stage = 'f'; left = vl; } else if (cd === 94) break; else if (stage === 'v' && cd === 10) vs.push([vl, NaN, 0]); else if (stage === 'v' && cd === 20 && vs.length) vs[vs.length - 1][1] = vl; else if (stage === 'v' && cd === 30 && vs.length) vs[vs.length - 1][2] = vl; else if (stage === 'f' && cd === 90 && fs.length < left) fs.push(vl); } var ms = of('surface', L, c), idx = vs.map(function (q) { return put(ms, q); }); for (var r0 = 0; r0 < fs.length;) { var nn = fs[r0++], ring0 = nn > 0 ? fs.slice(r0, r0 + nn).map(function (x) { return idx[x]; }) : []; if (ring0.length < nn || ring0.indexOf(undefined) >= 0) holes++; else if (nn > 2) side(ms, ring0); r0 += nn > 0 ? nn : 0; } }
        else if (e.type === 'CIRCLE' || e.type === 'ARC') { plane = ocs(g); var cc = P(g, 0), rr = num(g[40]), s0 = e.type === 'ARC' ? +(g[50] || 0) * Math.PI / 180 : 0, s1 = e.type === 'ARC' ? +(g[51] || 0) * Math.PI / 180 : 2 * Math.PI, ring = [], full = 2 * Math.PI; if (!isFinite(s0 + s1)) return; if (e.type === 'ARC') { s0 = (s0 % full + full) % full; s1 = (s1 % full + full) % full; if (s1 <= s0) s1 += full; } var steps = Math.max(6, Math.ceil((s1 - s0) / 0.2)); for (var o = 0; o <= steps; o++) { var an = s0 + (s1 - s0) * o / steps; ring.push([cc[0] + rr * Math.cos(an), cc[1] + rr * Math.sin(an), cc[2]]); } if (e.type === 'CIRCLE') ring.pop(); chain(ring, e.type === 'CIRCLE'); }
        else if (e.type === 'SPLINE') {
          var fit = [], ctl = [], knots = [], heavy = [], to; for (var v0 = 0; v0 < e.all.length; v0 += 2) { var ck = e.all[v0], cv = num(e.all[v0 + 1]); if (ck === 40) knots.push(cv); else if (ck === 41) heavy.push(cv); else if (ck === 10 || ck === 11) (ck === 10 ? ctl : fit).push([cv, NaN, 0]); else if (ck === 20 || ck === 30 || ck === 21 || ck === 31) { to = ck % 10 ? fit : ctl; if (to.length) to[to.length - 1][ck < 30 ? 1 : 2] = cv; } }
          to = curve(ctl, knots, heavy, +g[71]); if (to) chain(to, false); else { bends[fit.length > 1 ? 'fit' : 'control']++; chain(fit.length > 1 ? fit : ctl, +g[70] & 1); }
        }
        else if (e.type === 'INSERT') { var bl = blocks[(g[2] || '').toUpperCase()]; if (!bl || bl.outside && !bl.list.length) { bl = plainWord(g[2] || 'without a name'); away[bl] = (away[bl] || 0) + 1; return; } if (deep > 8) { skipped['INSERT (blocks inside blocks, too deep)'] = (skipped['INSERT (blocks inside blocks, too deep)'] || 0) + 1; return; } var pl = ocs(g), at = P(g, 0), sx = +(g[41] || 1), sy = +(g[42] || 1), sz = +(g[43] || 1), ro = +(g[50] || 0) * Math.PI / 180, co = Math.cos(ro), si = Math.sin(ro), nc = Math.max(1, +(g[70] || 1)), nr = Math.max(1, +(g[71] || 1)); if (!(nc * nr <= 10000) || (inserted += nc * nr * bl.list.length) > 3e6) { skipped['INSERT (too many copies)'] = (skipped['INSERT (too many copies)'] || 0) + 1; return; } for (var ic = 0; ic < nc; ic++) for (var ir = 0; ir < nr; ir++) (function (ox, oy) { draw(bl.list, function (q) { var X = (q[0] - bl.base[0]) * sx + ox, Y = (q[1] - bl.base[1]) * sy + oy, r = [X * co - Y * si + at[0], X * si + Y * co + at[1], (q[2] - bl.base[2]) * sz + at[2]]; if (pl) r = pl(r); return move ? move(r) : r; }, L, c, deep + 1); })(ic * +(g[44] || 0), ir * +(g[45] || 0)); }
        else skipped[e.type] = (skipped[e.type] || 0) + 1;
      });
    }
    draw(main, null, null, null, 0);
    var gone = Object.keys(away), all = gone.reduce(function (a, k) { return a + away[k]; }, 0), hid = Object.keys(off);
    if (gone.length) notes.push('Not drawn: ' + many(all, 'INSERT') + ' of ' + some(gone) + '. ' + (gone.length === 1 ? 'That block is' : 'Those blocks are') + ' not in this file. Usually the shapes then stand in another drawing (an outside reference). Ask the sender for that drawing too.');
    if (sheet) notes.push('Left out: ' + many(sheet, 'thing') + ' of the printed sheet (paper space), such as a frame or a title block. ' + (sheet === 1 ? 'It does' : 'They do') + ' not belong to the model.'); if (unseen) notes.push('Left out: ' + many(unseen, 'shape') + ' that the drawing marks as hidden.');
    if (hid.length) notes.push('Switched off or frozen in the drawing, but shown here: the layer' + (hid.length > 1 ? 's ' : ' ') + some(hid) + '. ' + (hid.length > 1 ? 'They' : 'It') + ' may be out of date. Hide ' + (hid.length > 1 ? 'them' : 'it') + ' in the list of parts if you do not need ' + (hid.length > 1 ? 'them.' : 'it.'));
    if (Object.keys(skipped).length) notes.push('Not drawn: ' + counted(skipped) + '. This page shows faces, meshes, lines, arcs and points.'); if (holes) notes.push(many(holes, 'face or mesh').replace('meshs', 'meshes') + ' left out, because corners are missing in the file.'); if (odd) notes.push(crossed(odd));
    if (bends.fit) notes.push(many(bends.fit, 'curve') + ' (SPLINE) drawn as straight pieces from point to point.'); if (bends.control) notes.push(many(bends.control, 'curve') + ' (SPLINE) drawn as straight pieces through the control points. The real curve runs beside them, because the rest of its description is missing.');
    var out = order.map(function (k) {
      var p = parts[k], best = Object.keys(p.seen).sort(function (a, b) { return p.seen[b] - p.seen[a]; })[0], l = p.cols.map(function (c) { return c || GREY; }); paint(p); p.color = best && best !== 'null' ? best : null;
      if (p.hue.n && p.hue.all().some(function (q, i, a) { return q !== a[0]; })) p.data.push({ name: OWN, on: { surface: 'faces', lines: 'segments', points: 'vertices' }[p.kind], type: 'color', values: Array.from(p.hue.all(), function (q) { return l[q]; }) });
      delete p.seen; delete p.hue; delete p.cols; delete p.at; delete p.now; return finish(p);
    }).filter(good); if (!out.length) throw fail('empty', 'the file has no faces, lines or points that this page can show' + (gone.length || Object.keys(skipped).length ? '. It holds: ' + [gone.length ? many(all, 'INSERT') + ' of a block that is not in the file' : '', counted(skipped)].filter(Boolean).join(', ') : ''));
    return { format: 'DXF', name: name, units: units, notes: notes, parts: out };
  }
  // letters that a drawing writes as \U+00C9
  function plainWord(s) { return s.replace(/\\U\+([0-9a-f]{4})/gi, function (_, q) { return String.fromCharCode(parseInt(q, 16)); }); }

  // ------------------------------------------------------------------ OBJ
  function obj(s, name, extra) {
    var V = new List(Float64Array), C = null, parts = {}, order = [], o = '', g = '', mat = '', colors = mtl(extra), bad = 0, thin = 0, odd = 0, lib = '', plain = {}, other = {}, notes = [], tail = s.slice(s.lastIndexOf('\n') + 1).trim().split(/\s+/), short = tail[0] === 'v' && tail.length < 4 || tail[0] === 'f' && tail.length < 4;
    if (short) s = s.slice(0, s.lastIndexOf('\n') + 1); // the format has no mark for its end, but a last line with too few numbers shows a cut
    var called = function () { var a = /^(default|off|\(null\))?$/i.test(g) ? '' : g; return o && a && a !== o ? o + ', ' + a : o || a; };
    var of = function (kind) { var c = called(), m = colors[mat] ? mat : '', k = kind + '\u0000' + c + '\u0000' + m, p = parts[k]; if (mat && !m) plain[mat] = 1; if (!p) { p = parts[k] = part(c || m, kind, colors[mat] || null); p.map = new Map(); p.from = new List(Uint32Array); order.push(k); } return p; };
    var ref = function (p, w) { var n = parseInt(w, 10), i = n < 0 ? V.n / 3 + n : n - 1; if (!(i >= 0 && i < V.n / 3)) { bad++; return -1; } var m = p.map.get(i); if (m === undefined) { m = point(p, V.a[i * 3], V.a[i * 3 + 1], V.a[i * 3 + 2]); p.map.set(i, m); p.from.add(i); } return m; };
    var hold = ''; eachLine(s, function (l) {
      if (l.charCodeAt(l.length - 1) === 92) { hold += l.slice(0, -1) + ' '; return; } if (hold) { l = hold + l; hold = ''; } var w = l.trim().split(/\s+/), k = w[0];
      if (k === 'v') { V.add(num(w[1])); V.add(num(w[2])); V.add(num(w[3])); if (w.length > 6) { C = C || new List(Float32Array); while (C.n < V.n - 3) C.add(NaN); C.add(+w[4]); C.add(+w[5]); C.add(+w[6]); } } // some programs write red, green and blue behind the place
      else if (k === 'f') { var p = of('surface'), a = w.slice(1).map(function (q) { return ref(p, q); }); if (a.indexOf(-1) >= 0) return; if (a.length < 3) thin++; else if (!face(p, a)) odd++; }
      else if (k === 'l') { var q = of('lines'), b = w.slice(1).map(function (x) { return ref(q, x); }); for (var j = 1; j < b.length; j++) if (b[j] >= 0 && b[j - 1] >= 0) { q.s.add(b[j - 1]); q.s.add(b[j]); } } else if (k === 'p') { var r = of('points'); w.slice(1).forEach(function (x) { ref(r, x); }); }
      else if (k === 'o') { o = w.slice(1).join(' '); g = ''; } else if (k === 'g') g = w.slice(1).join(' '); else if (k === 'usemtl') mat = w.slice(1).join(' '); else if (k === 'mtllib') lib = w.slice(1).join(' ').replace(/^.*[\\/]/, ''); else if (k === 'surf' || k === 'curv' || k === 'curv2') other[k] = (other[k] || 0) + 1;
    });
    if (short) notes.push('The file is cut short: its last line is not complete, so it is left out. What came after it is not in the file.');
    if (!order.length && V.n) { var c = part('', 'points'); c.v = V; c.from = null; parts.x = c; order.push('x'); if (!C) notes.push('The file has no faces and no lines, only corners. They are drawn as points. If you expected a surface, the file may be cut short.'); }
    if (C) { while (C.n < V.n) C.add(NaN); var high = 0, i; for (i = 0; i < C.n; i++) if (C.a[i] > high) high = C.a[i]; high = high > 1 ? 1 : 255; }
    var out = order.map(function (k) {
      var p = parts[k], l, n = p.v.n / 3, own = false, j, q; if (C) { l = new Array(n); for (j = 0; j < n; j++) { q = (p.from ? p.from.a[j] : j) * 3; if (isFinite(C.a[q] + C.a[q + 1] + C.a[q + 2])) { l[j] = hex(C.a[q] * high, C.a[q + 1] * high, C.a[q + 2] * high); own = true; } else l[j] = GREY; } if (own) p.data.push({ name: OWN, on: 'vertices', type: 'color', values: l }); }
      delete p.map; delete p.from; return finish(p);
    }).filter(good); if (!out.length) throw short ? fail('cut', 'the file is cut short: it ends before the first whole face or line') : fail('empty', 'the file has no faces, lines or points');
    if (bad) notes.push(many(bad, 'corner') + ' of this file point at a vertex that is not there. Those faces are left out.'); if (thin) notes.push(many(thin, 'face') + ' with fewer than three corners left out.'); if (odd) notes.push(crossed(odd)); if (Object.keys(other).length) notes.push('Not drawn: ' + counted(other) + '. This page does not draw free-form curves and surfaces of an OBJ file.');
    plain = Object.keys(plain); if (plain.length && !Object.keys(colors).length) notes.push('The colours of this file stand in ' + (lib ? '"' + lib + '"' : 'an .mtl file') + ', which was not dropped with it. Choose both files together to see them.'); else if (plain.length) notes.push('The .mtl file has no colour for ' + some(plain) + ', so those parts have a colour that we chose.');
    return { format: 'OBJ', name: name, units: '', notes: notes, parts: out };
  }
  function mtl(s) { var out = {}, n = ''; (s || '').split(/\r?\n/).forEach(function (l) { var w = l.trim().split(/\s+/); if (w[0] === 'newmtl') n = w.slice(1).join(' '); else if (w[0] === 'Kd' && w.length > 3 && n) out[n] = hex(w[1] * 255, w[2] * 255, w[3] * 255); }); return out; }

  // ------------------------------------------------------------------ STL. Corners that touch become one, so that light runs smoothly over the surface.
  function stl(buf, name) {
    var v = new DataView(buf), n = buf.byteLength > 84 ? v.getUint32(80, true) : 0, p = part('', 'surface'), seen = new Map(), parts = [p], notes = [], corner = function (x, y, z) { var k = x + ',' + y + ',' + z, i = seen.get(k); if (i === undefined) { i = point(p, x, y, z); seen.set(k, i); } p.t.add(i); };
    if (n && 84 + n * 50 <= buf.byteLength && (84 + n * 50 === buf.byteLength || !/^\s*solid\b[\s\S]*facet/i.test(text(buf.slice(0, 1000))))) for (var i = 0, o = 96; i < n; i++, o += 50) for (var c = 0; c < 3; c++) corner(v.getFloat32(o + c * 12, true), v.getFloat32(o + c * 12 + 4, true), v.getFloat32(o + c * 12 + 8, true));
    else {
      var s = text(buf), l3 = [], odd = 0, ended = false, whole; if (!/facet/i.test(s)) throw fail('cut', n ? 'the file is cut short: it should hold ' + many(n, 'triangle') : 'this is not an STL file');
      // a triangle counts when something comes after its third corner; without that, its last number may be cut
      whole = function () { if (l3.length === 9) for (var j = 0; j < 9; j += 3) corner(l3[j], l3[j + 1], l3[j + 2]); else if (l3.length) odd++; l3 = []; };
      eachLine(s, function (l) {
        l = l.trim(); if (!l) return; var w = l.split(/\s+/), k = w[0].toLowerCase(); if (k === 'vertex') { ended = false; l3.push(num(w[1]), num(w[2]), num(w[3])); return; } if (k === 'outer') return; if (/^(endloop|endfacet|endsolid|facet|solid)$/.test(k)) whole();
        if (k === 'solid') { ended = false; if (p.t.n) { p = part('', 'surface'); seen = new Map(); parts.push(p); } p.name = l.slice(5).trim(); } else if (k === 'endsolid') ended = true;
      });
      if (!ended) { if (!parts.some(function (q) { return q.t.n; })) throw fail('cut', 'the file is cut short: it ends before the first whole triangle'); notes.push('The file is cut short: the mark for its end (endsolid) is missing.' + (l3.length ? ' The last triangle is not complete, so it is left out.' : '') + ' What came after that place is not in the file.'); } else if (l3.length) odd++;
      if (odd) notes.push(many(odd, 'face') + ' left out, because ' + (odd === 1 ? 'it does' : 'they do') + ' not have three corners.');
    }
    parts = parts.map(finish).filter(good); if (!parts.length) throw fail('empty', 'the file has no triangles'); return { format: 'STL', name: name, units: '', notes: notes, parts: parts };
  }

  // ------------------------------------------------------------------ PLY
  function ply(buf, name) {
    var b = new Uint8Array(buf), head = '', k = 0; while (k < Math.min(b.length, 1e5) && !/end_header\r?\n$/.test(head.slice(-14))) head += String.fromCharCode(b[k++]); if (!/end_header/.test(head)) throw fail('cut', 'the heading of the file is not complete');
    var fmt = (/format\s+(\S+)/.exec(head) || [])[1], els = [], T = { char: 1, int8: 1, uchar: 1, uint8: 1, short: 2, int16: 2, ushort: 2, uint16: 2, int: 4, int32: 4, uint: 4, uint32: 4, float: 4, float32: 4, double: 8, float64: 8 }; head.split(/\r?\n/).forEach(function (l) { var w = l.trim().split(/\s+/); if (w[0] === 'element') els.push({ name: w[1], n: +w[2], p: [] }); else if (w[0] === 'property' && els.length) els[els.length - 1].p.push(w[1] === 'list' ? { list: w[2], type: w[3], name: w[4] || '' } : { type: w[1], name: w[2] || '' }); });
    if (!/^(ascii|binary_little_endian|binary_big_endian)$/.test(fmt || '') || els.some(function (e) { return !(e.n >= 0) || e.p.some(function (q) { return !T[q.type] || q.list && !T[q.list]; }); })) throw fail('damaged', 'the heading of the file is damaged');
    var ascii = fmt === 'ascii', le = fmt !== 'binary_big_endian', v = new DataView(buf), o = k, words = ascii ? text(buf.slice(k)).split(/\s+/).filter(Boolean) : null, wi = 0;
    var num = function (t) { if (ascii) { if (wi >= words.length) throw fail('cut', 'the file is cut short'); return +words[wi++]; } var x; if (o + T[t] > buf.byteLength) throw fail('cut', 'the file is cut short'); if (/^(char|int8)$/.test(t)) x = v.getInt8(o); else if (/^(uchar|uint8)$/.test(t)) x = v.getUint8(o); else if (/^(short|int16)$/.test(t)) x = v.getInt16(o, le); else if (/^(ushort|uint16)$/.test(t)) x = v.getUint16(o, le); else if (/^(int|int32)$/.test(t)) x = v.getInt32(o, le); else if (/^(uint|uint32)$/.test(t)) x = v.getUint32(o, le); else if (/^(float|float32)$/.test(t)) x = v.getFloat32(o, le); else x = v.getFloat64(o, le); o += T[t]; return x; };
    // the columns of the corners or faces that carry something: three for a colour, the others are values
    function columns(e) {
      var at = function (re) { return e.p.findIndex(function (q) { return !q.list && re.test(q.name); }); }, has = function (n) { return e.p.some(function (q) { return q.name === n; }); }, C = [at(/^(diffuse_)?red$|^r$/i), at(/^(diffuse_)?green$|^g$/i), at(/^(diffuse_)?blue$|^b$/i)], uv = has('u') && has('v'), st = has('s') && has('t'), l = []; if (C.indexOf(-1) >= 0) C = null;
      e.p.forEach(function (q, i) { if (q.list || C && C.indexOf(i) >= 0 || /^([xyz]|n[xyz]|normal_?[xyz]|texture_?[uv]|(diffuse_)?alpha|(ambient|specular)_\w+)$/i.test(q.name) || uv && /^[uv]$/.test(q.name) || st && /^[st]$/.test(q.name)) return; l.push({ i: i, name: q.name, v: new List(Float64Array) }); });
      return { c: C, l: l.slice(0, 40), left: l.length - 40, rgb: C && [0, 1, 2].map(function () { return new List(Float32Array); }), type: C && e.p[C[0]].type };
    }
    function store(q, row) { if (q.c) for (var i = 0; i < 3; i++) q.rgb[i].add(row[q.c[i]]); for (i = 0; i < q.l.length; i++) q.l[i].v.add(row[q.l[i].i]); }
    function give(q, on, pick) { // as values of the part; pick: which triangle belongs to which face
      var i, out = [], n, top = 0, f; if (q.c && q.rgb[0].n) { q.rgb.forEach(function (l) { for (i = 0; i < l.n; i++) if (l.a[i] > top) top = l.a[i]; }); f = /float|double/.test(q.type) ? top > 1 ? 1 : 255 : top > 255 ? 255 / 65535 : 1; n = pick ? pick.length : q.rgb[0].n; for (i = 0; i < n; i++) { var a = pick ? pick[i] : i; out.push(hex(q.rgb[0].a[a] * f, q.rgb[1].a[a] * f, q.rgb[2].a[a] * f)); } p.data.push({ name: OWN, on: on, type: 'color', values: out }); }
      q.l.forEach(function (c) { var x = c.v.all(); p.data.push({ name: c.name, on: on, type: 'number', values: pick ? Float64Array.from(pick, function (a) { return x[a]; }) : x }); }); if (q.left > 0) notes.push(many(q.left, 'more column') + ' of values left out. This page reads up to 40.');
    }
    var p = part('', 'surface'), notes = [], other = {}, ids = new List(Float64Array), len = new List(Uint32Array), corners = null, sides = null, own = new List(Uint32Array), lost = 0, odd = 0; els.forEach(function (e) {
      if (!e.p.length) return; var find = function (re) { return e.p.findIndex(function (q) { return re.test(q.name); }); }, X = find(/^x$/i), Y = find(/^y$/i), Z = find(/^z$/i), row = [], isV = e.name === 'vertex' && X >= 0, isF = e.name === 'face', ring = -1, a, m, n;
      if (isV) corners = columns(e); else if (isF) { sides = columns(e); ring = e.p.findIndex(function (q) { return q.list && /^vert(ex|ices)?_?(ind(ex|ices))?$/i.test(q.name); }); if (ring < 0) ring = e.p.findIndex(function (q) { return q.list && !/float|double/.test(q.type) && !/tex|uv|colou?r/i.test(q.name); }); } else if (e.n) other[e.name] = e.n;
      for (var i = 0; i < e.n; i++) { if (ascii && wi >= words.length) throw fail('cut', 'the file is cut short'); for (var j = 0; j < e.p.length; j++) { var q = e.p[j]; if (q.list) { n = num(q.list); a = []; if (n > (ascii ? words.length - wi : (buf.byteLength - o) / T[q.type])) throw fail('cut', 'the file is cut short'); for (m = 0; m < n; m++) a.push(num(q.type)); row[j] = a; } else row[j] = num(q.type); }
        if (isV) { point(p, row[X], row[Y], row[Z]); store(corners, row); } else if (isF) { a = ring < 0 ? [] : row[ring]; len.add(a.length); for (m = 0; m < a.length; m++) ids.add(a[m]); store(sides, row); } } });
    // the faces come last, because they can stand in front of the corners in the file
    for (var f = 0, at = 0, all = p.v.n / 3; f < len.n; at += len.a[f++]) { var l = Array.from(ids.a.subarray(at, at + len.a[f])); if (l.length < 3 || l.some(function (q) { return !(q >= 0 && q < all && q % 1 === 0); })) { lost++; continue; } if (!face(p, l)) odd++; while (own.n < p.t.n / 3) own.add(f); }
    if (lost) notes.push(many(lost, 'face') + ' left out, because ' + (lost === 1 ? 'its' : 'their') + ' corners are not in the file.'); if (odd) notes.push(crossed(odd)); if (Object.keys(other).length) notes.push('Not drawn: ' + counted(other) + '. This page shows the corners and the faces of a PLY file.');
    if (!p.t.n) p.kind = 'points'; if (corners) give(corners, 'vertices'); if (sides && p.t.n) give(sides, 'faces', own.all()); finish(p); if (!good(p)) throw fail('empty', 'the file has no points'); return { format: 'PLY', name: name, units: '', notes: notes, parts: [p] };
  }

  // ------------------------------------------------------------------ GOCAD text files: surfaces, lines and point sets, one or many in a file
  // the length of a unit in metres, for the names that these files use
  function metres(u) { return { m: 1, metre: 1, metres: 1, meter: 1, meters: 1, ft: 0.3048, feet: 0.3048, foot: 0.3048, usft: 1200 / 3937, ftus: 1200 / 3937, km: 1000, cm: 0.01, mm: 0.001, yd: 0.9144, 'in': 0.0254, mi: 1609.344 }[u.toLowerCase().replace(/[\s_.-]/g, '')]; }
  function gocad(s, name) {
    var parts = [], p = null, ids, props, none, vals, down = false, skip = {}, head = false, type = '', units = '', sizes = [], run = [], bad = 0, axes = null, ended = true, short = false, bare = [], arrows = [], changed = [], doubt = [], mixed = [], notes = [], tail = s.slice(s.lastIndexOf('\n') + 1).trim();
    if (tail && tail !== 'END' && tail.charAt(0) !== '#') { s = s.slice(0, s.lastIndexOf('\n') + 1); short = true; } // a last line without its end may lack a piece of a number
    var bits = function (l) { return (l.match(/"[^"]*"|'[^']*'|\S+/g) || []).map(function (q) { return q.replace(/^(["'])(.*)\1$/, '$2').trim(); }); };
    // heights in another unit than east and north would stretch the shape
    var level = function () {
      if (!axes || !axes[0]) return; var x = metres(axes[0]), y = metres(axes[1] || axes[0]), z = metres(axes[2] || axes[0]), i; if (!units) units = axes[0]; else if (metres(units) !== x || x === undefined && units !== axes[0]) mixed.push(p.name + ': ' + axes[0]);
      if (x !== y || x === undefined && axes[1] && axes[1] !== axes[0]) { doubt.push([p.name, axes]); return; } if (z === x && (x !== undefined || (axes[2] || axes[0]) === axes[0])) return; if (x === undefined || z === undefined) { doubt.push([p.name, axes]); return; }
      for (i = 2; i < p.v.n; i += 3) p.v.a[i] *= z / x; changed.push([p.name, axes]);
    };
    var end = function () {
      if (!p) return; if (p.kind === 'lines' && !p.s.n) run.forEach(function (r) { for (var i = 1; i < r.length; i++) { p.s.add(r[i - 1]); p.s.add(r[i]); } }); if (down) for (var i = 2; i < p.v.n; i += 3) p.v.a[i] = -p.v.a[i]; level(); if (p.kind === 'surface' && !p.t.n) { if (!ended) { p = null; return; } p.kind = 'points'; if (p.v.n) bare.push(p.name || 'without a name'); }
      props.forEach(function (q, k) { if (sizes[k] > 1) { arrows.push(q); return; } if (vals[k].some(function (x) { return !isNaN(x); })) { while (vals[k].length < p.v.n / 3) vals[k].push(NaN); p.data.push({ name: q, on: 'vertices', type: 'number', values: Float64Array.from(vals[k]) }); } }); finish(p); if (good(p)) parts.push(p); p = null;
    };
    var tint = function (t) { var w = t.trim().split(/\s+/).map(Number); return /^#[0-9a-f]{6}/i.test(t.trim()) ? t.trim().slice(0, 7).toLowerCase() : w.length >= 3 && w.slice(0, 3).every(function (q) { return q >= 0 && q <= 1; }) ? hex(w[0] * 255, w[1] * 255, w[2] * 255) : null; };
    eachLine(s, function (l) {
      l = l.trim(); if (!l || l.charAt(0) === '#') return; var w = l.split(/\s+/), k = w[0];
      if (k === 'GOCAD') { ended = true; end(); ended = false; type = w[1] || ''; ids = {}; props = []; none = []; vals = []; sizes = []; axes = null; run = [[]]; down = false; head = false; var kind = { tsurf: 'surface', pline: 'lines', vset: 'points' }[type.toLowerCase()]; if (kind) p = part('', kind); else { skip[type] = (skip[type] || 0) + 1; p = null; } return; }
      if (k === 'END' && w.length === 1) { ended = true; end(); return; }
      if (!p) return; if (/^HEADER\s*\{?/.test(l)) { head = true; l = l.replace(/^HEADER\s*\{?/, ''); if (!l) return; } if (head) { var shut = l.indexOf('}') >= 0, m = /^\s*([^:}]+):\s*([^}]*)/.exec(l); if (m) { if (/^name$/i.test(m[1].trim())) p.name = m[2].trim().replace(/^"|"$/g, ''); else if (/colou?r$/i.test(m[1].trim()) && !p.color) p.color = tint(m[2]); } if (shut) head = false; return; }
      if (k === 'VRTX' || k === 'PVRTX') { var i = point(p, num(w[2]), num(w[3]), num(w[4])); ids[w[1]] = i; run[run.length - 1].push(i); for (var a = 0, at = 5; a < props.length; at += sizes[a] || 1, a++) { var x = k === 'PVRTX' && w[at] !== undefined ? +w[at] : NaN; while (vals[a].length < i) vals[a].push(NaN); vals[a].push(x === none[a] ? NaN : x); } }
      else if (k === 'ATOM' || k === 'PATOM') { var o = ids[w[2]]; if (o === undefined) { bad++; return; } var n = point(p, p.v.a[o * 3], p.v.a[o * 3 + 1], p.v.a[o * 3 + 2]); ids[w[1]] = n; for (var c = 0, ap = 3; c < props.length; ap += sizes[c] || 1, c++) { while (vals[c].length < n) vals[c].push(NaN); var y = k === 'PATOM' && w[ap] !== undefined ? +w[ap] : vals[c][o]; vals[c].push(y === none[c] ? NaN : y); } }
      else if (k === 'TRGL') { var t = [ids[w[1]], ids[w[2]], ids[w[3]]]; if (t.indexOf(undefined) >= 0) bad++; else t.forEach(function (q) { p.t.add(q); }); } else if (k === 'SEG') { var u = ids[w[1]], v = ids[w[2]]; if (u === undefined || v === undefined) bad++; else { p.s.add(u); p.s.add(v); } }
      else if (k === 'PROPERTIES') { props = bits(l).slice(1); vals = props.map(function () { return []; }); } else if (k === 'NO_DATA_VALUES') none = bits(l).slice(1).map(Number); else if (k === 'ESIZES') sizes = bits(l).slice(1).map(Number); else if (k === 'ILINE') { if (run[run.length - 1].length) run.push([]); } else if (k === 'ZPOSITIVE') down = /depth/i.test(w[1] || ''); else if (k === 'AXIS_UNIT') axes = bits(l).slice(1, 4);
    });
    short = !ended; type = p && p.name; end(); var no = Object.keys(skip); if (!parts.length) throw short && !no.length ? fail('cut', 'the file is cut short: it ends before the first whole surface or line') : fail('empty', no.length ? 'the file holds GOCAD objects of a kind that this page does not draw: ' + no.join(', ') : 'the file has no surfaces, lines or points');
    if (short) notes.push('The file is cut short: the mark for the end (END) of ' + (type ? '"' + type + '"' : 'its last object') + ' is missing. What came after that place is not in the file.');
    var said = function (q) { return some(q.map(function (r) { return r[0] || 'without a name'; })); }, first = changed[0] || doubt[0];
    if (changed.length) notes.push('The heights of ' + said(changed) + ' are in ' + first[1][2] + ', but east and north are in ' + first[1][0] + '. We turned the heights into ' + first[1][0] + ', so that the shape is true.');
    if (doubt.length) notes.push('The three directions of ' + said(doubt) + ' have different units: ' + doubt[0][1].join(', ') + '. The numbers are drawn as they stand, so the shape is not true.' + (/^m?s(ec)?$/i.test(doubt[0][1][2] || '') ? ' The third one is a travel time, not a height.' : '')); if (mixed.length) notes.push('The parts of this file use different units (' + units + ' at first, then ' + some(mixed) + '). The numbers are drawn as they stand.');
    if (bare.length) notes.push('No triangles in the file for ' + some(bare) + ', so only the corners are shown, as points.'); if (arrows.length) notes.push('Left out, because this page does not show values made of several numbers: ' + some(arrows) + '.');
    if (no.length) notes.push('Not drawn: ' + no.map(function (q) { return skip[q] + ' ' + q; }).join(', ') + '. This page shows TSurf, PLine and VSet.'); if (bad) notes.push(many(bad, 'line') + ' of the file point at a corner that is not there and are left out.');
    return { format: 'GOCAD', name: name, units: units, notes: notes, parts: parts };
  }

  // ------------------------------------------------------------------ which one is it?
  function kind(buf, name) {
    var b = new Uint8Array(buf, 0, Math.min(4096, buf.byteLength)), t = ''; for (var i = 0; i < b.length; i++) t += String.fromCharCode(b[i]); var end = (/\.([a-z0-9]+)$/i.exec(name || '') || ['', ''])[1].toLowerCase(), s = t.replace(/^\xEF\xBB\xBF/, '');
    if (t.slice(0, 4) === '\x84\x83\x82\x81') return 'omf'; if (end === 'omf' && t.slice(0, 2) === 'PK') return 'omf2'; if (/^ply\r?\n?/.test(s)) return 'ply'; if (/^\s*GOCAD\s/m.test(s.slice(0, 600))) return 'gocad'; if (/^AutoCAD Binary DXF/.test(s) || /^\s*(999\s*\r?\n[^\n]*\r?\n\s*)*0\s*\r?\n\s*SECTION/.test(s)) return 'dxf';
    if (/^\s*solid\b/i.test(s) && /facet/i.test(s) || buf.byteLength > 84 && buf.byteLength === 84 + 50 * new DataView(buf).getUint32(80, true) || end === 'stl') return 'stl'; if (end === 'obj' || /^\s*v\s+-?[\d.]+\s+-?[\d.]+/m.test(s) && /^\s*(f|vn|vt|usemtl|mtllib|o|g)\s/m.test(s)) return 'obj'; return '';
  }
  async function read(name, buf, extra) {
    if (!buf.byteLength) throw fail('empty', 'the file is empty. Copy or download it again'); var k = kind(buf, name), base = String(name || '').replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, ''), out;
    if (k === 'omf2') throw fail('omf2', 'this is OMF version 2. The page reads version 1, which most programs write. Export it again as version 1, or as DXF');
    if (!k) throw fail('unknown', 'this is not a model file that the page knows. It reads OMF, DXF, OBJ, STL, PLY and GOCAD files');
    try {
      out = k === 'omf' ? await omf(buf, base) : k === 'dxf' ? dxf(text(buf), base) : k === 'obj' ? obj(text(buf), base, extra) : k === 'stl' ? stl(buf, base) : k === 'ply' ? ply(buf, base) : gocad(text(buf), base);
    } catch (e) { if (e.code && typeof e.code === 'string') throw e; throw fail('damaged', e instanceof RangeError ? 'the file is damaged, or too large for this browser' : 'the file is damaged, so it could not be read to the end'); }
    out.parts = out.parts.filter(function (p) {
      var had = (p.t || p.s || []).length, n = clean(p), one = n === 1, k = p.t ? 3 : 2; if (n) { had = (had - (p.t || p.s || []).length) / k; out.notes.push(many(n, 'point') + ' of ' + (p.name ? '"' + p.name + '"' : 'this file') + (one ? ' has' : ' have') + ' no usable coordinates. ' + (one ? 'It is' : 'They are') + ' left out' + (had ? ', with ' + many(had, k > 2 ? 'triangle' : 'piece') : '') + '.'); }
      return good(p) && (p.kind !== 'blocks' || p.grid.size.every(function (q) { return q > 0; }) && isFinite(p.grid.origin[0] + p.grid.origin[1] + p.grid.origin[2]));
    });
    out.parts.forEach(function (p, i) { if (!p.name) p.name = out.parts.length === 1 ? base : { surface: 'Surface', lines: 'Lines', points: 'Points', blocks: 'Blocks' }[p.kind] + ' ' + (i + 1); }); if (!out.parts.length) throw fail('empty', 'the file holds nothing that this page can draw'); out.parts.forEach(function (p) { coarse(p, out.notes); }); return out;
  }
  // takes out triangles, pieces of line and points that stand on a corner without a real number. A lone point is moved to the end of the list and cut off.
  function clean(p) {
    var v = p.v, n = v.length / 3, ok = new Uint8Array(n), bad = 0, i, k = p.t ? 3 : 2, from = p.t || p.s; for (i = 0; i < n; i++) { ok[i] = isFinite(v[i * 3] + v[i * 3 + 1] + v[i * 3 + 2]) ? 1 : 0; bad += 1 - ok[i]; } if (!bad) return 0;
    var to = new Int32Array(n), m = 0; for (i = 0; i < n; i++) { to[i] = ok[i] ? m : -1; if (ok[i]) { v[m * 3] = v[i * 3]; v[m * 3 + 1] = v[i * 3 + 1]; v[m * 3 + 2] = v[i * 3 + 2]; m++; } } p.v = v.slice(0, m * 3); var stay = [];
    if (from) { var q = 0, out = new Uint32Array(from.length); for (i = 0; i < from.length; i += k) { var good3 = to[from[i]] >= 0 && to[from[i + 1]] >= 0 && (k < 3 || to[from[i + 2]] >= 0); stay.push(good3); if (good3) for (var j = 0; j < k; j++) out[q++] = to[from[i + j]]; } out = out.slice(0, q); if (p.t) p.t = out; else p.s = out; }
    p.data.forEach(function (d) { var keep = d.on === 'vertices' ? function (x, j) { return ok[j]; } : function (x, j) { return stay[j]; }; d.values = d.values.filter(keep); }); return bad;
  }
  // The view counts from the edge of a part, with about seven figures. In a very wide part that is not enough for centimetres. (In larger parts the view leaves out corners that lie far away, and says so.)
  function coarse(p, notes) { if (p.kind === 'blocks' || (p.t || p.s || p.v).length > (p.t || p.s ? 60 : 180)) return; var e = extent([p]), w = Math.max(e.hi[0] - e.lo[0], e.hi[1] - e.lo[1], e.hi[2] - e.lo[2]), err = Math.pow(2, Math.floor(Math.log(w) / Math.LN2) - 24); if (err >= 0.03) notes.push('"' + p.name + '" is ' + Math.round(w).toLocaleString('en-US') + ' wide, so its places are only exact to about ' + +err.toPrecision(1) + '. Often one corner at 0, 0 is the reason.'); }
  // the corners of the box around everything
  function extent(parts) {
    var lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], see = function (x, y, z) { var q = [x, y, z]; for (var i = 0; i < 3; i++) { if (q[i] < lo[i]) lo[i] = q[i]; if (q[i] > hi[i]) hi[i] = q[i]; } };
    parts.forEach(function (p) { if (p.kind === 'blocks') { var g = p.grid, l = g.steps.map(function (s) { return s.reduce(function (a, b) { return a + b; }, 0); }); for (var c = 0; c < 8; c++) { var q = [0, 1, 2].map(function (x) { return g.origin[x] + (c & 1 ? l[0] * g.axes[0][x] : 0) + (c & 2 ? l[1] * g.axes[1][x] : 0) + (c & 4 ? l[2] * g.axes[2][x] : 0); }); see(q[0], q[1], q[2]); } } else for (var i = 0; i < p.v.length; i += 3) see(p.v[i], p.v[i + 1], p.v[i + 2]); }); return { lo: lo, hi: hi };
  }

  var api = { read: read, kind: kind, extent: extent, aci: aci };
  if (node) module.exports = api; root.ModelFiles = api;
})(typeof window !== 'undefined' ? window : globalThis);
