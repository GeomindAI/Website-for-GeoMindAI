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

  if (typeof module !== 'undefined' && module.exports) { module.exports = { rqd: rqd, desurvey: desurvey, parseSurvey: parseSurvey }; return; }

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
})(this);
