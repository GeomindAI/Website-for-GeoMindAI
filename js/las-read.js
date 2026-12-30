/* GeoMind AI: reads LAS well log files in the browser (the text format of the Canadian Well Logging Society, versions 1.2, 2.0 and 3.0), checks them, and writes a clean LAS 2.0 file.
   Written from the published standard. No library, nothing is uploaded.

   read(text, name) gives { name, version, stated, wrap, well: [line], params: [line], other, extra: [{ name, lines }], sets: [set], head, checks: [{ bad, text }] }
     line  = { m: mnemonic, u: unit, v: value, d: description, fmt, link, of }
     set   = { name, n: rows, index: curve, curves: [curve], unit, time, clock: [text], step, even, way, log, raw }        curves[0] is the index: depth or time
     curve = { m, name, u, d, code, type: 'number' | 'text', v: values, n: how many have a value, lo, hi, p1, p2, p50, p98, p99, dec: decimals as written, wrong: the unit cannot be right }
     check = bad: a problem for sure. Not bad: something to look at.
   write(file, set, { from, to }) gives { text, changes: [text], left, gone }, or { text: '', why } when a clean file would have to guess */
(function (root) {
  'use strict';
  var node = typeof module !== 'undefined' && module.exports;
  function fail(code, text) { var e = new Error(text); e.code = code; return e; }
  function count(n) { return n.toLocaleString('en-US'); }
  function many(n, w) { return count(n) + ' ' + w + (n === 1 ? '' : 's'); }
  function num(x, d) { return !isFinite(x) ? '?' : d == null ? String(+x.toPrecision(10)) : String(+x.toFixed(d)); }
  function some(a, most) { most = most || 8; return a.slice(0, most).join(', ') + (a.length > most ? ' and ' + count(a.length - most) + ' more' : ''); }
  function once(n) { return n === 1 ? 'once' : count(n) + ' times'; }

  // ------------------------------------------------------------------ bytes to letters
  // The upper half of the old DOS letters (code page 850). Browsers do not know it.
  var DOS = '\u00c7\u00fc\u00e9\u00e2\u00e4\u00e0\u00e5\u00e7\u00ea\u00eb\u00e8\u00ef\u00ee\u00ec\u00c4\u00c5\u00c9\u00e6\u00c6\u00f4\u00f6\u00f2\u00fb\u00f9\u00ff\u00d6\u00dc\u00f8\u00a3\u00d8\u00d7\u0192\u00e1\u00ed\u00f3\u00fa\u00f1\u00d1\u00aa\u00ba\u00bf\u00ae\u00ac\u00bd\u00bc\u00a1\u00ab\u00bb\u2591\u2592\u2593\u2502\u2524\u00c1\u00c2\u00c0\u00a9\u2563\u2551\u2557\u255d\u00a2\u00a5\u2510\u2514\u2534\u252c\u251c\u2500\u253c\u00e3\u00c3\u255a\u2554\u2569\u2566\u2560\u2550\u256c\u00a4\u00f0\u00d0\u00ca\u00cb\u00c8\u0131\u00cd\u00ce\u00cf\u2518\u250c\u2588\u2584\u00a6\u00cc\u2580\u00d3\u00df\u00d4\u00d2\u00f5\u00d5\u00b5\u00fe\u00de\u00da\u00db\u00d9\u00fd\u00dd\u00af\u00b4\u00ad\u00b1\u2017\u00be\u00b6\u00a7\u00f7\u00b8\u00b0\u00a8\u00b7\u00b9\u00b3\u00b2\u25a0\u00a0';
  var LETTERS = [['windows-1252', 'Western Europe, Windows'], ['cp850', 'Western Europe, DOS'], ['windows-1250', 'Central Europe, Windows'], ['windows-1251', 'Cyrillic, Windows'], ['ibm866', 'Cyrillic, DOS'], ['koi8-r', 'Cyrillic, KOI8']];
  // what the bytes are. sure is false when the file does not tell and the letters could be others.
  function letters(buf, how) {
    var b = new Uint8Array(buf), m = Math.min(b.length, 600) & ~1, zero = [0, 0], i, s;
    if (how) return { text: how === 'cp850' ? dos(b) : new TextDecoder(how).decode(b), how: how, sure: false };
    if (b[0] === 0xFF && b[1] === 0xFE) return { text: new TextDecoder('utf-16le').decode(b), how: 'utf-16', sure: true };
    if (b[0] === 0xFE && b[1] === 0xFF) return { text: new TextDecoder('utf-16be').decode(b), how: 'utf-16', sure: true };
    for (i = 0; i < m; i++) if (!b[i]) zero[i & 1]++; // two bytes for each letter, without the mark at the start: every second byte is zero
    if (m > 20 && zero[1] > m * 0.4 && zero[0] < m * 0.02) return { text: new TextDecoder('utf-16le').decode(b), how: 'utf-16', sure: true };
    if (m > 20 && zero[0] > m * 0.4 && zero[1] < m * 0.02) return { text: new TextDecoder('utf-16be').decode(b), how: 'utf-16', sure: true };
    s = new TextDecoder('utf-8').decode(b); return s.indexOf('\uFFFD') < 0 ? { text: s, how: 'utf-8', sure: true } : { text: new TextDecoder('windows-1252').decode(b), how: 'windows-1252', sure: false };
  }
  function dos(b) { var out = [], i, k, part, n = b.length; for (i = 0; i < n; i += 8192) { part = b.subarray(i, i + 8192); out.push(String.fromCharCode.apply(null, part)); } return out.join('').replace(/[\x80-\xff]/g, function (c) { k = c.charCodeAt(0) - 128; return DOS.charAt(k); }); }
  function decode(buf, how) { return letters(buf, how).text; }

  // ------------------------------------------------------------------ one line of a heading: MNEM.UNIT  DATA : DESCRIPTION
  // The first dot, the first space after it and the last colon divide the line. Real files bend this, so a few common habits are read too.
  var UNITS = /^(m|f|ft|feet|deg|s|sec|ms|min|hr|gapi|api|ohmm|ohm-m|ohm\.m|us\/f|us\/ft|us\/m|g\/c3|g\/cc|g\/cm3|k\/m3|kg\/m3|v\/v|mv|in|mm|cm|pu|%|b\/e|degc|degf|cps|ppm)$/i;
  var SPACED = /^((deg(rees?)?|\u00b0)\s[CFK]|ohms?\sm(et(er|re)s?)?|[a-z0-9]{1,5}\s\/\s[a-z0-9]{1,5})(?=\s|:|$)/i; // units with a space inside: DEG C, OHM M, G / CC
  function heading(l, three, curve) {
    var fmt = '', link = '', u = '', q, rest; l = l.trim();
    if (three) { q = /\s*\|\s*([^|]*)$/.exec(l); if (q && q.index > 0) { link = q[1].trim(); l = l.slice(0, q.index); } q = /\s*\{([^{}]*)\}\s*$/.exec(l); if (q) { fmt = q[1].trim(); l = l.slice(0, q.index); } }
    var dot = l.indexOf('.'), m = dot < 0 ? '' : l.slice(0, dot).trim(), digit = /^\d/.test(l.slice(dot + 1));
    var twin = /^[^\s:]+:\d{1,3}$/.test(m) && (curve || !digit); // GR:1.GAPI, as some programs number curves with one name
    var wide = curve && m.length < 40 && m.indexOf(':') < 0 && l.indexOf(':', dot) > 0 && !digit; // TOTAL GAS.PPM : a name with a space in it
    if (!m || /\s/.test(m) && !wide || m.indexOf(':') >= 0 && !twin) { q = /^([^\s:]+)\s*([\s\S]*)$/.exec(l); if (!q) return null; m = q[1]; rest = q[2]; } // no dot after the name
    else { u = (SPACED.exec(l.slice(dot + 1)) || /^[^\s:]*/.exec(l.slice(dot + 1)))[0]; rest = l.slice(dot + 1 + u.length); }
    var col = rest.lastIndexOf(':'), first = rest.indexOf(':'), v = col < 0 ? rest : rest.slice(0, col), d = col < 0 ? '' : rest.slice(col + 1);
    if (first >= 0 && first < col && (curve || !rest.slice(0, first).trim() || /^\s*[-+]?[\d.]+\s+$/.test(rest.slice(0, first)))) { v = rest.slice(0, first); d = rest.slice(first + 1); }
    v = v.trim(); if (curve && !u && UNITS.test(v)) { u = v; v = ''; } return { m: m, u: u, v: v, d: d.trim(), fmt: fmt, link: link, bare: col < 0 };
  }
  // In version 1.2 the name of the thing stands before the colon and its value after it, from the company on. Many files say 1.2 and do it the other way round. The words themselves show which is which.
  var LABEL = /^(company( name)?|well( name| number| no\.?)?|field( name)?|location|province|county|state|country|(logging |log )?service company|logging (company|contractor)|contractor|(log|logged|logging|service) date|date( logged)?|unique well (id|identifier|identification)|uwi|api( number)?|(ercb |eub |aer )?licen[cs]e( number| no\.?)?|operator)$/i;
  function orient(list, old) {
    var left = 0, right = 0, lines = list.filter(function (o) { return !/^(STRT|STOP|STEP|NULL)$/i.test(o.m) && (o.v || o.d); });
    lines.forEach(function (o) { // a colon in the value itself: COMPANY: SOMEBODY: SOMEWHERE
      var c = o.v.indexOf(':'); if (c > 0 && LABEL.test(o.v.slice(0, c).trim())) { o.d = o.v.slice(c + 1).trim() + (o.d ? ': ' + o.d : ''); o.v = o.v.slice(0, c).trim(); }
      o.before = LABEL.test(o.v); o.after = LABEL.test(o.d); if (o.before && !o.after) left++; else if (o.after && !o.before) right++;
    });
    lines.forEach(function (o) {
      var turn = o.before !== o.after ? o.before : left > right || left === right && old ? o.d && (o.v ? isNaN(+o.v) : true) && !o.after : false, v = o.v; if (o.before === o.after && !old) turn = false;
      if (turn) { o.v = o.d; o.d = v; } delete o.before; delete o.after;
    });
  }

  // ------------------------------------------------------------------ the numbers
  var NONE = /^(|nan|null|none|n\/?a|#n\/?a|#value!|-+|\*+|\.|\?+|[-+]?1?\.?#(ind|qnan|snan|inf)\w*|[-+]?inf(inity)?|\(null\))$/i;
  // a number, NaN for the usual words that mean "no value", undefined for anything else
  function number(t, comma) { var x = +t; if (x === x && t !== '') return isFinite(x) ? x : NaN; if (comma && /^[-+]?\d*,\d+(e[-+]?\d+)?$/i.test(t)) return +t.replace(',', '.'); if (/^[-+]?\d*\.?\d+d[-+]?\d+$/i.test(t)) return +t.replace(/d/i, 'e'); return NONE.test(t) ? NaN : undefined; }
  // how many decimals the text of a number needs when it is written without an exponent
  function decimals(t) { var q = /^[-+]?\d*(?:[.,](\d*))?(?:[ed]([-+]?\d+))?$/i.exec(t); return q ? Math.max(0, (q[1] || '').length - (+q[2] || 0)) : 0; }
  // 12.5-999.25 are two numbers: programs with fixed columns leave no space when a number fills its column
  var GLUED = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:-(?:\d+\.?\d*|\.\d+))+$/;
  function unglue(r) { var out = [], hit = false; r.forEach(function (t) { if (t.indexOf('-', 1) > 0 && GLUED.test(t)) { hit = true; t.replace(/([\d.])-/g, '$1 -').split(' ').forEach(function (q) { out.push(q); }); } else out.push(t); }); return hit ? out : null; }
  var SIGN = { comma: ',', semi: ';', tab: '\t', space: ' ' };
  function quoted(l, mark) { var out = [], i = 0, n = l.length; while (i <= n) { while (mark === ' ' && i < n && /\s/.test(l.charAt(i))) i++; if (mark === ' ' && i >= n) break; while (mark !== ' ' && mark !== '\t' && l.charAt(i) === ' ') i++; if (l.charAt(i) === '"') { var j = l.indexOf('"', i + 1); if (j < 0) j = n; out.push(l.slice(i + 1, j)); i = j + 1; if (mark !== ' ') { j = l.indexOf(mark, i); i = j < 0 ? n + 1 : j + 1; } continue; } var k = i; if (mark === ' ') { while (k < n && !/\s/.test(l.charAt(k))) k++; } else { k = l.indexOf(mark, i); if (k < 0) k = n; } out.push(l.slice(i, k).trim()); i = k + 1; } return out; }
  function pieces(l, how) { if (l.indexOf('"') >= 0) return quoted(l, SIGN[how]); if (how === 'space') { l = l.trim(); return l ? l.split(/\s+/) : []; } return l.split(SIGN[how]).map(function (q) { return q.trim(); }); }

  // Which mark stands between the values? The heading of version 3 says so. In older files the lines decide: the mark that gives one value for each curve.
  function marks(lines, nc, said) {
    var score = {}, how = '', best = 0, comma = false;
    ['tab', 'comma', 'semi', 'space'].forEach(function (k) {
      var hit = {}, top = 0, clean = true; score[k] = 0; if (k !== 'space' && !lines.some(function (l) { return l.indexOf(SIGN[k]) >= 0; })) return;
      lines.forEach(function (l) {
        var p = pieces(l, k), n = p.length, w; if (k === 'space' && n !== nc) { w = unglue(p); if (w && w.length === nc) n = nc; } if (n === nc + 1 && p[n - 1] === '') n--;
        if (k !== 'space' && p.some(function (q) { return /\d\s+[-+.]?\d/.test(q) && !/\d[:\/]\d|\d-\d/.test(q); })) clean = false; hit[n] = (hit[n] || 0) + 1; // "1 12" between two commas: the comma is a decimal sign here
      });
      Object.keys(hit).forEach(function (n) { if (nc ? +n === nc : +n > 1 && hit[n] > top) top = hit[n]; }); score[k] = clean ? top / lines.length : 0;
    });
    if (said && (score[said] >= 0.5 || !(Math.max(score.tab, score.comma, score.semi, score.space) >= 0.9))) how = said;
    else if (score.tab >= 0.95) how = 'tab'; else if (score.comma >= 0.5 && score.comma >= score.space) how = 'comma'; else if (score.semi >= 0.5 && score.semi >= score.space) how = 'semi'; else if (score.space >= 0.5) how = 'space';
    else { // the number of values does not fit anywhere: take the mark that leaves numbers
      ['space', 'comma', 'semi', 'tab'].forEach(function (k) { var good = 0, all = 0; if (k !== 'space' && !lines.some(function (l) { return l.indexOf(SIGN[k]) >= 0; })) return; lines.slice(0, 40).forEach(function (l) { pieces(l, k).forEach(function (t) { all++; if (number(t, true) !== undefined) good++; }); }); if (all && good / all > best + 0.05) { best = good / all; how = k; } }); how = how || 'space';
    }
    if (how !== 'comma') comma = lines.some(function (l) { return pieces(l, how).some(function (t) { return /^[-+]?\d*,\d+$/.test(t); }); });
    return { how: how, comma: comma, wrong: said && how !== said ? said : '' };
  }

  // The table after ~A. opt: { wrap, dlm, line: number of its first line in the file }
  function table(text, from, to, defs, opt) {
    var nc = defs.length, sample = [], far = [], n = 0, cap = 0, c, i, j, k, l;
    var info = { rows: 0, nc: 0, short: 0, long: 0, glued: 0, spare: 0, blank: 0, notes: 0, none: {}, wrapped: false };
    function gather(i, most, into) { var j, l; while (i < to && into.length < most) { j = text.indexOf('\n', i); if (j < 0 || j > to) j = to; l = text.slice(i, j); i = j + 1; if (/\S/.test(l) && !/^\s*#/.test(l)) into.push(l.replace(/\r$/, '')); } return i; }
    var seen = gather(from, 200, sample); if (!sample.length) return { curves: [], n: 0, raw: info };
    if (seen < to) { [0.5, 0.97].forEach(function (q) { var a = text.indexOf('\n', Math.floor(from + (to - from) * q)); if (a > seen && a < to) gather(a + 1, far.length + 60, far); }); }
    var mk = marks(sample.concat(far), nc, opt.dlm), how = mk.how, comma = mk.comma; info.how = how; info.comma = comma; info.dlm = mk.wrong; if (how !== 'space') info.mark = how;

    // how many values does a line hold?
    var hits = {}, top = 0, fit = 0; sample.forEach(function (q) { var p = pieces(q, how), a = p.length, w; if (how === 'space' && a !== nc) { w = unglue(p); if (w && (w.length === nc || !nc)) a = w.length; } if (a === nc + 1 && p[a - 1] === '') a--; hits[a] = (hits[a] || 0) + 1; if (a === nc) fit++; });
    Object.keys(hits).forEach(function (a) { if (!top || hits[a] > hits[top]) top = +a; });
    if (!nc) { info.unnamed = true; nc = opt.wrap && how === 'space' ? lonely() || top : top; for (j = 0; j < nc; j++) defs.push({ m: j ? 'COL' + (j + 1) : 'DEPT', u: '', v: '', d: '', fmt: '' }); fit = hits[nc] || 0; }
    // the number of values between two lines that hold a single one, for a broken file without a list of curves
    function lonely() { var sums = {}, sum = 0, best = 0; sample.forEach(function (q) { var a = pieces(q, how).length; if (a === 1) { if (sum) sums[sum + 1] = (sums[sum + 1] || 0) + 1; sum = 0; } else sum += a; }); Object.keys(sums).forEach(function (a) { if (!best || sums[a] > sums[best]) best = +a; }); return best; }

    var dec = [], exps = [], nw = [], words = [], texts = [], cols = [], step = 0, dir = 0, reach = 0, k0 = 0, pend = 0, adds = false, sure = true, share = fit / sample.length;
    for (c = 0; c < nc; c++) { dec[c] = 0; exps[c] = 0; nw[c] = 0; words[c] = texts[c] = null; }
    // lines that are broken into several although the heading says they are not, and the other way round
    if (how === 'space' && share < 0.5 && nc > 1 && (opt.wrap || top < nc)) {
      // if everything adds up from the first line to the last, nothing is missing
      if ((adds = complete())) { info.wrapped = true; if (!opt.wrap) info.wrong = 'NO'; }
      // otherwise a first look at 60 steps, with what the heading says about the step or at least about the direction. So an error in the very first steps is seen too
      var dry = null, more1, seen = function () { dry = walk(function () {}, 60); return dry.done > 2 && dry.lost <= Math.max(1, dry.done * 0.1) || agree(dry.all, true); };
      if (!adds && !(opt.step && (go(opt.step), seen())) && !(opt.dir && (go(opt.dir, true), seen()))) { go(0); seen(); }
      if (!adds && dry.done && dry.done > dry.lost * (opt.wrap ? 1 : 4) && (opt.wrap || dry.done > 1)) {
        info.wrapped = true; if (!opt.wrap) info.wrong = 'NO'; var gaps = [], order, known = step + ' ' + reach, mid, alike = function (s) { return gaps.filter(function (g) { return Math.abs(g - s) <= Math.abs(s) * 0.15; }).length; }; for (i = 1; i < dry.at.length; i++) if (dry.at[i] !== dry.at[i - 1]) gaps.push(dry.at[i] - dry.at[i - 1]);
        order = gaps.slice(); gaps.sort(function (a, b) { return Math.abs(a) - Math.abs(b); }); mid = gaps[gaps.length >> 1];
        if (gaps.length > 1) {
          if (alike(mid) >= gaps.length * 0.6) go(mid); else if (opt.step && alike(opt.step) >= gaps.length * 0.5) go(opt.step); // an error near the start: the heading says how far apart the steps are
          else { i = gaps.filter(function (g) { return g > 0; }).length; if (i >= gaps.length * 0.9) go(Math.abs(mid), true); else if (i <= gaps.length * 0.1) go(-Math.abs(mid), true); // the steps are not the same: only the direction counts
            else if (order.length > 2 && Math.abs(order[1] - order[0]) <= Math.abs(order[0]) * 0.05 && Math.abs(order[2] - order[0]) <= Math.abs(order[0]) * 0.05) go(order[0]); else go(0); } // the look went wrong after a good start: the first steps
        } else if (opt.step && (!gaps.length || gaps[0] / opt.step > 0.5 && gaps[0] / opt.step < 3.5)) go(opt.step); else if (!opt.dir) go(0); // too few steps to measure
        if (step && step + ' ' + reach !== known) dry = walk(function () {}, 60); more1 = Object.keys(dry.firsts).sort(function (a, b) { return dry.firsts[b] - dry.firsts[a]; })[0]; if (dry.firsts[more1] >= dry.done * 0.9) k0 = +more1;
        // a short file does not prove how it is built, so the heading has to. If it confirms every step, all of them count. If it confirms only those before the first error, nothing behind it is used
        sure = dry.done >= (step && reach < Infinity ? 5 : 20); if (!sure && !(sure = agree(dry.all, true))) { for (i = 0; i < dry.all.length && !dry.all[i][1]; i++); if (!agree(dry.all.slice(0, i + 1), false)) info.vague = true; }
      } else if (!adds && opt.wrap) { info.wrapped = true; info.stream = true; }
    } else if (opt.wrap && share >= 0.5 && nc > 1) info.wrong = 'YES';
    if (!info.wrapped && share < 0.5) {
      if (top > nc && hits[top] > sample.length * 0.6) {
        if (how === 'space' && sample.every(function (q) { var p = pieces(q, how); return p.length <= nc || p.slice(nc - 1).some(function (t) { return number(t, comma) === undefined; }); })) info.join = true; // the last curve holds words with spaces between them
        else for (; nc < top; nc++) { defs.push({ m: 'COL' + (nc + 1), u: '', v: '', d: 'no name in the heading', fmt: '' }); info.spare++; c = nc; dec[c] = exps[c] = nw[c] = 0; words[c] = texts[c] = null; }
      } else if (top < nc && hits[top] > sample.length * 0.9 && sample.length > 2) info.fewer = top;
    }
    info.nc = nc;
    // a column of words keeps its words as they are
    var plainLines = info.wrapped ? [] : sample.concat(far); for (c = 0; c < nc; c++) { var w = 0; plainLines.forEach(function (q) { var t = pieces(q, how)[c]; if (t && number(t, comma) === undefined && !GLUED.test(t)) w++; }); if (w && (/^S/i.test(defs[c].fmt) || w > plainLines.length / 2)) texts[c] = []; }

    function room(m) { var old = cols, c; cap = m; cols = []; for (c = 0; c < nc; c++) { cols[c] = new Float64Array(m); if (old[c]) cols[c].set(old[c]); } }
    var size = 0; sample.forEach(function (q) { size += q.length + 1; }); size = size / sample.length * (info.wrapped ? Math.max(1, (dry && dry.lines / Math.max(1, dry.done)) || 1) : 1); room(Math.ceil((to - from) / size * 1.03) + 64);

    // one row. A row with a value too many or too few keeps only its depth when nobody can tell which value is wrong.
    function put(r, no, kind) {
      var a = r.length, sure = !kind, c, t, x, w; if (n === cap) room(Math.ceil(cap * 1.5));
      if (sure && a !== nc && how === 'space') { w = unglue(r); if (w && w.length === nc) { mark('glued', no, r[0]); r = w; a = nc; } }
      if (sure && a > nc) { while (a > nc && r[a - 1] === '') a--; if (a > nc && how === 'space' && (texts[nc - 1] || info.join)) { r = r.slice(0, nc - 1).concat(r.slice(nc - 1).join(' ')); a = nc; } if (a > nc) { mark('long', no, r[0]); if (how === 'space') sure = false; } }
      else if (sure && a < nc) { mark('short', no, r[0]); if (how === 'space' && a !== info.fewer) sure = false; } else if (kind && kind !== 'glued') mark(kind, no, r[0]);
      if (pend && n) { info.blank += pend; } pend = 0;
      for (c = 0; c < nc; c++) {
        t = sure || !c ? r[c] : undefined; if (texts[c]) texts[c][n] = t || ''; if (t === undefined || t === '') { cols[c][n] = NaN; continue; }
        x = number(t, comma);
        if (x === undefined) { nw[c]++; if (!texts[c]) (words[c] = words[c] || new Map()).set(n, t); x = NaN; } else if (x !== x) { if (!texts[c]) { w = info.none[t] = info.none[t] || { n: 0, at: n, of: {} }; w.n++; w.of[c] = 1; } } else { w = decimals(t); if (w > dec[c]) dec[c] = w; if (x < 9e29 && /[ed]/i.test(t)) exps[c]++; }
        cols[c][n] = x;
      }
      n++;
    }
    // lines that belong to no step: the step before them may have swallowed the next depth as its last value, so only its own depth is used
    function empty() { for (var c = 1; n && c < nc; c++) { cols[c][n - 1] = NaN; if (texts[c]) texts[c][n - 1] = ''; if (words[c] && words[c].delete(n - 1)) nw[c]--; } }
    function mark(what, no, at) { info[what]++; if (!info[what + 'At']) { info[what + 'At'] = no; info[what + 'Row'] = n; } }

    // ---- plain lines with spaces: read letter by letter, which is several times faster than cutting every line into pieces
    function quick() {
      var C = cols, D = dec, k = nc, row = n, space = cap, i = from, start = from, ln = opt.line || 1, c = 0, odd = false, ch, m, d, g, neg;
      while (i <= to) {
        ch = i < to ? text.charCodeAt(i) : 10; if (ch === 32 || ch === 9 || ch === 13) { i++; continue; }
        if (ch === 10) {
          if (c) { if (c === k && !odd && !pend) { row++; } else { n = row; if (i >= to && c < k && last(text.slice(start, i))) { info.cut = ln; } else put(pieces(text.slice(start, i), 'space'), ln); row = n; } if (row === space) { n = row; room(Math.ceil(cap * 1.5)); } C = cols; space = cap; } else if (i < to) pend++;
          ln++; i++; start = i; c = 0; odd = false; continue;
        }
        if (!c && ch === 35) { info.notes++; i = text.indexOf('\n', i); if (i < 0 || i > to) i = to; ln++; i++; start = i; continue; }
        neg = false; m = 0; d = -1; g = 0; if (ch === 45) { neg = true; ch = text.charCodeAt(++i); } else if (ch === 43) ch = text.charCodeAt(++i);
        for (;;) { if (ch > 47 && ch < 58) { m = m * 10 + (ch - 48); g++; if (d >= 0) d++; } else if (ch === 46 && d < 0) d = 0; else break; ch = text.charCodeAt(++i); }
        if (g && g < 16 && (ch === 32 || ch === 10 || ch === 13 || ch === 9 || i >= to)) { if (c < k) { if (d > 0) m /= P10[d]; C[c][row] = neg ? -m : m; if (d > D[c]) D[c] = d; } }
        else { odd = true; while (i < to) { ch = text.charCodeAt(i); if (ch === 32 || ch === 10 || ch === 13 || ch === 9) break; i++; } }
        c++;
      }
      n = row; info.lines = ln - (opt.line || 1);
    }
    // the last line of a file that was cut off: a depth alone, or a part of a depth, is worth nothing
    function last(l) { var a; if (to < text.length || /[\r\n]$/.test(text.slice(-1))) return false; a = pieces(l, how).length; if (a > 1 && a < nc && !info.fewer) info.end = true; return a < 2; }
    function slow() {
      var i, j, l, ln = opt.line || 1, first;
      for (i = from; i < to; i = j + 1, ln++) { j = text.indexOf('\n', i); if (j < 0 || j > to) j = to; l = text.slice(i, j); if (l.charCodeAt(l.length - 1) === 13) l = l.slice(0, -1); first = /\S/.exec(l); if (!first) { pend++; continue; } if (first[0] === '#') { info.notes++; continue; } if (j >= to && nc > 1 && last(l)) { info.cut = ln; continue; } put(pieces(l, how), ln); }
      info.lines = ln - (opt.line || 1);
    }

    // Do the lines of all steps add up, from the first line of the table to the last, with depths that run one way? Only counted, so it takes a moment even for a large file
    function complete() {
      var i = from, k = 0, steps = 0, up = 0, x = NaN, y, q, a, b, c, form = 0, forms = NaN, alike = true, far = 0, g = Math.abs(opt.step || 0), g1 = 0; while (i < to) {
        for (q = 0, a = -1; i < to && (c = text.charCodeAt(i)) !== 10; i++) if (c > 32) { if (!q && c === 35) { q = -1; break; } if (!q) a = i; q++; while (i + 1 < to && text.charCodeAt(i + 1) > 32) i++; if (q === 1) b = i + 1; }
        if (q < 0) { while (i < to && text.charCodeAt(i) !== 10) i++; q = 0; } i++; if (!q) continue;
        if (!k) { y = number(text.slice(a, b), comma); if (!(y === y)) return false; if (y > x) up++; if (x === x) { if (!g) g = Math.abs(y - x); g1 = Math.abs(y - x) / g; if (!(g1 > 0.4 && g1 < 1.6)) far++; } x = y; form = 0; } form = form * 31 + q; k += q; if (k > nc) return false; if (k === nc) { if (!steps) forms = form; else if (form !== forms) alike = false; steps++; k = 0; }
      } up = Math.max(up, steps - 1 - up); return !k && steps > 1 && (alike ? up >= (steps - 1) * 0.9 : up === steps - 1 && !far);
    }

    // ---- lines that are broken into several. Every step starts on a new line, and its lines add up to one value for each curve.
    function line(i, no) { var j, l, r, w; for (;;) { if (i >= to) return null; j = text.indexOf('\n', i); if (j < 0 || j > to) j = to; l = text.slice(i, j); if (/^\s*#/.test(l)) { i = j + 1; no++; continue; } r = pieces(l, 'space'); if (r.length) break; i = j + 1; no++; } w = unglue(r); return { r: w || r, glued: !!w, no: no, next: j + 1, end: null, seen: false }; }
    function after(L) { if (!L.seen) { L.seen = true; L.end = line(L.next, L.no + 1); } return L.end; }
    function head(L) { var x = number(L.r[0], comma); return x === undefined ? NaN : x; }
    // what we know about the steps: how far apart they are (uneven: only the direction), and so how far the next depth can be
    function go(s, uneven) { step = s; dir = s > 0 ? 1 : s < 0 ? -1 : 0; reach = uneven ? Infinity : Math.abs(s) * 1.6; }
    function near(L, x) { var y; if (!L || k0 && L.r.length !== k0) return false; y = head(L); return y === y && (y - x) * dir > 0 && Math.abs(y - x) <= reach; }
    // does a step start on this line for sure? Then its lines add up, and so do those of the steps after it, whose depths follow each other.
    function starts(L, times) {
      var x = head(L), y, sum, done = 0; if (!(x === x)) return false;
      while (times-- > 0) { sum = L.r.length; if (k0 && sum !== k0) return false; while (sum < nc) { L = after(L); if (!L) return done > 0; sum += L.r.length; } if (sum !== nc) return false; done++; L = after(L); if (!L) return true; y = head(L); if (!(y === y) || step && (y === x || Math.abs(y - x) > reach || reach === Infinity && (y - x) * dir < 0)) return false; x = y; } return true;
    }
    // the values of the step that would start on this line
    function row(L) { var r = [], q = L; if (L.row) return L.row; while (q && r.length < nc) { r = r.concat(q.r); q = after(q); } return L.row = r.slice(0, nc).map(function (t) { return number(t, comma); }); }
    // How many of these values would stand under a wrong name, if they belong to the columns of a good step in the same order and the rest is missing? The depth is never missing. Two values under the same name are much alike from one step to the next.
    function strange(r, good) {
      var free = nc - r.length, D = [], i, g, run, a, b; for (i = 0; i < r.length; i++) { run = Infinity; a = r[i]; for (g = 0; g <= free; g++) { if (!i) run = g ? Infinity : 0; else if (D[g] < run) run = D[g]; b = good[i + g]; D[g] = run + (a === b || a !== a && b !== b || Math.abs(a - b) <= 0.25 * Math.max(Math.abs(a), Math.abs(b)) ? 0 : 1); } } return Math.min.apply(null, D);
    }
    // the price of a step: one for each value that is missing or stands under a wrong name
    function price(r, good) { var k = nc - r.length + strange(r, good); return r.length === nc && k > 1 ? Math.min(k, 1 + strange(r.slice(0, -1), good)) : k; }
    // Does the next step start before this one is complete? Then values are missing here. A value can look like the next depth too, so the cheapest reading of both steps counts.
    function early(L, x, whole) {
      var N = L, have = L.r.length, best = null, low = -1, m, Z, sum, good = null;
      while (have < nc) {
        N = after(N); if (!N) break;
        if (near(N, x) && starts(N, 2)) {
          if (low < 0) { good = whole && row(whole); Z = L; sum = L.r.length; while (Z && sum < nc) { Z = after(Z); if (Z) sum += Z.r.length; } low = sum !== nc ? Infinity : !(Z = after(Z)) ? 0 : (near(Z, x) ? 0 : 1) + (good ? price(row(L), good) + price(row(Z), good) : price(row(L), row(Z))); } // if nothing is missing, the next depth stands on line Z
          m = nc - have + strange(row(L).slice(0, have), good || row(N)) + (good ? price(row(N), good) : 0); if (m < low && (good || m <= 1 + nc * 0.34)) { low = m; best = N; } // in the very first step only when it is clear
        }
        have += N.r.length;
      }
      return best;
    }
    // the next line where a step starts for sure. Of several, the first one that looks like the last good step
    function again(Q, x, strict, whole) {
      var tries = strict ? 3 * Math.max(4, nc) : 4000, best = null, low = 0, m; for (; Q && tries-- > 0; Q = after(Q)) if ((!strict || near(Q, x)) && starts(Q, 2)) { if (!whole) return Q; m = price(row(Q), row(whole)); if (m <= nc * 0.34) return Q; if (!best) tries = Math.min(tries, nc + 2); if (!best || m < low) { best = Q; low = m; } } return best;
    }
    // do these steps agree with STRT, STOP and STEP? whole: from the first depth to the last one
    function agree(list, whole) {
      var d = list.filter(function (a) { return a[1] !== 'astray'; }).map(function (a) { return a[0] - opt.first; }), z = d.length - 1, good = z >= 0 && d.every(function (x, i) { var q = opt.step ? x / opt.step : 0; return (i ? (x - d[i - 1]) * opt.dir > 0 && Math.abs(x) <= Math.abs(opt.dir) + 1e-9 : x === 0) && Math.abs(q - Math.round(q)) < 0.1; });
      return good && (!whole || Math.abs(d[z] - opt.dir) < 1e-9 && (!opt.step || Math.abs(z - opt.dir / opt.step) < 0.1));
    }
    function walk(emit, most) {
      var L = line(from, opt.line || 1), res = { done: 0, lost: 0, firsts: {}, at: [], all: [], lines: 0 }, x, prev = NaN, have, N, P, parts, how, Q, cut, whole = null;
      while (L && res.done + res.lost < most) {
        x = head(L); have = L.r.length; parts = [L]; N = L; how = '';
        if (!adds && step && res.done && !near(L, prev) && !starts(L, 2)) how = 'astray'; // this cannot be the start of a step
        cut = !adds && !how && step ? early(L, x, whole) : null;
        while (!how && have < nc) {
          P = N; N = after(P); if (!N) { how = 'end'; break; }
          if (N === cut) { how = 'short'; break; } // the next depth already: values are missing before it
          if (have + N.r.length > nc) { how = 'long'; break; }
          have += N.r.length; parts.push(N);
        }
        if (!how && have > nc) how = 'long'; res.lines += parts.length;
        if (most < 100 && (how !== 'end' || parts.length > 1)) res.all.push([x, how]); if (!how) { emit(parts, '', x); res.done++; res.at.push(x); res.firsts[L.r.length] = (res.firsts[L.r.length] || 0) + 1; prev = x; whole = L; L = after(N); continue; }
        res.lost++; if (!sure && how !== 'end') { emit(parts, 'lost', x); break; } if (how === 'short') { emit(parts, how, x); prev = x; L = N; continue; } if (how === 'end') { emit(parts, how, x); break; }
        // out of step: go on at the next line where a step starts for sure, first one that follows this depth, then any
        N = how === 'astray' ? L : after(L); Q = step && again(N, how === 'astray' ? prev : x, true, whole) || again(N, x, false, whole);
        if (!Q) { emit(parts, 'lost', x); break; } emit(parts, how, x); if (how !== 'astray') prev = x; L = Q;
      }
      return res;
    }
    function stream() { var row = [], L = line(from, opt.line || 1), no = 0, q; for (; L; L = after(L)) for (q = 0; q < L.r.length; q++) { if (!row.length) no = L.no; row.push(L.r[q]); if (row.length === nc) { put(row, no); row = []; } } if (row.length) put([row[0]], no, 'short'); }

    if (info.vague) return { curves: [], n: 0, raw: info };
    if (info.stream) stream();
    else if (info.wrapped) walk(function (parts, how, x) {
      var L = parts[0], r = [], g = null; parts.forEach(function (p) { r = r.concat(p.r); if (p.glued && !g) g = p; }); if (how === 'lost') { empty(); info.broken = { line: L.no, at: x }; return; } if (how === 'astray') { empty(); info.astray = (info.astray || 0) + 1; info.astrayAt = info.astrayAt || L.no; return; }
      if (!how) { if (g) mark('glued', g.no, L.r[0]); put(r, L.no); } else if (how !== 'end' || L.r.length > 1 || parts.length > 1 || after(L)) put([L.r[0]], L.no, how === 'end' ? 'short' : how); else info.cut = L.no;
    }, Infinity);
    else if (how === 'space' && !comma && !texts.some(Boolean)) quick(); else slow();

    info.rows = n; var hurt = !!(info.short || info.long || info.astray || info.broken || info.cut); if (info.wrapped && (hurt || n < 12)) jumped(); clipped();
    // In a damaged file another column can be taken for the depth. Then the depth jumps in a way that does not fit the steps.
    function jumped() {
      var v = cols[0], g = [], r, q, x = opt.first, mid, way, even, tol; for (r = 1; r < n; r++) if (v[r] - v[r - 1]) g.push(v[r] - v[r - 1]); if (g.length < 2) return; way = opt.dir || g.filter(function (d) { return d > 0; }).length - g.length / 2; way = way < 0 ? -1 : 1;
      mid = g.map(Math.abs).sort(function (a, b) { return a - b; })[g.length >> 1]; if (opt.step && Math.abs(Math.abs(opt.step) - mid) < mid * 0.05) mid = Math.abs(opt.step); tol = Math.max(0.1, 1.2 * Math.pow(10, -dec[0]) / mid); even = tol < 0.45 && g.filter(function (d) { return Math.abs(Math.abs(d) / mid - 1) <= tol; }).length >= g.length * 0.6;
      // the heading knows the steps too: from STRT to STOP in whole steps
      if (!even && opt.step && opt.dir && g.filter(function (d) { return Math.abs(Math.abs(d / opt.step) - 1) <= 0.1; }).length >= g.length * 0.4) { q = opt.dir / opt.step; if (Math.abs(q - Math.round(q)) < 0.01) { mid = Math.abs(opt.step); even = true; } }
      var inside = opt.dir && v[0] === opt.first, top = opt.first + opt.dir, over = Math.max(mid, Math.abs(opt.step || 0)) * 1.5, c, same;
      // the next depth as a value of this row: then everything stands one line too early
      for (c = 1; c < nc; c++) { for (r = 0, same = 0; r < n - 1; r++) if (cols[c][r] === v[r + 1] && cols[c][r] !== v[r]) { if (++same > 2 || same > (n - 1) / 2) { info.jump = r + 1; return; } } }
      for (r = 0; r < n; r++) { if (v[r] !== v[r]) continue; q = (v[r] - x) * way / mid; if (inside && (v[r] - top) * way > over) { info.jump = r + 1; return; } if (hurt && (q < (r ? 1e-9 : -1e-9) || even && Math.abs(q - Math.round(q)) > tol)) { info.jump = r + 1; return; } x = v[r]; }
    }
    // A file that is cut off inside its last number: no line break at the end, and fewer decimals than all the rows above
    function clipped() {
      if (!n || to < text.length || /[\r\n]$/.test(text.slice(-1)) || info.cut || info.end || info.broken || texts[nc - 1] || nc < 2) return; var tail = text.slice(Math.max(from, to - 200000), to).split('\n').filter(function (l) { return /\S/.test(l) && !/^\s*#/.test(l); }), all = [], t, i, d, w = 0, full, lens = tail.slice(-21).map(function (l) { return l.replace(/\r$/, '').length; });
      if (how === 'space') { tail.slice(-21 * (info.wrapped ? nc : 1)).forEach(function (l) { all = all.concat(pieces(l, how)); }); for (i = all.length - 1 - nc, t = []; i >= 0 && t.length < 20; i -= nc) t.push(all[i]); all = [all[all.length - 1]].concat(t); } else all = tail.slice(-21).reverse().map(function (l) { return pieces(l, how)[nc - 1] || ''; });
      t = all.shift(); if (all.length < 3 || !t || number(t, comma) !== number(t, comma)) return; d = decimals(all[0]); full = /[ed][+-]?\d+$/i.test(all[0]);
      if (d > 0 && all.every(function (q) { return decimals(q) === d; }) && decimals(t) < d) w = 1; else if (full && all.every(function (q) { return /[ed][+-]?\d+$/i.test(q) && q.length >= all[0].length - 1; }) && (!/[ed][+-]?\d+$/i.test(t) || t.length < all[0].length - 1)) w = 1; else if (!info.wrapped && lens.length > 3 && lens.slice(0, -1).every(function (l) { return l === lens[0]; }) && lens[lens.length - 1] < lens[0]) w = 1;
      if (w) { info.clip = t; cols[nc - 1][n - 1] = NaN; }
    }
    var curves = defs.map(function (d, c) {
      var v = n < cap * 0.8 ? cols[c].slice(0, n) : cols[c].subarray(0, n), good = 0, r, o = { m: d.m, u: d.u, d: d.d, code: d.v, fmt: d.fmt, type: 'number', v: v, dec: Math.min(100, dec[c]), exp: exps[c], odd: nw[c] };
      cols[c] = null; if (!nw[c]) return o; for (r = 0; r < n; r++) if (v[r] === v[r]) good++;
      if (/^S/i.test(d.fmt) || nw[c] > good) { o.type = 'text'; o.odd = 0; o.v = texts[c] || Array.from(v, function (x, r) { return words[c].has(r) ? words[c].get(r) : x === x ? String(x) : ''; }); }
      else { r = 0; if (texts[c]) { for (; r < n; r++) if (texts[c][r] && number(texts[c][r], comma) === undefined) break; o.word = texts[c][r]; } else { o.word = words[c].values().next().value; r = words[c].keys().next().value; } o.wordRow = r; }
      return o;
    });
    return { curves: curves, n: n, raw: info };
  }
  var P10 = []; (function () { for (var i = 0; i < 23; i++) P10.push(+('1e' + i)); })();
  // ------------------------------------------------------------------ units and kinds of curves
  // the unit as other files write it: capitals, no spaces or dots, micro as U, ohm as OHM
  function bare(u) { return String(u || '').normalize('NFKD').replace(/[\u00b5\u03bc]/g, 'U').replace(/[\u03a9\u2126]/g, 'OHM').toUpperCase().replace(/[^A-Z0-9\/%]/g, ''); }
  function unit(u) {
    var t = bare(u); if (/^(M|METERS?|METRES?|MT|MTRS?|M(MD|TVD|TVDSS|RKB|KB|BRT|ASL|BGL|SS))$/.test(t)) return 'M'; if (/^(F|FT|FEET|FOOT|FT(MD|TVD|TVDSS|RKB|KB|ASL|BGL|SS))$/.test(t)) return 'FT';
    if (/^0?1IN(CH(ES)?)?$/.test(t)) return '.1IN'; if (/^(CM|CENTIMET(ER|RE)S?)$/.test(t)) return 'CM'; if (/^(MM|MILLIMET(ER|RE)S?)$/.test(t)) return 'MM'; if (/^(IN|INCH|INCHES)$/.test(t)) return 'IN'; if (/^(S|SECS?|SECONDS?)$/.test(t)) return 'S'; if (/^(MS|MSECS?|MILLISECONDS?)$/.test(t)) return 'MS'; return t;
  }
  var METRES = { M: 1, FT: 0.3048, CM: 0.01, MM: 0.001, IN: 0.0254, '.1IN': 0.00254 };
  function metres(u) { return METRES[unit(u)] || 0; } // 0: not a length that we know
  // What a unit measures, and how much one of it is: G/C3 is 1000 K/M3. Curves can be compared when this agrees.
  var SAME = [['density', 1, /^(K|KG)\/?M3$|^KGM3$/], ['density', 1000, /^(G|GM|GR|GRAMS?)\/?(C3|CC|CM3|CMC)$|^(T|TON|MG)\/M3$|^GCC$/], ['share', 1, /^(V\/V|VOL\/VOL|M3\/M3|FT3\/FT3|CFCF|CF\/CF|DEC|DECIMAL|FRAC|FRACTION|V\/VDEC)$/], ['share', 0.01, /^(%|PU|PERCENT|PCT|LPU|SPU|DPU|P\/U)$/], ['slowness', 1, /^(US|USEC|MICROS|MICROSEC)\/M$/], ['slowness', 1 / 0.3048, /^(US|USEC|MICROS|MICROSEC)\/(F|FT|FOOT)$/], ['length', 0.001, /^(MM|MILLIMET(ER|RE)S?)$/], ['length', 0.01, /^(CM|CENTIMET(ER|RE)S?)$/], ['length', 0.0254, /^(IN|INCH|INCHES)$/], ['length', 1, /^(M|METERS?|METRES?)$/], ['length', 0.3048, /^(F|FT|FEET|FOOT)$/]];
  function measure(u) { var t = bare(u), i; for (i = 0; i < SAME.length; i++) if (SAME[i][2].test(t)) return { what: SAME[i][0], one: SAME[i][1] }; return null; }
  // what a curve is, by its name first and then by its unit: gamma, sp, caliper, bit, res, density, correction, neutron, pef, sonic, shear, perm, or '' when we do not know
  function kind(c) {
    var m = c.m.toUpperCase().replace(/[:_\s]\d+$/, ''), u = bare(c.u), q = measure(c.u) || { what: '' }, d = String(c.d || '').toUpperCase(), none = !u, mid = c.p50;
    if (/OHM/.test(u) && !/MHO/.test(u)) return 'res'; if (/^(MD|MDARC(Y|IES)|MILLIDARC(Y|IES)|UD|DARC(Y|IES))$/.test(u)) return 'perm';
    if (/^(BS|BIT|BITSIZE|BIT_SIZE|BITSZ)$/.test(m) && (none || q.what === 'length')) return 'bit'; if ((none || q.what === 'length') && (/^(H|L|M|R|P)?CAL(I|IP|IPER|S|X|Y|P|M|N|A|Z)?\d*$|^(CADE|CADF|HD|HDAR|HDMX|HDMN)$/.test(m) || q.what === 'length' && /^(MM|CM|IN|INCH|INCHES)$/.test(u) && (/^C[12]$/.test(m) || /CALIPER/.test(d) && !/DIFF/.test(d)))) return 'caliper';
    if (/^(DRH\w*|HDRA|DCOR\w*|ZCOR\w*|ZDEC|CORR|DENCOR\w*|DDEN)$/.test(m) && (none || q.what === 'density') || q.what === 'density' && /CORRECTION/.test(d) && !/CORRECTED/.test(d)) return 'correction';
    if (/^(MW|MWT|MWI|MWO|MWIN|MWOUT|MUDW\w*|MUDWT|ECD|EMW|ESD|MDW|FDEN|WTBH)$/.test(m) || q.what === 'density' && /MUD|FLUID|CEMENT/.test(d)) return '';
    if ((none || q.what === 'density') && /^(RHO[BZMCLSN8]?\d?|DEN(S|B|L|C|SITY)?\d?|Z?DEN|BDEN|LDEN|CDEN|HDEN|BDC\w{0,3}|RO[BM]\w{1,3}|SBD\d?|ROMT|ZDNC)$/.test(m)) return none && !(mid > 0.9 && mid < 5 || mid > 900 && mid < 5000) ? '' : 'density';
    if (/^(NPH\w?|NPHI\w?|TNPH\w?|HNPH\w?|HNPO|NPOR|CNC\w?|CN|CNPOR|CNCF|PHIN|NEUT\w*|NPL|NPS|NPLS|NPLD|NPSS|NPCK\w*|ENPH|BPHI|TNP[LS]|APLC|SNP|NPRL|NPRS|NPRD)$/.test(m) && (none || q.what === 'share')) return 'neutron';
    if (/^(PEF?\w?|PEFZ|PE\d|PDPE|PEFLA|PEFSA)$/.test(m) && !/^PER/.test(m)) return 'pef';
    if (/^SP(BR|R|D|C|P|SB|DH)?$|^(SSP|HSP|SPONTANEOUS)$/.test(m) && (none || /^(MV|MILLIVOLTS?|V)$/.test(u))) return 'sp';
    if ((none || q.what === 'slowness') && /^DT(S\w*|4S|1|2|1R|2R|ST|SH|SV|SF|XX|YY|T\w?)$/.test(m) || q.what === 'slowness' && /SHEAR|STONELEY/.test(d)) return 'shear'; if (q.what === 'slowness' || none && /^(DT|DTC|DTCO|DTP|DT4P|DT24|DTLF|DTLN|AC|SONIC|BHC)$/.test(m) && mid > 30 && mid < 900) return 'sonic';
    if (/^(GAPI|AAPI|GAPIU|APIGR|GAMMAAPI)$/.test(u) || /^(S|C|H|E|EC|EH|N|K|T)?GR(C|S|D|R|G|X|DE|CFM|CX|AX|MA|PD|TO|KT|TH)?\d*$|^(GAM|GAMMA|GAMMARAY|NGAM|NGAMMA|GAMMA_RAY|GRAPI)$/.test(m) && !measure(c.u) || /^(API|APIU|CPS|CTS|C\/S|COUNTS\/S)$/.test(u) && /GAMMA/.test(d) && !/GAMMA.GAMMA|NEUTRON/.test(d) || /^(API|APIU)$/.test(u) && !/NEU|^N/.test(m)) return 'gamma';
    if (none && /^(ILD|ILM|IDPH|IMPH|LLD|LLS|LLG|LL[378]|RL[ADM]\d|HL?L[DS]|SFLU?|SFLA|MSFL|MLL|MINV|MNOR|RXO\w?|RXOZ|RT\w?|RDEEP|RMED|RSHAL|RES\w{0,3}|AT\d\d|A[FHO][TR]?\d\d|AHT\d\d|M2R\w|HRLD|HRLS|LN|SN|N16|N64|R16|R64|R8|R32|LAT|A2[82]H|P\d\dH|RILD|RILM|RLLD|RLLS)$/.test(m) && c.hi > 0) return 'res';
    if (q.what === 'density' && c.n) { var k = q.one === 1000 ? 1 : 1000; if (mid > 1.1 * k && mid < 5 * k && c.p2 > 0.9 * k && c.p98 < 6 * k && !/^M/.test(m)) return 'density'; if (Math.abs(mid) < 0.15 * k && c.p2 > -0.6 * k && c.p98 < 0.6 * k && c.p2 < 0.1 * k && !/GAS|OIL|WATER/.test(d)) return 'correction'; }
    return '';
  }

  // ------------------------------------------------------------------ dates and times
  var MONTHS = 'janfebmaraprmayjunjulaugsepoctnovdec';
  // 12:30:05, 2026-12-29 12:30:05, 29/12/2026 or 29-DEC-2026 as seconds. first: 'M' when the month stands first
  function clock(t, first) {
    var q, y, mo, d, day = 0; t = String(t).trim().replace(/^((?:19|20)\d\d)([01]\d)([0-3]\d)(?:[T ]?([0-2]\d)([0-5]\d)([0-5]\d)?)?$/, function (x, y, m, d, h, i, s) { return y + '-' + m + '-' + d + (h ? ' ' + h + ':' + i + (s ? ':' + s : '') : ''); });
    if ((q = /^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})(?!\d)/.exec(t))) { y = +q[1]; mo = +q[2]; d = +q[3]; } else if ((q = /^(\d{1,2})[-\/. ]([a-z]{3})[a-z]*[-\/. ](\d{4}|\d\d)(?!\d)/i.exec(t))) { d = +q[1]; mo = MONTHS.indexOf(q[2].toLowerCase()) / 3 + 1; y = +q[3]; } else if ((q = /^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4}|\d\d)(?!\d)/.exec(t))) { d = +q[first === 'M' ? 2 : 1]; mo = +q[first === 'M' ? 1 : 2]; y = +q[3]; }
    if (q) { if (y < 100) y += y < 70 ? 2000 : 1900; if (!(mo >= 1 && mo <= 12 && mo % 1 === 0 && d >= 1 && d <= 31)) return NaN; day = Date.UTC(y, mo - 1, d) / 1000; if (new Date(day * 1000).getUTCDate() !== d) return NaN; t = t.slice(q[0].length).replace(/^[T\s,]+/i, ''); if (!t) return day; }
    q = /^(\d{1,3}):(\d{2})(?::(\d{2}(?:[.,]\d+)?))?\s*(am|pm)?\s*(z|utc|gmt)?$/i.exec(t); if (!q || +q[2] > 59 || parseFloat(q[3] || 0) >= 61) return NaN; var h = +q[1]; if (q[4]) h = h % 12 + (/p/i.test(q[4]) ? 12 : 0);
    return day + h * 3600 + +q[2] * 60 + +String(q[3] || 0).replace(',', '.');
  }
  function monthFirst(list, fmt) { if (/^M/i.test(fmt || '') && !/^MMM/i.test(fmt)) return 'M'; if (/^[DY]/i.test(fmt || '')) return ''; for (var i = 0; i < list.length; i++) { var q = /^(\d{1,2})[-\/.](\d{1,2})[-\/.]\d{2,4}/.exec(list[i]); if (q && +q[1] > 12) return ''; if (q && +q[2] > 12) return 'M'; } return ''; }

  // ------------------------------------------------------------------ the file
  function wrongKind(text) {
    var top = text.slice(0, 400); if (/^LASF/.test(top)) return ['lidar', 'this is a laser scan (point cloud). It has the same ending as a well log, but it is another format. CloudCompare and QGIS open it free'];
    if (/^PK[\x03\x05]/.test(top)) return ['not', 'this is a zip file. Unzip it first, then open the LAS file that is inside']; if (/^(\x1f[\x8b\u2039]|7z\xbc\xaf|Rar!|BZh)/.test(top)) return ['not', 'this is a packed file. Unpack it first, then open the LAS file that is inside'];
    if (/^%PDF/.test(top)) return ['not', 'this is a PDF, so it holds a picture of the log and not its numbers. Ask for the LAS file']; if (/^\s*<(!doctype|html|\?xml|head|body)/i.test(top)) return ['not', 'this is a web page and not a LAS file. A website may have sent a message instead of the file. Download it again'];
    if (/V\d\.\d\dRECORD/.test(top.slice(0, 80))) return ['not', 'this is a DLIS file, the binary format of the logging companies. The free Python package dlisio reads it. Or ask for the same log as a LAS file']; return null;
  }
  function read(text, name) {
    if (!text || !/\S/.test(text)) throw fail('empty', 'the file is empty. Copy or download it again'); var w = wrongKind(text); if (w) throw fail(w[0], w[1]);
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1); if (text.indexOf('\r') >= 0 && (text.indexOf('\n') < 0 || /\r(?!\n)/.test(text.slice(0, 65536).replace(/\r$/, '')))) text = text.replace(/\r+\n|\r/g, '\n'); // CR alone ends a line too
    var z = text.indexOf('\x1a'), i = 0; if (z >= 0) text = /[^\s\x00\x1a]/.test(text.slice(z)) ? text.replace(/\x1a/g, '\n') : text.slice(0, z); if (text.charCodeAt(text.length - 1) === 0) text = text.replace(/[\x00\s]+$/, '\n'); // the end mark of old DOS programs, and zeros that fill up a block
    var n = text.length, no = 0, out = { name: name || '', version: 2, wrap: false, well: [], params: [], other: '', extra: [], sets: [], checks: [] }, sec = '', group = '', defs = {}, data = [], seen = {}, late = [], j, l, t, h, list = null, dlm = '', early = 0, notes = 0, tabs = 0, odd = 0, sections = 0, open = { n: 0, line: 0 };
    var FULL = { V: /^V(ER|$)/, W: /^W(ELL|$)/, C: /^C(UR|$)/, P: /^P(AR|$)/, O: /^O(TH|$)/, A: /^A(SC|$)/ };
    while (i < n) {
      j = text.indexOf('\n', i); if (j < 0) j = n; l = text.slice(i, j); if (l.charCodeAt(l.length - 1) === 13) l = l.slice(0, -1); no++; i = j + 1; t = l.trim(); if (!t) continue; if (t.charAt(0) === '#') { if (!/^[#\s]*(MNEM\w*\s*\.|[-=_*.:\s#]*$)/i.test(t) && !/^~/.test(t.slice(1).trim()) && sec) notes++; continue; }
      if (t.charAt(0) === '~') {
        var title = t.slice(1).trim(), word = title.split(/[\s|]/)[0], bar = /\|\s*([\w\[\]]+)/.exec(title), W = word.toUpperCase(), stem = W.replace(/\[.*$/, ''), index = (/\[\d+\]/.exec(W) || [''])[0], three = out.version >= 3, first = stem.charAt(0), what;
        sections++; list = null; group = '';
        if (three && /_DEFINITION$/.test(stem)) what = 'def'; else if (three && /_PARAMETER$/.test(stem)) what = 'par'; else if (three && (/_DATA$/.test(stem) || bar || (defs[stem + index] || defs[stem]) && !FULL[first] || defs[stem] && FULL[first] && !FULL[first].test(stem))) what = 'data';
        else if (/^COMM/.test(stem)) what = 'O'; else if (FULL[first] && (FULL[first].test(stem) || !seen[first] && !/^(CORE|COMP|CASING|CEMENT|PERF|PROD|PICK|WATER|OIL|ANALY)/.test(stem))) what = first === 'A' ? 'data' : first; else what = 'own';
        if (what === 'V' && data.length && seen.V) { out.second = no; break; } // two files, one behind the other
        if (FULL[what] || what === 'data' && first === 'A') { seen[what === 'data' ? 'A' : what] = (seen[what === 'data' ? 'A' : what] || 0) + 1; } if (data.length && what !== 'data' && !three) late.push('~' + word);
        sec = what; if (what === 'def') { list = defs[stem.replace(/_DEFINITION$/, '') + index] = []; sec = 'C'; } else if (what === 'par') { list = out.params; group = stem.replace(/_PARAMETER$/, '') + index; sec = 'P'; } else if (what === 'V') list = []; else if (what === 'W') list = out.well; else if (what === 'C') list = defs.CURVE = defs.CURVE || []; else if (what === 'P') list = out.params; else if (what === 'own') out.extra.push({ name: title, lines: 0 });
        else if (what === 'data') { // the numbers go on to the next line that starts with a tilde
          var from = i, to = n, near = i, b4, key = bar && three ? bar[1].toUpperCase().replace(/_DEFINITION/, '') : first === 'A' && FULL.A.test(stem) || !three ? 'CURVE' : stem.replace(/_DATA$/, '') + index;
          for (;;) { near = text.indexOf('~', near); if (near < 0) break; b4 = near - 1; while (b4 >= i && (text.charAt(b4) === ' ' || text.charAt(b4) === '\t')) b4--; if (b4 < i || text.charAt(b4) === '\n') { to = b4 + 1; break; } near++; }
          data.push({ key: key, word: word, from: from, to: to, line: no + 1, title: title, def: defs[key] }); if (to < n) for (near = from; (near = text.indexOf('\n', near)) >= 0 && near < to; near++) no++; i = to;
        }
        continue;
      }
      if (!sec) { if (++early > 40) break; continue; } if (l.indexOf('\t') >= 0) tabs++; if (/[^\t\x20-\x7E]/.test(l)) odd++;
      if (sec === 'O') { out.other += l + '\n'; continue; } if (sec === 'own') { out.extra[out.extra.length - 1].lines++; continue; } if (!list) continue; h = heading(l, out.version >= 3, sec === 'C'); if (!h) continue; h.line = no; if (group) h.of = group; if (h.bare && sec !== 'V') { if (!open.n++) { open.line = no; open.text = t.slice(0, 40).trim(); } }
      if (sec === 'V') { if (/^VERS$/i.test(h.m)) { out.version = parseFloat(h.v) || 2; out.stated = h.v; } else if (/^WRAP$/i.test(h.m)) { out.wrap = /^y/i.test(h.v); out.wrapSaid = h.v; } else if (/^DLM$/i.test(h.m)) dlm = /^comma/i.test(h.v) ? 'comma' : /^tab/i.test(h.v) ? 'tab' : /^space/i.test(h.v) ? 'space' : ''; } else list.push(h);
    }
    if (!sections) throw fail('not', /\x00/.test(text.slice(0, 2000)) ? 'this is not a LAS text file. It may be a DLIS or LIS file, or a damaged copy. Ask for the log as a LAS file' : 'this is not a LAS file: it has no section that starts with ~. Look into it with a text editor'); if (!data.length) throw fail('nodata', 'the file has a heading but no numbers: the ~A section is missing. The copy may be cut off, so ask for the file again');
    orient(out.well, out.version < 2);
    var get = function (m) { return out.well.filter(function (q) { return q.m.toUpperCase() === m; })[0] || null; }, val = function (ms) { for (var a = 0; a < ms.length; a++) { var h = get(ms[a]); if (h && h.v && !LABEL.test(h.v)) return h.v; } return ''; };
    var H = out.head = { strt: get('STRT'), stop: get('STOP'), step: get('STEP'), nul: get('NULL'), well: val(['WELL', 'WN']), company: val(['COMP']), field: val(['FLD', 'FIELD']), place: val(['LOC', 'LOC1', 'LOCATION']), date: val(['DATE', 'DATE1']), id: val(['UWI', 'API', 'UWBI']), service: val(['SRVC']) }, keys = Object.keys(defs), logs = 0, vague = false;
    data.forEach(function (d) {
      var stem = d.key.replace(/\[.*$/, ''), same = keys.filter(function (k) { return k.replace(/\[.*$/, '') === stem; }), log = /^(CURVE|LOG|ASCII)$/.test(stem), def = d.def || defs[d.key] || (same.length === 1 ? defs[same[0]] : null) || (log ? defs.CURVE || defs.LOG || defs['LOG[1]'] : null) || [];
      var use = def.map(function (h) { return { m: h.m, u: h.u, v: h.v, d: h.d, fmt: h.fmt }; }), rest = d.title.replace(/^\S+/, '').trim(), names = rest && !/\||log|data|ascii/i.test(rest) ? rest.split(/\s+/) : [], onA = false; if (!use.length && names.length > 1) { onA = true; use = names.map(function (q) { return { m: q, u: '', v: '', d: '', fmt: '' }; }); }
      var s = table(text, d.from, d.to, use, { wrap: out.wrap && log, dlm: dlm, line: d.line, step: H.step ? parseFloat(H.step.v) || 0 : 0, dir: H.strt && H.stop ? parseFloat(H.stop.v) - parseFloat(H.strt.v) || 0 : 0, first: H.strt ? parseFloat(H.strt.v) : NaN }); if (s.raw.vague) vague = true; if (!s.n) return; s.raw.onA = onA; s.log = log; if (log) logs++; s.key = d.key; s.name = log ? 'Log' : d.word.replace(/_Data(?=\[|$)/i, ''); s.index = null; out.sets.push(s);
    });
    if (!out.sets.length && vague) throw fail('nodata', 'its lines are broken into several, and they do not add up to one value for each curve. The file is too short to see where a value is missing. Ask for the file again');
    if (!out.sets.length) throw fail('nodata', 'the file has a heading but no numbers after it. The copy may be cut off, so ask for the file again');
    out.sets.sort(function (a, b) { return b.log - a.log; }); if (logs > 1) out.sets.forEach(function (s, k) { if (s.log) s.name = 'Log' + ((/\[\d+\]$/.exec(s.key) || [])[0] || '[' + (k + 1) + ']'); });
    H.null = H.nul ? number(H.nul.v.replace(/[^\d.eE+-].*$/, ''), true) : NaN; if (H.null === undefined) H.null = NaN;
    out.sets.forEach(function (s) { tidy(s, H.null); s.unit = s.index.u || (s.clock || s.rowIndex || !s.log ? '' : H.strt && H.strt.u || ''); });
    if (!seen.V && !seen.W && !seen.C && (out.sets[0].rowIndex || !(out.sets[0].index.n > 0))) throw fail('not', 'this is not a LAS file: it has a line that starts with ~, but no heading and no table of numbers'); // a note that happens to start with a tilde
    out.odd = { notes: notes, tabs: tabs, chars: odd, lines: early, open: open }; out.seen = seen; out.late = late; out.dlm = dlm; out.checks = check(out); return out;
  }

  // ------------------------------------------------------------------ empty values
  // What programs write when there is no value. The one in the heading counts always. Another one counts when it stands far away from the values around it: -999.2 can also be a real depth below the sea.
  var EMPTY = new Set([-32768, -32767]), HIGH = new Set(); [999, 9999, 99999, 999999, 9999999].forEach(function (a) { [0, 0.25, 0.2, 0.3, 0.5, 0.9, 0.99, 0.999].forEach(function (b) { EMPTY.add(-(a + b)); if (a > 999) HIGH.add(a + b); }); });
  function usual(v) { var d = [], i, k = Math.max(1, Math.floor(v.length / 3000)), a; for (i = 1; i < v.length; i += k) { a = Math.abs(v[i] - v[i - 1]); if (a > 0) d.push(a); } d.sort(function (a, b) { return a - b; }); return d.length ? d[d.length >> 1] : 0; } // the usual distance between two values that follow each other
  function around(v, a, b) { var out = []; if (a > 0 && v[a - 1] === v[a - 1]) out.push(v[a - 1]); if (b < v.length - 1 && v[b + 1] === v[b + 1]) out.push(v[b + 1]); return out; }
  function tidy(s, nul) {
    var used = {}, n = s.n;
    s.curves.forEach(function (c, i) {
      var k = used[c.m.toUpperCase()] = (used[c.m.toUpperCase()] || 0) + 1, v = c.v, r, x, found = {}, any = false; c.name = k > 1 ? c.m + ':' + k : c.m; if (k > 1) c.twin = true;
      if (c.type === 'text') { if (nul === nul) c.v = v.map(function (q) { return q !== '' && +q === nul ? '' : q; }); c.n = c.v.filter(function (q) { return q !== ''; }).length; return; } c.other = {}; c.maybe = {};
      if (!i) { if (nul === nul) { var st = usual(v); for (r = 0; r < n; r++) if (v[r] === nul && around(v, r, r).every(function (q) { return Math.abs(q - nul) > 3 * st; })) v[r] = NaN; } return; } // the depth itself: the empty value only where it stands out
      var near = 1e-6 * Math.abs(nul);
      for (r = 0; r < n; r++) { x = v[r]; if (x === nul || Math.abs(x - nul) < near) v[r] = NaN; else if (x < -998 && EMPTY.has(x) || x > 9998 && HIGH.has(x) || x >= 9.9e29 || x <= -9.9e29) { (found[x] = found[x] || []).push(r); any = true; } }
      if (any) sort(c, found);
    });
    var ix = s.curves[0], plainDates = ix.type === 'number' && !ix.odd && n > 1 && !ix.dec && [0, n - 1, n >> 1].every(function (r) { return ix.v[r] > 19e6; }) && ix.v.every(function (x) { return x !== x || clock(x) === clock(x) && /^(\d{8}|\d{12}|\d{14})$/.test(x); }); // 20260131 is a day, not a number
    if (plainDates) s.plainDates = true;
    if (ix.type === 'text' || plainDates) {
      var two = s.curves[1], words = plainDates ? Array.from(ix.v, function (x) { return x === x ? String(x) : ''; }) : ix.v, mf, sec, k, day = 0; if (two && two.type === 'text' && /^\d+[-\/.]\w+[-\/.]\d+$/.test(words[0]) && /^\d+:\d+/.test(two.v[0])) words = words.map(function (q, r) { return q && two.v[r] ? q + ' ' + two.v[r] : ''; }); // the date and the time of day in two columns
      mf = monthFirst(words, ix.fmt); if (!mf && !/^[DYM]/i.test(ix.fmt || '') && words.every(function (q) { return !q || +(/^(\d{1,2})[-\/.]\d{1,2}[-\/.]\d{2,4}/.exec(q) || [0, 99])[1] <= 12; })) { var span = function (f) { var lo = Infinity, hi = -Infinity; words.forEach(function (q) { var x = clock(q, f); if (x < lo) lo = x; if (x > hi) hi = x; }); return hi - lo; }; if (words.some(Boolean)) { if (span('M') < span('')) mf = 'M'; s.guessed = (words.filter(Boolean)[0].match(/^\S+?(?=\s|$)/) || [''])[0]; } } sec = Float64Array.from(words, function (q) { return q === '' ? NaN : clock(q, mf); }); var good = 0; for (k = 0; k < n; k++) if (sec[k] === sec[k]) good++;
      if (good > n * 0.9) { s.daily = /^\d{1,3}:/.test(words[0]); if (s.daily) for (k = 1; k < n; k++) { sec[k] += day; if (sec[k - 1] - sec[k] > 43200) { day += 86400; sec[k] += 86400; } } s.monthFirst = mf; s.clock = words; ix.v = sec; ix.type = 'number'; ix.dec = Math.max.apply(null, words.slice(0, 500).map(function (q) { return decimals((/[.,]\d+$/.exec(q) || ['0'])[0].replace(',', '.')); })); ix.time = true; }
      else { s.curves.unshift({ m: 'ROW', name: 'ROW', u: '', d: 'Row number, because the first column is text', code: '', type: 'number', dec: 0, v: Float64Array.from(words, function (_, q) { return q + 1; }) }); s.rowIndex = true; }
    }
    s.curves.forEach(function (c) { if (c.type === 'number') stats(c); }); s.index = s.curves[0];
    s.time = !!s.index.time || !s.rowIndex && (/^(E?TIM\w?|TIME|DATE|DATETIME)$/i.test(s.index.m) && !metres(s.index.u) || /^(S|MS|MIN|MINS|MINUTES?|H|HR|HRS|HOURS?|DAYS?)$/.test(unit(s.index.u)));
  }
  // values that look like an empty value but are not the one of the heading: empty, or measured?
  function sort(c, found) {
    var v = c.v, keys = Object.keys(found).map(Number), lo = Infinity, hi = -Infinity, r, x, step, seen = 0; for (r = 0; r < v.length; r++) { x = v[r]; if (x !== x || found[x]) continue; seen++; if (x < lo) lo = x; if (x > hi) hi = x; } step = usual(v);
    keys.forEach(function (k) {
      var rows = found[k], smooth = 0, w = (hi - lo) * 0.1; if (seen && Math.abs(k) < 9e29 && k >= lo - w && k <= hi + w) { rows.slice(0, 200).forEach(function (r) { var q = around(v, r, r).filter(function (a) { return !found[a]; }); if (q.length && Math.min.apply(null, q.map(function (a) { return Math.abs(a - k); })) <= 5 * step) smooth++; }); if (smooth >= Math.min(rows.length, 200) / 2) return; }
      if (k > 0 && k < 9e29) { if (seen && k > hi + 3 * Math.max(Math.abs(hi), hi - lo)) c.maybe[k] = rows.length; return; } // a high number can also be the limit of the tool, so it stays
      rows.forEach(function (r) { v[r] = NaN; }); c.other[k] = rows.length;
    });
  }
  function stats(c) { var v = c.v, lo = Infinity, hi = -Infinity, n = 0, i, x; for (i = 0; i < v.length; i++) { x = v[i]; if (x !== x) continue; n++; if (x < lo) lo = x; if (x > hi) hi = x; } c.n = n; c.lo = n ? lo : NaN; c.hi = n ? hi : NaN; var step = Math.max(1, Math.floor(v.length / 20000)), s = [], at; for (i = 0; i < v.length; i += step) if (v[i] === v[i]) s.push(v[i]); if (!s.length && n) for (i = 0; i < v.length; i++) if (v[i] === v[i]) s.push(v[i]); s.sort(function (a, b) { return a - b; }); at = function (q) { return s.length ? s[Math.round((s.length - 1) * q)] : NaN; }; c.p1 = at(0.01); c.p2 = s.length ? s[Math.floor((s.length - 1) * 0.02)] : NaN; c.p50 = s.length ? s[Math.floor((s.length - 1) * 0.5)] : NaN; c.p98 = s.length ? s[Math.ceil((s.length - 1) * 0.98)] : NaN; c.p99 = at(0.99); }
  // ------------------------------------------------------------------ the check: what would trip up another program, and what looks wrong in the numbers
  // The steps of the index. A written depth is rounded, so a step is judged over the whole log and not from row to row.
  function pace(s) {
    var v = s.index.v, n = v.length, p = { first: -1, last: -1, up: 0, down: 0, same: 0, hole: 0, min: Infinity, max: -Infinity, upAt: NaN, downAt: NaN, sameAt: NaN, gaps: 0, gap: 0, gapAt: NaN, wide: 0 }, i, d, a, prev = -1, part = [], every = Math.max(1, Math.floor(n / 20000));
    for (i = 0; i < n; i++) { if (v[i] !== v[i]) { p.hole++; continue; } if (p.first < 0) p.first = i; else { d = v[i] - v[prev]; if (d > 0) { p.up++; if (p.upAt !== p.upAt) p.upAt = v[i]; } else if (d < 0) { p.down++; if (p.downAt !== p.downAt) p.downAt = v[i]; } else { p.same++; if (p.sameAt !== p.sameAt) p.sameAt = v[i]; } if (d) { a = Math.abs(d) / (i - prev); if (a < p.min) p.min = a; if (a > p.max) p.max = a; if (i % every === 0) part.push(a); } } prev = i; } p.last = prev;
    if (!part.length) for (i = 1; i < n && part.length < 1000; i++) { a = Math.abs(v[i] - v[i - 1]); if (a > 0) part.push(a); } part.sort(function (a, b) { return a - b; });
    p.way = p.up >= p.down ? 1 : -1; p.wrong = p.way > 0 ? p.down : p.up; p.mid = part.length ? part[part.length >> 1] : NaN; p.rows = p.last - p.first + 1; p.unit = Math.pow(10, -s.index.dec); if (!(p.mid > 0)) return p;
    var big = Math.max(Math.abs(v[p.first]), Math.abs(v[p.last])), fine = big * 1.3e-7; p.tol = p.max - p.min <= fine + 1e-9 ? fine + 1e-9 : 1.01 * p.unit + fine; p.mean = (v[p.last] - v[p.first]) / (p.rows - 1); // fine: programs that count with single precision are off by this much
    var even = p.unit <= p.mid / 2 || p.max - p.min <= fine, near = 0, e = Math.max(p.tol, p.mid * 0.02); for (i = p.first; i <= p.last; i++) { if (v[i] !== v[i]) continue; if (even && Math.abs(v[i] - v[p.first] - (i - p.first) * p.mean) > p.tol) even = false; if (i > p.first && Math.abs(Math.abs(v[i] - v[i - 1]) - p.mid) <= e) near++; }
    p.even = even && !p.same; p.mostly = near / (p.rows - 1);
    // wide steps: single ones are gaps, ten or more in a row are another step
    var wide = []; if (!p.even) for (i = p.first + 1; i <= p.last + 1; i++) {
      a = i <= p.last ? Math.abs(v[i] - v[i - 1]) : 0; if (a > p.mid * 1.5) { wide.push(a); continue; }
      if (wide.length > 9) p.wide = Math.max(p.wide, wide.sort(function (a, b) { return a - b; })[wide.length >> 1]); else if (p.mostly > 0.8) wide.forEach(function (a, j) { p.gaps++; if (a > p.gap) { j += i - wide.length; p.gap = a; p.gapAt = Math.min(v[j], v[j - 1]); } }); if (wide.length) wide = [];
    }
    p.step = p.even ? neat(Math.abs(p.mean), p.unit / Math.max(1, p.rows - 1) + fine / p.rows, s.index.dec) : p.mid; return p;
  }
  // the shortest number within e of x: steps of 0.152 and 0.153 that make 0.152401 on average are 0.1524
  function neat(x, e, from) { for (var d = 0; d < 13; d++) { var q = +x.toFixed(d); if (Math.abs(q - x) <= e && q > 0) return q; } return x; }
  // Rows that belong together: the longest stretch, and the length that 95 of 100 of the other rows stay below. alone: in a curve that changes all the time (every second row or more), how many times longer it is than what is normal there. Up to 4 such stretches may be in it
  function stretch(v, same) {
    var n = v.length, by = {}, best = { len: 0, from: 0, to: 0, usual: 1, alone: 0 }, all = 0, runs = 0, k, run = 0, i, keys, sum = 0;
    for (i = 0; i <= n; i++) { if (i < n && run && v[i] === v[i] && same(i)) { run++; continue; } if (run) { by[run] = (by[run] || 0) + run; all += run; runs++; if (run > best.len) { best.len = run; best.from = i - run; best.to = i - 1; } } run = i < n && v[i] === v[i] ? 1 : 0; }
    keys = Object.keys(by).map(Number); if (all - best.len <= 2 * (runs - 1)) for (i = keys.length - 1, k = 0; i > 0 && keys[i] > 9; i--) { k += by[keys[i]] / keys[i]; if (k > 4) break; best.alone = Math.max(best.alone, keys[i] / keys[i - 1]); }
    if (best.len) by[best.len] -= best.len; for (i = 0; i < keys.length; i++) { sum += by[keys[i]]; if (sum >= (all - best.len) * 0.95) { best.usual = keys[i]; break; } } return best;
  }
  function bend(v, a, b) { var d = [], i, x; for (i = Math.max(2, a); i <= b && i < v.length; i++) { x = Math.abs(v[i] - 2 * v[i - 1] + v[i - 2]); if (x === x) d.push(x); } d.sort(function (a, b) { return a - b; }); return d.length ? d[d.length >> 1] : 0; } // how much a curve bends from row to row
  function least(v) { var m = Infinity, i, a; for (i = 1; i < v.length; i++) { a = Math.abs(v[i] - v[i - 1]); if (a > 0 && a < m) m = a; } return m; } // the smallest change from row to row
  function distinct(v) { var s = new Set(); for (var i = 0; i < v.length && s.size < 60; i++) if (v[i] === v[i]) s.add(v[i]); return s.size; }
  function leap(v, a, b) { return Math.max.apply(null, around(v, a, b).map(function (x) { return Math.abs(x - v[a]); }).concat(0)); } // how far the values jump at an end of a stretch
  function jump(v, a, b, step) { var q = around(v, a, b); return q.length > 0 && Math.min.apply(null, q.map(function (x) { return Math.abs(x - v[a]); })) >= 8 * step; }
  var FOUND = /^(SW\w?|SXO|SHC?|SO\w?|SG|VSH\w*|VCL\w*|VSAND|VLIME|VDOL|VCOAL|PHI[A-Z]{0,2}|K|KINT|KLOG|KH|KV|PERM\w*|BVW\w*|NTG|NET|PAY\w*|POR\w*|SAND|SHALE|COAL|FLAG\w*)$/; // curves that somebody calculated: they have limits such as 0 and 1
  function tell(c, o) { // the unit against the values, only where it is sure
    var u = bare(c.u), q = measure(c.u), m = c.p50, k = c.kind, name = c.m.toUpperCase(), says = c.name + ' says ' + c.u + ', but its values look like '; if (!q || !c.n) return null;
    if (q.what === 'share' && q.one === 1 && m > 1.5) return { bad: true, text: says + 'percent (middle value ' + num(m, 2) + ').' };
    if (q.what === 'share' && q.one === 0.01 && c.n > 20 && c.hi <= 1.01 && c.lo > -0.3 && m >= 0.02 && c.p98 >= 0.05 && (k === 'neutron' || /^(DPHI|SPHI|PHI[ENTDS]?|PHIE|PHIT|SW\w?|VSH\w*|VCL\w*)$/.test(name))) return { bad: true, text: says + 'fractions (middle value ' + num(m, 3) + ').' };
    if (q.what === 'density' && q.one === 1000 && (m > 100 || k === 'correction' && c.p98 > 3)) return { bad: true, text: says + 'kg/m3 (middle value ' + num(m, m > 100 ? 0 : 1) + ').' };
    if (q.what === 'density' && q.one === 1 && c.p2 > 0.8 && c.p98 < 6 && (k === 'density' || /^(RHO|DEN|ZDEN|BDEN)/.test(name) && !/COR/.test(name))) return { bad: true, text: says + 'g/cm3 (middle value ' + num(m, 2) + ').' };
    if (k === 'caliper' || k === 'bit') {
      if (u !== 'MM' && u !== 'CM' && /^IN/.test(u) && m > 60) return { bad: true, text: says + 'millimetres (middle value ' + num(m, 1) + ').' }; if (u === 'MM' && m > 0 && m < 40) return { bad: true, text: says + 'inches (middle value ' + num(m, 1) + ').' };
      var bit = k === 'caliper' ? bitSize(o) : 0, r = bit ? m * q.one / bit : 0; if (/^IN/.test(u) && r > 2.1 && r < 3.4) return { bad: false, text: says + 'centimetres (middle value ' + num(m, 1) + '). The bit size in the heading is ' + num(bit * 1000, 1) + ' mm.' };
    }
    if (q.what === 'slowness' && k === 'sonic' && q.one > 1 && (m > 215 || c.p2 > 170 && c.p98 > 260)) return { bad: true, text: says + 'microseconds per metre (middle value ' + num(m, 0) + '). Sound in rock seldom needs more than 200 microseconds for a foot.' };
    if (q.what === 'slowness' && (k === 'sonic' || k === 'shear') && q.one === 1 && m > 0 && m < 120) return { bad: true, text: says + 'microseconds per foot (middle value ' + num(m, 0) + '). No rock is that fast in microseconds per metre.' }; return null;
  }
  function bitSize(o) { var h = o.params.concat(o.well).filter(function (h) { return /^(BS|BIT|BITSIZE|BIT_SIZE|BS1)$/i.test(h.m); })[0], x = h ? parseFloat(h.v) : NaN; return x > 0 ? x * metres(h.u) : 0; }

  function check(o) {
    var out = [], pre = '', H = o.head, three = o.version >= 3, logs = o.sets.filter(function (s) { return s.log; }), seen = o.seen; function bad(t) { out.push({ bad: true, text: pre + t }); } function look(t) { out.push({ bad: false, text: pre + t }); }
    if (!logs.length) logs = [o.sets[0]];
    // ---- the heading
    if (!o.stated) bad('The file does not say which LAS version it is (the VERS line is missing).'); else if (!o.wrapSaid) bad('The heading does not say if the lines are broken into several (the WRAP line is missing).');
    if (!seen.W) bad('The section with the well data (~W) is missing.'); if (logs[0].raw.unnamed) bad('The list of curves (~C) is ' + (seen.C ? 'empty' : 'missing') + ', so the columns have no names.'); else if (logs[0].raw.onA) bad('The list of curves (~C) is missing. The names come from the line that starts with ~A.');
    if (seen.W) {
      var four = ['STRT', 'STOP', 'STEP', 'NULL'], find = function (m) { return o.well.filter(function (h) { return h.m.toUpperCase() === m; })[0]; }, gone = four.filter(function (m) { return !find(m); }), hollow = four.filter(function (m) { return find(m) && !find(m).v; });
      if (gone.length) bad('Missing in the heading: ' + gone.join(', ') + '.'); if (hollow.length) bad(hollow.join(', ') + (hollow.length === 1 ? ' has' : ' have') + ' no value in the heading.');
      if (!find('WELL')) look('The heading does not name the well (the WELL line is missing).');
    }
    if (!three) ['V', 'W', 'C', 'A', 'P', 'O'].forEach(function (c) { if (seen[c] > 1) (/[PO]/.test(c) ? look : bad)('The section ~' + c + ' stands ' + once(seen[c]) + ' in the file. A LAS file has each section only once' + (c === 'W' ? ', so it is not sure which well this is' : '') + '.'); });
    if (o.second) bad('A second LAS file starts at line ' + count(o.second) + '. Only the first one is read. Cut the file in two there.'); if (o.late.length) look('The section ' + o.late.slice(0, 3).join(', ') + ' stands after the numbers. In LAS ' + (o.version < 2 ? '1.2' : '2.0') + ' the numbers come last, so other programs may not see it.');
    o.sets.forEach(function (s) { if (!s.log && s.raw.unnamed) bad('The table ' + s.name + ' has no list of names, so its columns are only numbered.'); });
    o.sets.forEach(function (s) {
      var ix = s.index, p; if (!ix || ix.type !== 'number') return; p = s.pace = pace(s); s.step = p.step; s.even = !!p.even; s.way = p.wrong || p.hole ? 0 : p.way;
      s.high = !s.time && !s.rowIndex && (/^(ELEV\w*|MASL|RL|ALT)$/i.test(ix.m) || /ASL$/.test(bare(ix.u)) || /^\s*(elevation|altitude|reduced level|height above)/i.test(ix.d) && !/depth/i.test(ix.d) || ix.p50 < 0);
    });
    logs.forEach(function (s, k) { pre = logs.length > 1 ? s.name + ': ' : ''; one(s, k === 0); }); pre = '';
    // ---- letters
    if (o.odd.chars) look(many(o.odd.chars, 'line') + ' of the heading ' + (o.odd.chars === 1 ? 'has' : 'have') + ' letters outside plain ASCII, such as accents. The standard does not allow them, and old programs may stop there.');
    if (o.odd.tabs && !three) look('The heading has tabs in it. The standard allows only spaces.'); if (o.odd.lines) look(many(o.odd.lines, 'line') + ' before the first section ' + (o.odd.lines === 1 ? 'is' : 'are') + ' not part of the format.');
    if (o.odd.open.n) look(many(o.odd.open.n, 'line') + ' of the heading ' + (o.odd.open.n === 1 ? 'has' : 'have') + ' no colon, the first is line ' + count(o.odd.open.line) + ': ' + o.odd.open.text + '. Some programs skip such a line.'); return out;

    function one(s, main) {
      var ix = s.index, v = ix.v, raw = s.raw, u = ix.u ? ' ' + ({ M: 'm', FT: 'ft' }[unit(ix.u)] || ix.u) : '', what = s.time ? 'time' : 'depth', p = s.pace, tw = s.curves.filter(function (c) { return c.twin; }).map(function (c) { return c.m; }).filter(function (q, k, a) { return a.indexOf(q) === k; });
      function at(r) { return s.clock ? s.clock[r] : num(v[r]) + u; } function spot(w) { var r = raw[w + 'Row'], l = raw[w + 'At']; return ' (' + (raw[w] === 1 ? '' : 'the first is ') + 'line ' + count(l) + (r < s.n && v[r] === v[r] ? ', at ' + at(r) : '') + ')'; } function have(n) { return n === 1 ? ' has' : ' have'; }
      // ---- lines and columns
      if (raw.wrong) bad('The heading says WRAP ' + raw.wrong + ', but the lines ' + (raw.wrong === 'NO' ? 'are' : 'are not') + ' broken into several. Some programs will read this file wrongly.'); if (raw.stream) bad('The heading says WRAP YES, but the steps do not start on new lines.');
      if (raw.dlm) bad('The heading says DLM ' + raw.dlm.toUpperCase() + ', but between the values stands a ' + { comma: 'comma', semi: 'semicolon', tab: 'tab', space: 'space' }[raw.how] + '.');
      if (raw.spare) bad(many(raw.spare, 'column') + ' in the data' + have(raw.spare) + ' no name in the list of curves, so the names can stand at the wrong curves.');
      if (raw.short) bad(many(raw.short, 'line') + ' of ' + count(raw.rows) + have(raw.short) + ' fewer values than there are curves' + (raw.fewer ? ': ' + raw.fewer + ' and not ' + raw.nc + '. The list may hold a name too many, so the names can stand at the wrong curves.' : spot('short') + (raw.end ? '. The file ends in the middle of that line, so the copy may be cut off. Ask for the file again.' : raw.how === 'space' ? '. Nobody can tell which value is missing, so only the ' + what + ' is used there.' : '. What is missing at the end is shown as empty.')));
      if (raw.long) bad(many(raw.long, 'line') + have(raw.long) + ' more values than there are curves' + spot('long') + (raw.how === 'space' ? '. Nobody can tell which value is wrong, so only the ' + what + ' is used there.' : '. The extra ones at the end are left out.'));
      if (raw.cut) bad('The last line of the file is cut off (line ' + count(raw.cut) + '). It is left out. Ask for the file again.'); if (raw.astray) bad('In ' + (raw.astray === 1 ? 'one place' : many(raw.astray, 'place')) + ' the lines do not belong to any step (' + (raw.astray === 1 ? '' : 'the first is ') + 'line ' + count(raw.astrayAt) + '), so a value is missing or too many there. These lines are left out, and of the step before them only the ' + what + ' is used.');
      if (raw.jump) bad('The ' + what + 's and the values do not fit together, first at ' + at(raw.jump - 1) + '. The lines of each step are broken into several here, and with a missing or an extra value another column can be taken for the ' + what + '. Do not trust the values from there on, and ask for the file again.');
      if (raw.clip) bad('The file ends without a line break, and its last number (' + raw.clip + ') is shorter than those above it. The file looks cut off there, so this number is left out. Ask for the file again.');
      if (raw.broken) bad('From line ' + count(raw.broken.line) + ' on, after ' + (s.n ? at(s.n - 1) : 'the start') + ', the values can no longer be matched with the curves. The log is shown down to there.');
      if (raw.glued) bad('In ' + many(raw.glued, 'line') + ' two numbers stand without a space between them, such as 12.5-999.25' + spot('glued') + '. They are read as two.'); if (raw.comma) bad('The numbers have a decimal comma. The standard asks for a point.');
      if (!three && raw.mark) look('The values are separated by ' + { comma: 'commas', semi: 'semicolons', tab: 'tabs' }[raw.mark] + '. LAS ' + (o.version < 2 ? '1.2' : '2.0') + ' asks for spaces.');
      if (raw.blank) look(many(raw.blank, 'empty line') + ' ' + (raw.blank === 1 ? 'stands' : 'stand') + ' between the rows. The standard forbids that, and some programs stop there.'); if (raw.notes && !three) look(many(raw.notes, 'comment line') + ' ' + (raw.notes === 1 ? 'stands' : 'stand') + ' between the rows (#). The standard allows comments only above the numbers.');
      // ---- the index
      if (s.guessed) look('A date such as ' + s.guessed + ' can be read in two ways. We took the ' + (s.monthFirst === 'M' ? 'month' : 'day') + ' first. Nothing in the file says which one is right.'); if (s.plainDates) look('The first column holds dates written as plain numbers, such as ' + s.clock[p.first < 0 ? 0 : p.first] + '. We read them as dates.');
      if (s.rowIndex) bad('The first column is not a depth or a time, so the rows are numbered instead.');
      else {
        if (p.wrong) bad('The ' + what + ' turns back ' + once(p.wrong) + ', first at ' + (s.clock ? s.clock[row(v, p.way > 0 ? p.downAt : p.upAt)] : num(p.way > 0 ? p.downAt : p.upAt) + u) + '. A LAS file should hold one pass in one direction.'); if (p.same) bad('A ' + what + ' appears twice in a row ' + once(p.same) + ', first at ' + (s.clock ? s.clock[row(v, p.sameAt)] : num(p.sameAt) + u) + '.'); if (p.hole) bad(many(p.hole, 'row') + have(p.hole) + ' no ' + what + '.');
        var read1 = function (h) { var x = h ? s.clock ? clock(h.v, s.monthFirst) : number(h.v, true) : NaN; return x === undefined ? NaN : x; }, near0 = function (x, to) { return s.daily && x === x ? x + 86400 * Math.round((to - x) / 86400) : x; }, hs = near0(read1(H.strt), v[p.first]), he = near0(read1(H.stop), v[p.last]), hd = H.step ? number(H.step.v, true) : NaN, first = v[p.first], last = v[p.last], close = function (a, b) { return Math.abs(a - b) <= (s.clock ? 0.5 : Math.max(1e-4, Math.abs(b) * 1e-7)); }, txt = function (x, h, r) { return s.clock ? r == null ? h.v : s.clock[r] : num(x) + (r == null ? '' : u); };
        if (main && p.first >= 0) {
          if (hs === hs && !close(hs, first)) bad('The heading says the log starts at ' + txt(hs, H.strt) + ', but the first value is ' + txt(first, null, p.first) + '.'); if (he === he && !close(he, last) && !(three && he === H.null)) bad('The heading says the log stops at ' + txt(he, H.stop) + ', but the last value is ' + txt(last, null, p.last) + '.'); // 3.0 allows the empty value as STOP while a file still grows
        }
        if (p.mid > 0) {
          var off = hd === hd && hd ? Math.abs(first + hd * (p.rows - 1) - last) : 0, told = false;
          if (p.gaps && !p.wrong) { (hd === 0 ? look : bad)(many(p.gaps, 'gap') + ' in the ' + what + '. The longest is ' + num(p.gap, 3) + u + ', after ' + (s.clock ? s.clock[row(v, p.gapAt)] + '. The next time is ' + s.clock[row(v, p.gapAt + p.gap)] : num(p.gapAt) + u + '. The next ' + what + ' is ' + num(p.gapAt + p.gap) + u) + '.'); told = !p.wide && Math.abs(Math.abs(hd) - p.mid) <= p.tol; }
          if (main && !s.clock && hd === hd && hd !== 0) {
            if (p.even) {
              if ((hd < 0) !== (p.way < 0)) { bad('The step in the heading is ' + (hd < 0 ? 'negative' : 'positive') + ', but the ' + what + (p.way > 0 ? ' increases' : ' decreases') + ' from row to row.'); off = Math.abs(first - hd * (p.rows - 1) - last); }
              if (off > p.tol && (off > p.step / 2 || p.rows < 3)) bad('The heading gives a step of ' + num(hd) + ', but the values stand ' + num(p.step) + u + ' apart.' + (p.rows > 20 ? ' Over the whole log that makes ' + num(off, 2) + u + '.' : '')); else if (off > p.tol && off > p.step * 0.1) look('The step in the heading (' + num(hd) + ') is not exact: over the whole log it is ' + num(off, 3) + u + ' off. The values stand ' + num(p.step) + u + ' apart.');
              else if (p.unit >= p.step * 0.02 && p.max - p.min > p.unit * 0.5) look('The ' + what + 's look rounded to ' + many(ix.dec, 'decimal') + ': they stand ' + num(p.min) + ' to ' + num(p.max) + u + ' apart, and the step of the log is ' + num(p.step) + u + '.');
            } else if (!told && !p.wrong && !(p.same && p.max - p.min <= p.tol)) (off <= p.mid / 2 && p.max - p.min <= p.mid * 0.05 ? look : bad)('The heading gives a step of ' + num(hd) + ', but the steps are not all the same (' + num(p.min) + ' to ' + num(p.max) + '). The standard asks for STEP 0 then.');
          }
        }
        if (main) { var units = [H.strt, H.stop, H.step].filter(Boolean).map(function (h) { return unit(h.u); }).concat(unit(ix.u)).filter(Boolean).filter(function (q, k, a) { return a.indexOf(q) === k; }); if (units.length > 1) bad('The heading mixes units for the ' + what + ': ' + units.join(' and ') + '.'); if (!s.time && !ix.u && !units.length) bad('The unit of the depth is not given. It could be metres or feet.'); }
        if (s.time && p.down && !p.up) look('The index is time and runs backwards. The standard asks that it always goes up.'); if (!s.time && ix.lo < 0 && !s.high && !/sea|ss\b|elev/i.test(ix.d + ' ' + ix.m)) look('Some depths are below zero (the lowest is ' + num(ix.lo) + u + ').');
      }
      if (tw.length) bad('More than one curve is called ' + some(tw, 6) + '. The later ones are shown as ' + tw[0] + ':2 and so on.');
      // ---- the values
      var empty = [], others = {}, maybe = {}, stuck = [], line = [], text = [], zero = [], neg = [], exps = [], names = [], w, i;
      s.curves.slice(1).forEach(function (c) {
        if (/[\s.:]/.test(c.m)) names.push(c.m); if (!c.n) { empty.push(c.name); return; } if (c.type === 'text') return; c.kind = kind(c); w = c.v; if (c.odd) text.push(c.name + ' (' + many(c.odd, 'time') + ', for example "' + String(c.word).slice(0, 20) + '" at ' + at(c.wordRow) + ')'); if (c.exp > 2) exps.push(c.name);
        Object.keys(c.other).forEach(function (k) { others[k] = (others[k] || 0) + c.other[k]; }); Object.keys(c.maybe).forEach(function (k) { (maybe[k] = maybe[k] || { n: 0, of: [] }).n += c.maybe[k]; maybe[k].of.push(c.name); });
        var t = raw.spare || raw.fewer ? null : tell(c, o); if (t) { (t.bad ? bad : look)(t.text); c.wrong = t.bad; } if (c.kind === 'res' && !(c.lo > 0)) { var k = 0; for (i = 0; i < w.length; i++) if (w[i] <= 0) k++; neg.push(c.name + ' (' + many(k, 'value') + ')'); }
        var few = c.lo === c.hi ? 0 : distinct(w); if (few < 6) return; var rock = /^(gamma|sp|caliper|res|density|sonic|shear|pef|neutron)$/.test(c.kind), usually = usual(w), b = stretch(w, function (i) { return w[i] === w[i - 1]; }), val = w[b.from], long = s.time || !metres(ix.u) ? b.len >= 20 : Math.abs(v[b.to] - v[b.from]) * metres(ix.u) >= 2, calm = FOUND.test(c.m.toUpperCase()), top = val === c.hi, low = val === c.lo, held = false;
        var apart = leap(w, b.from, b.to) > 1.5 * (few > 40 ? Math.pow(10, -c.dec) : least(w)); if (b.len >= 10 && long && (few > 40 && b.len >= 6 * b.usual && (b.len >= 30 * b.usual && b.usual > 1 || apart) || b.alone >= (apart ? 2.5 : 3)) && !c.maybe[val] && !(val === 0 && !rock) && !(calm && (top || low || val === 1 || val === 100)) && !(low && !rock && !jump(w, b.from, b.to, usually))) { held = true; stuck.push(c.name + ' (' + num(val) + ' from ' + num(Math.min(v[b.from], v[b.to]), 2) + ' to ' + num(Math.max(v[b.from], v[b.to]), 2) + u + ')'); }
        var ends = 0, a = 0, z = w.length - 1; if (rock && c.kind !== 'sp') { while (a < z && w[a] !== w[a]) a++; while (z > a && w[z] !== w[z]) z--; i = a; while (w[i] === 0) i++; if (i > a && i < z && jump(w, a, i - 1, usually)) ends += i - a; i = z; while (i > a && w[i] === 0) i--; if (i < z && i > a && jump(w, i + 1, z, usually)) ends += z - i;
          var near = 0; for (i = 0; i < w.length; i++) if (w[i] > 0 && w[i] < 2 * usually) near++;
          if (c.kind !== 'neutron' && !(val === 0 && held) && near < c.n * 0.005) for (i = a + 1; i < z; i++) if (w[i] === 0 && w[i - 1] !== 0) { var q = i; while (w[q + 1] === 0) q++; if (q < z && q - i >= 2 && jump(w, i, q, usually * 0.375)) ends += q - i + 1; i = q; } if (ends) zero.push(c.name + ' (' + many(ends, 'time') + ')'); }
        var e = 1.01 * Math.pow(10, -c.dec), g = stretch(w, function (i) { return i > 1 && Math.abs(w[i] - 2 * w[i - 1] + w[i - 2]) <= e && w[i - 2] === w[i - 2]; }); if (!/^(M|FT)$/.test(unit(c.u)) && g.len >= Math.max(20, 6 * g.usual) && g.len < c.n / 2 && Math.abs(w[g.to] - w[g.from]) > 10 * e && Math.max(bend(w, g.from - 12, g.from - 1), bend(w, g.to + 2, g.to + 13)) > 5 * e && !(g.to - g.from <= b.len + 2 && g.from <= b.to && g.to >= b.from)) line.push(c.name + ' (from ' + num(Math.min(v[g.from], v[g.to]), 2) + ' to ' + num(Math.max(v[g.from], v[g.to]), 2) + u + ')');
      });
      if (empty.length) look(empty.length === 1 ? 'The curve ' + empty[0] + ' has no values at all.' : many(empty.length, 'curve') + ' have no values at all: ' + some(empty, 12) + '.');
      Object.keys(others).forEach(function (k) { bad((Math.abs(+k) >= 9.9e29 ? '1e30' : k) + ' stands ' + once(others[k]) + ' in the data, but the heading ' + (H.null === H.null ? 'gives ' + num(H.null) + ' as the empty value' : 'gives no empty value') + '. It is shown as empty.'); });
      Object.keys(maybe).forEach(function (k) { look(k + ' stands ' + once(maybe[k].n) + ' in ' + some(maybe[k].of, 5) + ', far above the other values. It may be an empty value that the heading does not name, or the limit of the tool. It is shown as a number.'); });
      var stars = 0, starAt = Infinity, blank = 0, words = []; Object.keys(raw.none).forEach(function (t) { var q = raw.none[t]; if (/^\*+$/.test(t)) { stars += q.n; starAt = Math.min(starAt, q.at); } else { blank += q.n; words.push('"' + t.slice(0, 12) + '"'); } });
      if (stars) bad('Stars (****) stand in ' + many(stars, 'place') + ', first at ' + at(starAt) + '. There a number did not fit into its column when the file was written. It is lost, so ask for the file again.'); if (blank) look('Words for "no value" stand in ' + many(blank, 'place') + ': ' + some(words, 5) + '. They are read as empty. LAS wants the empty value of the heading there.');
      if (text.length) bad('Text stands where a number should be: ' + some(text, 5) + '.'); if (neg.length) look('A resistivity is always above zero, but these curves hold values of zero or less: ' + some(neg, 5) + '.');
      if (stuck.length) look('A value that does not change over a long stretch can mean a stuck tool, a filled gap or the limit of the tool: ' + some(stuck, 5) + '.'); if (line.length) look('A straight line in a curve that is never straight elsewhere can mean a filled gap: ' + some(line, 5) + '.');
      if (zero.length) look('0 stands several rows long in ' + some(zero, 6) + ', far from the values beside it. It may stand for a missing value.'); if (exps.length && !three) look('The numbers of ' + some(exps, 6) + ' are written with an exponent, such as 1.2E-05. LAS ' + (o.version < 2 ? '1.2' : '2.0') + ' knows only plain numbers.');
      if (names.length) look('A name may not hold a space, a dot or a colon: ' + some(names, 6) + '. Other programs may cut it off there.');
    }
    function row(v, x) { return Math.max(0, Array.prototype.indexOf.call(v, x)); }
  }
  // ------------------------------------------------------------------ writing: a clean LAS 2.0 file. Every difference to the original is kept in a list, which the page shows and the file carries in its ~Other section.
  function places(v) { var d = 0, i, k; for (i = 0; i < v.length && d < 8; i++) { var x = v[i]; if (x !== x) continue; for (k = d; k < 8; k++) { var p = Math.pow(10, k); if (Math.abs(Math.round(x * p) / p - x) <= Math.abs(x) * 1e-12 + 1e-12) break; } if (k > d) d = k; } return d; }
  var PLAIN = { '\u00f8': 'o', '\u00d8': 'O', '\u00e6': 'ae', '\u00c6': 'AE', '\u0153': 'oe', '\u0152': 'OE', '\u00df': 'ss', '\u1e9e': 'SS', '\u0142': 'l', '\u0141': 'L', '\u0111': 'd', '\u0110': 'D', '\u00f0': 'd', '\u00d0': 'D', '\u00fe': 'th', '\u00de': 'Th', '\u0131': 'i', '\u00b5': 'u', '\u03bc': 'u', '\u03a9': 'ohm', '\u2126': 'ohm', '\u00b0': 'deg', '\u00d7': 'x', '\u00f7': '/', '\u00b1': '+/-', '\u00b7': '.', '\u22c5': '.', '\u2022': '-', '\u2044': '/', '\u20ac': 'EUR', '\u00a9': '(c)', '\u00ae': '(r)', '\u00ab': '"', '\u00bb': '"', '\u201c': '"', '\u201d': '"', '\u201e': '"', '\u2018': "'", '\u2019': "'", '\u201a': "'", '\u00b4': "'", '\u2032': "'", '\u2033': '"', '\u2010': '-', '\u2011': '-', '\u2012': '-', '\u2013': '-', '\u2014': '-', '\u2212': '-', '\u00ad': '', '\ufeff': '', '\u200b': '' };
  // plain letters for a text. lost: how many letters have no plain form and became a question mark
  function plain(t) {
    t = String(t == null ? '' : t).trim(); if (/^[\x20-\x7E]*$/.test(t)) return { text: t, lost: 0, same: true }; var lost = 0, map = function (c) { return PLAIN[c] === undefined ? c : PLAIN[c]; };
    var out = t.replace(/[^\x20-\x7E]/g, map).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7E]/g, map).replace(/[^\x20-\x7E]/g, function (c) { if (/\s/.test(c)) return ' '; lost++; return '?'; }).trim(); return { text: out, lost: lost, same: out === t };
  }
  // Beyond about 15 digits a computer number is no longer exact: 45.7 would become 45.7000000000000028. Zeros stand there instead.
  function fixed(x, d) { if (d > 12 || Math.abs(x) * Math.pow(10, d) > 1e15) { var t = String(x), k = (t.split('.')[1] || '').length; if (!/e/.test(t) && k <= d) return t + (d ? (k ? '' : '.') + '0'.repeat(d - k) : ''); } return Math.abs(x) < 1e21 ? x.toFixed(d) : root.BigInt(x).toString() + (d ? '.' + '0'.repeat(d) : ''); } // plain digits, also for very large numbers
  function write(o, set, opt) {
    var s = set || o.sets[0], ix = s.index, raw = s.raw, n = s.n, H = o.head, part = opt && (opt.from != null || opt.to != null), what = s.time ? 'time' : 'depth', list = [], letters = { page: [], file: [] }, renamed = [], i, r, k;
    function no(why) { return { text: '', why: why, changes: [], left: 0, gone: 0 }; } function say(page, file) { list.push({ page: page, file: file == null ? page : file }); }
    if (raw.broken) return no('From line ' + count(raw.broken.line) + ' on the values can no longer be matched with the curves. A clean file would have to guess, so there is none. Ask for the file again.');
    if (raw.jump) return no('The lines do not add up, and from row ' + count(raw.jump) + ' on another column may have been taken for the ' + what + '. A clean file would have to guess, so there is none. Ask for the file again.');
    if (raw.spare && !raw.unnamed) return no('Each line holds ' + many(raw.spare, 'value') + ' more than the list of curves has names. We cannot know which name is missing, so a clean file could carry wrong names. Add the missing name to the list of curves in a text editor first.');
    if (raw.fewer) return no('The list names ' + raw.nc + ' curves, but each line holds ' + raw.fewer + ' values. We cannot know which name is too many, so a clean file could carry wrong names. Correct the list of curves in a text editor first.');
    if (s.rowIndex) return no('The first column is not a depth or a time. LAS 2.0 needs one of them there, so no clean file can be made.');
    var cs = s.curves.filter(function (c) { return c.type === 'number'; }), texts = s.curves.filter(function (c) { return c.type === 'text'; }), rows = [], gone = 0, lo = part && opt.from != null ? Math.min(opt.from, opt.to == null ? Infinity : opt.to) : -Infinity, hi = part && opt.to != null ? Math.max(opt.to, opt.from == null ? -Infinity : opt.from) : Infinity, start = null, v0 = s.clock ? secondsFrom() : ix.v, d0 = ix.dec;
    for (r = 0; r < n; r++) if (ix.v[r] !== ix.v[r]) gone++; else if (ix.v[r] >= lo && ix.v[r] <= hi) rows.push(r); if (!rows.length) return no('There is no row in the part that you chose.');
    function secondsFrom() { var a = NaN, i; for (i = 0; i < n && a !== a; i++) { a = ix.v[i]; start = s.clock[i]; } return Float64Array.from(ix.v, function (x) { return x - a; }); }

    // ---- letters, names, units
    function show(label, t) { var q = plain(t); if (!q.same) { letters.page.push(q.lost ? label + ' "' + t + '" has letters without a plain form, they stand as "' + q.text + '"' : label + ' "' + t + '" is now "' + q.text + '"'); letters.file.push(q.lost ? label + ' (some letters have no plain form and stand as ?)' : label); } return q.text; }
    function name(m, label) { var t = show(label || 'the name', m).replace(/[\s.:]+/g, '_') || 'X'; if (t !== m && plain(m).same) renamed.push(m + ' is now ' + t); return t; }
    function unitOf(u, label) { var t = show('the unit of ' + label, u), q = t.replace(/[\s:]+/g, ''); if (q !== t) say('The unit of ' + label + ' was "' + t + '" and is now "' + q + '", because a unit may not hold a space or a colon.'); return q; }
    function line(m, u, v, d) { return ' ' + (m.padEnd(5) + '.' + u).padEnd(14) + ' ' + v.padStart(24) + ' : ' + d; }
    var from = plain(o.name).text || 'the original', U = unitOf(s.clock ? 'S' : s.unit || ix.u, 'the ' + what), used = {}, names, code = /^(DEPT|DEPTH|TIME)$/i.test(ix.m) ? ix.m : s.time ? 'TIME' : 'DEPT', units;
    cs.forEach(function (c, i) { if (i && !c.twin) { k = plain(c.m).text.replace(/[\s.:]+/g, '_').toUpperCase(); used[k] = used[k] || c; } }); used[code.toUpperCase()] = ix; // a name that is right already stays with its curve
    names = cs.map(function (c, i) { if (!i) return code; var t = name(c.m, 'the curve'), key = t.toUpperCase(), a = 2; if (used[key] === c) return t; used[key] = used[key] || c; if (used[key] === c) return t; while (used[key + '_' + a]) a++; used[key + '_' + a] = c; say('The ' + (c.twin ? 'next ' : '') + 'curve ' + c.m + ' is now ' + t + '_' + a + ', because a name may stand only once.', 'The ' + (c.twin ? 'next ' : '') + 'curve ' + plain(c.m).text + ' is now ' + t + '_' + a + ', because a name may stand only once.'); return t + '_' + a; });
    units = cs.map(function (c, i) { return i ? unitOf(c.u, c.name) : U; }); if (code !== ix.m) say('The first curve was called ' + ix.m + ' and is now ' + code + ', because LAS 2.0 allows only DEPT, DEPTH and TIME there.', 'The first curve was called ' + plain(ix.m).text + ' and is now ' + code + ', because LAS 2.0 allows only DEPT, DEPTH and TIME there.');
    if (U && !s.time && !/^(M|FT?)$/i.test(U)) say(metres(U) && !/^(M|FT)$/.test(unit(U)) ? 'The depth is in ' + U + '. LAS 2.0 knows only M, F and FT for a depth. The numbers and the unit stay as they are.' : 'The unit of the depth is written ' + U + '. LAS 2.0 knows only M, F and FT. It stays as it is.'); if (s.clock) say('The first column was ' + (s.daily ? 'a time of day' : 'a date and a time') + '. LAS 2.0 holds only numbers, so it is now the seconds after ' + start + '.');

    // ---- start, stop, step and the empty value come from the numbers
    var a = v0[rows[0]], z = v0[rows[rows.length - 1]], big = Math.pow(10, d0), whole = Math.max(Math.abs(a), Math.abs(z)) * big < 9e15, one = NaN, even = rows.length > 1, step = '0', nul = H.null, said = nul === nul;
    for (i = 1; i < rows.length && even; i++) { k = whole ? Math.round(v0[rows[i]] * big) - Math.round(v0[rows[i - 1]] * big) : v0[rows[i]] - v0[rows[i - 1]]; if (i === 1) one = k; else if (k !== one) even = false; } if (even && one) { step = fixed(whole ? one / big : one, whole ? d0 : 10); if (step.indexOf('.') >= 0) step = step.replace(/\.?0+$/, ''); }
    var clash = function (q) { return cs.some(function (c) { if (!(c.lo <= q && c.hi >= q)) return false; for (var i = 0; i < c.v.length; i++) if (c.v[i] === q) return true; return false; }); }; if (!said || !/^-?\d+(\.\d+)?$/.test(String(nul)) || Math.abs(nul) > 1e12) nul = -999.25; for (k = 9999.25; clash(nul); k = k * 10 + 9.75) nul = -k; var N = String(nul);
    function moved(h, m, now, x) { var old = h && h.v, was = h ? s.clock && m !== 'NULL' ? NaN : number(h.v, true) : NaN; if (!h) say(m + ' was missing and is now ' + now + '.'); else if (!old) say(m + ' had no value and is now ' + now + '.'); else if (was !== x) say(m + ' was ' + old + ' and is now ' + now + (part ? '.' : ', ' + (m === 'NULL' ? 'because LAS 2.0 wants a plain number that is no value of a curve' : s.clock ? 'counted in seconds' : 'as in the numbers') + '.'), m + ' was ' + plain(old).text + ' and is now ' + now + '.'); }
    if (o.version !== 2 || !o.stated) say('The version was ' + (o.stated || 'not given') + ' and is now 2.0.'); if (raw.wrapped) say('Each step stood on several lines and now stands on one.'); else if (raw.wrong) say('WRAP was YES although the lines are not broken. It is now NO.'); else if (!o.wrapSaid) say('The WRAP line was missing and now says NO.');
    if (part) say('This is only the part from ' + (s.clock ? s.clock[rows[0]] : fixed(a, d0)) + ' to ' + (s.clock ? s.clock[rows[rows.length - 1]] : fixed(z, d0)) + (U && !s.clock ? ' ' + U : '') + ': ' + many(rows.length, 'row') + ' of ' + count(n) + '.');
    moved(H.strt, 'STRT', fixed(a, d0), a); moved(H.stop, 'STOP', fixed(z, d0), z); var hd = H.step ? number(H.step.v, true) : NaN;
    if (rows.length > 1 && hd !== +step) { if (!H.step || !H.step.v) moved(H.step, 'STEP', step, +step); else if (+step) say('STEP was ' + H.step.v + ' and is now ' + step + ', the distance between the ' + what + 's.', 'STEP was ' + plain(H.step.v).text + ' and is now ' + step + ', the distance between the ' + what + 's.'); else say('STEP was ' + H.step.v + ' and is now 0, because the steps are not all the same: ' + num(s.pace ? s.pace.min : NaN) + ' to ' + num(s.pace ? s.pace.max : NaN) + (s.even ? ', about ' + num(s.step) + ' on average, because the ' + what + 's are rounded' : '') + '. LAS 2.0 asks for 0 then.'); }
    moved(H.nul, 'NULL', N, said ? nul : NaN); if (!said && H.nul && H.nul.v) say('The empty value is now ' + N + '.');

    // ---- values
    var other = {}, dots = 0; cs.slice(1).forEach(function (c) { Object.keys(c.other || {}).forEach(function (q) { other[q] = (other[q] || 0) + c.other[q]; }); }); Object.keys(other).forEach(function (q) { if (+q !== nul) say((Math.abs(+q) >= 9.9e29 ? '1e30' : q) + ' (' + many(other[q], 'place') + ') is now ' + N + ', the empty value.'); });
    var none = Object.keys(raw.none || {}), sum = 0; none.forEach(function (t) { sum += raw.none[t].n; }); if (sum) say(some(none.map(function (t) { return '"' + t.slice(0, 12) + '"'; }), 5) + ' (' + many(sum, 'place') + ') is now ' + N + ', the empty value.'); cs.forEach(function (c) { if (c.odd) say('Text in ' + c.name + ' (' + many(c.odd, 'place') + ', such as "' + String(c.word).slice(0, 20) + '") is now ' + N + ', the empty value.', 'Text in ' + plain(c.name).text + ' (' + many(c.odd, 'place') + ') is now ' + N + ', the empty value.'); });
    var spelled = cs.filter(function (c) { return c.exp; }).map(function (c) { return plain(c.name).text; }); if (spelled.length) say('The numbers of ' + some(spelled, 8) + ' were written with an exponent. They are the same numbers with plain decimals now.'); if (raw.comma) say('The numbers had a decimal comma and have a point now.'); if (raw.mark) say('The values were separated by ' + { comma: 'commas', semi: 'semicolons', tab: 'tabs' }[raw.mark] + ' and are separated by spaces now.');
    if (raw.glued) say('In ' + many(raw.glued, 'line') + ' two numbers stood without a space between them. They are apart now.'); if (raw.short) say(many(raw.short, 'line') + ' had too few values (the first is line ' + count(raw.shortAt) + ').' + (raw.how === 'space' ? ' Only the ' + what + ' is kept there, the rest is empty.' : ' The missing ones at the end are empty.')); if (raw.long) say(many(raw.long, 'line') + ' had too many values (the first is line ' + count(raw.longAt) + ').' + (raw.how === 'space' ? ' Only the ' + what + ' is kept there, the rest is empty.' : ' The extra ones at the end are left out.'));
    if (raw.spare) say('The list of curves has ' + many(raw.spare, 'name') + ' too few. The names stand from left to right as in the original, so they can stand at the wrong curves. New: ' + some(cs.filter(function (c) { return /^COL\d+$/.test(c.m); }).map(function (c) { return c.m; }), 8) + '.'); if (raw.unnamed) say('The list of curves was missing, so the columns only have numbers: ' + some(names.slice(1), 6) + '.'); if (raw.cut) say('The last line was cut off and is left out.'); if (raw.clip) say('The last number of the file was cut off (' + raw.clip + ') and is now ' + N + ', the empty value.'); if (raw.astray) say(many(raw.astray, 'group') + ' of lines that belonged to no step ' + (raw.astray === 1 ? 'is' : 'are') + ' left out, and the step before has only its ' + what + '.'); if (gone) say(many(gone, 'row') + ' without a ' + what + (gone === 1 ? ' is' : ' are') + ' left out.');
    if (o.late.length) say('The section ' + o.late.slice(0, 3).join(', ') + ' stood after the numbers and now stands before them.'); if (o.odd.open.n) say(many(o.odd.open.n, 'line') + ' of the heading had no colon and ' + (o.odd.open.n === 1 ? 'has' : 'have') + ' one now.'); if (o.odd.tabs) say('Tabs in the heading are spaces now.'); if (o.odd.notes) say(many(o.odd.notes, 'comment line') + ' (#) of the heading ' + (o.odd.notes === 1 ? 'is' : 'are') + ' left out.');
    if (raw.blank || raw.notes) say([raw.blank ? many(raw.blank, 'empty line') : '', raw.notes ? many(raw.notes, 'comment line') : ''].filter(Boolean).join(' and ') + ' between the rows ' + (raw.blank + raw.notes === 1 ? 'is' : 'are') + ' left out.');
    // ---- what LAS 2.0 cannot hold
    if (texts.length) say((texts.length === 1 ? 'The curve ' : 'The curves ') + some(texts.map(function (c) { return c.name; }), 10) + (texts.length === 1 ? ' holds' : ' hold') + ' text and ' + (texts.length === 1 ? 'is' : 'are') + ' left out. LAS 2.0 holds only numbers.', (texts.length === 1 ? 'The curve ' : 'The curves ') + some(texts.map(function (c) { return plain(c.name).text; }), 10) + (texts.length === 1 ? ' holds' : ' hold') + ' text and ' + (texts.length === 1 ? 'is' : 'are') + ' left out. LAS 2.0 holds only numbers.');
    var rest = o.sets.filter(function (q) { return q !== s; }); if (rest.length) say('LAS 2.0 holds one table. Left out: ' + some(rest.map(function (q) { return plain(q.name).text + ' (' + many(q.n, 'row') + ')'; }), 12) + '. The Excel file has them all.'); if (o.extra.length) say('These sections of the original are left out: ' + some(o.extra.map(function (q) { return '~' + plain(q.name).text.slice(0, 40) + ' (' + many(q.lines, 'line') + ')'; }), 8) + '.');
    var mine = function (h) { return !h.of || h.of === s.key || /^(LOG|CURVE)$/.test(h.of) && s.log && !/\[/.test(s.key); }, params = o.params.filter(mine), aside = o.params.length - params.length; if (aside) say(many(aside, 'line') + ' of the heading that ' + (aside === 1 ? 'belongs' : 'belong') + ' to these other tables ' + (aside === 1 ? 'is' : 'are') + ' left out.'); if (o.version >= 3 && (o.well.concat(params).some(function (h) { return h.fmt || h.link; }) || s.curves.some(function (c) { return c.fmt; }))) say('The format codes and links of version 3.0, such as {F} or | Run[1], are left out.');

    // ---- the heading
    var colons = []; function told(t, label) { if (t.indexOf(':') < 0) return t; colons.push(label); return t.replace(/:/g, '-'); }
    function heads(list, other) { return list.map(function (h) { var m = name(h.m, 'the name'), label = other + ' ' + plain(h.m).text; return line(m, unitOf(h.u, label), show(label, h.v), told(show('the description of ' + plain(h.m).text, h.d), plain(h.m).text) || (other === 'line' ? '' : m)); }); }
    var L = ['~Version', line('VERS', '', '2.0', 'CWLS LOG ASCII STANDARD - VERSION 2.0'), line('WRAP', '', 'NO', 'ONE LINE PER DEPTH STEP'), '~Well', line('STRT', U, fixed(a, d0), s.time ? 'START TIME' : 'START DEPTH'), line('STOP', U, fixed(z, d0), s.time ? 'STOP TIME' : 'STOP DEPTH'), line('STEP', U, step, +step ? 'STEP' : 'STEP (NOT CONSTANT)'), line('NULL', '', N, 'NULL VALUE')], have = {}, twice = [], well = o.well.filter(function (h) { var k = h.m.toUpperCase(), q = have[k]; if (/^(STRT|STOP|STEP|NULL)$/.test(k)) return false; if (q) { if (h.v && h.v !== q.v) twice.push(h.m + ' (' + h.v + ')'); return false; } have[k] = h; return true; });
    if (twice.length) say('A name can stand only once in ~W. Left out, because the first one counts: ' + some(twice, 8) + '.', 'A name can stand only once in ~W. Left out, because the first one counts: ' + some(twice.map(function (t) { return plain(t).text; }), 8) + '.'); L = L.concat(heads(well, 'line')); [['COMP', 'COMPANY'], ['WELL', 'WELL'], ['FLD', 'FIELD'], ['LOC', 'LOCATION'], ['PROV', 'PROVINCE'], ['SRVC', 'SERVICE COMPANY'], ['DATE', 'LOG DATE'], ['UWI', 'UNIQUE WELL ID']].forEach(function (q) { if (have[q[0]] || q[0] === 'PROV' && (have.CNTY || have.STAT || have.CTRY) || q[0] === 'UWI' && have.API) return; L.push(line(q[0], '', '', q[1])); });
    L.push('~Curve'); cs.forEach(function (c, i) { L.push(line(names[i], units[i], show('the code of ' + c.name, c.code), i || !s.clock ? told(show('the description of ' + c.name, c.d), names[i]) || (i ? '' : s.time ? 'TIME' : 'DEPTH') : 'SECONDS AFTER ' + plain(start).text.replace(/:/g, '.'))); }); if (params.length) { L.push('~Parameter'); L = L.concat(heads(params, 'line')); }
    var notes = o.other.replace(/\s+$/, '').split(/\r?\n/), odd = notes.filter(function (t) { return !plain(t).same; }).length; if (odd) { letters.page.push(many(odd, 'line') + ' of the notes'); letters.file.push(many(odd, 'line') + ' of the notes'); }
    if (colons.length) say('A description may not hold a colon, so a dash stands there now: ' + some(colons, 8) + '.');
    if (renamed.length) say('A name may not hold a space, a dot or a colon: ' + some(renamed, 8) + '.'); if (letters.page.length) say('LAS 2.0 allows only plain letters. Changed: ' + some(letters.page, 12) + '.', 'LAS 2.0 allows only plain letters. Letters were changed in: ' + some(letters.file, 12) + '.');
    if (o.other.trim() || list.length) { L.push('~Other'); if (o.other.trim()) notes.forEach(function (t) { L.push(' ' + plain(t).text.replace(/^[~#]+/, '')); }); if (list.length) { L.push(' Written at geomindai.com from ' + from + '. What is different from that file:'); list.forEach(function (q) { L.push(' - ' + plain(q.file).text); }); } }

    // ---- the numbers, with the decimals of the original
    var dec = cs.map(function (c, i) { return i ? c.dec == null ? places(c.v) : c.dec : d0; }), low = Infinity, wide = cs.map(function (c, i) { return i ? Math.max(c.n ? Math.max(fixed(c.lo, dec[i]).length, fixed(c.hi, dec[i]).length) : 0, N.length) + 2 : Math.max(fixed(a, d0).length, fixed(z, d0).length) + 1; }), body = [], V = cs.map(function (c, i) { return i ? c.v : v0; }), m = cs.length, t, x;
    var deep = cs.map(function (c, i) { var q = Math.max(Math.abs(i ? c.lo : a), Math.abs(i ? c.hi : z)) || 0; return dec[i] > 12 || q * Math.pow(10, dec[i]) > 1e15 || q >= 1e21; });
    L.push('~Ascii'); for (r = 0; r < rows.length; r++) { t = ''; k = rows[r]; for (i = 0; i < m; i++) { x = V[i][k]; t += (x === x ? deep[i] ? fixed(x, dec[i]) : x.toFixed(dec[i]) : N).padStart(wide[i]); } body.push(t); }
    return { text: L.join('\r\n') + '\r\n' + body.join('\r\n') + '\r\n', changes: list.map(function (q) { return q.page; }), left: texts.length, gone: gone, rows: rows.length };
  }

  var api = { read: read, decode: decode, letters: letters, LETTERS: LETTERS, write: write, unit: unit, metres: metres, measure: measure, kind: kind, clock: clock, places: places, heading: heading, usual: usual, plain: plain };
  if (node) module.exports = api; root.LasRead = api;
})(typeof window !== 'undefined' ? window : globalThis);
