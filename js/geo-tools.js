/* GeoMind AI: small calculators used inside articles. Everything runs in the browser; nothing is sent. */
(function (root) {
  'use strict';
  var RAD = Math.PI / 180;

  // ---------- RQD ----------
  function rqdClass(v) {
    return v >= 90 ? 'Excellent' : v >= 75 ? 'Good' : v >= 50 ? 'Fair' : v >= 25 ? 'Poor' : 'Very poor';
  }
  // from, to in metres; pieces in centimetres, measured along the centreline
  function rqd(from, to, pieces) {
    var run = (to - from) * 100;
    if (!(run > 0)) return { error: 'The end of the run must be deeper than the start.' };
    if (!pieces.length) return { error: 'Type at least one piece length.' };
    if (pieces.some(function (p) { return !(p > 0); })) return { error: 'Every piece must be a number above zero, in centimetres.' };
    var sum = 0, all = 0, n = 0;
    pieces.forEach(function (p) { all += p; if (p >= 10) { sum += p; n += 1; } });
    var value = sum / run * 100;
    var out = { run: run, sum: sum, all: all, counted: n, left: pieces.length - n, rqd: value, cls: rqdClass(value) };
    if (all > run * 1.0001) out.warning = 'The pieces add up to more than the run. Check the depth blocks, or core left behind from the run before.';
    return out;
  }

  // ---------- minimum curvature ----------
  // stations: [{depth, azimuth, dip}], dip negative down, angles in degrees. Azimuth is grid azimuth.
  function desurvey(stations, collar) {
    var c = collar || { e: 0, n: 0, z: 0 };
    var rows = [{ depth: stations[0].depth, azimuth: stations[0].azimuth, dip: stations[0].dip, e: c.e, n: c.n, z: c.z, bend: 0 }];
    for (var i = 1; i < stations.length; i++) {
      var a = stations[i - 1], b = stations[i], d = b.depth - a.depth;
      var i1 = (90 + a.dip) * RAD, i2 = (90 + b.dip) * RAD, a1 = a.azimuth * RAD, a2 = b.azimuth * RAD;
      var cosb = Math.cos(i2 - i1) - Math.sin(i1) * Math.sin(i2) * (1 - Math.cos(a2 - a1));
      var beta = Math.acos(Math.max(-1, Math.min(1, cosb)));
      var rf = beta < 1e-9 ? 1 : 2 / beta * Math.tan(beta / 2);
      var p = rows[i - 1];
      rows.push({
        depth: b.depth, azimuth: b.azimuth, dip: b.dip,
        e: p.e + d / 2 * (Math.sin(i1) * Math.sin(a1) + Math.sin(i2) * Math.sin(a2)) * rf,
        n: p.n + d / 2 * (Math.sin(i1) * Math.cos(a1) + Math.sin(i2) * Math.cos(a2)) * rf,
        z: p.z - d / 2 * (Math.cos(i1) + Math.cos(i2)) * rf,
        bend: beta / RAD / d * 30
      });
    }
    return rows;
  }
  function parseSurvey(text, correction) {
    var out = [], bad = null;
    text.split(/\r?\n/).forEach(function (line, k) {
      if (!line.trim() || bad) return;
      var v = line.trim().split(/[\s,;]+/).map(Number);
      if (v.length < 3 || v.slice(0, 3).some(isNaN)) { if (k === 0) return; bad = 'Line ' + (k + 1) + ' is not three numbers.'; return; }
      if (v[2] > 90 || v[2] < -90) { bad = 'Line ' + (k + 1) + ': dip must lie between -90 and 90.'; return; }
      if (out.length && v[0] <= out[out.length - 1].depth) { bad = 'Line ' + (k + 1) + ': depths must increase.'; return; }
      out.push({ depth: v[0], azimuth: ((v[1] + correction) % 360 + 360) % 360, dip: v[2] });
    });
    if (bad) return { error: bad };
    if (!out.length) return { error: 'Type at least two lines: depth, azimuth, dip.' };
    if (out[0].depth > 0) out.unshift({ depth: 0, azimuth: out[0].azimuth, dip: out[0].dip });
    if (out.length < 2) return { error: 'Type at least two lines: depth, azimuth, dip.' };
    return { stations: out };
  }

  // ---------- directions (east, north, up) ----------
  function axis(az, dip) { var t = az * RAD, d = dip * RAD; return [Math.cos(d) * Math.sin(t), Math.cos(d) * Math.cos(t), Math.sin(d)]; }
  function pole(dip, dir) { var d = dip * RAD, t = dir * RAD; return [Math.sin(d) * Math.sin(t), Math.sin(d) * Math.cos(t), Math.cos(d)]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }

  // ---------- oriented core ----------
  // dip negative down. alpha: angle to the core axis. beta: clockwise looking down the hole, from the
  // reference line to the end of the ellipse furthest down the hole (end = 'down') or nearest the collar ('up').
  function orient(az, dip, alpha, beta, line, end) {
    var t = az * RAD, p = -dip * RAD, a = alpha * RAD;
    var b = (beta + (line === 'top' ? 180 : 0) + (end === 'up' ? 180 : 0)) * RAD;
    var ax = axis(az, dip);
    var low = [-Math.sin(p) * Math.sin(t), -Math.sin(p) * Math.cos(t), -Math.cos(p)], left = [-Math.cos(t), Math.sin(t), 0];
    var n = ax.map(function (v, i) { return Math.sin(a) * v - Math.cos(a) * (Math.cos(b) * low[i] + Math.sin(b) * left[i]); });
    if (n[2] < 0) n = n.map(function (v) { return -v; });
    var d = Math.acos(Math.min(1, n[2])) / RAD, dir = (Math.atan2(n[0], n[1]) / RAD + 360) % 360;
    return { dip: d, dir: dir, strike: (dir + 270) % 360 };
  }

  // ---------- drill intercepts ----------
  function parseSamples(text) {
    var out = [], bad = null, gaps = 0;
    text.split(/\r?\n/).forEach(function (line, k) {
      if (!line.trim() || bad) return;
      var v = line.trim().split(/[\s,;]+/).map(Number);
      if (v.length < 3 || v.slice(0, 3).some(isNaN)) { if (k === 0) return; bad = 'Line ' + (k + 1) + ' is not three numbers.'; return; }
      if (!(v[1] > v[0])) { bad = 'Line ' + (k + 1) + ': "to" must be deeper than "from".'; return; }
      if (v[2] < 0) { bad = 'Line ' + (k + 1) + ': the grade is negative. Decide what a result below detection is worth, then type that number.'; return; }
      out.push({ from: v[0], to: v[1], g: v[2] });
    });
    if (bad) return { error: bad };
    if (!out.length) return { error: 'Type at least one line: from, to, grade.' };
    out.sort(function (a, b) { return a.from - b.from; });
    var full = [out[0]];
    for (var i = 1; i < out.length; i++) {
      var last = full[full.length - 1];
      if (out[i].from < last.to - 1e-6) return { error: 'Samples overlap at ' + out[i].from + ' m. Fix that first, or the same metres count twice.' };
      if (out[i].from > last.to + 1e-6) { full.push({ from: last.to, to: out[i].from, g: 0, gap: true }); gaps += out[i].from - last.to; }
      full.push(out[i]);
    }
    return { samples: full, gaps: gaps };
  }
  function average(list, cap) {
    var m = 0, len = 0;
    list.forEach(function (s) { var l = s.to - s.from; len += l; m += l * (cap > 0 ? Math.min(s.g, cap) : s.g); });
    return { len: len, metal: m, g: m / len };
  }
  // A result starts and ends in a sample at or above the cut-off. Two such stretches are joined when the waste
  // between them is no longer than maxWaste and the joined average (after any top cut) still meets the cut-off.
  function intercepts(samples, o) {
    var runs = [], i, cut = o.cut;
    for (i = 0; i < samples.length; i++) {
      if (samples[i].gap || samples[i].g < cut) continue;
      var r = runs[runs.length - 1];
      if (r && r.b === i - 1) r.b = i; else runs.push({ a: i, b: i });
    }
    for (i = 0; i < runs.length - 1;) {
      var waste = average(samples.slice(runs[i].b + 1, runs[i + 1].a)).len;
      var both = average(samples.slice(runs[i].a, runs[i + 1].b + 1), o.cap);
      if (waste <= o.maxWaste + 1e-9 && both.g >= cut) { runs[i].b = runs[i + 1].b; runs.splice(i + 1, 1); if (i > 0) i--; } else i++;
    }
    return runs.map(function (r) {
      var list = samples.slice(r.a, r.b + 1), raw = average(list), capped = average(list, o.cap), inc = [], top = 0;
      list.forEach(function (s, k) {
        top = Math.max(top, (s.to - s.from) * s.g);
        if (!(o.high > 0) || s.gap || s.g < o.high) return;
        var q = inc[inc.length - 1];
        if (q && q.k === k - 1) { q.list.push(s); q.k = k; } else inc.push({ k: k, list: [s] });
      });
      return {
        from: list[0].from, to: list[list.length - 1].to, len: raw.len, g: raw.g, capped: capped.g,
        waste: average(list.filter(function (s) { return s.gap || s.g < cut; }).concat([{ from: 0, to: 0, g: 0 }])).len,
        share: raw.metal ? top / raw.metal : 0, single: list.length === 1,
        including: inc.filter(function (q) { return q.list.length < list.length; }).map(function (q) { var v = average(q.list); return { from: q.list[0].from, len: v.len, g: v.g }; })
      };
    }).filter(function (r) { return r.len >= (o.minLen || 0) - 1e-9; });
  }
  // Share of the downhole length that is true width: the sine of the angle between hole and zone.
  function trueFactor(az, dip, zoneDip, zoneDir) { return Math.abs(dot(axis(az, dip), pole(zoneDip, zoneDir))); }

  if (typeof module !== 'undefined' && module.exports) { module.exports = { rqd: rqd, desurvey: desurvey, parseSurvey: parseSurvey, orient: orient, axis: axis, pole: pole, parseSamples: parseSamples, intercepts: intercepts, trueFactor: trueFactor }; return; }

  // ---------- page wiring ----------
  function num(id) { return parseFloat(String(document.getElementById(id).value).replace(',', '.')); }
  function esc(s) { var d = document.createElement('div'); d.textContent = s; return d.innerHTML; }

  var rq = document.getElementById('rqd-calc');
  if (rq) {
    var rqRun = function () {
      var pieces = document.getElementById('rqd-pieces').value.trim().split(/[\s,;]+/).filter(Boolean).map(Number);
      var r = rqd(num('rqd-from'), num('rqd-to'), pieces), box = document.getElementById('rqd-out');
      if (r.error) { box.innerHTML = '<p class="calc__msg">' + esc(r.error) + '</p>'; return; }
      box.innerHTML = '<p class="calc__big"><b>' + r.rqd.toFixed(0) + '%</b> <span>' + r.cls + '</span></p>' +
        '<p>' + r.sum.toFixed(1) + ' cm of counted core in a run of ' + r.run.toFixed(0) + ' cm. ' + r.counted + ' piece' + (r.counted === 1 ? '' : 's') + ' counted, ' + r.left + ' left out.</p>' +
        '<p>All pieces typed add up to ' + (r.all / r.run * 100).toFixed(0) + '% of the run.</p>' +
        (r.warning ? '<p class="calc__msg">' + esc(r.warning) + '</p>' : '');
    };
    rq.addEventListener('input', rqRun); rqRun();
  }

  var sv = document.getElementById('survey-calc');
  if (sv) {
    var svRun = function () {
      var box = document.getElementById('sv-out');
      var corr = num('sv-corr') || 0, flag = num('sv-flag');
      var p = parseSurvey(document.getElementById('sv-data').value, corr);
      if (p.error) { box.innerHTML = '<p class="calc__msg">' + esc(p.error) + '</p>'; return; }
      var col = { e: num('sv-e') || 0, n: num('sv-n') || 0, z: num('sv-z') || 0 };
      var rows = desurvey(p.stations, col), first = p.stations[0], last = rows[rows.length - 1];
      var straight = desurvey([first, { depth: last.depth, azimuth: first.azimuth, dip: first.dip }], col)[1];
      var miss = Math.sqrt(Math.pow(last.e - straight.e, 2) + Math.pow(last.n - straight.n, 2) + Math.pow(last.z - straight.z, 2));
      var html = '<div class="table-wrap"><table class="table table--fit table--article calc__table"><thead><tr><th>Depth</th><th>East</th><th>North</th><th>Elevation</th><th>Bend /30 m</th></tr></thead><tbody>';
      rows.forEach(function (r) {
        var hot = flag > 0 && r.bend > flag;
        html += '<tr><td class="num">' + r.depth + '</td><td class="num">' + r.e.toFixed(2) + '</td><td class="num">' + r.n.toFixed(2) + '</td><td class="num">' + r.z.toFixed(2) + '</td><td class="num"' + (hot ? ' style="color:var(--coral)"' : '') + '>' + r.bend.toFixed(2) + (hot ? ' check' : '') + '</td></tr>';
      });
      html += '</tbody></table></div><p>The end of the hole lies <b>' + miss.toFixed(1) + ' m</b> from where a straight hole would end.</p>' + section(rows, straight, first);
      box.innerHTML = html;
    };
    // Section along the first azimuth: surveyed path against a straight line.
    var section = function (rows, straight, first) {
      var a = first.azimuth * RAD, o = rows[0];
      var f = function (r) { return [(r.e - o.e) * Math.sin(a) + (r.n - o.n) * Math.cos(a), o.z - r.z]; };
      var pts = rows.map(f), s = f(straight), all = pts.concat([s, [0, 0]]);
      var x0 = Math.min.apply(null, all.map(function (q) { return q[0]; })), x1 = Math.max.apply(null, all.map(function (q) { return q[0]; }));
      var y0 = Math.min.apply(null, all.map(function (q) { return q[1]; })), y1 = Math.max.apply(null, all.map(function (q) { return q[1]; }));
      var k = Math.min(300 / Math.max(x1 - x0, 1), 230 / Math.max(y1 - y0, 1));
      var P = function (q) { return (30 + (q[0] - x0) * k).toFixed(1) + ',' + (30 + (q[1] - y0) * k).toFixed(1); };
      return '<figure class="calc__fig"><svg viewBox="0 0 360 290" role="img" aria-label="Section along the first azimuth: the surveyed path and a straight hole">' +
        '<line x1="10" x2="350" y1="' + (30 - y0 * k).toFixed(1) + '" y2="' + (30 - y0 * k).toFixed(1) + '" stroke="#81909a" stroke-width="1"/>' +
        '<polyline points="' + P([0, 0]) + ' ' + P(s) + '" fill="none" stroke="#81909a" stroke-width="1.5" stroke-dasharray="5 5"/>' +
        '<polyline points="' + pts.map(P).join(' ') + '" fill="none" stroke="#f4dea5" stroke-width="2.5"/>' +
        pts.map(function (q) { var c = P(q).split(','); return '<circle cx="' + c[0] + '" cy="' + c[1] + '" r="3.4" fill="#7cc4a3"/>'; }).join('') +
        '</svg><figcaption>Section along the first azimuth. Gold: the surveyed path. Dashed: a straight hole from the collar.</figcaption></figure>';
    };
    sv.addEventListener('input', svRun); svRun();
  }

  var ic = document.getElementById('intercept-calc');
  if (ic) {
    var icRun = function () {
      var box = document.getElementById('ic-out'), p = parseSamples(document.getElementById('ic-data').value);
      if (p.error) { box.innerHTML = '<p class="calc__msg">' + esc(p.error) + '</p>'; return; }
      var o = { cut: num('ic-cut'), maxWaste: num('ic-waste') || 0, minLen: num('ic-min') || 0, cap: num('ic-cap') || 0, high: num('ic-high') || 0 };
      if (!(o.cut > 0)) { box.innerHTML = '<p class="calc__msg">Type a cut-off grade above zero.</p>'; return; }
      var unit = document.getElementById('ic-unit').value;
      var ang = ['ic-az', 'ic-dip', 'ic-zdip', 'ic-zdir'].map(num), known = ang.every(function (v) { return !isNaN(v); });
      var f = known ? trueFactor(ang[0], ang[1], ang[2], ang[3]) : 0, res = intercepts(p.samples, o), d = function (v) { return +v.toFixed(2); };
      if (!res.length) { box.innerHTML = '<p>Nothing in this list meets the rules.</p>'; return; }
      box.innerHTML = res.map(function (r) {
        var h = '<div class="calc__res"><p class="calc__line"><b>' + d(r.len) + ' m at ' + r.g.toFixed(2) + ' ' + esc(unit) + '</b> from ' + d(r.from) + ' m' +
          r.including.map(function (q) { return ', including ' + d(q.len) + ' m at ' + q.g.toFixed(2) + ' ' + esc(unit) + ' from ' + d(q.from) + ' m'; }).join('') + '</p><p>';
        if (o.cap > 0 && r.capped < r.g - 0.005) h += 'With the top cut: ' + r.capped.toFixed(2) + ' ' + esc(unit) + '. ';
        h += (known ? 'True width about ' + d(r.len * f) + ' m (' + (f * 100).toFixed(0) + '% of the downhole length). ' : 'Downhole length, true width not worked out. ');
        h += 'Waste inside: ' + d(r.waste) + ' m.</p>';
        if (!r.single && r.share > 0.5) h += '<p class="calc__msg">One sample holds ' + (r.share * 100).toFixed(0) + '% of the metal. Say so, or show it on its own line.</p>';
        return h + '</div>';
      }).join('') + (p.gaps > 0 ? '<p class="calc__msg">' + d(p.gaps) + ' m between samples has no result. It is counted as waste with a grade of zero.</p>' : '');
    };
    ic.addEventListener('input', icRun); icRun();
  }

  var ab = document.getElementById('ab-calc');
  if (ab) {
    var abRun = function () {
      var box = document.getElementById('ab-out'), az = num('ab-az'), dip = num('ab-dip'), bad = '', rows = '';
      var line = document.getElementById('ab-line').value, end = document.getElementById('ab-end').value;
      if (isNaN(az) || isNaN(dip) || dip > 90 || dip < -90) bad = 'Type the azimuth and dip of the hole. Dip lies between -90 and 90.';
      document.getElementById('ab-data').value.split(/\r?\n/).forEach(function (l, k) {
        if (!l.trim() || bad) return;
        var v = l.trim().split(/[\s,;]+/).map(Number);
        if (v.length < 3 || v.slice(0, 3).some(isNaN)) { if (k > 0) bad = 'Line ' + (k + 1) + ' is not three numbers.'; return; }
        if (v[1] < 0 || v[1] > 90) { bad = 'Line ' + (k + 1) + ': alpha lies between 0 and 90.'; return; }
        if (v[2] < 0 || v[2] > 360) { bad = 'Line ' + (k + 1) + ': beta lies between 0 and 360.'; return; }
        var r = orient(az, dip, v[1], v[2], line, end), flat = r.dip < 0.5, deg = function (x) { return ('00' + Math.round(x) % 360).slice(-3); };
        rows += '<tr><td class="num">' + v[0] + '</td><td class="num">' + v[1] + '</td><td class="num">' + v[2] + '</td><td class="num"><b>' + Math.round(r.dip) + '</b></td><td class="num"><b>' + (flat ? 'flat' : deg(r.dir)) + '</b></td><td class="num">' + (flat ? 'flat' : deg(r.strike)) + '</td></tr>';
      });
      box.innerHTML = bad ? '<p class="calc__msg">' + esc(bad) + '</p>' : !rows ? '<p>Type at least one line: depth, alpha, beta.</p>' :
        '<div class="table-wrap"><table class="table table--fit table--article calc__table"><thead><tr><th>Depth</th><th>Alpha</th><th>Beta</th><th>Dip</th><th>Dip dir.</th><th>Strike</th></tr></thead><tbody>' + rows + '</tbody></table></div><p>Strike follows the right-hand rule: the dip is to the right of the strike.</p>';
    };
    ab.addEventListener('input', abRun); ab.addEventListener('change', abRun); abRun();
  }
})(this);
