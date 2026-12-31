/* GeoMind AI: weights of evidence. Everything runs in the browser; nothing is sent. */
(function (root) {
  'use strict';

  /* ---------- numbers ---------- */
  // One number from a box: "1,280" and "1 280" are thousands, "0,5" and "1,5" are decimals.
  function number(s) {
    s = String(s == null ? '' : s).replace(/[\s\u00a0\u202f]/g, '');
    if (/^[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, ''); else if (/^\d+,\d+$/.test(s)) s = s.replace(',', '.');
    return /^(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(s) && isFinite(+s) ? +s : NaN;
  }
  // Complement of the error function: a series for small x, a continued fraction for large x.
  function erfc(x) {
    if (x < 0) return 2 - erfc(-x);
    var k, t, s;
    if (x < 2.5) { s = t = x; for (k = 1; k < 80; k++) { t *= -x * x / k; s += t / (2 * k + 1); } return 1 - 2 / Math.sqrt(Math.PI) * s; }
    t = 0; for (k = 60; k > 0; k--) t = k / 2 / (x + t);
    return Math.exp(-x * x) / Math.sqrt(Math.PI) / (x + t);
  }
  function logit(p) { return Math.log(p / (1 - p)); }
  function prob(l) { return l > 0 ? 1 / (1 + Math.exp(-l)) : Math.exp(l) / (1 + Math.exp(l)); }

  /* ---------- the method ---------- */
  // N cells in the study area, D of them with a deposit; B cells where the clue is present, d deposits on it.
  function weights(N, D, B, d) {
    var bad = function (t) { return { error: t }; };
    if (!(B > 0)) return bad('the area of the clue must be more than 0.');
    if (B > N * (1 + 1e-9)) return bad('the area of the clue is larger than the study area.');
    if (d > D) return bad('it has more deposits than the study area.');
    if (B >= N * (1 - 1e-9)) return bad('the clue covers the whole study area, so it cannot separate anything.');
    if (d === 0) return bad('no known deposit is on this clue, so W+ is minus infinity. Join it with a neighbouring class or leave it out.');
    if (d === D) return bad('every known deposit is on this clue, so W- is minus infinity. That is common with few deposits. Make the clue narrower, or leave it out.');
    if (B - d <= 0 || N - B - (D - d) <= 0) return bad('there are as many deposits as cells. Use a smaller unit cell.');
    var out = N - D, e = B - d, f = N - B - (D - d);
    var wp = Math.log((d / D) / (e / out)), wm = Math.log(((D - d) / D) / (f / out)), vp = 1 / d + 1 / e, vm = 1 / (D - d) + 1 / f, c = wp - wm, sc = Math.sqrt(vp + vm);
    return { wp: wp, sp: Math.sqrt(vp), wm: wm, sm: Math.sqrt(vm), c: c, sc: sc, st: c / sc };
  }
  // states: 1 present, 0 absent, null not known (weight 0). s is the standard deviation of the probability.
  function posterior(N, D, W, states) {
    var l = logit(D / N), v = 1 / D + 1 / (N - D);
    W.forEach(function (w, i) { if (states[i] === 1) { l += w.wp; v += w.sp * w.sp; } else if (states[i] === 0) { l += w.wm; v += w.sm * w.sm; } });
    var p = prob(l); return { logit: l, p: p, s: p * (1 - p) * Math.sqrt(v) };
  }
  // rows: { cells, p, s } for every combination on the map. Agterberg and Cheng (2002).
  function omnibus(rows, D) {
    var T = 0, v = 0; rows.forEach(function (r) { T += r.cells * r.p; v += r.cells * r.cells * r.s * r.s; });
    var s = Math.sqrt(v); return { T: T, s: s, z: (T - D) / s, ratio: T / D, p: erfc((T - D) / s / Math.SQRT2) / 2 };
  }
  // The deposits only: a on both clues, b on the first, c on the second, e on neither. Yates' correction.
  function chi2(a, b, c, e) {
    var n = a + b + c + e, r1 = a + b, r2 = c + e, c1 = a + c, c2 = b + e, x = Math.max(0, Math.abs(a * e - b * c) - n / 2);
    if (!r1 || !r2 || !c1 || !c2) return null;
    var q = n * x * x / (r1 * r2 * c1 * c2);
    return { x2: q, p: erfc(Math.sqrt(q / 2)), low: Math.min(r1 * c1, r1 * c2, r2 * c1, r2 * c2) / n, both: r1 * c1 / n };
  }
  // Two clues with their overlap: B cells and d deposits where both are present.
  function pair(N, D, one, two, B, d) {
    var bad = function (t) { return { error: t }; }, A1 = one.B, A2 = two.B, d1 = one.d, d2 = two.d, e = 1e-9 * N;
    if (!(B >= 0) || B > Math.min(A1, A2) + e) return bad('The shared area cannot be larger than either clue.');
    if (B < A1 + A2 - N - e) return bad('The shared area is too small: together these clues are larger than the study area.');
    if (!(d >= 0) || d % 1 || d > Math.min(d1, d2)) return bad('The shared deposits must be a whole number, and not more than on either clue.');
    if (d < d1 + d2 - D) return bad('The shared deposits are too few: at least ' + (d1 + d2 - D) + ' must be on both clues.');
    var parts = [[1, 1, B, d], [1, 0, A1 - B, d1 - d], [0, 1, A2 - B, d2 - d], [0, 0, N - A1 - A2 + B, D - d1 - d2 + d]];
    for (var i = 0; i < 4; i++) if (parts[i][3] > Math.max(0, parts[i][2]) + e) return bad('One part of the ground would hold more deposits than cells. Check the shared area and the shared deposits.');
    var W = [weights(N, D, A1, d1), weights(N, D, A2, d2)], w = W[0].error ? W[0] : W[1]; if (w.error) return bad('One of the two clues has no weights yet: ' + w.error);
    var rows = parts.map(function (q) { var p = posterior(N, D, W, [q[0], q[1]]); return { cells: Math.max(0, q[2]), deposits: q[3], p: p.p, s: p.s }; });
    return { rows: rows, chi: chi2(d, d1 - d, d2 - d, D - d1 - d2 + d), all: omnibus(rows, D) };
  }

  /* ---------- a pasted table: name, area, deposits ---------- */
  function table(text) {
    var rows = [], bad = [], head = '', cols = 0;
    String(text).replace(/^\ufeff/, '').split(/\r?\n/).forEach(function (l, k) {
      if (!l.trim()) return;
      var p = l.indexOf('\t') >= 0 ? l.split('\t') : l.indexOf(';') >= 0 ? l.split(';') : l.indexOf(',') >= 0 ? l.split(',') : l.trim().split(/\s+/), say = function (t) { bad.push('line ' + (k + 1) + ' (' + l.replace(/\s+/g, ' ').trim().slice(0, 28) + '): ' + t); };
      p = p.map(function (q) { return q.trim(); }); while (p.length > 2 && p[p.length - 1] === '') p.pop();
      if (!rows.length && !bad.length && !head && !p.slice(1).some(function (q) { return /\d/.test(q.replace(/k?m2/gi, '')); })) { head = l.trim(); return; }
      if (!/[\t;]/.test(l) && l.indexOf(',') >= 0 && p.length > 3) return say('too many commas. Write 1280, not 1,280, or paste from Excel');
      if (!/[\t;,]/.test(l) && p.length > 3) p = [p.slice(0, -2).join(' '), p[p.length - 2], p[p.length - 1]];
      if (p.length !== 3) return say('write a name, an area and a number of deposits');
      if (cols && cols !== p.length) return say('it has another number of columns');
      var a = number(p[1]), d = number(p[2]);
      if (isNaN(a)) return say('the area is not a number'); if (isNaN(d) || d % 1) return say('deposits must be a whole number');
      cols = p.length; rows.push({ name: p[0] || 'Class ' + (rows.length + 1), area: a, d: d });
    });
    return { rows: rows, bad: bad };
  }
  // how: 'sum' for running totals, 'each' for separate classes.
  function curve(area, unit, D, rows, how) {
    var N = area / unit, sumA = 0, sumD = 0, i;
    for (i = 0; i < rows.length; i++) {
      if (rows[i].area > area * (1 + 1e-9)) return { error: rows[i].name + ' is larger than the study area.' };
      if (rows[i].d > D) return { error: rows[i].name + ' has more deposits than the study area.' };
      if (how === 'sum' && i && (rows[i].area < rows[i - 1].area || rows[i].d < rows[i - 1].d)) return { error: rows[i].name + ' is smaller than the line above it. Running totals can only grow. If these are separate classes, choose that in the list.' };
      sumA += rows[i].area; sumD += rows[i].d;
    }
    if (how === 'each' && (sumA > area * 1.000001 || sumD > D)) return { error: 'The classes add up to more than the study area or its deposits. If each line includes the one before, choose running totals.' };
    var out = rows.map(function (r) { var w = weights(N, D, r.area / unit, r.d); return { name: r.name, area: r.area, d: r.d, w: w }; }), good = out.filter(function (r) { return !r.w.error; }), top = function (k) { return good.reduce(function (m, r) { return !m || r.w[k] > m.w[k] ? r : m; }, null); };
    return { rows: out, good: good.length, c: top('c'), st: top('st') };
  }
  // For the QGIS raster calculator: layers with 1 where the clue is present and 0 where it is absent.
  function formula(N, D, clues) {
    var n = function (v) { return (v < 0 ? '- ' : '+ ') + Math.abs(v).toFixed(5); }, seen = {};
    return '1 / (1 + 2.718281828 ^ (-1 * (' + [logit(D / N).toFixed(5)].concat(clues.map(function (c, i) {
      var id = c.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 24) || 'clue_' + (i + 1); if (seen[id]) id += '_' + (i + 1); seen[id] = 1;
      return n(c.w.wm) + ' ' + n(c.w.c) + ' * "' + id + '@1"';
    })).join(' ') + ')))';
  }
  function cell(v) { v = String(v); if (/^[=+\-@\t\r]/.test(v) && isNaN(+v)) v = "'" + v; return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
  function csv(rows) { return '\ufeff' + rows.map(function (r) { return r.map(cell).join(','); }).join('\r\n') + '\r\n'; }

  var api = { number: number, erfc: erfc, weights: weights, posterior: posterior, omnibus: omnibus, chi2: chi2, pair: pair, table: table, curve: curve, formula: formula, csv: csv, logit: logit, prob: prob };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }

  /* ---------- page ---------- */
  var $ = function (id) { return document.getElementById(id); }; if (!$('woe')) return;
  function el(tag, text, cls) { var e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; }
  function put(box, items) { box.textContent = ''; items.forEach(function (i) { if (i) box.appendChild(i); }); }
  function msg(t) { return el('p', t, 'calc__msg'); }
  function f(v, n) { var s = v.toFixed(n == null ? 2 : n); return /^-0\.?0*$/.test(s) ? s.slice(1) : s; }
  function sig(v) { return v >= 100 ? String(Math.round(v)).replace(/\B(?=(\d{3})+$)/g, ',') : String(+v.toPrecision(3)); }
  function chance(p) { return p > 0.1 ? f(100 * p, 0) + '%' : '1 in ' + sig(1 / p); }
  function grid(head, rows, cls) {
    var w = el('div', null, 'table-wrap'), t = el('table', null, 'table calc__table table--article' + (cls || '')), h = el('tr'), b = el('tbody'), th = el('thead');
    head.forEach(function (c) { h.appendChild(el('th', c)); }); th.appendChild(h); t.appendChild(th); t.appendChild(b); w.appendChild(t); w.style.marginTop = '1rem'; w.tabIndex = 0; w.setAttribute('role', 'region'); w.setAttribute('aria-label', 'Table of results');
    rows.forEach(function (r) { var tr = el('tr'); r.forEach(function (c, i) { tr.appendChild(el(i ? 'td' : 'th', c, i && /^[-\d]/.test(c) ? 'num' : '')); }); b.appendChild(tr); });
    return w;
  }
  function save(data, type, name) { var u = URL.createObjectURL(new Blob([data], { type: type })), a = el('a'); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 5000); }
  function ground(pre) {
    var a = number($(pre + '-area').value), u = number($(pre + '-unit').value), d = number($(pre + '-dep').value);
    if (!(a > 0)) return { error: 'Type the study area in square kilometres, for example 2000.' };
    if (!(u > 0)) return { error: 'Type the size of one cell in square kilometres, for example 1.' };
    if (!(d >= 2) || d % 1) return { error: 'Type the number of known deposits, a whole number of 2 or more.' };
    if (a / u <= d) return { error: 'There are as many deposits as cells. Use a smaller unit cell.' };
    return { area: a, unit: u, N: a / u, D: d };
  }

  var list = $('woe-clues'), MAX = 6, state = null;
  function lines() { return Array.prototype.slice.call(list.querySelectorAll('.woe__clue')); }
  function link(row, i) { row.querySelectorAll('[data-k]').forEach(function (e) { var id = 'woe-' + e.getAttribute('data-k') + '-' + (i + 1); e.id = id; e.parentNode.querySelector('label').htmlFor = id; }); row.querySelector('legend').textContent = 'Clue ' + (i + 1); }
  function link2() { var L = lines(); L.forEach(link); $('woe-add').disabled = L.length >= MAX; $('woe-less').disabled = L.length <= 1; }
  function verdict(w) {
    if (w.c < 0) return w.st <= -1.5 ? 'Fewer deposits than chance. Use it the other way round' : 'No clear link';
    return w.st >= 2 ? 'Clear link' : w.st >= 1.5 ? 'Weak link' : 'Could be chance';
  }
  function run() {
    var out = $('woe-out'), g = ground('woe'), L = lines(), notes = []; state = null; $('woe-save').hidden = true;
    if (g.error) { put(out, [msg(g.error)]); overlap(null); return; }
    var clues = L.map(function (r, i) {
      var v = function (k) { return r.querySelector('[data-k="' + k + '"]').value; }, c = { k: i, name: v('name').trim().slice(0, 60) || 'Clue ' + (i + 1), area: number(v('area')), d: number(v('dep')), state: { p: 1, a: 0, u: null }[v('state')] };
      c.B = c.area / g.unit;
      c.w = isNaN(c.area) ? { error: 'the area is not a number.' } : isNaN(c.d) || c.d % 1 ? { error: 'deposits must be a whole number.' } : weights(g.N, g.D, c.B, c.d);
      if (c.w.error) notes.push(msg(c.name + ': ' + c.w.error + ' It is left out below.')); return c;
    }), good = clues.filter(function (c) { return !c.w.error; });
    if (!good.length) { put(out, notes); overlap(null); return; }
    var W = good.map(function (c) { return c.w; }), prior = g.D / g.N, q = posterior(g.N, g.D, W, good.map(function (c) { return c.state; })), big = el('p', null, 'calc__big'), times = q.p / prior;
    big.appendChild(el('b', chance(q.p))); big.appendChild(el('span', 'per cell, if the clues are independent'));
    state = { g: g, clues: good, all: clues };
    put(out, notes.concat([big,
      el('p', 'Before any clue (the prior): ' + chance(prior) + '. The clues you set make this cell ' + (times >= 1 ? sig(times) + ' times more likely' : sig(1 / times) + ' times less likely') + ' than the average cell. Standard deviation of the result: ' + f(100 * q.s / q.p, 0) + '% of its value, from the small number of deposits alone.'),
      grid(['Clue', 'W+', 'W-', 'Contrast C', 's(C)', 'C / s(C)', 'Reading'], good.map(function (c) { return [c.name, f(c.w.wp), f(c.w.wm), f(c.w.c), f(c.w.sc), f(c.w.st), verdict(c.w)]; }), ' table--wide')]));
    var combos = []; for (var m = 0; good.length <= 4 && m < 1 << good.length; m++) { var st = good.map(function (c, i) { return m >> i & 1 ? 0 : 1; }), r = posterior(g.N, g.D, W, st); combos.push({ st: st, p: r.p, s: r.s }); }
    state.combos = combos.sort(function (a, b) { return b.p - a.p; });
    var more = $('woe-more'); put(more, []);
    if (combos.length) { more.appendChild(grid(good.map(function (c) { return c.name; }).concat(['Chance per cell', 'Against the average']), combos.map(function (c) { return c.st.map(function (x) { return x ? 'present' : 'absent'; }).concat([chance(c.p), '\u00d7 ' + sig(c.p / prior)]); }), ' table--wide')); }
    else more.appendChild(el('p', 'The table of all combinations is shown for up to four clues.'));
    $('woe-formula').textContent = formula(g.N, g.D, good); $('woe-details').hidden = false; $('woe-save').hidden = false; overlap(good);
  }

  // want: the two clues the reader chose. typed: the two clues the shared numbers were typed for. Both hold line numbers, so a clue that drops out never hands its numbers to another pair.
  var want = [0, 1], typed = [0, 1];
  function overlap(good) {
    var box = $('woe-pair'), a = $('woe-p1'), b = $('woe-p2'), out = $('woe-pout'); if (!good) $('woe-details').hidden = true;
    box.hidden = !good || good.length < 2; if (box.hidden) return;
    [a, b].forEach(function (s, k) { var names = good.map(function (c, i) { return i + ':' + c.name; }).join('|'); if (s.getAttribute('data-n') !== names) { s.textContent = ''; good.forEach(function (c, i) { var o = el('option', c.name); o.value = i; s.appendChild(o); }); s.setAttribute('data-n', names); } });
    var at = want.map(function (k) { for (var i = 0; i < good.length; i++) if (good[i].k === k) return i; return -1; });
    [0, 1].forEach(function (j) { if (at[j] < 0) for (var i = 0; i < good.length; i++) if (at.indexOf(i) < 0) { at[j] = i; break; } }); a.value = at[0]; b.value = at[1];
    if (a.value === b.value) { put(out, [msg('Choose two different clues.')]); return; }
    var g = state.g, one = good[+a.value], two = good[+b.value], same = typed.indexOf(one.k) >= 0 && typed.indexOf(two.k) >= 0, ar = number($('woe-parea').value), d = number($('woe-pdep').value);
    if (!same) { put(out, [msg('The area and deposits above were typed for another pair. Type them again for ' + one.name + ' and ' + two.name + '.')]); return; }
    if (isNaN(ar) || isNaN(d)) { put(out, [msg('Type the area and the number of deposits where both clues are present.')]); return; }
    var r = pair(g.N, g.D, one, two, ar / g.unit, d); if (r.error) { put(out, [msg(r.error)]); return; }
    var both = r.rows[0], real = both.cells > 0 ? both.deposits / both.cells : 0, t = r.all, high = t.ratio > 1.15 || t.z > 1.645, low = t.ratio < 0.85, dep = r.chi && r.chi.p < 0.05, L = el('p', null, 'calc__line'); L.appendChild(el('b', high ? 'Counted twice: ' : low ? 'Too low: ' : dep ? 'Not independent: ' : 'No clear problem: '));
    L.appendChild(document.createTextNode(high ? 'these two clues partly say the same thing, and the map would promise too much.' : low ? 'these two clues work against each other, and the map would promise too little.' : dep ? 'the known deposits link these clues, though the total still fits.' : 'these numbers do not show that the two clues repeat each other.'));
    put(out, [L,
      el('p', 'Deposits the two clues predict over the whole area: ' + f(t.T, 1) + '. Known deposits: ' + g.D + '. Ratio ' + f(t.ratio) + ' (a common limit is 1.15). Test of the difference: z = ' + f(t.z) + ', and 1.645 or more fails at 95%.'),
      both.cells > 0 ? el('p', 'Where both are present: the weights say ' + chance(both.p) + ' per cell. Your own count says ' + (real ? chance(real) : 'no deposit yet') + ' (' + both.deposits + ' in ' + sig(both.cells) + ' cells).') : null,
      r.chi ? el('p', 'Chi-square on the ' + g.D + ' deposits: ' + f(r.chi.x2) + ', p = ' + (r.chi.p < 0.001 ? 'less than 0.001' : f(r.chi.p, 3)) + '. Deposits on both clues: ' + d + ', where independent clues would share about ' + f(r.chi.both, 1) + '.' + (r.chi.low < 5 ? ' One expected count is ' + f(r.chi.low, 1) + ', below 5, so do not rely on this chi-square.' : '')) : null]);
  }

  $('woe-add').addEventListener('click', function () { var L = lines(); if (L.length >= MAX) return; var n = L[0].cloneNode(true); n.querySelectorAll('input').forEach(function (e) { e.value = ''; }); n.querySelector('select').value = 'u'; list.appendChild(n); link2(); run(); n.querySelector('input').focus(); });
  $('woe-less').addEventListener('click', function () { var L = lines(); if (L.length > 1) L[L.length - 1].remove(); link2(); run(); });
  var pairOf = function () { return [$('woe-p1'), $('woe-p2')].map(function (s) { var c = state && state.clues[+s.value]; return c ? c.k : -1; }); };
  ['woe-p1', 'woe-p2'].forEach(function (i) { ['input', 'change'].forEach(function (e) { $(i).addEventListener(e, function () { want = pairOf(); }); }); });
  ['woe-parea', 'woe-pdep'].forEach(function (i) { $(i).addEventListener('input', function () { want = typed = pairOf(); }); });
  $('woe').addEventListener('input', run); $('woe').addEventListener('change', run);
  $('woe-csv').addEventListener('click', function () {
    if (!state) return; var g = state.g, R = [['study area km2', g.area], ['unit cell km2', g.unit], ['deposits', g.D], ['prior probability', g.D / g.N], [], ['clue', 'area km2', 'deposits on it', 'W+', 's(W+)', 'W-', 's(W-)', 'contrast C', 's(C)', 'C / s(C)']];
    state.clues.forEach(function (c) { R.push([c.name, c.area, c.d].concat([c.w.wp, c.w.sp, c.w.wm, c.w.sm, c.w.c, c.w.sc, c.w.st].map(function (v) { return v.toFixed(4); }))); });
    if (state.combos.length) { R.push([], state.clues.map(function (c) { return c.name; }).concat(['posterior probability', 'standard deviation'])); state.combos.forEach(function (c) { R.push(c.st.map(function (x) { return x ? 'present' : 'absent'; }).concat([c.p.toPrecision(6), c.s.toPrecision(6)])); }); }
    save(csv(R), 'text/csv', 'weights-of-evidence.csv');
  });
  $('woe-copy').addEventListener('click', function () { var b = this, say = function (t) { b.textContent = t; setTimeout(function () { b.textContent = 'Copy the formula'; }, 1800); }; if (navigator.clipboard) navigator.clipboard.writeText($('woe-formula').textContent).then(function () { say('Copied'); }, function () { say('Select it and copy'); }); else say('Select it and copy'); });

  /* ---------- best cut-off ---------- */
  var EX = {
    ns: { area: '2942', dep: '68', how: 'sum', text: '<0.25, 260, 15\n0.50, 617, 30\n0.75, 813, 37\n1.00, 998, 43\n1.25, 1280, 51\n1.50, 1497, 54\n1.75, 1643, 55\n2.00, 1848, 57\n2.25, 2009, 59\n2.50, 2133, 60\n2.75, 2229, 61\n3.00, 2343, 61' },
    qc: { area: '177778', dep: '179', how: 'each', text: '24 to 49, 417, 22\n15 to 23, 4096, 63\n9 to 14, 18799, 54\n4 to 8, 64891, 40\n1 to 3, 89575, 0' }
  }, cur = null, wide = 0;
  function chart(c, W, how) {
    var good = c.rows.filter(function (r) { return !r.w.error; }), H = 330, L = 46, R = 14, T = 40, B = 58, lo = 0, hi = 0, s = '', esc = function (t) { return String(t).replace(/[&<>"]/g, function (q) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[q]; }); };
    good.forEach(function (r) { lo = Math.min(lo, r.w.c - r.w.sc); hi = Math.max(hi, r.w.c + r.w.sc); });
    var step = [0.1, 0.2, 0.5, 1, 2, 5].filter(function (q) { return (hi - lo) / q <= 6; })[0] || 10; lo = Math.floor(lo / step + 1e-9) * step; hi = Math.ceil(hi / step - 1e-9) * step;
    var x = function (i) { return L + (i + 0.5) / good.length * (W - L - R); }, y = function (v) { return T + (hi - v) / (hi - lo) * (H - T - B); };
    for (var v = lo; v <= hi + 1e-9; v += step) s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v).toFixed(1) + '" y2="' + y(v).toFixed(1) + '" stroke="' + (Math.abs(v) < 1e-9 ? '#8b9aa3' : '#243036') + '"/><text x="' + (L - 8) + '" y="' + (y(v) + 5).toFixed(1) + '" text-anchor="end" fill="#aab6bd">' + f(v, step < 1 ? 1 : 0) + '</text>';
    if (how === 'sum') s += '<polyline fill="none" stroke="#7cc4a3" stroke-width="2" points="' + good.map(function (r, i) { return x(i).toFixed(1) + ',' + y(r.w.c).toFixed(1); }).join(' ') + '"/>';
    var longest = Math.max.apply(null, good.map(function (r) { return Math.min(12, r.name.length); })), every = Math.max(1, Math.ceil((longest * 8 + 10) / ((W - L - R) / good.length))), best = good.indexOf(c.c);
    good.forEach(function (r, i) {
      var g = i === best ? '#f4dea5' : '#7cc4a3', X = x(i).toFixed(1); s += '<line x1="' + X + '" x2="' + X + '" y1="' + y(r.w.c + r.w.sc).toFixed(1) + '" y2="' + y(r.w.c - r.w.sc).toFixed(1) + '" stroke="' + g + '" stroke-width="1.5" opacity=".65"/><circle cx="' + X + '" cy="' + y(r.w.c).toFixed(1) + '" r="' + (i === best ? 6.5 : 4.5) + '" fill="' + g + '"/>';
      if (i === best || (i % every === 0 && Math.abs(i - best) >= every)) s += '<text x="' + X + '" y="' + (H - B + 22) + '" text-anchor="middle" fill="' + (i === best ? '#f4dea5' : '#aab6bd') + '">' + esc(r.name.slice(0, 12)) + '</text>';
    });
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" font-family="Arial, sans-serif" font-size="14" role="img" aria-label="Contrast for each class. The highest is ' + esc(c.c.name) + ', ' + f(c.c.w.c) + '."><rect width="' + W + '" height="' + H + '" fill="#0c1214"/><text x="12" y="24" fill="#e8eef0">Contrast C, with one s(C) each way</text>' + s + '<text x="' + (W - R) + '" y="' + (H - 10) + '" text-anchor="end" fill="#aab6bd">' + (how === 'sum' ? 'Everything up to this line' : 'Each class on its own') + '</text></svg>';
  }
  function room() { return Math.max(250, Math.min(760, Math.floor($('woc-plot').clientWidth || 600))); }
  function paint() { wide = room(); $('woc-plot').innerHTML = chart(cur.c, wide, cur.how); }   // chart() escapes the class names
  function cut() {
    var out = $('woc-out'), g = ground('woc'), how = $('woc-how').value, t = table($('woc-data').value); cur = null; $('woc-save').hidden = true; $('woc-plot').textContent = '';
    if (g.error) { put(out, [msg(g.error)]); return; }
    var notes = t.bad.length ? [msg('Left out: ' + t.bad.slice(0, 4).join('; ') + (t.bad.length > 4 ? '; and ' + (t.bad.length - 4) + ' more' : '') + '.')] : [];
    if (!t.rows.length) { put(out, notes.length ? notes : [msg('Paste at least one line: name, area, deposits.')]); return; }
    var c = curve(g.area, g.unit, g.D, t.rows, how); if (c.error) { put(out, notes.concat([msg(c.error)])); return; }
    var lost = c.rows.filter(function (r) { return r.w.error; }); if (lost.length) notes.push(el('p', 'No weights for ' + lost.slice(0, 4).map(function (r) { return r.name; }).join(', ') + (lost.length > 4 ? ' and ' + (lost.length - 4) + ' more' : '') + ': ' + lost[0].w.error));
    if (!c.good) { put(out, notes); return; }
    cur = { c: c, how: how, g: g }; $('woc-save').hidden = false; paint();
    var L = el('p', null, 'calc__line'), same = c.c === c.st, pos = c.c.w.c > 0;
    L.appendChild(el('b', pos ? c.c.name : 'No useful class')); L.appendChild(document.createTextNode(pos ? (how === 'sum' ? ' is the cut-off with the highest contrast: C = ' : ' has the highest contrast: C = ') + f(c.c.w.c, 3) + ', C / s(C) = ' + f(c.c.w.st) + '.' : ': no class holds more deposits than chance.'));
    put(out, notes.concat([L, pos ? el('p', (c.c.w.st < 1.5 ? 'C / s(C) is below 1.5, so this peak could be chance. ' : '') + (same ? 'It is also the class with the highest C / s(C), so the choice is easy.' : 'The highest C / s(C) is at ' + c.st.name + ' (' + f(c.st.w.st) + '). When the two differ, take the one that makes geological sense, and say which you took.')) : null,
      grid(['Class', 'Area', 'Deposits', 'W+', 'W-', 'C', 's(C)', 'C / s(C)'], c.rows.map(function (r) { return [r.name, String(r.area), String(r.d)].concat(r.w.error ? ['n/a', 'n/a', 'n/a', 'n/a', 'n/a'] : [f(r.w.wp, 3), f(r.w.wm, 3), f(r.w.c, 3), f(r.w.sc, 3), f(r.w.st)]); }), ' table--wide')]));
  }
  function load(k) { var e = EX[k]; $('woc-area').value = e.area; $('woc-unit').value = '1'; $('woc-dep').value = e.dep; $('woc-how').value = e.how; $('woc-data').value = e.text; cut(); }
  $('woc').addEventListener('input', cut); $('woc').addEventListener('change', cut); $('woc-ns').addEventListener('click', function () { load('ns'); }); $('woc-qc').addEventListener('click', function () { load('qc'); });
  $('woc-csv').addEventListener('click', function () { if (cur) save(csv([['class', 'area km2', 'deposits', 'W+', 's(W+)', 'W-', 's(W-)', 'contrast C', 's(C)', 'C / s(C)']].concat(cur.c.rows.map(function (r) { return [r.name, r.area, r.d].concat(r.w.error ? ['', '', '', '', '', '', ''] : [r.w.wp, r.w.sp, r.w.wm, r.w.sm, r.w.c, r.w.sc, r.w.st].map(function (v) { return v.toFixed(4); })); }))), 'text/csv', 'contrast-table.csv'); });
  $('woc-svg').addEventListener('click', function () { if (cur) save(chart(cur.c, 760, cur.how), 'image/svg+xml', 'contrast-curve.svg'); });
  $('woc-png').addEventListener('click', function () {
    if (!cur) return; var u = URL.createObjectURL(new Blob([chart(cur.c, 760, cur.how)], { type: 'image/svg+xml' })), im = new Image();
    im.onload = function () { var k = el('canvas'); k.width = 2280; k.height = 990; k.getContext('2d').drawImage(im, 0, 0, 2280, 990); URL.revokeObjectURL(u); k.toBlob(function (b) { save(b, 'image/png', 'contrast-curve.png'); }, 'image/png'); }; im.src = u;
  });
  window.addEventListener('resize', function () { if (cur && room() !== wide) paint(); });
  link2(); run(); cut();
})(this);
