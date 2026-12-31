/* GeoMind AI: ternary, AFM and TAS diagrams from a table. Everything runs in the browser; nothing is sent. */
(function (root) {
  'use strict';

  // ------------------------------------------------------------------ published boundaries
  // TAS: corner points as printed in figure 20b of Gillespie and Styles (1999), BGS Rock Classification Scheme volume 1, RR 99-06, after Le Bas et al. (1986).
  // The foot of the dacite-rhyolite line (77, 0) is from the table of K. Hollocher, Union College, for the same paper; the printed line runs to it.
  // Two lines run off the printed figure. They are continued straight here: (57.6, 11.7) to (52.5, 14) and (57.6, 11.7) to (61, 13.5).
  var FAR1 = [52.5 - 5.1 * 10, 14 + 2.3 * 10], T_TOP = [69, 13.5 + 8 * 1.8 / 3.4];
  var TAS = [
    { c: 'Pc', n: 'Picrobasalt', l: ['Picro-', 'basalt'], at: [43.4, 0.85], p: [[41, -1], [41, 3], [45, 3], [45, -1]] },
    { c: 'B', n: 'Basalt', l: ['Basalt'], at: [48.5, 2.2], p: [[45, -1], [45, 5], [52, 5], [52, -1]] },
    { c: 'O1', n: 'Basaltic andesite', l: ['Basaltic', 'andesite'], at: [54.5, 2.4], p: [[52, -1], [52, 5], [57, 5.9], [57, -1]] },
    { c: 'O2', n: 'Andesite', l: ['Andesite'], at: [60, 2.2], p: [[57, -1], [57, 5.9], [63, 7], [63, -1]] },
    { c: 'O3', n: 'Dacite', l: ['Dacite'], at: [67.4, 3.6], p: [[63, -1], [63, 7], [69, 8], [77, 0], [77, -1]] },
    { c: 'R', n: 'Rhyolite', l: ['Rhyolite'], at: [74.4, 9.2], p: [[77, -1], [77, 0], [69, 8], [69, 200], [200, 200], [200, -1]] },
    { c: 'S1', n: 'Trachybasalt', l: ['Trachy-', 'basalt'], at: [48.9, 5.95], p: [[45, 5], [49.4, 7.3], [52, 5]] },
    { c: 'S2', n: 'Basaltic trachyandesite', l: ['Basaltic', 'trachy-', 'andesite'], at: [52.9, 7], p: [[52, 5], [49.4, 7.3], [53, 9.3], [57, 5.9]] },
    { c: 'S3', n: 'Trachyandesite', l: ['Trachy-', 'andesite'], at: [57.7, 8.6], p: [[57, 5.9], [53, 9.3], [57.6, 11.7], [63, 7]] },
    { c: 'T', n: 'Trachyte or trachydacite', l: ['Trachyte or', 'trachydacite'], at: [64.6, 11], p: [[63, 7], [57.6, 11.7], [61, 13.5], T_TOP, [69, 8]] },
    { c: 'U1', n: 'Tephrite or basanite', l: ['Tephrite or', 'basanite'], at: [44.6, 6.5], p: [[41, 3], [41, 7], [45, 9.4], [49.4, 7.3], [45, 5], [45, 3]] },
    { c: 'U2', n: 'Phonotephrite', l: ['Phono-', 'tephrite'], at: [49, 9.4], p: [[49.4, 7.3], [45, 9.4], [48.4, 11.5], [53, 9.3]] },
    { c: 'U3', n: 'Tephriphonolite', l: ['Tephri-', 'phonolite'], at: [52.9, 11.65], p: [[53, 9.3], [48.4, 11.5], [52.5, 14], [57.6, 11.7]] },
    { c: 'Ph', n: 'Phonolite', l: ['Phonolite'], at: [57.4, 14.2], p: [[57.6, 11.7], [52.5, 14], FAR1, [FAR1[0], 200], [69, 200], T_TOP, [61, 13.5]] },
    { c: 'F', n: 'Foidite', l: ['Foidite'], at: [42.6, 11.6], p: [[-1, 3], [41, 3], [41, 7], [45, 9.4], [48.4, 11.5], [52.5, 14], FAR1, [-1, 200]] }
  ];
  var TAS_LINES = [[[41, 0], [41, 3]], [[45, 0], [45, 5]], [[41, 3], [45, 3]], [[52, 0], [52, 5]], [[57, 0], [57, 5.9]], [[63, 0], [63, 7]], [[45, 5], [52, 5], [57, 5.9], [63, 7], [69, 8], [77, 0]],
    [[45, 5], [49.4, 7.3], [53, 9.3], [57.6, 11.7]], [[45, 9.4], [48.4, 11.5], [52.5, 14]], [[52, 5], [49.4, 7.3], [45, 9.4]], [[57, 5.9], [53, 9.3], [48.4, 11.5]], [[63, 7], [57.6, 11.7], [52.5, 14]]];
  // Alkaline above, subalkaline below. ib: Irvine and Baragar (1971), figure 3, points tabulated by K. Hollocher. mk: Macdonald and Katsura (1964), from the equation in El-Hinnawi (2016): 0.3721 SiO2 - 14.535, for SiO2 41.75 to 52.5.
  var SERIES = {
    ib: { n: 'Irvine and Baragar 1971', p: [[39, 0], [40, 0.4783], [45, 2.7477], [50, 4.6913], [55, 6.4253], [60, 8.036], [65, 9.6096], [67, 10.2479]] },
    mk: { n: 'Macdonald and Katsura 1964', p: [[41.75, 0.3721 * 41.75 - 14.535], [52.5, 0.3721 * 52.5 - 14.535]] }
  };
  // AFM: tholeiitic above, calc-alkaline below. Irvine and Baragar (1971), figure 2, points tabulated by K. Hollocher, as [A, F, M].
  var AFM = [[60, 35, 5], [55, 37.917, 7.083], [50, 40.834, 9.166], [45, 43.751, 11.249], [40, 46.668, 13.332], [35, 49.585, 15.415], [30, 52.5, 17.5], [26.4, 54.1, 19.5], [23, 54.5, 22.5], [20.5, 53.5, 26], [19.1, 51, 29.9], [18.11, 46.89, 35], [17.14, 42.76, 40.1], [16.17, 38.63, 45.2], [15.2, 34.5, 50.3]];
  var FE = 2 * 71.844 / 159.688;   // Fe2O3 to FeO, by weight

  // ------------------------------------------------------------------ calculations
  function inside(x, y, p) {
    for (var i = 0, j = p.length - 1, r = false; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < (p[j][0] - p[i][0]) * (y - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) r = !r;
    return r;
  }
  // A point exactly on a line goes to the field with more silica or less alkali, so each point has one answer.
  function field(si, alk) {
    if (!(si >= 0 && si <= 100 && alk >= 0 && alk <= 100)) return null;
    for (var i = 0; i < TAS.length; i++) if (inside(si + 1e-7, alk - 1e-7, TAS[i].p)) return TAS[i];
    return null;   // SiO2 below 41 with less than 3% alkalis has no name on this diagram
  }
  function near(si, alk) {
    var own = field(si, alk), out = [];
    [[-0.5, 0], [0.5, 0], [0, -0.2], [0, 0.2], [-0.5, -0.2], [0.5, -0.2], [-0.5, 0.2], [0.5, 0.2]].forEach(function (d) { var f = field(si + d[0], Math.max(0, alk + d[1])); if (f && f !== own && out.indexOf(f) < 0) out.push(f); });
    return out;
  }
  function variety(code, na, k) { var v = { S1: ['Hawaiite', 'Potassic trachybasalt'], S2: ['Mugearite', 'Shoshonite'], S3: ['Benmoreite', 'Latite'] }[code]; return v ? v[na - 2 >= k ? 0 : 1] : ''; }
  function along(p, x) { for (var i = 1; i < p.length; i++) if (x >= p[i - 1][0] && x <= p[i][0]) return p[i - 1][1] + (x - p[i - 1][0]) / (p[i][0] - p[i - 1][0]) * (p[i][1] - p[i - 1][1]); return null; }
  function series(si, alk, which) { var y = along(SERIES[which].p, si); return y === null ? '' : alk > y ? 'alkaline' : 'subalkaline'; }
  function share3(a, b, c) { var s = a + b + c; return s > 0 && a >= 0 && b >= 0 && c >= 0 && isFinite(s) ? [a / s * 100, b / s * 100, c / s * 100] : null; }
  // Position across the triangle: 0 at the A corner, 100 at the M corner. The published line has one height for each position.
  function afmSide(q) { var y = along(AFM.map(function (r) { return [r[2] + r[1] / 2, r[1]]; }), q[2] + q[1] / 2); return y === null ? '' : q[1] > y ? 'tholeiitic' : 'calc-alkaline'; }

  // ------------------------------------------------------------------ reading a table
  function split(text) {
    text = String(text).replace(/^\uFEFF/, ''); var head = text.split(/\r?\n/).slice(0, 12).join('\n'), n = function (c) { return head.split(c).length - 1; }, d = n('\t') ? '\t' : n(';') >= Math.max(1, n(',') / 4) && n(';') > 1 ? ';' : ',';
    var rows = [], row = [], cell = '', q = false, i, c;
    for (i = 0; i < text.length; i++) {
      c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
      else if (c === '"' && !cell.trim()) { q = true; cell = ''; }
      else if (c === d) { row.push(cell.trim()); cell = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell.trim()); rows.push(row); row = []; cell = ''; }
      else cell += c;
    }
    row.push(cell.trim()); rows.push(row);
    return { rows: rows.filter(function (r) { return r.some(Boolean); }), d: d, open: q };
  }
  var OX = { sio2: 'SiO2', tio2: 'TiO2', al2o3: 'Al2O3', fe2o3: 'Fe2O3', feo: 'FeO', mno: 'MnO', mgo: 'MgO', cao: 'CaO', na2o: 'Na2O', k2o: 'K2O', p2o5: 'P2O5', cr2o3: 'Cr2O3', loi: 'LOI', h2o: 'H2O', 'h2o+': 'H2O+', 'h2o-': 'H2O-', co2: 'CO2',
    fe2o3t: 'Fe2O3T', 'fe2o3*': 'Fe2O3T', fe2o3tot: 'Fe2O3T', fe2o3total: 'Fe2O3T', tfe2o3: 'Fe2O3T', totalfe2o3: 'Fe2O3T', feot: 'FeOT', 'feo*': 'FeOT', feotot: 'FeOT', feototal: 'FeOT', tfeo: 'FeOT', totalfeo: 'FeOT' };
  function oxide(h) {
    var s = String(h).replace(/[\u2080-\u2089]/g, function (c) { return c.charCodeAt(0) - 0x2080; }).toLowerCase(); if (/pp[mbt]/.test(s)) return '';
    s = s.replace(/wt\.?\s*%?|weight|percent|pct|%|xrf|wdxrf|icp-?(aes|oes|ms)?/g, '').replace(/[^a-z0-9*+-]/g, '').replace(/^-+/, ''); if (!/^h2o/.test(s)) s = s.replace(/-+$/, '');
    return OX.hasOwnProperty(s) ? OX[s] : '';
  }
  function number(s, comma) {
    s = String(s == null ? '' : s).trim(); if (!s) return { no: 'empty' };
    var low = /^(<|\u2264)/.test(s), t = s.replace(/^(<|\u2264)=?\s*/, '').replace(/\u2212/g, '-').replace(/\s*(%|ppm|ppb)$/i, '');
    if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t) && !comma) t = t.replace(/,/g, ''); else if (/^-?\d*,\d+$/.test(t)) t = t.replace(',', '.');
    if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(t) || !isFinite(+t)) return { no: 'not a number' };
    return +t < 0 ? { no: 'below zero' } : { v: low ? +t / 2 : +t, low: low };
  }
  function table(text) {
    var s = split(text), rows = s.rows, notes = [], k, i;
    if (!rows.length) return { error: 'Paste a table, or open a CSV file.' };
    if (s.open) return { error: 'A quotation mark (") is opened and never closed, so the columns cannot be told apart.' };
    if (rows.length < 2) return { error: 'One line is not enough. The first line must hold the column names, and each line below it one sample.' };
    var count = function (r) { var seen = {}; r.forEach(function (c) { var o = oxide(c); if (o) seen[o] = 1; }); return Object.keys(seen).length; };
    // Papers often print one sample per column. Such a table has the oxides down the first column.
    var down = count(rows.map(function (r) { return r[0] || ''; })), across = Math.max.apply(null, rows.slice(0, 20).map(count));
    if (down >= 3 && across < 3) {
      var w = Math.max.apply(null, rows.map(function (r) { return r.length; })), t = []; for (i = 0; i < w; i++) t.push(rows.map(function (r) { return r[i] || ''; }));
      rows = t; notes.push('Your table has one sample per column. It was turned round.');
    }
    var h = 0, best = -1; rows.slice(0, 20).forEach(function (r, j) { var c = count(r); if (c > best) { best = c; h = j; } });
    if (best < 1) { h = 0; for (i = 0; i < Math.min(20, rows.length); i++) if (rows[i].filter(Boolean).length > 1) { h = i; break; } }
    if (h) notes.push(h === 1 ? 'The line above the column names was left out.' : 'The ' + h + ' lines above the column names were left out.');
    var body = rows.slice(h + 1), names = rows[h].slice(), wide = Math.max.apply(null, [names.length].concat(body.map(function (r) { return r.length; })));
    for (k = 0; k < wide; k++) names[k] = names[k] || 'Column ' + (k + 1);
    if (!body.length) return { error: 'There is no sample below the column names.' };
    if (names.filter(function (c) { return !number(c).no; }).length > names.length / 2) return { error: 'The first line looks like numbers. It must hold the column names, for example Sample, SiO2, Na2O, K2O.' };
    var cells = [].concat.apply([], body.slice(0, 2000)), comma = cells.some(function (c) { return /^[<\u2264]?\s*-?(0?,\d+|0\d*,\d+|\d+,\d{1,2}|\d+,\d{4,})$/.test(c); });
    if (!comma && cells.some(function (c) { return /^[1-9]\d{0,2},\d{3}$/.test(c); })) notes.push('Numbers such as 1,234 were read as 1234.');
    if (comma) notes.push('The comma was read as the decimal sign.');
    // A line of units under the names holds no number at all.
    if (body.length > 1 && body[0].every(function (c) { return number(c, comma).no; }) && body[0].some(function (c) { return /%|pp[mb]|wt|pct/i.test(c); })) { body.shift(); notes.push('The line with the units was left out.'); }
    if (body.length > 10000) { notes.push('The table has ' + body.length + ' samples. Only the first 10,000 are used.'); body = body.slice(0, 10000); }
    var col = {}, twice = []; names.forEach(function (c, j) { var o = oxide(c); if (!o) return; if (o in col) { if (twice.indexOf(o) < 0) twice.push(o); } else col[o] = j; });
    if (twice.length) notes.push('More than one column is named ' + twice.join(' and ') + '. The first one is used.');
    var numeric = names.map(function (_, j) { return body.some(function (r) { return !number(r[j], comma).no; }); });
    var pick = function (re) { for (var j = 0; j < names.length; j++) if (re.test(names[j].trim()) && !oxide(names[j])) return j; return -1; };
    var sample = pick(/^(sample|smp|specimen)([\s_-]*(id|no|number|name|#))?\.?$/i); if (sample < 0) sample = pick(/sample|^id$|^no\.?$|^name$|analysis|^hole/i); if (sample < 0 && !oxide(names[0]) && !numeric[0]) sample = 0;
    var group = pick(/^(group|unit|map[\s_]*unit|suite|series|litho\w*|rock[\s_]*(type|name|unit|group)?|rock\s*1|type|formation|class)$/i); if (group === sample) group = -1;
    return { names: names, rows: body, comma: comma, col: col, numeric: numeric, sample: sample, group: group, notes: notes };
  }

  var MAIN = ['Al2O3', 'MgO', 'CaO'], SMALL = ['TiO2', 'MnO', 'P2O5', 'Cr2O3'];
  // Iron in one row: as it was reported, and all as FeO. A column for total iron wins over single ones, so iron is never counted twice.
  function iron(t, r) {
    var g = function (o) { return o in t.col ? number(r[t.col[o]], t.comma) : { no: 'empty' }; }, a = g('Fe2O3T'), b = g('FeOT'), c, d;
    if (!a.no) return { v: a.v, feo: a.v * FE, low: a.low }; if (!b.no) return { v: b.v, feo: b.v, low: b.low };
    c = g('Fe2O3'); d = g('FeO'); if (c.no && d.no) return { no: c.no === 'empty' ? d.no : c.no };
    if (!c.no && !d.no && d.v > 0.5 && Math.abs(d.v - c.v * FE) <= 0.012 * d.v) return { v: c.v, feo: c.v * FE, twice: true };
    return { v: (c.v || 0) + (d.v || 0), feo: (c.v || 0) * FE + (d.v || 0), low: c.low || d.low };
  }
  function hasIron(t) { return ['Fe2O3T', 'FeOT', 'Fe2O3', 'FeO'].some(function (o) { return o in t.col; }); }
  function label(t, r, i, col) { return (col >= 0 && r[col]) || 'Row ' + (i + 1); }
  var COARSE = /granit|granodior|tonalit|gabbro|diorit|syenit|monzon|norit|intrus|pluton|anorthos|peridot/i;

  // o: { si, na, k: column numbers; norm: 'dry' or 'raw'; iron: 'as' or 'feo'; line: 'ib', 'mk' or ''; sample, group }
  function runTas(t, o) {
    var out = [], left = [], low = 0, twice = 0, coarse = 0;
    if (o.si < 0 || o.na < 0 || o.k < 0) return { error: 'Choose the columns for SiO2, Na2O and K2O. No column with numbers was found for ' + [['SiO2', o.si], ['Na2O', o.na], ['K2O', o.k]].filter(function (q) { return q[1] < 0; }).map(function (q) { return q[0]; }).join(' or ') + '.' };
    if (o.si === o.na || o.si === o.k || o.na === o.k) return { error: 'The same column is chosen twice. SiO2, Na2O and K2O need one column each.' };
    if (o.norm === 'dry') {
      var miss = MAIN.filter(function (m) { return !(m in t.col); }); if (!hasIron(t)) miss.push('iron (Fe2O3 or FeO)');
      if (miss.length) return { error: 'To recalculate to 100% without water, the table must hold the full analysis. Not found: ' + miss.join(', ') + '. Add the columns, or choose "Use the numbers as they are" if they are already recalculated.' };
    }
    t.rows.forEach(function (r, i) {
      var name = label(t, r, i, o.sample), a = number(r[o.si], t.comma), b = number(r[o.na], t.comma), c = number(r[o.k], t.comma), bad = a.no ? 'SiO2 is ' + a.no : b.no ? 'Na2O is ' + b.no : c.no ? 'K2O is ' + c.no : '';
      if (bad) { left.push({ s: name, why: bad }); return; }
      var si = a.v, na = b.v, k = c.v, sum = null, notes = [], g = function (x) { return x in t.col ? number(r[t.col[x]], t.comma) : { no: 'empty' }; }, mg = g('MgO'), ti = g('TiO2'), loi = g('LOI'), half = a.low || b.low || c.low, f = 1;
      if (o.norm === 'dry') {
        var fe = iron(t, r), gone = MAIN.filter(function (m) { return g(m).no; }); if (fe.no) gone.push('iron');
        if (gone.length) { left.push({ s: name, why: gone.join(', ') + ' missing, so 100% cannot be worked out' }); return; }
        if (fe.twice) twice++;
        sum = si + na + k + (o.iron === 'feo' ? fe.feo : fe.v); half = half || fe.low;
        MAIN.concat(SMALL).forEach(function (m) { var q = g(m); if (!q.no) { sum += q.v; half = half || q.low; } });
        if (sum < 50 || sum > 110) { left.push({ s: name, why: 'the oxides add up to ' + sum.toFixed(1) + '%' }); return; }
        f = 100 / sum; var vol = (loi.v || 0) || (g('H2O').v || 0) + (g('H2O+').v || 0) + (g('H2O-').v || 0) + (g('CO2').v || 0), tot = sum + vol;
        if (tot < 95 || tot > 102) notes.push('total of the analysis is ' + tot.toFixed(1) + '%');
      }
      si *= f; na *= f; k *= f; var alk = na + k;
      if (si > 100 || alk > 100 || si + alk > 100.5) { left.push({ s: name, why: 'SiO2, Na2O and K2O add up to more than 100%' }); return; }
      if (si < 20) { left.push({ s: name, why: 'SiO2 is only ' + si.toFixed(1) + '%' }); return; }
      if (half) low++;
      if (!loi.no && loi.v > 2) notes.push('LOI ' + loi.v.toFixed(1) + '%: may be altered');
      if (!mg.no) { var m = mg.v * f; if ((si < 52 && alk < 3 && m > 12) || (si >= 52 && m > 8 && !ti.no && ti.v * f < 0.5)) notes.push('MgO ' + m.toFixed(1) + '%: check the high-magnesium rocks first'); }
      var fl = field(si, alk), gr = o.group >= 0 ? r[o.group] || 'No group' : ''; if (COARSE.test(gr) || COARSE.test(name)) coarse++;
      out.push({ s: name, g: gr, x: si, y: alk, na: na, k: k, code: fl ? fl.c : '', field: fl ? fl.n : 'No field here', variety: fl ? variety(fl.c, na, k) : '', near: near(si, alk).map(function (q) { return q.n; }).join(' / '), series: o.line ? series(si, alk, o.line) : '', sum: sum, notes: notes.join('; ') });
    });
    return { pts: out, left: left, low: low, twice: twice, coarse: coarse };
  }
  function runAfm(t, o) {
    var need = ['Na2O', 'K2O', 'MgO'].filter(function (m) { return !(m in t.col); }), out = [], left = [], low = 0, twice = 0; if (!hasIron(t)) need.push('iron (FeO or Fe2O3)');
    if (need.length) return { error: 'The AFM diagram needs Na2O, K2O, MgO and iron. Not found: ' + need.join(', ') + '.' };
    t.rows.forEach(function (r, i) {
      var name = label(t, r, i, o.sample), v = ['Na2O', 'K2O', 'MgO'].map(function (m) { return number(r[t.col[m]], t.comma); }), fe = iron(t, r), bad = v[0].no ? 'Na2O is ' + v[0].no : v[1].no ? 'K2O is ' + v[1].no : v[2].no ? 'MgO is ' + v[2].no : fe.no ? 'iron is ' + fe.no : '';
      var q = bad ? null : share3(v[0].v + v[1].v, fe.feo, v[2].v); if (!q) { left.push({ s: name, why: bad || 'all values are zero' }); return; }
      if (v[0].low || v[1].low || v[2].low || fe.low) low++; if (fe.twice) twice++;
      out.push({ s: name, g: o.group >= 0 ? r[o.group] || 'No group' : '', q: [q[1], q[0], q[2]], side: afmSide(q), notes: '' });
    });
    return { pts: out, left: left, low: low, twice: twice };
  }
  // o: { cols: [top, left, right], mult: [..] }
  function runTernary(t, o) {
    var out = [], left = [], low = 0; if (o.cols.some(function (c) { return c < 0; })) return { error: 'Choose three columns with numbers.' };
    if (o.cols[0] === o.cols[1] || o.cols[0] === o.cols[2] || o.cols[1] === o.cols[2]) return { error: 'The same column is chosen twice. Each corner needs its own column.' };
    if (o.mult.some(function (m) { return !(m > 0) || !isFinite(m); })) return { error: 'Each multiplier must be a number above zero. Type 1 for no change.' };
    t.rows.forEach(function (r, i) {
      var name = label(t, r, i, o.sample), v = o.cols.map(function (c) { return number(r[c], t.comma); }), bad = '', q = null; v.forEach(function (x, j) { if (x.no && !bad) bad = t.names[o.cols[j]] + ' is ' + x.no; });
      if (!bad) q = share3(v[0].v * o.mult[0], v[1].v * o.mult[1], v[2].v * o.mult[2]);
      if (!q) { left.push({ s: name, why: bad || 'all three values are zero' }); return; }
      if (v.some(function (x) { return x.low; })) low++;
      out.push({ s: name, g: o.group >= 0 ? r[o.group] || 'No group' : '', q: q, notes: '' });
    });
    return { pts: out, left: left, low: low };
  }
  // A cell that starts like a formula would run in Excel, so text gets an apostrophe in front.
  function csv(rows) { return '\uFEFF' + rows.map(function (r) { return r.map(function (c) { if (typeof c === 'number') return isFinite(c) ? String(+c.toFixed(3)) : ''; c = String(c == null ? '' : c); if (/^\s*[=+\-@]/.test(c) || /^[\t\r]/.test(c)) c = "'" + c; return /[",\r\n;]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c; }).join(','); }).join('\r\n') + '\r\n'; }

  // ------------------------------------------------------------------ drawing: a tree of [name, attributes, children or text]
  // Colours for the dark page and for white paper, each checked for the common kinds of colour blindness. Every group has its own shape as well.
  var THEME = {
    dark: { bg: '#0c1214', ink: '#e8eef0', soft: '#aab6bd', line: '#7d8b93', grid: '#263238', pub: '#f4dea5', col: ['#306bb4', '#d83b1e', '#09885d', '#b869f2', '#c49428', '#751eff'], other: '#8a969d' },
    light: { bg: '#ffffff', ink: '#14191b', soft: '#4a555b', line: '#5d6a72', grid: '#dfe4e7', pub: '#7a5a00', col: ['#209ccf', '#923c00', '#26845c', '#8600be', '#ad9011', '#816bff'], other: '#7b868c' }
  };
  function shape(k, x, y, r) {
    var a = r * 1.25, P = [null, [[-0.9, -0.9], [0.9, -0.9], [0.9, 0.9], [-0.9, 0.9]], [[0, -1.1], [1.05, 0.8], [-1.05, 0.8]], [[0, -1.2], [1.05, 0], [0, 1.2], [-1.05, 0]], [[0, 1.1], [1.05, -0.8], [-1.05, -0.8]], [[-0.4, -1.1], [0.4, -1.1], [0.4, -0.4], [1.1, -0.4], [1.1, 0.4], [0.4, 0.4], [0.4, 1.1], [-0.4, 1.1], [-0.4, 0.4], [-1.1, 0.4], [-1.1, -0.4], [-0.4, -0.4]]][k];
    return P ? 'M' + P.map(function (q) { return (x + q[0] * a).toFixed(1) + ' ' + (y + q[1] * a).toFixed(1); }).join('L') + 'Z' : 'M' + (x - a).toFixed(1) + ' ' + y.toFixed(1) + 'a' + a + ' ' + a + ' 0 1 0 ' + 2 * a + ' 0a' + a + ' ' + a + ' 0 1 0 ' + -2 * a + ' 0Z';
  }
  function groups(pts) {
    var names = [], n = {}; pts.forEach(function (p) { if (!(('$' + p.g) in n)) { n['$' + p.g] = 0; names.push(p.g); } n['$' + p.g]++; });
    var keep = names.length > 12 ? names.slice(0, 11) : names, out = keep.map(function (g, i) { return { g: g, n: n['$' + g], c: i % 6, s: (i + Math.floor(i / 6) * 2) % 6 }; });
    if (names.length > 12) out.push({ g: 'Other groups (' + (names.length - 11) + ')', n: pts.length - out.reduce(function (s, q) { return s + q.n; }, 0), c: -1, s: 0, rest: true });
    return out;
  }
  function wide(s, f) { var w = 0; for (var i = 0; i < s.length; i++) w += /[A-Z0-9%+mwMW]/.test(s[i]) ? 0.68 : /[ilj.,;:'|()\s-]/.test(s[i]) ? 0.32 : s.charCodeAt(i) > 0x2e80 ? 1 : 0.56; return w * f; }
  function cut(s, f, max) { if (wide(s, f) <= max) return s; while (s.length > 1 && wide(s + '\u2026', f) > max) s = s.slice(0, -1); return s + '\u2026'; }
  function text(x, y, s, f, fill, anchor, more) { var a = { x: +x.toFixed(1), y: +y.toFixed(1), 'font-size': f, fill: fill }; if (anchor) a['text-anchor'] = anchor; for (var k in more || {}) a[k] = more[k]; return ['text', a, s]; }
  function line(p, stroke, w, dash) { var a = { d: 'M' + p.map(function (q) { return q[0].toFixed(1) + ' ' + q[1].toFixed(1); }).join('L'), fill: 'none', stroke: stroke, 'stroke-width': w, 'stroke-linejoin': 'round' }; if (dash) a['stroke-dasharray'] = dash; return ['path', a]; }
  // Title above, legend below. Returns the height each of them takes.
  function legend(gs, W, y, th, f, extra) {
    var x = 12, out = [], step = f + 10; if (gs.length === 1 && !gs[0].g) gs = [];
    extra.forEach(function (e) { var s = cut(e.t, f, W - 60), w = 34 + wide(s, f) + 16; if (x + w > W && x > 12) { x = 12; y += step; } out.push(line([[x, y - f * 0.35], [x + 26, y - f * 0.35]], th[e.c], 2, e.dash), text(x + 34, y, s, f, th.soft)); x += w; });
    gs.forEach(function (g) { var s = cut(g.g, f, Math.min(260, W - 90)) + ' (' + g.n + ')', w = 22 + wide(s, f) + 18; if (x + w > W && x > 12) { x = 12; y += step; } out.push(['path', { d: shape(g.s, x + 7, y - f * 0.35, 5), fill: g.c < 0 ? th.other : th.col[g.c] }], text(x + 20, y, s, f, th.soft)); x += w; });
    return { nodes: out, y: out.length ? y + 12 : y - f };
  }
  function marks(pts, gs, th, xy, r) {
    var by = {}, rest = null; gs.forEach(function (g) { if (g.rest) rest = g; else by['$' + g.g] = g; });
    return pts.map(function (p) { var g = by['$' + p.g] || rest, q = xy(p); return ['path', { d: shape(g.s, q[0], q[1], r), fill: g.c < 0 ? th.other : th.col[g.c], stroke: th.bg, 'stroke-width': 1 }]; });
  }
  function finish(W, H, th, title, nodes) { return { w: W, h: Math.ceil(H), tree: ['svg', { xmlns: 'http://www.w3.org/2000/svg', viewBox: '0 0 ' + W + ' ' + Math.ceil(H), 'font-family': 'Arial, Helvetica, sans-serif', role: 'img', 'aria-label': title }, [['rect', { width: W, height: Math.ceil(H), fill: th.bg }]].concat(nodes)] }; }
  function drawTas(d, o) {
    var W = o.w, th = THEME[o.theme], f = 14, small = W < 620, L = small ? 34 : 52, R = 10, T = (o.title ? 38 : 8) + 24, PH = small ? Math.max(250, W * 0.85) : Math.round(W * 0.56), B = T + PH, n = [];
    var xs = d.pts.map(function (p) { return p.x; }), ys = d.pts.map(function (p) { return p.y; }), min = function (a) { return a.reduce(function (m, v) { return v < m ? v : m; }, 1e9); }, max = function (a) { return a.reduce(function (m, v) { return v > m ? v : m; }, -1e9); };
    var x0 = Math.min(37, Math.floor(min(xs)) - 1), x1 = Math.max(79, Math.min(101, Math.ceil(max(xs)) + 1)), y1 = Math.max(16, Math.ceil(max(ys)) + 1), X = function (v) { return L + (v - x0) / (x1 - x0) * (W - L - R); }, Y = function (v) { return B - v / y1 * PH; }, P = function (q) { return [X(q[0]), Y(q[1])]; };
    if (o.title) n.push(text(L, 24, cut(o.title, 16, W - L - R), 16, th.ink, '', { 'font-weight': 'bold' }));
    for (var v = Math.ceil(x0 / 4) * 4 + 1, s = small ? 8 : 4; v < x1; v += s) n.push(line([[X(v), B], [X(v), B + 5]], th.line, 1), text(X(v), B + 20, String(v), f, th.soft, 'middle'));
    for (v = 0; v <= y1; v += y1 > 30 ? 10 : small ? 4 : 2) n.push(line([[L - 5, Y(v)], [L, Y(v)]], th.line, 1), text(L - 8, Y(v) + 5, String(v), f, th.soft, 'end'));
    n.push(line([[L, T], [L, B], [W - R, B]], th.line, 1.2));
    TAS_LINES.forEach(function (l) { n.push(line(l.map(P), th.line, 1.3)); });
    n.push(line([[41, 3], [41, 7], [45, 9.4]].map(P), th.line, 1.3, '6 5'), line([[69, 8], [69, y1]].map(P), th.line, 1.3));
    var k1 = Math.min((y1 - 14) / 2.3, (52.5 - x0) / 5.1), k2 = Math.min((y1 - 11.7) / 1.8, (69 - 57.6) / 3.4); n.push(line([[52.5, 14], [52.5 - 5.1 * k1, 14 + 2.3 * k1]].map(P), th.line, 1.3), line([[57.6, 11.7], [57.6 + 3.4 * k2, 11.7 + 1.8 * k2]].map(P), th.line, 1.3));
    if (o.line) n.push(line(SERIES[o.line].p.map(P), th.pub, 1.8, '9 5'));
    TAS.forEach(function (q) { var a = small ? [q.c] : q.l, y = Y(q.at[1]) + 5 - (a.length - 1) * 8; if (small && q.c === 'S1') y -= 1; a.forEach(function (w, i) { n.push(text(X(q.at[0]), y + i * 16, w, f, th.soft, 'middle')); }); });
    var gs = groups(d.pts); n = n.concat(marks(d.pts, gs, th, function (p) { return [X(p.x), Y(p.y)]; }, d.pts.length > 800 ? 2.6 : small ? 4 : 4.8));
    // The name of the upright axis stands above the plot, level, so it can be read on a phone.
    n.push(text(X(x1), B + 40, 'SiO2, weight %', f, th.ink, 'end'), text(small ? 8 : L - 30, T - 10, 'Na2O + K2O, weight %', f, th.ink));
    var lg = legend(gs, W, B + 66, th, f, o.line ? [{ t: SERIES[o.line].n, c: 'pub', dash: '9 5' }] : []);
    var r = finish(W, lg.y, th, (o.title ? o.title + '. ' : '') + 'TAS diagram with ' + d.pts.length + ' samples', n.concat(lg.nodes)); r.at = d.pts.map(function (p) { return [X(p.x), Y(p.y)]; }); return r;
  }
  function drawTri(d, o) {
    var W = o.w, th = THEME[o.theme], f = 14, small = W < 480, M = small ? 30 : 56, side = Math.min(W - 2 * M, 760), h = side * Math.sqrt(3) / 2, x0 = (W - side) / 2, T = (o.title ? 38 : 8) + 26, B = T + h, n = [], P = function (q) { return [x0 + (q[2] + q[0] / 2) / 100 * side, B - q[0] / 100 * h]; };
    if (o.title) n.push(text(12, 24, cut(o.title, 16, W - 24), 16, th.ink, '', { 'font-weight': 'bold' }));
    for (var v = small ? 20 : 10, s = v; v < 100; v += s) n.push(line([P([v, 100 - v, 0]), P([v, 0, 100 - v])], th.grid, 1), line([P([0, v, 100 - v]), P([100 - v, v, 0])], th.grid, 1), line([P([0, 100 - v, v]), P([100 - v, 0, v])], th.grid, 1));
    (small ? [50] : [20, 40, 60, 80]).forEach(function (v) { var a = P([v, 100 - v, 0]), b = P([0, v, 100 - v]), c = P([100 - v, 0, v]); n.push(text(a[0] - 7, a[1] + 5, String(v), f, th.soft, 'end'), text(b[0], b[1] + 18, String(v), f, th.soft, 'middle'), text(c[0] + 7, c[1] + 5, String(v), f, th.soft)); });
    n.push(['path', { d: 'M' + [[100, 0, 0], [0, 100, 0], [0, 0, 100]].map(function (q) { q = P(q); return q[0].toFixed(1) + ' ' + q[1].toFixed(1); }).join('L') + 'Z', fill: 'none', stroke: th.line, 'stroke-width': 1.5, 'stroke-linejoin': 'round' }]);
    if (o.afmLine) { n.push(line(AFM.map(function (q) { return P([q[1], q[0], q[2]]); }), th.pub, 1.8, '9 5')); if (!small) { var a = P([66, 17, 17]), b = P([28, 45, 27]); n.push(text(a[0], a[1], 'Tholeiitic', f, th.soft, 'middle'), text(b[0], b[1], 'Calc-alkaline', f, th.soft, 'middle')); } }
    var lab = o.labels, half = wide(lab[1], f) + wide(lab[2], f) > W - 40, y = B + (small ? 38 : 40);
    n.push(text(W / 2, T - 9, cut(lab[0], f, W - 24), f, th.ink, 'middle'), text(Math.max(8, x0 - 20), y, cut(lab[1], f, W - 24), f, th.ink), text(Math.min(W - 8, x0 + side + 20), y + (half ? 20 : 0), cut(lab[2], f, W - 24), f, th.ink, 'end'));
    var gs = groups(d.pts), lg = legend(gs, W, y + (half ? 46 : 28), th, f, o.afmLine ? [{ t: 'Irvine and Baragar 1971', c: 'pub', dash: '9 5' }] : []); n = n.concat(marks(d.pts, gs, th, function (p) { return P(p.q); }, d.pts.length > 800 ? 2.6 : small ? 4 : 4.8));
    var r = finish(W, lg.y, th, (o.title ? o.title + '. ' : '') + 'Ternary diagram of ' + lab.join(', ') + ' with ' + d.pts.length + ' samples', n.concat(lg.nodes)); r.at = d.pts.map(function (p) { return P(p.q); }); return r;
  }
  function esc(s) { return String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/[\ud800-\udbff](?![\udc00-\udfff])|(^|[^\ud800-\udbff])[\udc00-\udfff]/g, '$1').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function markup(t) { var a = ''; for (var k in t[1]) a += ' ' + k + '="' + esc(t[1][k]) + '"'; return '<' + t[0] + a + '>' + (Array.isArray(t[2]) ? t[2].map(markup).join('') : esc(t[2] == null ? '' : t[2])) + '</' + t[0] + '>'; }

  var EXAMPLE = 'Sample,Unit,SiO2,TiO2,Al2O3,Fe2O3T,MnO,MgO,CaO,Na2O,K2O,P2O5,LOI\n' +
    'EX-01,Lower lavas,49.10,1.32,15.90,11.40,0.18,7.60,10.70,2.35,0.38,0.14,0.72\nEX-02,Lower lavas,50.60,1.41,15.60,11.80,0.18,6.70,9.90,2.60,0.47,0.16,0.60\nEX-03,Lower lavas,52.30,1.38,15.80,11.10,0.17,5.90,9.10,2.90,0.66,0.18,0.55\nEX-04,Lower lavas,55.90,1.10,16.40,8.90,0.15,4.60,7.70,3.20,1.05,0.20,0.71\nEX-05,Lower lavas,59.80,0.88,16.50,7.10,0.12,3.10,6.10,3.55,1.62,0.21,0.88\nEX-06,Lower lavas,48.20,1.35,15.40,11.30,0.19,6.90,6.20,4.60,0.45,0.15,5.10\n' +
    'EX-07,Upper lavas,47.30,2.55,15.70,12.30,0.18,6.20,9.10,3.65,1.75,0.62,0.50\nEX-08,Upper lavas,50.90,2.05,16.90,10.30,0.18,4.10,7.10,4.60,2.45,0.70,0.58\nEX-09,Upper lavas,55.60,1.40,17.70,7.60,0.17,2.40,5.00,5.40,3.45,0.51,0.64\nEX-10,Upper lavas,61.90,0.62,17.80,4.40,0.15,0.75,2.05,6.20,5.10,0.17,0.73\n' +
    'EX-11,Tuff,68.90,0.42,14.90,3.30,0.06,0.85,2.60,3.70,3.60,0.10,1.35\nEX-12,Tuff,72.60,0.26,13.60,2.10,0.05,0.42,1.45,3.60,4.40,0.06,1.28\nEX-13,Tuff,75.20,0.14,12.70,1.40,0.04,0.16,0.80,3.55,4.75,0.03,1.05';

  var api = { TAS: TAS, SERIES: SERIES, AFM: AFM, FE: FE, field: field, near: near, variety: variety, series: series, share3: share3, afmSide: afmSide, split: split, oxide: oxide, number: number, table: table, iron: iron, runTas: runTas, runAfm: runAfm, runTernary: runTernary, csv: csv, groups: groups, drawTas: drawTas, drawTri: drawTri, markup: markup, EXAMPLE: EXAMPLE, THEME: THEME };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }

  // ------------------------------------------------------------------ the page
  var box = document.getElementById('gp'); if (!box) return;
  var $ = function (id) { return document.getElementById('gp-' + id); }, NS = 'http://www.w3.org/2000/svg', T = null, D = null, now = null, timer = 0, heads = '';
  function dom(t) { var e = document.createElementNS(NS, t[0]); for (var k in t[1]) if (k !== 'xmlns') e.setAttribute(k, t[1][k]); if (Array.isArray(t[2])) t[2].forEach(function (c) { e.appendChild(dom(c)); }); else if (t[2] != null) e.textContent = t[2]; return e; }
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  function options(id, first, only, chosen) { var s = $(id); s.textContent = ''; if (first) s.appendChild(new Option(first, '-1')); T.names.forEach(function (n, j) { if (!only || T.numeric[j]) s.appendChild(new Option(n, j)); }); s.value = String(chosen); if (s.selectedIndex < 0) s.selectedIndex = 0; }
  function kind() { return $('kind').value; }
  function dec(id) { var s = $(id).value.trim().replace(',', '.'); return /^\d*\.?\d+(e[-+]?\d+)?$/i.test(s) || /^\d+\.$/.test(s) ? +s : NaN; }
  function columns() {   // new column names: choose again. Same names: keep what the visitor chose.
    var key = T.names.join('\u0001') + '|' + T.numeric.join(); if (key === heads) return; heads = key;
    var c = function (o) { return o in T.col && T.numeric[T.col[o]] ? T.col[o] : -1; }, nums = T.names.map(function (_, j) { return j; }).filter(function (j) { return T.numeric[j] && j !== T.sample && j !== T.group; });
    options('sample', 'Row number', false, T.sample); options('group', 'No groups', false, T.group);
    options('si', 'Choose', true, c('SiO2')); options('na', 'Choose', true, c('Na2O')); options('k', 'Choose', true, c('K2O'));
    var tri = c('CaO') >= 0 && c('Na2O') >= 0 && c('K2O') >= 0 ? [c('CaO'), c('Na2O'), c('K2O')] : [nums[0], nums[1], nums[2]].map(function (j) { return j == null ? -1 : j; });
    ['a', 'b', 'c'].forEach(function (q, i) { options(q, 'Choose', true, tri[i]); $('l' + q).value = ''; $('m' + q).value = '1'; });
  }
  function say(t, bad) { var p = el('p', bad ? 'calc__msg' : '', t); $('msg').appendChild(p); }
  function stop(t) { D = null; now = null; $('fig').textContent = ''; $('tip').textContent = ''; $('list').textContent = ''; $('sum').textContent = ''; $('save').hidden = true; $('list').hidden = true; $('key').hidden = true; say(t, true); }
  function setup() {
    var k = kind(), v = function (id) { return +$(id).value; }, o = { sample: v('sample'), group: v('group') };
    if (k === 'tas') { o.si = v('si'); o.na = v('na'); o.k = v('k'); o.norm = $('norm').value; o.iron = $('iron').value; o.line = $('line').value; return o; }
    if (k === 'ter') { o.cols = [v('a'), v('b'), v('c')]; o.mult = [dec('ma'), dec('mb'), dec('mc')]; o.labels = ['a', 'b', 'c'].map(function (q, i) { var m = o.mult[i], own = $('l' + q).value.trim(); return own || (o.cols[i] < 0 ? '' : (m !== 1 ? m + ' x ' : '') + T.names[o.cols[i]]); }); return o; }
    o.labels = ['F: iron as FeO', 'A: Na2O + K2O', 'M: MgO']; o.afmLine = $('afm').value === 'ib'; return o;
  }
  function draw(w, theme) { var o = { w: w, theme: theme, title: $('title').value.trim(), line: D.o.line, labels: D.o.labels, afmLine: D.o.afmLine }; return kind() === 'tas' ? drawTas(D, o) : drawTri(D, o); }
  function paint() {
    if (!D) return; var w = Math.max(230, Math.min(1000, Math.floor($('fig').clientWidth || 600))), r = draw(w, $('theme').value), s = dom(r.tree); s.setAttribute('width', r.w); s.setAttribute('height', r.h); s.style.height = 'auto'; now = r; $('fig').textContent = ''; $('fig').appendChild(s); $('key').hidden = !(kind() === 'tas' && w < 620);
  }
  function rows() {
    var k = kind(), two = function (v) { return v.toFixed(2); };
    if (k === 'tas') return { h: ['Sample', 'Group', 'SiO2', 'Na2O + K2O', 'Field', 'Sodic or potassic name', 'Close to', 'Series', 'Notes'], r: D.pts.map(function (p) { return [p.s, p.g, two(p.x), two(p.y), p.field, p.variety, p.near, p.series, p.notes]; }),
      ch: ['Sample', 'Group', 'SiO2 used', 'Na2O used', 'K2O used', 'Na2O + K2O used', 'TAS field code', 'TAS field', 'Sodic or potassic name', 'Close to the line with', 'Series, ' + (D.o.line ? SERIES[D.o.line].n : 'no line chosen'), 'Sum of oxides without water, before', 'Notes'], cr: D.pts.map(function (p) { return [p.s, p.g, p.x, p.na, p.k, p.y, p.code, p.field, p.variety, p.near, p.series, p.sum == null ? '' : p.sum, p.notes]; }) };
    if (k === 'afm') return { h: ['Sample', 'Group', 'A %', 'F %', 'M %', 'Side of the line'], r: D.pts.map(function (p) { return [p.s, p.g, two(p.q[1]), two(p.q[0]), two(p.q[2]), p.side || 'beyond the line']; }), ch: ['Sample', 'Group', 'A, Na2O + K2O %', 'F, all iron as FeO %', 'M, MgO %', 'Side of the Irvine and Baragar 1971 line'], cr: D.pts.map(function (p) { return [p.s, p.g, p.q[1], p.q[0], p.q[2], p.side || 'beyond the line']; }) };
    var h = ['Sample', 'Group'].concat(D.o.labels.map(function (l) { return l + ' (%)'; })); return { h: h, r: D.pts.map(function (p) { return [p.s, p.g].concat(p.q.map(two)); }), ch: h, cr: D.pts.map(function (p) { return [p.s, p.g].concat(p.q); }) };
  }
  function summary() {
    var k = kind(), n = D.pts.length, p = el('p', 'calc__line'), b = el('b', '', n + (n === 1 ? ' sample' : ' samples')), c = {}, order = [], key = k === 'tas' ? 'field' : 'side'; p.appendChild(b); p.appendChild(document.createTextNode(k === 'tas' ? ' on the TAS diagram' : k === 'afm' ? ' on the AFM diagram' : ' on the ternary diagram')); $('sum').appendChild(p);
    if (k !== 'ter') { D.pts.forEach(function (q) { var f = q[key] || 'beyond the ends of the line'; if (!c['$' + f]) { c['$' + f] = 0; order.push(f); } c['$' + f]++; }); order.sort(function (a, b) { return c['$' + b] - c['$' + a]; }); $('sum').appendChild(el('p', '', order.map(function (f) { return f + ': ' + c['$' + f]; }).join('. ') + '.')); }
    if (k === 'tas') { var m = D.pts.filter(function (q) { return q.near; }).length, w = D.pts.filter(function (q) { return /LOI/.test(q.notes); }).length; if (m) say(m + (m === 1 ? ' sample is' : ' samples are') + ' close to a line: within 0.5% SiO2 or 0.2% alkalis. The name could be either one.'); if (w) say(w + (w === 1 ? ' sample has' : ' samples have') + ' more than 2% LOI. Check for alteration before you use the name.', true); if (D.coarse) say('A name in your table sounds like a coarse-grained rock. The names here are for volcanic rocks.', true); }
    if (D.low) say(D.low + (D.low === 1 ? ' sample has' : ' samples have') + ' a result below detection. Half the detection limit was used.');
    if (D.twice) say('FeO and Fe2O3 hold the same iron, written in two ways. It was counted once.');
    if (D.left.length) say('Left out: ' + D.left.slice(0, 5).map(function (q) { return q.s + ' (' + q.why + ')'; }).join(', ') + (D.left.length > 5 ? ' and ' + (D.left.length - 5) + ' more' : '') + '.', true);
  }
  function list() {
    var t = rows(), tb = el('table', 'table table--article calc__table'), tr = el('tr'), th = el('thead'), bd = el('tbody'), use = t.h.map(function (_, j) { return j === 0 || t.r.some(function (r) { return r[j]; }); }); t.h.forEach(function (h, j) { if (use[j]) tr.appendChild(el('th', '', h)); }); th.appendChild(tr); tb.appendChild(th);
    t.r.slice(0, 100).forEach(function (r) { var q = el('tr'); r.forEach(function (c, j) { if (use[j]) q.appendChild(el(j ? 'td' : 'th', '', c)); }); bd.appendChild(q); }); tb.appendChild(bd); var w = el('div', 'table-wrap'); w.tabIndex = 0; w.setAttribute('role', 'region'); w.setAttribute('aria-label', 'Table of results'); w.style.maxHeight = '26rem'; w.style.overflow = 'auto'; w.appendChild(tb); $('list').textContent = ''; $('list').appendChild(w); if (t.r.length > 100) $('list').appendChild(el('p', 'caption', 'The first 100 samples. The CSV file has all of them.')); $('list').hidden = false;
  }
  function run() {
    $('msg').textContent = ''; $('sum').textContent = ''; $('tip').textContent = ''; var k = kind(); ['tas', 'afm', 'ter'].forEach(function (q) { $('f-' + q).hidden = q !== k; });
    T = table($('data').value); $('cols').hidden = !!T.error; if (T.error) { heads = ''; return stop(T.error); } columns(); var o = setup(); D = k === 'tas' ? runTas(T, o) : k === 'afm' ? runAfm(T, o) : runTernary(T, o); if (D.error) return stop(D.error); D.o = o;
    if (!D.pts.length) { var why = D.left[0]; return stop('No sample can be drawn. The first one, ' + why.s + ': ' + why.why + '.'); }
    T.notes.forEach(function (n) { say(n); }); $('save').hidden = false; paint(); summary(); list();
  }
  function later() { clearTimeout(timer); timer = setTimeout(run, 250); }
  function open(f) {
    if (!f) return; if (f.size > 2e7) { $('msg').textContent = ''; return stop('This file is larger than 20 MB. Save only the columns you need.'); }
    var rd = new FileReader(); rd.onerror = function () { $('msg').textContent = ''; stop('The file could not be read.'); };
    rd.onload = function () {
      var b = new Uint8Array(rd.result), t; if ((b[0] === 0x50 && b[1] === 0x4B) || (b[0] === 0xD0 && b[1] === 0xCF)) { $('msg').textContent = ''; return stop('This is an Excel file. In Excel, use Save As and choose CSV, or copy the cells and paste them here.'); }
      if ((b[0] === 0xFF && b[1] === 0xFE) || (b[0] === 0xFE && b[1] === 0xFF)) t = new TextDecoder(b[0] === 0xFF ? 'utf-16le' : 'utf-16be').decode(b); else try { t = new TextDecoder('utf-8', { fatal: true }).decode(b); } catch (e) { t = new TextDecoder('windows-1252').decode(b); }
      $('data').value = t; heads = ''; if ($('next')) $('next').hidden = false; run();
    }; rd.readAsArrayBuffer(f);
  }
  box.addEventListener('input', function (e) { if (e.target.type === 'file') return; if (e.target === $('data') && $('next')) $('next').hidden = false; later(); });
  $('file').addEventListener('change', function () { open(this.files[0]); this.value = ''; });
  $('example').addEventListener('click', function () { $('data').value = EXAMPLE; heads = ''; run(); });
  box.addEventListener('dragover', function (e) { e.preventDefault(); }); box.addEventListener('drop', function (e) { if (e.dataTransfer && e.dataTransfer.files.length) { e.preventDefault(); open(e.dataTransfer.files[0]); } });
  // Point at a sample, or tap it, to read it. The table holds the same for the keyboard.
  $('fig').addEventListener('pointermove', tip); $('fig').addEventListener('pointerdown', tip);
  function tip(e) {
    if (!now || !D) return; var s = $('fig').firstChild.getBoundingClientRect(), f = now.w / s.width, x = (e.clientX - s.left) * f, y = (e.clientY - s.top) * f, best = 22 * f, hit = -1; now.at.forEach(function (p, i) { var d = Math.hypot(p[0] - x, p[1] - y); if (d < best) { best = d; hit = i; } }); if (hit < 0) return;
    var p = D.pts[hit], l = D.o.labels; $('tip').textContent = p.s + (p.g ? ', ' + p.g : '') + ': ' + (p.q ? p.q.map(function (v, i) { return l[i] + ' ' + v.toFixed(1) + '%'; }).join(', ') + (p.side ? ', ' + p.side : '') : 'SiO2 ' + p.x.toFixed(2) + ', alkalis ' + p.y.toFixed(2) + ', ' + p.field + (p.variety ? ' (' + p.variety.toLowerCase() + ')' : ''));
  }
  function save(blob, ext) { var a = document.createElement('a'), u = URL.createObjectURL(blob); a.href = u; a.download = (($('title').value.trim() || { tas: 'tas-diagram', afm: 'afm-diagram', ter: 'ternary-diagram' }[kind()]).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'diagram') + '.' + ext; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 5000); }
  function sheet() { clearTimeout(timer); run(); if (!D) return null; var r = draw(kind() === 'tas' ? 1000 : 860, $('theme').value); return { w: r.w, h: r.h, s: markup(r.tree).replace('<svg ', '<svg width="' + r.w + '" height="' + r.h + '" ') }; }
  $('svg').addEventListener('click', function () { var r = sheet(); if (r) save(new Blob([r.s], { type: 'image/svg+xml' }), 'svg'); });
  $('png').addEventListener('click', function () {
    var r = sheet(); if (!r) return; var img = new Image(), u = URL.createObjectURL(new Blob([r.s], { type: 'image/svg+xml' }));
    img.onload = function () { var c = document.createElement('canvas'); c.width = r.w * 2.4; c.height = r.h * 2.4; c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(u); c.toBlob(function (b) { if (b) save(b, 'png'); }, 'image/png'); };
    img.onerror = function () { URL.revokeObjectURL(u); say('The picture could not be made. Try "Save as SVG".', true); }; img.src = u;
  });
  $('csv').addEventListener('click', function () { clearTimeout(timer); run(); if (!D) return; var t = rows(); save(new Blob([csv([t.ch].concat(t.cr))], { type: 'text/csv' }), 'csv'); });
  var last = 0; window.addEventListener('resize', function () { var w = $('fig').clientWidth; if (w !== last) { last = w; paint(); } });
  if (!$('data').value.trim()) $('data').value = EXAMPLE; run();
})(this);
