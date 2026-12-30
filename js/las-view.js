/* GeoMind AI: shows LAS well logs in the browser: tracks, scales, several wells side by side, problems, PDF, Excel, a clean LAS 2.0. Our own code, no library, nothing is uploaded.

   lanes(set) gives one lane for each curve: { c: curve, set, k: depth factor, q: value factor, kind, fam, track, from, to, log, dots, on, col }
   tracks(lanes) puts the ones that are on into tracks. drawHead and drawBody draw them on a page of js/borehole-log.js or on the screen. */
(function (root) {
  'use strict';
  var node = typeof module !== 'undefined' && module.exports, L = node ? require('./las-read.js') : root.LasRead, B = node ? require('./borehole-log.js') : root.BoreholeLog;
  var COLS = ['#17733c', '#c22b2b', '#1c5fc4', '#b85c00', '#7337a8', '#0a7480', '#7a4a22', '#30363a'], LN = Math.LN10;

  // ------------------------------------------------------------------ scales
  function step(x) { var e = Math.pow(10, Math.floor(Math.log(x) / LN + 1e-9)), f = x / e; return (f <= 1.0001 ? 1 : f <= 2.0001 ? 2 : f <= 2.5001 ? 2.5 : f <= 5.0001 ? 5 : 10) * e; }
  // ten divisions with round numbers that hold everything from lo to hi
  function round(lo, hi) { if (!(hi > lo)) { var w = Math.abs(lo) || 1; lo -= w * 0.5; hi += w * 0.5; } var s = step((hi - lo) / 10), a; for (var i = 0; i < 6; i++) { a = Math.floor(lo / s + 1e-9) * s; if (a + 10 * s >= hi - 1e-9 * s) break; s = step(s * 1.01); } return [+a.toPrecision(12), +(a + 10 * s).toPrecision(12)]; }
  // the scales that log analysts use, the first that holds the curve is taken. Density as g/cm3, neutron as a fraction, caliper in millimetres and in inches, sonic for a metre and for a foot.
  var USUAL = {
    gamma: [[0, 150], [0, 200], [0, 300], [0, 500], [0, 1000]], sp: [[-150, 50], [-100, 100], [-200, 200]], density: [[1.95, 2.95], [1, 3], [2, 4], [1.5, 4], [2, 5]], correction: [[-0.25, 0.25], [-0.5, 0.5], [-1, 1]], neutron: [[0.45, -0.15], [0.6, 0], [0.6, -0.4], [1, 0]], pef: [[0, 10], [0, 20]],
    mm: [[125, 375], [150, 650], [50, 150], [0, 250], [0, 1000]], inch: [[6, 16], [4, 24], [2, 12], [0, 10], [0, 40]], perM: [[500, 100], [800, 100], [1100, 100], [1500, 100], [2500, 0]], perFt: [[140, 40], [240, 40], [340, 40], [440, 40], [840, 40]]
  };
  // the part of the values that lies outside a scale
  function outside(o, a, b) { var lo = Math.min(a, b), hi = Math.max(a, b), e = (hi - lo) * 1e-9, v = o.c.v, q = o.q, n = 0, i, x; lo -= e; hi += e; if (o.c.lo * q >= lo && o.c.hi * q <= hi) return 0; for (i = 0; i < v.length; i++) { x = v[i] * q; if (x < lo || x > hi) n++; } return n / o.c.n; }
  function holds(list, a, b) { return list.every(function (o) { return outside(o, a, b) <= 0.02; }); }
  function least(list, f) { return Math.min.apply(null, list.map(f)); }
  function most(list, f) { return Math.max.apply(null, list.map(f)); }
  // the values without the outermost one of a hundred at each end, or all of them when that costs little
  function core(o) { var c = o.c, whole = c.hi - c.lo <= 1.25 * (c.p99 - c.p1) || !(c.p99 > c.p1); return whole ? [c.lo * o.q, c.hi * o.q] : [c.p1 * o.q, c.p99 * o.q]; }
  function decades(list, few) { // whole powers of ten
    var lo = Infinity, hi = 0; list.forEach(function (o) { var c = o.c, a = c.p1, b = c.p99; if (!(a > 0)) { var s = [], i, k = Math.max(1, Math.floor(c.v.length / 20000)); for (i = 0; i < c.v.length; i += k) if (c.v[i] > 0) s.push(c.v[i]); s.sort(function (x, y) { return x - y; }); a = s.length ? s[Math.floor(s.length * 0.01)] : NaN; b = s.length ? s[Math.ceil(s.length * 0.99) - 1] : NaN; } if (a > 0) { lo = Math.min(lo, a * o.q); hi = Math.max(hi, b * o.q); } });
    if (!(hi > 0)) return null; var a = Math.floor(Math.log(lo) / LN + 1e-9), b = Math.ceil(Math.log(hi) / LN - 1e-9); if (b - a < few) b = a + few; if (b - a > 8) a = b - 8; return [+Math.pow(10, a).toPrecision(6), +Math.pow(10, b).toPrecision(6)];
  }
  // One scale for curves of one kind and one unit. list: [{ c: curve, q: factor to that unit }]
  function fit(kind, u, list) {
    var q = L.measure(u) || { one: 0 }, mid = list[0].c.p50 * list[0].q, use, k = 1, r, w, i, a; if (kind === 'res' && holds(list, 0.2, 2000)) return { from: 0.2, to: 2000, log: true };
    if (kind === 'res' || kind === 'perm') { r = decades(list, kind === 'res' ? 2 : 3); if (r) return { from: r[0], to: r[1], log: true }; }
    if (kind === 'caliper') { use = q.one === 0.0254 || !q.one && mid < 40 ? USUAL.inch : USUAL.mm; k = q.one === 0.01 ? 0.1 : q.one === 1 ? 0.001 : q.one === 0.3048 ? 1 / 304.8 : 1; }
    else if (kind === 'density' || kind === 'correction') { use = USUAL[kind]; k = q.one === 1 || !q.one && Math.abs(mid) > 100 ? 1000 : 1; if (kind === 'density' && mid > 100) k = 1000; if (kind === 'density' && mid < 10) k = 1; }
    else if (kind === 'neutron') { use = USUAL.neutron; k = most(list, function (o) { return o.c.p98 * o.q; }) > 1.5 ? 100 : 1; } else if (kind === 'sonic' || kind === 'shear') use = q.one > 1 ? USUAL.perFt : q.one === 1 || mid > 200 ? USUAL.perM : USUAL.perFt; else use = USUAL[kind];
    if (use) for (i = 0; i < use.length; i++) if (holds(list, use[i][0] * k, use[i][1] * k)) return { from: +(use[i][0] * k).toPrecision(6), to: +(use[i][1] * k).toPrecision(6), log: false };
    var lo = least(list, function (o) { return core(o)[0]; }), hi = most(list, function (o) { return core(o)[1]; }); w = Math.max(kind === 'sp' ? 100 : 0, Math.abs(mid) * 0.1); if (hi - lo < w) { a = (lo + hi - w) / 2; if (lo >= 0 && a < 0) a = 0; lo = a; hi = a + w; } // a curve that hardly changes must not look wild
    r = round(lo, hi); return use && use[0][0] > use[0][1] ? { from: r[1], to: r[0], log: false } : { from: r[0], to: r[1], log: false };
  }
  // which curves share a track
  var PLACE = { gamma: 'gamma', sp: 'gamma', caliper: 'gamma', bit: 'gamma', res: 'res', density: 'density', correction: 'density', neutron: 'density', pef: 'density', sonic: 'sonic', shear: 'sonic' }, ROOM = { gamma: 4, res: 5, density: 5, sonic: 4 };
  function kindOf(c) { var k = c.kind == null ? L.kind(c) : c.kind; if (!k && /^(DPH\w*|DPSS|DPLS|DPDL|DPOR|DPO|DPR[LSD]|PHID|PORD)$/i.test(c.m) && (!c.u || (L.measure(c.u) || {}).what === 'share')) k = 'neutron'; return k; } // porosity from density goes on the scale of the neutron
  function plainUnit(u) { return L.unit(u); }
  function family(c) { var k = kindOf(c), f = fit(k === 'bit' ? 'caliper' : k, c.u, [{ c: c, q: 1 }]); f.k = PLACE[k] || 'unit ' + (plainUnit(c.u) || c.m); return f; }
  // core plugs and other single samples are points, not a line
  function single(s) {
    if (!s.pace || s.time || s.rowIndex || s.even || s.n > 3000 || s.curves.some(function (c) { return /^(INC\w*|AZ\w*|DEV\w*|TVD\w*)$/i.test(c.m); })) return false;
    return s.n <= 600 && s.pace.mostly < 0.5 || s.curves.slice(1).every(function (c) { return /^(C(OR)?_?(POR|PERM|PHI|KH?|KV|GD|GDEN|SW|SO)\w*|K(H|V|MAX|90|AIR|LIN|INF|L)|GDEN|GRDEN|PLUG\w*|SAMP\w*)$/i.test(c.m) || /\b(core|plug)\b/i.test(c.d); });
  }
  function lanes(set) {
    var dots = single(set), all = set.curves.slice(set.rowIndex ? 1 : 0).filter(function (c) { return c !== set.index && c.type === 'number' && c.n; }).map(function (c) { var k = kindOf(c); return { c: c, set: set, k: 1, q: 1, kind: k, fam: PLACE[k] || 'unit ' + (plainUnit(c.u) || c.m), from: 0, to: 1, log: false, dots: dots, on: false, track: 0 }; });
    var groups = [], seen = {}, order = ['gamma', 'res', 'density', 'sonic'], turn = all.map(function (l, i) { var key = l.fam + ' ' + l.kind; seen[key] = (seen[key] || 0) + 1; return { l: l, i: i, nth: PLACE[l.kind] && l.kind !== 'res' ? seen[key] : 1 }; }).sort(function (a, b) { return a.nth - b.nth || a.i - b.i; }); // one of each kind first
    turn.forEach(function (t) { var l = t.l, g = groups.filter(function (q) { return q.fam === l.fam && q.list.length < (ROOM[l.fam] || 4); })[0]; if (!g) groups.push(g = { fam: l.fam, list: [], nth: groups.filter(function (q) { return q.fam === l.fam; }).length, at: t.i }); g.list.push(l); g.at = Math.min(g.at, t.i); });
    groups.sort(function (a, b) { var i = order.indexOf(a.fam), j = order.indexOf(b.fam); return a.nth - b.nth || (i < 0 ? 9 : i) - (j < 0 ? 9 : j) || a.at - b.at; }); // the first track of every group comes before the second of any
    groups.forEach(function (g, i) {
      g.list.sort(function (a, b) { return all.indexOf(a) - all.indexOf(b); }); var own = {}; // curves of one kind and one unit share a scale, so they can be compared
      g.list.forEach(function (l) { var key = (/^(gamma|density)$/.test(g.fam) ? l.kind === 'bit' ? 'caliper' : l.kind : g.fam) + ' ' + plainUnit(l.c.u); (own[key] = own[key] || []).push(l); });
      Object.keys(own).forEach(function (key) {
        var list = own[key], first = list[0], kind = first.kind === 'bit' ? 'caliper' : g.fam === 'sonic' ? 'sonic' : first.kind, s = fit(kind, first.c.u, list), w = Math.abs(s.to - s.from);
        list.forEach(function (l) { var f = s, r = core(l); if (list.length > 1 && !PLACE[l.kind] && !s.log && r[1] - r[0] < w * 0.05 && r[1] - r[0] > 0) f = fit(kind, l.c.u, [l]); l.from = f.from; l.to = f.to; l.log = f.log; }); // one that would be a flat line there gets its own
      });
      g.list.forEach(function (l, j) { l.track = i + 1; l.col = COLS[(j + (g.fam === 'gamma' ? 0 : g.fam === 'density' ? 1 : i)) % COLS.length]; l.on = i < 5; });
    }); return all;
  }
  function tracks(list) { var t = {}; list.forEach(function (l) { if (l.on) (t[l.track] = t[l.track] || []).push(l); }); return Object.keys(t).map(Number).sort(function (a, b) { return a - b; }).map(function (k) { return { lanes: t[k] }; }); }

  // ------------------------------------------------------------------ beyond the scale
  // Values up to one track width outside are drawn as a pale line, moved by one track width, as log analysts know it. Still farther out, a bar stands at the edge.
  function ends(l) { var a = Math.min(l.from, l.to), b = Math.max(l.from, l.to); return l.log ? { a: a, b: b, a2: a * a / b, b2: b * b / a } : { a: a, b: b, a2: a - (b - a), b2: b + (b - a) }; }
  function reach(l) {
    var key = [l.from, l.to, l.log, l.q].join(), e, v, q = l.q || 1, r, i, x, t; if (l.reach && l.reach.key === key) return l.reach; e = ends(l); t = (e.b - e.a) * 1e-9; v = l.c.v; r = { key: key, over: 0, under: 0, high: 0, low: 0, none: 0, n: 0 };
    if (!(l.c.lo * q >= e.a - t && l.c.hi * q <= e.b + t)) for (i = 0; i < v.length; i++) { x = v[i] * q; if (x > e.b + t) { if (x > e.b2) r.high++; else r.over++; } else if (x < e.a - t) { if (l.log && x <= 0) r.none++; else if (x < e.a2) r.low++; else r.under++; } } r.n = r.over + r.under + r.high + r.low + r.none; return (l.reach = r);
  }
  function trim(v) { return String(+(+v).toPrecision(6)); }
  function notes(l) {
    var r = reach(l), e = ends(l), up = l.from < l.to, out = [], span = function (a, b) { return 'pale: ' + (up ? trim(a) + ' to ' + trim(b) : trim(b) + ' to ' + trim(a)); }, bar = []; if (l.note) out.push(l.note);
    if (r.over) out.push(span(e.b, e.b2)); if (r.under) out.push(span(e.a2, e.a)); if (r.high) bar.push('above ' + trim(e.b2)); if (r.low) bar.push('below ' + trim(e.a2)); if (r.none) bar.push('0 or less'); if (bar.length) out.push('bar: ' + bar.join(', ')); return out;
  }
  function pale(col) { return '#' + [1, 3, 5].map(function (i) { var x = parseInt(col.substr(i, 2), 16); return ('0' + Math.round(x + (255 - x) * 0.56).toString(16)).slice(-2); }).join(''); }

  // ------------------------------------------------------------------ rows and depths
  // the first row that is at d or beyond it. Only for an index that goes one way.
  function find(s, d) { var v = s.index.v, a = 0, b = v.length, m; while (a < b) { m = a + b >> 1; if (s.way > 0 ? v[m] < d : v[m] > d) a = m + 1; else b = m; } return a; }
  function nearest(s, d) {
    var v = s.index.v, n = v.length, i, g, best = -1, gap = Infinity; if (s.way) { i = find(s, d); if (i >= n) return n - 1; return i > 0 && Math.abs(v[i - 1] - d) <= Math.abs(v[i] - d) ? i - 1 : i; }
    for (i = 0; i < n; i++) { g = Math.abs(v[i] - d); if (g < gap) { gap = g; best = i; } } return best;
  }
  // how far apart the rows stand. A log can have small steps in one part and wide ones in another
  function apart(s) { return Math.max(s.step || 0, s.pace && s.pace.wide || 0); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function dayOf(t) { return new Date(Math.floor(t / 86400) * 864e5).toISOString().slice(0, 10); }
  function hourOf(t, d) { var r = ((t % 86400) + 86400) % 86400, h = Math.floor(r / 3600 + 1e-9), m = Math.floor((r - h * 3600) / 60 + 1e-9), s = Math.max(0, r - h * 3600 - m * 60); return pad(h) + ':' + pad(m) + ':' + (s < 9.9999999 ? '0' : '') + s.toFixed(d || 0); }
  // the depth or the time of a row, as it stands in the file
  function rowText(s, i) { var x = s.index.v[i]; return s.clock ? s.clock[i] : x === x ? (s.index.dec > 12 ? String(x) : x.toFixed(s.index.dec || 0)) : 'no ' + (s.time ? 'time' : 'depth'); }
  function axisName(s) { var t = s.index.m + ' ' + s.index.d; return s.time ? 'Time' : s.rowIndex ? 'Row' : /elev|altitude|\bmasl\b/i.test(t) ? 'Elevation' : /tvd ?ss|sub ?sea|below sea/i.test(t) || s.high ? 'Subsea' : 'Depth'; }

  // ------------------------------------------------------------------ drawing. P is a page of js/borehole-log.js, or the screen below with the same few commands.
  function Screen(g) { this.g = g; }
  Screen.prototype = {
    segs: function (p, w, col) { var g = this.g; g.beginPath(); for (var i = 0; i < p.length; i += 4) { g.moveTo(p[i], p[i + 1]); g.lineTo(p[i + 2], p[i + 3]); } g.lineWidth = w; g.strokeStyle = col; g.stroke(); },
    dots: function (p, r, col) { var g = this.g; g.fillStyle = col; for (var i = 0; i < p.length; i += 2) { g.beginPath(); g.arc(p[i], p[i + 1], r, 0, 7); g.fill(); } },
    rect: function (x, y, w, h, fill, line, lw) { var g = this.g; if (fill) { g.fillStyle = fill; g.fillRect(x, y, w, h); } if (line) { g.lineWidth = lw || 0.5; g.strokeStyle = line; g.strokeRect(x, y, w, h); } },
    poly: function (p, fill, line, lw) { var g = this.g; g.beginPath(); for (var i = 0; i < p.length; i += 2) if (i) g.lineTo(p[i], p[i + 1]); else g.moveTo(p[0], p[1]); g.lineJoin = 'round'; g.lineWidth = lw; g.strokeStyle = line; g.stroke(); },
    text: function (s, x, y, size, o) { var g = this.g; o = o || {}; g.font = (o.bold ? '700 ' : '') + size + 'px Helvetica, Arial, sans-serif'; g.fillStyle = o.c || '#000'; g.textAlign = o.right ? 'right' : o.mid ? 'center' : 'left'; g.fillText(s, x, y); },
    clip: function (x, y, w, h) { this.g.save(); this.g.beginPath(); this.g.rect(x, y, w, h); this.g.clip(); }, end: function () { this.g.restore(); }
  };
  function cutText(s, size, max) { s = String(s); if (B.width(s, size) <= max) return s; while (s.length > 1 && B.width(s + '\u2026', size) > max) s = s.slice(0, -1); return s + '\u2026'; }
  var ROW = 25, LINE = 8.6, SIDE = 46;
  function tall(l) { return ROW + LINE * notes(l).length; }
  function headHeight(ts) { return 5 + (ts.some(function (t) { return t.title; }) ? 14 : 0) + Math.max(ROW, most(ts, function (t) { return t.lanes.reduce(function (h, l) { return h + tall(l); }, 0); })); }
  function place(ts, o) { var w = (o.w - SIDE) / Math.max(1, ts.length); ts.forEach(function (t, i) { t.x = o.x + SIDE + i * w; t.w = w; }); return SIDE; }
  // Well names that do not fit: what they have in common at the start is left away, because the end tells them apart.
  function shortTitles(ts) { var l = ts.map(function (t) { return String(t.title || ''); }), k = 0; if (l.length < 2 || !ts.some(function (t) { return t.title && B.width(t.title, 8.5) > t.w - 8; })) return l; while (k < l[0].length && l.every(function (q) { return q[k] === l[0][k]; })) k++; while (k > 0 && /[A-Za-z0-9]/.test(l[0][k - 1]) && /[0-9]/.test(l[0][k - 1]) && l.some(function (q) { return /[0-9]/.test(q[k] || ''); })) k--; return k < 3 ? l : l.map(function (q) { return '\u2026' + q.slice(k); }); }
  // the names and scales above the tracks. o: { x, y, w, axis, unit }
  function drawHead(P, ts, o) {
    var h = headHeight(ts), dw = place(ts, o), titled = ts.some(function (t) { return t.title; }), axis = o.axis || (o.time ? 'Time' : 'Depth'); P.rect(o.x, o.y, o.w, h, '#fff', '#5b6970', 0.8); P.text(axis, o.x + dw / 2, o.y + h - 15, axis.length > 7 ? 7.8 : 8.5, { mid: true, bold: true, c: '#22303a' }); if (o.unit) P.text(cutText(o.unit, 8, dw - 4), o.x + dw / 2, o.y + h - 5, 8, { mid: true, c: '#51606a' });
    var short = titled ? shortTitles(ts) : [];
    ts.forEach(function (t, at) {
      P.segs([t.x, o.y, t.x, o.y + h], 0.8, '#5b6970'); if (titled && t.title) P.text(cutText(short[at], 8.5, t.w - 8), t.x + t.w / 2, o.y + 11, 8.5, { mid: true, bold: true, c: '#22303a' });
      var y = titled ? o.y + 16 : o.y + h - t.lanes.reduce(function (s, l) { return s + tall(l); }, 0); // side by side the names stand on one line
      t.lanes.forEach(function (l) {
        var u = l.u == null ? l.c.u : l.u; P.text(cutText(l.c.name + (u ? ' (' + u + ')' : ''), 8.5, t.w - 8), t.x + t.w / 2, y + 9, 8.5, { mid: true, bold: true, c: l.col }); if (l.dots) P.dots([t.x + 8, y + 12.5, t.x + t.w / 2, y + 12.5, t.x + t.w - 8, y + 12.5], 1.8, l.col); else P.segs([t.x + 4, y + 12.5, t.x + t.w - 4, y + 12.5], 1.4, l.col);
        P.text(trim(l.from), t.x + 4, y + 21.5, 7.6, { c: '#39464e' }); P.text(trim(l.to), t.x + t.w - 4, y + 21.5, 7.6, { right: true, c: '#39464e' }); if (l.log && t.w > 90) P.text('log', t.x + t.w / 2, y + 21.5, 7.2, { mid: true, c: '#6b7982' });
        notes(l).forEach(function (n, i) { P.text(cutText(n, 7.2, t.w - 6), t.x + t.w / 2, y + 21.5 + LINE * (i + 1), 7.2, { mid: true, c: '#51606a' }); }); y += tall(l);
      });
    }); return h;
  }
  var HOURS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 10800, 21600, 43200, 86400];
  // the lines across: { big: with a label, small: thin lines between them }
  function lines(per, clock) {
    var big = step(38 / per), small, i; if (!clock || 38 / per < 1) return { big: big, small: big / (big * per / 10 >= 7 ? 10 : 5), dec: Math.max(0, Math.ceil(-Math.log(big) / LN - 1e-9) + (/^25/.test(String(big).replace(/[0.]/g, '')) ? 1 : 0)) };
    for (i = 0; i < HOURS.length && HOURS[i] * per < 38; i++); big = i < HOURS.length ? HOURS[i] : 86400 * Math.ceil(38 / per / 86400); small = big; for (i = HOURS.length - 1; i >= 0; i--) if (HOURS[i] < big && big % HOURS[i] === 0 && HOURS[i] * per >= 7) small = HOURS[i]; return { big: big, small: small, dec: 0 };
  }
  // the tracks between two depths. o: { x, y, w, h, top, bottom, clock, pen }. top may be the higher number: elevations go down the page
  function drawBody(P, ts, o) {
    var dw = place(ts, o), per = o.h / (o.bottom - o.top), g = lines(Math.abs(per), o.clock), Y = function (d) { return o.y + (d - o.top) * per; }, thin = [], thick = [], lo = Math.min(o.top, o.bottom), hi = Math.max(o.top, o.bottom), e = (hi - lo) * 1e-9, d, i, day = ''; P.rect(o.x, o.y, o.w, o.h, '#fff'); P.clip(o.x, o.y, o.w, o.h);
    for (i = Math.ceil((lo - e) / g.small); i * g.small <= hi + e && thin.length + thick.length < 32000; i++) {
      d = i * g.small; var strong = Math.abs(d / g.big - Math.round(d / g.big)) < 1e-6, y = Y(d); (strong ? thick : thin).push(o.x + dw, y, o.x + o.w, y); if (!strong) continue; y = Math.max(o.y + 8, Math.min(o.y + o.h - 3, y + 3));
      if (!o.clock) P.text(d ? d.toFixed(g.dec) : '0', o.x + dw / 2, y, 8.5, { mid: true, c: '#22303a' }); else { P.text(hourOf(d, g.big < 1 ? g.dec : 0), o.x + dw / 2, y, 8.2, { mid: true, c: '#22303a' }); if (d >= 86400 * 366 && dayOf(d) !== day) { day = dayOf(d); P.text(day, o.x + dw / 2, Math.min(o.y + o.h - 2, y + 8.5), 7.4, { mid: true, c: '#51606a' }); } }
    }
    P.segs(thin, 0.4, '#dfe6e9'); P.segs(thick, 0.7, '#aebbc1');
    ts.forEach(function (t) {
      var l0 = t.lanes[0], up = [], main = [], k; if (l0.log) { var a = Math.log(Math.min(l0.from, l0.to)) / LN, b = Math.log(Math.max(l0.from, l0.to)) / LN; for (k = Math.floor(a); k <= Math.ceil(b); k++) for (i = 1; i < 10; i++) { var f = (k + Math.log(i) / LN - a) / (b - a); if (f > 0.001 && f < 0.999) { if (l0.from > l0.to) f = 1 - f; (i === 1 ? main : up).push(t.x + f * t.w, o.y, t.x + f * t.w, o.y + o.h); } } } else for (i = 1; i < 10; i++) (i === 5 ? main : up).push(t.x + i / 10 * t.w, o.y, t.x + i / 10 * t.w, o.y + o.h);
      if (t.w > 60) P.segs(up, 0.4, '#dfe6e9'); P.segs(main, 0.7, '#c3ced3');
    });
    P.end(); ts.forEach(function (t) { P.segs([t.x, o.y, t.x, o.y + o.h], 0.8, '#5b6970'); }); P.rect(o.x, o.y, o.w, o.h, null, '#5b6970', 0.8); // the frame first: a curve that runs along the edge stays visible on it
    ts.forEach(function (t) { P.clip(t.x, o.y, t.w, o.h); t.lanes.forEach(function (l) { curve(P, t, l, o, Y, Math.abs(per)); }); P.end(); });
  }
  function curve(P, t, l, o, Y, per) {
    var s = l.set, v = l.c.v, ix = s.index.v, n = v.length, k = l.k, q = l.q || 1, log = l.log, lf = log ? Math.log(l.from) : l.from, span = (log ? Math.log(l.to) : l.to) - lf, below = l.from < l.to ? -1.3 : 2.3, R = t.x + t.w + 1e-6, S = t.x - 1e-6, light = pale(l.col), pen = o.pen || 1.1;
    var F = function (x) { x *= q; var f = log ? x > 0 ? (Math.log(x) - lf) / span : below : (x - lf) / span; return f < -1.3 ? -1.3 : f > 2.3 ? 2.3 : f; };
    var gap = apart(s) * k * (s.even || !s.pace || s.pace.mostly > 0.5 ? 3 : 10) || Infinity, half = Math.min(4, Math.max(0.7, (s.step || 0) * k * per / 2)), polys = [], dots = [], bars = [], bar = null, line = [], last = NaN, bin = null, thinOut = !l.dots && (s.step || 0) * k * per < 0.6;
    function drop() { if (!bin) return; if (bin.n < 3) for (var j = 0; j < bin.p.length; j++) line.push(bin.p[j]); else line.push(bin.p[0], bin.p[1], bin.lo, bin.y, bin.hi, bin.y, bin.p[2], bin.p[3]); bin = null; }
    function flush() { if (line.length > 2) polys.push(line); else if (line.length) dots.push(line[0], line[1]); line = []; if (bar) { bars.push(bar); bar = null; } }
    var room = Math.max(isFinite(gap) ? gap : 0, 30 / per), lo = Math.min(o.top, o.bottom) - room, hi = Math.max(o.top, o.bottom) + room, from = 0, to = n; if (s.way && n > 2) { from = Math.max(0, find(s, (s.way > 0 ? lo : hi) / k) - 1); to = Math.min(n, find(s, (s.way > 0 ? hi : lo) / k) + 1); }
    for (var i = from; i < to; i++) {
      var d = ix[i] * k, x = v[i]; if (d !== d) continue; if ((d < lo || d > hi) && !s.way) { drop(); flush(); last = NaN; continue; } if (x !== x) { drop(); flush(); continue; } if (Math.abs(d - last) > gap) { drop(); flush(); } last = d; var f = F(x), px = t.x + f * t.w, py = Y(d), side = f > 2 ? 1 : f < -1 ? -1 : 0;
      if (side) { if (bar && bar.side === side) { bar.a = Math.min(bar.a, py); bar.b = Math.max(bar.b, py); } else { if (bar) bars.push(bar); bar = { side: side, a: py, b: py }; } } else if (bar) { bars.push(bar); bar = null; }
      if (l.dots) { dots.push(px, py); continue; } if (!thinOut) { line.push(px, py); continue; } var row = Math.floor(py * 2); // many values on one line of the screen: keep the first, the smallest, the largest and the last
      if (bin && bin.row === row) { bin.n++; if (px < bin.lo) bin.lo = px; if (px > bin.hi) bin.hi = px; bin.p[2] = px; bin.p[3] = py; } else { drop(); bin = { row: row, n: 1, lo: px, hi: px, y: py, p: [px, py] }; }
    }
    drop(); flush();
    if (reach(l).n) { // the same line once more, moved by one track width, where it left the track
      polys.forEach(function (p) { [1, -1].forEach(function (z) { var run = null, w = z * t.w, j, hit, put = function () { if (run.length > 2) P.poly(run, null, light, pen * 0.9, true); run = null; }; for (j = 0; j < p.length; j += 2) { hit = z > 0 ? p[j] > R : p[j] < S; if (hit && !run) run = j ? [p[j - 2] - w, p[j - 1]] : []; if (run) run.push(p[j] - w, p[j + 1]); if (!hit && run) put(); } if (run) put(); }); });
      var off = []; for (i = 0; i < dots.length; i += 2) { if (dots[i] > R) off.push(dots[i] - t.w, dots[i + 1]); else if (dots[i] < S) off.push(dots[i] + t.w, dots[i + 1]); } if (off.length) P.dots(off, l.dots ? 2.2 : 1.5, light);
    }
    polys.forEach(function (p) { P.poly(p, null, l.col, pen, true); }); if (dots.length) P.dots(dots, l.dots ? 2.2 : 1.5, l.col); if (bars.length) { var out = []; bars.forEach(function (b) { var e = b.side > 0 ? t.x + t.w - 2 : t.x + 2; out.push(e, b.a - half, e, b.b + half); }); P.segs(out, 3, l.col); }
  }

  // ------------------------------------------------------------------ paper: pages of 72 points to the inch
  // The PDF has the letters of Western Europe. Others get the nearest plain form, and the page says so.
  function western(s) { return String(s).replace(/[^\x20-\x7e\xa0-\xff\u20ac\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\u017d\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\u017e\u0178]/g, function (c) { return c === '\u03bc' ? '\u00b5' : L.plain(c).text; }); }
  // where the pages begin and end. o: { paper, scale, top, bottom, metres: in one unit of depth, title, facts: [text] }
  function plan(file, ts, o) {
    var W = o.paper === 'a4' ? 595 : 612, H = o.paper === 'a4' ? 842 : 792, M = 30, h = file.head, set = file.sets[file.at || 0], one = o.metres == null ? set.time ? 0 : L.metres(set.unit) : o.metres, dir = o.bottom < o.top ? -1 : 1, hh = headHeight(ts), per = o.scale && one ? 2834.6457 / o.scale * one : 0, big = step(Math.abs(o.bottom - o.top) / 20), list = [], top = o.top, tiny = Math.abs(o.bottom - o.top) * 1e-9, facts = o.facts || [h.company, h.field, h.place, h.id && 'ID ' + h.id, h.date && 'Logged ' + h.date, h.service].filter(Boolean), rows = [], line = '';
    facts.forEach(function (f) { f = cutText(f, 8.5, W - 2 * M); var next = line ? line + '   |   ' + f : f; if (B.width(next, 8.5) > W - 2 * M && line) { rows.push(line); line = f; } else line = next; }); if (line) rows.push(line);
    while ((o.bottom - top) * dir > tiny && list.length < 1e5) {
      var y = M + (list.length ? 14 : 27 + (rows.length ? 11 * (rows.length - 1) + 6 : 0) + 6), room = H - y - hh - M - 12, need = per ? Math.abs(o.bottom - top) * per : room, high = Math.max(20, Math.min(room, need)), end = per ? top + dir * high / per : o.bottom;
      if (per && (o.bottom - end) * dir > tiny) { var whole = (dir > 0 ? Math.floor(end / big + 1e-9) : Math.ceil(end / big - 1e-9)) * big; if ((whole - top) * dir > (end - top) * dir * 0.6) { end = whole; high = (end - top) * dir * per; } } else end = o.bottom;
      if (!((end - top) * dir > 0)) break; list.push({ y: y, high: high, top: top, bottom: end }); top = end;
    } return { W: W, H: H, M: M, hh: hh, per: per, rows: rows, list: list };
  }
  // o as for plan, and { unit, axis, clock, first: number of the first page, most: how many, from: what it was drawn from, keep: the letters as they are }
  function pages(file, ts, o) {
    var p = plan(file, ts, o), W = p.W, H = p.H, M = p.M, set = file.sets[file.at || 0], h = file.head, title = o.title || h.well || file.name, a = o.first || 0, out = [], grey = '#51606a', beyond = ts.some(function (t) { return t.lanes.some(function (l) { return reach(l).n; }); });
    p.list.slice(a, a + (o.most || 1e5)).forEach(function (q, i) {
      var P = new B.Page(W, H), y = M; if (!o.keep) { var write = P.text; P.text = function (s, x, y, size, e) { var t = western(s); if (/\?/.test(t) && t !== String(s)) this.lost = true; write.call(this, t, x, y, size, e); }; }
      if (a + i === 0) { P.text(cutText(title, 15, W - 2 * M), M, y + 13, 15, { bold: true }); p.rows.forEach(function (r, j) { P.text(r, M, y + 27 + 11 * j, 8.5, { c: '#39464e' }); }); } else P.text(cutText(title + ', continued', 9, W - 2 * M), M, y + 8, 9, { bold: true });
      drawHead(P, ts, { x: M, y: q.y, w: W - 2 * M, unit: o.unit == null ? set.unit : o.unit, axis: o.axis || axisName(set) }); drawBody(P, ts, { x: M, y: q.y + p.hh, w: W - 2 * M, h: q.high, top: q.top, bottom: q.bottom, clock: o.clock == null ? !!set.clock : o.clock, pen: 0.8 });
      if (beyond) P.text('Pale line: the same curve beyond its scale, moved by one track width. Bar at the edge: still farther out.', M, H - 26, 7.5, { c: grey });
      P.text((p.per ? 'Scale 1:' + o.scale + ' when printed at 100 %' : 'Not to a fixed scale') + '. Drawn from ' + (o.from || file.name) + ' at geomindai.com', M, H - 16, 7.5, { c: grey }); P.text('Page ' + (a + i + 1) + ' of ' + p.list.length, W - M, H - 16, 7.5, { right: true, c: grey }); out.push(P);
    }); return out;
  }

  // ------------------------------------------------------------------ a made-up well with three planted mistakes
  function example() {
    var s = 7, rnd = function () { s = (s * 16807) % 2147483647; return s / 2147483647; }, n = 1801, out = [], beds = [], d = 0, wob = [0, 0, 0, 0, 0]; while (d < 460) { var shale = rnd() < 0.52; beds.push({ from: d, to: d += 3 + rnd() * (shale ? 26 : 17), sh: shale ? 0.65 + rnd() * 0.3 : 0.05 + rnd() * 0.2, up: (rnd() - 0.35) * 0.35, wet: rnd() < 0.7, phi: 0.1 + rnd() * 0.18 }); } var b = 0, slow = 0, sm = { sh: 0.6, phi: 0.2, rt: 5 };
    for (var i = 0; i < n; i++) {
      var z = 850 + i * 0.25, q = z - 850; while (q > beds[b].to) b++; var B0 = beds[b], in0 = (q - B0.from) / (B0.to - B0.from), sh0 = Math.max(0.02, Math.min(1, B0.sh + B0.up * (0.5 - in0) + slow * 0.14)), rt = sh0 > 0.5 ? 4 + 3 * sh0 : B0.wet ? 1.2 / B0.phi : 9 / (B0.phi * B0.phi); if (i % 6 === 0) slow = slow * 0.72 + (rnd() - 0.5) * 1.1; sm.sh += (sh0 - sm.sh) * 0.19; sm.phi += (B0.phi - 0.04 * slow - sm.phi) * 0.19; sm.rt += (Math.log(rt) - 0.5 * slow - sm.rt) * 0.16; wob = wob.map(function (w) { return w * 0.7 + (rnd() - 0.5) * 0.8; });
      var gr = 22 + 105 * sm.sh + wob[0] * 9, sp = -18 - 62 * (1 - sm.sh) + wob[1] * 3, cal = 215.9 + 26 * sm.sh * (0.5 + 0.5 * Math.sin(q / 9)) + wob[2] * 3, ild = Math.exp(sm.rt + wob[3] * 0.12), sfl = Math.exp(sm.rt * 0.72 + 0.7 + wob[4] * 0.18), rhob = 2650 - 1650 * sm.phi - 60 * sm.sh + wob[1] * 14, nphi = (sm.phi + 0.17 * sm.sh) * 100 + wob[2] * 1.1, dt = 182 + 460 * sm.phi + 55 * sm.sh + wob[0] * 5, pe = i > 1050 && i < 1170 ? 2.71 : 1.9 + 1.2 * sm.sh + wob[3] * 0.16;
      var tool = function (x, p, from, to) { return i < from || i > to ? '-999.2500' : x.toFixed(p); }; out.push([z.toFixed(4), tool(gr, 3, 6, n - 2), tool(sp, 3, 24, n), tool(cal, 3, 8, n), tool(ild, 4, 24, n), tool(sfl, 4, 16, n), tool(rhob, 2, 12, n - 14), tool(nphi, 3, 9, n - 10), tool(dt, 3, 30, n), tool(pe, 3, 12, n - 14)].map(function (t) { return ('            ' + t).slice(-11); }).join(' '));
    }
    return '~Version\n VERS.          2.0 : CWLS LOG ASCII STANDARD - VERSION 2.0\n WRAP.           NO : ONE LINE PER DEPTH STEP\n~Well\n STRT.M    850.0000 : START DEPTH\n STOP.M   1310.0000 : STOP DEPTH\n STEP.M      0.2500 : STEP\n NULL.    -999.2500 : NULL VALUE\n COMP.  MADE-UP ENERGY LTD. : COMPANY\n WELL.  EXAMPLE 1 (MADE UP) : WELL\n FLD .  NOWHERE : FIELD\n LOC .  INVENTED FOR THIS PAGE : LOCATION\n SRVC.  NOBODY : SERVICE COMPANY\n DATE.  2026 12 29 : LOG DATE\n UWI .  000/00-00-000-00W0/0 : UNIQUE WELL ID\n~Curve\n DEPT.M     : DEPTH\n GR  .GAPI  : GAMMA RAY\n SP  .MV    : SPONTANEOUS POTENTIAL\n CALI.MM    : CALIPER\n ILD .OHMM  : DEEP RESISTIVITY\n SFLU.OHMM  : SHALLOW RESISTIVITY\n RHOB.K/M3  : BULK DENSITY\n NPHI.V/V   : NEUTRON POROSITY, SANDSTONE\n DT  .US/M  : SONIC\n PEF .B/E   : PHOTOELECTRIC FACTOR\n~Parameter\n BS  .MM   215.9 : BIT SIZE\n MUD .     GEL CHEM : MUD TYPE\n RMF .OHMM 2.1 : MUD FILTRATE RESISTIVITY\n EKB .M    712.4 : ELEVATION OF KELLY BUSHING\n~Other\n This well does not exist. The numbers were invented for geomindai.com.\n~Ascii\n' + out.join('\n') + '\n';
  }

  var api = { lanes: lanes, tracks: tracks, family: family, fit: fit, round: round, reach: reach, notes: notes, nearest: nearest, rowText: rowText, plan: plan, pages: pages, drawHead: drawHead, drawBody: drawBody, headHeight: headHeight, Screen: Screen, example: example };
  root.LasView = api; if (node) { module.exports = api; return; }

  // ------------------------------------------------------------------ the page
  var D = root.document, box = D.getElementById('lv'), G = root.GeoFiles; if (!box) return;
  var $ = function (i) { return D.getElementById('lv-' + i); }, esc = function (t) { return String(t == null ? '' : t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }, big = function (n) { return n.toLocaleString('en-US'); }, many = function (n, w) { return big(n) + ' ' + w + (n === 1 ? '' : 's'); };
  var SCALES = [5000, 2000, 1000, 500, 200, 100, 50, 20], PAPER = [2000, 1000, 500, 200, 100, 50, 20], TABS = [['log', 'Log'], ['wells', 'Side by side'], ['curves', 'Curves and scales'], ['checks', 'Problems'], ['heading', 'Heading'], ['numbers', 'Numbers']], MOST = 200, WELLS = 12;
  var files = [], cur = null, tab = 'log', queued = false, paperSize = /^en-(US|CA)$/i.test(root.navigator.language || '') ? 'letter' : 'a4', serial = 0;
  function fresh() { return { scale: 0, top: null, bottom: null, pdf: 0, chosen: false, turn: false, part: false }; } // what the reader has set: for each file, and once for the side by side view
  var view = fresh(), wells = Object.assign(fresh(), { pair: '', left: null, right: null });
  $('app').innerHTML = '<div id="lv-files"></div><div class="dc__stats bv__stats" id="lv-stats"></div><div class="bv__tabs" role="tablist" aria-label="What to look at">' + TABS.map(function (t) { return '<button type="button" role="tab" id="lv-tab-' + t[0] + '" aria-controls="lv-' + t[0] + '" data-tab="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div>' + TABS.map(function (t) { return '<div id="lv-' + t[0] + '" role="tabpanel" aria-labelledby="lv-tab-' + t[0] + '" hidden></div>'; }).join('') +
    '<div class="lv__draw" id="lv-draw"><div class="lv__paper" id="lv-paper" tabindex="0" role="slider" aria-orientation="vertical" aria-label="Reading line in the log" aria-valuemin="1" aria-valuemax="1" aria-valuenow="1" aria-describedby="lv-hint"><div class="lv__space" id="lv-space"><div class="lv__stick" id="lv-stick"><canvas id="lv-canvas" role="img"></canvas><i class="lv__line" id="lv-line" hidden></i><div class="lv__read" id="lv-read" hidden></div></div></div></div><p class="caption" id="lv-hint"></p></div><p class="lv__print">The browser prints this page, not the log. Use the button "The log as PDF" on the page. It gives a log at a true scale.</p>' +
    '<div class="bv__save" id="lv-save"><h3>Take it with you</h3><div class="bv__bar lv__part"><label>What goes into the file<select data-set="part"><option value="">The whole log</option><option value="1">The part you chose</option></select></label></div><p class="caption" id="lv-which"></p><div class="btn-row"><button class="btn btn--primary" type="button" data-do="pdf">The log as PDF</button><button class="btn btn--ghost" type="button" data-do="xlsx">Excel</button><button class="btn btn--ghost" type="button" data-do="csv">CSV</button><button class="btn btn--ghost" type="button" data-do="las">A clean LAS 2.0 file</button><button class="btn btn--ghost" type="button" data-do="png">Picture</button></div><div class="lv__done" id="lv-done" aria-live="polite"></div></div><div id="lv-next"></div>';
  var paper = $('paper'), canvas = $('canvas');
  function done(t, html) { $('done').innerHTML = t ? '<p>' + esc(t) + '</p>' + (html || '') : ''; }
  function say(html) { $('msg').innerHTML = html ? (/^</.test(html) ? html : '<p>' + html + '</p>') : ''; }
  function set() { return cur.sets[cur.at]; }
  function label(f) { var n = f.head.well || f.name; return files.some(function (q) { return q !== f && (q.head.well || q.name) === n; }) ? n + ' (' + f.name + (files.some(function (q) { return q !== f && q.name === f.name; }) ? ', ' + (files.indexOf(f) + 1) : '') + ')' : n; }
  function one(s) { return s.time || s.rowIndex ? 0 : L.metres(s.unit) || (s.as ? L.metres(s.as) : 0); } // metres in one unit of depth, 0 when nobody can know
  function here() { return tab === 'wells' ? wells : view; }

  // ------------------------------------------------------------------ files in and out
  async function open(list) {
    list = [].slice.call(list || []); if (!list.length) return; var bad = [], got = [], again = null; say('Reading ' + (list.length > 1 ? list.length + ' files' : esc(list[0].name)) + '\u2026'); await new Promise(function (r) { setTimeout(r, 20); });
    for (var i = 0; i < Math.min(list.length, 100); i++) {
      var f = list[i], key = f.name + '|' + f.size + '|' + f.lastModified, old = files.concat(got).filter(function (q) { return q.key === key; })[0]; if (old) { again = old; bad.push(f.name + ' is open already.'); continue; }
      try { if (f.size > 4e8) throw new Error('it is larger than 400 MB, which is too much for a browser'); var r = L.letters(await f.arrayBuffer()), g = L.read(r.text, f.name); g.key = key; g.file = f; g.how = r.how; g.sure = r.sure; r = null; got.push(add(g)); } catch (e) { bad.push(f.name + ' could not be opened: ' + (e.code ? e.message : e instanceof RangeError ? 'it is too large for this browser' : /larger/.test(e.message) ? e.message : /read|permission|found/i.test(e.name + e.message) ? 'the browser could not read it. Choose it again' : 'the file is damaged') + '.'); }
      if (i % 5 === 4) { say('Read ' + (i + 1) + ' of ' + list.length + ' files\u2026'); await new Promise(function (r) { setTimeout(r, 0); }); }
    }
    if (list.length > 100) bad.push('Only the first 100 files were read. Open the rest in a second round.'); if (got.length) files = files.filter(function (f) { return !f.guest; }); files = files.concat(got); if (got.length) pick(got[0]); else if (again) pick(again); say(bad.map(function (b) { return '<p class="calc__msg">' + esc(b) + '</p>'; }).join(''));
  }
  function usable(s) { return s.curves.some(function (c) { return c !== s.index && c.type === 'number' && c.n; }) && !(s.index.type === 'text'); }
  function add(f) { f.id = ++serial; f.sets.forEach(function (s) { s.lanes = lanes(s); }); f.at = f.sets.findIndex(function (s) { return s.log && usable(s); }); if (f.at < 0) f.at = Math.max(0, f.sets.findIndex(usable)); f.first = f.at; f.lanes = f.sets[f.at].lanes; f.view = fresh(); return f; }
  function pick(f) { cur = f; view = f.view; if (!view.chosen) view.pdf = paperScale(); $('app').hidden = false; if (tab === 'wells' && files.length < 2) tab = 'log'; mark = null; done(''); draw(); }
  function shut(f) {
    var i = files.indexOf(f), wide = D.activeElement && D.activeElement.dataset.close != null; files.splice(i, 1); if (files.length) { pick(files[Math.min(i, files.length - 1)]); if (wide) box.querySelector('[data-close]').focus(); } else { cur = null; view = fresh(); tab = 'log'; $('app').hidden = true; $('input').focus(); } say('<p>Closed ' + esc(f.head.well || f.name) + '. The file on your computer is as it was.</p>');
  }
  // the same file again with other letters. The scales and tracks that were set stay.
  async function spell(how) {
    var f = cur, g, r; try { r = L.letters(await f.file.arrayBuffer(), how); g = add(L.read(r.text, f.name)); } catch (e) { say('<p class="calc__msg">' + esc(f.name + ' could not be read again: ' + (e.code ? e.message : 'the browser no longer has it. Open it again') + '.') + '</p>'); return; }
    ['key', 'file', 'view', 'at', 'off'].forEach(function (k) { g[k] = f[k]; }); g.how = r.how; g.sure = r.sure; g.sets.forEach(function (s, i) { var a = f.sets[i]; if (!a || a.lanes.length !== s.lanes.length) return; s.as = a.as; s.lanes.forEach(function (l, j) { ['from', 'to', 'log', 'dots', 'track', 'on', 'col'].forEach(function (k) { l[k] = a.lanes[j][k]; }); }); }); g.lanes = g.sets[g.at].lanes; files[files.indexOf(f)] = g; cur = g; view = g.view; draw(); var e = $('letters'); if (e) e.focus();
  }

  // ------------------------------------------------------------------ the part of the log that is drawn
  // high: the higher number stands on top, as with elevations
  function high() { return tab === 'wells' ? !!(pairs().first && pairs().first.s.high) !== wells.turn : !!set().high !== view.turn; }
  function range(lo, hi, v, up) { var a = v.top == null ? up ? hi : lo : v.top, b = v.bottom == null ? up ? lo : hi : v.bottom; if (!(up ? a > b : b > a)) { a = up ? hi : lo; b = up ? lo : hi; if (a === b) b += up ? -1 : 1; } return [a, b]; }
  function span() { var ix = set().index; return range(ix.lo, ix.hi, view, high()); }
  function paperScale() { var s = set(), r = span(), m = Math.abs(r[1] - r[0]) * one(s); return !m ? 0 : m <= 120 ? 200 : m <= 600 ? 500 : m <= 2500 ? 1000 : 2000; }
  function show(x, s, k) { if (s.clock) return s.daily && x < 86400 * 400 ? hourOf(x, s.index.dec) : dayOf(x) + ' ' + hourOf(x, s.index.dec); return String(+(+x).toPrecision(12)); }
  function near(x, s) { return s.clock ? show(x, s) : show(+x.toFixed(Math.max(4, s.index.dec || 0)), s); }
  // a number or a time that somebody typed. lo, hi: 850,125 is a decimal comma when only that lies in the log
  function typed(t, s, lo, hi) {
    t = String(t).trim(); if (s.clock) { var x = L.clock(t, s.monthFirst), a = s.index.lo; if (x < 864e2 * 2 && a > 864e2 * 366) x += Math.floor(a / 86400) * 86400; if (/^\d{1,2}$/.test(t)) return NaN; if (s.daily) while (x < a && x + 86400 <= s.index.hi) x += 86400; return x; } // only an hour: on the first day
    t = t.replace(/\s/g, '').replace(/\u2212/g, '-').replace(/[a-z]+$/i, ''); if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) { var whole = +t.replace(/,/g, ''), point = +t.replace(',', '.'); return lo != null && (whole < lo || whole > hi) && point >= lo && point <= hi ? point : whole; } return t === '' ? NaN : +t.replace(',', '.');
  }
  // the curve that is compared, and the files that have it
  function names() { var all = {}, order = []; files.forEach(function (f) { var once = {}; f.lanes.forEach(function (l) { var m = l.c.m.toUpperCase(); if (once[m]) return; once[m] = 1; if (!all[m]) { all[m] = 0; order.push(m); } all[m]++; }); }); return order.map(function (m) { return [m, all[m]]; }).sort(function (a, b) { return b[1] - a[1]; }); }
  // what the rows go by. Only wells with the same can stand on one axis
  function base(s) { var a = axisName(s); return s.clock ? 'date and time' : s.time ? 'time' + (s.unit ? ' in ' + s.unit : '') : s.rowIndex ? 'row number' : (a === 'Depth' ? 'depth' : a === 'Elevation' ? 'elevation' : s.high ? 'subsea depth with a minus sign' : 'subsea depth') + (one(s) ? '' : s.unit ? ' in ' + s.unit : ' without a unit'); }
  function pairs() {
    var have = files.map(function (f) { var l = f.lanes.filter(function (q) { return q.c.m.toUpperCase() === wells.pair; })[0]; return l ? { f: f, s: f.sets[f.at], l: l, on: false, why: '' } : null; }).filter(Boolean), first = null, n = 0;
    have.forEach(function (h) { if (h.f.off) { h.why = 'off'; return; } if (!first) first = h; if (base(h.s) !== base(first.s)) h.why = 'It goes by ' + base(h.s) + ', the first well by ' + base(first.s) + '.'; else if (n >= WELLS) h.why = 'full'; else { h.on = true; n++; } }); return { have: have, first: first, on: have.filter(function (h) { return h.on; }) };
  }
  var API = /^[AG]?API(U|GR)?$/; // GAPI and API are the same unit of a gamma log
  function wellScene() {
    var p = pairs(), first = p.first, ref, m0, list = [], said = { turned: [], own: [] }, lo, hi, r, shared, up = high(); if (!first) return null; ref = (p.on.filter(function (h) { return !h.l.c.wrong; })[0] || first).l; m0 = L.measure(ref.c.u);
    p.on.forEach(function (h) {
      var c = h.l.c, m = L.measure(c.u), same = L.unit(c.u) === L.unit(ref.c.u) && !!c.u === !!ref.c.u || h.l.kind === 'gamma' && ref.kind === 'gamma' && API.test(L.unit(c.u)) && API.test(L.unit(ref.c.u)), q = c.wrong !== ref.c.wrong && (c.wrong || ref.c.wrong) ? 0 : same ? 1 : m && m0 && m.what === m0.what ? m.one / m0.one : 0, name = label(h.f), l = Object.assign({}, h.l, { k: one(h.s) && one(first.s) ? one(h.s) / one(first.s) : 1, q: q || 1, col: COLS[0], track: 0, u: q ? ref.c.u : c.u, note: '' });
      if (!q) { l.own = true; l.note = c.wrong ? 'unit in doubt, own scale' : (c.u ? 'other unit' : 'no unit') + ', own scale'; said.own.push(name); } else if (q !== 1) { l.note = 'converted from ' + c.u; said.turned.push(name + ' from ' + c.u + ' to ' + ref.c.u); } list.push({ title: name, lanes: [l], h: h });
    });
    shared = list.map(function (t) { return t.lanes[0]; }).filter(function (l) { return !l.own; }); if (shared.length) { r = fit(ref.kind === 'bit' ? 'caliper' : ref.kind, ref.c.u, shared); if (wells.left != null) { r.from = wells.left; } if (wells.right != null) { r.to = wells.right; } if (r.from === r.to || r.log && !(r.from > 0 && r.to > 0)) r = fit(ref.kind, ref.c.u, shared); shared.forEach(function (l) { l.from = r.from; l.to = r.to; l.log = r.log; }); }
    list.forEach(function (t) { var l = t.lanes[0]; if (l.own) { r = fit(l.kind === 'bit' ? 'caliper' : l.kind, l.c.u, [l]); l.from = r.from; l.to = r.to; l.log = r.log; } });
    lo = least(list, function (t) { var l = t.lanes[0]; return l.set.index.lo * l.k; }); hi = most(list, function (t) { var l = t.lanes[0]; return l.set.index.hi * l.k; }); r = range(lo, hi, wells, up);
    return { ts: list, unit: first.s.unit || first.s.as || '', time: first.s.time, clock: !!first.s.clock, axis: axisName(first.s), metres: one(first.s), top: r[0], bottom: r[1], lo: lo, hi: hi, set: first.s, shared: shared[0] || null, said: said, pairs: p };
  }
  // what is on the paper now
  function scene() { if (tab === 'wells') return wellScene(); var s = set(), r = span(); return { ts: tracks(cur.lanes), unit: s.unit || s.as || '', time: s.time, clock: !!s.clock, axis: axisName(s), metres: one(s), top: r[0], bottom: r[1], lo: s.index.lo, hi: s.index.hi, set: s }; }

  // ------------------------------------------------------------------ the parts of the page. A control that somebody uses is never replaced, only its value: so the focus stays where it is.
  function draw() {
    var s = set(), bad = cur.checks.filter(function (c) { return c.bad; }).length, see = cur.checks.length - bad, ix = s.index, ends = s.clock ? [s.clock[s.pace ? Math.max(0, s.pace.first) : 0], s.clock[s.pace ? Math.max(0, s.pace.last) : s.n - 1]] : [card(ix.lo), card(ix.hi)];
    $('files').innerHTML = '<div class="bv__nav lv__files" role="group" aria-label="Open files">' + files.map(function (f, i) { return '<button type="button" class="bv__link"' + (f === cur ? ' aria-current="true"' : '') + ' data-file="' + i + '">' + esc(label(f)) + '</button>'; }).join('') + '</div><button type="button" class="bv__link lv__close" data-close="1">Close ' + esc(label(cur)) + '</button>';
    $('stats').innerHTML = '<p><b' + (s.clock ? ' class="lv__clock"' : '') + '>' + esc(ends[0]) + ' to ' + esc(ends[1]) + '</b>' + (s.time ? 'time' : s.rowIndex ? 'rows' : axisName(s) === 'Depth' ? 'depth' : axisName(s) === 'Elevation' ? 'elevation' : 'subsea depth') + (s.unit && !s.clock ? ', ' + esc(s.unit) : '') + '</p><p><b>' + big(s.n) + '</b>steps' + (s.even && s.step && s.n > 1 ? ' of ' + trim(s.step) + ' ' + esc(s.clock ? 's' : s.unit) : s.n > 1 && !s.rowIndex ? ', not all the same' : '') + '</p><p><b>' + (s.curves.length - 1) + '</b>' + (s.curves.length === 2 ? 'curve' : 'curves') + '</p><p' + (bad ? ' class="is-bad"' : '') + '><b>' + bad + '</b>' + (bad === 1 ? 'problem' : 'problems') + (see ? ', ' + see + ' to look at' : '') + '</p>';
    TABS.forEach(function (t) { var b = $('tab-' + t[0]), on = tab === t[0]; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; $(t[0]).hidden = !on; }); $('tab-wells').hidden = files.length < 2; $('tab-checks').textContent = 'Problems' + (cur.checks.length ? ' (' + cur.checks.length + ')' : ''); $('draw').hidden = tab !== 'log' && tab !== 'wells';
    if (tab === 'log') bar(); else if (tab === 'wells') wellsBar(); else if (tab === 'curves') curvesTab(); else if (tab === 'checks') checksTab(); else if (tab === 'heading') headingTab(); else numbersTab(); sync();
    $('next').innerHTML = cur.example ? '' : '<div class="note bv__next"><h3>More than a few of these?</h3><p>We read a whole folder of old logs, correct names, units and depths by rules that you agree to, and put them in one table with your drill holes. You get a list of every change.</p><p><a class="link-arrow" href="/contact/?service=historic">Tell us what you have</a></p></div>'; later();
  }
  function card(v) { return (+v).toLocaleString('en-US', { maximumFractionDigits: 2 }); }
  function options(list, now) { return list.map(function (q) { return '<option value="' + esc(q[0]) + '"' + (String(q[0]) === String(now) ? ' selected' : '') + '>' + esc(q[1]) + '</option>'; }).join(''); }
  function pickList(name, text, list, now) { return '<label>' + text + '<select data-set="' + name + '">' + options(list, now) + '</select></label>'; }
  function field(name, text) { return '<label>' + text + '<input type="text" inputmode="decimal" autocomplete="off" data-set="' + name + '"></label>'; }
  function controls(q, v) { // the ones that both drawings have
    var u = q.unit && !q.clock ? ' (' + esc(q.unit) + ')' : ''; return pickList('scale', 'On the screen', q.metres ? [[0, 'The whole log']].concat(SCALES.map(function (s) { return [s, 'About 1:' + s]; })) : [[0, 'The whole log'], [2, '2 times larger'], [5, '5 times larger'], [20, '20 times larger'], [100, '100 times larger'], [500, '500 times larger']], v.scale) + field('top', 'From' + u) + field('bottom', 'To' + u) +
      (q.metres ? pickList('pdf', 'Scale of the PDF', [[0, 'All on one page']].concat(PAPER.map(function (s) { return [s, '1:' + s]; })), v.pdf) : '') + pickList('paper', 'Paper', [['a4', 'A4'], ['letter', 'Letter']], paperSize) + (q.time || q.set.rowIndex ? '' : pickList('turn', 'On top', [['', 'Low numbers'], ['1', 'High numbers']], high() ? '1' : ''));
  }
  function bar() {
    var s = set(), q = scene(), tables = cur.sets.map(function (t, i) { return [i, t.name + ', ' + many(t.n, 'row')]; }).filter(function (t) { return usable(cur.sets[t[0]]); });
    $('log').innerHTML = '<div class="bv__bar">' + (tables.length > 1 ? pickList('table', 'Table', tables, cur.at) : '') + (!s.time && !s.rowIndex && !L.metres(s.unit) ? pickList('unit', 'The depth is in', [['', s.unit ? s.unit + ' (unknown)' : 'not given'], ['M', 'metres'], ['FT', 'feet']], s.as || '') : '') + controls(q, view) + '</div><p class="caption" id="lv-barmsg" aria-live="polite"></p>' +
      '<div class="bv__ticks lv__ticks">' + cur.lanes.slice(0, 40).map(function (l, i) { return '<label title="' + esc(l.c.d) + '"><input type="checkbox" data-lane="' + i + '"' + (l.on ? ' checked' : '') + '><span style="--c:' + l.col + '">' + esc(l.c.name) + '</span></label>'; }).join('') + (cur.lanes.length > 40 ? '<button type="button" class="bv__link" data-tab="curves">All ' + cur.lanes.length + ' curves</button>' : '') + '</div>';
  }
  function wellsBar() {
    var list = names(); if (!list.some(function (q) { return q[0] === wells.pair; })) { wells.pair = (list[0] || [''])[0]; wells.left = wells.right = null; } if (!wells.pair) { $('wells').innerHTML = '<p>None of these files has a curve that can be drawn.</p>'; return; } var q = wellScene() || { set: set(), unit: '' };
    $('wells').innerHTML = '<div class="bv__bar">' + pickList('pair', 'Curve', list.slice(0, 300).map(function (t) { return [t[0], t[0] + ', in ' + many(t[1], 'file')]; }), wells.pair) + controls(q, wells) + field('left', 'Scale, left end') + field('right', 'Scale, right end') + '</div><p class="caption" id="lv-barmsg" aria-live="polite"></p><div class="bv__ticks" id="lv-picks" role="group" aria-label="Wells to compare"></div><p class="caption" id="lv-wsay" aria-live="polite"></p>'; picks();
  }
  function picks() { $('picks').innerHTML = pairs().have.map(function (h) { return '<label><input type="checkbox" data-well="' + h.f.id + '"' + (h.f.off ? '' : ' checked') + '><span>' + esc(label(h.f)) + '</span></label>'; }).join(''); }
  // the values of the controls, as they are now
  function sync() {
    var v = here(), q = tab === 'log' || tab === 'wells' ? scene() : null, put = function (n, x) { var e = $(tab).querySelector('[data-set="' + n + '"]'); if (e && e.value !== String(x)) e.value = x; };
    if (q) { put('top', near(q.top, q.set)); put('bottom', near(q.bottom, q.set)); put('pdf', v.pdf); put('scale', v.scale); put('paper', paperSize); if (tab === 'wells' && q.shared) { put('left', trim(q.shared.from)); put('right', trim(q.shared.to)); } }
    if (tab === 'wells' && $('wsay')) $('wsay').textContent = wellWords(q); var a = tab === 'wells' ? wells : view, r = tab === 'wells' ? q && [q.top, q.bottom] : span(), s = tab === 'wells' && q ? q.set : set(), chosen = !!r && (a.top != null || a.bottom != null), e = box.querySelector('[data-set="part"]'), u = tab === 'wells' && q ? q.unit : s.unit; if (!chosen) a.part = false;
    if (r) { var whole = tab === 'wells' ? [q.lo, q.hi] : [s.index.lo, s.index.hi], tail = u && !s.clock ? ' ' + u : ''; e.options[0].text = 'The whole log, ' + near(whole[0], s) + ' to ' + near(whole[1], s) + tail; e.options[1].text = chosen ? 'The part you chose, ' + near(r[0], s) + ' to ' + near(r[1], s) + tail : 'The part you chose (set From and To above the log)'; e.options[1].disabled = !chosen; e.value = a.part ? '1' : ''; }
    $('which').textContent = tab === 'wells' ? 'PDF and picture show the wells side by side. Excel, CSV and LAS hold the file ' + cur.name + '.' : cur.sets.length > 1 ? 'Excel holds all tables of the file. CSV and LAS hold the table ' + set().name + '.' : ''; $('which').hidden = !$('which').textContent;
  }
  function wellWords(q) {
    if (!q) return 'Tick a well to draw it.'; var p = q.pairs, full = p.have.filter(function (h) { return h.why === 'full'; }).length, out = [], left = p.have.filter(function (h) { return !h.on && h.why && h.why !== 'off' && h.why !== 'full'; }), lone = p.on.filter(function (h) { return one(h.s) && one(h.s) !== one(p.first.s); });
    out.push(many(p.have.length, 'file') + (p.have.length === 1 ? ' has ' : ' have ') + wells.pair + ', ' + q.ts.length + (q.ts.length === 1 ? ' is' : ' are') + ' drawn' + (full ? '. There is room for ' + WELLS + ', so untick a well to see another one' : '') + '.'); if (lone.length) out.push('The depth of ' + lone.map(function (h) { return label(h.f) + ' (' + h.s.unit + ')'; }).join(', ') + ' is converted to ' + q.unit + '.');
    if (q.said.turned.length) out.push('Values converted: ' + q.said.turned.join(', ') + '.'); if (q.said.own.length) out.push('On an own scale, because the unit differs or is in doubt: ' + q.said.own.join(', ') + '.'); left.forEach(function (h) { out.push(label(h.f) + ' is not drawn. ' + h.why); }); return out.join(' ');
  }
  // ------------------------------------------------------------------ painting
  var S = null, mark = null; // mark: the row that is read, { i, t: track, key: set with the keyboard }
  function later() { if (queued) return; queued = true; root.requestAnimationFrame(function () { queued = false; paint(); }); }
  function paint() {
    if (!cur || $('draw').hidden) return; var s = scene(), vh = paper.clientHeight, vw = paper.clientWidth; $('line').hidden = $('read').hidden = true; if (!s || !s.ts.length || !vw) { S = null; $('space').style.height = ''; canvas.style.display = 'none'; if (vw) $('hint').textContent = tab === 'wells' ? 'Tick a well above to draw it.' : 'Tick a curve above to draw it.'; return; } canvas.style.display = '';
    var W = Math.max(vw, SIDE + s.ts.length * (vw < 560 ? 118 : 96)), hh = headHeight(s.ts), room = Math.max(60, vh - hh - 2), v = here(), dir = s.bottom < s.top ? -1 : 1, len = Math.abs(s.bottom - s.top), per = room / len; if (v.scale) per = s.metres ? Math.max(per, 3779.5276 / v.scale * s.metres) : per * v.scale;
    var total = Math.round(len * per); $('space').style.width = W + 'px'; $('space').style.height = Math.min(total + hh + 2, 1.5e7) + 'px'; $('stick').style.width = W + 'px'; $('stick').style.height = vh + 'px'; var far = Math.max(0, total + hh + 2 - vh), stretch = total + hh + 2 > 1.5e7 ? far / (1.5e7 - vh) : 1, off = Math.min(far, paper.scrollTop * stretch), dpr = Math.min(3, root.devicePixelRatio || 1);
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(vh * dpr)) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(vh * dpr); canvas.style.width = W + 'px'; canvas.style.height = vh + 'px'; } var g = canvas.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = '#fff'; g.fillRect(0, 0, W, vh); var P = new Screen(g), top = s.top + dir * off / per, h = Math.min(room, total), low = top + dir * h / per; drawBody(P, s.ts, { x: 0.5, y: hh + 0.5, w: W - 1, h: h, top: top, bottom: low, clock: s.clock }); drawHead(P, s.ts, { x: 0.5, y: 0.5, w: W - 1, unit: s.clock ? '' : s.unit, axis: s.axis });
    S = { s: s, hh: hh, per: per, dir: dir, top: top, h: h, W: W, stretch: stretch, far: far }; var beyond = s.ts.some(function (t) { return t.lanes.some(function (l) { return reach(l).n; }); });
    var shown = s.ts.map(function (t) { return (t.title ? t.title + ': ' : '') + t.lanes.map(function (l) { return l.c.name; }).join(', '); }).join('; ') + ', from ' + near(top, s.set) + ' to ' + near(low, s.set) + ' ' + (s.clock ? '' : s.unit); canvas.setAttribute('aria-label', shown); paper.setAttribute('aria-label', 'Reading line. The log shows ' + shown); $('hint').textContent = (far > 2 ? 'Scroll inside the log to move along it. ' : 'Choose a larger scale to look closer. ') + 'Point at it to read the values. Without a mouse: go into the log with the Tab key, then use the arrow keys, Page Up, Page Down, Home and End.' + (beyond ? ' A pale line is the same curve beyond its scale, moved by one track width. A bar at the edge: still farther out.' : '');
    if (mark && mark.key) reading(mark.i, mark.t, null);
  }

  // ------------------------------------------------------------------ reading values
  function value(l, i) { var v = i < 0 ? NaN : l.c.v[i], q = l.q || 1; return v !== v ? 'no value' : q === 1 ? String(v) : String(+(v * q).toPrecision(6)); }
  function depthText(s, d, i) { return i == null ? show(d, s) : rowText(s, i); }
  // the row that is nearest to the depth d, or -1 when the log has nothing there
  function rowAt(l, d) { var s = l.set, i = nearest(s, d / l.k), x = i < 0 ? NaN : s.index.v[i] * l.k; return Math.abs(x - d) > Math.max(apart(s) * l.k, 3 / S.per) * 1.01 ? -1 : i; }
  // shows the line and the box. i: row of the log, t: number of the track that is read, x: where the pointer is, or null
  function reading(i, t, x) {
    var line = $('line'), out = $('read'), ts = S.s.ts, on = ts[t] || ts[0], first = on.lanes[0], s = first.set, d = s.index.v[i] * first.k, y = S.hh + (d - S.top) * S.dir * S.per, rows = []; if (d !== d) return;
    ts.forEach(function (q, j) { q.lanes.forEach(function (l) { var r = l.set === s ? i : rowAt(l, d), there = r < 0 ? NaN : l.set.index.v[r] * l.k; if (rows.length < 14 || q === on) rows.push('<li' + (q === on ? ' class="is-on"' : '') + '><i style="background:' + l.col + '"></i>' + esc(tab === 'wells' ? q.title : l.c.name) + ' <b>' + esc(value(l, r)) + '</b>' + (tab === 'wells' && r >= 0 && Math.abs(there - d) > 1e-9 * Math.abs(d) ? '<small> at ' + esc(l.k === 1 ? depthText(l.set, 0, r) : show(+there.toFixed(4), l.set)) + '</small>' : '') + '</li>'); }); });
    var text = first.k === 1 ? depthText(s, d, i) : show(+d.toFixed(4), s), u = s.clock ? '' : S.s.unit; out.innerHTML = '<b>' + esc(text + (u ? ' ' + u : '')) + '</b><ul>' + rows.join('') + '</ul>'; line.hidden = out.hidden = y < S.hh - 1 || y > S.hh + S.h + 1; if (line.hidden) return; line.style.top = Math.min(S.hh + S.h, Math.max(S.hh, y)) + 'px'; line.style.width = S.W + 'px';
    if (x == null) x = Math.min(paper.scrollLeft + paper.clientWidth - 30, on.x + on.w * 0.5); var ow = out.offsetWidth, oh = out.offsetHeight, left = paper.scrollLeft, vw = paper.clientWidth; out.style.left = Math.max(left + 4, x + 18 + ow > left + vw ? x - ow - 14 : x + 18) + 'px'; out.style.top = Math.max(4, Math.min(paper.clientHeight - oh - 6, y + 12)) + 'px';
    var words = text + (u ? ' ' + u : '') + '. ' + (on.title ? on.title + ': ' : '') + on.lanes.map(function (l) { var w = value(l, i), un = l.u == null ? l.c.u : l.u; return l.c.name + ' ' + w + (w === 'no value' || !un ? '' : ' ' + un); }).join(', '); paper.setAttribute('aria-valuemax', s.n); paper.setAttribute('aria-valuenow', i + 1); paper.setAttribute('aria-valuetext', words);
  }
  function point(ev) {
    if (!S) return; var r = canvas.getBoundingClientRect(), y = ev.clientY - r.top, x = ev.clientX - r.left; if (y < S.hh || y > S.hh + S.h || x < 0 || x > S.W) { mark = null; $('line').hidden = $('read').hidden = true; return; }
    var t = S.s.ts.findIndex(function (q) { return x >= q.x && x < q.x + q.w; }), d = S.top + S.dir * (y - S.hh) / S.per; if (t < 0) t = 0; var i = nearest(S.s.ts[t].lanes[0].set, d / S.s.ts[t].lanes[0].k); if (i < 0) return; mark = { i: i, t: t, key: false }; reading(i, t, x);
  }
  // the next row in the order of the drawing: down the page
  function walk(s, i, by) { var n = s.n, z = s.way ? s.way * S.dir : 1, j = i + by * z; if (s.way) { var a = nearest(s, S.s.top / (mark ? S.s.ts[mark.t].lanes[0].k : 1)), b = nearest(s, S.s.bottom / (mark ? S.s.ts[mark.t].lanes[0].k : 1)); return Math.max(Math.min(a, b), Math.min(Math.max(a, b), j)); } j = Math.max(0, Math.min(n - 1, j)); while (s.index.v[j] !== s.index.v[j] && j > 0 && j < n - 1) j += by > 0 ? 1 : -1; return j; }
  function start(t) { var l = S.s.ts[t].lanes[0]; return { i: nearest(l.set, (S.top + S.dir * Math.min(S.h, 60) / S.per) / l.k), t: t, key: true }; }
  paper.addEventListener('keydown', function (ev) {
    if (!S || ev.ctrlKey || ev.metaKey || ev.altKey) return; var k = ev.key, first = !mark; if (['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End', 'ArrowLeft', 'ArrowRight', 'Escape'].indexOf(k) < 0) return; ev.preventDefault(); if (k === 'Escape') { mark = null; $('line').hidden = $('read').hidden = true; return; } if (!mark || !S.s.ts[mark.t]) mark = start(0); mark.key = true;
    var l = S.s.ts[mark.t].lanes[0], s = l.set, by = ev.shiftKey ? 10 : 1, d;
    if (k === 'ArrowLeft' || k === 'ArrowRight') { var t = Math.max(0, Math.min(S.s.ts.length - 1, mark.t + (k === 'ArrowRight' ? 1 : -1))), q = S.s.ts[t].lanes[0]; if (q.set !== s) mark.i = nearest(q.set, s.index.v[mark.i] * l.k / q.k); mark.t = t; } else if (k === 'Home' || k === 'End') mark.i = nearest(s, (k === 'Home' ? S.s.top : S.s.bottom) / l.k); else if (k === 'PageDown' || k === 'PageUp') { d = s.index.v[mark.i] * l.k + S.dir * (k === 'PageDown' ? 1 : -1) * S.h * 0.85 / S.per; mark.i = nearest(s, Math.max(Math.min(S.s.top, S.s.bottom), Math.min(Math.max(S.s.top, S.s.bottom), d)) / l.k); } else if (!first) mark.i = walk(s, mark.i, k === 'ArrowDown' ? by : -by);
    seek(); paint();
  });
  // scrolls so that the row is on the screen
  function seek() { var q = S.s.ts[mark.t], l = q.lanes[0], y = (l.set.index.v[mark.i] * l.k - S.s.top) * S.dir * S.per, now = paper.scrollTop * S.stretch, want = now; if (y < now + 8) want = y - S.h * 0.3; else if (y > now + S.h - 8) want = y - S.h * 0.7; if (want !== now) paper.scrollTop = Math.max(0, Math.min(S.far, want)) / S.stretch; if (q.x < paper.scrollLeft + SIDE) paper.scrollLeft = q.x - SIDE; else if (q.x + q.w > paper.scrollLeft + paper.clientWidth) paper.scrollLeft = q.x + q.w - paper.clientWidth + 2; }
  paper.addEventListener('focus', function () { if (S && !mark && paper.matches(':focus-visible')) { mark = start(0); reading(mark.i, mark.t, null); } }); paper.addEventListener('blur', function () { if (mark && mark.key) { mark = null; $('line').hidden = $('read').hidden = true; } });

  // ------------------------------------------------------------------ curves and scales
  function beyond(l) { var r = reach(l), n = r.n; return n ? (n / l.c.n < 0.001 ? 'less than 0.1' : +(n / l.c.n * 100).toFixed(1)) + ' % beyond the scale' : ''; }
  function curvesTab() {
    var last = cur.lanes.reduce(function (m, l) { return Math.max(m, l.track); }, 0) + 1, opts = []; for (var k = 1; k <= last; k++) opts.push(k); var s = set(), other = s.curves.filter(function (c) { return c !== s.index && !cur.lanes.some(function (l) { return l.c === c; }); });
    $('curves').innerHTML = '<div class="bv__scroll" tabindex="0" role="region" aria-label="Curves"><table class="bv__table lv__curves"><thead><tr><th>Curve</th><th>What it is</th><th>Values</th><th>Filled</th><th>Track</th><th>Left</th><th>Right</th><th>Log</th><th>Points</th><th>Colour</th></tr></thead><tbody>' + cur.lanes.map(function (l, i) { var n = esc(l.c.name), text = function (p, w) { return '<td><input type="text" inputmode="decimal" autocomplete="off" aria-label="' + w + ' end of the scale of ' + n + '" data-part="' + p + '" data-of="' + i + '" value="' + trim(l[p]) + '"></td>'; }; return '<tr><td><label><input type="checkbox" data-lane="' + i + '"' + (l.on ? ' checked' : '') + '> <b>' + n + '</b></label></td><td>' + esc(l.c.d || '') + (l.c.u ? '<small> ' + esc(l.c.u) + '</small>' : '') + '</td><td class="n">' + trim(l.c.lo) + ' to ' + trim(l.c.hi) + '<small id="lv-out-' + i + '">' + beyond(l) + '</small></td><td class="n">' + (l.c.n === l.c.v.length ? '100' : Math.min(99, Math.floor(l.c.n / l.c.v.length * 100))) + ' %</td><td><select aria-label="Track of ' + n + '" data-part="track" data-of="' + i + '">' + opts.map(function (q) { return '<option' + (q === l.track ? ' selected' : '') + '>' + q + '</option>'; }).join('') + '</select></td>' + text('from', 'Left') + text('to', 'Right') + '<td><input type="checkbox" aria-label="Logarithmic scale for ' + n + '" data-part="log" data-of="' + i + '"' + (l.log ? ' checked' : '') + '></td><td><input type="checkbox" aria-label="Draw ' + n + ' as points" data-part="dots" data-of="' + i + '"' + (l.dots ? ' checked' : '') + '></td><td><input type="color" aria-label="Colour of ' + n + '" data-part="col" data-of="' + i + '" value="' + l.col + '"></td></tr>'; }).join('') + '</tbody></table></div>' + (other.length ? '<p class="caption">Not drawn, because they are empty or hold text: ' + esc(other.map(function (c) { return c.name; }).join(', ')) + '.</p>' : '') + '<p class="caption">Left and Right are the values at the two edges of the track. They may stand the other way round. Values beyond them are drawn as a pale line, moved by one track width, or as a bar at the edge. Each file keeps its own settings.</p><p class="calc__msg" id="lv-cmsg" aria-live="polite"></p>';
  }
  function curveSet(e) {
    var i = +e.dataset.of, l = cur.lanes[i], p = e.dataset.part, msg = $('cmsg'), at = function (n) { return box.querySelector('[data-part="' + n + '"][data-of="' + i + '"]'); }, v; msg.textContent = '';
    if (p === 'track') { l.track = +e.value; l.on = true; box.querySelector('#lv-curves [data-lane="' + i + '"]').checked = true; var last = Math.max.apply(null, cur.lanes.map(function (q) { return q.track; })) + 1; [].forEach.call(box.querySelectorAll('[data-part="track"]'), function (q) { while (q.options.length < last) { var o = D.createElement('option'); o.text = q.options.length + 1; q.add(o); } }); } else if (p === 'col') l.col = e.value; else if (p === 'dots') l.dots = e.checked;
    else if (p === 'log') { if (e.checked && !(l.from > 0 && l.to > 0)) { var r = decades([l], 1); if (!r) { e.checked = false; msg.textContent = l.c.name + ' has no values above zero, so it cannot have a logarithmic scale.'; return; } l.from = r[0]; l.to = r[1]; at('from').value = trim(l.from); at('to').value = trim(l.to); } l.log = e.checked; }
    else { v = typed(e.value, { }); if (v !== v || !isFinite(v) || l.log && v <= 0 || v === (p === 'from' ? l.to : l.from)) { e.value = trim(l[p]); msg.textContent = l.log && v <= 0 ? 'A logarithmic scale needs ends above zero.' : 'That is not a usable end for the scale.'; } else { l[p] = v; e.value = trim(v); } } var o = $('out-' + i); if (o) o.textContent = beyond(l);
  }

  // ------------------------------------------------------------------ problems, heading, numbers
  function checksTab() { var c = cur.checks; $('checks').innerHTML = (c.length ? '<ul class="lv__checks">' + c.filter(function (q) { return q.bad; }).concat(c.filter(function (q) { return !q.bad; })).map(function (q) { return '<li><span class="' + (q.bad ? 'is-bad' : '') + '">' + (q.bad ? 'Problem' : 'Look at this') + '</span> ' + esc(q.text) + '</li>'; }).join('') + '</ul>' : '<p>Nothing found. We compared the heading with the numbers, and looked at the steps, the empty values, the units and the names.</p>') + '<p class="caption">"Problem" is a mistake in the file. "Look at this" can be a mistake or can be right: you decide. This is a check of the file by a program, not of the measurement.' + (cur.sure || !cur.odd.chars ? '' : ' The file does not say which letters it uses. If names look wrong, choose other letters under Heading.') + '</p>'; }
  function headingTab() {
    var rows = function (l) { return l.map(function (h) { return '<tr><th>' + esc(h.m) + '</th><td>' + esc(h.v) + (h.u ? ' ' + esc(h.u) : '') + '</td><td>' + esc(h.d) + (h.of ? ' <small>table ' + esc(h.of) + '</small>' : '') + (h.link ? ' <small>' + esc(h.link) + '</small>' : '') + '</td></tr>'; }).join(''); }, nul = cur.head.nul && cur.head.nul.v, raw = set().raw;
    $('heading').innerHTML = (cur.file && !cur.sure ? '<div class="bv__bar lv__part"><label>Letters in this file<select id="lv-letters" data-set="letters">' + options(L.LETTERS, cur.how) + '</select></label></div><p class="caption">The file does not say which letters it uses, so this is a guess. If a name looks wrong, choose another line.</p>' : '') + '<div class="bv__scroll" tabindex="0" role="region" aria-label="Heading"><table class="bv__table"><thead><tr><th>Name</th><th>Value</th><th>Meaning</th></tr></thead><tbody>' + rows(cur.well) + rows(cur.params) + '</tbody></table></div>' + (cur.other.trim() ? '<details class="bv__more" open><summary><b>Notes in the file</b></summary><p style="white-space:pre-wrap">' + esc(cur.other.trim().slice(0, 20000)) + (cur.other.trim().length > 20000 ? '\u2026 The rest is in the file.' : '') + '</p></details>' : '') +
      (cur.extra.length ? '<p class="caption">Other sections in the file, which are not shown here: ' + esc(cur.extra.map(function (q) { return '~' + q.name + ' (' + many(q.lines, 'line') + ')'; }).join(', ')) + '.</p>' : '') + '<p class="caption">LAS version ' + esc(cur.stated || 'not given') + ', ' + (raw.wrapped ? 'several lines' : 'one line') + ' per step, empty value ' + esc(nul || 'not given') + '.</p>';
  }
  var PER = 100, WIDE = 60;
  function numbersTab() {
    $('numbers').innerHTML = '<div class="bv__bar lv__part">' + (cur.sets.length > 1 ? pickList('sheet', 'Table', cur.sets.map(function (q, i) { return [i, q.name + ', ' + many(q.n, 'row')]; }), view.sheet == null ? cur.at : view.sheet) : '') + field('goto', '<span id="lv-goto"></span>') + '</div><p class="caption" id="lv-nmsg" aria-live="polite"></p><div class="bv__scroll" id="lv-grid" tabindex="0" role="region" aria-label="Numbers"><table class="bv__table"><thead></thead><tbody></tbody></table></div><div class="bv__nav"><button type="button" class="bv__link" data-page="-1">Back</button><span id="lv-rows"></span><button type="button" class="bv__link" data-page="1">Next</button></div><div class="bv__nav" id="lv-colnav"><button type="button" class="bv__link" data-cols="-1">Columns before</button><span id="lv-cols"></span><button type="button" class="bv__link" data-cols="1">More columns</button></div>'; rows();
  }
  function rows(hit) {
    var s = cur.sets[view.sheet == null ? cur.at : view.sheet], last = Math.max(0, Math.ceil(s.n / PER) - 1), page = view.page = Math.max(0, Math.min(view.page || 0, last)), wide = Math.max(0, Math.ceil((s.curves.length - 1) / WIDE) - 1), part = view.cols = Math.max(0, Math.min(view.cols || 0, wide)), cs = [s.curves[0]].concat(s.curves.slice(1 + part * WIDE, 1 + (part + 1) * WIDE)), from = page * PER, out = '', r, dead = function (sel, no) { var b = box.querySelector(sel); if (no) b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled'); };
    for (r = from; r < Math.min(s.n, from + PER); r++) out += '<tr' + (r === hit ? ' class="is-on"' : '') + '>' + cs.map(function (c, i) { var v = i === 0 && s.clock ? s.clock[r] : c.v[r]; return typeof v === 'string' ? '<td>' + esc(v) + '</td>' : '<td class="n">' + (v === v ? v : '') + '</td>'; }).join('') + '</tr>'; var t = $('grid').firstChild; t.tHead.innerHTML = '<tr>' + cs.map(function (c) { return '<th>' + esc(c.name) + (c.u ? '<small>' + esc(c.u) + '</small>' : '') + '</th>'; }).join('') + '</tr>'; t.tBodies[0].innerHTML = out;
    $('goto').textContent = 'Go to ' + (s.time ? 'the time' : s.rowIndex ? 'row' : 'the depth') + (s.unit && !s.clock ? ' (' + s.unit + ')' : ''); $('rows').textContent = 'Rows ' + big(from + 1) + ' to ' + big(Math.min(s.n, from + PER)) + ' of ' + big(s.n); dead('[data-page="-1"]', !page); dead('[data-page="1"]', page >= last); $('colnav').hidden = !wide; $('cols').textContent = 'Columns ' + big(part * WIDE + 2) + ' to ' + big(Math.min(s.curves.length, (part + 1) * WIDE + 1)) + ' of ' + big(s.curves.length); dead('[data-cols="-1"]', !part); dead('[data-cols="1"]', part >= wide);
    if (hit != null) { var tr = t.querySelector('.is-on'), g = $('grid'); if (tr) g.scrollTop = Math.max(0, tr.offsetTop - g.clientHeight / 2); } else if (hit === undefined) $('grid').scrollTop = 0;
  }
  function jump(text) { var s = cur.sets[view.sheet == null ? cur.at : view.sheet], d = typed(text, s, s.index.lo, s.index.hi), i = d === d ? nearest(s, d) : -1, m = $('nmsg'); if (i < 0) { m.textContent = text.trim() ? 'That is not a ' + (s.time ? 'time' : 'depth') + ' we can read.' : ''; return; } view.page = Math.floor(i / PER); rows(i); m.textContent = 'Row ' + big(i + 1) + ', at ' + rowText(s, i) + (s.unit && !s.clock ? ' ' + s.unit : '') + '.'; }

  // ------------------------------------------------------------------ saving
  function part() { return here().part; }
  function base0() { return cur.name.replace(/\.[^.]+$/, '') || 'log'; }
  // the name of a file that we save. With several tables, the name says which one it is
  function stem(all) { return base0() + (!all && cur.at !== cur.first ? '-' + set().name.replace(/[^\w-]+/g, '') : '') + (tab !== 'wells' && part() ? '-part' : ''); }
  // the rows that go into a file: all, or the part between From and To
  function chosen(s) { var out = [], v = s.index.v, a = -Infinity, b = Infinity, r; if (s === set() && tab !== 'wells' && part()) { r = span(); a = Math.min(r[0], r[1]); b = Math.max(r[0], r[1]); } else return null; for (r = 0; r < s.n; r++) if (v[r] >= a && v[r] <= b) out.push(r); return out; }
  function grid(s) { var list = chosen(s), n = list ? list.length : s.n, out = []; for (var j = 0; j < n; j++) { var r = list ? list[j] : j; out.push(s.curves.map(function (c, i) { var v = i === 0 && s.clock ? s.clock[r] : c.v[r]; return typeof v === 'number' && v !== v ? null : v; })); } return { head: s.curves.map(function (c) { return c.name + (c.u ? ' (' + c.u + ')' : ''); }), rows: out }; }
  function partWords() { return tab !== 'wells' && part() ? ' It holds the part that you chose.' : ''; }
  // what is drawn on paper: the whole log, or the part that was chosen
  function sheet(scale) {
    var q = scene(), up, o; if (!q || !q.ts.length) return null; if (!part()) { up = q.top > q.bottom; q.top = up ? q.hi : q.lo; q.bottom = up ? q.lo : q.hi; if (q.top === q.bottom) q.bottom += up ? -1 : 1; } o = { paper: paperSize, scale: scale, top: q.top, bottom: q.bottom, metres: q.metres, unit: q.clock ? '' : q.unit, axis: q.axis, clock: q.clock };
    if (tab === 'wells') { o.title = wells.pair + ' in ' + many(q.ts.length, 'well'); o.facts = q.ts.map(function (t) { return t.title + (t.title.indexOf(t.h.f.name) < 0 ? ' (' + t.h.f.name + ')' : ''); }); o.from = q.ts.length === 1 ? q.ts[0].h.f.name : q.ts.length + ' files'; } return { q: q, o: o };
  }
  function wait() { return new Promise(function (r) { setTimeout(r, 20); }); }
  function pdfName(x) { return (tab === 'wells' ? wells.pair.replace(/[^\w-]+/g, '_') + '-side-by-side' : stem() + '-log') + (x ? '-' + x : '') + '.pdf'; }
  async function pdf(scale, first, tail) {
    var x = sheet(scale); if (!x) return done(tab === 'wells' ? 'Tick at least one well first.' : 'Tick at least one curve first.'); done('Drawing\u2026'); await wait(); var n = plan(cur, x.q.ts, x.o).list.length;
    if (n > MOST && first == null) { // too long for one file: say so, and offer what fits
      var fits = PAPER.concat([5000, 10000, 20000]).filter(function (s, i, a) { return s > scale; }).sort(function (a, b) { return a - b; }).map(function (s) { return [s, plan(cur, x.q.ts, Object.assign({}, x.o, { scale: s })).list.length]; }).filter(function (s) { return s[1] <= MOST; })[0], parts = Math.ceil(n / MOST), list = '';
      if (fits) list += '<button type="button" class="btn btn--primary" data-pdf="' + fits[0] + '">Save it at 1:' + fits[0] + ', ' + many(fits[1], 'page') + '</button>'; if (parts <= 30) for (var i = 0; i < parts; i++) list += '<button type="button" class="btn btn--ghost" data-pdf="' + scale + '" data-first="' + i * MOST + '">Part ' + (i + 1) + ' of ' + parts + ', pages ' + big(i * MOST + 1) + ' to ' + big(Math.min(n, (i + 1) * MOST)) + '</button>';
      return done('At 1:' + scale + ' this log needs ' + many(n, 'page') + '. One PDF holds at most ' + MOST + ' here. Nothing is saved yet.' + (parts <= 30 ? ' Take a smaller scale, or save it in parts:' : ' Take a smaller scale, or choose a part of the log with From and To.'), '<div class="btn-row">' + list + '</div>');
    }
    var ps = pages(cur, x.q.ts, Object.assign({ first: first || 0, most: MOST }, x.o)), lost = ps.some(function (p) { return p.lost; }); G.save(await G.sound(function () { return B.pdf(ps, { title: x.o.title || 'Well log ' + (cur.head.well || cur.name) }); }), pdfName(tail || (first == null ? '' : 'pages-' + (first + 1) + '-' + (first + ps.length))));
    done('Saved ' + (ps.length < n ? 'pages ' + big((first || 0) + 1) + ' to ' + big((first || 0) + ps.length) + ' of ' + big(n) : many(ps.length, 'page')) + (scale && x.o.metres ? ' at 1:' + scale : '') + '.' + (part() ? ' It shows the part that you chose.' : '') + (lost ? ' The PDF has only the letters of Western Europe. Others stand there as a question mark. The picture has them all.' : ''), first == null ? '' : $('done').dataset.keep || '');
  }
  var ACT = {
    pdf: function () { $('done').dataset.keep = ''; return pdf(here().pdf); },
    xlsx: async function () {
      done('Writing\u2026'); await wait(); var no = function (v) { return typeof v === 'number' && !isFinite(v) ? null : v; }, out = cur.sets.map(function (s) { var g = grid(s); return { name: s.name, head: g.head, rows: g.rows }; }), several = cur.sets.length > 1;
      out.push({ name: 'Heading', head: ['Name', 'Unit', 'Value', 'Meaning'], rows: cur.well.concat(cur.params).map(function (h) { return [h.m, h.u, h.v, h.d]; }) }, { name: 'Curves', head: (several ? ['Table'] : []).concat(['Curve', 'Unit', 'Meaning', 'Code', 'Values', 'Lowest', 'Highest']), rows: [].concat.apply([], cur.sets.map(function (s) { return s.curves.map(function (c) { return (several ? [s.name] : []).concat([c.name, c.u, c.d, c.code, c.n, no(c.lo == null ? NaN : c.lo), no(c.hi == null ? NaN : c.hi)]); }); })) }, { name: 'Problems', head: ['Kind', 'What'], rows: cur.checks.map(function (c) { return [c.bad ? 'Problem' : 'Look at this', c.text]; }) });
      if (cur.other.trim()) out.push({ name: 'Notes', head: ['Notes in the file'], rows: cur.other.replace(/\s+$/, '').split('\n').map(function (t) { return [t]; }) }); var w = await G.workbook(out); G.save(w.blob, stem(true) + '.xlsx'); done('Saved ' + stem(true) + '.xlsx.' + (several && partWords() ? ' The table ' + set().name + ' holds the part that you chose, the others are whole.' : partWords()) + (w.split ? ' An Excel sheet holds 1,048,576 rows, so the log goes on in the next sheet.' : '') + (cur.sets.some(function (s) { return s.curves.length > 16384; }) ? ' Excel shows only 16,384 columns. Use CSV for all of them.' : ''));
    },
    csv: async function () { done('Writing\u2026'); await wait(); var g = grid(set()); await G.keep([G.csv(g.head, g.rows)], 'text/csv', stem() + '.csv'); done('Saved ' + many(g.rows.length, 'row') + (cur.sets.length > 1 ? ' of the table ' + set().name : '') + '.' + partWords()); },
    las: async function () {
      done('Writing\u2026'); await wait(); var r = tab !== 'wells' && part() ? span() : null, o = L.write(cur, set(), r ? { from: Math.min(r[0], r[1]), to: Math.max(r[0], r[1]) } : null); if (!o.text) return done('No clean LAS was saved. ' + o.why); await G.keep([o.text], 'text/plain', stem() + '-clean.las');
      done('Saved ' + stem() + '-clean.las with ' + many(o.rows, 'row') + '. ' + (o.changes.length ? 'What is different from the original also stands in the file, under ~Other:' : 'The values, names and units are those of the original.') + (o.changes.length ? '' : ' Keep the original.'), o.changes.length ? '<ul class="lv__diff">' + o.changes.map(function (c) { return '<li>' + esc(c) + '</li>'; }).join('') + '</ul><p>Everything else is as in the original. Keep the original.</p>' : '');
    },
    png: async function () {
      var x = sheet(0); if (!x) return done(tab === 'wells' ? 'Tick at least one well first.' : 'Tick at least one curve first.'); done('Drawing\u2026'); await wait(); x.o.keep = true; var p = pages(cur, x.q.ts, x.o)[0], c = D.createElement('canvas'), k = 3, img = new root.Image(), url = URL.createObjectURL(new Blob([B.svg(p, { size: true })], { type: 'image/svg+xml' })), name = pdfName('').replace(/\.pdf$/, '.png'), words = 'Saved the picture.' + (part() ? ' It shows the part that you chose.' : ''); c.width = p.w * k; c.height = p.h * k;
      img.onload = function () { c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); tryIt(async function () { var b = await G.sound(function () { return new Promise(function (r) { c.toBlob(r, 'image/png'); }); }); if (!b || !b.size) return done('The picture is too large for this browser. Choose a part of the log with From and To, or use the PDF.'); G.save(b, name); done(words); }); }; img.onerror = function () { done('The picture could not be made in this browser. Use the PDF.'); }; img.src = url;
    }
  };
  function tryIt(work) { return Promise.resolve().then(work).catch(function (e) { done(e instanceof RangeError ? 'That is too large for this browser. Choose a part of the log with From and To.' : 'That did not work: ' + e.message); }); }

  // ------------------------------------------------------------------ hands
  function openTab(t) { tab = t; paper.scrollTop = 0; mark = null; done(''); draw(); }
  box.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('button'), d = b && b.dataset; if (!b || b.getAttribute('aria-disabled')) return;
    if (d.tab) { openTab(d.tab); if (b.getAttribute('role') !== 'tab') $('tab-' + tab).focus(); } else if (d.file) { pick(files[+d.file]); paper.scrollTop = 0; box.querySelector('[data-file="' + d.file + '"]').focus(); } else if (d.close) shut(cur); else if (d.page) { view.page = (view.page || 0) + +d.page; rows(); } else if (d.cols) { view.cols = (view.cols || 0) + +d.cols; rows(null); }
    else if (d.do) tryIt(ACT[d.do]); else if (d.pdf) { if (d.first != null) $('done').dataset.keep = '<div class="btn-row">' + b.parentNode.innerHTML + '</div>'; var n = d.first; tryIt(function () { return pdf(+d.pdf, n == null ? null : +n).then(function () { var e = n == null ? box.querySelector('[data-do="pdf"]') : box.querySelector('[data-first="' + n + '"]'); if (e) e.focus(); }); }); }
    else if (b.id === 'lv-example') { var f = files.filter(function (q) { return q.example; })[0]; if (!f) { f = add(L.read(example(), 'made-up-example.las')); f.example = f.sure = true; files.push(f); } f.guest = false; say(''); pick(f); paper.scrollTop = 0; }
  });
  box.querySelector('.bv__tabs').addEventListener('keydown', function (ev) { var l = TABS.map(function (t) { return t[0]; }).filter(function (t) { return !$('tab-' + t).hidden; }), i = l.indexOf(tab), k = { ArrowRight: (i + 1) % l.length, ArrowLeft: (i + l.length - 1) % l.length, Home: 0, End: l.length - 1 }[ev.key]; if (k == null || !cur) return; openTab(l[k]); $('tab-' + tab).focus(); ev.preventDefault(); });
  function barSay(t) { var e = $('barmsg'); if (e) e.textContent = t; }
  // From and To. What cannot be used is put back, and the page says why.
  function limits(e, k) {
    var v = here(), q = scene(); if (!q) return; var x = typed(e.value, q.set, q.lo, q.hi), up = high(), old = v[k]; barSay(''); if (!e.value.trim()) v[k] = null; else if (x !== x) barSay('"' + e.value.trim() + '" is not a ' + (q.time ? 'time' : 'depth') + ' we can read.'); else { v[k] = x; var a = v.top == null ? up ? q.hi : q.lo : v.top, b = v.bottom == null ? up ? q.lo : q.hi : v.bottom; if (!(up ? a > b : b > a)) { v[k] = null; barSay(k === 'top' ? 'From has to stand above To in the drawing, so it is back at the start of the log.' : 'To has to stand below From in the drawing, so it is back at the end of the log.'); } else if (x < q.lo || x > q.hi) barSay('The log goes from ' + near(q.lo, q.set) + ' to ' + near(q.hi, q.set) + (q.unit && !q.clock ? ' ' + q.unit : '') + '. Beyond it the drawing is empty.'); }
    if (v[k] !== old) { v.part = v.top != null || v.bottom != null; if (!v.chosen && v === view) v.pdf = paperScale(); mark = null; } sync(); later();
  }
  box.addEventListener('change', function (ev) {
    var e = ev.target, k = e.dataset.set, v; if (e.id === 'lv-input') { open(e.files); e.value = ''; return; } if (!cur) return; v = here();
    if (k === 'top' || k === 'bottom') limits(e, k); else if (k === 'scale') { var mid = S && S.top + S.dir * S.h / S.per / 2; v.scale = +e.value; paint(); if (S && v.scale && mid != null) paper.scrollTop = Math.max(0, ((mid - S.s.top) * S.dir * S.per - S.h / 2) / S.stretch); later(); } else if (k === 'pdf') { v.pdf = +e.value; v.chosen = true; } else if (k === 'paper') paperSize = e.value;
    else if (k === 'turn') { v.turn = !v.turn; var a = v.top; v.top = v.bottom; v.bottom = a; mark = null; paper.scrollTop = 0; sync(); later(); } else if (k === 'unit') { set().as = e.value; if (!view.chosen) view.pdf = paperScale(); bar(); sync(); box.querySelector('[data-set="unit"]').focus(); later(); } else if (k === 'table') { cur.at = +e.value; cur.lanes = set().lanes; view.top = view.bottom = null; view.part = false; view.scale = 0; view.turn = false; view.sheet = null; if (!view.chosen) view.pdf = paperScale(); mark = null; paper.scrollTop = 0; draw(); box.querySelector('[data-set="table"]').focus(); }
    else if (k === 'pair') { wells.pair = e.value; wells.left = wells.right = null; mark = null; picks(); sync(); later(); } else if (k === 'left' || k === 'right') { var x = typed(e.value, {}), q = wellScene(), c = q && q.shared; if (c) { if (!e.value.trim()) wells[k] = null; else if (x !== x || c.log && x <= 0 || x === (k === 'left' ? c.to : c.from)) barSay(c.log && x <= 0 ? 'A logarithmic scale needs ends above zero.' : 'That is not a usable end for the scale.'); else { barSay(''); wells[k] = x; } } sync(); later(); }
    else if (k === 'sheet') { view.sheet = +e.value; view.page = view.cols = 0; $('nmsg').textContent = ''; rows(); } else if (k === 'goto') jump(e.value); else if (k === 'letters') spell(e.value); else if (k === 'part') { v.part = !!e.value; done(''); }
    if (e.dataset.lane) { cur.lanes[+e.dataset.lane].on = e.checked; later(); } if (e.dataset.well) { files.filter(function (f) { return f.id === +e.dataset.well; })[0].off = !e.checked; mark = null; sync(); later(); } if (e.dataset.part) curveSet(e);
  });
  paper.addEventListener('scroll', later, { passive: true }); paper.addEventListener('pointermove', point); paper.addEventListener('pointerdown', point); paper.addEventListener('pointerleave', function (ev) { if (ev.pointerType !== 'touch') { mark = null; $('line').hidden = $('read').hidden = true; } }); if (root.ResizeObserver) new root.ResizeObserver(later).observe(paper); else root.addEventListener('resize', later);
  var drop = $('drop'); ['dragover', 'dragenter'].forEach(function (t) { box.addEventListener(t, function (ev) { ev.preventDefault(); drop.classList.add('is-over'); }); }); ['dragleave', 'drop'].forEach(function (t) { box.addEventListener(t, function (ev) { ev.preventDefault(); drop.classList.remove('is-over'); }); }); box.addEventListener('drop', function (ev) { open(ev.dataTransfer && ev.dataTransfer.files); }); ['dragover', 'drop'].forEach(function (t) { root.addEventListener(t, function (ev) { ev.preventDefault(); }); });
  // The page opens with the made-up well on it. The first file of the visitor takes its place.
  if (root.location.hash !== '#given') { var guest = add(L.read(example(), 'made-up-example.las')); guest.example = guest.sure = guest.guest = true; files.push(guest); pick(guest); say('<p>This is a made-up well with three mistakes in it. Open your own file to replace it.</p>'); }
  api.open = open; api.state = function () { return { files: files, cur: cur, tab: tab, view: view, wells: wells, S: S, mark: mark }; };
})(typeof window !== 'undefined' ? window : globalThis);
