/* GeoMind AI, 2026: grade converter, metal equivalent and break-even cut-off grade. Everything runs in the browser; nothing is sent.
   Pound, ton and troy ounce: NIST Handbook 44, Appendix C (exact by definition). */
(function (root) {
  'use strict';
  var OZ = 31.1034768, SHORT = 0.90718474, LONG = 1.0160469088, LB = 453.59237;   // grams, tonnes, tonnes, grams
  // g: grams of metal per tonne of rock in one unit
  var UNITS = [
    { id: 'gt', name: 'g/t', g: 1 }, { id: 'ppm', name: 'ppm', g: 1 }, { id: 'ppb', name: 'ppb', g: 0.001 }, { id: 'pct', name: '%', g: 10000 }, { id: 'kgt', name: 'kg/t', g: 1000 },
    { id: 'ozst', name: 'troy oz per short ton', g: OZ / SHORT }, { id: 'ozlt', name: 'troy oz per long ton', g: OZ / LONG }, { id: 'ozt', name: 'troy oz per tonne', g: OZ }, { id: 'dwt', name: 'pennyweight per short ton', g: OZ / SHORT / 20 }
  ];
  var PRICE = [{ id: 'oz', name: 'per troy oz', g: OZ }, { id: 'lb', name: 'per pound', g: LB }, { id: 'kg', name: 'per kg', g: 1000 }, { id: 't', name: 'per tonne', g: 1e6 }];
  function find(list, id) { for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i]; throw new Error('Unknown unit ' + id); }
  function convert(v, from, to) { return v * find(UNITS, from).g / find(UNITS, to).g; }

  // Five figures, never as 2.9e-5.
  function fmt(v, figures) {
    if (!isFinite(v)) return '';
    if (v === 0) return '0';
    var n = figures || 5, places = n - 1 - Math.floor(Math.log(Math.abs(v)) / Math.LN10 + 1e-12);
    var s = Number(v.toPrecision(n)).toFixed(Math.max(0, Math.min(20, places)));
    return s.indexOf('.') < 0 ? s : s.replace(/0+$/, '').replace(/\.$/, '');
  }

  // Reads one typed number. Gives {value} or {error}.
  function number(text) {
    var s = String(text).replace(/[\u00a0\u202f]/g, ' ').replace(/\u2212/g, '-').trim();
    if (!s) return { error: 'empty' };
    if (/^-?[1-9]\d{0,2},\d{3}$/.test(s)) return { error: '"' + s + '" can be read two ways: a thousands comma or a decimal comma. Type it without the comma.' };
    if (/^-?\d{1,3}(,\d{3})+\.\d+$/.test(s) || /^-?[1-9]\d{0,2}(,\d{3}){2,}$/.test(s)) s = s.replace(/,/g, '');
    else if (/^-?\d*,\d+$/.test(s)) s = s.replace(',', '.');
    if (!/^-?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(s)) return { error: '"' + s.slice(0, 30) + '" is not a number.' };
    var v = Number(s); return isFinite(v) ? { value: v } : { error: 'That number is too large.' };
  }

  // One assay. sign: '' or '<' or '>'. negative: 'flag' or 'limit' (-0.005 means below 0.005).
  function assay(text, negative) {
    var s = String(text).trim(), m = /^([<>])\s*(.*)$/.exec(s), n = number(m ? m[2] : s);
    if (n.error) return { error: n.error === 'empty' ? (m ? 'No number after ' + m[1] + '.' : 'empty') : n.error };
    if (n.value < 0) {
      if (m) return { error: 'A negative number after ' + m[1] + '.' };
      if (/^-9{2,}(\.\d+)?$/.test(s)) return { error: 'Looks like a "no result" code, not a grade.' };
      if (negative !== 'limit') return { error: 'Negative number: a code, not a grade.' };
      return { sign: '<', value: -n.value };
    }
    if (m && n.value === 0) return { error: 'A detection limit of zero is not possible.' };
    return { sign: m ? m[1] : '', value: n.value };
  }
  function convertAssay(text, from, to, negative) {
    var a = assay(text, negative); if (a.error) return a;
    if (convert(a.value, from, 'gt') > 1e6) return { error: 'More than 100% metal. Check the unit.' };
    return { sign: a.sign, value: convert(a.value, from, to), text: a.sign + fmt(convert(a.value, from, to)) };
  }

  // The unit a column heading names, if any.
  function headingUnit(h) {
    var s = ' ' + h.toLowerCase().replace(/[_()\[\],;:\t-]+/g, ' ') + ' ';
    if (/ ppb /.test(s)) return 'ppb'; if (/ ppm /.test(s)) return 'ppm'; if (/ (g\/t|gpt|g t) /.test(s)) return 'gt'; if (/ (%|pct|percent) |% /.test(s)) return 'pct'; if (/ kg\/t /.test(s)) return 'kgt';
    if (/ (opt|oz\/t|oz\/ton|oz\/st|ozt|oz ton) /.test(s)) return 'oz';
    return '';
  }

  // One line: a result, or a sample name and a result.
  // comma: true when the heading showed that a comma stands between the columns.
  function split(line, comma) {
    var clean = function (c) { return c.trim().replace(/^"([^"]*)"$/, '$1').trim(); }, s = line.replace(/[\u00a0\u202f]/g, ' '), p;
    if (/[\t;]/.test(s)) { p = s.split(/[\t;]/).map(clean); while (p.length > 1 && !p[p.length - 1]) { if (p.length === 2) break; p.pop(); } return p.length > 2 ? { error: 'More than two columns. Paste only the sample and one result.' } : p.length === 2 ? { id: p[0], raw: p[1] } : { id: '', raw: p[0] }; }
    s = clean(s);
    if (comma && /^[^,]*,[^,]*$/.test(s)) { p = s.split(',').map(clean); return { id: p[0], raw: p[1] }; }
    if (/^[<>]?\s*-?\d*[.,]?\d+\.?$/.test(s) || /^[<>]?\s*-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) return { id: '', raw: s };
    if (/^\d{1,3}( \d{3})+([.,]\d+)?$/.test(s)) return { error: 'Not clear if this is one number with spaces or two. Remove the space or use a tab.' };
    if (s.indexOf(',') >= 0) { p = s.split(',').map(clean); return p.length > 2 ? { error: 'More than one comma. Use a tab or ; between sample and result.' } : { id: p[0], raw: p[1] }; }
    var m = /^(.*\S)\s+([<>]?\s*\S+)$/.exec(s.replace(/([<>])\s+/g, '$1'));
    if (m) return /^[<>]?-?\d*\.\d+$/.test(m[1]) ? { error: 'Two results on one line, or a unit after the number. Paste one result per line.' } : { id: m[1], raw: m[2] };
    return { id: '', raw: s };
  }
  function column(text, from, to, negative) {
    var lines = String(text).replace(/\r\n?/g, '\n').replace(/\s+$/, '').split('\n'), rows = [], heading = '', seen = false, good = 0, limits = 0, bad = 0, top = 0;
    if (lines.length > 100000) return { error: 'More than 100,000 lines. Split the list first.' };
    var full = lines.filter(function (l) { return l.trim(); }), top1 = (full[0] || '').split(','), named = top1.length === 2 && !/[\t;]/.test(full[0]) && top1.every(function (c) { return /[a-z]/i.test(c) && !/^\s*"?[<>]?-?[.,]?\d/.test(c); }) && !/^[\s"(\[]*(ppb|ppm|g\/t|gpt|%|pct|percent|kg\/t|opt|oz\/t|oz\/ton|oz\/st)[\s")\]]*$/i.test(top1[1]);
    // Without such a heading, 100234,5 can be a sample number and a result, or one number with a decimal comma. So can 1,5 then 2,12 then 3,480.
    var pairs = named ? [] : full.map(function (l) { return /^\s*(\d+),(\d+)\s*$/.exec(l); }).filter(Boolean), count = pairs.length > 2 && pairs.every(function (m, i) { return !i || +m[1] === +pairs[i - 1][1] + 1; });
    if (count || pairs.some(function (m) { return m[1].length > 3; })) return { error: 'A line such as "' + pairs[0][0].trim() + '" can be a sample number and a result, or one number with a decimal comma. For two columns, use a tab or ; between them, or add a heading such as Sample,Au. For one column, use a point as the decimal sign.' };
    lines.forEach(function (line, k) {
      if (!line.trim()) { rows.push({ line: k + 1, id: '', raw: '', out: '', note: seen ? 'empty' : '' }); return; }
      var c = split(line, named), r = c.error ? { error: c.error } : convertAssay(c.raw, from, to, negative);
      if (!seen && r.error && /[a-z%]/i.test(line) && !/^(nd|na|n\/a|bdl|tr|trace|nil|nss|nr|is|lnr)$/i.test((c.raw || '').trim()) && !/^[<>]?-?[.,]?\d/.test((c.raw || line).trim())) { heading = line.trim(); seen = true; rows.push({ line: k + 1, id: c.id || '', raw: c.error ? line.trim() : c.raw, out: '', note: 'heading', head: true }); return; }
      seen = true;
      if (r.error) { if (r.error !== 'empty') bad++; rows.push({ line: k + 1, id: c.id || '', raw: c.error ? line.trim() : c.raw, out: '', note: r.error }); return; }
      good++; if (r.sign) limits++; else top = Math.max(top, r.value);
      rows.push({ line: k + 1, id: c.id, raw: c.raw, out: r.text, note: r.sign === '<' ? 'below detection' : r.sign === '>' ? 'above the upper limit' : '' });
    });
    var hu = headingUnit(heading), out = { rows: rows, good: good, limits: limits, bad: bad, top: top, heading: heading };
    if (!good && !bad) return { error: 'Paste at least one result.' };
    if (hu && hu !== from && !(/^(gt|ppm)$/.test(hu) && /^(gt|ppm)$/.test(from)) && !(hu === 'oz' && /^oz/.test(from))) out.warning = 'The heading "' + heading.slice(0, 60) + '" does not match the unit you chose, ' + find(UNITS, from).name + '. Check it before you use the result.';
    return out;
  }
  function cell(s) {   // CSV: quotes where needed, and text that a spreadsheet would run as a formula gets a leading '
    s = String(s); if (/^[=+\-@\t\r]/.test(s) && number(s).error) s = "'" + s;
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function csv(r, from, to) {
    var rows = [['Line', 'Sample', 'Original (' + find(UNITS, from).name + ')', 'Converted (' + find(UNITS, to).name + ')', 'Note']];
    r.rows.forEach(function (q) { if (!q.head) rows.push([q.line, q.id, q.raw, q.out, q.note]); });
    return rows.map(function (x) { return x.map(cell).join(','); }).join('\r\n') + '\r\n';
  }

  // ---------- metal equivalent ----------
  // list: [{name, grade, unit, price, per, rec}], the first one is the metal everything is expressed in. rec in percent.
  function equivalent(list) {
    if (list.length < 2) return { error: 'Fill in at least two metals.' };
    var i, m, worth = [];
    for (i = 0; i < list.length; i++) {
      m = list[i];
      if (!(m.grade >= 0) || convert(m.grade, m.unit, 'gt') > 1e6) return { error: m.name + ': the grade must lie between zero and 100%.' };
      if (!(m.price > 0)) return { error: m.name + ': the price must be above zero.' };
      if (!(m.rec > 0 && m.rec <= 100)) return { error: m.name + ': the recovery must be above 0 and not more than 100%.' };
      if (m.rec <= 1) return { error: m.name + ': a recovery of ' + m.rec + '% is too low to be true. Type 90 for 90%, not 0.9.' };
      worth.push(find(UNITS, m.unit).g * m.price / find(PRICE, m.per).g);      // money in one unit of grade, per tonne, before recovery
    }
    var b = list[0], sum = 0, plain = 0, parts = list.map(function (m, k) {
      var f = worth[k] * m.rec / (worth[0] * b.rec), p = { name: m.name, unit: m.unit, grade: m.grade, factor: k ? f : 1, adds: m.grade * (k ? f : 1) };
      sum += p.adds; plain += m.grade * (k ? worth[k] / worth[0] : 1); return p;
    });
    if (!(sum > 0)) return { error: 'All grades are zero.' };
    var most = parts.reduce(function (a, p) { return p.adds > a.adds ? p : a; });
    parts.forEach(function (p) { p.share = p.adds / sum; });
    return { value: sum, unit: b.unit, parts: parts, plain: plain, most: most.name, baseLeads: most.adds <= parts[0].adds * (1 + 1e-12) };
  }

  // ---------- break-even cut-off grade ----------
  // o: price, per, sell (same unit as price), royalty %, rec %, mining, process, admin (money per ton of ore), ton 't' or 'st'
  function cutoff(o) {
    var bad = [['price', 'The metal price'], ['sell', 'The selling cost'], ['mining', 'The mining cost'], ['process', 'The processing cost'], ['admin', 'The site overhead']].filter(function (f) { return !(o[f[0]] >= 0); })[0];
    if (bad) return { error: bad[1] + ' must be zero or more.' };
    if (!(o.price > 0)) return { error: 'The metal price must be above zero.' };
    if (!(o.rec > 0 && o.rec <= 100)) return { error: 'The recovery must be above 0 and not more than 100%.' };
    if (!(o.royalty >= 0 && o.royalty < 100)) return { error: 'The royalty must be 0 or more and below 100%.' };
    if (!(o.price > o.sell)) return { error: 'Selling costs are as high as the price, so no grade can pay.' };
    var worth = (o.price - o.sell) * (1 - o.royalty / 100) * (o.rec / 100) / find(PRICE, o.per).g, k = o.ton === 'st' ? SHORT : 1;   // money from 1 g/t in a tonne
    var all = (o.mining + o.process + o.admin) / k, rest = (o.process + o.admin) / k;
    if (!(all > 0)) return { error: 'Type at least one cost above zero.' };
    if (all / worth > 1e6) return { error: 'The answer is more than 100% metal. Check the price unit and the costs.' };
    return { full: all / worth, discard: rest / worth, worth: worth, cost: all, rest: rest };
  }

  var api = { UNITS: UNITS, PRICE: PRICE, convert: convert, fmt: fmt, number: number, assay: assay, convertAssay: convertAssay, headingUnit: headingUnit, split: split, column: column, cell: cell, csv: csv, equivalent: equivalent, cutoff: cutoff };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }

  // ---------- page wiring ----------
  var doc = root.document, $ = function (id) { return doc.getElementById(id); };
  function el(tag, text, cls) { var e = doc.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; }
  function add(p) { for (var i = 1; i < arguments.length; i++) p.appendChild(typeof arguments[i] === 'string' ? doc.createTextNode(arguments[i]) : arguments[i]); return p; }
  function clear(box) { while (box.firstChild) box.removeChild(box.firstChild); return box; }
  function fail(box, msg) { add(clear(box), el('p', msg, 'calc__msg')); }
  function big(text, unit) { return add(el('p', null, 'calc__big'), el('b', text), ' ', el('span', unit)); }
  function table(heads, rows, wide) {
    var t = el('table', null, 'table table--article calc__table ' + (wide ? 'table--wide' : 'table--fit')), hr = el('tr'), b = el('tbody');
    heads.forEach(function (h) { var th = el('th', h); th.scope = 'col'; add(hr, th); });
    rows.forEach(function (r) { var tr = el('tr'); r.forEach(function (c) { add(tr, el('td', c)); }); add(b, tr); });
    var w = el('div', null, 'table-wrap'); w.style.marginTop = '1rem'; return add(w, add(t, add(el('thead'), hr), b));
  }
  function options(sel, list, pick) { list.forEach(function (u) { var o = el('option', u.name); o.value = u.id; o.selected = u.id === pick; add(sel, o); }); }
  function listen(box, run) { box.addEventListener('input', run); box.addEventListener('change', run); run(); }
  function need(id, label) { var r = number($(id).value); if (r.error) throw new Error(label + ': ' + (r.error === 'empty' ? 'type a number.' : r.error)); return r.value; }
  function copy(text, button) {
    var said = button.textContent, done = function (ok) { button.textContent = ok ? 'Copied' : 'Could not copy'; setTimeout(function () { button.textContent = said; }, 1600); };
    var old = function () { var t = el('textarea', text), ok = false; t.style.position = 'fixed'; t.style.opacity = '0'; add(doc.body, t); t.select(); try { ok = doc.execCommand('copy'); } catch (e) { } doc.body.removeChild(t); button.focus(); done(ok); };
    if (root.navigator.clipboard && root.isSecureContext) root.navigator.clipboard.writeText(text).then(function () { done(true); }, old); else old();
  }
  function save(name, text) { var a = el('a'), u = URL.createObjectURL(new Blob(['\ufeff' + text], { type: 'text/csv' })); a.href = u; a.download = name; add(doc.body, a); a.click(); doc.body.removeChild(a); setTimeout(function () { URL.revokeObjectURL(u); }, 5000); }

  if ($('gc-one')) {
    options($('gc-unit'), UNITS, 'ppm');
    listen($('gc-one'), function () {
      var box = $('gc-out'), from = $('gc-unit').value, raw = $('gc-value').value, a;
      if (!raw.trim()) return fail(box, 'Type a grade.');
      a = assay(raw, 'flag'); if (a.error) return fail(box, a.error);
      if (convert(a.value, from, 'gt') > 1e6) return fail(box, 'More than 100% metal. Check the unit.');
      var main = from === 'gt' || from === 'ppm' ? 'ozst' : 'gt';
      clear(box); add(box, big(a.sign + fmt(convert(a.value, from, main)), find(UNITS, main).name));
      add(box, table(['Unit', 'Same grade'], UNITS.map(function (u) { return [u.name, a.sign + fmt(convert(a.value, from, u.id))]; })));
    });
  }

  if ($('gc-many')) {
    options($('gc-from'), UNITS, 'ozst'); options($('gc-to'), UNITS, 'gt'); var last = null;
    listen($('gc-many'), function () {
      var box = $('gc-list'), from = $('gc-from').value, to = $('gc-to').value, r = column($('gc-data').value, from, to, $('gc-neg').value);
      last = null; $('gc-save').hidden = true;
      if (r.error) return fail(box, r.error);
      last = { r: r, from: from, to: to }; $('gc-save').hidden = false; clear(box);
      if (r.warning) add(box, el('p', r.warning, 'calc__msg'));
      add(box, el('p', r.good + (r.good === 1 ? ' result' : ' results') + ' converted, ' + r.limits + ' of them limits (< or >). ' + r.bad + ' left blank.' + (r.good > r.limits ? ' Highest: ' + fmt(r.top) + ' ' + find(UNITS, to).name + '. Is that possible for this metal and this rock?' : '')));
      var show = r.rows.filter(function (q) { return !q.head; });
      add(box, table(['Sample', find(UNITS, to).name, 'Was, ' + find(UNITS, from).name, 'Note'], show.slice(0, 200).map(function (q) { return [q.id || 'line ' + q.line, q.out || 'blank', q.raw, q.note]; }), true));
      if (show.length > 200) add(box, el('p', 'The first 200 lines are shown. Copy and CSV hold all ' + show.length + '.'));
    });
    // One line out for every line in, so the column can be pasted beside the old one.
    $('gc-copy').addEventListener('click', function () { if (last) copy(last.r.rows.map(function (q) { return q.head ? find(UNITS, last.to).name : q.out; }).join('\n'), this); });
    $('gc-csv').addEventListener('click', function () { if (last) save('converted-grades.csv', csv(last.r, last.from, last.to)); });
  }

  if ($('me')) {
    var rows = [1, 2, 3, 4], grades = UNITS.filter(function (u) { return u.id !== 'ozlt' && u.id !== 'ozt' && u.id !== 'dwt'; }), note = '';
    var made = [['gt', 'oz'], ['pct', 't'], ['gt', 'oz'], ['pct', 't']];
    rows.forEach(function (n, i) { options($('me-u' + n), grades, made[i][0]); options($('me-w' + n), PRICE, made[i][1]); });
    var meRun = function () {
      var box = $('me-out'), list = [], r; note = ''; $('me-copy').hidden = true;
      try {
        rows.forEach(function (n) {
          var v = ['me-n', 'me-g', 'me-p', 'me-r'].map(function (k) { return $(k + n).value.trim(); }), name = v[0] || 'Metal ' + n;
          if (!v[1] && !v[2] && !v[3] && (n > 1 || !v[0])) { if (n === 1) throw new Error('Fill in metal 1, the one the answer is given in.'); return; }
          list.push({ name: name, grade: need('me-g' + n, name + ', grade'), unit: $('me-u' + n).value, price: need('me-p' + n, name + ', price'), per: $('me-w' + n).value, rec: need('me-r' + n, name + ', recovery') });
        });
        r = equivalent(list); if (r.error) throw new Error(r.error);
      } catch (e) { return fail(box, e.message); }
      var un = find(UNITS, r.unit).name, base = list[0].name;
      clear(box); add(box, big(fmt(r.value, 4), un + ' ' + base + ' equivalent'));
      add(box, table(['Metal', 'Grade', 'Factor', 'Adds (' + un + ')', 'Share'], r.parts.map(function (p) { return [p.name, fmt(p.grade) + ' ' + find(UNITS, p.unit).name, fmt(p.factor, 4), fmt(p.adds, 4), (p.share * 100).toFixed(0) + '%']; }), true));
      if (!r.baseLeads) add(box, el('p', r.most + ' adds more than ' + base + '. In most cases the equivalent should be given in the metal that adds most.', 'calc__msg'));
      if (list.every(function (m) { return m.rec === 100; })) add(box, el('p', 'Every recovery is 100%. No plant recovers everything, so this overstates or distorts the result.', 'calc__msg'));
      else add(box, el('p', 'If the recoveries were left out, the answer would be ' + fmt(r.plain, 4) + ' ' + un + '. That number is shown only so you can see what recovery does. Do not report it.'));
      note = base + ' equivalent = ' + r.parts.map(function (p, k) { return k ? '(' + p.name + ' ' + find(UNITS, p.unit).name + ' x ' + fmt(p.factor, 4) + ')' : p.name + ' ' + un; }).join(' + ') + ' = ' + fmt(r.value, 4) + ' ' + un + '.\nGrades: ' + list.map(function (m) { return m.name + ' ' + fmt(m.grade) + ' ' + find(UNITS, m.unit).name; }).join(', ') +
        '.\nAssumed prices: ' + list.map(function (m) { return m.name + ' ' + fmt(m.price, 8) + ' ' + find(PRICE, m.per).name; }).join(', ') + ' [currency, date and source].\nAssumed recoveries: ' + list.map(function (m) { return m.name + ' ' + fmt(m.rec) + '%'; }).join(', ') + ' [basis: test work, or similar deposits].';
      var pre = add(el('pre', null, 'code'), el('code', note)); pre.style.whiteSpace = 'pre-wrap'; pre.style.marginTop = '1rem';
      add(box, el('p', 'Text to put beside the number. Fill in the parts in square brackets:'), pre); $('me-copy').hidden = false;
    };
    $('me-copy').addEventListener('click', function () { copy(note, this); });
    $('me-clear').addEventListener('click', function () { rows.forEach(function (n) { ['me-n', 'me-g', 'me-p', 'me-r'].forEach(function (k) { $(k + n).value = ''; }); }); meRun(); $('me-n1').focus(); });
    listen($('me'), meRun);
  }

  if ($('co')) {
    options($('co-per'), PRICE, 'oz');
    listen($('co'), function () {
      var box = $('co-out'), r;
      try {
        r = cutoff({ price: need('co-price', 'Metal price'), per: $('co-per').value, sell: need('co-sell', 'Selling cost'), royalty: need('co-roy', 'Royalty'), rec: need('co-rec', 'Recovery'), mining: need('co-mine', 'Mining cost'), process: need('co-proc', 'Processing cost'), admin: need('co-adm', 'Site overhead'), ton: $('co-ton').value });
        if (r.error) throw new Error(r.error);
      } catch (e) { return fail(box, e.message); }
      var line = function (name, v) { return [name].concat(['gt', 'pct', 'ozst'].map(function (u) { return fmt(convert(v, 'gt', u), 3); })); };
      clear(box); add(box, big(fmt(r.full, 3), 'g/t break-even'));
      add(box, table(['Cut-off', 'g/t', '%', 'oz/short ton'], [line('Break-even', r.full), line('Pit discard', r.discard)]));
      add(box, el('p', 'Each g/t in the rock brings in ' + fmt(r.worth, 4) + ' per tonne after recovery, selling cost and royalty. The costs to cover are ' + fmt(r.cost, 4) + ' per tonne, or ' + fmt(r.rest, 4) + ' without mining.'));
    });
  }
})(typeof window !== 'undefined' ? window : this);
