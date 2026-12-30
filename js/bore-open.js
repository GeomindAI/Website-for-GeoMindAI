/* GeoMind AI: opens one gINT, Access, AGS, Excel or CSV file and finds the boreholes in it. Used by the file viewer and by the log maker. */
(function (root) {
  'use strict';
  var G = root.GeoFiles, R = root.BoreholeRead, B = root.BoreholeLog; if (!G || !R) return;
  var many = function (n, one, more) { return n.toLocaleString('en') + ' ' + (n === 1 ? one : more || one + 's'); };

  var KNOWN = /\.(gpj|gdt|glb|mdb|accdb|ags|xlsx|xlsm|csv|tsv|txt)$/i, NOTGINT = 'it is not a gINT project. Other programs use .gpj too: Grapher, jGRASP and Mitsubishi GX Developer';
  // Office keeps the names of its parts in UTF-16, in a list that may stand anywhere: the first and the last 256 KB are enough here.
  function holds(b, word) { var all = new Uint8Array(b), w = []; for (var i = 0; i < word.length; i++) w.push(word.charCodeAt(i), 0); var seek = function (from, to) { for (var p = from; p < to - w.length; p++) { var k = 0; while (k < w.length && all[p + k] === w[k]) k++; if (k === w.length) return true; } return false; }, n = all.length; return seek(0, Math.min(n, 262144)) || n > 262144 && seek(Math.max(262144, n - 262144), n); }
  function kindOf(b, name) {
    var head = String.fromCharCode.apply(null, new Uint8Array(b.slice(0, 40)));
    if (/^\x00\x01\x00\x00Standard (Jet|ACE) DB/.test(head)) return 'access'; if (/^PK\x03\x04/.test(head)) return 'xlsx';
    if (/^\xD0\xCF\x11\xE0/.test(head)) return holds(b, 'EncryptedPackage') ? 'locked' : /\.xls$/i.test(name) || holds(b, 'Workbook') ? 'xls' : 'ole'; if (/^SQLite format 3/.test(head)) return 'sqlite'; if (b.byteLength % 2048 === 0 && b.byteLength > 4096 && /^\x01\x00\x00\x00/.test(head) && /\.(gpj|gdt|glb|mdb)$/i.test(name)) return 'old'; return 'text';
  }
  // A table can have a heading GROUP, and a footnote can start with two stars. AGS has a second sign: the headings of the group on a line of their own.
  function agsLike(t, sep) {
    var has = function (re) { return new RegExp('(^|[\\r\\n])\\s*' + re.replace(/,/g, sep), 'i').test(t); }; if (has('"?GROUP"?\\s*,') && (has('"?HEADING"?\\s*,') || has('"?DATA"?\\s*,') && has('"?(UNIT|TYPE)"?\\s*,'))) return true;
    return has('"?\\*\\*\\??[A-Z]{2,5}"?\\s*(,|[\\r\\n]|$)') && has('"?\\*\\??[A-Z]{2,5}_[A-Z0-9]+"?');
  }
  function group(f, g, i, h) { return { name: h, type: g.types[i] || '', unit: g.units[i] || '', number: f.ags.version === 3 ? figures(g, h, i) : /^(\d+DP|\d+SF|\d+SCI|MC|U)$/i.test(g.types[i] || '') }; }
  async function read(name, buffer) {
    if (!buffer.byteLength) throw new Error('it is empty (0 bytes). If it is kept in OneDrive or SharePoint, download it fully first'); var kind = kindOf(buffer, name), f = { name: name, size: buffer.byteLength, kind: kind, tables: [], notes: [], error: '' };
    if (kind === 'access') {
      var db; try { db = G.openAccess(buffer); } catch (e) { throw new Error(e.code === 'encrypted' ? 'it is encrypted, so only the program that made it can open it, with its password' : 'it is damaged or encrypted (' + e.message + ')'); }
      f.version = db.version; f.db = db; f.tables = db.tables; if (db.linked.length) f.notes.push('This file only points to ' + many(db.linked.length, 'table') + ' kept in another file: ' + db.linked.slice(0, 6).join(', ') + (db.linked.length > 6 ? ' and more' : '') + '. Open that file too.');
      f.what = /\.glb$/i.test(name) ? 'gINT library' : /\.gdt$/i.test(name) ? 'gINT data template' : /\.gpj$/i.test(name) ? 'gINT project' : 'Access database';
    } else if (kind === 'xlsx') { f.what = 'Excel workbook'; var hollow = 0; (await G.readXlsx(buffer, true)).forEach(function (s) { hollow += s.hollow || 0; sheet(s).forEach(function (t) { f.tables.push(t); }); }); if (hollow) f.notes.push(many(hollow, 'cell') + (hollow === 1 ? ' holds a formula' : ' hold formulas') + ' without a stored result, so ' + (hollow === 1 ? 'it is' : 'they are') + ' empty here. Open the workbook in Excel, save it and open it here again.'); f.tables = named(f.tables); }
    else if (kind === 'text') {
      var t = G.decode(buffer);
      var start = t.slice(0, 200000), odd = '', named4 = /\.ags$/i.test(name) && /(^|[\r\n])\s*("?GROUP"?\s*,|"?\*\*\??[A-Za-z]{2,5}"?)/i.test(start); if (!named4 && !agsLike(start, ',')) odd = agsLike(start, ';') ? ';' : agsLike(start, '\t') ? '\t' : '';
      if (odd) t = G.parseDelimited(t.replace(/^\uFEFF/, ''), odd).map(function (r) { return !r.some(function (v) { return String(v == null ? '' : v).trim(); }) ? '' : r.map(function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; }).join(','); }).join('\r\n') + '\r\n';
      if (odd || named4 || agsLike(start, ',')) { f.ags = G.readAGS(t); if (odd) f.ags.issues.unshift({ rule: '6', line: 1, what: (odd === ';' ? 'Semicolons' : 'Tabs') + ' stand between the values. AGS needs commas. A spreadsheet does this when it saves the file. The values were read all the same.' }); f.kind = 'ags'; f.what = 'AGS ' + (f.ags.edition || f.ags.version) + ' file'; f.tables = f.ags.groups.map(function (g) { return { name: g.name, columns: g.heads.map(function (h, i) { return group(f, g, i, h); }), rows: function () { return g.rows; }, count: g.rows.length }; }); }
      else {
        var top = t.slice(0, 4000); if (/^\s*<(\?xml|!doctype|!--|[a-z][\w:]*[\s>])/i.test(top)) throw new Error(/schemas-microsoft-com:office:spreadsheet|progid="Excel/i.test(top) ? 'it is an older Excel file in XML. Open it in Excel and save it as .xlsx first' : /diggs/i.test(top) ? 'it is a DIGGS file, which this page does not read yet' : /<(html|table|!doctype html)/i.test(top) ? 'it is a web page' + (/\.xlsx?$/i.test(name) ? ' with an Excel name. Open it in Excel and save it as .xlsx first' : ', not a table') : 'it is an XML file, which this page does not read');
        var cut = G.parseDelimited(t); if (cut.some(function (r) { return r.length > 5000; })) throw new Error('it is not a gINT, Access, AGS, Excel or CSV file'); var s = sheet({ name: name.replace(/\.[^.]+$/, ''), rows: cut, delim: cut.delim }); if (!s.length || !s.some(function (q) { return q.columns.length > 1; }) || /\x00/.test(t.slice(0, 2000))) throw new Error(/\.gpj$/i.test(name) ? NOTGINT : 'it is not a gINT, Access, AGS, Excel or CSV file'); f.what = 'Text table'; f.kind = 'csv'; f.tables = named(s); }
    } else throw new Error(kind === 'locked' ? 'it has a password. Open it in Excel, take the password off (File, Info, Protect Workbook) and save it again' : /\.gpj$/i.test(name) && kind !== 'old' ? NOTGINT : kind === 'xls' ? 'it is an old Excel file. Save it as .xlsx first' : kind === 'sqlite' ? 'it is a SQLite database, which this page does not read yet' : kind === 'old' ? 'it looks like an Access 2.0 file, from before 1997, which this page cannot read. Write to us and we will tell you what can be done' : 'it is not a gINT, Access, AGS, Excel or CSV file');
    return f;
  }
  // AGS 3 does not say which columns are numbers. A column is one when all of its values are, and when it is not a name or a code.
  function figures(g, head, i) { if (/_(ID|REF|NO|FSET|LEG|GEOL|CODE|STAT|TYPE)$/i.test(head)) return false; var some = false; return g.rows.every(function (r) { var v = String(r[i] == null ? '' : r[i]).trim(); if (!v) return true; some = true; return /^-?(0|[1-9]\d*)?(\.\d+)?$/.test(v) && /\d/.test(v); }) && some; }
  // A sheet becomes one or more tables, wherever they stand on it. The lines above a table stay with it. A sheet without a table, such as a cover page, is kept as it is.
  function sheet(s) {
    var full = function (r) { return r.some(function (c) { return String(c == null ? '' : c).trim(); }); }; if (!s.rows.some(full)) return [];
    var raw = function (extra) { var W = s.rows.reduce(function (m, r) { return Math.max(m, r.length); }, 0), rows = [], lines = [], cols = []; s.rows.forEach(function (r, i) { if (full(r)) { rows.push(r); lines.push(i + 1); } }); for (var i = 0; i < W; i++) cols.push({ name: 'Column ' + (i + 1), type: '' }); return Object.assign({ name: s.name, sheet: s.name, columns: cols, rows: function () { return rows; }, count: rows.length, lines: lines }, extra); };
    var list = R.split(s.rows, s.merged); if (!list.length) return [raw({ plain: true })]; if (list[0].card) return [raw({ plain: true, above: list[0].above, cardOnly: true })];
    return list.map(function (t) { return { name: s.name, sheet: s.name, low: t.names.low, columns: t.names.map(function (h, i) { return { name: h, type: '' }; }), rows: function () { return t.rows; }, count: t.rows.length, lines: t.lines, above: t.above, delim: s.delim }; });
  }
  // Two tables on one sheet need two names.
  function named(list) { var n = {}; list.forEach(function (t) { n[t.name] = (n[t.name] || 0) + 1; }); var k = {}; list.forEach(function (t) { var a = t.name; if (n[a] > 1) { k[a] = (k[a] || 0) + 1; if (k[a] > 1) t.name = a + ' (' + k[a] + ')'; } }); return list; }
  function understand(f) {
    if (f.site) return f; var plainTables = f.tables.map(function (t) { var c = t.columns.map(function (c) { return c.name; }); if (t.low) c.low = t.low; return { name: t.name, sheet: t.sheet, columns: c, rows: t.cardOnly || t.plain ? [] : t.rows(), lines: t.lines, above: t.above, delim: t.delim }; });
    f.site = f.ags ? R.fromAGS(f.ags) : R.fromTables(plainTables, { guess: f.kind === 'access' ? 'ft' : '', set: f.set, unit: f.unit || '', db: f.kind === 'access', file: f.name.replace(/\.[^.]+$/, '') }); f.issues = R.check(f.site, B); f.holes = f.site.holes.filter(function (h) { return h.layers.length || h.samples.length || h.values.length || h.from === 'list'; });
    f.filled = f.tables.filter(function (t) { return t.rows().length; }).length;
    // what could not be read is a problem of its own, at the top of the list
    f.harm = (f.db ? f.db.damage : f.ags && f.ags.torn ? [f.ags.torn] : []).concat(f.tables.filter(function (t) { return t.error || t.harm; }).map(function (t) { return t.name + ': ' + (t.error || t.harm); }));
    f.issues = f.harm.map(function (q) { return { sev: 'high', title: f.ags ? 'The file is cut off' : 'The file is damaged', hole: '', detail: q, fix: f.ags ? 'Copy or download the file again, or ask for a new one. Everything after this line is missing, and nothing in the file says how much that is.' : 'Look for an older copy or a backup first. "Compact and Repair" in Microsoft Access can sometimes save more: use it on a copy.' }; }).concat(f.issues); return f;
  }
  // Every file of a folder, and of the folders in it. Files of other programs are passed over.
  async function walk(entries) {
    var out = [], one = async function (e) {
      if (e.isFile) await new Promise(function (ok) { if (!KNOWN.test(e.name)) return ok(); e.file(function (f) { f.path = e.fullPath.replace(/^\//, ''); out.push(f); ok(); }, ok); });
      else if (e.isDirectory) { var r = e.createReader(), part; do { part = await new Promise(function (ok) { r.readEntries(ok, function () { ok([]); }); }); for (var i = 0; i < part.length; i++) await one(part[i]); } while (part.length); }
    };
    for (var i = 0; i < entries.length; i++) await one(entries[i]); return out;
  }

  // ---- shared by both pages: what is not on the logs, all logs in one file, readings, printing, pictures
  // takes: the units that a page uses when the file names none.
  function told(f, takes) {
    var s = f.site || {}, out = (s.notes || []).slice(), list = function (a, n) { return a.slice(0, n).join(', ') + (a.length > n ? ' and ' + (a.length - n) + ' more' : ''); }, whole = [];
    (s.left || []).forEach(function (q) { if (q.cells) { var c = q.cells.map(function (v) { return String(v).trim(); }).filter(Boolean); if (c.length) out.push('Not on the logs, from the lines above or below ' + q.table + ': ' + list(c, 10) + '.'); } else if (q.all && !q.why) whole.push(q.table + ' (' + many(q.rows, 'row') + ')'); else out.push(q.all ? q.table + ' (' + many(q.rows, 'row') + ') is not on the logs: ' + q.why + '.' : q.cols ? 'Not on the logs, from ' + q.table + ': ' + list(q.cols, 14) + '.' : 'In ' + q.table + ', ' + (q.lines.length === 1 ? 'row ' : 'rows ') + list(q.lines, 10) + (q.lines.length === 1 ? ' is' : ' are') + ' not used: ' + q.why + '.'); });
    if (whole.length) out.push('Not on the logs: ' + list(whole, 12) + '.');
    var U = s.testUnit || {}, NAMES = { PP: 'the pocket penetrometer', UC: 'the unconfined strength', 'Dry dens.': 'the dry density', TV: 'the torvane' }, bareUnit = Object.keys(NAMES).filter(function (k) { return !U[k] && (f.holes || []).some(function (h) { return h.samples.some(function (q) { return q.tests && typeof q.tests[k] === 'number'; }); }); }).map(function (k) { return NAMES[k]; }); takes = takes || {}; Object.keys(takes).forEach(function (k) { var i = bareUnit.indexOf(NAMES[k]); if (i < 0) return; bareUnit.splice(i, 1); out.push('The file gives no unit for ' + NAMES[k] + '. The log takes it to be in ' + takes[k] + '. If that is wrong, change it under "Layout, logo and columns".'); }); if (bareUnit.length) out.push('The file gives no unit for ' + list(bareUnit, 4) + ', so the log prints ' + (bareUnit.length === 1 ? 'the number' : 'the numbers') + ' without one.'); var bare = f.tables.filter(function (t) { return t.plain && !t.cardOnly && t.name !== 'Read me' && !(t.count === 1 && t.rows()[0].filter(function (c) { return R.known(c); }).length > 1); }).map(function (t) { return t.name; }); if (bare.length) out.push('No table was found on ' + (bare.length === 1 ? 'the sheet ' : 'these sheets: ') + list(bare, 8) + '.'); return out;
  }
  // Every log of a set, with one key for all of them at the end.
  async function book(holes, options, step) {
    var out = { pages: [], drawn: 0, empty: [], cut: [], odd: [], used: [] }, o = Object.assign({}, options, { key: false });
    for (var i = 0; i < holes.length; i++) {
      var h = holes[i]; if (!h.layers.length && !h.samples.length && !(h.values || []).length) { out.empty.push(h.id); continue; }
      var r = B.layout(h, o); r.pages.forEach(function (p) { out.pages.push(p); }); out.used.push(r.used); out.drawn++; if (r.notes.length) out.cut.push(h.id); if (r.pages.some(function (p) { return p.odd; })) out.odd.push(h.id);
      if (step && i % 20 === 19) { step(i + 1, holes.length); await new Promise(function (ok) { setTimeout(ok, 0); }); }
    }
    if (options.key && out.used.length) B.keyPages(out.used, options).forEach(function (p) { out.pages.push(p); }); return out;
  }
  function booked(r) {
    var ids = function (a) { return a.slice(0, 6).join(', ') + (a.length > 6 ? ' and ' + (a.length - 6) + ' more' : ''); }, s = 'Saved ' + many(r.drawn, 'log') + ' on ' + many(r.pages.length, 'page') + '.';
    if (r.empty.length) s += ' Without a log, because there are no layers and no samples: ' + ids(r.empty) + '.'; if (r.cut.length) s += ' Not everything fits on ' + ids(r.cut) + ': open ' + (r.cut.length === 1 ? 'it' : 'them') + ' here to see what was left out.'; if (r.odd.length) s += ' ' + ids(r.odd) + (r.odd.length === 1 ? ' has' : ' have') + ' letters that our PDF cannot hold. Print ' + (r.odd.length === 1 ? 'it' : 'them') + ' and choose "Save as PDF" there.'; return s;
  }
  // Grades and cone readings as tables: one depth and two depths need two tables. before(h) gives the first cells of a row.
  function readings(list, before, head, unit) {
    var names = [], out = [], cell = function (v, k) { return v.raw && v.raw[k] != null ? v.raw[k] : v.v[k]; }; list.forEach(function (h) { (h.values || []).forEach(function (v) { Object.keys(v.v).forEach(function (k) { if (names.indexOf(k) < 0) names.push(k); }); }); }); if (!names.length) return out;
    [['Readings', true], ['Grades', false]].forEach(function (q) { var rows = []; list.forEach(function (h) { (h.values || []).forEach(function (v) { if ((v.base == null || !!v.point) !== q[1]) return; rows.push(before(h).concat(q[1] ? [v.top] : [v.top, v.base], unit ? [unit(h)] : [], names.map(function (k) { var x = cell(v, k); return x === undefined ? null : x; }))); }); }); if (rows.length) out.push({ name: q[0], head: head.concat(q[1] ? ['Depth'] : ['From', 'To'], unit ? ['Unit'] : [], names), rows: rows }); }); return out;
  }
  // One sheet of paper for each page, and no empty one after it.
  function print(pages, paper, title) {
    var f = document.createElement('iframe'), d; f.setAttribute('aria-hidden', 'true'); f.style.cssText = 'position:fixed;width:0;height:0;border:0'; document.body.appendChild(f); d = f.contentDocument; d.open(); d.write('<!doctype html><title></title><style>@page{size:' + (paper === 'a4' ? '210mm 297mm' : '8.5in 11in') + ';margin:0}html,body{margin:0}svg{display:block;width:100%;height:auto;break-after:page}svg:last-child{break-after:auto}</style>' + pages.map(function (p) { return B.svg(p); }).join('')); d.close(); d.title = title;
    setTimeout(function () { f.contentWindow.focus(); f.contentWindow.print(); setTimeout(function () { f.remove(); }, 60000); }, 150);
  }
  function picture(p, name, done) {
    var img = new Image(), url = URL.createObjectURL(new Blob([B.svg(p, { size: true })], { type: 'image/svg+xml' })), sad = function () { URL.revokeObjectURL(url); done('The picture could not be made in this browser. Use the PDF.'); }; img.onerror = sad;
    img.onload = function () { var c = document.createElement('canvas'); c.width = Math.round(p.w * 3); c.height = Math.round(p.h * 3); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); c.toBlob(function (b) { if (!b) return sad(); G.save(b, G.fileNames([name], '.png')[0]); done('Saved the picture.'); }, 'image/png'); }; img.src = url;
  }

  root.BoreOpen = { KNOWN: KNOWN, read: read, understand: understand, sheet: sheet, walk: walk, told: told, book: book, booked: booked, readings: readings, print: print, picture: picture };
})(typeof window !== 'undefined' ? window : globalThis);
