/* GeoMind AI: exploration drilling dashboard. Files are read in the browser; nothing is sent. */
(function (root) {
  'use strict';
  // ---------- reading: text to cells, numbers, dates, times ----------
  function decode(bytes) {
    var b = new Uint8Array(bytes);
    if (b[0] === 0x50 && b[1] === 0x4b) return { error: 'This is an Excel workbook. In Excel, open each sheet and save it as "CSV UTF-8", then open the CSV files here.' };
    if (b[0] === 0xff && b[1] === 0xfe) return { text: new TextDecoder('utf-16le').decode(b) };
    try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(b) }; } catch (e) { return { text: new TextDecoder('windows-1252').decode(b) }; }
  }
  function cells(text) {
    text = String(text).replace(/^\uFEFF/, ''); var first = '', q = false, i, c;
    var said = /^sep=(.)\r?\n/i.exec(text); if (said) text = text.slice(said[0].length);
    for (i = 0; i < text.length && i < 20000; i++) { c = text[i]; if (c === '"') q = !q; else if (!q) first += c; }
    var n = function (s) { return first.split(s).length; }, sep = said ? said[1] : n('\t') > n(',') && n('\t') > n(';') ? '\t' : n(';') > n(',') ? ';' : ',';
    var rows = [], row = [], cell = '', line = 1, at = 1; q = false;
    function end() { row.push(cell.trim()); cell = ''; }
    for (i = 0; i < text.length; i++) {
      c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else { if (c === '\n') line++; cell += c; } }
      else if (c === '"' && !cell.trim()) { q = true; cell = ''; }
      else if (c === sep) end();
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; end(); rows.push({ line: at, c: row }); row = []; at = ++line; }
      else cell += c;
    }
    if (cell || row.length) { end(); rows.push({ line: at, c: row }); }
    return { rows: rows, comma: sep === ';', open: q };
  }
  // comma: true when the file is cut at semicolons, where Excel writes 1,5 for one and a half.
  function num(s, comma) {
    s = String(s == null ? '' : s).trim().replace(/[\u00a0\u202f ]/g, '').replace(/\u2212/g, '-'); if (!s) return null;
    if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s) && !comma) s = s.replace(/,/g, ''); else if (/^-?\d*,\d+$/.test(s)) s = s.replace(',', '.'); else if (comma && /^-?\d{1,3}(\.\d{3})+,\d+$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
    return /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(s) ? +s : NaN;
  }
  var MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  function day(y, m, d) { if (y < 100) y += 2000; var t = Date.UTC(y, m - 1, d), b = new Date(t); return b.getUTCMonth() === m - 1 && b.getUTCDate() === d && y > 1950 && y < 2100 ? t / 864e5 : NaN; }
  var SLASH = /^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4}|\d{2})(?:[ T]\d.*)?$/;
  // Days since 1970, null when empty, NaN when it is no date. order: 'dmy' or 'mdy' for dates such as 03/04/2026.
  function date(s, order) {
    s = String(s == null ? '' : s).trim(); if (!s) return null; var m;
    if ((m = /^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})(?:[ T].*)?$/.exec(s))) return day(+m[1], +m[2], +m[3]);
    if ((m = /^(\d{1,2})[- ]([a-z]{3})[a-z]*\.?,?[- ](\d{4}|\d{2})$/i.exec(s)) && MON.indexOf(m[2].toLowerCase()) >= 0) return day(+m[3], MON.indexOf(m[2].toLowerCase()) + 1, +m[1]);
    if ((m = /^([a-z]{3})[a-z]*\.? (\d{1,2}),? (\d{4})$/i.exec(s)) && MON.indexOf(m[1].toLowerCase()) >= 0) return day(+m[3], MON.indexOf(m[1].toLowerCase()) + 1, +m[2]);
    if ((m = SLASH.exec(s))) return order === 'dmy' ? day(+m[3], +m[2], +m[1]) : order === 'mdy' ? day(+m[3], +m[1], +m[2]) : NaN;
    return NaN;
  }
  // Which way round are 03/04/2026 dates? '' no such dates, 'dmy', 'mdy', '?' cannot tell, '!' both ways in one file.
  function order(list) {
    var any = false, d = false, m = false;
    list.forEach(function (s) { var k = SLASH.exec(String(s || '').trim()); if (!k) return; any = true; if (+k[1] > 12) d = true; if (+k[2] > 12) m = true; });
    return !any ? '' : d && m ? '!' : d ? 'dmy' : m ? 'mdy' : '?';
  }
  // Minutes after midnight.
  function minutes(s) {
    s = String(s == null ? '' : s).trim(); if (!s) return null; var m = /^(\d{1,2})[:hH](\d{2})(?::(\d{2})(?:\.\d+)?)?\s*([ap])?\.?m?\.?$/i.exec(s), h;
    if (m) { h = +m[1]; if (m[4]) { if (h < 1 || h > 12) return NaN; h = h % 12 + (/p/i.test(m[4]) ? 12 : 0); } return +m[2] < 60 && (h < 24 || (h === 24 && +m[2] === 0)) ? (h * 60 + +m[2]) % 1440 : NaN; }
    return /^0?[.,]\d+$/.test(s) ? Math.round(+s.replace(',', '.') * 1440) % 1440 : NaN;
  }
  function key(s) { return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim(); }

  // ---------- the five tables ----------
  var CLASS = {}; ['Drilling'].forEach(function (a) { CLASS[key(a)] = 'Drilling'; });
  ['Casing', 'Reaming or conditioning the hole', 'Tripping rods or bit change', 'Downhole survey', 'Cementing', 'Rig up or rig down', 'Moving between holes', 'Safety meeting and pre-start', 'Planned maintenance', 'Breaks and crew change'].forEach(function (a) { CLASS[key(a)] = 'Other work'; });
  ['Breakdown: rig', 'Breakdown: pump or compressor', 'Stuck rods or lost tools', 'Waiting: water', 'Waiting: fuel or parts', 'Waiting: instructions', 'Waiting: access, pad or road', 'Weather', 'Crew short'].forEach(function (a) { CLASS[key(a)] = 'Downtime'; });
  function classOf(activity, cell) { var k = key(cell); return k === 'drilling' ? 'Drilling' : k === 'other work' ? 'Other work' : k === 'downtime' ? 'Downtime' : CLASS[key(activity)] || (/^(breakdown|waiting|standby)\b/i.test(activity.trim()) ? 'Downtime' : ''); }

  var NAMES = { shifts: 'Shifts', time: 'Time', plan: 'Plan', samples: 'Samples', qc: 'QA/QC' };
  // k: our name, h: headings we accept (small letters, without units and brackets), n: needed, d: a date
  var COLS = {
    shifts: [{ k: 'report', h: ['report no', 'report', 'report number'], n: 1, t: 'Report no.' }, { k: 'date', h: ['date', 'shift date'], n: 1, d: 1, t: 'Date (shift start)' }, { k: 'shift', h: ['shift'], t: 'Shift' }, { k: 'rig', h: ['rig'], n: 1, t: 'Rig' }, { k: 'hole', h: ['hole id', 'hole'], n: 1, t: 'Hole ID' }, { k: 'from', h: ['from depth', 'from'], n: 1, t: 'From depth (m)' }, { k: 'to', h: ['to depth', 'to'], n: 1, t: 'To depth (m)' }],
    time: [{ k: 'report', h: ['report no', 'report', 'report number'], n: 1, t: 'Report no.' }, { k: 'start', h: ['start', 'start time'], t: 'Start' }, { k: 'end', h: ['end', 'end time'], t: 'End' }, { k: 'activity', h: ['activity'], n: 1, t: 'Activity' }, { k: 'charge', h: ['charge', 'charge type'], t: 'Charge' }, { k: 'class', h: ['class'], t: 'Class' }, { k: 'hours', h: ['hours'], t: 'Hours' }],
    plan: [{ k: 'rig', h: ['rig'], n: 1, t: 'Rig' }, { k: 'start', h: ['start date'], n: 1, d: 1, t: 'Start date' }, { k: 'end', h: ['end date'], n: 1, d: 1, t: 'End date' }, { k: 'rate', h: ['metres per day', 'meters per day', 'planned metres per day'], n: 1, t: 'Metres per day' }],
    samples: [{ k: 'dispatch', h: ['dispatch no', 'dispatch', 'dispatch number'], n: 1, t: 'Dispatch no.' }, { k: 'lab', h: ['laboratory', 'lab'], t: 'Laboratory' }, { k: 'hole', h: ['hole id', 'hole'], t: 'Hole ID' }, { k: 'sent', h: ['date sent'], n: 1, d: 1, t: 'Date sent' }, { k: 'n', h: ['samples sent'], n: 1, t: 'Samples sent' }, { k: 'back', h: ['date results', 'date results received'], n: 1, d: 1, t: 'Date results' }, { k: 'got', h: ['results received'], n: 1, t: 'Results received' }],
    qc: [{ k: 'sample', h: ['sample id', 'sample', 'sample no'], n: 1, t: 'Sample ID' }, { k: 'hole', h: ['hole id', 'hole'], t: 'Hole ID' }, { k: 'date', h: ['date results', 'date'], n: 1, d: 1, t: 'Date results' }, { k: 'type', h: ['type'], n: 1, t: 'Type' }, { k: 'result', h: ['result'], n: 1, t: 'Result' }, { k: 'exp', h: ['expected or original', 'expected', 'original'], n: 1, t: 'Expected or original' }, { k: 'sd', h: ['sd', 'standard deviation'], n: 1, t: 'SD' }, { k: 'limit', h: ['limit'], n: 1, t: 'Limit' }]
  };
  function heading(s) { return key(s).replace(/\([^)]*\)/g, ' ').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim(); }
  function match(kind, head) { var at = {}, miss = []; COLS[kind].forEach(function (c) { var i = -1; c.h.some(function (h) { i = head.indexOf(h); return i >= 0; }); if (i >= 0) at[c.k] = i; else if (c.n) miss.push(c.t); }); return { at: at, miss: miss, hit: Object.keys(at).length }; }
  // Finds which table a file is, by its headings. The heading row may stand under a title.
  function which(rows) {
    var best = null; rows.slice(0, 12).forEach(function (r, i) { var head = r.c.map(heading); Object.keys(COLS).forEach(function (k) { var m = match(k, head), s = (m.miss.length ? 0 : 100) + m.hit / COLS[k].length; if (m.hit > 1 && (!best || s > best.s)) best = { s: s, kind: k, at: m.at, miss: m.miss, row: i, wide: head.length }; }); });
    if (best && best.kind === 'time' && !best.miss.length && !('hours' in best.at) && !('start' in best.at && 'end' in best.at)) best.miss = ['Start', 'End'];
    return best;
  }
  function read(text, want) {
    var t = cells(text), w; if (t.open) return { error: 'A quotation mark (") is opened and never closed, so the file cannot be cut into columns.' };
    if (!t.rows.some(function (r) { return r.c.join(''); })) return { error: 'The file is empty.' };
    w = which(t.rows); if (!w) return { error: 'No known headings were found. The first line must hold the headings of one of the templates.' };
    if (w.miss.length) return { error: 'It looks like the ' + NAMES[w.kind] + ' table, but these headings are missing: ' + w.miss.join(', ') + '.' };
    var body = t.rows.slice(w.row + 1), ds = COLS[w.kind].filter(function (c) { return c.d && c.k in w.at; }), all = [], o;
    body.forEach(function (r) { ds.forEach(function (c) { all.push(r.c[w.at[c.k]]); }); }); o = order(all);
    if (o === '!') return { error: 'The dates are written both ways: some have the day first, some the month first. Write them as 2026-06-28.' };
    if (o === '?' && !want) return { ask: true, error: 'Dates such as ' + all.filter(function (s) { return SLASH.test(s || ''); })[0] + ' can be read two ways. Choose the order of day and month.' };
    if (o === '?') o = want;
    var rows = body.map(function (r) { var v = { line: r.line }, any = ''; COLS[w.kind].forEach(function (c) { v[c.k] = c.k in w.at ? r.c[w.at[c.k]] || '' : ''; if (!/^(hours|class)$/.test(c.k)) any += v[c.k]; }); ds.forEach(function (c) { v[c.k + 'Day'] = date(v[c.k], o); }); return any ? v : null; }).filter(Boolean);
    return { kind: w.kind, rows: rows, comma: t.comma };
  }
  var r1 = function (v) { return Math.round(v * 1e6) / 1e6; };
  // files: [{name, text}]. Rows that cannot be trusted are left out and named in `bad`; rows that count but need a look are in `look`.
  function load(files, want) {
    var d = { shifts: [], time: [], plan: [], samples: [], qc: [], has: {}, bad: [], look: [], files: [], ask: false }, raw = { shifts: [], time: [], plan: [], samples: [], qc: [] };
    files.forEach(function (f) {
      var t = f.error ? { error: f.error } : read(f.text, want); if (t.ask) d.ask = true; d.files.push({ name: f.name, kind: t.kind || '', rows: t.rows ? t.rows.length : 0, error: t.error || '' }); if (t.error) return;
      d.has[t.kind] = true; t.rows.forEach(function (r) { r.comma = t.comma; r.at = f.name + ', line ' + r.line; raw[t.kind].push(r); });
    });
    var bad = function (r, why) { d.bad.push(r.at + ': ' + why); }, seen = {}, last = {}, odd = {};
    raw.shifts.forEach(function (r) {
      var from = num(r.from, r.comma), to = num(r.to, r.comma), k = key(r.report);
      if (!k) return bad(r, 'no report number'); if (seen[k]) return bad(r, 'report number ' + r.report + ' is used twice');
      if (r.dateDay == null || isNaN(r.dateDay)) return bad(r, r.date ? '"' + r.date + '" is not a date we can read' : 'no date'); if (!r.rig) return bad(r, 'no rig'); if (!r.hole) return bad(r, 'no hole');
      if (from == null || to == null || isNaN(from) || isNaN(to)) return bad(r, 'from or to depth is not a number'); if (from < 0 || to < from) return bad(r, 'the hole ends at ' + to + ' m, above its start at ' + from + ' m');
      seen[k] = 1; var h = key(r.hole); if (h in last && Math.abs(last[h] - from) > 0.005) d.look.push('Report ' + r.report + ' starts at ' + from + ' m, but the row before it for ' + r.hole + ' ended at ' + last[h] + ' m'); last[h] = to;
      d.shifts.push({ report: k, name: r.report, day: r.dateDay, rig: r.rig, hole: r.hole, m: r1(to - from) });
    });
    var none = 0; raw.time.forEach(function (r) {
      var k = key(r.report), a = minutes(r.start), b = minutes(r.end), h = num(r.hours, r.comma);
      if (!k) return bad(r, 'no report number'); if (d.has.shifts && !seen[k]) return bad(r, 'report ' + r.report + ' is not in the Shifts table'); if (!r.activity) return bad(r, 'no activity');
      if (a != null || b != null) { if (a == null || b == null || isNaN(a) || isNaN(b)) return bad(r, 'start or end is not a time'); if (a === b) return bad(r, 'start and end are the same'); h = ((b - a + 1440) % 1440) / 60; }
      else if (h == null || isNaN(h) || h <= 0 || h > 24) return bad(r, 'no start and end, and no hours between 0 and 24');
      var c = classOf(r.activity, r['class']); if (!c) { c = 'Other work'; odd[r.activity] = 1; } if (!r.charge) none++;
      d.time.push({ report: k, act: r.activity, cls: c, charge: key(r.charge), h: h });
    });
    if (Object.keys(odd).length) d.look.push('No class for: ' + Object.keys(odd).slice(0, 6).join(', ') + '. Counted as other work. Add a Class column (Drilling, Other work or Downtime) to decide yourself');
    var hrs = {}; d.time.forEach(function (t) { hrs[t.report] = (hrs[t.report] || 0) + t.h; });
    if (d.has.time && d.has.shifts) { var no = d.shifts.filter(function (s) { return !hrs[s.report]; }); if (no.length) d.look.push('No hours for ' + (no.length === 1 ? 'report ' : no.length + ' reports: ') + no.slice(0, 5).map(function (s) { return s.name; }).join(', ') + (no.length > 5 ? '...' : '') + '. Their metres count in the total, not in the metres per 12 hours'); d.shifts.forEach(function (s) { if (hrs[s.report] > 24.001) d.look.push('Report ' + s.name + ' has ' + r1(hrs[s.report]) + ' hours, more than a day'); }); }
    raw.plan.forEach(function (r) {
      var v = num(r.rate, r.comma); if (!r.rig) return bad(r, 'no rig'); if (r.startDay == null || r.endDay == null || isNaN(r.startDay) || isNaN(r.endDay)) return bad(r, 'start or end is not a date we can read'); if (r.endDay < r.startDay) return bad(r, 'the plan ends before it starts'); if (v == null || isNaN(v) || v < 0) return bad(r, 'metres per day is not a number');
      if (d.plan.some(function (p) { return key(p.rig) === key(r.rig) && p.a <= r.endDay && p.b >= r.startDay; })) d.look.push('The plan has two lines for ' + r.rig + ' on the same days. Both are added'); d.plan.push({ rig: r.rig, a: r.startDay, b: r.endDay, v: v });
    });
    raw.samples.forEach(function (r) {
      var n = num(r.n, r.comma), g = num(r.got, r.comma); if (!r.dispatch) return bad(r, 'no dispatch number'); if (r.sentDay == null || isNaN(r.sentDay)) return bad(r, 'date sent is not a date we can read'); if (n == null || isNaN(n) || n <= 0) return bad(r, 'samples sent is not a number above zero');
      if (isNaN(r.backDay)) return bad(r, 'date results is not a date we can read'); if (g != null && (isNaN(g) || g < 0)) return bad(r, 'results received is not a number'); if (r.backDay == null && g) return bad(r, 'results were received, but there is no date'); if (r.backDay != null && r.backDay < r.sentDay) return bad(r, 'the results are older than the samples'); if (r.backDay != null && g == null) return bad(r, 'there is a results date, but no number of results'); if (g > n) return bad(r, 'more results than samples');
      d.samples.push({ no: r.dispatch, lab: r.lab, hole: r.hole, sent: r.sentDay, n: n, back: r.backDay, got: g || 0 });
    });
    raw.qc.forEach(function (r) {
      var type = /^(std|standard|crm)/i.test(r.type) ? 'Standards' : /^bl/i.test(r.type) ? 'Blanks' : /^(field |pulp |coarse )?dup/i.test(r.type) ? 'Duplicates' : '', low = /^\s*</.test(r.result), v = num(r.result.replace(/^\s*<\s*/, ''), r.comma), e = num(r.exp.replace(/^\s*<\s*/, ''), r.comma), s = num(r.sd, r.comma), l = num(r.limit, r.comma), f, why = '';
      if (!type) return bad(r, 'type must be Standard, Blank or Duplicate'); if (r.dateDay == null || isNaN(r.dateDay)) return bad(r, 'date is not a date we can read'); if (v == null || isNaN(v)) return bad(r, 'the result is not a number');
      if (type === 'Standards') { if (!(s > 0) || e == null || isNaN(e)) return bad(r, 'a standard needs its expected value and its SD'); var z = (v - e) / s; f = Math.abs(z) > 3 + 1e-9; why = r.result + ', expected ' + r.exp + ' (' + (z > 0 ? '+' : '') + z.toFixed(1) + ' SD)'; }
      else if (type === 'Blanks') { if (!(l > 0)) return bad(r, 'a blank needs its limit'); f = !low && v > l + 1e-12; why = r.result + ', limit ' + r.limit; }
      else { if (!(l > 0) || e == null || isNaN(e)) return bad(r, 'a duplicate needs the original result and a limit in %'); if (low) v /= 2; if (/^\s*</.test(r.exp)) e /= 2; var hard = v + e > 0 ? Math.abs(v - e) / (v + e) * 100 : 0; f = hard > l + 1e-9; why = r.result + ' and ' + r.exp + ' (HARD ' + hard.toFixed(1) + '%, limit ' + r.limit + '%)'; }
      d.qc.push({ id: r.sample, hole: r.hole, day: r.dateDay, type: type, fail: f, why: why });
    });
    var days = []; d.shifts.forEach(function (s) { days.push(s.day); }); d.samples.forEach(function (s) { days.push(s.sent); if (s.back != null) days.push(s.back); }); d.qc.forEach(function (q) { days.push(q.day); });
    d.first = days.length ? days.reduce(function (a, b) { return Math.min(a, b); }) : null; d.last = days.length ? days.reduce(function (a, b) { return Math.max(a, b); }) : null; d.lastShift = d.shifts.length ? d.shifts.reduce(function (a, s) { return Math.max(a, s.day); }, -1e9) : null;
    var rigs = {}; d.shifts.concat(d.plan).forEach(function (s) { if (!rigs[key(s.rig)]) rigs[key(s.rig)] = s.rig; }); d.rigs = Object.keys(rigs).sort().map(function (k) { return rigs[k]; });
    if (d.has.plan && d.has.shifts) d.rigs.forEach(function (g) { if (!d.plan.some(function (p) { return key(p.rig) === key(g); })) d.look.push(g + ' has no line in the plan'); });
    return d;
  }

  // ---------- the numbers ----------
  function median(a) { a = a.slice().sort(function (x, y) { return x - y; }); var n = a.length; return n ? (a[(n - 1) >> 1] + a[n >> 1]) / 2 : null; }
  // f: {from, to} as days, both included; rig: '' for all
  function view(d, f) {
    var from = f.from, to = f.to, rig = key(f.rig), mine = function (g) { return !rig || key(g) === rig; }, v = { from: from, to: to }, sum = function (a, g) { return a.reduce(function (s, x) { return s + g(x); }, 0); };
    var s = d.shifts.filter(function (x) { return x.day >= from && x.day <= to && mine(x.rig); }), by = {}, holes = {}; s.forEach(function (x) { by[x.report] = x; }); d.shifts.forEach(function (x) { if (mine(x.rig)) holes[key(x.hole)] = 1; });
    var t = d.time.filter(function (x) { return by[x.report]; }), timed = {}; t.forEach(function (x) { timed[x.report] = 1; });
    var hrs = function (c) { return r1(sum(t, function (x) { return !c || x.cls === c ? x.h : 0; })); };
    v.reports = s.length; v.metres = r1(sum(s, function (x) { return x.m; })); v.timed = r1(sum(s, function (x) { return timed[x.report] ? x.m : 0; })); v.hours = hrs(); v.drilling = hrs('Drilling'); v.downtime = hrs('Downtime');
    v.per12 = v.hours ? v.timed / v.hours * 12 : null; v.perHour = v.drilling ? v.timed / v.drilling : null; v.down = v.hours ? v.downtime / v.hours * 100 : null;
    var ch = function (c) { return r1(sum(t, function (x) { return x.charge === c ? x.h : 0; })); }; v.hourly = ch('hourly'); v.standby = ch('standby'); v.noCharge = r1(sum(t, function (x) { return x.charge ? 0 : x.h; }));
    // Metres and plan day by day. The plan is compared on the last day that has a shift report, not later.
    v.asOf = d.lastShift == null ? to : Math.max(from, Math.min(to, d.lastShift)); var plan = d.plan.filter(function (p) { return mine(p.rig); }), a = 0, b = 0, day1 = {}; s.forEach(function (x) { day1[x.day] = (day1[x.day] || 0) + x.m; }); v.days = [];
    for (var k = from; k <= v.asOf; k++) { a += day1[k] || 0; plan.forEach(function (p) { if (p.a <= k && p.b >= k) b += p.v; }); v.days.push({ d: k, m: r1(day1[k] || 0), actual: r1(a), plan: r1(b) }); }
    v.planned = plan.length && b > 0 ? r1(b) : null; v.ofPlan = v.planned ? v.metres / v.planned * 100 : null;
    v.rigs = d.rigs.filter(mine).map(function (g) { var q = s.filter(function (x) { return key(x.rig) === key(g); }), h = 0, w = 0, m = 0, set = {}; q.forEach(function (x) { set[x.report] = 1; if (timed[x.report]) m += x.m; }); t.forEach(function (x) { if (set[x.report]) { h += x.h; if (x.cls === 'Downtime') w += x.h; } }); return { rig: g, metres: r1(sum(q, function (x) { return x.m; })), hours: r1(h), per12: h ? m / h * 12 : null, down: h ? w / h * 100 : null, reports: q.length }; }).filter(function (g) { return g.reports; });
    var cause = {}; t.forEach(function (x) { if (x.cls !== 'Downtime') return; var c = cause[key(x.act)] = cause[key(x.act)] || { name: x.act, h: 0, n: 0 }; c.h = r1(c.h + x.h); c.n++; }); v.causes = Object.keys(cause).map(function (k) { return cause[k]; }).sort(function (x, y) { return y.h - x.h || (x.name < y.name ? -1 : 1); });
    // Samples. A dispatch is finished when every line of it has all its results.
    var own = function (x) { return !rig || (x.hole && holes[key(x.hole)]); }, sm = d.samples.filter(function (x) { return own(x) && x.sent <= to; }), groups = {}; v.noHole = rig ? d.samples.concat(d.qc).filter(function (x) { return !x.hole; }).length : 0;
    sm.forEach(function (x) { var g = groups[key(x.no) + '|' + key(x.lab)] = groups[key(x.no) + '|' + key(x.lab)] || { no: x.no, lab: x.lab, sent: x.sent, back: -1, n: 0, got: 0 }; g.sent = Math.min(g.sent, x.sent); g.n += x.n; if (x.back != null && x.back <= to) { g.got += x.got; g.back = Math.max(g.back, x.back); } });
    v.sent = sum(sm, function (x) { return x.n; }); v.back = sum(sm, function (x) { return x.back != null && x.back <= to ? x.got : 0; }); v.waiting = v.sent - v.back;
    var gs = Object.keys(groups).map(function (k) { return groups[k]; }); v.open = gs.filter(function (g) { return g.got < g.n; }).map(function (g) { return { no: g.no, lab: g.lab, left: g.n - g.got, days: to - g.sent }; }).sort(function (x, y) { return y.days - x.days; });
    var done = gs.filter(function (g) { return g.got >= g.n && g.back >= from; }).map(function (g) { return g.back - g.sent; }); v.done = done.length; v.turn = median(done); v.longest = done.length ? Math.max.apply(null, done) : null;
    v.flow = []; if (sm.length) for (k = from; k <= to; k++) v.flow.push({ d: k, sent: sum(sm, function (x) { return x.sent <= k ? x.n : 0; }), back: sum(sm, function (x) { return x.back != null && x.back <= k ? x.got : 0; }) });
    var q = d.qc.filter(function (x) { return own(x) && x.day >= from && x.day <= to; }); v.qc = ['Standards', 'Blanks', 'Duplicates'].map(function (n) { var z = q.filter(function (x) { return x.type === n; }); return { type: n, n: z.length, fail: z.filter(function (x) { return x.fail; }).length }; }).filter(function (x) { return x.n; }); v.checked = q.length; v.fails = q.filter(function (x) { return x.fail; });
    return v;
  }
  // rates: null where nothing was typed. Only what was typed is counted, and what is missing is named.
  function cost(v, r) {
    if (r.metre == null && r.hour == null && r.standby == null && r.other == null) return null; var t = 0, miss = [];
    if (r.metre != null) t += v.metres * r.metre; else miss.push('metres'); if (r.hour != null) t += v.hourly * r.hour; else if (v.hourly) miss.push(v.hourly.toFixed(1) + ' hourly hours'); if (r.standby != null) t += v.standby * r.standby; else if (v.standby) miss.push(v.standby.toFixed(1) + ' standby hours'); if (r.other != null) t += r.other; else miss.push('other costs'); if (v.noCharge) miss.push(v.noCharge.toFixed(1) + ' hours without a charge type');
    return { total: t, per: v.metres ? t / v.metres : null, miss: miss };
  }

  // ---------- writing CSV ----------
  // A text cell that starts with = + - @ could run as a formula in Excel, so it gets an apostrophe in front.
  function safe(c) { if (typeof c === 'number') return String(c); c = String(c == null ? '' : c); if (/^[=+\-@\t\r\n\uFF1D\uFF0B\uFF0D\uFF20]/.test(c)) c = "'" + c; return /[",\n\r;]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c; }
  function toCsv(rows) { return '\uFEFF' + rows.map(function (r) { return r.map(safe).join(','); }).join('\r\n') + '\r\n'; }
  function iso(d) { return new Date(d * 864e5).toISOString().slice(0, 10); }
  function table(v, c, cur) {
    var o = [['Section', 'Item', 'Measure', 'Value', 'Unit']], p = function (a, b, m, x, u) { if (x != null) o.push([a, b, m, typeof x === 'number' ? Math.round(x * 100) / 100 : x, u || '']); };
    p('Period', '', 'From', iso(v.from)); p('Period', '', 'To', iso(v.to)); p('Drilling', '', 'Metres', v.metres, 'm'); p('Drilling', '', 'Plan to ' + iso(v.asOf), v.planned, 'm'); p('Drilling', '', 'Of plan', v.ofPlan, '%'); p('Drilling', '', 'Hours logged', v.hours, 'h'); p('Drilling', '', 'Metres per 12 hours', v.per12, 'm'); p('Drilling', '', 'Metres per drilling hour', v.perHour, 'm'); p('Drilling', '', 'Downtime', v.downtime, 'h'); p('Drilling', '', 'Downtime', v.down, '% of hours');
    v.rigs.forEach(function (g) { p('Rig', g.rig, 'Metres', g.metres, 'm'); p('Rig', g.rig, 'Metres per 12 hours', g.per12, 'm'); p('Rig', g.rig, 'Downtime', g.down, '% of hours'); }); v.causes.forEach(function (g) { p('Downtime cause', g.name, 'Hours', g.h, 'h'); });
    if (v.sent) { p('Samples', '', 'Sent', v.sent); p('Samples', '', 'Results back', v.back); p('Samples', '', 'Waiting', v.waiting); p('Samples', '', 'Median turnaround', v.turn, 'days'); v.open.forEach(function (g) { p('Waiting dispatch', g.no, 'Results missing', g.left); p('Waiting dispatch', g.no, 'Waiting for', g.days, 'days'); }); }
    v.qc.forEach(function (g) { p('QA/QC', g.type, 'Checked', g.n); p('QA/QC', g.type, 'Failed', g.fail); }); v.fails.forEach(function (g) { p('QA/QC failure', g.id, g.type, g.why); }); if (c) { p('Cost', '', 'Total of what was typed', c.total, cur); p('Cost', '', 'Per metre', c.per, cur); } v.days.forEach(function (g) { p('Day', iso(g.d), 'Metres', g.m, 'm'); });
    return o;
  }

  // ---------- the made-up example ----------
  function example() {
    var seed = 20261, rnd = function () { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; }, pick = function (a) { return a[Math.floor(rnd() * a.length)]; }, start = Date.UTC(2026, 5, 1) / 864e5, hm = function (m) { m %= 1440; return ('0' + Math.floor(m / 60)).slice(-2) + ':' + ('0' + m % 60).slice(-2); };
    var S = [], T = [], P = [], L = [], Q = [], n = 0, holes = 0, done = [];
    var rigs = [{ g: 'Rig 1', t: 'DD', from: 0, shifts: ['Day', 'Night'], rate: 5.2, bad: 0.26 }, { g: 'Rig 2', t: 'DD', from: 7, shifts: ['Day', 'Night'], rate: 4.7, bad: 0.5 }, { g: 'Rig 3', t: 'RC', from: 14, shifts: ['Day'], rate: 11.5, bad: 0.3 }];
    rigs.forEach(function (r) { r.hole = null; }); P.push(['Rig 1', iso(start), iso(start + 41), 85], ['Rig 2', iso(start + 7), iso(start + 41), 80], ['Rig 3', iso(start + 14), iso(start + 41), 75]);
    for (var d = 0; d < 42; d++) rigs.forEach(function (r) {
      if (d < r.from) return;
      r.shifts.forEach(function (sh) {
        var id = 'R-' + ('00' + ++n).slice(-3), at = sh === 'Day' ? 420 : 1140, end = at + 720, put = function (act, min, charge, note) { min = Math.min(min, end - at); if (min <= 0) return; T.push([id, hm(at), hm(at + min), act, charge, note || '']); at += min; };
        put('Safety meeting and pre-start', 30, 'Hourly'); if (!r.hole) { r.hole = 'EX-' + r.t + '-' + ('0' + ++holes).slice(-2); r.depth = 0; r.goal = r.t === 'DD' ? 180 + 30 * Math.floor(rnd() * 5) : 120 + 6 * Math.floor(rnd() * 8); put('Moving between holes', 120, 'Hourly'); put('Rig up or rig down', 60, 'Hourly'); }
        if (rnd() < r.bad) { var c = r.g === 'Rig 2' && rnd() < 0.55 ? ['Waiting: water', 'Standby'] : pick([['Breakdown: rig', 'Not charged'], ['Breakdown: pump or compressor', 'Not charged'], ['Weather', 'Standby'], ['Waiting: access, pad or road', 'Standby'], ['Waiting: fuel or parts', 'Not charged']]); put(c[0], 60 + 30 * Math.floor(rnd() * 10), c[1]); }
        var h = Math.max(0, end - at - 60 - 15 * Math.floor(rnd() * 5)) / 60, m = Math.round(h * r.rate * (0.85 + rnd() * 0.3) * 2) / 2, from = r.depth, to = Math.min(r.goal, from + m); if (to < from + m) h = Math.max(0.25, Math.round((to - from) / m * h * 4) / 4);
        put('Drilling', Math.round(h * 60), 'Metre rate'); put('Downhole survey', 45, 'Hourly'); if (to >= r.goal) put('Rig up or rig down', 90, 'Hourly', 'End of hole'); put(r.t === 'DD' ? 'Tripping rods or bit change' : 'Planned maintenance', 720, r.t === 'DD' ? 'Hourly' : 'Not charged');
        S.push([id, iso(start + d), sh, r.g, r.hole, r.t, from, to]); r.depth = to; if (to >= r.goal) { done.push({ h: r.hole, t: r.t, d: d, m: r.goal }); r.hole = null; }
      });
    });
    var lab = { DD: 'Lab A', RC: 'Lab B' }, k = 100, no = 0, end = start + 41; done.forEach(function (h) {
      var sent = start + h.d + 2 + Math.floor(rnd() * 3), cnt = Math.round(h.m * (h.t === 'DD' ? 0.45 : 0.5)), turn = (h.t === 'DD' ? 13 : 9) + Math.floor(rnd() * 9), id = 'D-' + ('0' + ++no).slice(-2), back = sent + turn; if (sent > end) return; if (no === 3) { L.push([id, lab[h.t], h.h, iso(sent), cnt, iso(back), cnt - 18]); } else L.push([id, lab[h.t], h.h, iso(sent), cnt, back <= end ? iso(back) : '', back <= end ? cnt : '']); if (back > end) return;
      for (var i = 0; i < Math.ceil(cnt / 25); i++) { var z = (rnd() + rnd() + rnd() - 1.5) * 2.2, w = no === 4 && i === 1; Q.push(['EX' + (k += 7), h.h, iso(back), 'Standard', (1.59 + 0.038 * (w ? -4.2 : z)).toFixed(3), 1.59, 0.038, '']); Q.push(['EX' + (k += 7), h.h, iso(back), 'Blank', no === 6 && i === 0 ? '0.044' : rnd() < 0.7 ? '<0.005' : (0.005 + rnd() * 0.012).toFixed(3), '', '', 0.025]); var o = 0.3 + rnd() * 3; Q.push(['EX' + (k += 7), h.h, iso(back), 'Duplicate', (o * (1 + (rnd() - 0.5) * (no % 3 === 1 && i === 0 ? 0.95 : 0.3))).toFixed(2), o.toFixed(2), '', 15]); }
    });
    var head = function (kind) { return COLS[kind].map(function (c) { return c.t; }); };
    return { shifts: [['Report no.', 'Date (shift start)', 'Shift', 'Rig', 'Hole ID', 'Method (DD or RC)', 'From depth (m)', 'To depth (m)']].concat(S), time: [['Report no.', 'Start', 'End', 'Activity', 'Charge', 'Details']].concat(T), plan: [head('plan')].concat(P), samples: [head('samples')].concat(L), qc: [head('qc')].concat(Q) };
  }

  var api = { decode: decode, cells: cells, num: num, date: date, order: order, minutes: minutes, read: read, load: load, view: view, cost: cost, median: median, toCsv: toCsv, table: table, example: example, iso: iso, classOf: classOf };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }

  // ---------- the page ----------
  var box = document.getElementById('md'); if (!box) return;
  var $ = function (id) { return document.getElementById('md-' + id); }, NS = 'http://www.w3.org/2000/svg';
  var C = { bg: '#0c1214', card: '#0c1214', text: '#e9eef0', mute: '#a7b4bb', grid: '#243036', axis: '#46545b', a: '#338ced', b: '#d28e05' }, FONT = 'Arial, Helvetica, sans-serif';
  function el(tag, at, kids) { var e = document.createElement(tag); for (var k in at || {}) if (k === 'text') e.textContent = at[k]; else if (k === 'on') for (var n in at.on) e.addEventListener(n, at.on[n]); else e.setAttribute(k, at[k]); (kids || []).forEach(function (c) { if (c) e.appendChild(c); }); return e; }
  function sv(tag, at, text) { var e = document.createElementNS(NS, tag); for (var k in at || {}) e.setAttribute(k, at[k]); if (text != null) e.textContent = text; return e; }
  var pen = document.createElement('canvas').getContext('2d'); function wide(s, size, bold) { pen.font = (bold ? '600 ' : '') + size + 'px ' + FONT; return pen.measureText(s).width; }
  function fit(s, w, size, bold) { s = String(s).slice(0, 200); if (wide(s, size, bold) <= w) return s; while (s.length > 1 && wide(s + '...', size, bold) > w) s = s.slice(0, -1); return s.trim() + '...'; }
  function say(v, p) { return v == null ? '' : v.toLocaleString('en-US', { minimumFractionDigits: p || 0, maximumFractionDigits: p || 0 }); }
  var MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']; function short(d) { var t = new Date(d * 864e5); return MO[t.getUTCMonth()] + ' ' + t.getUTCDate(); } function full(d) { return short(d) + ', ' + new Date(d * 864e5).getUTCFullYear(); }
  function txt(g, x, y, s, at) { var o = { x: x, y: y, 'font-size': 14, fill: C.mute, 'font-family': FONT }; for (var k in at || {}) o[k] = at[k]; g.appendChild(sv('text', o, s)); }
  function step(max, n) { var r = max / n, p = Math.pow(10, Math.floor(Math.log10(r))), m = r / p; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p; }
  // Two lines over days. rows: [{d, ...}], keys: [{k, name, color, dash}]
  function lines(rows, keys, w, unit) {
    var g = sv('g'), y0 = 0, x = 0; keys.forEach(function (s) { var t = s.name + ' ' + say(rows[rows.length - 1][s.k]) + unit, l = 26 + wide(t, 14) + 18; if (x && x + l > w) { x = 0; y0 += 21; } g.appendChild(sv('line', { x1: x, x2: x + 19, y1: y0 + 11, y2: y0 + 11, stroke: s.color, 'stroke-width': s.dash ? 1.5 : 2.5, 'stroke-dasharray': s.dash ? '6 4' : 'none' })); txt(g, x + 26, y0 + 16, t, { fill: C.text }); x += l; });
    var T = y0 + 36, H = T + 190, max = 1; rows.forEach(function (r) { keys.forEach(function (s) { max = Math.max(max, r[s.k]); }); }); var st = Math.max(1, step(max, 4)), top = Math.ceil(max / st) * st, L = wide(say(top), 14) + 9, R = w - 8, px = function (i) { return rows.length < 2 ? (L + R) / 2 : L + i / (rows.length - 1) * (R - L); }, py = function (v) { return H - v / top * (H - T); };
    for (var v = 0; v <= top + 1e-9; v += st) { g.appendChild(sv('line', { x1: L, x2: R, y1: py(v), y2: py(v), stroke: v ? C.grid : C.axis, 'stroke-width': 1 })); txt(g, L - 7, py(v) + 5, say(v), { 'text-anchor': 'end' }); }
    var many = Math.max(1, Math.min(rows.length - 1, Math.floor((R - L) / 88))), used = -99; for (var i = 0; i <= many; i++) { var j = Math.round(i * (rows.length - 1) / many), s = short(rows[j].d), h = wide(s, 14) / 2, cx = Math.min(w - h, Math.max(h, px(j))); if (cx - h < used + 8) continue; used = cx + h; txt(g, cx, H + 21, s, { 'text-anchor': 'middle' }); }
    keys.slice().reverse().forEach(function (s) { g.appendChild(sv('polyline', { points: rows.map(function (r, i) { return px(i).toFixed(1) + ',' + py(r[s.k]).toFixed(1); }).join(' '), fill: 'none', stroke: s.color, 'stroke-width': s.dash ? 1.5 : 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', 'stroke-dasharray': s.dash ? '6 4' : 'none' })); if (!s.dash) g.appendChild(sv('circle', { cx: px(rows.length - 1), cy: py(rows[rows.length - 1][s.k]), r: 4.5, fill: s.color, stroke: C.bg, 'stroke-width': 2 })); });
    return { g: g, h: H + 30, px: px, py: py, T: T, H: H, L: L, R: R };
  }
  // Bars with the name above each one. rows: [{name, v, label, tip}]
  function bars(rows, w, color, top) {
    var g = sv('g'), max = top || Math.max.apply(null, rows.map(function (r) { return r.v; }).concat([1e-9])), room = 6; rows.forEach(function (r) { room = Math.max(room, wide(r.label, 14, 1) + 9); }); var hit = [];
    rows.forEach(function (r, i) { var y = i * 45, l = Math.max(r.v > 0 ? 3 : 0, r.v / max * (w - room - 2)), k = Math.min(4, l); txt(g, 1, y + 14, fit(r.name, w - 2, 14)); if (l) g.appendChild(sv('path', { d: 'M1 ' + (y + 21) + 'h' + (l - k) + 'q' + k + ' 0 ' + k + ' ' + k + 'v' + (14 - 2 * k) + 'q0 ' + k + ' -' + k + ' ' + k + 'h-' + (l - k) + 'z', fill: color })); txt(g, l + 8, y + 33, r.label, { fill: C.text, 'font-weight': 600 }); hit.push({ y: y, h: 43, r: r }); });
    g.appendChild(sv('line', { x1: 0.5, x2: 0.5, y1: 0, y2: rows.length * 45 - 6, stroke: C.axis })); return { g: g, h: rows.length * 45, hit: hit };
  }
  var tip = $('tip'); function show(e, head, rows) { tip.textContent = ''; tip.appendChild(el('span', { text: head })); rows.forEach(function (r) { tip.appendChild(el('div', {}, [r.color ? el('i', { style: 'background:' + r.color }) : null, el('b', { text: r.v }), document.createTextNode(' ' + r.name)])); }); tip.hidden = false; var b = box.getBoundingClientRect(), x = e.x - b.left, y = e.y - b.top, w = tip.offsetWidth; tip.style.left = Math.max(6, Math.min(b.width - w - 6, x + 14 + w > b.width ? x - w - 14 : x + 14)) + 'px'; tip.style.top = Math.max(6, y - tip.offsetHeight - 12) + 'px'; } function hide() { tip.hidden = true; }
  function frame(host, name, made, w) { var s = sv('svg', { viewBox: '0 0 ' + w + ' ' + made.h, width: w, height: made.h, role: 'img', 'aria-label': name }); s.appendChild(made.g); host.textContent = ''; host.appendChild(s); return s; }
  function putLines(host, name, rows, keys, unit) {
    var w = Math.floor(host.clientWidth), m = lines(rows, keys, w, unit), s = frame(host, name, m, w), cross = sv('g', { visibility: 'hidden' }), at = rows.length - 1; cross.appendChild(sv('line', { y1: m.T, y2: m.H, stroke: C.mute, 'stroke-width': 1 })); keys.forEach(function (k) { cross.appendChild(sv('circle', { r: 4.5, fill: k.color, stroke: C.bg, 'stroke-width': 2 })); }); s.appendChild(cross); s.setAttribute('tabindex', '0');
    function go(i) { at = Math.max(0, Math.min(rows.length - 1, i)); var x = m.px(at), b = s.getBoundingClientRect(); cross.setAttribute('visibility', 'visible'); cross.firstChild.setAttribute('x1', x); cross.firstChild.setAttribute('x2', x); keys.forEach(function (k, j) { var c = cross.childNodes[j + 1]; c.setAttribute('cx', x); c.setAttribute('cy', m.py(rows[at][k.k])); }); show({ x: b.left + x, y: b.top + m.T + 40 }, full(rows[at].d), keys.map(function (k) { return { v: say(rows[at][k.k]) + unit, name: k.name, color: k.color }; })); }
    function off() { cross.setAttribute('visibility', 'hidden'); hide(); } s.addEventListener('pointermove', function (e) { var x = e.clientX - s.getBoundingClientRect().left; go(Math.round((x - m.L) / (m.R - m.L) * (rows.length - 1))); }); s.addEventListener('pointerleave', off); s.addEventListener('blur', off); s.addEventListener('focus', function () { go(at); }); s.addEventListener('keydown', function (e) { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); go(at + (e.key === 'ArrowLeft' ? -1 : 1)); } });
  }
  function putBars(host, name, rows, color, top) {
    var w = Math.floor(host.clientWidth), m = bars(rows, w, color, top), s = frame(host, name, m, w); m.hit.forEach(function (h) { var r = sv('rect', { x: 0, y: h.y, width: w, height: h.h, rx: 6, fill: '#ffffff', 'fill-opacity': 0, tabindex: 0, role: 'img', 'aria-label': h.r.name + ': ' + h.r.tip.map(function (t) { return t.v + ' ' + t.name; }).join(', ') }), on = function (e) { r.setAttribute('fill-opacity', 0.06); var b = r.getBoundingClientRect(); show({ x: e && e.clientX || b.left + b.width / 2, y: b.top }, h.r.name, h.r.tip); }, off = function () { r.setAttribute('fill-opacity', 0); hide(); }; r.addEventListener('pointermove', on); r.addEventListener('focus', function () { on(); }); r.addEventListener('pointerleave', off); r.addEventListener('blur', off); s.appendChild(r); });
  }
  function grid(head, rows) { return el('div', { 'class': 'table-wrap' }, [el('table', { 'class': 'table table--fit' }, [el('thead', {}, [el('tr', {}, head.map(function (h) { return el('th', { text: h }); }))]), el('tbody', {}, rows.map(function (r) { return el('tr', {}, r.map(function (c, i) { return el(i ? 'td' : 'th', { text: c }); })); }))])]); }

  var ex = example(), files = [], own = false, D, V, K, tick; function exampleFiles() { return Object.keys(ex).map(function (k) { return { name: k + '.csv', text: toCsv(ex[k]) }; }); }
  function save(name, blob) { var a = el('a', { href: URL.createObjectURL(blob), download: name }); document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000); }
  function rate(id) { var s = $(id).value.trim(); if (!s) return null; var v = num(s); return isNaN(v) || v < 0 ? NaN : v; }
  // What each card shows. Used for the page and for the picture.
  function cards(v) {
    var hasT = D.has.time, L = [{ id: 'plan', title: 'Metres against plan', none: !D.has.shifts ? 'Open a Shifts file to see this.' : !v.reports ? 'No shift reports in this period.' : '', rows: v.days, keys: [{ k: 'actual', name: 'Drilled', color: C.a }].concat(v.planned ? [{ k: 'plan', name: 'Plan', color: C.mute, dash: 1 }] : []), unit: ' m', note: v.planned ? '' : 'No plan for this view. Open a Plan file to compare.', head: ['Date', 'Metres', 'Total', 'Plan'], tab: v.days.map(function (r) { return [short(r.d), say(r.m, 1), say(r.actual, 1), v.planned ? say(r.plan, 1) : '-']; }) },
      { id: 'rigs', title: 'Metres per rig', none: !D.has.shifts ? 'Open a Shifts file to see this.' : !v.reports ? 'No shift reports in this period.' : '', color: C.a, bars: v.rigs.map(function (g) { return { name: g.rig, v: g.metres, label: say(g.metres) + ' m', tip: [{ v: say(g.metres, 1) + ' m', name: 'drilled' }].concat(g.hours ? [{ v: say(g.per12, 1) + ' m', name: 'per 12 hours' }, { v: say(g.down, 1) + '%', name: 'downtime' }] : []) }; }), head: ['Rig', 'Metres', 'Per 12 h', 'Down'], tab: v.rigs.map(function (g) { return [g.rig, say(g.metres, 1), g.hours ? say(g.per12, 1) : '-', g.hours ? say(g.down, 1) + '%' : '-']; }) },
      { id: 'down', title: 'Downtime by cause', none: !hasT ? 'Open a Time file to see this.' : !v.hours ? 'No hours in this period.' : !v.causes.length ? 'No downtime in this period.' : '', color: C.a, bars: v.causes.slice(0, 6).concat(v.causes.length > 6 ? [{ name: 'All other causes', h: r1(v.causes.slice(6).reduce(function (s, c) { return s + c.h; }, 0)), n: v.causes.slice(6).reduce(function (s, c) { return s + c.n; }, 0) }] : []).map(function (c) { return { name: c.name, v: c.h, label: say(c.h, 1) + ' h', tip: [{ v: say(c.h, 1) + ' h', name: 'lost' }, { v: say(c.h / v.downtime * 100) + '%', name: 'of the downtime' }, { v: String(c.n), name: c.n === 1 ? 'time' : 'times' }] }; }), head: ['Cause', 'Hours', 'Share', 'Times'], tab: v.causes.map(function (c) { return [c.name, say(c.h, 1), say(c.h / v.downtime * 100) + '%', c.n]; }) },
      { id: 'lab', title: 'Samples sent and results back', none: !D.has.samples ? 'Open a Samples file to see this.' : !v.flow.length ? 'No samples up to this date.' : '', rows: v.flow, keys: [{ k: 'sent', name: 'Sent', color: C.a }, { k: 'back', name: 'Results back', color: C.b }], unit: '', note: v.open.length ? 'Waiting longest: ' + v.open.slice(0, 2).map(function (g) { return g.no + ' (' + say(g.left) + ' results, ' + g.days + ' days)'; }).join(', ') + '.' : 'Nothing is waiting.', head: ['Dispatch', 'Laboratory', 'Missing', 'Days'], tab: v.open.map(function (g) { return [g.no, g.lab || '-', say(g.left), g.days]; }), tabName: 'Show what is waiting' },
      { id: 'qc', title: 'QA/QC failures', none: !D.has.qc ? 'Open a QA/QC file to see this.' : !v.checked ? 'No control samples in this period.' : '', color: C.a, bars: v.qc.map(function (q) { return { name: q.type + ' (' + q.n + ' checked)', v: q.fail / q.n * 100, label: say(q.fail / q.n * 100, 1) + '%', tip: [{ v: String(q.fail), name: 'failed' }, { v: String(q.n), name: 'checked' }] }; }), note: v.fails.length ? v.fails.length + ' of ' + v.checked + ' control samples failed.' : 'No failures in ' + v.checked + ' control samples.', head: ['Sample', 'Type', 'Result'], tab: v.fails.map(function (q) { return [q.id, q.type, q.why]; }), tabName: 'Show the failures' }];
    return L;
  }
  function tiles(v, c) {
    var o = []; if (D.has.shifts) { o.push(['Metres drilled', say(v.metres) + ' m', v.ofPlan != null ? say(v.ofPlan) + '% of plan, ' + say(Math.abs(v.metres - v.planned)) + ' m ' + (v.metres < v.planned ? 'behind' : 'ahead') : v.reports + ' shift reports']); if (D.has.time) { o.push(['Metres per 12 hours', v.per12 == null ? '-' : say(v.per12, 1), v.perHour == null ? 'No drilling hours' : say(v.perHour, 1) + ' m per drilling hour']); o.push(['Downtime', v.down == null ? '-' : say(v.down, 1) + '%', say(v.downtime, 1) + ' of ' + say(v.hours, 1) + ' hours']); } }
    if (D.has.samples) { o.push(['Lab turnaround', v.turn == null ? '-' : say(v.turn, v.turn % 1 ? 1 : 0) + ' days', v.done ? 'Median of ' + v.done + ' finished, longest ' + v.longest : 'No finished dispatch']); o.push(['Results waiting', say(v.waiting), v.open.length ? 'Oldest: ' + v.open[0].days + ' days' : 'Nothing is waiting']); } if (D.has.qc) o.push(['QA/QC failures', String(v.fails.length), 'Of ' + v.checked + ' control samples']); if (c && c.per != null) o.push(['Cost per metre', say(c.per, 2) + (K ? ' ' + K : ''), c.miss.length ? 'Not all costs are typed' : 'From the rates you typed']); return o;
  }
  var kept = {};
  function draw() {
    var from = date($('from').value), to = date($('to').value), msg = '', list = $('cards'); hide();
    if (D.first == null) msg = 'There is nothing to draw yet.'; else if (from == null || to == null || isNaN(from) || isNaN(to)) msg = 'Choose both dates.'; else if (from > to) msg = 'The first date is after the last date.'; else if (to - from > 3700) {
      var who = function (day) { var q = D.shifts.filter(function (s) { return s.day === day; })[0], p = D.samples.filter(function (s) { return s.sent === day || s.back === day; })[0], c = D.qc.filter(function (s) { return s.day === day; })[0]; return q ? 'report ' + String(q.name).slice(0, 40) : p ? 'dispatch ' + String(p.no).slice(0, 40) : c ? 'QC sample ' + String(c.id).slice(0, 40) : ''; }, a1 = who(D.first), b1 = who(D.last);
      msg = 'Choose a period of ten years or less. Your dates run from ' + iso(D.first) + (a1 ? ' (' + a1 + ')' : '') + ' to ' + iso(D.last) + (b1 ? ' (' + b1 + ')' : '') + '. If that is not right, one of them has a wrong year.';
    }
    $('msg').textContent = msg; $('msg').hidden = !msg; $('out').hidden = !!msg; ['png', 'csv'].forEach(function (b) { $(b).disabled = !!msg; }); if (msg) { V = null; return; }
    V = view(D, { from: from, to: to, rig: $('rig').value }); var r = { metre: rate('r-metre'), hour: rate('r-hour'), standby: rate('r-standby'), other: rate('r-other') }, wrong = [r.metre, r.hour, r.standby, r.other].some(function (x) { return x != null && isNaN(x); }); K = $('cur').value.trim().slice(0, 8); var c = wrong || !D.has.shifts ? null : cost(V, r);
    $('cost').textContent = wrong ? 'A cost must be a number, zero or more.' : !D.has.shifts ? 'Open a Shifts file first.' : !c ? 'Nothing typed yet, so no cost is shown.' : 'Total: ' + say(c.total, 0) + (K ? ' ' + K : '') + (c.per == null ? '. No metres in this period.' : ', or ' + say(c.per, 2) + ' for each metre.') + (c.miss.length ? ' Not included: ' + c.miss.join(', ') + '.' : ''); $('cost').className = wrong ? 'calc__msg' : '';
    V.cost = c; var t = $('tiles'); t.textContent = ''; tiles(V, c).forEach(function (x) { t.appendChild(el('p', {}, [el('span', { text: x[0] }), el('b', { text: x[1] }), el('small', { text: x[2] })])); });
    list.querySelectorAll('details').forEach(function (e) { kept[e.dataset.id] = e.open; }); list.textContent = ''; var side = [0, 1].map(function () { return list.appendChild(el('div', { 'class': 'md__col' })); });
    cards(V).forEach(function (k) {
      var host = el('div', { 'class': 'md__plot' }), card = el('section', { 'class': 'md__card', 'data-id': k.id }, [el('h3', { text: k.title }), k.none ? el('p', { 'class': 'md__none', text: k.none }) : host, !k.none && k.note ? el('p', { text: k.note }) : null]); side[/lab|down/.test(k.id) ? 1 : 0].appendChild(card); if (k.none) return;
      if (k.rows) putLines(host, k.title, k.rows, k.keys, k.unit); else putBars(host, k.title, k.bars, k.color, k.id === 'qc' ? Math.max(10, Math.max.apply(null, k.bars.map(function (b) { return b.v; }))) : 0);
      if (k.tab.length) { var e = el('details', { 'data-id': k.id }, [el('summary', { text: k.tabName || 'Show as a table' }), grid(k.head, k.tab)]); e.open = !!kept[k.id]; card.appendChild(e); }
    });
    $('asof').textContent = (own ? 'Your files. ' : 'Made-up example. ') + full(from) + ' to ' + full(to) + ($('rig').value ? ', ' + $('rig').value : ', all rigs') + '. ' + (D.has.shifts && V.asOf < to ? 'The last shift report is from ' + full(V.asOf) + ', so the plan is compared on that day. ' : '') + (V.noHole ? V.noHole + ' sample or QA/QC lines have no hole, so they cannot be given to a rig.' : '');
  }
  function notes() {
    var n = $('notes'), put = function (title, a) { if (!a.length) return; n.appendChild(el('details', a.length < 4 ? { open: '' } : {}, [el('summary', { text: title + ' (' + a.length + ')' }), el('ul', {}, a.slice(0, 60).map(function (s) { return el('li', { text: s }); }).concat(a.length > 60 ? [el('li', { text: 'And ' + (a.length - 60) + ' more.' })] : []))])); }; n.textContent = '';
    if (own) D.files.forEach(function (f, i) { n.appendChild(el('p', { 'class': 'md__file' + (f.error ? ' is-bad' : '') }, [el('b', { text: f.name }), document.createTextNode(f.error ? ' was not used. ' + f.error : ' read as the ' + NAMES[f.kind] + ' table, ' + say(f.rows) + (f.rows === 1 ? ' line.' : ' lines.')), el('button', { type: 'button', text: 'Remove', 'aria-label': 'Remove ' + f.name, on: { click: function () { files.splice(i, 1); if (!files.length) own = false; renew(true); } } })])); });
    put('Lines left out', D.bad); put('Lines to look at', D.look); $('order-box').hidden = !(D.ask || (own && $('order').value)); $('back').hidden = !own;
  }
  function renew(whole) {
    D = load(own ? files : exampleFiles(), $('order').value); var s = $('rig'), was = s.value; s.textContent = ''; s.appendChild(el('option', { value: '', text: 'All rigs' })); D.rigs.forEach(function (g) { s.appendChild(el('option', { value: g, text: g })); }); s.value = D.rigs.indexOf(was) >= 0 ? was : ''; if (whole) $('period').value = 'all'; period(); notes(); draw();
  }
  function period() { var p = $('period').value; if (p === 'own' || D.last == null) return; $('to').value = iso(D.last); $('from').value = iso(p === 'all' ? D.first : Math.max(D.first, D.last - p + 1)); }
  function take(list) {
    list = Array.prototype.slice.call(list); if (!list.length) return; var wait = list.map(function (f) { return f.size > 2e7 ? Promise.resolve({ name: f.name, error: 'It is larger than 20 MB.' }) : f.arrayBuffer().then(function (b) { var t = decode(b); return { name: f.name, text: t.text, error: t.error }; }, function () { return { name: f.name, error: 'The browser could not read it.' }; }); });
    Promise.all(wait).then(function (a) { if (!own) files = []; own = true; a.forEach(function (f) { files = files.filter(function (g) { return g.name !== f.name; }).concat([f]); }); renew(true); $('notes').scrollIntoView({ block: 'nearest' }); });
  }
  // The picture: tiles and charts on one sheet, 1,200 wide.
  function picture() {
    var W = 1200, M = 32, g = sv('g'), y = 52, cw = (W - 2 * M - 28) / 2; txt(g, M, y, fit($('name').value.trim() || 'Drilling dashboard', W - 2 * M, 30, 1), { 'font-size': 30, fill: C.text, 'font-weight': 600 }); y += 28; txt(g, M, y, fit($('asof').textContent, W - 2 * M, 16), { 'font-size': 16 }); y += 26;
    var t = tiles(V, V.cost), n = Math.min(4, t.length), tw = (W - 2 * M - 14 * (n - 1)) / n; t.forEach(function (k, i) { var x = M + i % n * (tw + 14), ty = y + Math.floor(i / n) * 112; g.appendChild(sv('rect', { x: x, y: ty, width: tw, height: 98, rx: 10, fill: '#131c20' })); txt(g, x + 16, ty + 25, k[0], { 'font-size': 15 }); txt(g, x + 16, ty + 59, fit(k[1], tw - 30, 28, 1), { 'font-size': 28, fill: C.text, 'font-weight': 600 }); txt(g, x + 16, ty + 83, fit(k[2], tw - 30, 14)); }); y += Math.ceil(t.length / n) * 112 + 14;
    var col = [y, y]; cards(V).filter(function (k) { return !k.none; }).forEach(function (k) { var i = col[1] < col[0] ? 1 : 0, x = M + i * (cw + 28), m = k.rows ? lines(k.rows, k.keys, cw - 32, k.unit) : bars(k.bars, cw - 32, k.color, k.id === 'qc' ? Math.max(10, Math.max.apply(null, k.bars.map(function (b) { return b.v; }))) : 0), h = m.h + 62 + (k.note ? 24 : 0); g.appendChild(sv('rect', { x: x, y: col[i], width: cw, height: h, rx: 10, fill: 'none', stroke: C.grid })); txt(g, x + 16, col[i] + 30, k.title, { 'font-size': 18, fill: C.text, 'font-weight': 600 }); m.g.setAttribute('transform', 'translate(' + (x + 16) + ' ' + (col[i] + 46) + ')'); g.appendChild(m.g); if (k.note) txt(g, x + 16, col[i] + h - 12, fit(k.note, cw - 32, 14)); col[i] += h + 22; });
    y = Math.max(col[0], col[1]) + 10; txt(g, M, y, 'Drawn with geomindai.com/blog/mining-dashboard-template/'); var H = y + 22, s = sv('svg', { xmlns: NS, viewBox: '0 0 ' + W + ' ' + H, width: W, height: H }); s.appendChild(sv('rect', { width: W, height: H, fill: C.bg })); s.appendChild(g); return { s: s, w: W, h: H };
  }
  function png() {
    var p = picture(), url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(p.s)], { type: 'image/svg+xml' })), im = new Image(), no = function () { $('saved').textContent = 'The picture could not be made in this browser. Save the CSV, or take a screenshot.'; };
    im.onload = function () { var c = document.createElement('canvas'), z = 2; c.width = p.w * z; c.height = p.h * z; var x = c.getContext('2d'); x.drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(url); c.toBlob(function (b) { if (!b) return no(); save('drilling-dashboard.png', b); $('saved').textContent = 'Saved as drilling-dashboard.png.'; }); }; im.onerror = no; im.src = url;
  }
  $('files').addEventListener('change', function () { take(this.files); this.value = ''; }); $('open').addEventListener('click', function () { $('files').click(); }); $('back').addEventListener('click', function () { own = false; files = []; $('order').value = ''; renew(true); });
  ['dragover', 'drop'].forEach(function (n) { box.addEventListener(n, function (e) { if (!e.dataTransfer || Array.prototype.indexOf.call(e.dataTransfer.types, 'Files') < 0) return; e.preventDefault(); if (n === 'drop') take(e.dataTransfer.files); }); });
  $('period').addEventListener('change', function () { period(); draw(); }); ['from', 'to'].forEach(function (i) { $(i).addEventListener('change', function () { $('period').value = 'own'; draw(); }); }); $('rig').addEventListener('change', draw); $('order').addEventListener('change', function () { renew(true); });
  ['r-metre', 'r-hour', 'r-standby', 'r-other', 'cur'].forEach(function (i) { $(i).addEventListener('input', draw); }); $('png').addEventListener('click', function () { if (V) png(); }); $('csv').addEventListener('click', function () { if (!V) return; save('drilling-dashboard.csv', new Blob([toCsv(table(V, V.cost, K))], { type: 'text/csv' })); $('saved').textContent = 'Saved as drilling-dashboard.csv.'; });
  Object.keys(NAMES).forEach(function (k) { var b = $('t-' + k); if (b) b.addEventListener('click', function () { save(k + '-template.csv', new Blob([toCsv(ex[k])], { type: 'text/csv' })); }); });
  var last = 0; window.addEventListener('resize', function () { clearTimeout(tick); tick = setTimeout(function () { if (Math.abs(box.clientWidth - last) > 1) { last = box.clientWidth; draw(); } }, 150); }); last = box.clientWidth; renew(true);
})(typeof window !== 'undefined' ? window : this);
