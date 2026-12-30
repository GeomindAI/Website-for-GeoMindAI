/* GeoMind AI: control charts for standards, blanks and duplicates. Everything runs in the browser; nothing is sent. */
(function (root) {
  'use strict';
  // comma: true when the comma is the decimal sign in this paste. "1,234" is a thousand unless other numbers say otherwise.
  function value(s, comma) {
    s = String(s).trim(); var below = /^</.test(s), t = s.replace(/^[<>]=?\s*/, '');
    if (/^-?[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(t) && !comma) t = t.replace(/,/g, ''); else if (/^-?\d+,\d+$/.test(t)) t = t.replace(',', '.');
    return /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(t) ? { v: +t, below: below, t: s } : null;
  }
  // One result per line. The last n cells are read; anything before them is the label. Lines without a result are listed, not guessed.
  function lines(text, n) {
    var out = [], skipped = [], rows = [], count = {}, usual = 0;
    text.split(/\r?\n/).forEach(function (l, k) {
      if (!l.trim()) return;
      l = l.replace(/\u2264/g, '<').replace(/([<>]=?)\s+(?=[\d.])/g, '$1');
      var p, trim = function (q) { return q.trim(); };
      if (l.indexOf('\t') >= 0) p = l.split('\t').map(trim);
      else if (l.indexOf(';') >= 0) p = l.split(';').map(trim);
      else {
        var w = l.trim().split(/\s+/).map(function (q) { return q.replace(/^,+|,+$/g, ''); }).filter(Boolean);
        // "S1 1,60" is cut at the space, "S1,1.60" at the comma.
        p = w.length > n || (w.length === n && !/,/.test(l)) || (w.length === n && n > 1) ? (/,\s*$/.test(l) ? w.concat(['']) : w) : l.split(',').map(trim);
      }
      rows.push({ k: k + 1, p: p, l: l.trim() }); count[p.length] = (count[p.length] || 0) + 1; if (count[p.length] > (count[usual] || 0)) usual = p.length;
    });
    // Columns after the results that never hold a number (empty, or a remark on every line) are dropped.
    while (usual > n && !rows.some(function (r) { return r.p.length === usual && value(r.p[usual - 1]); })) { rows.forEach(function (r) { if (r.p.length === usual) r.p.pop(); }); usual--; }
    var shape = function (q) { return q.replace(/\d/g, '#').replace(/\s+/g, ' ').trim(); }, labels = {}; rows.forEach(function (r) { if (r.p.length === usual && usual > n) labels[shape(r.p.slice(0, -n).join(' '))] = 1; });
    var comma = rows.some(function (r) { return r.p.slice(-n).some(function (c) { return /^[<>]?=?-?(0\d*,\d+|\d+,\d{1,2}|\d+,\d{4,}|\d{4,},\d+)$/.test(c); }); }), big = '';
    rows.forEach(function (r) {
      var c = r.p.slice(-n), v = c.map(function (q) { return value(q, comma); });
      if (/,/.test(r.l) && !/[\t;]/.test(r.l) && r.p.length > n && r.p[r.p.length - n - 1] === '0' && /^\d+$/.test(c[0])) v = [null];   // "S1,0,45": a comma inside the number
      if (r.p.length < n || v.some(function (q) { return !q; }) || (usual > n && r.p.length < usual && (r.p.length <= n || labels[shape(r.p.join(' '))]))) { if (out.length || /\d/.test(r.l)) skipped.push('line ' + r.k + ' (' + r.l.replace(/\t/g, ' ').slice(0, 24) + ')'); return; }
      c.forEach(function (q) { if (/^[<>]?=?-?[1-9]\d{0,2},\d{3}$/.test(q)) big = 'Numbers such as 1,234 were read as ' + (comma ? '1.234, because other results use the comma as the decimal sign.' : '1234.'); });
      out.push({ label: r.p.slice(0, -n).filter(Boolean).join(' ') || 'Result ' + (out.length + 1), v: v });
    });
    return out.length ? { rows: out, skipped: skipped, big: big } : { error: rows.length ? 'No line ends in ' + (n === 1 ? 'a number.' : 'two numbers.') + ' Paste the sample and the result in separate columns.' : 'Paste at least one line.' };
  }
  function mean(a) { return a.reduce(function (s, v) { return s + v; }, 0) / a.length; }
  function sd(a) { var m = mean(a); return a.length > 1 ? Math.sqrt(a.reduce(function (s, v) { return s + (v - m) * (v - m); }, 0) / (a.length - 1)) : NaN; }

  var E = 1e-9;   // so a result exactly on a limit is always inside it
  function standards(vals, cert, dev) {
    var pts = vals.map(function (v, i) {
      var z = (v - cert) / dev, p = vals[i - 1] == null ? 0 : (vals[i - 1] - cert) / dev, n = vals[i + 1] == null ? 0 : (vals[i + 1] - cert) / dev, st = 'ok', why = '';
      if (Math.abs(z) > 3 + E) { st = 'fail'; why = 'beyond 3 SD'; }
      else if (Math.abs(z) > 2 + E && ((Math.abs(p) > 2 + E && p * z > 0) || (Math.abs(n) > 2 + E && n * z > 0))) { st = 'fail'; why = 'two in a row beyond 2 SD on the same side'; }
      else if (Math.abs(z) > 2 + E) { st = 'warn'; why = 'between 2 and 3 SD'; }
      return { v: v, z: z, st: st, why: why };
    });
    // A result more than 8 SD away is most likely another standard: it is a failure, but it is kept out of the mean.
    var near = vals.filter(function (v) { return Math.abs(v - cert) <= 8 * dev; }), m = near.length ? near : vals;
    return { pts: pts, mean: mean(m), sd: sd(m), bias: (mean(m) / cert - 1) * 100, wild: vals.length - m.length, fails: pts.filter(function (p) { return p.st === 'fail'; }).length, warns: pts.filter(function (p) { return p.st === 'warn'; }).length };
  }
  function duplicates(pairs, limit, floor) {
    var pts = pairs.map(function (p) {
      var s = p[0] + p[1], inn = s / 2 >= floor && s > 0 && !p[2], h = s > 0 ? Math.abs(p[0] - p[1]) / s * 100 : 0;   // p[2]: both below detection
      return { a: p[0], b: p[1], hard: h, hrd: s > 0 ? (p[0] - p[1]) / s * 100 : 0, cv: h * Math.SQRT2, used: inn, st: !inn ? 'off' : h > limit + E ? 'fail' : 'ok' };
    }), u = pts.filter(function (p) { return p.used; });
    return { pts: pts, n: u.length, inside: u.filter(function (p) { return p.st === 'ok'; }).length, hrd: u.length ? mean(u.map(function (p) { return p.hrd; })) : NaN, cv: u.length ? Math.sqrt(mean(u.map(function (p) { return p.cv * p.cv; }))) : NaN };
  }
  function share(a, n) { return Math.floor(1000 * a / n) / 10; }   // never rounded up: 89.6% is not 90%
  var api = { value: value, share: share, lines: lines, standards: standards, duplicates: duplicates };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }

  var box = document.getElementById('qc'); if (!box) return;
  var $ = function (id) { return document.getElementById(id); }, esc = function (s) { var d = document.createElement('div'); d.textContent = s; return d.innerHTML.replace(/"/g, '&quot;'); };
  var num = function (id) { return parseFloat(String($(id).value).replace(',', '.')); }, COL = { ok: '#7cc4a3', warn: '#f2c462', fail: '#f08a72', off: '#5d6a72' };
  var W = 680, H = 340, L = 62, R = 16, T = 34, B = 34;
  function fmt(v) { var a = Math.abs(v); return a === 0 ? '0' : a >= 1000 ? v.toFixed(0) : a >= 100 ? v.toFixed(1) : a >= 1 ? v.toFixed(2) : v.toFixed(a >= 0.1 ? 3 : 4); }
  function frame(title, body) { return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + H + '" font-family="Arial, sans-serif" role="img" aria-label="' + esc(title) + '"><rect width="' + W + '" height="' + H + '" fill="#0c1214"/><text x="' + L + '" y="21" font-size="14" fill="#e8eef0">' + esc(title) + '</text>' + body + '</svg>'; }
  function series(title, vals, sts, labels, marks, low, high) {
    // low and high: results outside them are drawn at the edge, so one wild value does not flatten the chart.
    var all = vals.map(function (v) { return Math.min(high, Math.max(low, v)); }).concat(marks.map(function (m) { return m.v; })), lo = Math.min.apply(null, all), hi = Math.max.apply(null, all), pad = (hi - lo || 1) * 0.07; lo -= pad; hi += pad;
    var y = function (v) { v = Math.min(high, Math.max(low, v)); return T + (hi - v) / (hi - lo) * (H - T - B); }, x = function (i) { return L + (i + 0.5) / vals.length * (W - L - R); }, s = '';
    marks.forEach(function (m) { s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(m.v).toFixed(1) + '" y2="' + y(m.v).toFixed(1) + '" stroke="' + m.c + '" stroke-width="1.2"' + (m.dash ? ' stroke-dasharray="6 5"' : '') + '/><text x="' + (L - 6) + '" y="' + (y(m.v) + 4).toFixed(1) + '" font-size="10.5" text-anchor="end" fill="' + m.c + '">' + esc(m.t) + '</text>'; });
    s += '<polyline fill="none" stroke="#5d6a72" stroke-width="1.2" points="' + vals.map(function (v, i) { return x(i).toFixed(1) + ',' + y(v).toFixed(1); }).join(' ') + '"/>';
    vals.forEach(function (v, i) {
      if (v < low || v > high) { var px = x(i), py = y(v), up = v > high ? -1 : 1; s += '<path d="M' + (px - 6).toFixed(1) + ' ' + (py - 4 * up).toFixed(1) + 'h12l-6 ' + 10 * up + 'z" fill="' + COL[sts[i]] + '"/><text x="' + (px + (px > W - 90 ? -10 : 10)).toFixed(1) + '" y="' + (py + 4).toFixed(1) + '" font-size="11"' + (px > W - 90 ? ' text-anchor="end"' : '') + ' fill="' + COL[sts[i]] + '">' + fmt(v) + '</text>'; return; }
      s += '<circle cx="' + x(i).toFixed(1) + '" cy="' + y(v).toFixed(1) + '" r="' + (vals.length > 120 ? 2.5 : 4.2) + '" fill="' + COL[sts[i]] + '"><title>' + esc(labels[i]) + ': ' + +v.toPrecision(6) + '</title></circle>'; });
    return frame(title, s + '<text x="' + (W - R) + '" y="' + (H - 11) + '" font-size="11" text-anchor="end" fill="#aab6bd">In the order they were analysed</text>');
  }
  function scatter(title, d, limit) {
    var pos = d.pts.filter(function (p) { return p.a > 0 && p.b > 0; }), all = []; pos.forEach(function (p) { all.push(p.a, p.b); });
    if (!all.length) return '';
    var lo = Math.log10(Math.min.apply(null, all)) - 0.12, hi = Math.log10(Math.max.apply(null, all)) + 0.12, S = H - T - B, x = function (v) { return L + (Math.log10(v) - lo) / (hi - lo) * S; }, y = function (v) { return T + S - (Math.log10(v) - lo) / (hi - lo) * S; }, a = Math.pow(10, lo), b = Math.pow(10, hi), k = (1 + limit / 100) / (1 - limit / 100), s = '';
    var seg = function (f, c, dash) { var x0 = Math.max(a, a / f), x1 = Math.min(b, b / f); if (x1 > x0) s += '<line x1="' + x(x0).toFixed(1) + '" y1="' + y(x0 * f).toFixed(1) + '" x2="' + x(x1).toFixed(1) + '" y2="' + y(x1 * f).toFixed(1) + '" stroke="' + c + '" stroke-width="1.2"' + (dash ? ' stroke-dasharray="6 5"' : '') + '/>'; };
    s += '<rect x="' + L + '" y="' + T + '" width="' + S + '" height="' + S + '" fill="none" stroke="#2a363c"/>'; seg(1, '#f4dea5'); if (limit < 100) { seg(k, '#f08a72', 1); seg(1 / k, '#f08a72', 1); }
    var ticks = []; for (var e = -4; e < 6; e++) (hi - lo < 1.6 ? [1, 2, 5] : hi - lo < 3 ? [1, 3] : [1]).forEach(function (m) { ticks.push(+(m * Math.pow(10, e)).toPrecision(2)); });
    ticks.forEach(function (t) { if (t > a && t < b) s += '<text x="' + x(t).toFixed(1) + '" y="' + (T + S + 14) + '" font-size="10.5" text-anchor="middle" fill="#aab6bd">' + t + '</text><text x="' + (L - 6) + '" y="' + (y(t) + 4).toFixed(1) + '" font-size="10.5" text-anchor="end" fill="#aab6bd">' + t + '</text>'; });
    pos.forEach(function (p) { s += '<circle cx="' + x(p.a).toFixed(1) + '" cy="' + y(p.b).toFixed(1) + '" r="4" fill="' + COL[p.st] + '"><title>' + fmt(p.a) + ' and ' + fmt(p.b) + '</title></circle>'; });
    var tx = L + S + 26; [['#f4dea5', 'Perfect match'], ['#f08a72', 'HARD limit, ' + limit + '%'], ['#aab6bd', 'Across: original'], ['#aab6bd', 'Up: duplicate'], ['#aab6bd', 'Both scales are logarithmic']].forEach(function (t, i) { s += '<text x="' + tx + '" y="' + (T + 22 + i * 21) + '" font-size="12" fill="' + t[0] + '">' + t[1] + '</text>'; });
    return frame(title, s);
  }
  var EX = {
    std: 'S1020 1.60\nS1040 1.57\nS1060 1.55\nS1080 1.68\nS1100 1.56\nS1120 1.54\nS1140 1.55\nS1160 1.58\nS1180 1.61\nS1200 1.52\nS1220 1.50\nS1240 1.505\nS1260 1.59\nS1280 1.62\nS1300 1.57\nS1320 0.51\nS1340 1.60\nS1360 1.58',
    blk: 'S1010 <0.005\nS1030 <0.005\nS1050 0.007\nS1070 <0.005\nS1090 0.006\nS1110 0.041\nS1130 0.008\nS1150 <0.005\nS1170 <0.005\nS1190 0.012\nS1210 <0.005\nS1230 0.006',
    dup: '1.20 1.32\n0.45 0.39\n2.10 2.02\n0.88 1.10\n5.40 4.90\n0.62 0.66\n3.05 3.11\n0.35 0.52\n1.75 1.60\n0.95 0.93'
  };
  var kept = { std: EX.std, blk: EX.blk, dup: EX.dup }, mode = 'std', svg = '';
  function list(items) { return items.length ? '<ul>' + items.slice(0, 12).map(function (t) { return '<li>' + t + '</li>'; }).join('') + '</ul>' + (items.length > 12 ? '<p>And ' + (items.length - 12) + ' more.</p>' : '') : ''; }
  function stop(t) { $('qc-out').innerHTML = '<p class="calc__msg">' + esc(t) + '</p>'; $('qc-save').hidden = true; }
  function read(p) { return (p.skipped.length ? '<p class="calc__msg">Left out, because no result was found: ' + esc(p.skipped.slice(0, 6).join(', ')) + (p.skipped.length > 6 ? ' and ' + (p.skipped.length - 6) + ' more' : '') + '.</p>' : '') + (p.big ? '<p class="calc__msg">' + p.big + '</p>' : ''); }
  function run() {
    var text = $('qc-data').value, name = $('qc-name').value.trim(), unit = $('qc-unit').value.trim(), p = lines(text, mode === 'dup' ? 2 : 1), html = '';
    kept[mode] = text; if (p.error) return stop(p.error);
    var lab = p.rows.map(function (r) { return r.label; });
    if (mode === 'std') {
      var c = num('qc-cert'), s = num('qc-sd'); if (!(c > 0) || !(s > 0)) return stop('Type the certified value and one standard deviation from the certificate.');
      var v = p.rows.map(function (r) { return r.v[0].v; }), r = standards(v, c, s), typed = $('qc-cert').value.trim().replace(',', '.'), places = (typed.split('.')[1] || '').length, avg = function (x) { return Math.abs(x) >= 1000 ? fmt(x) : x.toFixed(Math.max(places, (fmt(x).split('.')[1] || '').length)); };
      svg = series((name || 'Standard') + ', certified ' + typed + ' ' + unit, v, r.pts.map(function (q) { return q.st; }), lab, [{ v: c, c: '#f4dea5', t: typed }, { v: c + 2 * s, c: '#f2c462', t: '+2 SD', dash: 1 }, { v: c - 2 * s, c: '#f2c462', t: '-2 SD', dash: 1 }, { v: c + 3 * s, c: '#f08a72', t: '+3 SD' }, { v: c - 3 * s, c: '#f08a72', t: '-3 SD' }], c - 6 * s, c + 6 * s);
      html = '<p class="calc__line"><b>' + r.fails + (r.fails === 1 ? ' failure' : ' failures') + '</b> and ' + r.warns + (r.warns === 1 ? ' warning' : ' warnings') + ' in ' + v.length + (v.length === 1 ? ' result' : ' results') + '</p><p>Mean ' + avg(r.mean) + ' ' + esc(unit) + ', bias ' + (r.bias > 0 ? '+' : '') + r.bias.toFixed(1) + '%.' + (v.length > 1 ? ' Your own SD: ' + fmt(r.sd) + ', against ' + $('qc-sd').value.trim().replace(',', '.') + ' on the certificate.' : '') + '</p>' +
        list(r.pts.map(function (q, i) { return q.st === 'ok' ? '' : '<b style="color:' + COL[q.st] + '">' + esc(lab[i]) + '</b>: ' + esc(p.rows[i].v[0].t) + ', ' + (q.z > 0 ? '+' : '') + q.z.toFixed(1) + ' SD, ' + q.why; }).filter(Boolean)) +
        (r.wild ? '<p class="calc__msg">' + r.wild + (r.wild === 1 ? ' result is' : ' results are') + ' more than 8 SD away. That is often another standard with the wrong label, so check that first. Left out of the mean, bias and SD above.</p>' : '') +
        (v.length < 10 ? '<p>Fewer than 10 results: too few to judge bias.</p>' : '');
    } else if (mode === 'blk') {
      var d = num('qc-det'), k = num('qc-times'); if (!(d > 0) || !(k > 0)) return stop('Type the detection limit and how many times it is allowed.');
      var lim = d * k, b = p.rows.map(function (q) { return q.v[0].below ? q.v[0].v / 2 : Math.max(0, q.v[0].v); }), st = b.map(function (q) { return q > lim + 1e-12 ? 'fail' : 'ok'; }), n = st.filter(function (q) { return q === 'fail'; }).length;
      svg = series((name || 'Blanks') + ', limit ' + +lim.toPrecision(4) + ' ' + unit, b, st, lab, [{ v: d, c: '#f4dea5', t: 'detection', dash: 1 }, { v: lim, c: '#f08a72', t: 'limit' }], 0, lim * 6);
      html = '<p class="calc__line"><b>' + n + (n === 1 ? ' failure' : ' failures') + '</b> in ' + b.length + (b.length === 1 ? ' blank' : ' blanks') + '</p><p>Limit: ' + k + ' times ' + d + ' = ' + +lim.toPrecision(4) + ' ' + esc(unit) + '. Results below detection are drawn at half the detection limit.</p>' +
        list(b.map(function (q, i) { return st[i] === 'ok' ? '' : '<b style="color:' + COL.fail + '">' + esc(lab[i]) + '</b>: ' + +q.toPrecision(4) + '. Look at the grade of the sample before it.'; }).filter(Boolean));
    } else {
      var h = num('qc-hard'), f = num('qc-floor') || 0; if (!(h > 0)) return stop('Type a HARD limit, for example 10.');
      var u = duplicates(p.rows.map(function (q) { return [q.v[0].v, q.v[1].v, q.v[0].below && q.v[1].below]; }), h, f); if (!u.n) return stop('No pair is above the lowest grade you set.');
      svg = scatter((name || 'Duplicates') + ', ' + u.n + ' pairs', u, h);
      html = '<p class="calc__line"><b>' + share(u.inside, u.n) + '%</b> of ' + u.n + (u.n === 1 ? ' pair is' : ' pairs are') + ' within ' + h + '% HARD</p><p>CV average ' + u.cv.toFixed(1) + '% (root mean square). Mean HRD ' + (u.hrd > 0 ? '+' : '') + u.hrd.toFixed(1) + '%: ' + (Math.abs(u.hrd) < 0.05 ? 'no difference between the two sets.' : 'the ' + (u.hrd > 0 ? 'originals' : 'duplicates') + ' read a little higher.') + '</p>' + (u.n < p.rows.length ? '<p>' + (p.rows.length - u.n) + (p.rows.length - u.n === 1 ? ' pair' : ' pairs') + ' left out: below the lowest grade, or both results below detection.</p>' : '') + (u.n < 30 ? '<p>With only ' + u.n + (u.n === 1 ? ' pair' : ' pairs') + ' this is a first look, not a conclusion.</p>' : '');
    }
    $('qc-out').innerHTML = '<div class="dc__map">' + svg + '</div>' + html + read(p); $('qc-save').hidden = false;
  }
  function show(m) { mode = m; ['std', 'blk', 'dup'].forEach(function (k) { $('qc-f-' + k).hidden = k !== m; }); $('qc-data').value = kept[m]; $('qc-hint').textContent = m === 'dup' ? '(one pair per line: original, duplicate)' : '(one per line: sample, result, in time order)'; $('qc-name').value = m === 'std' ? 'Standard A' : m === 'blk' ? 'Coarse blanks' : 'Pulp duplicates'; run(); }
  box.addEventListener('input', function (e) { if (e.target.id !== 'qc-mode') run(); if (e.target.id === 'qc-data' && $('qc-next')) $('qc-next').hidden = false; });   // our made-up example needs no advice
  $('qc-mode').addEventListener('change', function () { show(this.value); });
  function save(url, ext) { var a = document.createElement('a'); a.href = url; a.download = ($('qc-name').value.trim() || 'control-chart').toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.' + ext; a.click(); }
  $('qc-png').addEventListener('click', function () {
    var img = new Image(), u = URL.createObjectURL(new Blob([svg.replace('<svg ', '<svg width="' + W * 2 + '" height="' + H * 2 + '" ')], { type: 'image/svg+xml' }));
    img.onload = function () { var c = document.createElement('canvas'); c.width = W * 2; c.height = H * 2; c.getContext('2d').drawImage(img, 0, 0); URL.revokeObjectURL(u); save(c.toDataURL('image/png'), 'png'); }; img.src = u;
  });
  $('qc-svg').addEventListener('click', function () { var u = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })); save(u, 'svg'); setTimeout(function () { URL.revokeObjectURL(u); }, 5000); });
  show($('qc-mode').value);
})(this);
