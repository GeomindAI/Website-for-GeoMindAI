/* GeoMind AI: mine grid to UTM, and UTM / MTM / latitude and longitude. Everything runs in the browser; nothing is sent. */
(function (root) {
  'use strict';
  var RAD = Math.PI / 180, FT = 0.3048;

  // ---------- reading a pasted table ----------
  function split(line, d) {
    if (d === ' ') return line.trim().split(/\s+/);
    var out = [], c = '', q = false;
    for (var i = 0; i < line.length; i++) {
      var ch = line[i];
      if (q) { if (ch === '"' && line[i + 1] === '"') { c += '"'; i++; } else if (ch === '"') q = false; else c += ch; }
      else if (ch === '"' && !c.trim()) { q = true; c = ''; }
      else if (ch === d) { out.push(c.trim()); c = ''; } else c += ch;
    }
    out.push(c.trim()); return out;
  }
  function table(text) {
    var lines = String(text).replace(/^\uFEFF/, '').split(/\r\n|\r|\n/), full = lines.filter(function (l) { return l.trim() && l.trim()[0] !== '#'; });
    var has = function (d) { return full.filter(function (l) { return l.indexOf(d) >= 0; }).length > full.length / 2; }, d = has('\t') ? '\t' : has(';') ? ';' : has(',') ? ',' : ' ', rows = [];
    lines.forEach(function (l, i) {
      if (!l.trim() || !/[^\s,;"]/.test(l)) return;
      var off = l.trim()[0] === '#'; if (off) l = l.trim().replace(/^#+\s*/, '');
      if (l.trim()) rows.push({ line: i + 1, c: split(l, d), off: off });
    });
    return { d: d, rows: rows };
  }
  // A number as people paste it: 5369100.25, 5,369,100.25, 5 369 100,25, 475600 mE. NaN when it is not one.
  function number(s) {
    var t = String(s).replace(/[\u2212\u2013]/g, '-').replace(/(\d)[\s\u00a0\u202f](?=\d{3}(\D|$))/g, '$1').trim().replace(/\s*(m|mE|mN)$/, '');
    if (/^[-+]?[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, ''); else if (/^[-+]?\d+,\d+$/.test(t)) t = t.replace(',', '.');
    return /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(t) ? +t : NaN;
  }
  // A mine grid number: also 10+00E (ten stations of 100), 2+50 S, L12+00W, 1+250 (kilometres and metres), 850W. West and south are negative.
  function station(s) {
    var v = number(s); if (!isNaN(v)) return v;
    var m = /^([-+]?)L?\s*(\d+(?:[.,]\d+)?)(?:\s*\+\s*(\d{2,3})([.,]\d+)?)?\s*([NSEWO]?)$/i.exec(String(s).trim()); if (!m || (m[3] && /[.,]/.test(m[2]))) return NaN;
    if (m[1] === '-' && /[SWO]/i.test(m[5])) return NaN;   // -850W: a doubled sign or a double negative, so it is not guessed
    v = m[3] ? +m[2] * (m[3].length === 2 ? 100 : 1000) + +m[3] + (m[4] ? +m[4].replace(',', '.') : 0) : +m[2].replace(',', '.');
    return (m[1] === '-') !== /[SWO]/i.test(m[5]) ? -v : v;
  }
  // An angle: 48.4750, -79.1, 48 28 30 N, 79d05'30.5"W, 79-05-30. kind is 'lat' or 'lon'. Returns { v } or { e: reason }.
  function angle(s, kind) {
    var t = String(s).toUpperCase().replace(/[\u2212\u2013]/g, '-').replace(/(\d),(\d)/g, '$1.$2').trim(), L = t.match(/[NSEWO]/g) || [], what = kind === 'lat' ? 'latitude' : 'longitude';
    if (!t) return { e: 'the ' + what + ' is empty' };
    if (L.length > 1) return { e: 'the ' + what + ' cannot be read' };
    if (L[0] && (kind === 'lat') !== /[NS]/.test(L[0])) return { e: 'the ' + what + ' ends in ' + L[0] + ', so the columns are probably swapped' };
    var neg = /^[NSEWO]?\s*-/.test(t), b = t.replace(/[NSEWO]/, '').trim().replace(/^[-+]\s*/, '').replace(/-/g, ' ').replace(/[\u00b0\u00ba:'"\u2032\u2033\u2019\u201d]|(\d)D/g, '$1 ').trim();
    if (!/^\d+(\.\d+)?(\s+\d+(\.\d+)?){0,2}$/.test(b)) return { e: 'the ' + what + ' cannot be read' };
    var p = b.split(/\s+/); if (p.slice(0, -1).some(function (q) { return q.indexOf('.') >= 0; }) || p.slice(1).some(function (q) { return +q >= 60; })) return { e: 'the ' + what + ' has minutes or seconds that are not possible' };
    if (neg && /[NE]/.test(L[0] || '')) return { e: 'the ' + what + ' has a minus sign and the letter ' + L[0] };
    var v = +p[0] + (+p[1] || 0) / 60 + (+p[2] || 0) / 3600; if (neg || /[SWO]/.test(L[0] || '')) v = -v;
    if (Math.abs(v) > (kind === 'lat' ? 90 : 180)) return { e: 'the ' + what + ' is larger than ' + (kind === 'lat' ? 90 : 180) + (kind === 'lat' && Math.abs(v) <= 180 ? ', so the columns are probably swapped' : '') };
    return { v: v };
  }
  var NAMES = {
    e: function (w, s) { return /east/.test(s) || w.some(function (q) { return /^(e|x|est|(utm|mtm|mine|grid|local)[ex]|xutm|[xe]coord|coord[xe])$/.test(q); }); },
    n: function (w, s) { return /north/.test(s) || w.some(function (q) { return /^(n|y|nord|(utm|mtm|mine|grid|local)[ny]|yutm|[yn]coord|coord[yn])$/.test(q); }); },
    lat: function (w) { return w.some(function (q) { return /^lat/.test(q); }); },
    lon: function (w) { return w.some(function (q) { return /^(lon|lng)/.test(q); }); },
    zone: function (w) { return w.some(function (q) { return /^(utm|mtm)?(zone|fuseau)$/.test(q); }); },
    az: function (w) { return w.some(function (q) { return /^(az|azi|azim|azimut|azimuth|bearing)$/.test(q); }); },
    id: function (w) { return w.some(function (q) { return /^(hole|holeid|id|bhid|dhid|ddh|name|collar|sondage|trou|point|site|station|sample|well|borehole)$/.test(q); }); }
  };
  // Finds the columns. pair is ['e','n'] or ['lat','lon']; swap: without headings, the second of the pair comes first.
  function columns(t, pair, read, swap) {
    var first = t.rows[0], col = { id: -1, a: -1, b: -1, zone: -1, az: -1 }, head = null, notes = [];
    if (!first) return { error: 'Paste at least one line.' };
    if (first.c.length > 1 && first.c.every(function (c) { return isNaN(read(c)); })) {
      head = first.c; t.rows = t.rows.slice(1); if (!t.rows.length) return { error: 'There is only a heading line.' };
      var ws = head.map(function (h) { return h.toLowerCase().replace(/[^a-z\u00e0-\u00ff]+/g, ' ').trim().split(' '); }), find = function (k) { for (var i = 0; i < ws.length; i++) if (NAMES[k](ws[i], ws[i].join(''))) return i; return -1; };
      col.a = find(pair[0]); col.b = find(pair[1]); col.zone = find('zone'); col.az = find('az'); col.id = find('id');
      if (col.a < 0 || col.b < 0 || col.a === col.b) { if (col.a >= 0 || col.b >= 0 || head.some(function (h) { return /east|north|lat|lon/i.test(h); })) return { error: 'The heading line does not name both columns. Call them ' + (pair[0] === 'e' ? 'east and north.' : 'lat and long.') }; notes.push('Line ' + first.line + ' has no numbers, so it was read as headings, but no coordinate heading was recognised. The order of the columns was used.'); col.a = col.b = -1; }
      if (col.id < 0) for (var i = 0; i < head.length && col.id < 0; i++) if ([col.a, col.b, col.zone, col.az].indexOf(i) < 0 && col.a !== 0 && col.b !== 0) col.id = i;
    }
    if (col.a < 0) {
      var wide = Math.max.apply(null, t.rows.map(function (r) { return r.c.length; })), at = wide > 2 ? 1 : 0;
      if (at && !head && pair[0] === 'lat' && t.rows.every(function (r) { return /^[-+]?\d+[.,]\d+$/.test(r.c[0]) && Math.abs(number(r.c[0])) <= 90; })) at = 0;   // 48.51, -81.02, 310: no name in front
      col.a = at + (swap ? 1 : 0); col.b = at + (swap ? 0 : 1); col.id = at ? 0 : -1;
    }
    var nm = function (i) { return head ? '"' + head[i] + '"' : 'column ' + (i + 1); };
    return { head: head, col: col, notes: notes, wide: Math.max.apply(null, t.rows.map(function (r) { return r.c.length; }).concat(head ? head.length : 0)),
      says: (col.id >= 0 ? 'name from ' + nm(col.id) + ', ' : '') + (pair[0] === 'e' ? 'east' : 'latitude') + ' from ' + nm(col.a) + ', ' + (pair[0] === 'e' ? 'north' : 'longitude') + ' from ' + nm(col.b) };
  }
  // Text that a spreadsheet would run as a formula gets an apostrophe. Plain numbers, with a minus too, stay numbers.
  function cell(v) { var s = String(v == null ? '' : v); if (/^\s*[=+\-@\t\r]/.test(s) && !/^\s*[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?\s*$/i.test(s)) s = "'" + s; return /[",\r\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
  function csv(rows) { return '\uFEFF' + rows.map(function (r) { return r.map(cell).join(','); }).join('\r\n') + '\r\n'; }

  // ---------- transverse Mercator ----------
  // Krueger's series to the sixth order, coefficients from C. F. F. Karney, Transverse Mercator with an accuracy of a few nanometers (2011), eq. 14, 35 and 36.
  function tm(a, rf) {
    var f = 1 / rf, n = f / (2 - f), n2 = n * n, n3 = n2 * n, n4 = n3 * n, n5 = n4 * n, n6 = n5 * n, ec = Math.sqrt(f * (2 - f)), A = a / (1 + n) * (1 + n2 / 4 + n4 / 64 + n6 / 256);
    var al = [n / 2 - 2 * n2 / 3 + 5 * n3 / 16 + 41 * n4 / 180 - 127 * n5 / 288 + 7891 * n6 / 37800, 13 * n2 / 48 - 3 * n3 / 5 + 557 * n4 / 1440 + 281 * n5 / 630 - 1983433 * n6 / 1935360, 61 * n3 / 240 - 103 * n4 / 140 + 15061 * n5 / 26880 + 167603 * n6 / 181440, 49561 * n4 / 161280 - 179 * n5 / 168 + 6601661 * n6 / 7257600, 34729 * n5 / 80640 - 3418889 * n6 / 1995840, 212378941 * n6 / 319334400];
    var be = [n / 2 - 2 * n2 / 3 + 37 * n3 / 96 - n4 / 360 - 81 * n5 / 512 + 96199 * n6 / 604800, n2 / 48 + n3 / 15 - 437 * n4 / 1440 + 46 * n5 / 105 - 1118711 * n6 / 3870720, 17 * n3 / 480 - 37 * n4 / 840 - 209 * n5 / 4480 + 5569 * n6 / 90720, 4397 * n4 / 161280 - 11 * n5 / 504 - 830251 * n6 / 7257600, 4583 * n5 / 161280 - 108847 * n6 / 3991680, 20648693 * n6 / 638668800];
    var conf = function (t) { var s = Math.sinh(ec * Math.atanh(ec * t / Math.sqrt(1 + t * t))); return t * Math.sqrt(1 + s * s) - s * Math.sqrt(1 + t * t); };
    return {
      // p: { lon0, k0, fe, fn }. conv: true north to grid north, in degrees, so grid azimuth = true azimuth - conv.
      fwd: function (lat, lon, p) {
        var dl = ((lon - p.lon0 + 540) % 360 + 360) % 360 - 180, l = dl * RAD, t = Math.tan(lat * RAD), tp = conf(t), c = Math.cos(l), xi = Math.atan2(tp, c), et = Math.asinh(Math.sin(l) / Math.sqrt(tp * tp + c * c)), x = xi, y = et, P = 1, Q = 0;
        for (var j = 0; j < 6; j++) { var k = 2 * (j + 1); x += al[j] * Math.sin(k * xi) * Math.cosh(k * et); y += al[j] * Math.cos(k * xi) * Math.sinh(k * et); P += k * al[j] * Math.cos(k * xi) * Math.cosh(k * et); Q += k * al[j] * Math.sin(k * xi) * Math.sinh(k * et); }
        var sp = Math.sin(lat * RAD);
        return { e: p.fe + p.k0 * A * y, n: p.fn + p.k0 * A * x, conv: (Math.atan2(tp * Math.sin(l), c * Math.sqrt(1 + tp * tp)) + Math.atan2(Q, P)) / RAD, k: p.k0 * A / a * Math.sqrt(P * P + Q * Q) * Math.sqrt(1 + t * t) * Math.sqrt(1 - ec * ec * sp * sp) / Math.sqrt(tp * tp + c * c) };
      },
      inv: function (e, n, p) {
        var x = (n - p.fn) / (p.k0 * A), y = (e - p.fe) / (p.k0 * A), xi = x, et = y;
        for (var j = 0; j < 6; j++) { var k = 2 * (j + 1); xi -= be[j] * Math.sin(k * x) * Math.cosh(k * y); et -= be[j] * Math.cos(k * x) * Math.sinh(k * y); }
        var sh = Math.sinh(et), c = Math.cos(xi), tp = Math.sin(xi) / Math.sqrt(sh * sh + c * c), t = tp / (1 - ec * ec);
        for (var i = 0; i < 8; i++) { var q = conf(t), d = (tp - q) / Math.sqrt(1 + q * q) * (1 + (1 - ec * ec) * t * t) / ((1 - ec * ec) * Math.sqrt(1 + t * t)); t += d; if (Math.abs(d) < 1e-15 * (1 + Math.abs(t))) break; }
        var lon = p.lon0 + Math.atan2(sh, c) / RAD; return { lat: Math.atan(t) / RAD, lon: ((lon + 540) % 360 + 360) % 360 - 180 };
      }
    };
  }
  var GRS80 = tm(6378137, 298.257222101), WGS84 = tm(6378137, 298.257223563);
  // Ontario Regulation 1028, schedule 1, for zones 8 to 17; EPSG 32183 to 32197 for all of them. Degrees, west negative.
  var MTM = { 3: -58.5, 4: -61.5, 5: -64.5, 6: -67.5, 7: -70.5, 8: -73.5, 9: -76.5, 10: -79.5, 11: -82.5, 12: -81, 13: -84, 14: -87, 15: -90, 16: -93, 17: -96 };
  function proj(sys, zone, south) { return sys === 'mtm' ? { lon0: MTM[zone], k0: 0.9999, fe: 304800, fn: 0 } : { lon0: 6 * zone - 183, k0: 0.9996, fe: 500000, fn: south ? 1e7 : 0 }; }
  function utmZone(lat, lon) {
    var l = ((lon + 180) % 360 + 360) % 360 - 180, z = Math.floor((l + 180) / 6) + 1;
    if (lat >= 56 && lat < 64 && l >= 3 && l < 12) return 32;                                         // the two exceptions of the UTM grid: Norway and Svalbard
    if (lat >= 72 && lat < 84 && l >= 0 && l < 42) return l < 9 ? 31 : l < 21 ? 33 : l < 33 ? 35 : 37;
    return z;
  }
  // The MTM zone of a place in Quebec or Ontario, or 0. The step between zones 10, 11 and 12, 13 is section 3(5) of the Ontario regulation.
  function mtmZone(lat, lon) {
    if (lon >= -57 || lon < -97.5 || lat < 41 || lat > 63) return 0;
    if (lon >= -78) return Math.floor((-57 - lon - 1e-12) / 3) + 3;
    if (lat < 46) return lon >= -81 ? 10 : lon >= -84 ? 11 : 0;
    if (lon >= (lat < 47 ? -80.25 : -79.5)) return 10;
    return lon >= -82.5 ? 12 : Math.floor((-82.5 - lon - 1e-12) / 3) + 13;
  }
  function away(a, b) { var s = Math.sin((a.lat - b.lat) * RAD / 2), t = Math.sin((a.lon - b.lon) * RAD / 2); return 12742 * Math.asin(Math.min(1, Math.sqrt(s * s + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * t * t))); }
  function middle(a) { var s = a.slice().sort(function (p, q) { return p - q; }), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; }
  function usual(a) { var c = {}, best = a[0]; a.forEach(function (v) { c[v] = (c[v] || 0) + 1; if (c[v] > c[best]) best = v; }); return best; }

  // Why a pair of numbers cannot be used as it stands, or ''.
  function refuse(sys, e, n) {
    var top = sys === 'mtm' ? 610000 : 1000000;
    if (e > 1000000 && n >= 0 && n < 1000000) return 'east and north look swapped';
    if (e >= 7e6 && e < 61e6 && n < 1e7 && e % 1e6 > 1e5 && e % 1e6 < 9e5 && sys === 'utm') return 'the zone number seems to stand in front of the easting: take it off';
    if (sys === 'mtm' && [4.5e6, 5.5e6, 14.5e6, 15.5e6, 24.5e6, 25.5e6].some(function (f) { return Math.abs(e - f) < 3e5; }) && n < 1e7) return 'this looks like the MTM grid of Nova Scotia, which this page does not have';
    if (n > 1e7) return 'the northing is too large for metres. The numbers may be in feet';
    if (Math.abs(e) < 100000 && Math.abs(n) < 1000000) return 'these are not ' + sys.toUpperCase() + ' numbers. They may be a mine grid, or digits were left out';
    if (e < 0 || e > top) return 'an easting of ' + e + ' does not exist in ' + sys.toUpperCase();
    if (n < 0) return 'the northing is negative';
    return '';
  }
  function zoneCell(s, sys) {
    var m = /^(?:utm|mtm|zone|fuseau|z|\s)*(\d{1,2})\s*([a-z]?)$/i.exec(String(s || '').trim()); if (!m) return null;
    var z = +m[1], l = m[2].toUpperCase(); if (sys === 'mtm' ? !MTM[z] : z < 1 || z > 60) return null;
    return { zone: z, letter: l, south: sys !== 'utm' || !l || l === 'S' ? null : l < 'N' };   // N is north both as a hemisphere and as a band. S is south as a hemisphere and 32 to 40 degrees north as a band
  }
  function crs(sys, zone, south, datum) {
    var d = datum === 'wgs84' ? 'WGS 84' : datum === 'nad83' ? 'NAD83' : 'datum not known', code = '';
    if (sys === 'll') return d + (datum === 'wgs84' ? ' (EPSG:4326)' : datum === 'nad83' ? ' (EPSG:4269)' : '');
    if (sys === 'mtm') code = datum === 'nad83' ? 32180 + zone : ''; else code = datum === 'wgs84' ? (south ? 32700 : 32600) + zone : datum === 'nad83' && !south && zone < 24 ? 26900 + zone : '';
    return d + ' / ' + sys.toUpperCase() + ' zone ' + zone + (sys === 'utm' ? (south ? 'S' : 'N') : '') + (code ? ' (EPSG:' + code + ')' : '');
  }
  function list(a, n) { n = n || 6; return a.slice(0, n).join(', ') + (a.length > n ? ' and ' + (a.length - n) + ' more' : ''); }
  function are(n, one, many) { return n + ' ' + (n === 1 ? one : many); }

  // o: { from, to: 'utm' | 'mtm' | 'll', fz: zone or 'col', south, tz: 'auto' | 'each' | zone, tsouth, datum: 'nad83' | 'wgs84' | '?' | 'nad27', place: {lat, lon} or null }
  function convert(text, o) {
    if (o.datum === 'nad27') return { error: 'NAD27 needs more than a formula. The shift to NAD83 changes from place to place and has to be read from the official grid (NTv2), which this page does not contain. A result from here could be about 200 m off, so there is none.', nad27: true };
    var t = table(text), M = o.datum === 'wgs84' ? WGS84 : GRS80, ll = o.from === 'll';
    if (ll && t.d === ' ' && t.rows.some(function (r) { return r.c.length >= 6; })) return { error: 'Put a comma or a tab between the columns. With spaces only, degrees, minutes and seconds cannot be told from the columns.' };
    var c = columns(t, ll ? ['lat', 'lon'] : ['e', 'n'], ll ? function (s) { return angle(s, 'lat').v === undefined && angle(s, 'lon').v === undefined ? NaN : 1; } : number); if (c.error) return c;
    if (o.fz === 'col' && !ll && c.col.zone < 0) return { error: 'No zone column was found. Name it "zone" in the heading line, or choose one zone above.' };
    var warns = c.notes.slice(), rows = t.rows.map(function (r) {
      var q = { line: r.line, c: r.c, id: c.col.id >= 0 && r.c[c.col.id] ? r.c[c.col.id] : 'Line ' + r.line, notes: [] }, a, b;
      if (r.off) { q.bad = 'left out, because the line starts with #'; return q; }
      if (c.col.a >= r.c.length || c.col.b >= r.c.length) { q.bad = 'a coordinate is missing'; return q; }
      if (c.head && r.c.length > c.head.length && t.d === ',') { q.bad = 'more cells than headings: is there a comma inside a number?'; return q; }
      if (ll) {
        a = angle(r.c[c.col.a], 'lat'); b = angle(r.c[c.col.b], 'lon'); if (a.e || b.e) { q.bad = a.e || b.e; return q; }
        q.lat = a.v; q.lon = b.v; if (Math.abs(q.lat) === 90) { q.bad = 'a pole has no single longitude'; } return q;
      }
      q.e = number(r.c[c.col.a]); q.n = number(r.c[c.col.b]);
      if (isNaN(q.e) || isNaN(q.n)) { q.bad = 'the ' + (isNaN(q.e) ? 'easting' : 'northing') + ' is not a number'; return q; }
      q.bad = refuse(o.from, q.e, q.n); if (q.bad) return q;
      var z = c.col.zone >= 0 ? zoneCell(r.c[c.col.zone], o.from) : null;
      if (o.fz === 'col') { if (!z) { q.bad = 'the zone cannot be read'; return q; } q.fz = z.zone; q.fs = z.south == null ? o.south : z.south; }
      else { q.fz = +o.fz; q.fs = o.south; if (z && z.zone !== q.fz) q.says = z.zone; }
      if (z && z.letter === 'S' && o.from === 'utm' && !o.south) {   // read as north it must fall in band S, or the S can only mean south
        var up = M.inv(q.e, q.n, proj('utm', q.fz, false)).lat; if (up < 31.5 || up > 40.5) z.south = true; else q.twoWays = true;
        if (z.south && o.fz === 'col') q.fs = true;
      }
      if (z && z.south != null && o.from === 'utm' && z.south !== o.south) q.half = z.south;
      var g = M.inv(q.e, q.n, proj(o.from, q.fz, q.fs)); q.lat = g.lat; q.lon = g.lon; return q;
    });
    var good = rows.filter(function (r) { return !r.bad; }), bad = rows.filter(function (r) { return r.bad && !/^left out/.test(r.bad); });
    if (!good.length) { var why = usual(rows.map(function (r) { return r.bad; })); return { error: 'No line could be converted: ' + why + '.' + (/feet/.test(why) && o.from === 'mtm' ? ' The first Ontario MTM grid was in feet on NAD27, with 1,000,000 ft at the middle of each zone. It needs the datum shift too, not only a change of unit.' : ''), feet: /feet/.test(why), mine: /mine grid/.test(why), rows: rows }; }

    // is the input in its own zone?
    var said = good.filter(function (r) { return r.says; }); if (said.length) warns.push('Your file has a zone column. On ' + are(said.length, 'line', 'lines') + ' it says zone ' + list(said.map(function (r) { return r.says; }).filter(function (v, i, a) { return a.indexOf(v) === i; })) + ', and you chose zone ' + o.fz + ' above. One of the two is wrong.');
    var half = good.filter(function (r) { return r.half !== undefined; }), two = good.filter(function (r) { return r.twoWays; });
    if (half.length) warns.push('On ' + are(half.length, 'line', 'lines') + ' the letter in the zone column means ' + (half[0].half ? 'south' : 'north') + ', and you chose ' + (o.south ? 'South' : 'North') + ' above. ' + (o.fz === 'col' ? 'The letter was used.' : 'Your choice was used. One of the two is wrong.'));
    if (two.length) warns.push('On ' + are(two.length, 'line', 'lines') + ' the zone ends in S. That can mean the southern hemisphere, or band S, which is 32 to 40 degrees north. It was read as north, because you chose North above. For southern points choose South.');
    if (!ll) {
      var out = good.filter(function (r) { var h = o.from === 'mtm' ? 1.5 : 3, d = Math.abs(((r.lon - proj(o.from, r.fz).lon0 + 540) % 360 + 360) % 360 - 180); r.over = d - h; return d > h + 1e-9 && !(o.from === 'utm' && utmZone(r.lat, r.lon) === r.fz); }), far = out.filter(function (r) { return r.over > 0.5; });
      if (far.length) { warns.push(are(far.length, 'point lies', 'points lie') + ' far outside zone ' + usual(far.map(function (r) { return r.fz; })) + ' (' + list(far.map(function (r) { return r.id; }), 4) + '). Check the zone and the easting.'); far.forEach(function (r) { r.notes.push('far outside its zone'); }); }
      else if (out.length) warns.push(are(out.length, 'point lies', 'points lie') + ' just outside the zone you chose. That is normal when a project crosses a zone edge and keeps one zone.');
      if (o.from === 'mtm') { var other = good.filter(function (r) { var z = mtmZone(r.lat, r.lon); return r.over <= 0 && z !== r.fz; }); if (other.length) warns.push(are(other.length, 'point lands', 'points land') + ' where zone ' + good[0].fz + ' is not used in Ontario or Quebec. Check the zone.'); }
    } else {
      if (good.every(function (r) { return r.lon > 50 && r.lon < 142 && r.lat > 40; })) warns.push('Every longitude is positive, so the points are in Asia or Russia. In Canada and the United States longitudes are west: add a minus sign or the letter W.');
      if (good.every(function (r) { return r.lat < -50 && r.lon > 40 && r.lon < 85; })) warns.push('Latitude and longitude look swapped: as typed, the points are near Antarctica.');
    }
    // compare with a place the reader knows
    var near = null, mid = { lat: middle(good.map(function (r) { return r.lat; })), lon: middle(good.map(function (r) { return r.lon; })) };
    if (o.place) {
      var dist = good.map(function (r) { r.km = away(r, o.place); return r.km; }); near = middle(dist);
      if (near > 50) {
        var r0 = good.slice().sort(function (p, q) { return Math.abs(p.km - near) - Math.abs(q.km - near); })[0], best = null, take = function (km, words) { if (!best || km < best.km - 0.001) best = { km: km, words: words }; };
        if (ll) { [[1, -1], [-1, 1], [-1, -1]].forEach(function (s) { take(away({ lat: r0.lat * s[0], lon: r0.lon * s[1] }, o.place), 'the sign of the ' + (s[0] < 0 && s[1] < 0 ? 'latitude and longitude' : s[0] < 0 ? 'latitude' : 'longitude') + ' changed'); }); if (Math.abs(r0.lon) <= 90) take(away({ lat: r0.lon, lon: r0.lat }, o.place), 'latitude and longitude swapped'); }
        else {
          Object.keys(MTM).forEach(function (z) { take(away(M.inv(r0.e, r0.n, proj('mtm', +z)), o.place), 'MTM zone ' + z); });
          for (var z = 1; z <= 60; z++) { take(away(M.inv(r0.e, r0.n, proj('utm', z, false)), o.place), 'UTM zone ' + z + 'N'); take(away(M.inv(r0.e, r0.n, proj('utm', z, true)), o.place), 'UTM zone ' + z + 'S'); }
        }
        warns.unshift('The points land ' + Math.round(near) + ' km from the place you know. ' + (best && best.km <= 50 ? 'With ' + best.words + ', they would be ' + Math.max(1, Math.round(best.km)) + ' km from it.' : 'No other zone brings them close, so check the numbers themselves.'));
      }
    }
    var spread = good.map(function (r) { return away(r, mid); }), usualKm = middle(spread), lone = good.filter(function (r, i) { return good.length > 3 && spread[i] > 20 && spread[i] > 10 * usualKm; });
    if (lone.length) { warns.push(are(lone.length, 'point is', 'points are') + ' far from all the others (' + list(lone.map(function (r) { return r.id; })) + '). Look for a wrong digit.'); lone.forEach(function (r) { r.notes.push('far from the others'); r.lone = true; }); }

    // output
    var sys = o.to, one = null, zoneOf = function (r) { return sys === 'utm' ? utmZone(r.lat, r.lon) : mtmZone(r.lat, r.lon); };
    if (sys !== 'll') {
      good.forEach(function (r) { r.own = zoneOf(r); });
      var hasZone = good.filter(function (r) { return r.own; });
      if (o.tz === 'auto') { if (!hasZone.length) return { error: 'The points are outside Ontario and Quebec (middle: ' + mid.lat.toFixed(3) + ', ' + mid.lon.toFixed(3) + '), so there is no MTM zone here to put them in. Check the zone of the input, or convert to UTM.', rows: rows }; one = +usual(hasZone.map(function (r) { return r.own; })); }
      else if (o.tz !== 'each') one = +o.tz;
      var so = one ? (o.tz === 'auto' ? usual(good.map(function (r) { return r.lat < 0; })) : !!o.tsouth) : false; if (so === 'true') so = true;
      good.forEach(function (r) {
        if (sys === 'utm' && (r.lat > 84 || r.lat < -80)) { r.bad = 'UTM stops at 84 north and 80 south'; return; }
        r.tz = one || r.own; if (!r.tz) { r.bad = 'outside the MTM zones of Ontario and Quebec'; return; }
        r.ts = sys === 'utm' && (one ? so : r.lat < 0); var p = proj(sys, r.tz, r.ts), dl = Math.abs(((r.lon - p.lon0 + 540) % 360 + 360) % 360 - 180);
        if (dl > 30) { r.bad = 'too far from zone ' + r.tz; return; }
        var g = M.fwd(r.lat, r.lon, p); r.E = g.e; r.N = g.n; r.conv = g.conv; r.k = g.k; if (r.own && r.own !== r.tz) r.notes.push('belongs in zone ' + r.own); else if (!r.own) r.notes.push('outside the MTM zones of Ontario and Quebec');
      });
      var bad2 = good.filter(function (r) { return r.bad; }); bad = bad.concat(bad2); good = good.filter(function (r) { return !r.bad; }); if (!good.length) return { error: 'No line could be converted: ' + bad2[0].bad + '.', rows: rows };
      var strays = good.filter(function (r) { return r.own && r.own !== r.tz; }), kinds = good.map(function (r) { return r.tz; }).filter(function (v, i, a) { return a.indexOf(v) === i; });
      if (one && strays.length) warns.push(are(strays.length, 'point belongs', 'points belong') + ' in zone ' + list(strays.map(function (r) { return r.own; }).filter(function (v, i, a) { return a.indexOf(v) === i; })) + ' and ' + (strays.length === 1 ? 'was' : 'were') + ' put in zone ' + one + (o.tz === 'auto' ? ', like most of the points, so that all can be plotted together.' : ', as you asked.'));
      if (kinds.length > 1) warns.push('The result has zones ' + list(kinds) + '. Points in different zones cannot be plotted together or used to measure a distance. For one project, choose one zone.');
      if (sys === 'mtm' && good.some(function (r) { return r.lat > 47 && r.lon < -79.5 && r.lon > -79.8; })) warns.push('Some points are close to 79\u00b030\' west, near the border. Ontario uses zone 12 west of that line and Quebec uses zone 10, so choose the zone by hand.');
    }
    if (o.datum === '?') warns.push('You do not know the datum. The result is right only if the numbers are NAD83 or WGS 84. If they are NAD27, UTM northings in Canada are about 155 to 245 m off, and nothing in the numbers shows it.');
    if (o.datum === 'wgs84' && (sys === 'mtm' || o.from === 'mtm')) warns.push('MTM belongs to NAD83. No datum shift was applied, so a horizontal gap of about 1.5 m can remain.');
    return { rows: rows, good: good, bad: bad, warns: warns, says: c.says, head: c.head, wide: c.wide, mid: mid, near: near, one: one, sys: sys, from: o.from, datum: o.datum };
  }
  function dms(v, kind) {
    var s = Math.round(Math.abs(v) * 36e6), d = Math.floor(s / 36e6), m = Math.floor(s % 36e6 / 6e5), q = s % 6e5 / 1e4;
    return d + '\u00b0' + (m < 10 ? '0' : '') + m + "'" + (q < 10 ? '0' : '') + q.toFixed(4) + '"' + (kind === 'lat' ? (v < 0 ? 'S' : 'N') : (v < 0 ? 'W' : 'E'));
  }
  function convertCsv(r, asDms) {
    var tag = r.datum === 'wgs84' ? '_wgs84' : r.datum === 'nad83' ? '_nad83' : '', h = [], i; for (i = 0; i < r.wide; i++) h.push(r.head && r.head[i] ? r.head[i] : 'column_' + (i + 1));
    h = h.concat(r.sys === 'll' ? ['lat' + tag, 'long' + tag] : [r.sys + '_e' + tag, r.sys + '_n' + tag, 'out_zone', 'convergence_deg', 'scale_factor'], ['out_system', 'note']);
    return csv([h].concat(r.rows.map(function (q) {
      var c = []; for (var j = 0; j < r.wide; j++) c.push(q.c[j] || '');
      if (q.bad) return c.concat(r.sys === 'll' ? ['', '', ''] : ['', '', '', '', '', ''], ['NOT CONVERTED: ' + q.bad]);
      return c.concat(r.sys === 'll' ? (asDms ? [dms(q.lat, 'lat'), dms(q.lon, 'lon')] : [q.lat.toFixed(9), q.lon.toFixed(9)]).concat(crs('ll', 0, 0, r.datum)) : [q.E.toFixed(3), q.N.toFixed(3), q.tz + (r.sys === 'utm' ? (q.ts ? 'S' : 'N') : ''), q.conv.toFixed(5), q.k.toFixed(7), crs(r.sys, q.tz, q.ts, r.datum)], [q.notes.join('; ')]);
    })));
  }

  // ---------- mine grid ----------
  function means(p) { var m = { x: 0, y: 0, e: 0, n: 0 }; p.forEach(function (q) { for (var k in m) m[k] += q[k] / p.length; }); return m; }
  // Least squares: E = tx + a x + c y, N = ty + b x + d y. kind: 'scale' (4 numbers), 'rigid' (scale 1), 'affine' (6 numbers). mirror: north of the mine grid turned over first.
  function solve(p, kind, mirror) {
    var m = means(p), Sxx = 0, Syy = 0, Sxy = 0, xe = 0, xn = 0, ye = 0, yn = 0, g = mirror ? -1 : 1, a, b, c, d;
    p.forEach(function (q) { var x = q.x - m.x, y = g * (q.y - m.y), e = q.e - m.e, n = q.n - m.n; Sxx += x * x; Syy += y * y; Sxy += x * y; xe += x * e; xn += x * n; ye += y * e; yn += y * n; });
    if (kind === 'affine') { var D = Sxx * Syy - Sxy * Sxy; a = (xe * Syy - ye * Sxy) / D; c = (ye * Sxx - xe * Sxy) / D; b = (xn * Syy - yn * Sxy) / D; d = (yn * Sxx - xn * Sxy) / D; }
    else { a = (xe + yn) / (Sxx + Syy); b = (xn - ye) / (Sxx + Syy); if (kind === 'rigid') { var s = Math.sqrt(a * a + b * b); a /= s; b /= s; } c = -b * g; d = a * g; }
    var f = { a: a, b: b, c: c, d: d, tx: m.e - a * m.x - c * m.y, ty: m.n - b * m.x - d * m.y };
    f.res = p.map(function (q) { var o = place(f, q.x, q.y); return { e: q.e - o.e, n: q.n - o.n, d: Math.hypot(q.e - o.e, q.n - o.n) }; });
    f.rms = Math.sqrt(f.res.reduce(function (t, r) { return t + r.d * r.d; }, 0) / p.length); return f;
  }
  function place(f, x, y) { return { e: f.tx + f.a * x + f.c * y, n: f.ty + f.b * x + f.d * y }; }
  function turn(f, az) { var x = Math.sin(az * RAD), y = Math.cos(az * RAD); return ((Math.atan2(f.a * x + f.c * y, f.b * x + f.d * y) / RAD) % 360 + 360) % 360; }
  function hull(p) {
    var s = p.slice().sort(function (a, b) { return a.x - b.x || a.y - b.y; }), half = function (l) { var h = []; l.forEach(function (q) { while (h.length > 1 && (h[h.length - 1].x - h[h.length - 2].x) * (q.y - h[h.length - 2].y) - (h[h.length - 1].y - h[h.length - 2].y) * (q.x - h[h.length - 2].x) <= 0) h.pop(); h.push(q); }); h.pop(); return h; };
    return s.length < 3 ? s : half(s).concat(half(s.slice().reverse()));
  }
  function outside(h, x, y) {
    var inn = h.length > 2, best = Infinity;
    h.forEach(function (p, i) { var q = h[(i + 1) % h.length], dx = q.x - p.x, dy = q.y - p.y, L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, ((x - p.x) * dx + (y - p.y) * dy) / L)) : 0; if (dx * (y - p.y) - dy * (x - p.x) < 0) inn = false; best = Math.min(best, Math.hypot(x - p.x - t * dx, y - p.y - t * dy)); });
    return inn ? 0 : best;
  }
  function readKnown(text, unit, swap) {
    var t = table(text), out = [], first = t.rows[0]; if (!first) return { error: 'Type at least two known points.' };
    if (first.c.every(function (c) { return isNaN(station(c)); })) t.rows.shift();
    for (var i = 0; i < t.rows.length; i++) {
      var r = t.rows[i], at = r.c.length > 4 ? 1 : 0, v = r.c.slice(at, at + 4), a = v.slice(0, 2).map(station), b = v.slice(2).map(number);
      if (v.length < 4 || a.concat(b).some(isNaN)) return { error: 'Known points, line ' + r.line + ': four numbers are needed after the name: mine east, mine north, UTM east, UTM north.' };
      out.push({ id: at ? r.c[0] : 'Line ' + r.line, x: a[swap ? 1 : 0] * unit, y: a[swap ? 0 : 1] * unit, e: b[0], n: b[1], off: r.off });
    }
    return { pts: out };
  }
  // o: { kind, unit: 1 or 0.3048, swap }
  function fit(text, o) {
    var k = readKnown(text, o.unit, o.swap); if (k.error) return k;
    var p = k.pts.filter(function (q) { return !q.off; }), n = p.length, warns = [], i, j, B = 0, pair = null, near = Infinity;
    if (n < 2) return { error: 'At least two known points are needed. One point gives the shift, but not the rotation.' };
    if (o.kind === 'affine' && n < 3) return { error: 'An affine fit needs at least three known points. Four or more let you check it.' };
    if (p.every(function (q) { return q.e > 1e6 && q.n < 1e6; })) return { error: 'UTM east and north look swapped in the known points: eastings have six digits, northings seven (north of about latitude 9).' };
    var odd = p.filter(function (q) { return q.e > 1e6 && q.n < 1e6; }); if (odd.length) return { error: 'UTM east and north look swapped at ' + list(odd.map(function (q) { return q.id; })) + '.' };
    for (i = 0; i < n; i++) for (j = 0; j < i; j++) {
      var s = Math.hypot(p[i].x - p[j].x, p[i].y - p[j].y), u = Math.hypot(p[i].e - p[j].e, p[i].n - p[j].n);
      if (s < 1e-6 || u < 1e-6) return { error: p[j].id + ' and ' + p[i].id + ' have the same ' + (s < 1e-6 ? 'mine' : 'UTM') + ' coordinates. Remove one, or correct it.' };
      if (s > B) { B = s; pair = [p[j], p[i]]; } near = Math.min(near, s);
    }
    var m = means(p), xx = 0, yy = 0, xy = 0; p.forEach(function (q) { var x = q.x - m.x, y = q.y - m.y; xx += x * x; yy += y * y; xy += x * y; });
    var S = xx + yy, w = Math.sqrt(Math.max(0, (S - Math.sqrt((xx - yy) * (xx - yy) + 4 * xy * xy)) / 2 / n)), W = Math.sqrt((S + Math.sqrt((xx - yy) * (xx - yy) + 4 * xy * xy)) / 2 / n), thin = w / W, line = n < 3 || thin < 0.05;
    if (o.kind === 'affine' && thin < 0.05) return { error: 'The known points lie almost on one line, so an affine fit is not possible. Add a point to the side, or use the first method.' };
    var free = solve(p, 'scale'), scale = Math.hypot(free.a, free.b), mir = line ? null : solve(p, 'scale', true), inFeet = o.unit !== 1, blocked = '';
    if (!(scale > 0)) return { error: 'These points give no rotation. Check the numbers.' };
    if (mir && mir.rms < free.rms / 5 && free.rms > Math.max(1, B / 200)) return { error: 'The two lists fit only as mirror images (RMS ' + free.rms.toFixed(1) + ' m as typed, ' + mir.rms.toFixed(1) + ' m when one is turned over). Most often east and north are swapped in one list: change the order of the mine columns above. If the order is right, the mine grid counts west or south as positive: type those numbers with a minus sign, or with W or S.', mirror: true };
    var f = o.kind === 'scale' ? free : solve(p, o.kind), all = Math.abs(scale - 1);
    var near1 = function (v, t) { return Math.abs(v / t - 1) < 0.03; };
    if (near1(scale, FT) && !inFeet) { blocked = 'The mine grid is in feet: its distances are 3.28 times the UTM distances. Choose feet as the mine grid unit.'; }
    else if (near1(scale, 1 / FT)) blocked = inFeet ? 'The mine grid is in metres, not feet. Choose metres as the mine grid unit.' : 'The UTM distances are 3.28 times the mine grid distances. The UTM list may be in feet, which UTM never is in Canada. Check it.';
    if (blocked) { if (o.kind === 'rigid') return { error: blocked }; warns.push(blocked + ' The fit below works with either unit, because the scale takes it up, but the scale then hides other mistakes.'); }
    else if (o.kind === 'rigid' && all > 0.01) return { error: 'The scale cannot be held at 1. Distances in the two lists differ by ' + (all * 100).toFixed(1) + '%. Check the unit and the points, or let the scale move.' };
    else if (all > 0.01) warns.push('The scale is ' + scale.toFixed(4) + '. A mine grid in the right unit should be very close to 1, so a point, a digit or a unit is wrong.');
    else if (all > 0.0015) warns.push('The scale is ' + scale.toFixed(5) + ', or ' + (all * 1000).toFixed(1) + ' m in every 1,000 m. The UTM projection explains less than about 1 m. Suspect a stretched paper copy or a wrong point.');
    if (n === 2 && o.kind !== 'affine') warns.push('Two points give no check. ' + (o.kind === 'scale' ? 'They always fit perfectly, even when one is wrong or east and north are swapped.' : 'Only the distance between them is tested, not the rotation.') + ' Add a third point, and compare the rotation with the north arrow on the old map.');
    if (o.kind === 'affine' && n === 3) warns.push('Three points always fit an affine perfectly, even when one is wrong. Add a fourth.');
    if (n > 2 && line) warns.push('The known points lie almost on one line. A mirrored grid cannot be seen that way. Add a point to the side.');
    if (near < B / 50) warns.push('Two of the known points are very close together (' + near.toFixed(1) + ' m), so they count almost as one.');
    if (o.kind === 'affine') {
      var sx = Math.hypot(f.a, f.b), sy = Math.hypot(f.c, f.d), sk = Math.acos(Math.max(-1, Math.min(1, (f.a * f.c + f.b * f.d) / sx / sy))) / RAD - 90;
      if (f.a * f.d - f.b * f.c < 0) return { error: 'The affine fit turns the grid over like a mirror. Most often east and north are swapped in one list: change the order of the mine columns above.', mirror: true };
      f.sx = sx; f.sy = sy; f.skew = sk; if (Math.abs(sx / sy - 1) > 0.005 || Math.abs(sk) > 0.5) warns.push('The affine fit stretches or skews the grid (scale ' + sx.toFixed(4) + ' east, ' + sy.toFixed(4) + ' north, corner off by ' + Math.abs(sk).toFixed(2) + ' degrees). A surveyed grid should not need that. It may be bending to fit a wrong point.');
    }
    // each point predicted by the others
    var min = o.kind === 'affine' ? 4 : 3, bad = null;
    if (n >= min) {
      f.left = p.map(function (q, i) { var rest = p.filter(function (_, h) { return h !== i; }); if (o.kind === 'affine') { var mm = means(rest), a = 0, b = 0, c = 0; rest.forEach(function (r) { a += (r.x - mm.x) * (r.x - mm.x); b += (r.y - mm.y) * (r.y - mm.y); c += (r.x - mm.x) * (r.y - mm.y); }); if (a * b - c * c < 1e-3 * a * b) return null; } var g = solve(rest, o.kind), t = place(g, q.x, q.y); return { d: Math.hypot(q.e - t.e, q.n - t.n), rms: g.rms }; });
      if (n > min && f.rms > 0.3) { f.left.forEach(function (l, i) { if (l && (!bad || l.rms < bad.rms)) bad = { i: i, rms: l.rms, d: l.d }; }); if (bad && bad.rms < f.rms / 4 && bad.d > 5 * bad.rms) warns.unshift(p[bad.i].id + ' does not agree with the others. Without it the RMS falls from ' + f.rms.toFixed(2) + ' m to ' + bad.rms.toFixed(2) + ' m, and it is ' + bad.d.toFixed(1) + ' m from where they put it. Check its numbers, or type # in front of its line to leave it out.'); else bad = null; }
      if (!bad && f.rms > 2) warns.push('The points miss by ' + f.rms.toFixed(1) + ' m on average (RMS)' + (n <= min ? '. Something is wrong, but with ' + n + ' points nobody can say which one. Add another.' : ', and no single point explains it. Check the source of every point.'));
    }
    var IS = function (x, y) { x -= m.x; y -= m.y; if (o.kind !== 'affine') return (x * x + y * y) / S; return (x * x * yy - 2 * x * y * xy + y * y * xx) / (xx * yy - xy * xy); };
    f.reach = function (x, y) { return Math.sqrt(1 / n + IS(x, y)); };   // how a 1 m error (each axis, each point) grows at x, y
    f.p = p; f.n = n; f.kind = o.kind; f.unit = o.unit; f.warns = warns; f.scale = o.kind === 'rigid' ? 1 : scale; f.freeScale = scale; f.north = turn(f, 0); f.base = B; f.pair = pair; f.bad = bad ? bad.i : -1;
    f.hull = hull(p); f.checks = k.pts.filter(function (q) { return q.off; }).map(function (q) { var t = place(f, q.x, q.y); return { id: q.id, x: q.x, y: q.y, e: q.e, n: q.n, d: Math.hypot(q.e - t.e, q.n - t.n) }; });
    return f;
  }
  // The collar list through a fit. o: { unit, swap, az: 'grid' | 'keep' }
  function collars(text, f, o) {
    var t = table(text), c = columns(t, ['e', 'n'], station, o.swap); if (c.error) return c;
    var warns = c.notes.slice(), outs = [], far = null, rows = t.rows.map(function (r) {
      var q = { line: r.line, c: r.c, id: c.col.id >= 0 && r.c[c.col.id] ? r.c[c.col.id] : 'Line ' + r.line, notes: [] };
      if (r.off) { q.bad = 'left out, because the line starts with #'; return q; }
      if (c.col.a >= r.c.length || c.col.b >= r.c.length) { q.bad = 'a coordinate is missing'; return q; }
      if (c.head && r.c.length > c.head.length && t.d === ',') { q.bad = 'more cells than headings: is there a comma inside a number?'; return q; }
      var x = station(r.c[c.col.a]), y = station(r.c[c.col.b]); if (isNaN(x) || isNaN(y)) { q.bad = 'the ' + (isNaN(x) ? 'east' : 'north') + ' value is not a number'; return q; }
      q.x = x * o.unit; q.y = y * o.unit; var g = place(f, q.x, q.y); q.E = g.e; q.N = g.n; q.out = outside(f.hull, q.x, q.y); q.f = f.reach(q.x, q.y);
      if (!far || q.f > far.f) far = q; if (q.out > f.base / 2) { outs.push(q); q.notes.push(Math.round(q.out) + ' m outside the known points'); }
      if (c.col.az >= 0) {
        var z = r.c[c.col.az], az = number(z); if (!z) q.notes.push('no azimuth'); else if (isNaN(az) || az < 0 || az > 360) q.notes.push('azimuth ' + z + ' not converted'); else q.az = o.az === 'keep' ? az % 360 : turn(f, az);
      }
      return q;
    }), good = rows.filter(function (r) { return !r.bad; });
    if (!good.length) return { error: 'Collars: no line could be converted: ' + usual(rows.map(function (r) { return r.bad; })) + '.' };
    if (outs.length) warns.push(are(outs.length, 'collar is', 'collars are') + ' well outside the known points (' + list(outs.map(function (q) { return q.id; }), 4) + '). A small error in the rotation grows with distance. Find a known point on that side.');
    if (good.length > 2 && good.every(function (q) { return Math.abs(q.x) > 1e5 && Math.abs(q.y) > 1e6; })) warns.push('The collars look like UTM numbers already.');
    return { rows: rows, good: good, bad: rows.filter(function (r) { return r.bad && !/^left out/.test(r.bad); }), head: c.head, wide: c.wide, says: c.says + (c.col.az >= 0 ? ', azimuth from "' + c.head[c.col.az] + '"' : ''), hasAz: c.col.az >= 0, extra: c.wide - 2 - (c.col.id >= 0 ? 1 : 0) - (c.col.az >= 0 ? 1 : 0), warns: warns, far: far };
  }
  function collarsCsv(r, keep) {
    var h = [], i; for (i = 0; i < r.wide; i++) h.push(r.head && r.head[i] ? r.head[i] : 'column_' + (i + 1));
    h.push('utm_e', 'utm_n'); if (r.hasAz) h.push(keep ? 'azimuth_unchanged' : 'azimuth_utm_grid'); h.push('note');
    return csv([h].concat(r.rows.map(function (q) { var c = []; for (var j = 0; j < r.wide; j++) c.push(q.c[j] || ''); c = c.concat(q.bad ? ['', ''] : [q.E.toFixed(3), q.N.toFixed(3)]); if (r.hasAz) c.push(q.az == null ? '' : q.az.toFixed(2)); return c.concat(q.bad ? 'NOT CONVERTED: ' + q.bad : q.notes.join('; ')); })));
  }

  var api = { table: table, number: number, station: station, angle: angle, columns: columns, cell: cell, tm: tm, GRS80: GRS80, WGS84: WGS84, MTM: MTM, proj: proj, utmZone: utmZone, mtmZone: mtmZone, crs: crs, convert: convert, convertCsv: convertCsv, dms: dms, solve: solve, place: place, turn: turn, hull: hull, outside: outside, fit: fit, collars: collars, collarsCsv: collarsCsv };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }

  // ---------- page wiring ----------
  var $ = function (id) { return document.getElementById(id); };
  function el(tag, text, cls) { var e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; }
  function add(p) { for (var i = 1; i < arguments.length; i++) if (arguments[i]) p.appendChild(arguments[i]); return p; }
  function sv(tag, at, text) { var e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (var k in at) e.setAttribute(k, at[k]); if (text != null) e.textContent = text; return e; }
  function grid(heads, rows, num) {
    var t = el('table', null, 'table table--fit table--article calc__table'), h = el('tr'), b = el('tbody'); heads.forEach(function (x) { h.appendChild(el('th', x)); });
    rows.forEach(function (r) { var tr = el('tr'); r.forEach(function (x, i) { var c = tr.appendChild(el(i ? 'td' : 'th', x, i && num[i] ? 'num' : '')); if (x.length < 40) c.style.whiteSpace = 'nowrap'; }); b.appendChild(tr); });
    var w = add(el('div', null, 'table-wrap'), add(t, add(el('thead'), h), b)); w.style.marginTop = '1rem'; return w;
  }
  function msgs(box, a) { a.forEach(function (t) { box.appendChild(el('p', t, 'calc__msg')); }); }
  function save(name, text, type) { var u = URL.createObjectURL(new Blob([text], { type: type })), a = el('a'); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 5000); }
  // A plain plan. pts: [{ e, n, id, col, shape }]; o: { title, ring: [{e, n}], north: degrees or null }
  function plan(box, pts, o) {
    var W = Math.max(200, Math.min(900, Math.floor(box.clientWidth || 640))), H = Math.round(Math.min(480, Math.max(300, W * 0.72))), L = 82, R = 14, T = 38, B = 34, all = pts.concat(o.ring || []);
    var e0 = Infinity, e1 = -Infinity, n0 = Infinity, n1 = -Infinity; all.forEach(function (p) { e0 = Math.min(e0, p.e); e1 = Math.max(e1, p.e); n0 = Math.min(n0, p.n); n1 = Math.max(n1, p.n); });
    var s = Math.max((e1 - e0) / (W - L - R - 50), (n1 - n0) / (H - T - B - 50), 0.02), ce = (e0 + e1) / 2, cn = (n0 + n1) / 2, x = function (e) { return L + (W - L - R) / 2 + (e - ce) / s; }, y = function (n) { return T + (H - T - B) / 2 - (n - cn) / s; };
    var g = sv('svg', { xmlns: 'http://www.w3.org/2000/svg', viewBox: '0 0 ' + W + ' ' + H, width: W, height: H, 'font-family': 'Arial, sans-serif', 'font-size': 14, role: 'img', 'aria-label': o.title }), put = function (tag, at, t) { return g.appendChild(sv(tag, at, t)); };
    put('rect', { width: W, height: H, fill: '#0c1214' }); put('text', { x: 12, y: 23, fill: '#e9eef0', 'font-weight': 600 }, o.title);
    var ten = Math.pow(10, Math.floor(Math.log10(s * 95))), step = [1, 2, 5, 10].map(function (q) { return q * ten; }).filter(function (q) { return q >= s * 95 - 1e-9; })[0], dec = Math.max(0, -Math.floor(Math.log10(step) + 1e-9)), v;
    for (v = Math.ceil((ce - (W - L - R) / 2 * s) / step) * step; x(v) <= W - R; v += step) { put('line', { x1: x(v), x2: x(v), y1: T, y2: H - B, stroke: '#223036' }); if (x(v) > L + 26 && x(v) < W - R - 26) put('text', { x: x(v), y: H - 12, fill: '#aab6bd', 'text-anchor': 'middle' }, v.toFixed(dec)); }
    for (v = Math.ceil((cn - (H - T - B) / 2 * s) / step) * step; y(v) >= T; v += step) { put('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: '#223036' }); put('text', { x: L - 8, y: y(v) + 5, fill: '#aab6bd', 'text-anchor': 'end' }, v.toFixed(dec)); }
    put('rect', { x: L, y: T, width: W - L - R, height: H - T - B, fill: 'none', stroke: '#2f3e45' });
    if (o.ring && o.ring.length > 1) put('polygon', { points: o.ring.map(function (p) { return x(p.e).toFixed(1) + ',' + y(p.n).toFixed(1); }).join(' '), fill: 'rgba(244,222,165,0.05)', stroke: '#f4dea5', 'stroke-dasharray': '6 5', 'stroke-opacity': 0.6 });
    var used = [], free = function (b) { return b[0] > L && b[2] < W - R && b[1] > T && b[3] < H - B && !used.some(function (u) { return b[0] < u[2] && b[2] > u[0] && b[1] < u[3] && b[3] > u[1]; }); };
    if (o.north != null) used.push([W - R - 78, T, W - R, T + 84]);
    pts.slice(0, 4000).forEach(function (p) { used.length < 300 && used.push([x(p.e) - 6, y(p.n) - 6, x(p.e) + 6, y(p.n) + 6]); });
    pts.slice(0, 4000).forEach(function (p) {
      var X = x(p.e), Y = y(p.n), m = p.shape ? put('path', { d: 'M' + X.toFixed(1) + ' ' + (Y - 8).toFixed(1) + 'l7.5 13h-15z', fill: p.col, stroke: '#0c1214' }) : put('circle', { cx: X.toFixed(1), cy: Y.toFixed(1), r: pts.length > 300 ? 3 : 5, fill: p.col, stroke: '#0c1214' }); m.appendChild(sv('title', {}, p.id));
    });
    if (pts.length <= 120) pts.forEach(function (p) {
      var X = x(p.e), Y = y(p.n), id = p.id.length > 16 ? p.id.slice(0, 15) + '\u2026' : p.id, w = id.length * 8.2, tries = [[X + 10, Y + 5], [X - 10 - w, Y + 5], [X - w / 2, Y - 12], [X - w / 2, Y + 22]];
      for (var i = 0; i < 4; i++) { var q = tries[i], b = [q[0] - 1, q[1] - 12, q[0] + w, q[1] + 3]; if (free(b)) { used.push(b); put('text', { x: q[0].toFixed(1), y: q[1].toFixed(1), fill: '#e9eef0' }, id); break; } }
    });
    if (o.north != null) {
      var cx = W - R - 38, cy = T + 48, arrow = function (deg, col, len, t) { var a = deg * RAD, X = cx + Math.sin(a) * len, Y = cy - Math.cos(a) * len; put('line', { x1: cx, y1: cy, x2: X.toFixed(1), y2: Y.toFixed(1), stroke: col, 'stroke-width': 2.2 }); put('circle', { cx: X.toFixed(1), cy: Y.toFixed(1), r: 3, fill: col }); };
      arrow(0, '#7ab8e0', 32); arrow(o.north, '#f4dea5', 24);
    }
    box.textContent = ''; box.appendChild(g); return g;
  }
  function svgText(g) { return new XMLSerializer().serializeToString(g); }
  function slow(f) { var t; return function () { clearTimeout(t); t = setTimeout(f, 160); }; }
  function opener(input, area, done, fail) {
    input.addEventListener('change', function () {
      var f = input.files[0]; if (!f) return; if (f.size > 8e6) { fail('This file is larger than 8 MB. Save only the collar table as CSV.'); input.value = ''; return; }
      var r = new FileReader(); r.onerror = function () { fail('The file could not be read.'); };
      r.onload = function () { var b = new Uint8Array(r.result), t; if ((b[0] === 80 && b[1] === 75) || (b[0] === 208 && b[1] === 207)) return fail('This is an Excel workbook. Copy the cells and paste them in the box, or save the sheet as CSV first.'); if (b[0] === 255 && b[1] === 254) t = new TextDecoder('utf-16le').decode(b); else try { t = new TextDecoder('utf-8', { fatal: true }).decode(b); } catch (e) { t = new TextDecoder('windows-1252').decode(b); } if (/\u0000/.test(t)) return fail('This is not a text or CSV file.'); $(area).value = t.replace(/^\uFEFF/, ''); done(); };
      r.readAsArrayBuffer(f); input.value = '';
    });
  }
  function key(items) { var k = el('div', null, 'dc__key'); items.forEach(function (i) { var s = el('span', i[1], i[2] || ''); s.style.setProperty('--c', i[0]); k.appendChild(s); }); return k; }
  function resized(box, f) { var w = box.clientWidth; window.addEventListener('resize', slow(function () { if (box.clientWidth !== w) { w = box.clientWidth; f(); } })); }

  var mg = $('mg');
  if (mg) (function () {
    var last = null, art = null, touched = false;
    function run() {
      var o = { kind: $('mg-kind').value, unit: $('mg-unit').value === 'ft' ? FT : 1, swap: $('mg-order').value === 'ne', az: $('mg-az').value }, box = $('mg-fit'), out = $('mg-out'), f = fit($('mg-known').value, o), stop = function (b, t) { b.textContent = ''; msgs(b, [t]); };
      last = null; $('mg-save').hidden = true; $('mg-next').hidden = !touched; $('mg-plan').textContent = '';
      if (f.error) { stop(box, f.error); out.textContent = ''; return; }
      box.textContent = ''; var p1 = el('p', null, 'calc__line'); add(p1, document.createTextNode('Mine grid north points to '), el('b', f.north.toFixed(3) + '\u00b0'), document.createTextNode(' in UTM. Scale '), el('b', f.scale.toFixed(6)), document.createTextNode(o.kind === 'rigid' ? ' (held).' : '.'));
      var none = f.n === (o.kind === 'affine' ? 3 : 2) && o.kind !== 'rigid';
      add(box, p1, el('p', none ? 'RMS: not possible to say, because this few points always fit.' : 'RMS of the misfit: ' + f.rms.toFixed(2) + ' m at ' + f.n + ' points.' + (o.kind === 'rigid' ? ' Left free, the scale would be ' + f.freeScale.toFixed(6) + '.' : '')));
      msgs(box, f.warns);
      box.appendChild(grid(['Known point', 'East off (m)', 'North off (m)', 'Miss (m)', 'Miss if left out (m)'], f.p.map(function (q, i) { var r = f.res[i]; return [q.id + (i === f.bad ? ' (check)' : ''), r.e.toFixed(2), r.n.toFixed(2), r.d.toFixed(2), f.left && f.left[i] ? f.left[i].d.toFixed(2) : 'no check']; }).concat(f.checks.map(function (q) { return [q.id + ' (not used)', '', '', '', q.d.toFixed(2)]; })), [0, 1, 1, 1, 1]));
      var d = el('details'), u = o.unit, z = function (v) { return (v < 0 ? '- ' : '+ ') + Math.abs(v).toFixed(10); }, pre = add(el('pre', null, 'code'), el('code', 'UTM east  = ' + f.tx.toFixed(3) + ' ' + z(f.a * u) + ' * mine_east ' + z(f.c * u) + ' * mine_north\nUTM north = ' + f.ty.toFixed(3) + ' ' + z(f.b * u) + ' * mine_east ' + z(f.d * u) + ' * mine_north' + (o.kind === 'affine' ? '' : '\n\nQGIS, Affine transform:\n  translation x  ' + f.tx.toFixed(3) + '\n  translation y  ' + f.ty.toFixed(3) + '\n  scale x and y  ' + (f.scale * u).toFixed(10) + '\n  rotation z     ' + (Math.atan2(f.b, f.a) / RAD).toFixed(8))));
      d.style.marginTop = '1rem'; var sm = el('summary', 'The formula, for Excel or QGIS'); sm.style.cursor = 'pointer'; add(box, add(d, sm, pre));
      var c = collars($('mg-collars').value, f, o), pts = [], P = function (q) { return { e: q.e, n: q.n, id: q.id, col: '#f4dea5', shape: 1 }; };
      if (c.error) stop(out, c.error);
      else {
        out.textContent = ''; add(out, el('p', are(c.good.length, 'collar', 'collars') + ' converted' + (c.bad.length ? ', ' + c.bad.length + ' not' : ''), 'calc__line'), el('p', 'Read as: ' + c.says + '.' + (c.hasAz ? (o.az === 'keep' ? ' Azimuths were left as they are.' : ' Every azimuth changed by the same rotation' + (o.kind === 'affine' ? ', or nearly.' : ', ' + (f.north > 180 ? f.north - 360 : f.north).toFixed(2) + '\u00b0.')) : ' To convert azimuths, add a heading line with the word azimuth.') + (c.extra > 0 ? ' Other columns are copied to the CSV without change' + (u !== 1 ? ', so depths and elevations stay in feet.' : '.') : '')));
        msgs(out, c.warns); if (c.bad.length) msgs(out, ['Not converted: ' + list(c.bad.map(function (q) { return q.id + ' (line ' + q.line + ': ' + q.bad + ')'; }), 4) + '.']);
        if (c.far) add(out, el('p', 'If every known point may be 1 m off, ' + c.far.id + ' may be about ' + c.far.f.toFixed(1) + ' m off. No other collar is worse.'));
        var az = c.hasAz, h = ['Hole', 'UTM east', 'UTM north'].concat(az ? ['Azimuth'] : []), notes = c.good.some(function (q) { return q.notes.length; });
        out.appendChild(grid(h.concat(notes ? ['Note'] : []), c.good.slice(0, 100).map(function (q) { return [q.id, q.E.toFixed(2), q.N.toFixed(2)].concat(az ? [q.az == null ? '' : q.az.toFixed(1)] : [], notes ? [q.notes.join('; ')] : []); }), [0, 1, 1, az ? 1 : 0, 0]));
        if (c.good.length > 100) out.appendChild(el('p', 'The first 100 are shown. The CSV has all of them.'));
        pts = c.good.map(function (q) { return { e: q.E, n: q.N, id: q.id, col: q.out > f.base / 2 ? '#f08a72' : '#7cc4a3' }; }); last = { r: c, keep: o.az === 'keep' }; $('mg-save').hidden = false;
      }
      art = plan($('mg-plan'), pts.concat(f.p.map(P)), { title: 'Plan in UTM, metres', north: f.north, ring: f.hull.map(function (q) { return { e: q.e, n: q.n }; }) });
      $('mg-plan').appendChild(key([['#f4dea5', 'Known points, mine north'], ['#7cc4a3', 'Collars'], ['#f08a72', 'Far outside'], ['#7ab8e0', 'UTM north']]));
    }
    var later = slow(run); mg.addEventListener('input', function (e) { if (e.target.type === 'file') return; if (e.target.tagName === 'TEXTAREA') touched = true; later(); });
    opener($('mg-file'), 'mg-collars', function () { touched = true; run(); }, function (t) { $('mg-out').textContent = ''; msgs($('mg-out'), [t]); $('mg-save').hidden = true; });
    $('mg-csv').addEventListener('click', function () { if (last) save('collars-utm.csv', collarsCsv(last.r, last.keep), 'text/csv;charset=utf-8'); });
    $('mg-svg').addEventListener('click', function () { if (art) save('mine-grid-plan.svg', svgText(art), 'image/svg+xml'); });
    run(); resized($('mg-plan'), run);
  })();

  var uc = $('uc');
  if (uc) (function () {
    var last = null, art = null, touched = false, i, fill = function (id, first, sys, was) { var s = $(id); s.textContent = ''; first.forEach(function (q) { var o = el('option', q[1]); o.value = q[0]; s.appendChild(o); }); (sys === 'mtm' ? Object.keys(MTM) : Array.from({ length: 60 }, function (_, k) { return k + 1; })).forEach(function (z) { var o = el('option', 'Zone ' + z + (sys === 'mtm' ? ' (' + -MTM[z] + '\u00b0 W)' : '')); o.value = z; s.appendChild(o); }); s.value = was; if (s.selectedIndex < 0) s.selectedIndex = 0; };
    function zones(which) {
      if (which !== 'to') { var f = $('uc-from').value; $('uc-fz-box').hidden = f === 'll'; $('uc-fh-box').hidden = f !== 'utm'; if (f !== 'll') fill('uc-fz', [['col', 'Zone column in my file']], f, f === 'mtm' ? 12 : 17); $('uc-hint').textContent = f === 'll' ? '(name, latitude, longitude)' : '(name, east, north)'; }
      if (which !== 'from') { var t = $('uc-to').value; $('uc-tz-box').hidden = t === 'll'; $('uc-fmt-box').hidden = t !== 'll'; if (t !== 'll') fill('uc-tz', [['auto', 'One zone for all, found for me'], ['each', 'Each point in its own zone']], t, 'auto'); }
    }
    function run() {
      var out = $('uc-out'), pl = $('uc-place').value.trim(), o = { from: $('uc-from').value, to: $('uc-to').value, fz: $('uc-fz').value, south: $('uc-fh').value === 'S', tz: $('uc-tz').value, tsouth: false, datum: $('uc-datum').value, place: null }, extra = [];
      last = null; art = null; $('uc-save').hidden = true; $('uc-next').hidden = !touched; $('uc-plan').textContent = ''; out.textContent = '';
      if (pl) { var m = pl.indexOf(';') >= 0 ? pl.split(';') : pl.split(/,\s*|\s+(?=-?\d+\.\d+$)/), a = m.length === 2 ? angle(m[0], 'lat') : {}, b = m.length === 2 ? angle(m[1], 'lon') : {}; if (a.v == null || b.v == null) extra.push('The place you know could not be read. Type it as latitude, longitude, for example 46.5, -81.0.'); else o.place = { lat: a.v, lon: b.v }; }
      if (o.to === 'utm' && +o.tz) { var ts = $('uc-fh').value === 'S' && o.from === 'utm'; o.tsouth = ts; if (o.from === 'll') { var r0 = convert($('uc-data').value, { from: 'll', to: 'll', datum: o.datum }); o.tsouth = !r0.error && r0.mid.lat < 0; } }
      var r = convert($('uc-data').value, o);
      if (r.error) {
        msgs(out, [r.error].concat(extra)); var link = r.nad27 || r.feet ? ['/blog/nad27-to-nad83/', 'How to convert NAD27 to NAD83 properly'] : r.mine ? ['/blog/mine-grid-to-utm-converter/', 'Mine grid to UTM converter'] : null;
        if (link) { var q = el('a', link[1]); q.href = link[0]; out.appendChild(add(el('p'), q)); } return;
      }
      var asDms = $('uc-fmt').value === 'dms', ll = r.sys === 'll', single = r.one || (ll ? 0 : (r.good.every(function (q) { return q.tz === r.good[0].tz; }) ? r.good[0].tz : 0));
      add(out, el('p', are(r.good.length, 'point', 'points') + ' converted' + (r.bad.length ? ', ' + r.bad.length + ' not' : '') + '. Result in ' + (ll ? crs('ll', 0, 0, o.datum) : single ? crs(r.sys, single, r.good[0].ts, o.datum) : r.sys.toUpperCase() + ', several zones') + '.', 'calc__line'),
        el('p', 'Read as: ' + r.says + '. The middle of the points is at ' + r.mid.lat.toFixed(4) + ', ' + r.mid.lon.toFixed(4) + (r.near != null && r.near <= 50 ? ', ' + (r.near < 1 ? 'less than 1' : Math.round(r.near)) + ' km from the place you know.' : '.')));
      msgs(out, r.warns.concat(extra)); if (r.near == null && !extra.length && o.from !== 'll') out.appendChild(el('p', 'The zone was not checked, because the same numbers exist in every zone. Type a place you know to check it.'));
      if (r.bad.length) msgs(out, ['Not converted: ' + list(r.bad.map(function (q) { return q.id + ' (line ' + q.line + ': ' + q.bad + ')'; }), 4) + '.']);
      var notes = r.good.some(function (q) { return q.notes.length; });
      out.appendChild(grid((ll ? ['Name', 'Latitude', 'Longitude'] : ['Name', 'East', 'North', 'Zone']).concat(notes ? ['Note'] : []), r.good.slice(0, 100).map(function (q) { return [q.id].concat(ll ? (asDms ? [dms(q.lat, 'lat'), dms(q.lon, 'lon')] : [q.lat.toFixed(7), q.lon.toFixed(7)]) : [q.E.toFixed(2), q.N.toFixed(2), String(q.tz)], notes ? [q.notes.join('; ')] : []); }), [0, 1, 1, ll ? 0 : 1, 0]));
      if (r.good.length > 100) out.appendChild(el('p', 'The first 100 are shown. The CSV has all of them.'));
      last = r; $('uc-save').hidden = false;
      // the plan needs one flat grid: the result, else the input, else the UTM zone of most points
      var pts, name, colour = function (q) { return q.notes.length ? '#f08a72' : '#7cc4a3'; };
      if (!ll && single) { pts = r.good.map(function (q) { return { e: q.E, n: q.N, id: q.id, col: colour(q) }; }); name = r.sys.toUpperCase() + ' zone ' + single; }
      else if (o.from !== 'll' && r.good.every(function (q) { return q.fz === r.good[0].fz; })) { pts = r.good.map(function (q) { return { e: q.e, n: q.n, id: q.id, col: colour(q) }; }); name = o.from.toUpperCase() + ' zone ' + r.good[0].fz; }
      else { var z = +usual(r.good.map(function (q) { return utmZone(q.lat, q.lon); })), P = proj('utm', z, r.mid.lat < 0), near = r.good.filter(function (q) { return Math.abs(((q.lon - P.lon0 + 540) % 360 + 360) % 360 - 180) < 30; }); pts = near.map(function (q) { var g = GRS80.fwd(q.lat, q.lon, P); return { e: g.e, n: g.n, id: q.id, col: colour(q) }; }); name = 'UTM zone ' + z; }
      art = plan($('uc-plan'), pts, { title: 'Plan in ' + name + ', metres' }); if (notes) $('uc-plan').appendChild(key([['#7cc4a3', 'Points'], ['#f08a72', 'Points with a note']]));
    }
    var later = slow(run); uc.addEventListener('input', function (e) { if (e.target.type === 'file') return; if (e.target.tagName === 'TEXTAREA') touched = true; later(); });
    $('uc-from').addEventListener('change', function () { zones('from'); run(); }); $('uc-to').addEventListener('change', function () { zones('to'); run(); });
    opener($('uc-file'), 'uc-data', function () { touched = true; run(); }, function (t) { last = null; $('uc-out').textContent = ''; msgs($('uc-out'), [t]); $('uc-save').hidden = true; $('uc-plan').textContent = ''; });
    $('uc-csv').addEventListener('click', function () { if (last) save('converted-coordinates.csv', convertCsv(last, $('uc-fmt').value === 'dms' && last.sys === 'll'), 'text/csv;charset=utf-8'); });
    $('uc-svg').addEventListener('click', function () { if (art) save('coordinates-plan.svg', svgText(art), 'image/svg+xml'); });
    zones(); run(); resized($('uc-plan'), run);
  })();
})(this);
