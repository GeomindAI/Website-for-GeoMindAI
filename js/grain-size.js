/* GeoMind AI: grain size distribution curve, D10/D30/D60, USCS and AASHTO groups. Everything runs in the browser; nothing is sent. */
(function (root) {
  'use strict';
  var E = 1e-9;
  // Openings in mm of the usual US sieves.
  var INCH = { '12': 300, '6': 150, '4': 100, '3': 75, '2.5': 63, '2': 50, '1.5': 37.5, '1.25': 31.5, '1': 25, '0.75': 19, '0.625': 16, '0.5': 12.5, '0.375': 9.5, '0.3125': 8, '0.25': 6.3 };
  var NO = { 4: 4.75, 5: 4, 6: 3.35, 7: 2.8, 8: 2.36, 10: 2, 12: 1.7, 14: 1.4, 16: 1.18, 18: 1, 20: 0.85, 25: 0.71, 30: 0.6, 35: 0.5, 40: 0.425, 45: 0.355, 50: 0.3, 60: 0.25, 70: 0.212, 80: 0.18, 100: 0.15, 120: 0.125, 140: 0.106, 170: 0.09, 200: 0.075, 230: 0.063, 270: 0.053, 325: 0.045, 400: 0.038 };

  function number(s) {
    s = String(s).replace(/[\u00a0\u202f]/g, ' ').trim();
    if (/^-?[1-9]\d{0,2},\d{3}$/.test(s) || /^-?\d{1,3}(,\d{3})+\.\d+$/.test(s)) return { error: '"' + s + '" has a comma that can be read two ways. Type the number without a thousands comma.' };
    if (/^-?\d*,\d+$/.test(s)) s = s.replace(',', '.');
    return /^-?(\d+\.?\d*|\.\d+)$/.test(s) ? { v: Number(s) } : { error: '"' + s.slice(0, 30) + '" is not a number.' };
  }
  // The opening in mm of a sieve written as No. 200, #200, 3/8 in, 4.75 mm, 75 um or a plain number (mm, or a US sieve number when plain is 'no').
  function sieve(text, plain) {
    var s = String(text).toLowerCase().replace(/[\u00a0\u202f]/g, ' ').replace(/[\u2033\u201d]/g, '"').replace(/\u00bd/g, ' 1/2').replace(/\u00bc/g, ' 1/4').replace(/\u00be/g, ' 3/4').replace(/\u215c/g, ' 3/8').replace(/\(.*?\)/g, ' ').replace(/^\s*(us|u\.s\.)\s+/, '').replace(/\bsieve\b/g, ' ').replace(/\s+/g, ' ').trim(), m, q, n;
    if (/^(-\s*200\s*)?pan$/.test(s)) return { pan: true };
    if ((m = /^(?:no\.?|nr\.?|number|#)\s*(\d+)$/.exec(s))) return NO[m[1]] ? { mm: NO[m[1]], name: 'No. ' + m[1] } : { error: 'No. ' + m[1] + ' is not in our sieve list. Type its opening in mm.' };
    if ((m = /^(?:(\d+)[\s-]+)?(\d+)\s*\/\s*(\d+)\s*(?:"|in\.?|inch|inches)?$/.exec(s))) {
      if (+m[3] === 0) return { error: '"' + text + '" is not a sieve size.' };
      q = (+(m[1] || 0)) + m[2] / m[3]; return INCH[String(q)] ? { mm: INCH[String(q)], name: (m[1] ? m[1] + ' ' : '') + m[2] + '/' + m[3] + ' in' } : { mm: q * 25.4, name: s.replace(/\s*("|in\.?|inch|inches)$/, '') + ' in' };
    }
    if ((m = /^([\d.,]+)\s*(mm|"|in\.?|inch|inches|um|\u00b5m|\u03bcm|microns?)?$/.exec(s))) {
      n = number(m[1]); if (n.error) return n; if (!(n.v > 0)) return { error: 'A sieve opening must be more than zero.' };
      if (!m[2] && plain === 'no') return NO[n.v] ? { mm: NO[n.v], name: 'No. ' + n.v } : { error: '"' + s + '" is not a US sieve number in our list. Write mm after it if it is an opening.' };
      if (!m[2] || m[2] === 'mm') return { mm: n.v, name: '' };
      if (/^("|i)/.test(m[2])) return INCH[String(n.v)] ? { mm: INCH[String(n.v)], name: n.v + ' in' } : { mm: n.v * 25.4, name: n.v + ' in' };
      return { mm: n.v / 1000, name: '' };
    }
    return { error: '"' + String(text).slice(0, 30) + '" is not a sieve we know.' };
  }
  // Cuts one pasted line into the sieve and its value.
  function cut(l) {
    var p, m; if (/[\t;]/.test(l)) { p = l.split(/[\t;]/).map(function (q) { return q.trim(); }).filter(Boolean); return p.length < 2 ? null : [p[0], p[p.length - 1], p.length]; }
    l = l.trim();
    if ((m = /^(.*\S)\s+(-?[\d.,]+)\s*(?:%|g)?$/.exec(l)) && !/,$/.test(m[1]) && !(/,/.test(m[2]) && /(^|\s)(no\.?|#)$/i.test(m[1]))) { if (!/^(no\.?|#)$/i.test(m[1])) return [m[1], m[2], 2]; return null; }
    if ((m = /^(.*[^\s,])\s*,\s*(-?[\d.]+)\s*(?:%|g)?$/.exec(l))) return [m[1], m[2], 2];
    return null;
  }
  // mode 'pass': percent passing. mode 'mass': dry mass retained on each sieve, total optional.
  function read(text, mode, plain, total) {
    var rows = [], pan = null, bad = [], notes = [], seen = {}, err = null;
    if (plain !== 'no') {   // 4, 10, 40, 200 without a unit are far more often sieve numbers than millimetres
      var bare = String(text).split(/\r?\n/).map(cut).filter(Boolean).map(function (c) { return c[0].trim(); }).filter(function (s) { return /^\d+(\.\d+)?$/.test(s); }), has = function (n) { return bare.indexOf(String(n)) >= 0; };
      if (bare.length > 2 && bare.every(function (s) { return NO[+s]; }) && (has(200) || (has(100) && has(40)))) return { error: 'These look like US sieve numbers (' + bare.slice(0, 4).join(', ') + '), and the page is set to read them as mm. Choose "US sieve number" above. If they really are millimetres, write mm after each one.' };
    }
    String(text).split(/\r?\n/).forEach(function (l, k) {
      if (!l.trim()) return; var c = cut(l), s = c && sieve(c[0], plain), v = c && number(c[1].replace(/\s*(%|g)$/, ''));
      if (!c || (s.error && !/\d/.test(c[0]))) { if (rows.length || pan !== null || (c && v && !v.error)) bad.push('Line ' + (k + 1) + ' (' + l.trim().slice(0, 28) + ') was not understood: write the sieve, then one number.'); return; }
      if (s.error) return bad.push('Line ' + (k + 1) + ': ' + s.error); if (v.error) return bad.push('Line ' + (k + 1) + ': ' + v.error);
      if (c[2] > 2) return bad.push('Line ' + (k + 1) + ' has ' + c[2] + ' columns. Paste only the sieve and the result.');
      if (v.v < 0) return bad.push('Line ' + (k + 1) + ': a negative result is not possible.');
      if (s.pan) { if (pan !== null) bad.push('The pan is there twice.'); pan = v.v; return; }
      var key = s.mm.toFixed(5); if (seen[key]) return bad.push('Line ' + (k + 1) + ': the ' + (s.name || +s.mm.toPrecision(4) + ' mm') + ' sieve is there twice.'); seen[key] = 1;
      rows.push({ mm: s.mm, name: s.name, v: v.v });
    });
    if (bad.length) return { error: bad.slice(0, 4).join(' ') + (bad.length > 4 ? ' And ' + (bad.length - 4) + ' more.' : '') };
    if (rows.length < 2) return { error: 'Type at least two sieves, one per line: the sieve, then the result.' };
    rows.sort(function (a, b) { return b.mm - a.mm; });
    if (rows[0].mm > 1000 || rows[rows.length - 1].mm < 1e-5) return { error: 'A size is outside 0.00001 to 1000 mm. Check the unit.' };
    if (mode === 'mass') {
      var sum = rows.reduce(function (a, r) { return a + r.v; }, 0), all = sum + (pan || 0), t = total;
      if (t == null) { if (pan === null) return { error: 'Add a line for the pan, or type the total dry mass. Without one of them the fines are not known.' }; t = all; }
      if (!(t > 0)) return { error: 'The total dry mass must be more than zero.' };
      if (sum > t * (1 + 1e-9)) return { error: 'The sieves hold ' + +sum.toFixed(2) + ' g, which is more than the total of ' + t + ' g.' };
      if (pan !== null && Math.abs(all - t) > 1e-6 * t) notes.push('Sieves and pan add up to ' + +all.toFixed(2) + ' g, and the total is ' + t + ' g: a difference of ' + ((all - t) / t * 100).toFixed(2) + '%. Percentages use the total you typed. After washing over the No. 200 sieve a lower sum is normal, because washed-out fines are not in the pan.');
      var c = 0; rows.forEach(function (r) { r.mass = r.v; c += r.v; r.cum = c; r.p = Math.max(0, (t - c) / t * 100); }); return { rows: rows, total: t, pan: pan, notes: notes };
    }
    if (pan !== null && pan > 0) return { error: 'A pan with a value belongs to "mass retained". In percent passing, leave the pan out.' };
    rows.forEach(function (r) { r.p = r.v; if (r.p > 100) err = 'The ' + (r.name || +r.mm.toPrecision(4) + ' mm') + ' row says ' + r.p + '% passing, which is more than 100.'; });
    for (var i = 1; i < rows.length && !err; i++) if (rows[i].p > rows[i - 1].p + E) err = 'The ' + label(rows[i]) + ' sieve passes ' + rows[i].p + '%, more than the ' + rows[i - 1].p + '% of the larger ' + label(rows[i - 1]) + ' sieve. Is this mass retained instead of percent passing?';
    return err ? { error: err } : { rows: rows, notes: notes };
  }
  function label(r) { return r.name || +r.mm.toPrecision(4) + ' mm'; }

  // The size at which p percent is finer: a straight line between two sieves on the log scale. Never beyond the measured points.
  function sizeAt(rows, p) {
    var a = rows.slice().reverse(); if (a[0].p > p + E) return { finer: a[0].mm }; if (a[a.length - 1].p < p - E) return { coarser: a[a.length - 1].mm };
    for (var i = 0; i < a.length; i++) { if (Math.abs(a[i].p - p) <= E) return { mm: a[i].mm }; if (a[i].p > p) { var f = (p - a[i - 1].p) / (a[i].p - a[i - 1].p); return { mm: Math.exp(Math.log(a[i - 1].mm) + f * (Math.log(a[i].mm) - Math.log(a[i - 1].mm))) }; } }
    return { coarser: a[a.length - 1].mm };
  }
  // Percent passing a size. read: that sieve is in the data. Otherwise interpolated, or null outside the data.
  function passing(rows, mm) {
    for (var i = 0; i < rows.length; i++) if (Math.abs(rows[i].mm / mm - 1) <= 0.02) return { p: rows[i].p, read: true };
    if (mm > rows[0].mm) return rows[0].p >= 100 - E ? { p: 100, read: true } : null; if (mm < rows[rows.length - 1].mm) return rows[rows.length - 1].p <= E ? { p: 0, read: true } : null;
    for (i = 1; i < rows.length; i++) if (rows[i].mm < mm) { var f = Math.log(mm / rows[i].mm) / Math.log(rows[i - 1].mm / rows[i].mm); return { p: rows[i].p + f * (rows[i - 1].p - rows[i].p), read: rows[i].p === rows[i - 1].p }; }
    return null;
  }

  // Atterberg limits. Returns the group of the fines, or an error when the point cannot be a real soil.
  function aLine(ll) { return 0.73 * (ll - 20); }
  function uLine(ll) { return 0.9 * (ll - 8); }
  function limits(ll, pl) {
    if (!(ll > 0) || !(pl >= 0) || ll > 500) return { error: 'Type a liquid limit between 0 and 500 and a plastic limit.' };
    if (pl >= ll) return { error: 'The plastic limit is not below the liquid limit. Such a soil is reported as nonplastic: choose that.' };
    var pi = ll - pl; if (pi > 7 + E && pi > uLine(ll) + E) return { error: 'The point LL ' + ll + ', PI ' + +pi.toFixed(1) + ' plots above the U-line, the upper bound for real soils. Check the numbers and the test before you classify.' };
    return { ll: ll, pi: pi, fines: finesOf(ll, pi) };
  }
  function finesOf(ll, pi) { var above = pi >= aLine(ll) - E; return ll >= 50 - E ? (above ? 'CH' : 'MH') : above && pi > 7 + E ? 'CL' : above && pi >= 4 - E ? 'CL-ML' : 'ML'; }

  // Unified Soil Classification. o: gravel, sand, fines in percent of the material finer than 75 mm; cu, cc or null; at: result of limits(), {np:true} or null; organic; cobbles.
  function uscs(o) {
    var g = o.gravel, s = o.sand, f = o.fines, at = o.at, why = [], need = '', sym, name, n1 = function (v) { return +v.toFixed(1); };
    var ft = at ? (at.np ? 'ML' : at.fines) : null, end = o.cobbles ? ' with cobbles' : '';
    if (f >= 50 - E) {
      why.push(n1(f) + '% passes the No. 200 sieve, 50% or more: fine-grained.');
      if (!ft) return { symbol: 'fine-grained', name: 'Silt or clay', why: why, need: 'Type the liquid and plastic limit to name it.' };
      var plus = 100 - f, clay, base;
      if (at.np) why.push('Nonplastic: silt.'); else why.push('LL ' + at.ll + ', PI ' + n1(at.pi) + ': the A-line at this LL is ' + n1(aLine(at.ll)) + ', so the point is ' + (at.pi >= aLine(at.ll) - E ? 'on or above' : 'below') + ' it. LL is ' + (at.ll >= 50 ? '50 or more.' : 'below 50.'));
      if (o.organic) { sym = !at.np && at.ll >= 50 ? 'OH' : 'OL'; clay = !at.np && at.pi >= aLine(at.ll) - E && (sym === 'OH' || at.pi >= 4 - E); base = clay ? 'organic clay' : 'organic silt'; why.push('The liquid limit after oven drying is less than 75% of the one before: organic.'); }
      else { sym = ft; base = { CL: 'lean clay', 'CL-ML': 'silty clay', ML: 'silt', CH: 'fat clay', MH: 'elastic silt' }[ft]; }
      var more = s >= g - E ? 'sand' : 'gravel';
      if (plus < 15 - E) name = base; else if (plus < 30 - E) name = base + ' with ' + more; else name = (more === 'sand' ? 'sandy ' : 'gravelly ') + base + (more === 'sand' ? (g >= 15 - E ? ' with gravel' : '') : (s >= 15 - E ? ' with sand' : ''));
      why.push(n1(plus) + '% is coarser than the No. 200 sieve, ' + n1(s) + '% sand and ' + n1(g) + '% gravel. That sets the words around the name.');
      return { symbol: sym, name: cap(name) + end, why: why, need: '' };
    }
    var G = g > s + E, w = G ? 'gravel' : 'sand', other = G ? 'sand' : 'gravel', op = (G ? s : g) >= 15 - E, L = G ? 'G' : 'S', lim = G ? 4 : 6, grade = null, known = o.cu != null && o.cc != null;
    why.push(n1(f) + '% passes the No. 200 sieve, less than 50%: coarse-grained.'); why.push('Gravel ' + n1(g) + '%, sand ' + n1(s) + '%: ' + w + '.');
    if (f <= 12 + E) {
      if (known) { grade = o.cu >= lim - E && o.cc >= 1 - E && o.cc <= 3 + E ? 'W' : 'P'; why.push('Cu ' + o.cu.toFixed(2) + ' and Cc ' + o.cc.toFixed(2) + '. Well graded ' + w + ' needs Cu of ' + lim + ' or more and Cc from 1 to 3: ' + (grade === 'W' ? 'yes.' : 'no, so poorly graded.')); }
      else need = 'D10, D30 or D60 is outside your data, so the grading is open. ' + (f > 10 ? 'More than 10% is finer than the last sieve: a hydrometer test gives D10.' : 'Add the missing sieves.');
    }
    var GN = { W: 'well-graded ' + w, P: 'poorly graded ' + w }, both = function (a) { return grade ? a(grade) : a('W') + ' or ' + a('P'); };
    if (f < 5 - E) { why.push('Fines below 5%: one symbol, set by the grading.'); sym = both(function (q) { return L + q; }); name = both(function (q) { return GN[q]; }) + (op ? ' with ' + other : ''); }
    else if (f <= 12 + E) {
      why.push('Fines from 5 to 12%: two symbols, one for the grading and one for the fines.');
      var x = ft ? [ft === 'ML' || ft === 'MH' ? 'M' : 'C'] : ['M', 'C'], fw = { M: 'silt', C: ft === 'CL-ML' ? 'silty clay' : 'clay' };
      if (!ft) need = (need ? need + ' ' : '') + 'Type the liquid and plastic limit, or choose nonplastic, to name the fines.';
      sym = x.map(function (c) { return both(function (q) { return L + q + '-' + L + c; }); }).join(' or '); name = x.map(function (c) { return both(function (q) { return GN[q] + ' with ' + fw[c]; }); }).join(' or ') + (op ? ' and ' + other : '');
    } else {
      why.push('Fines above 12%: the fines set the symbol.');
      if (!ft) { need = 'Type the liquid and plastic limit, or choose nonplastic.'; sym = [L + 'M', L + 'C', L + 'C-' + L + 'M'].join(' or '); name = 'silty or clayey ' + w; }
      else { sym = ft === 'CL-ML' ? L + 'C-' + L + 'M' : ft === 'ML' || ft === 'MH' ? L + 'M' : L + 'C'; name = (ft === 'CL-ML' ? 'silty, clayey ' : ft === 'ML' || ft === 'MH' ? 'silty ' : 'clayey ') + w; }
      if (op) name += ' with ' + other;
    }
    if (ft && f >= 5 - E) why.push(at.np ? 'Fines are nonplastic: silt.' : 'Fines plot as ' + ft + ' (LL ' + at.ll + ', PI ' + n1(at.pi) + ', A-line at ' + n1(aLine(at.ll)) + ').');
    if (o.organic && f >= 5 - E) { name += ' with organic fines'; }
    return { symbol: sym, name: cap(name) + end, why: why, need: need };
  }
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  // Results so near a limit that rounding or a repeat test could change the group.
  function close(o) {
    var a = [], n = function (v, t, d, w) { if (Math.abs(v - t) <= d) a.push(w); }, at = o.at, G = o.gravel > o.sand;
    n(o.fines, 5, 0.5, 'fines near 5%'); n(o.fines, 12, 0.5, 'fines near 12%'); n(o.fines, 50, 0.5, 'fines near 50%'); if (o.fines < 50) n(o.gravel, o.sand, 1, 'gravel and sand almost equal');
    if (o.fines <= 12 && o.cu != null) { n(o.cu, G ? 4 : 6, 0.3, 'Cu near ' + (G ? 4 : 6)); n(o.cc, 1, 0.1, 'Cc near 1'); n(o.cc, 3, 0.1, 'Cc near 3'); }
    if (at && !at.np && o.fines >= 5) { n(at.ll, 50, 1, 'LL near 50'); n(at.pi, aLine(at.ll), 1, 'PI within 1 of the A-line'); if (at.ll < 50 && at.pi >= aLine(at.ll) - 1) { n(at.pi, 4, 0.5, 'PI near 4'); n(at.pi, 7, 0.5, 'PI near 7'); } }
    return a;
  }

  // AASHTO M 145. p10, p40, p200: percent passing (p10 and p40 may be null when p200 is above 35). The table is in whole numbers, so results are rounded to them.
  function aashto(p10, p40, p200, at) {
    var r = Math.round, f = r(p200), ll = at && !at.np ? r(at.ll) : null, pi = !at ? null : at.np ? 0 : r(at.pi), gi = 0, g;
    if (f <= 35 && (p10 == null || p40 == null)) return { need: 'The AASHTO group of a soil with 35% or less fines needs the No. 10 and No. 40 sieves.' };
    if (!at) return { need: 'The AASHTO group needs the liquid and plastic limit, or nonplastic.' };
    if (f <= 35) {
      if (r(p10) <= 50 && r(p40) <= 30 && f <= 15 && pi <= 6) g = 'A-1-a'; else if (r(p40) <= 50 && f <= 25 && pi <= 6) g = 'A-1-b'; else if (r(p40) >= 51 && f <= 10 && at.np) g = 'A-3';
      else g = 'A-2-' + (pi <= 10 ? (ll === null || ll <= 40 ? 4 : 5) : ll <= 40 ? 6 : 7);
      if (g === 'A-2-6' || g === 'A-2-7') gi = 0.01 * (p200 - 15) * (at.pi - 10);
    } else {
      g = pi <= 10 ? (ll === null || ll <= 40 ? 'A-4' : 'A-5') : ll <= 40 ? 'A-6' : pi <= ll - 30 ? 'A-7-5' : 'A-7-6';
      if (!at.np) gi = (p200 - 35) * (0.2 + 0.005 * (at.ll - 40)) + 0.01 * (p200 - 15) * (at.pi - 10); else gi = 0;
    }
    gi = Math.max(0, Math.floor(gi + 0.5 + E)); return { group: g, gi: gi, text: g + ' (' + gi + ')' };
  }

  // Everything from the read rows. at: limits(), {np:true} or null.
  function analyse(d, at, organic) {
    var rows = d.rows, notes = (d.notes || []).slice(), top = rows[0], cob = passing(rows, 75), k = 1, use = rows, out = { rows: rows, notes: notes };
    [10, 30, 50, 60].forEach(function (p) { out['d' + p] = sizeAt(rows, p); });
    if (top.mm > 75 * 1.02 && cob && cob.p < 100 - E || (cob && cob.read && cob.p < 100 - E)) {
      if (!cob.read) notes.push('There is no 3 in (75 mm) sieve in your data. The share below 75 mm was read from the curve.');
      if (cob.p <= 0) { out.stop = 'Everything is larger than 75 mm. USCS and AASHTO classify the material finer than 3 in (75 mm).'; return out; }
      k = 100 / cob.p; out.cobbles = 100 - cob.p; use = rows.filter(function (r) { return r.mm < 75 * 1.02; }).map(function (r) { return { mm: r.mm, name: r.name, p: Math.min(100, r.p * k) }; }); if (Math.abs(use.length ? use[0].mm / 75 - 1 : 1) > 0.02) use.unshift({ mm: 75, name: '3 in', p: 100 });
      notes.push(+out.cobbles.toFixed(1) + '% is larger than 75 mm. The groups are for the rest, recalculated to 100%. The curve and its D values show the whole sample' + (at || k ? ', and Cu and Cc below are for the part under 75 mm.' : '.'));
    } else if (top.p < 100 - E) notes.push('The largest sieve does not pass 100%. We assume that nothing is larger than 75 mm. Add the next larger sieve if you have it.');
    var a = sizeAt(use, 10).mm, b = sizeAt(use, 30).mm, c = sizeAt(use, 60).mm; out.cu = a && c ? c / a : null; out.cc = a && b && c ? b * b / (a * c) : null;
    var p4 = passing(use, 4.75) || (top.mm < 4.75 && top.p >= 100 - E ? { p: 100, read: true } : null), p200 = passing(use, 0.075), p10 = passing(use, 2), p40 = passing(use, 0.425); out.p4 = p4; out.p200 = p200; out.p10 = p10; out.p40 = p40;
    if (p4 && p200) { out.gravel = 100 - p4.p; out.sand = p4.p - p200.p; out.fines = p200.p; if (!p4.read || !p200.read) out.guess = true; }
    if (!p4 || !p200 || !p4.read || !p200.read) { out.stop = 'USCS needs the No. 4 (4.75 mm) and No. 200 (0.075 mm) sieves. ' + (!p200 || !p200.read ? 'The No. 200 sieve is missing' : 'The No. 4 sieve is missing') + ', so no group is given. The curve and the D values are still good.'; return out; }
    var o = { gravel: out.gravel, sand: out.sand, fines: out.fines, cu: out.cu, cc: out.cc, at: at, organic: organic, cobbles: out.cobbles > 0 }; out.uscs = uscs(o); out.near = close(o);
    if (p200.p <= 35.5 && ((p10 && !p10.read) || (p40 && !p40.read))) notes.push('The No. 10 or No. 40 sieve is not in your data. Its value for AASHTO was read from the curve.');
    out.aashto = aashto(p10 && p10.p, p40 && p40.p, p200.p, at); return out;
  }
  function csv(rows) { return '\ufeff' + rows.map(function (r) { return r.map(function (c) { var t = String(c == null ? '' : c); if (typeof c !== 'number' && /^[=+\-@\t\r]/.test(t)) t = "'" + t; return /[",\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; }).join(','); }).join('\r\n') + '\r\n'; }

  var api = { sieve: sieve, cut: cut, read: read, sizeAt: sizeAt, passing: passing, limits: limits, finesOf: finesOf, uscs: uscs, close: close, aashto: aashto, analyse: analyse, csv: csv, number: number };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }

  // ------------------------------------------------------------------ page
  var box = document.getElementById('gs'); if (!box) return;
  var $ = function (id) { return document.getElementById('gs-' + id); }, NS = 'http://www.w3.org/2000/svg', now = null, timer;
  function el(t, c, s) { var e = document.createElement(t); if (c) e.className = c; if (s != null) e.textContent = s; return e; }
  function sv(p, t, a, s) { var e = document.createElementNS(NS, t); for (var k in a) e.setAttribute(k, a[k]); if (s != null) e.textContent = s; p.appendChild(e); return e; }
  function mm(v) { return v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v >= 1 ? v.toFixed(2) : v >= 0.1 ? v.toFixed(3) : v.toFixed(4); }
  function colours(paper) { return paper ? { bg: '#ffffff', ink: '#14202a', soft: '#4c5a63', grid: '#d5dbdf', line: '#1f6f54', mark: '#a0541c', dot: '#1f6f54' } : { bg: '#0c1214', ink: '#e8eef0', soft: '#aab6bd', grid: '#26333a', line: '#7cc4a3', mark: '#f2c462', dot: '#7cc4a3' }; }
  function blank(w, h, c, title) { var s = document.createElementNS(NS, 'svg'); s.setAttribute('xmlns', NS); s.setAttribute('viewBox', '0 0 ' + w + ' ' + h); s.setAttribute('font-family', 'Arial, sans-serif'); s.setAttribute('font-size', '14'); s.setAttribute('role', 'img'); s.setAttribute('aria-label', title); sv(s, 'rect', { width: w, height: h, fill: c.bg }); return s; }
  function curve(w, paper) {
    var c = colours(paper), A = now, rows = A.rows, small = w < 520, h = small ? 390 : Math.min(520, Math.round(w * 0.56)), L = 46, R = 14, T = 40, B = 84, name = $('name').value.trim() || 'Grain size distribution curve', flip = $('dir').value === 'fine';
    var hi = Math.max(1, Math.ceil(Math.log10(rows[0].mm) - 1e-6)), lo = Math.min(-2, Math.floor(Math.log10(rows[rows.length - 1].mm) + 1e-6)), s = blank(w, h, c, name + ', percent passing against grain size');
    var x = function (v) { var t = (hi - Math.log10(v)) / (hi - lo); return L + (flip ? 1 - t : t) * (w - L - R); }, y = function (p) { return T + (100 - p) / 100 * (h - T - B); };
    sv(s, 'text', { x: L, y: 24, fill: c.ink, 'font-size': 15, 'font-weight': 'bold' }, name.length > w / 9 ? name.slice(0, Math.floor(w / 9) - 1) + '\u2026' : name);
    for (var e = lo; e <= hi; e++) { for (var m = 1; m < 10; m++) { var v = m * Math.pow(10, e); if (Math.log10(v) > hi + 1e-9) break; sv(s, 'line', { x1: x(v), x2: x(v), y1: T, y2: h - B, stroke: c.grid, 'stroke-width': m === 1 ? 1.4 : small ? 0.4 : 0.7 }); } sv(s, 'text', { x: Math.min(w - 16, x(Math.pow(10, e))), y: h - B + 19, fill: c.soft, 'text-anchor': 'middle' }, String(+Math.pow(10, e).toPrecision(1))); }
    for (var q = 0; q <= 100; q += small ? 20 : 10) { sv(s, 'line', { x1: L, x2: w - R, y1: y(q), y2: y(q), stroke: c.grid, 'stroke-width': 0.9 }); sv(s, 'text', { x: L - 7, y: y(q) + 5, fill: c.soft, 'text-anchor': 'end' }, String(q)); }
    sv(s, 'text', { x: (L + w - R) / 2, y: h - 10, fill: c.soft, 'text-anchor': 'middle' }, small ? 'Size in mm. Upward: % passing' : 'Grain size in mm (log scale). Upward: percent passing by dry mass');
    // USCS size names under the axis
    [[Math.pow(10, hi), 75, 'cobbles'], [Math.min(75, Math.pow(10, hi)), 4.75, 'gravel'], [4.75, 0.075, 'sand'], [0.075, Math.pow(10, lo), small ? 'fines' : 'silt and clay']].forEach(function (b) { if (b[0] <= b[1]) return; var a = x(b[0]), z = x(b[1]), l = Math.min(a, z), wd = Math.abs(a - z); sv(s, 'rect', { x: l, y: h - B + 28, width: wd, height: 24, fill: 'none', stroke: c.soft, 'stroke-width': 0.8 }); if (wd > b[2].length * 7.4) sv(s, 'text', { x: l + wd / 2, y: h - B + 45, fill: c.ink, 'text-anchor': 'middle' }, b[2]); });
    [10, 30, 60].forEach(function (p) { var d = A['d' + p].mm; if (!d) return; var edge = flip ? L : L; sv(s, 'path', { d: 'M' + edge + ' ' + y(p) + 'H' + x(d) + 'V' + (h - B), fill: 'none', stroke: c.mark, 'stroke-width': 1.2, 'stroke-dasharray': '5 4' }); });
    sv(s, 'polyline', { points: rows.map(function (r) { return x(r.mm).toFixed(1) + ',' + y(r.p).toFixed(1); }).join(' '), fill: 'none', stroke: c.line, 'stroke-width': 2.4 });
    rows.forEach(function (r) { var o = sv(s, 'circle', { cx: x(r.mm).toFixed(1), cy: y(r.p).toFixed(1), r: 4.2, fill: c.dot }); sv(o, 'title', {}, label(r) + ': ' + r.p.toFixed(1) + '% passing'); });
    [10, 30, 60].forEach(function (p) { var d = A['d' + p].mm; if (!d) return; var tx = x(d) + 6, t = 'D' + p, w2 = 30; if (tx + w2 > w - R) tx = x(d) - w2 - 4; sv(s, 'text', { x: tx, y: h - B - 8 - (small && p === 30 ? 17 : 0), fill: c.mark, 'font-weight': 'bold', stroke: c.bg, 'stroke-width': 3, 'paint-order': 'stroke' }, t); });
    return { s: s, w: w, h: h };
  }
  function chart(w, paper, at) {
    var c = colours(paper), h = Math.min(400, Math.round(w * 0.7) + 40), L = 40, R = 12, T = 34, B = 46, ml = Math.max(100, Math.ceil(at.ll / 20) * 20), mp = Math.max(60, Math.ceil(at.pi / 20) * 20 + (at.pi % 20 ? 0 : 20)), s = blank(w, h, c, 'Plasticity chart'), x = function (v) { return L + v / ml * (w - L - R); }, y = function (v) { return h - B - v / mp * (h - T - B); }, i, ln = function (a, b, d, e, o) { sv(s, 'line', { x1: x(a), y1: y(b), x2: x(d), y2: y(e), stroke: o.c, 'stroke-width': o.w, 'stroke-dasharray': o.d || 'none' }); };
    var step = ml > 160 ? 50 : 20, sp = mp > 100 ? 40 : 20; for (i = 0; i <= ml; i += step) { ln(i, 0, i, mp, { c: c.grid, w: 0.9 }); sv(s, 'text', { x: Math.min(x(i), w - 14), y: h - B + 18, fill: c.soft, 'text-anchor': 'middle' }, String(i)); } for (i = 0; i <= mp; i += sp) { ln(0, i, ml, i, { c: c.grid, w: 0.9 }); sv(s, 'text', { x: L - 6, y: y(i) + 5, fill: c.soft, 'text-anchor': 'end' }, String(i)); }
    sv(s, 'text', { x: L, y: 22, fill: c.ink, 'font-weight': 'bold' }, 'Plasticity chart'); sv(s, 'text', { x: (L + w) / 2, y: h - 8, fill: c.soft, 'text-anchor': 'middle' }, 'Across: liquid limit. Up: PI');
    var ea = Math.min(ml, 20 + mp / 0.73), eu = Math.min(ml, 8 + mp / 0.9); ln(4 / 0.73 + 20, 4, ea, aLine(ea), { c: c.line, w: 2 }); ln(7 / 0.9 + 8, 7, eu, uLine(eu), { c: c.soft, w: 1.3, d: '6 5' }); ln(50, 0, 50, Math.min(mp, uLine(50)), { c: c.soft, w: 1.3 }); ln(4, 4, 4 / 0.73 + 20, 4, { c: c.line, w: 1.3 }); ln(7, 7, 7 / 0.73 + 20, 7, { c: c.line, w: 1.3 });
    [['CL', 38, 19], ['CH', 66, 42], ['ML', 40, 5], ['MH', 72, 20]].forEach(function (t) { sv(s, 'text', { x: x(t[1]), y: y(t[2]) + 5, fill: c.ink, 'text-anchor': 'middle' }, t[0]); }); sv(s, 'text', { x: x(ea) - 4, y: y(aLine(ea)) + 58, fill: c.line, 'text-anchor': 'end' }, 'A-line'); sv(s, 'text', { x: x(eu) - 26, y: y(uLine(eu)) + 16, fill: c.soft, 'text-anchor': 'end' }, 'U-line');
    sv(s, 'circle', { cx: x(at.ll), cy: y(at.pi), r: 6.5, fill: c.mark, stroke: c.bg, 'stroke-width': 2 }); return { s: s, w: w, h: h };
  }
  function say(t, bad) { $('msg').appendChild(el('p', bad ? 'calc__msg' : 'bv__say', t)); }
  function stop(t) { now = null; ['fig', 'pc', 'sum', 'msg', 'tab'].forEach(function (k) { $(k).textContent = ''; }); say(t, true); $('save').hidden = true; }
  function atterberg() {
    var k = $('fines').value; if (k === 'np') return { np: true }; if (k === 'none') return null;
    var a = number($('ll').value), b = number($('pl').value); if (a.error || b.error) return { error: 'Type the liquid limit and the plastic limit as numbers, or choose "Not measured".' }; return limits(a.v, b.v);
  }
  function paint() { if (!now) return; $('fig').textContent = ''; $('fig').appendChild(curve(Math.max(250, $('fig').clientWidth), false).s); $('pc').textContent = ''; if (now.at && !now.at.np) $('pc').appendChild(chart(Math.min(520, Math.max(250, $('pc').clientWidth || $('fig').clientWidth)), false, now.at).s); }
  function dText(d) { return d.mm ? mm(d.mm) + ' mm' : d.finer ? 'finer than ' + mm(d.finer) + ' mm' : 'coarser than ' + mm(d.coarser) + ' mm'; }
  function run() {
    var mode = $('mode').value, lim = $('fines').value === 'lim', t = null, n; $('f-mass').hidden = mode !== 'mass'; $('f-lim').hidden = !lim;
    if (mode === 'mass' && $('total').value.trim()) { n = number($('total').value); if (n.error) return stop('Total dry mass: ' + n.error); t = n.v; }
    var d = read($('data').value, mode, $('plain').value, t); if (d.error) return stop(d.error); var at = atterberg(); if (at && at.error) return stop(at.error);
    var org = false; if (lim && $('dry').value.trim()) { n = number($('dry').value); if (n.error || !(n.v > 0)) return stop('The oven-dried liquid limit is not a number above zero.'); if (n.v > at.ll * 1.1) return stop('The oven-dried liquid limit is well above the normal one. Check the two numbers.'); org = n.v / at.ll < 0.75; }
    now = analyse(d, at, org); now.at = at; now.d = d; $('msg').textContent = ''; $('sum').textContent = ''; $('tab').textContent = ''; $('save').hidden = false; paint();
    var S = $('sum'), p, b;
    if (now.uscs) { p = el('p', 'calc__line'); b = el('b', '', now.uscs.symbol); p.appendChild(b); p.appendChild(document.createTextNode('  ' + now.uscs.name + ' (USCS)')); S.appendChild(p); }
    if (now.aashto && now.aashto.text) S.appendChild(el('p', '', 'AASHTO group: ' + now.aashto.text + '.'));
    S.appendChild(el('p', '', 'D10 ' + dText(now.d10) + '. D30 ' + dText(now.d30) + '. D50 ' + dText(now.d50) + '. D60 ' + dText(now.d60) + '.'));
    S.appendChild(el('p', '', now.cu != null && now.cc != null ? 'Cu = ' + now.cu.toFixed(2) + ', Cc = ' + now.cc.toFixed(2) + '.' : 'Cu and Cc cannot be calculated, because D10, D30 or D60 is outside your data. We do not extend the curve.'));
    if (now.gravel != null) S.appendChild(el('p', '', 'Gravel ' + now.gravel.toFixed(1) + '%, sand ' + now.sand.toFixed(1) + '%, silt and clay ' + now.fines.toFixed(1) + '%' + (now.guess ? ' (read from the curve, because a sieve is missing).' : '.')));
    if (now.uscs) { var u = el('ul'); now.uscs.why.forEach(function (w) { u.appendChild(el('li', '', w)); }); S.appendChild(u); if (now.uscs.need) say(now.uscs.need, true); if (now.near.length) say('Close to a limit: ' + now.near.join(', ') + '. Rounding or a repeat test could change the group.'); }
    if (now.stop) say(now.stop, true); if (now.aashto && now.aashto.need) say(now.aashto.need); now.notes.forEach(function (q) { say(q); });
    var tb = el('table', 'bv__table'), h = el('tr'); ['Sieve', 'mm'].concat(mode === 'mass' ? ['Retained, g', 'Passing, %'] : ['Passing, %']).forEach(function (q) { h.appendChild(el('th', '', q)); }); var th = el('thead'), bd = el('tbody'); th.appendChild(h); tb.appendChild(th);
    now.rows.forEach(function (r) { var tr = el('tr'); var c0 = el('td', '', r.name || ''); c0.style.whiteSpace = 'nowrap'; tr.appendChild(c0); tr.appendChild(el('td', '', String(+r.mm.toPrecision(4)))); if (mode === 'mass') tr.appendChild(el('td', '', String(r.mass))); tr.appendChild(el('td', '', r.p.toFixed(1))); bd.appendChild(tr); }); tb.appendChild(bd); var w = el('div', 'bv__scroll'); w.tabIndex = 0; w.setAttribute('role', 'region'); w.setAttribute('aria-label', 'Percent passing for each sieve'); w.appendChild(tb); $('tab').appendChild(w);
  }
  var EX = { mass: '3/4 in\t0\n3/8 in\t41.5\nNo. 4\t62.0\nNo. 10\t88.4\nNo. 20\t79.3\nNo. 40\t71.6\nNo. 60\t48.2\nNo. 100\t39.5\nNo. 200\t31.0\nPan\t38.5', pass: '3/4 in\t100\n3/8 in\t91.7\nNo. 4\t79.3\nNo. 10\t61.6\nNo. 20\t45.8\nNo. 40\t31.4\nNo. 60\t21.8\nNo. 100\t13.9\nNo. 200\t7.7' }, kept = { mass: EX.mass, pass: EX.pass };
  function later() { clearTimeout(timer); timer = setTimeout(run, 200); }
  box.addEventListener('input', function (e) { if (e.target.id === 'gs-mode') return; if (e.target.id === 'gs-data') { kept[$('mode').value] = $('data').value; $('next').hidden = false; } later(); });
  $('mode').addEventListener('change', function () { $('data').value = kept[this.value]; run(); });
  function save(blob, ext) { var a = document.createElement('a'), u = URL.createObjectURL(blob); a.href = u; a.download = ($('name').value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'grain-size-curve') + '.' + ext; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 5000); }
  function sheet() { clearTimeout(timer); run(); if (!now) return null; var r = curve(1000, true); r.s.setAttribute('width', r.w); r.s.setAttribute('height', r.h); r.t = new XMLSerializer().serializeToString(r.s); return r; }
  $('svg').addEventListener('click', function () { var r = sheet(); if (r) save(new Blob([r.t], { type: 'image/svg+xml' }), 'svg'); });
  $('png').addEventListener('click', function () { var r = sheet(); if (!r) return; var i = new Image(), u = URL.createObjectURL(new Blob([r.t], { type: 'image/svg+xml' })); i.onload = function () { var c = document.createElement('canvas'); c.width = r.w * 2; c.height = r.h * 2; c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); URL.revokeObjectURL(u); c.toBlob(function (b) { if (b) save(b, 'png'); }, 'image/png'); }; i.onerror = function () { URL.revokeObjectURL(u); say('The picture could not be made. Try "Save as SVG".', true); }; i.src = u; });
  $('csv').addEventListener('click', function () {
    clearTimeout(timer); run(); if (!now) return; var A = now, o = [['Sample', $('name').value.trim()], ['Sieve', 'Opening mm', 'Retained g', 'Passing %']]; A.rows.forEach(function (r) { o.push([r.name, +r.mm.toPrecision(5), r.mass == null ? '' : r.mass, +r.p.toFixed(2)]); }); if (A.d.pan != null) o.push(['Pan', '', A.d.pan, '']); o.push([]);
    [10, 30, 50, 60].forEach(function (p) { o.push(['D' + p + ' mm', A['d' + p].mm ? +A['d' + p].mm.toPrecision(4) : dText(A['d' + p])]); }); o.push(['Cu', A.cu == null ? '' : +A.cu.toFixed(2)], ['Cc', A.cc == null ? '' : +A.cc.toFixed(2)]); if (A.at) o.push(['Liquid limit', A.at.np ? 'nonplastic' : A.at.ll], ['Plasticity index', A.at.np ? 'nonplastic' : +A.at.pi.toFixed(1)]); if (A.uscs) o.push(['USCS', A.uscs.symbol, A.uscs.name]); if (A.aashto && A.aashto.text) o.push(['AASHTO', A.aashto.text]); o.push(['Calculated by interpolation on a log scale. To be checked by the responsible engineer or geologist.']);
    save(new Blob([csv(o)], { type: 'text/csv' }), 'csv');
  });
  var last = 0; window.addEventListener('resize', function () { var w = $('fig').clientWidth; if (w !== last) { last = w; paint(); } });
  kept[$('mode').value] = $('data').value.trim() ? $('data').value : EX[$('mode').value]; $('data').value = kept[$('mode').value]; run();
})(this);
