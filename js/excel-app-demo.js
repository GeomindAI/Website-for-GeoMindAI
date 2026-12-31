/* GeoMind AI: the same made-up sample list as a spreadsheet and as an app with checks. Everything stays in the browser. */
(function (root) {
  'use strict';
  var HOLES = [{ id: 'EX-DD-01', depth: 60 }, { id: 'EX-DD-02', depth: 48 }];
  var SHEET = [['EX0101', 'EX-DD-01', '12.0', '13.5', '2026-07-03'], ['EX0102', 'EX-DD-01', '13.5', '15.0', '2026-07-03'], ['EX0103', 'EX-DD-01', '15.0', '16.5', '03/07/2026'], ['EX0103', 'EX-DD-01', '16.5', '18.0', '2026-07-03'], ['EX0105', 'EX DD 1', '18.0', '19.5', '2026-07-03'], ['EX0106', 'EX-DD-01', '21.0', '19.5', '2026-07-03'], ['EX0107', 'EX-DD-02', '47.0', '50.0', '2026-07-04'], ['EX0108', 'EX-DD-02', '10.0', '11.5', '2026-07-04'], ['EX0109', 'EX-DD-02', '11.0', '12.5', '2026-07-04'], ['EX0110', 'EX-DD-02', '12.5', '14.0', '2026-07-04']];
  function num(s) { s = String(s == null ? '' : s).trim(); if (/^-?\d+,\d+$/.test(s)) s = s.replace(',', '.'); return /^-?(\d+\.?\d*|\.\d+)$/.test(s) ? +s : NaN; }
  function plain(s) { return String(s).toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim().split(' ').map(function (p) { return p.replace(/^0+(?=\d)/, ''); }).join(''); }
  function goodDate(s) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s); if (!m) return false; var d = new Date(Date.UTC(+m[1], m[2] - 1, +m[3])); return +m[1] > 1950 && d.getUTCMonth() === m[2] - 1 && d.getUTCDate() === +m[3]; }
  // r: [sample, hole, from, to, date]. saved: records already in the app. used: sample numbers on earlier lines of the sheet. Returns the reasons to refuse it.
  function check(r, saved, used) {
    var why = [], id = String(r[0]).trim().toUpperCase(), hole = HOLES.filter(function (h) { return h.id === String(r[1]).trim(); })[0], a = num(r[2]), b = num(r[3]), date = String(r[4]).trim();
    if (!/^EX\d{4}$/.test(id)) why.push('The sample number must be EX and four digits.'); else if (saved.some(function (s) { return s.id === id; }) || (used || []).indexOf(id) >= 0) why.push('Sample number ' + id + ' is used already.');
    if (!hole) { var near = HOLES.filter(function (h) { return plain(h.id) === plain(r[1]); })[0]; why.push('There is no hole "' + String(r[1]).trim() + '".' + (near ? ' Did you mean ' + near.id + '?' : '')); }
    if (isNaN(a) || isNaN(b) || a < 0) why.push('From and to must be depths in metres.');
    else if (b <= a) why.push('The sample ends at ' + b + ' m, but starts at ' + a + ' m.');
    else if (hole) {
      if (b > hole.depth) why.push('The sample ends at ' + b + ' m, but ' + hole.id + ' is ' + hole.depth + ' m deep.');
      saved.filter(function (s) { return s.hole === hole.id && s.from < b - 1e-9 && s.to > a + 1e-9; }).slice(0, 1).forEach(function (s) { why.push('It overlaps ' + s.id + ', from ' + s.from + ' to ' + s.to + ' m.'); });
    }
    if (/^\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4}$/.test(date)) why.push('The date ' + date + ' can be read two ways. Pick it from the calendar.'); else if (!goodDate(date)) why.push(date ? '"' + date + '" is not a date.' : 'The date is missing.');
    return why;
  }
  function record(r) { return { id: String(r[0]).trim().toUpperCase(), hole: String(r[1]).trim(), from: num(r[2]), to: num(r[3]), date: String(r[4]).trim() }; }
  function move(sheet) { var saved = [], refused = [], used = []; sheet.forEach(function (r, i) { if (!r.join('').trim()) return; var why = check(r, saved, used); used.push(String(r[0]).trim().toUpperCase()); if (why.length) refused.push({ line: i + 2, r: r.slice(), why: why }); else saved.push(record(r)); }); return { saved: saved, refused: refused }; }
  function metres(list) { return Math.round(list.reduce(function (s, r) { return s + r.to - r.from; }, 0) * 1000) / 1000; }
  // What =SUM(to-from) would give: every line counts, right or wrong. Text gives an error, as in Excel.
  function sheetSum(sheet) { var rows = sheet.filter(function (r) { return r.join('').trim(); }), s = rows.reduce(function (t, r) { return t + num(r[3] || '0') - num(r[2] || '0'); }, 0); return { n: rows.length, m: isNaN(s) ? null : Math.round(s * 1000) / 1000 }; }
  function next(saved, refused) { var n = 100; saved.concat(refused.map(function (x) { return { id: String(x.r[0]) }; })).forEach(function (s) { var m = /^EX(\d{4})$/i.exec(s.id.trim()); if (m) n = Math.max(n, +m[1]); }); return n < 9999 ? 'EX' + ('000' + (n + 1)).slice(-4) : ''; }
  function lastTo(saved, hole) { return saved.reduce(function (m, s) { return s.hole === hole ? Math.max(m, s.to) : m; }, 0); }
  var api = { SHEET: SHEET, check: check, move: move, metres: metres, sheetSum: sheetSum, next: next, lastTo: lastTo, num: num };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }

  var box = document.getElementById('ea'); if (!box) return;
  var $ = function (id) { return document.getElementById('ea-' + id); }, F = ['id', 'hole', 'from', 'to', 'date'], HEAD = ['Sample', 'Hole', 'From', 'To', 'Date'], sheet, app, log, fixing = null;
  function el(tag, at, kids) { var e = document.createElement(tag); for (var k in at || {}) if (k === 'text') e.textContent = at[k]; else if (k === 'on') for (var n in at.on) e.addEventListener(n, at.on[n]); else e.setAttribute(k, at[k]); (kids || []).forEach(function (c) { e.appendChild(c); }); return e; }
  function m1(v) { return (Math.round(v * 100) / 100).toFixed(Math.abs(v * 10 - Math.round(v * 10)) > 1e-6 ? 2 : 1); }
  function clock() { var d = new Date(); return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }
  function drawSheet() {
    var b = $('sheet'); b.textContent = ''; sheet.forEach(function (r, i) { b.appendChild(el('tr', {}, [el('th', { scope: 'row', text: String(i + 2) })].concat(r.map(function (c, j) { var inp = el('input', { type: 'text', 'aria-label': HEAD[j] + ', line ' + (i + 2), autocomplete: 'off', spellcheck: 'false', on: { input: function () { sheet[i][j] = this.value; total(); } } }); inp.value = c; return el('td', {}, [inp]); })))); }); total();
  }
  function total() { var t = sheetSum(sheet); $('sum').textContent = t.n + ' lines. =SUM of To minus From: ' + (t.m == null ? '#VALUE!' : m1(t.m) + ' m') + '. No warning is shown.'; }
  function note(t) { log.unshift(clock() + '  ' + t); }
  function form(r) { F.forEach(function (f, i) { $(f).value = r[i]; }); }
  function fresh(hole) { fixing = null; form([next(app.saved, app.refused), hole, m1(lastTo(app.saved, hole)), '', $('date').value || '2026-07-04']); }
  function draw() {
    $('n').textContent = app.saved.length; $('m').textContent = m1(metres(app.saved)) + ' m'; $('r').textContent = app.refused.length; var q = app.saved.filter(function (s) { return s.wait; }).length; $('q').textContent = q;
    $('head').textContent = fixing ? 'Fix line ' + fixing.line + ' of the spreadsheet' : 'New sample'; $('cancel').hidden = !fixing;
    var ref = $('refused'); ref.textContent = ''; $('ref-box').hidden = !app.refused.length; app.refused.forEach(function (x) { ref.appendChild(el('li', {}, [el('div', {}, [el('b', { text: 'Line ' + x.line + ', ' + (x.r[0] || 'no number') })].concat(x.why.map(function (w) { return el('span', { text: w }); }))), el('button', { type: 'button', 'class': 'btn btn--ghost btn--sm', text: 'Fix', 'aria-label': 'Fix line ' + x.line, on: { click: function () { fixing = x; var h = HOLES.filter(function (k) { return plain(k.id) === plain(x.r[1]); })[0]; form([x.r[0], h ? h.id : '', x.r[2], x.r[3], goodDate(x.r[4]) ? x.r[4] : '']); $('why').textContent = x.why.join(' '); draw(); $('head').scrollIntoView({ block: 'center' }); $('id').focus({ preventScroll: true }); } } })])); });
    var b = $('list'); b.textContent = ''; app.saved.slice().sort(function (p, z) { return p.hole < z.hole ? -1 : p.hole > z.hole ? 1 : p.from - z.from; }).forEach(function (s) { b.appendChild(el('tr', {}, [el('th', { scope: 'row', text: s.id }), el('td', { text: s.hole }), el('td', { text: m1(s.from) + ' to ' + m1(s.to) }), el('td', { text: s.wait ? 'On this device' : 'Sent' })])); });
    var l = $('log'); l.textContent = ''; log.slice(0, 12).forEach(function (t) { l.appendChild(el('li', { text: t })); });
  }
  function start() { app = move(sheet); log = []; note('Spreadsheet moved: ' + app.saved.length + ' lines saved, ' + app.refused.length + ' refused'); $('why').textContent = ''; $('date').value = ''; fresh(HOLES[0].id); draw(); }
  HOLES.forEach(function (h) { $('hole').appendChild(el('option', { value: h.id, text: h.id })); });
  $('hole').addEventListener('change', function () { if (!fixing && this.value) $('from').value = m1(lastTo(app.saved, this.value)); });
  $('form').addEventListener('submit', function (e) {
    e.preventDefault(); var r = F.map(function (f) { return $(f).value; }), why = check(r, app.saved), w = $('why'); if (why.length) { w.className = 'calc__msg'; w.textContent = 'Not saved. ' + why.join(' '); return; }
    var s = record(r); s.wait = $('off').checked; app.saved.push(s);
    if (fixing) { var old = fixing.r, was = []; [s.id, s.hole, m1(s.from), m1(s.to), s.date].forEach(function (v, i) { var o = String(old[i]).trim(); if (i === 2 || i === 3 ? num(o) !== num(v) : o !== v) was.push(HEAD[i].toLowerCase() + ' ' + (o || 'empty') + ' changed to ' + v); }); note(s.id + ' saved from line ' + fixing.line + (was.length ? ': ' + was.join(', ') : '')); app.refused.splice(app.refused.indexOf(fixing), 1); } else note(s.id + ' added: ' + s.hole + ', ' + m1(s.from) + ' to ' + m1(s.to) + ' m');
    w.className = 'ea__ok'; w.textContent = s.id + ' is saved' + (s.wait ? ' on this device. It will be sent when there is a signal.' : '.'); fresh(s.hole); draw();
  });
  $('cancel').addEventListener('click', function () { $('why').textContent = ''; fresh(HOLES[0].id); draw(); });
  $('off').addEventListener('change', function () { if (!this.checked) { var n = app.saved.filter(function (s) { return s.wait; }); if (n.length) note('Signal is back: ' + n.length + (n.length === 1 ? ' sample' : ' samples') + ' sent'); n.forEach(function (s) { s.wait = false; }); } else note('No signal'); draw(); });
  $('move').addEventListener('click', function () { start(); $('app').scrollIntoView({ block: 'start' }); });
  $('reset').addEventListener('click', function () { sheet = SHEET.map(function (r) { return r.slice(); }); $('off').checked = false; drawSheet(); start(); });
  sheet = SHEET.map(function (r) { return r.slice(); }); drawSheet(); start();
})(typeof window !== 'undefined' ? window : this);
