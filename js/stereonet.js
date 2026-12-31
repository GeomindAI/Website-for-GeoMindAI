/* GeoMind AI: stereonet plotter. Everything runs in the browser; nothing is sent.
   Directions are unit vectors: x east, y north, z up. A pole or a line is an axis, so v and -v are the same thing. */
(function (root) {
  'use strict';
  var RAD = Math.PI / 180, MAX = 5000;
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function flip(v) { return [-v[0], -v[1], -v[2]]; }
  function down(v) { return v[2] > 0 ? flip(v) : v; }
  function turn(a) { a = a % 360; return a < 0 ? a + 360 : a; }

  // ---------- angles and vectors
  function lineVec(trend, plunge) { var t = trend * RAD, p = plunge * RAD; return [Math.cos(p) * Math.sin(t), Math.cos(p) * Math.cos(t), -Math.sin(p)]; }
  function vecLine(v) { v = down(v); return { trend: turn(Math.atan2(v[0], v[1]) / RAD), plunge: Math.atan2(-v[2], Math.hypot(v[0], v[1])) / RAD }; }
  function poleVec(strike, dip) { return lineVec(strike + 270, 90 - dip); }          // right-hand rule: the pole plunges away from the dip direction
  function polePlane(v) { var l = vecLine(v); return { strike: turn(l.trend + 90), dip: 90 - l.plunge, dipdir: turn(l.trend + 180) }; }

  // ---------- projection, circle of radius 1. angle: true for equal angle (Wulff), false for equal area (Schmidt)
  function project(v, angle) { var k = angle ? 1 / (1 - v[2]) : 1 / Math.sqrt(1 - v[2]); return [v[0] * k, v[1] * k]; }
  function unproject(x, y, angle) {
    var q = x * x + y * y; if (angle) return [2 * x / (1 + q), 2 * y / (1 + q), (q - 1) / (1 + q)];
    if (q > 2) return [0, 0, 1]; var s = Math.sqrt(2 - q); return [x * s, y * s, q - 1];
  }
  function greatCircle(pole, angle) {
    var p = polePlane(pole), s = lineVec(p.strike, 0), d = lineVec(p.dipdir, p.dip), out = [];
    for (var a = 0; a <= 180; a += 3) { var c = Math.cos(a * RAD), n = Math.sin(a * RAD); out.push(project([c * s[0] + n * d[0], c * s[1] + n * d[1], Math.min(0, c * s[2] + n * d[2])], angle)); }
    return out;
  }

  // ---------- statistics
  // Eigenvalues and eigenvectors of a symmetric 3 x 3 matrix by Jacobi rotations, largest first.
  function eigen(A) {
    var a = A.map(function (r) { return r.slice(); }), V = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    for (var n = 0; n < 60; n++) {
      var p = 0, q = 1; if (Math.abs(a[0][2]) > Math.abs(a[p][q])) q = 2; if (Math.abs(a[1][2]) > Math.abs(a[p][q])) { p = 1; q = 2; }
      if (Math.abs(a[p][q]) < 1e-15) break;
      var h = (a[q][q] - a[p][p]) / (2 * a[p][q]), t = (h >= 0 ? 1 : -1) / (Math.abs(h) + Math.sqrt(h * h + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c, i, x, y;
      for (i = 0; i < 3; i++) { x = a[i][p]; y = a[i][q]; a[i][p] = c * x - s * y; a[i][q] = s * x + c * y; }
      for (i = 0; i < 3; i++) { x = a[p][i]; y = a[q][i]; a[p][i] = c * x - s * y; a[q][i] = s * x + c * y; }
      for (i = 0; i < 3; i++) { x = V[i][p]; y = V[i][q]; V[i][p] = c * x - s * y; V[i][q] = s * x + c * y; }
    }
    return [0, 1, 2].map(function (k) { return { value: Math.max(0, a[k][k]), vec: [V[0][k], V[1][k], V[2][k]] }; }).sort(function (u, w) { return w.value - u.value; });
  }
  function stats(vecs) {
    var n = vecs.length; if (!n) return null;
    var T = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]; vecs.forEach(function (v) { for (var i = 0; i < 3; i++) for (var j = 0; j < 3; j++) T[i][j] += v[i] * v[j] / n; });
    var e = eigen(T), S = e.map(function (k) { return k.value; }), r = { n: n, S: S, E: e.map(function (k) { return down(k.vec); }), P: S[0] - S[1], G: 2 * (S[1] - S[2]), R: 3 * S[2] };
    r.meanOk = S[0] - S[1] > 1e-6; r.axisOk = n > 1 && S[1] - S[2] > 1e-6;
    // Vector mean and Fisher statistics. Every axis is first pointed the same way as the first eigenvector, so that steep planes do not cancel out.
    var sum = [0, 0, 0]; vecs.forEach(function (v) { var k = dot(v, e[0].vec) < 0 ? -1 : 1; for (var i = 0; i < 3; i++) sum[i] += k * v[i]; });
    r.length = Math.sqrt(dot(sum, sum)); r.mean = down(sum.map(function (q) { return q / r.length; }));
    var left = n - r.length; r.k = n > 2 && left > 1e-9 ? (n - 1) / left : null; r.a95 = null;
    if (r.k !== null) { var c = 1 - left / r.length * (Math.pow(20, 1 / (n - 1)) - 1); if (c >= -1) r.a95 = Math.acos(c) / RAD; }
    r.shape = r.P >= r.G && r.P >= r.R ? 'cluster' : r.G >= r.R ? 'girdle' : 'scatter';
    return r;
  }

  // ---------- density: exponential kernel on the sphere (modified Kamb, Vollmer 1995), f = 2(1 + n / 9) for sigma = 3
  function density(vecs, at) {
    var n = vecs.length, f = 2 * (1 + n / 9), s = 0; for (var i = 0; i < n; i++) s += Math.exp(f * (Math.abs(dot(vecs[i], at)) - 1));
    return { mud: s * f / (n * (1 - Math.exp(-f))), sigma: s * 3 * f / n };                    // times an even spread; count over its standard deviation
  }
  function grid(vecs, angle, unit, N) {
    var g = { N: N, lim: 1.04, z: [], max: 0 }, step = 2 * g.lim / (N - 1);
    for (var j = 0; j < N; j++) for (var i = 0; i < N; i++) {
      var x = -g.lim + i * step, y = -g.lim + j * step, z = density(vecs, unproject(x, y, angle))[unit]; g.z.push(z); if (x * x + y * y <= 1 && z > g.max) g.max = z;
    }
    return g;
  }
  function levels(max, unit) {
    var steps = unit === 'sigma' ? [2, 3, 4, 6, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000] : [1, 2, 3, 5, 10, 20, 50, 100, 200, 500, 1000, 2000], s = steps.filter(function (q) { return max / q < 8; })[0] || max / 7, out = [];
    for (var v = s; v < max; v += s) out.push(v); return out;
  }
  // Closed outlines of the area above a level. The grid gets a low border, so every outline closes.
  function outlines(g, level) {
    var N = g.N, M = N + 2, next = {}, pts = {}, step = 2 * g.lim / (N - 1), low = Math.min(0, level) - 1;
    var z = function (i, j) { return i < 1 || j < 1 || i > N || j > N ? low : g.z[(j - 1) * N + i - 1]; };
    var pos = function (i) { return -g.lim + (Math.min(N, Math.max(1, i)) - 1) * step; };
    function cut(i, j, k) {                                                                    // where the outline crosses an edge that starts at node i, j. k 0: to the right, 1: up
      var id = (j * M + i) * 2 + k; if (!pts[id]) { var a = z(i, j), b = k ? z(i, j + 1) : z(i + 1, j), t = (level - a) / (b - a), x = pos(i), y = pos(j); pts[id] = k ? [x, y + t * (pos(j + 1) - y)] : [x + t * (pos(i + 1) - x), y]; } return id;
    }
    for (var j = 0; j < M - 1; j++) for (var i = 0; i < M - 1; i++) {
      var c = [z(i, j), z(i + 1, j), z(i + 1, j + 1), z(i, j + 1)], up = c.map(function (q) { return q >= level; }), edges = [[i, j, 0], [i + 1, j, 1], [i, j + 1, 0], [i, j, 1]], ins = [], outs = [];
      for (var e = 0; e < 4; e++) if (up[e] !== up[(e + 1) % 4]) (up[e] ? outs : ins).push(e);   // walking round the cell: out of the high area, or into it
      if (!ins.length) continue;
      var E = function (q) { return cut.apply(null, edges[q]); };
      if (ins.length === 1) next[E(outs[0])] = E(ins[0]);
      else { var joined = (c[0] + c[1] + c[2] + c[3]) / 4 >= level; outs.forEach(function (o) { next[E(o)] = E((o + (joined ? 1 : 3)) % 4); }); }
    }
    var loops = []; Object.keys(next).forEach(function (s) { if (next[s] === undefined) return; var loop = [], k = s, m; while (next[k] !== undefined) { loop.push(pts[k]); m = next[k]; next[k] = undefined; k = m; } loops.push(loop); });
    return loops;
  }

  // ---------- reading what was pasted
  var FORMS = { sd: ['strike', 'dip'], dd: ['dip', 'dip direction'], dda: ['dip direction', 'dip'], tp: ['trend', 'plunge'], pt: ['plunge', 'trend'] };
  function number(s, comma) { s = String(s == null ? '' : s).trim().replace(/\s*(\u00b0|deg)$/i, ''); if (comma) s = s.replace(',', '.'); return /^[-+]?(\d+\.?\d*|\.\d+)$/.test(s) ? +s : null; }
  function cells(line, sep) {
    var out = [], c = '', q = false; for (var i = 0; i < line.length; i++) { var h = line[i]; if (h === '"') { if (q && line[i + 1] === '"') { c += '"'; i++; } else q = !q; } else if (h === sep && !q) { out.push(c.trim()); c = ''; } else c += h; } out.push(c.trim()); return out;
  }
  var clean = function (s) { return String(s || '').replace(/[\u0000-\u001f\u007f\ufffe\uffff]/g, ' ').replace(/[\ud800-\udbff](?![\udc00-\udfff])|(^|[^\ud800-\udbff])[\udc00-\udfff]/g, '$1').replace(/\s+/g, ' ').trim().slice(0, 40); };
  // Column headings, when there are any. "azimuth" can be a strike or a dip direction: parse() takes the order chosen on the page and says so.
  function headings(line) {
    var sep = line.indexOf('\t') >= 0 ? '\t' : line.indexOf(';') >= 0 ? ';' : ',', h = cells(line, sep).map(function (s) { return s.toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z]/g, ''); }), m = { sep: sep, count: h.length };
    var find = function (re) { for (var i = 0; i < h.length; i++) if (re.test(h[i])) return i; return -1; };
    m.strike = find(/^strike(rhr|azimuth|az|deg|degrees)?$/); m.dipdir = find(/^(dipdir|dipdirection|dipdirn|dipazimuth|dipaz|dipazi|ddr|dipdirectiondeg|dipdirdeg)$/); m.dip = find(/^(dip|dipangle|truedip|dipdeg|dipdegrees)$/);
    m.trend = find(/^(trend|trenddeg|bearing)$/); m.plunge = find(/^(plunge|plungedeg)$/); m.group = -1; m.azimuth = false;
    var az = find(/^(azimuth|azimut|azi|azm|az)(deg|degrees)?$/); if (az >= 0 && m.plunge >= 0 && m.trend < 0) m.trend = az; else if (az >= 0 && m.dip >= 0 && m.strike < 0 && m.dipdir < 0) { m.strike = az; m.azimuth = true; }
    ['group', 'set', 'type', 'structure', 'structuretype', 'feature', 'domain', 'unit', 'code'].some(function (k) { m.group = h.indexOf(k); return m.group >= 0; });
    m.planes = m.dip >= 0 && (m.strike >= 0 || m.dipdir >= 0); m.lines = m.trend >= 0 && m.plunge >= 0; return m.planes || m.lines ? m : null;
  }
  function check(a, b, names) {   // a, b in the order of names
    var bad = ''; [a, b].forEach(function (v, i) {
      var steep = names[i] === 'dip' || names[i] === 'plunge'; if (bad) return;
      if (v < 0) bad = names[i] + ' ' + v + ' is negative'; else if (v > (steep ? 90 : 360)) bad = names[i] + ' ' + v + ' is above ' + (steep ? 90 : 360);
    }); return bad;
  }
  function make(kind, form, a, b, group, row) {
    var azi = form === 'dd' || form === 'pt' ? b : a, inc = form === 'dd' || form === 'pt' ? a : b, r = { kind: kind, group: clean(group) || (kind === 'plane' ? 'Planes' : 'Lines'), row: row };
    if (kind === 'plane') { r.strike = turn(form === 'sd' ? azi : azi - 90); r.dip = inc; r.dipdir = turn(r.strike + 90); r.v = poleVec(r.strike, inc); } else { r.trend = turn(azi); r.plunge = inc; r.v = lineVec(azi, inc); }
    return r;
  }
  function parse(text, kind, form) {
    var res = { rows: [], bad: [], notes: [], form: form }, lines = String(text).replace(/^\ufeff/, '').split(/\r\n|\r|\n/), first = -1, head = null, over = 0, numbers = 0, clash = 0, swap = 0;
    for (var i = 0; i < lines.length; i++) if (lines[i].trim()) { first = i; break; }
    if (first < 0) return res;
    head = headings(lines[first]); if (head && !(kind === 'plane' ? head.planes : head.lines)) head = null;
    if (head && kind === 'plane' && head.azimuth) {
      if (form !== 'sd') { head.dipdir = head.strike; head.strike = -1; }
      res.notes.push('Your heading says azimuth. It was read as ' + (form === 'sd' ? 'the strike (right-hand rule). If it is the dip direction, every plane is 90 degrees wrong: choose an order with dip direction, or name the column dip direction.' : 'the dip direction. If it is the strike, every plane is 90 degrees wrong: choose strike, dip, or name the column strike.'));
    }
    if (head) res.form = form = kind === 'line' ? 'tp' : head.dipdir >= 0 ? 'dda' : 'sd';
    var names = FORMS[form], D = '([-+]?(?:\\d+(?:[.,]\\d+)?|\\.\\d+))\\s*(?:\\u00b0)?', P = '([-+]?(?:\\d+\\.?\\d*|\\.\\d+))\\s*(?:\\u00b0)?', tail = '(?:(\\s*[\\t;,/|]\\s*|\\s+)(.*))?$', gap = '(?:\\s*[\\t;,/|]\\s*|\\s+)';
    var wide = new RegExp('^\\s*' + D + gap + D + tail), plain = new RegExp('^\\s*' + P + gap + P + tail);
    lines.forEach(function (l, k) {
      if (!l.trim() || (head && k === first)) return; var a, b, g = '', other = null;
      if (head) {
        var c = cells(l, head.sep), dc = head.sep !== ','; if (!c.some(Boolean)) return;
        a = number(c[kind === 'line' ? head.trend : head.dipdir >= 0 ? head.dipdir : head.strike], dc); b = number(c[kind === 'line' ? head.plunge : head.dip], dc); g = head.group >= 0 ? c[head.group] : '';
        if (a === null && b === null && head.planes && head.lines) return;                      // a table with both: this row is the other kind
        if (kind === 'plane' && head.dipdir >= 0 && head.strike >= 0) other = number(c[head.strike], dc);
      } else {
        var t = l.replace(/"/g, ''), m = (/[\t;]/.test(t) || /^\s*\d+,\d+\s+\d+,\d+(\s|$)/.test(t) ? wide : plain).exec(t);
        if (m) { a = number(m[1], true); b = number(m[2], true); g = m[4] || ''; if (m[3] && /[\t;,|]/.test(m[3])) g = g.split(m[3].trim() || '\t')[0]; if (g && number(g) !== null) numbers++; }
        else { if (k === first && !/\d/.test(l)) return; a = b = null; }
      }
      var why = a === null || b === null ? 'two numbers were not found' : check(a, b, names);
      if (why) { if (a !== null && b !== null && !check(b, a, names)) swap++; res.bad.push({ row: k + 1, text: clean(l).slice(0, 30), why: why }); return; }
      if (res.rows.length >= MAX) { over++; return; }
      if (other !== null && b > 0 && Math.abs(turn(a - 90 - other + 180) - 180) > 2) clash++;
      res.rows.push(make(kind, form, a, b, g, k + 1));
    });
    if (swap && swap >= res.rows.length) res.notes.push('Many lines fit only if the two columns are the other way round. Check the order you chose: now it is ' + names.join(', then ') + '.');
    if (numbers && numbers === res.rows.length) res.notes.push('The third column is a number and was read as the name of the group. If your first column is a depth or a sample number, take it out, or add headings such as ' + (kind === 'plane' ? 'strike, dip, group.' : 'trend, plunge, group.'));
    if (clash) res.notes.push(clash + (clash === 1 ? ' row has' : ' rows have') + ' a strike that does not fit the dip direction by the right-hand rule. The dip direction was used.');
    if (over) res.notes.push('Only the first ' + MAX + ' measurements are used. ' + over + ' more were left out.');
    return res;
  }
  function guard(s) { s = String(s); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
  function f1(v) { return (Math.round(v * 10) / 10).toFixed(1); }
  function csvRows(rows) {
    return 'kind,group,strike_rhr,dip,dip_direction,pole_trend,pole_plunge,trend,plunge\r\n' + rows.map(function (r) { var p = vecLine(r.v); return (r.kind === 'plane' ? ['plane', guard(r.group), f1(r.strike), f1(r.dip), f1(r.dipdir), f1(p.trend), f1(p.plunge), '', ''] : ['line', guard(r.group), '', '', '', '', '', f1(r.trend), f1(r.plunge)]).join(','); }).join('\r\n') + '\r\n';
  }
  var api = { lineVec: lineVec, vecLine: vecLine, poleVec: poleVec, polePlane: polePlane, project: project, unproject: unproject, greatCircle: greatCircle, eigen: eigen, stats: stats, density: density, grid: grid, levels: levels, outlines: outlines, parse: parse, headings: headings, guard: guard, csvRows: csvRows, dot: dot, cross: cross };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }

  // ====================================================================== the page
  var box = document.getElementById('sn'); if (!box) return;
  var $ = function (id) { return document.getElementById(id); }, esc = function (s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  var THEME = {
    dark: { back: '#0c1214', ink: '#e8eef0', soft: '#aab6bd', net: '#263238', edge: '#8b9aa3', halo: '#0c1214', low: [22, 48, 60], high: [92, 158, 186], mean: '#f4dea5', axis: '#ff9d84', groups: ['#8fe0bb', '#f2c462', '#c9b3ff', '#f7a5c0', '#ffffff', '#b8e36b', '#ff9d5c', '#9fd3ff'] },
    white: { back: '#ffffff', ink: '#111a1e', soft: '#46545c', net: '#dfe5e8', edge: '#3a474e', halo: '#ffffff', low: [226, 236, 243], high: [104, 150, 184], mean: '#7a5a00', axis: '#b3261e', groups: ['#0b6b45', '#a85b00', '#5b3cc4', '#b01657', '#111a1e', '#4a6b00', '#8a3a00', '#0d5c9c'] }
  };
  function three(v) { return ('00' + Math.round(turn(v)) % 360).slice(-3); }
  function two(v) { return ('0' + Math.round(v)).slice(-2); }
  function planeText(p) { return Math.round(p.dip) === 0 ? 'flat (dip 0)' : three(p.strike) + '/' + two(p.dip); }
  function lineText(l) { return Math.round(l.plunge) === 90 ? 'vertical (plunge 90)' : three(l.trend) + '/' + two(l.plunge); }
  function symbol(shape, x, y, r, fill, stroke, w) {
    var a = ' fill="' + fill + '" stroke="' + stroke + '" stroke-width="' + w + '"', X = x.toFixed(1), Y = y.toFixed(1), n = function (v) { return v.toFixed(1); };
    if (shape === 0) return '<circle cx="' + X + '" cy="' + Y + '" r="' + r + '"' + a + '/>';
    if (shape === 1) return '<rect x="' + n(x - r * 0.9) + '" y="' + n(y - r * 0.9) + '" width="' + n(r * 1.8) + '" height="' + n(r * 1.8) + '"' + a + '/>';
    if (shape === 2) return '<path d="M' + X + ' ' + n(y - r * 1.25) + 'L' + n(x + r * 1.15) + ' ' + n(y + r * 0.85) + 'H' + n(x - r * 1.15) + 'Z"' + a + '/>';
    return '<path d="M' + X + ' ' + n(y - r * 1.35) + 'L' + n(x + r * 1.35) + ' ' + Y + 'L' + X + ' ' + n(y + r * 1.35) + 'L' + n(x - r * 1.35) + ' ' + Y + 'Z"' + a + '/>';
  }
  // Draws at the real width in pixels, so the text is never smaller than 14 px on a phone.
  function draw(S, W, theme) {
    var C = THEME[theme], F = 14, R = W / 2 - 24, cx = W / 2, cy = R + 26, s = '', hits = [], X = function (q) { return cx + q[0] * R; }, Y = function (q) { return cy - q[1] * R; };
    var path = function (pts, shut) { return 'M' + pts.map(function (q) { return X(q).toFixed(1) + ' ' + Y(q).toFixed(1); }).join('L') + (shut ? 'Z' : ''); };
    var arc = function (v, c, w, dash, o) { return '<path d="' + path(greatCircle(v, S.angle)) + '" fill="none" stroke="' + c + '" stroke-width="' + w + '"' + (dash ? ' stroke-dasharray="' + dash + '"' : '') + (o ? ' stroke-opacity="' + o + '"' : '') + '/>'; };
    var legend = [], shade = function (i, n) { var t = n > 1 ? i / (n - 1) : 0.6; return 'rgb(' + C.low.map(function (a, k) { return Math.round(a + t * (C.high[k] - a)); }).join(',') + ')'; };
    if (S.levels.length) S.levels.forEach(function (l, i) { s += '<path fill-rule="evenodd" fill="' + shade(i, S.levels.length) + '" stroke="' + C.edge + '" stroke-opacity=".55" stroke-width=".7" d="' + outlines(S.grid, l).map(function (q) { return path(q, true); }).join('') + '"/>'; });
    if (S.net) {
      var step = W < 420 ? 30 : 10, a, b, d = '', q; for (a = step; a < 180; a += step) if (a !== 90) d += path(greatCircle(poleVec(a < 90 ? 0 : 180, a < 90 ? a : 180 - a), S.angle));
      for (a = step; a < 180; a += step) { q = []; for (b = 0; b <= 180; b += 4) q.push(project([Math.sin(a * RAD) * Math.cos(b * RAD), Math.cos(a * RAD), -Math.sin(a * RAD) * Math.sin(b * RAD)], S.angle)); d += path(q); }
      s += '<path d="' + d + 'M' + cx + ' ' + (cy - R) + 'V' + (cy + R) + '" fill="none" stroke="' + (S.levels.length ? C.edge : C.net) + '" stroke-opacity="' + (S.levels.length ? 0.25 : 1) + '" stroke-width=".8"/>';
    }
    if (S.circles) S.planes.forEach(function (r) { s += arc(r.v, C.groups[S.index[r.group] % 8], 1, '', S.planes.length > 40 ? 0.35 : 0.6); });
    if (S.mean) s += arc(S.pStats.mean, C.mean, 2.4, '9 5');
    if (S.axis) s += arc(S.pStats.E[2], C.axis, 2.4, '2 5');
    s = '<defs><clipPath id="sn-clip"><circle cx="' + cx + '" cy="' + cy + '" r="' + R + '"/></clipPath></defs><g clip-path="url(#sn-clip)">' + s + '</g><circle cx="' + cx + '" cy="' + cy + '" r="' + R + '" fill="none" stroke="' + C.edge + '" stroke-width="1.5"/>';
    for (var t = 0; t < 360; t += 10) { var u = t * RAD, k = t % 90 ? 4 : 8; s += '<path d="M' + (cx + R * Math.sin(u)).toFixed(1) + ' ' + (cy - R * Math.cos(u)).toFixed(1) + 'L' + (cx + (R + k) * Math.sin(u)).toFixed(1) + ' ' + (cy - (R + k) * Math.cos(u)).toFixed(1) + '" stroke="' + C.edge + '"/>'; }
    s += '<text x="' + cx + '" y="14" text-anchor="middle" font-weight="bold" fill="' + C.ink + '">N</text><path d="M' + (cx - 4) + ' ' + cy + 'h8m-4 -4v8" stroke="' + C.soft + '"/>';
    var many = S.shown.length > 400, rad = many ? 2.6 : 4.2;
    S.shown.forEach(function (r) {
      var q = project(r.v, S.angle), i = S.index[r.group], c = C.groups[i % 8], x = X(q), y = Y(q), pole = r.kind === 'plane'; if (pole ? !S.poles : !S.lines) { if (pole && S.circles) hits.push({ r: r, arc: greatCircle(r.v, S.angle) }); return; }
      s += pole ? symbol(i % 4, x, y, rad, c, C.halo, 1) : symbol(i % 4, x, y, rad, C.halo, c, 2); hits.push({ r: r, x: x, y: y, arc: pole && S.circles ? greatCircle(r.v, S.angle) : null });
    });
    var seen = {}; S.shown.forEach(function (r) { var pole = r.kind === 'plane', id = r.kind + r.group; if (seen[id]) { seen[id].n++; return; } seen[id] = { n: 1, i: S.index[r.group], pole: pole, name: r.group }; });
    var slim = W < 300, most = slim ? 14 : 22, cut = function (n) { return n.length > most ? n.slice(0, most - 1) + '\u2026' : n; };
    Object.keys(seen).slice(0, 14).forEach(function (id) { var g = seen[id], c = C.groups[g.i % 8], on = g.pole ? S.poles : S.lines; if (!on && !(g.pole && S.circles)) return; legend.push({ t: cut(g.name) + (g.pole ? (on ? ', poles ' : ', planes ') : ', lines ') + '(' + g.n + ')', d: function (x, y) { return on ? symbol(g.i % 4, x + 9, y, 4.6, g.pole ? c : C.halo, g.pole ? C.halo : c, g.pole ? 1 : 2) : '<path d="M' + x + ' ' + y + 'h18" stroke="' + c + '" stroke-width="2"/>'; } }); });
    if (Object.keys(seen).length > 14) legend.push({ t: 'and more groups', d: function () { return ''; } });
    if (S.mean) { var m = project(S.pStats.mean, S.angle), star = function (x, y) { return '<path d="M' + (x - 8) + ' ' + y + 'h16m-8 -8v16" stroke="' + C.halo + '" stroke-width="6"/><path d="M' + (x - 8) + ' ' + y + 'h16m-8 -8v16" stroke="' + C.mean + '" stroke-width="3"/>'; }; s += star(X(m), Y(m)); legend.push({ t: 'Mean plane ' + planeText(polePlane(S.pStats.mean)) + (slim ? '' : ' and its pole'), d: function (x, y) { return star(x + 9, y); } }); }
    if (S.axis) { var ax = project(S.pStats.E[2], S.angle), ring = function (x, y) { return '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="8" fill="' + C.halo + '" stroke="' + C.axis + '" stroke-width="3"/><circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="2.4" fill="' + C.axis + '"/>'; }; s += ring(X(ax), Y(ax)); legend.push({ t: 'Fold axis ' + lineText(vecLine(S.pStats.E[2])) + (slim ? ' (best fit)' : ' and best-fit circle'), d: function (x, y) { return ring(x + 9, y); } }); }
    var y0 = cy + R + 34, x0 = 4, wide = function (t) { return t.length * F * 0.54 + 44; };
    legend.forEach(function (g) { var w = wide(g.t); if (x0 > 4 && x0 + w > W) { x0 = 4; y0 += 25; } s += g.d(x0, y0) + '<text x="' + (x0 + 26) + '" y="' + (y0 + 5) + '" fill="' + C.ink + '">' + esc(g.t) + '</text>'; x0 += w; });
    if (S.levels.length) {
      y0 += 32; s += '<text x="4" y="' + y0 + '" fill="' + C.ink + '">' + (S.unit === 'mud' ? 'Density, times an even spread' : 'Density, Kamb, in SD') + '</text>'; y0 += 9; var bw = Math.min(48, (W - 8) / S.levels.length);
      S.levels.forEach(function (l, i) { s += '<rect x="' + (4 + i * bw).toFixed(1) + '" y="' + y0 + '" width="' + bw.toFixed(1) + '" height="13" fill="' + shade(i, S.levels.length) + '" stroke="' + C.edge + '" stroke-width=".6"/><text x="' + (4 + i * bw).toFixed(1) + '" y="' + (y0 + 29) + '" fill="' + C.soft + '">' + +l.toPrecision(3) + '</text>'; }); y0 += 30;
    }
    y0 += 27; ['Equal ' + (S.angle ? 'angle' : 'area') + (slim ? '' : S.angle ? ' (Wulff)' : ' (Schmidt)') + ', lower hemisphere'].forEach(function (l) { s += '<text x="4" y="' + y0 + '" fill="' + C.soft + '">' + l + '</text>'; }); var H = Math.ceil(y0 + 12);
    return { svg: '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" font-family="Arial, Helvetica, sans-serif" font-size="' + F + '" role="img" aria-label="' + esc('Stereonet with ' + S.planes.length + ' planes and ' + S.linesAll.length + ' lines. The numbers are in the text below.') + '"><rect width="' + W + '" height="' + H + '" fill="' + C.back + '"/>' + s + '</svg>', H: H, hits: hits, cx: cx, cy: cy, R: R, W: W, X: X, Y: Y, C: C };
  }

  var D = null, state = null, fileNote = '', timer = 0;
  function put(parent, tag, text, cls) { var e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; parent.appendChild(e); return e; }
  function on(id) { return $(id).checked; }
  function size() { return Math.max(230, Math.min(620, Math.floor($('sn-plot').clientWidth) || 320)); }
  function paint() {
    D = draw(state, size(), $('sn-theme').value); var doc = new DOMParser().parseFromString(D.svg, 'image/svg+xml'), plot = $('sn-plot'); plot.textContent = ''; plot.appendChild(document.importNode(doc.documentElement, true));
  }
  var TIP = 'Point at a symbol, or tap it, to see the measurement.';
  function report(name, st, plane) {
    var out = $('sn-out'), g = put(out, 'div', null, 'calc__res'), mean = plane ? polePlane(st.mean) : vecLine(st.mean), L = put(g, 'p', null, 'calc__line');
    put(L, 'b', name + ': ' + st.n); if (st.n === 1) { put(g, 'p', 'One measurement. Statistics start at two.'); return; }
    var say = function (label, text) { var p = put(g, 'p'); put(p, 'b', label + ' ').style.color = 'var(--text)'; p.appendChild(document.createTextNode(text)); };
    if (!st.meanOk) say('Mean:', 'not defined. Two directions are equally strong.');
    else if (plane) say('Mean plane:', planeText(mean) + ' (strike/dip), dip direction ' + (Math.round(mean.dip) === 0 ? 'none' : three(mean.dipdir)) + '. Mean pole ' + lineText(vecLine(st.mean)) + ' (trend/plunge).'); else say('Mean line:', lineText(mean) + ' (trend/plunge).');
    if (st.meanOk && st.n > 2) say('Fisher:', st.k === null ? 'all the measurements are the same, so there is no spread to measure.' : 'k ' + (st.k >= 100 ? st.k.toFixed(0) : st.k.toFixed(1)) + ', 95% cone ' + (st.a95 === null ? 'not defined (too scattered)' : st.a95.toFixed(1) + ' degrees') + ', mean length ' + (st.length / st.n).toFixed(3) + '.' + (st.shape === 'cluster' ? '' : ' Use with care: these numbers are made for one cluster, and this is not one.'));
    if (!st.axisOk) say(plane ? 'Fold axis:' : 'Best-fit plane:', 'not defined. The directions are all the same.');
    else if (plane) say(st.n === 2 ? 'Line where the two planes meet:' : 'Best-fit fold axis:', lineText(vecLine(st.E[2])) + ' (trend/plunge).' + (st.shape === 'girdle' || st.n === 2 ? '' : ' Weak: the poles do not form a clear belt.'));
    else say('Best-fit plane through the lines:', planeText(polePlane(st.E[2])) + ' (strike/dip).' + (st.shape === 'girdle' || st.n === 2 ? '' : ' Weak: the lines do not form a clear belt.'));
    var w = put(g, 'div', null, 'table-wrap'), t = put(w, 'table', null, 'table table--fit calc__table'), h = put(put(t, 'thead'), 'tr'), b = put(t, 'tbody'); w.style.marginTop = '.8rem';
    ['Axis', 'Eigenvalue', 'Direction'].forEach(function (q) { put(h, 'th', q); });
    st.S.forEach(function (v, i) { var r = put(b, 'tr'); put(r, 'th', 'S' + (i + 1)); put(r, 'td', v.toFixed(3), 'num'); var tied = st.S.some(function (q, j) { return j !== i && Math.abs(q - v) < 1e-6; }); put(r, 'td', tied ? 'not fixed' : lineText(vecLine(st.E[i])), 'num'); });
    say('Shape:', 'point ' + st.P.toFixed(2) + ', girdle ' + st.G.toFixed(2) + ', random ' + st.R.toFixed(2) + '. ' + (st.shape === 'cluster' ? 'Closest to one cluster.' : st.shape === 'girdle' ? 'Closest to a belt (girdle)' + (plane ? ', as in a fold.' : '.') : 'No strong pattern. There may be several sets: look at one group at a time.') + (st.n < 20 ? ' Only ' + st.n + ' measurements, so this is a first look.' : ''));
  }
  function run() {
    var out = $('sn-out'), P = parse($('sn-planes').value, 'plane', $('sn-pform').value), L = parse($('sn-lines').value, 'line', $('sn-lform').value), all = P.rows.concat(L.rows); out.textContent = '';
    if (P.form !== $('sn-pform').value && P.rows.length) { $('sn-pform').value = P.form; } if (L.form !== $('sn-lform').value && L.rows.length) $('sn-lform').value = L.form;
    if (fileNote) put(out, 'p', fileNote, 'calc__msg');
    [['Planes', P], ['Lines', L]].forEach(function (q) {
      if (q[1].bad.length) put(out, 'p', q[0] + ', left out: ' + q[1].bad.slice(0, 5).map(function (b) { return 'line ' + b.row + ' (' + b.text + '), ' + b.why; }).join('; ') + (q[1].bad.length > 5 ? '; and ' + (q[1].bad.length - 5) + ' more' : '') + '.', 'calc__msg');
      q[1].notes.forEach(function (n) { put(out, 'p', q[0] + ': ' + n, 'calc__msg'); });
    });
    var names = []; all.forEach(function (r) { if (names.indexOf(r.group) < 0 && names.length < 500) names.push(r.group); });
    var sel = $('sn-group'), was = sel.selectedIndex > 0 ? sel.options[sel.selectedIndex].textContent : null; sel.textContent = ''; put(sel, 'option', 'All groups').value = ''; names.forEach(function (n, i) { put(sel, 'option', n).value = String(i + 1); if (n === was) sel.selectedIndex = i + 1; });
    var only = sel.selectedIndex > 0 ? names[sel.selectedIndex - 1] : null, shown = all.filter(function (r) { return only === null || r.group === only; }), planes = shown.filter(function (r) { return r.kind === 'plane'; }), lines = shown.filter(function (r) { return r.kind === 'line'; }), index = {}; names.forEach(function (n, i) { index[n] = i; });
    var V = function (a) { return a.map(function (r) { return r.v; }); }, pS = stats(V(planes)), lS = stats(V(lines)), src = $('sn-cont').value === 'poles' ? planes : $('sn-cont').value === 'lines' ? lines : [], angle = $('sn-proj').value === 'angle', unit = $('sn-unit').value;
    state = { shown: shown, planes: planes, linesAll: lines, index: index, angle: angle, unit: unit, net: on('sn-c-net'), circles: on('sn-c-gc') && planes.length <= 600, poles: on('sn-c-poles'), lines: on('sn-c-lines'), mean: on('sn-c-mean') && pS && pS.n > 1 && pS.meanOk, axis: on('sn-c-axis') && pS && pS.axisOk, pStats: pS, lStats: lS, levels: [] };
    if (src.length > 2) { state.grid = grid(V(src), angle, unit, 91); state.levels = levels(state.grid.max, unit); }
    if (!all.length) put(out, 'p', 'Paste at least one plane or one line, for example 120, 45.', 'calc__msg');
    if (on('sn-c-gc') && planes.length > 600) put(out, 'p', 'More than 600 planes: great circles are not drawn, because they would hide everything. Poles are.', 'calc__msg');
    if ($('sn-cont').value !== 'none' && src.length < 3 && all.length) put(out, 'p', 'No contours: they need at least three ' + ($('sn-cont').value === 'poles' ? 'planes.' + (lines.length > 2 ? ' For your lines, set "Contours of" to Lines.' : '') : 'lines.'), 'calc__msg');
    paint(); $('sn-tip').textContent = TIP; $('sn-save').hidden = !shown.length;
    if (pS) report('Planes', pS, true); if (lS) report('Lines', lS, false);
  }
  function later() { clearTimeout(timer); timer = setTimeout(run, 160); }

  // ---------- hover and tap
  function look(e) {
    if (!D) return; var b = $('sn-plot').firstChild.getBoundingClientRect(), k = D.W / b.width, x = (e.clientX - b.left) * k, y = (e.clientY - b.top) * k, best = null, far = e.pointerType === 'mouse' || e.type === 'pointermove' ? 11 : 20, old = document.getElementById('sn-mark');
    D.hits.forEach(function (h) { if (h.x === undefined) return; var d = Math.hypot(h.x - x, h.y - y); if (d < far) { far = d; best = h; } });
    if (!best) { far = 6; D.hits.forEach(function (h) { if (h.arc) h.arc.forEach(function (q, i) { if (!i) return; var p = h.arc[i - 1], ax = D.X(p), ay = D.Y(p), bx = D.X(q), by = D.Y(q), l = (bx - ax) * (bx - ax) + (by - ay) * (by - ay), t = l ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / l)) : 0, d = Math.hypot(ax + t * (bx - ax) - x, ay + t * (by - ay) - y); if (d < far) { far = d; best = h; } }); }); }
    if (old) old.remove();
    if (best) {
      var r = best.r, g = document.createElementNS('http://www.w3.org/2000/svg', 'g'), mk = function (n, a) { var q = document.createElementNS('http://www.w3.org/2000/svg', n); Object.keys(a).forEach(function (i) { q.setAttribute(i, a[i]); }); g.appendChild(q); }; g.id = 'sn-mark'; g.setAttribute('pointer-events', 'none');
      if (r.kind === 'plane') mk('path', { d: 'M' + greatCircle(r.v, state.angle).map(function (q) { return D.X(q).toFixed(1) + ' ' + D.Y(q).toFixed(1); }).join('L'), fill: 'none', stroke: D.C.ink, 'stroke-width': 2.5 }); if (best.x !== undefined) mk('circle', { cx: best.x, cy: best.y, r: 9, fill: 'none', stroke: D.C.ink, 'stroke-width': 2 }); $('sn-plot').firstChild.appendChild(g);
      var p = vecLine(r.v), n = function (v) { return +v.toFixed(1); };
      $('sn-tip').textContent = r.group + ', line ' + r.row + ' of your list. ' + (r.kind === 'plane' ? 'Strike ' + n(r.strike) + ', dip ' + n(r.dip) + ', dip direction ' + n(r.dipdir) + '. Pole: trend ' + n(p.trend) + ', plunge ' + n(p.plunge) + '.' : 'Trend ' + n(r.trend) + ', plunge ' + n(r.plunge) + '.');
    } else { var u = (x - D.cx) / D.R, v = (D.cy - y) / D.R; if (u * u + v * v <= 1) { var c = vecLine(unproject(u, v, state.angle)); $('sn-tip').textContent = 'Here: trend ' + three(c.trend) + ', plunge ' + two(c.plunge) + '. ' + TIP; } else $('sn-tip').textContent = TIP; }
  }
  $('sn-plot').addEventListener('pointermove', function (e) { if (e.pointerType === 'mouse') look(e); }); $('sn-plot').addEventListener('click', look);

  // ---------- files
  function fill(text, name) {
    var first = String(text).replace(/^\ufeff/, '').split(/\r\n|\r|\n/).filter(function (l) { return l.trim(); })[0] || '', h = headings(first), P, L, bad = 0;
    var list = function (rows, f) { return rows.map(function (r) { var d = r.group === (r.kind === 'plane' ? 'Planes' : 'Lines') ? '' : ', ' + r.group.replace(/,/g, ' '); return f(r) + d; }).join('\n'); }, n = function (v) { return +v.toFixed(2); };
    if (h) {
      P = h.planes ? parse(text, 'plane', h.azimuth ? $('sn-pform').value : 'sd') : { rows: [], bad: [], notes: [] }; L = h.lines ? parse(text, 'line', 'tp') : { rows: [], bad: [], notes: [] }; bad = P.bad.length + L.bad.length;
      if (!P.rows.length && !L.rows.length) { fileNote = name + ': the headings were found, but no row has two good numbers under them.'; return; }
      $('sn-pform').value = 'sd'; $('sn-lform').value = 'tp'; $('sn-planes').value = list(P.rows, function (r) { return n(r.strike) + ', ' + n(r.dip); }); $('sn-lines').value = list(L.rows, function (r) { return n(r.trend) + ', ' + n(r.plunge); });
      fileNote = name + ': ' + P.rows.length + (P.rows.length === 1 ? ' plane and ' : ' planes and ') + L.rows.length + (L.rows.length === 1 ? ' line' : ' lines') + ' read from the headings.' + (h.planes ? ' Planes are shown as strike and dip by the right-hand rule.' : '') + (bad ? ' ' + bad + (bad === 1 ? ' row was' : ' rows were') + ' left out: ' + P.bad.concat(L.bad).slice(0, 3).map(function (b) { return 'row ' + b.row + ', ' + b.why; }).join('; ') + '.' : '') + (P.notes.concat(L.notes).length ? ' ' + P.notes.concat(L.notes).join(' ') : '');
    } else if (parse(text, 'plane', $('sn-pform').value).rows.length) { $('sn-planes').value = text.replace(/^\ufeff/, ''); $('sn-lines').value = ''; fileNote = name + ': no known headings, so the first two columns were read as ' + FORMS[$('sn-pform').value].join(' and ') + ' of planes. For lines, use the headings trend and plunge.'; }
    else fileNote = name + ' could not be read. Give the columns these headings: strike and dip, or dip direction and dip, or trend and plunge.';
  }
  $('sn-file').addEventListener('change', function () {
    var f = this.files[0], input = this; if (!f) return; var name = clean(f.name);
    if (/\.(xlsx?|xlsm|ods|pdf|docx?|zip)$/i.test(f.name)) { fileNote = name + ' is not a text file. In Excel choose Save As, CSV, then open that. Or copy the cells and paste them.'; run(); input.value = ''; return; }
    if (f.size > 5e6) { fileNote = name + ' is larger than 5 MB. Cut it down to the columns you need.'; run(); input.value = ''; return; }
    f.arrayBuffer().then(function (b) { var u = new Uint8Array(b), t = new TextDecoder(u[0] === 255 && u[1] === 254 ? 'utf-16le' : 'utf-8').decode(b); if (t.indexOf('\ufffd') >= 0) t = new TextDecoder('windows-1252').decode(b); fill(t, name); $('sn-next').hidden = false; run(); }, function () { fileNote = name + ' could not be opened.'; run(); }); input.value = '';
  });
  function save(blob, name) { var u = URL.createObjectURL(blob), a = document.createElement('a'); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 5000); }
  function big() { return draw(state, 620, $('sn-theme').value); }
  $('sn-svg').addEventListener('click', function () { save(new Blob([big().svg], { type: 'image/svg+xml' }), 'stereonet.svg'); });
  $('sn-png').addEventListener('click', function () {
    var d = big(), k = 3, img = new Image(), u = URL.createObjectURL(new Blob([d.svg.replace('width="' + d.W + '" height="' + d.H + '"', 'width="' + d.W * k + '" height="' + d.H * k + '"')], { type: 'image/svg+xml' }));
    img.onload = function () { var c = document.createElement('canvas'); c.width = d.W * k; c.height = d.H * k; c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(u); c.toBlob(function (b) { save(b, 'stereonet.png'); }, 'image/png'); }; img.src = u;
  });
  $('sn-csv').addEventListener('click', function () { save(new Blob(['\ufeff' + csvRows(state.shown)], { type: 'text/csv' }), 'stereonet-measurements.csv'); });
  $('sn-scsv').addEventListener('click', function () {
    var rows = [['set', 'result', 'value', 'trend_or_strike', 'plunge_or_dip']]; [['planes', state.pStats, true], ['lines', state.lStats, false]].forEach(function (q) {
      var st = q[1]; if (!st) return; var add = function (n, v, a, b) { rows.push([q[0], n, v, a, b]); }, ln = function (n, v, vec) { var l = vecLine(vec); add(n, v, f1(l.trend), f1(l.plunge)); }; add('count', st.n, '', ''); if (st.n < 2) return;
      if (st.meanOk) { if (q[2]) { var p = polePlane(st.mean); add('mean plane (strike and dip)', '', f1(p.strike), f1(p.dip)); } ln(q[2] ? 'mean pole' : 'mean line', '', st.mean); } add('mean resultant length', (st.length / st.n).toFixed(4), '', ''); if (st.k !== null) add('Fisher k', st.k.toFixed(2), '', ''); if (st.a95 !== null) add('95% cone (degrees)', st.a95.toFixed(2), '', '');
      st.S.forEach(function (v, i) { ln('eigenvalue S' + (i + 1), v.toFixed(4), st.E[i]); }); if (st.axisOk) { if (q[2]) ln('fold axis', '', st.E[2]); else { var b = polePlane(st.E[2]); add('best-fit plane (strike and dip)', '', f1(b.strike), f1(b.dip)); } } add('point index P', st.P.toFixed(4), '', ''); add('girdle index G', st.G.toFixed(4), '', ''); add('random index R', st.R.toFixed(4), '', '');
    }); save(new Blob(['\ufeff' + rows.map(function (r) { return r.join(','); }).join('\r\n') + '\r\n'], { type: 'text/csv' }), 'stereonet-statistics.csv');
  });
  $('sn-clear').addEventListener('click', function () { fileNote = ''; $('sn-planes').value = ''; $('sn-lines').value = ''; run(); $('sn-planes').focus(); });
  box.addEventListener('input', function (e) { if (e.target.tagName === 'TEXTAREA') { fileNote = ''; $('sn-next').hidden = false; later(); } }); box.addEventListener('change', function (e) { if (e.target.type !== 'file' && e.target.tagName !== 'TEXTAREA') run(); });
  var width = 0; window.addEventListener('resize', function () { if (state && size() !== width) { width = size(); paint(); } });
  run(); width = size();
})(this);
