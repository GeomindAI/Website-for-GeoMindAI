/* GeoMind AI: drill holes, surfaces, lines, points and block models in real 3D, in WebGL written by hand. No library, nothing is uploaded.
   The same code draws on the page and inside the one-file view that the page saves (Hole3D.source() returns it as
   text), so it carries its own styles and asks for nothing from any other address. */
(function (root) {
  'use strict';

  function engine(root) {
    'use strict';
    var H = {}, RAD = Math.PI / 180, DOC = root.document;

    // ---------- small helpers ----------
    function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
    function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
    function log10(v) { return Math.log(v) / Math.LN10; }
    // the next round step at or above x: 1, 2 or 5 times a power of ten
    function step(x) { var e = Math.pow(10, Math.floor(log10(x) + 1e-9)), f = x / e; return (f <= 1.0001 ? 1 : f <= 2.0001 ? 2 : f <= 5.0001 ? 5 : 10) * e; }
    function fmt(v, d) {
      var s = Math.abs(v).toFixed(d || 0).split('.');
      s[0] = s[0].replace(/\B(?=(\d{3})+$)/g, ',');
      s = s.join('.');
      return (v < 0 && /[1-9]/.test(s) ? '-' : '') + s;
    }
    function trim(v, d) { var s = fmt(v, d); return s.indexOf('.') < 0 ? s : s.replace(/\.?0+$/, ''); }
    // a grade as people write it: about three figures, never more decimals than needed
    function grade(v) { return trim(v, v === 0 ? 0 : clamp(2 - Math.floor(log10(Math.abs(v)) + 1e-9), 0, 6)); }
    function dec(st) { return st >= 1 ? 0 : Math.min(6, Math.ceil(-log10(st) - 1e-9)); }                 // decimals that a scale with this step needs
    function hex(c) { return [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)]; }
    function toHex(c) { return '#' + c.map(function (v) { return ('0' + Math.round(v).toString(16)).slice(-2); }).join(''); }

    // ---------- hole paths: minimum curvature ----------
    // Angles in degrees. Dip below the horizon is negative. Directions are [east, north, up].
    function dir(dip, az) { var c = Math.cos(dip * RAD); return [c * Math.sin(az * RAD), c * Math.cos(az * RAD), Math.sin(dip * RAD)]; }
    function bend(a, b) { return Math.acos(clamp(dot(a, b), -1, 1)); }
    // how far the hole has moved after the share f of a circular arc of length L that starts along a and ends along b
    function arc(a, b, L, f) {
      var B = bend(a, b), u, v, w;
      if (B < 1e-5 || B > 3) { u = L * f * (1 - f / 2); v = L * f * f / 2; }
      else { w = L / (B * Math.sin(B)); u = w * (Math.cos((1 - f) * B) - Math.cos(B)); v = w * (1 - Math.cos(f * B)); }
      return [u * a[0] + v * b[0], u * a[1] + v * b[1], u * a[2] + v * b[2]];
    }
    // surveys: [[depth, dip, azimuth], ...]; k: metres of ground in one unit of depth (0.3048 for depths in feet on a metre grid).
    // The first reading also counts for the part above it, the last one for the part below it. No reading at all: straight down.
    function desurvey(surveys, total, k) {
      var s = [], o = { d: [], t: [], p: [], n: 0 }, i, q;
      k = k || 1;
      (surveys || []).forEach(function (r) { if (r[0] >= 0 && isFinite(r[0]) && r[1] - r[1] === 0 && r[2] - r[2] === 0 && r[1] !== null && r[2] !== null) s.push([+r[0], +r[1], +r[2]]); });
      s.sort(function (a, b) { return a[0] - b[0]; });
      s = s.filter(function (r, j) { return !j || r[0] > s[j - 1][0] + 1e-9; });
      o.n = s.length;
      if (!s.length) s.push([0, -90, 0]);
      if (s[0][0] > 0) s.unshift([0, s[0][1], s[0][2]]);
      q = s[s.length - 1];
      if (total > q[0]) s.push([total, q[1], q[2]]);
      for (i = 0; i < s.length; i++) {
        o.d.push(s[i][0]); o.t.push(dir(s[i][1], s[i][2]));
        if (!i) { o.p.push([0, 0, 0]); continue; }
        q = arc(o.t[i - 1], o.t[i], (s[i][0] - s[i - 1][0]) * k, 1);
        o.p.push([o.p[i - 1][0] + q[0], o.p[i - 1][1] + q[1], o.p[i - 1][2] + q[2]]);
      }
      return o;
    }
    // drop the points that a straight line between their neighbours places within e of where they are, at the same depth
    function thin(pts, e) {
      var keep = [], todo = [[0, pts.length - 1]], a, b, i, f, d, m, w, r, A, B, P;
      keep[0] = keep[pts.length - 1] = true;
      while (todo.length) {
        r = todo.pop(); a = r[0]; b = r[1]; A = pts[a]; B = pts[b]; m = e * e; w = -1;
        for (i = a + 1; i < b; i++) {
          P = pts[i]; f = (P[3] - A[3]) / (B[3] - A[3]);
          d = Math.pow(A[0] + (B[0] - A[0]) * f - P[0], 2) + Math.pow(A[1] + (B[1] - A[1]) * f - P[1], 2) + Math.pow(A[2] + (B[2] - A[2]) * f - P[2], 2);
          if (d > m) { m = d; w = i; }
        }
        if (w > 0) { keep[w] = true; todo.push([a, w], [w, b]); }
      }
      return pts.filter(function (p, j) { return keep[j]; });
    }
    // The hole as a line of short straight pieces from the collar at `at` down to `total`.
    // Every depth on it lies within `tol` (0.05 of the unit) of the true arc.
    function path(surveys, total, k, at, tol) {
      var st = desurvey(surveys, total, k), e = (tol || 0.05) / 2, pts = [[0, 0, 0, 0]], end = total > 0 ? total : st.d[st.d.length - 1], i, j, n, L, f, g, q;
      k = k || 1; at = at || [0, 0, 0];
      for (i = 1; i < st.d.length && st.d[i - 1] < end - 1e-9; i++) {
        L = st.d[i] - st.d[i - 1]; g = Math.min(1, (end - st.d[i - 1]) / L);
        n = clamp(Math.ceil(Math.sqrt(L * k * bend(st.t[i - 1], st.t[i]) / (8 * e)) * g), 1, 400);
        for (j = 1; j <= n; j++) {
          f = g * j / n; q = arc(st.t[i - 1], st.t[i], L * k, f);
          pts.push([st.p[i - 1][0] + q[0], st.p[i - 1][1] + q[1], st.p[i - 1][2] + q[2], st.d[i - 1] + L * f]);
        }
      }
      if (pts.length < 2) pts.push([0, 0, -1e-3, 1e-3]);
      pts = thin(pts, e);
      return { path: pts.map(function (p) { return [p[0] + at[0], p[1] + at[1], p[2] + at[2]]; }), depth: pts.map(function (p) { return p[3]; }), n: st.n };
    }

    // ---------- colours and cut-offs ----------
    // From low to high. Neighbouring classes were checked for contrast and for colour-blind readers on both backgrounds.
    var PAL = {
      bright: { name: 'Bright classes', dark: '#738086 #2a8cf2 #2cbb93 #f8dc4c #f58a2b #e4383a #ffb7ee', light: '#9fb2bd #3b83c6 #1f9d80 #e0b400 #dd6315 #bf1830 #7b1386' },
      safe: { name: 'Safe for colour-blind readers', dark: '#4c5c96 #3b82b4 #2fa79f #66c878 #c3e25c #fff7ae', light: '#bfc873 #73b06d #2f9481 #266d94 #3a4488 #33125a' },
      gold: { name: 'One colour, weak to strong', dark: '#665c4b #94773f #c39636 #eaba4b #ffdc88 #fff5da', light: '#cdb988 #bf9842 #a0741c #795210 #50330b #2b1a06' }
    };
    var PICK = [[5], [5], [0, 5], [0, 3, 5], [0, 2, 3, 5], [0, 2, 3, 4, 5], [0, 1, 2, 3, 4, 5], [0, 1, 2, 3, 4, 5, 6]];
    var ROCKS = '#5fa777 #d98a9c #cfa93a #7b86d6 #c8693f #46b3b0 #a66fc4 #93a23f #4f9ad8 #dfbf98 #a5574f #a9d68f #8d6f55 #c9ced1'.split(' ');
    function colours(name, n, bg) {
      var p = PAL[name] ? name : 'bright', c = PAL[p][bg === 'light' ? 'light' : 'dark'].split(' '), out = [], i, f, a;
      n = clamp(n, 1, 7);
      if (p === 'bright') return PICK[n].map(function (k) { return c[k]; });
      for (i = 0; i < n; i++) {
        f = n < 2 ? c.length - 1 : i * (c.length - 1) / (n - 1); a = Math.min(c.length - 2, Math.floor(f)); f -= a;
        out.push(toHex(hex(c[a]).map(function (v, k) { return v + (hex(c[a + 1])[k] - v) * f; })));
      }
      return out;
    }
    // the class of a value: how many cut-offs it reaches
    function classOf(v, cuts) { var c = 0; while (c < cuts.length && v >= cuts[c]) c++; return c; }
    function round125(v) { // nearest of 1, 2, 3, 5, 10 times a power of ten, by ratio
      var e = Math.pow(10, Math.floor(log10(v) + 1e-9)), b = 1, i, N = [1, 2, 3, 5, 10];
      for (i = 0; i < 5; i++) if (Math.abs(Math.log(v / e / N[i])) < Math.abs(Math.log(v / e / b))) b = N[i];
      return +(b * e).toPrecision(6);
    }
    // Cut-offs from the data, rounded to 1, 2, 3 or 5. Grades like gold, where a few samples hold most of the metal, get
    // steps of equal ratio between about the 80th and the 99.5th percentile; even data such as iron in percent get even steps.
    function cutoffs(values, n) {
      var v = values.filter(function (x) { return x > 0 && isFinite(x); }).sort(function (a, b) { return a - b; }), m = v.length, out = [], i, c, a, s;
      n = n || 5;
      function q(p) { return v[Math.min(m - 1, Math.floor(p * m))]; }
      if (!m) return out;
      if (v[m - 1] < v[0] * 1.001) return [+v[0].toPrecision(3)];
      if (q(0.9) > 4 * q(0.5) || q(0.99) > 10 * q(0.5)) {
        a = q(0.8); s = q(0.995);
        if (a < v[0] * 1.5) a = v.filter(function (x) { return x > v[0] * 1.5; })[0];                  // most results at the detection limit
        if (s < a * 6) s = v[m - 1];
        if (s < a * 10) a = Math.min(a, Math.max(s / 20, v[0] * 1.5));                                 // high grades close together: start lower, or only one class is left
        for (i = 0; i < n; i++) {
          c = round125(a * Math.pow(s / a, n > 1 ? i / (n - 1) : 0.5));
          while (out.length && c <= out[out.length - 1] * 1.001) c = round125(c * 1.55);
          if (c <= v[m - 1] || !out.length) out.push(c);
        }
        return out;
      }
      s = (q(0.97) - q(0.05)) / n; s = s > 0 ? s : (v[m - 1] - v[0]) / n;
      a = Math.pow(10, Math.floor(log10(s) + 1e-9)); s = s / a < 1.42 ? a : s / a < 3.2 ? 2 * a : s / a < 7.1 ? 5 * a : 10 * a;
      for (i = Math.max(1, Math.ceil(q(0.05) / s - 1e-9)); out.length < n && i * s <= v[m - 1]; i++) out.push(+(i * s).toPrecision(8));
      return out.length ? out : [round125(q(0.5))];
    }

    // ---------- best intervals ----------
    // per = [from, to, grade, from, to, grade, ...] sorted by from. The rule: an interval starts and ends in a sample at or
    // above the cut-off; two are joined when the lower grade between them is no longer than `waste` and the joined average
    // still reaches the cut-off. A gap counts as zero grade. Lengths are along the hole. Of all the intervals that keep the rule the
    // one with the most metal comes first, then the best one of what is left on both sides of it. most: stop after so many.
    function best(per, cut, waste, most) {
      var s = [], runs = [], i, a, last = null, r, len = [0], sum = [0], todo = [], out = [];
      for (i = 0; i < per.length; i += 3) {
        a = per[i];
        if (last !== null) { if (a < last) a = last; else if (a > last + 1e-6) s.push([last, a, 0, 1]); }
        if (per[i + 1] <= a + 1e-9) continue;
        s.push([a, per[i + 1], per[i + 2], 0]); last = per[i + 1];
      }
      for (i = 0; i < s.length; i++) {
        if (s[i][3] || s[i][2] < cut) continue;
        r = runs[runs.length - 1];
        if (r && r[1] === i - 1) r[1] = i; else runs.push([i, i]);
      }
      for (i = 0; i < s.length; i++) { a = s[i][1] - s[i][0]; len.push(len[i] + a); sum.push(sum[i] + a * s[i][2]); }
      function search(x, y) { // the best interval between the runs x and y, which are all close enough to each other
        var b = null, p, q, l, m; if (x > y) return;
        for (p = x; p <= y; p++) for (q = p; q <= y; q++) { l = len[runs[q][1] + 1] - len[runs[p][0]]; m = sum[runs[q][1] + 1] - sum[runs[p][0]]; if ((p === q || m >= cut * l * (1 - 1e-12)) && (!b || m > b.m + 1e-9)) b = { x: x, y: y, p: p, q: q, l: l, m: m }; }
        todo.push(b);
      }
      for (i = a = 0; i < runs.length; i++) if (i === runs.length - 1 || len[runs[i + 1][0]] - len[runs[i][1] + 1] > waste + 1e-9) { search(a, i); a = i + 1; }
      while (todo.length && !(out.length >= most)) {
        for (r = i = 0; i < todo.length; i++) if (todo[i].m > todo[r].m) r = i;
        r = todo.splice(r, 1)[0]; out.push({ from: s[runs[r.p][0]][0], to: s[runs[r.q][1]][1], len: r.l, g: r.m / r.l }); search(r.x, r.p - 1); search(r.q + 1, r.y);
      }
      return out;
    }
    // what a list of intervals says at one depth: the position of the triple, or -1
    function hit(per, d) {
      var a = 0, b = per.length / 3 - 1, m;
      while (a < b) { m = (a + b + 1) >> 1; if (per[m * 3] <= d) a = m; else b = m - 1; }
      return per.length && per[a * 3] <= d && d <= per[a * 3 + 1] ? a * 3 : -1;
    }

    // ---------- packing ----------
    // Everything becomes whole numbers (places in hundredths of the unit, depths and grades with the decimals they have),
    // each written as the difference from the one before in as few bytes as it needs, then as base64 text.
    function put(b, n) { n = Math.round(n); n = n < 0 ? -2 * n - 1 : 2 * n; while (n > 127) { b.push(n % 128 + 128); n = Math.floor(n / 128); } b.push(n); }
    function reader(s) {
      var t = root.atob(s), i = 0;
      return function () { var n = 0, m = 1, c; do { c = t.charCodeAt(i++); n += (c & 127) * m; m *= 128; } while (c > 127); return n % 2 ? -(n + 1) / 2 : n / 2; };
    }
    function text64(b) { var s = '', i; for (i = 0; i < b.length; i += 8190) s += String.fromCharCode.apply(null, b.slice(i, i + 8190)); return root.btoa(s); }
    function decimals(lists, at, max) { // fewest decimals that keep every number as it is, at most max
      var d = 0;
      lists.forEach(function (l) {
        for (var i = 0; i < l.length; i++) {
          if (at && !at(i)) continue;
          for (var m = Math.pow(10, d); d < max && Math.abs(l[i] * m - Math.round(l[i] * m)) > 1e-7 * Math.max(1, Math.abs(l[i] * m)); m *= 10) d++;
        }
      });
      return d;
    }
    function figures(v) { return v === 0 ? 0 : +v.toPrecision(5); }
    function pack(d) {
      var b = [], last = [0, 0, 0], o = { v: 1, title: d.title || '', note: d.note || '', unit: d.unit || 'm', dunit: d.dunit || d.unit || 'm', origin: d.origin || null, credit: d.credit === undefined ? 1 : +!!d.credit, look: d.look || {}, view: d.view, ids: [], g: [], r: [] }, m;
      var ends = function (i) { return i % 3 < 2; };
      o.d = decimals(d.holes.map(function (h) { return [h.total]; }), null, 3);
      (d.grades || []).concat(d.rocks || []).forEach(function (g) { o.d = Math.max(o.d, decimals(g.per, ends, 3)); });
      m = Math.pow(10, o.d);
      function spans(per, value) {
        per.forEach(function (l) {
          var at = 0, i, a, z; put(b, l.length / 3);
          for (i = 0; i < l.length; i += 3) { a = Math.round(l[i] * m); z = Math.round(l[i + 1] * m); put(b, a - at); put(b, z - a); put(b, value(l[i + 2])); at = z; }
        });
      }
      d.holes.forEach(function (h) {
        var at = last, z = 0; o.ids.push(h.id);
        put(b, h.path.length);
        h.path.forEach(function (p, i) {
          var q = p.map(function (v) { return Math.round(v * 100); }), s = Math.round(h.depth[i] * 1000);
          put(b, q[0] - at[0]); put(b, q[1] - at[1]); put(b, q[2] - at[2]); put(b, s - z);
          if (!i) last = q; at = q; z = s;
        });
        put(b, h.total * m); put(b, (h.dip || 0) * 10); put(b, (h.az || 0) * 10); put(b, h.n || 0); put(b, h.how || 0);
      });
      (d.grades || []).forEach(function (g) {
        var e = Math.pow(10, decimals(g.per.map(function (l) { return l.map(function (v, i) { return i % 3 === 2 ? figures(v) : 0; }); }), null, 7));
        o.g.push({ name: g.name, unit: g.unit || '', e: e, cuts: g.cuts || [] });
        spans(g.per, function (v) { return figures(v) * e; });
      });
      (d.rocks || []).forEach(function (r) {
        o.r.push({ name: r.name, codes: r.codes.map(function (c) { return [c.code, c.colour, c.text || '']; }) });
        spans(r.per, function (v) { return v; });
      });
      if (d.models && d.models.length) o.m = d.models.map(function (m) { return packPart(m, m.use); });
      o.b = text64(b);
      return o;
    }
    function unpack(o) {
      var get = reader(o.b), m = Math.pow(10, o.d), last = [0, 0, 0], d = { title: o.title, note: o.note, unit: o.unit, dunit: o.dunit, origin: o.origin, credit: !!o.credit, look: o.look, view: o.view, holes: [], grades: [], rocks: [] };
      function spans(e) {
        return d.holes.map(function () { var n = get(), l = new Array(n * 3), at = 0, i, a; for (i = 0; i < n; i++) { a = at + get(); at = a + get(); l[i * 3] = a / m; l[i * 3 + 1] = at / m; l[i * 3 + 2] = get() / e; } return l; });
      }
      d.holes = o.ids.map(function (id) {
        var n = get(), h = { id: id, path: [], depth: [] }, at = last, z = 0, i;
        for (i = 0; i < n; i++) { at = [at[0] + get(), at[1] + get(), at[2] + get()]; z += get(); if (!i) last = at; h.path.push([at[0] / 100, at[1] / 100, at[2] / 100]); h.depth.push(z / 1000); }
        h.total = get() / m; h.dip = get() / 10; h.az = get() / 10; h.n = get(); h.how = get();
        return h;
      });
      d.grades = o.g.map(function (g) { return { name: g.name, unit: g.unit, cuts: g.cuts, per: spans(g.e) }; });
      d.rocks = o.r.map(function (r) { return { name: r.name, codes: r.codes.map(function (c) { return { code: c[0], colour: c[1], text: c[2] }; }), per: spans(1) }; });
      d.models = o.models || (o.m || []).map(unpackPart);
      return d;
    }

    // ---------- models: packing ----------
    // Whole numbers go into a row of bytes, seven bits in each; small numbers take one byte.
    function Sink() { this.a = new Uint8Array(65536); this.n = 0; }
    Sink.prototype.u = function (v) { // zero and up
      if (this.n + 10 > this.a.length) { var b = new Uint8Array(this.a.length * 2); b.set(this.a); this.a = b; }
      while (v > 127) { this.a[this.n++] = v % 128 + 128; v = v > 4294967295 ? Math.floor(v / 128) : v >>> 7; }
      this.a[this.n++] = v;
    };
    Sink.prototype.z = function (v) { this.u(v < 0 ? -2 * v - 1 : 2 * v); };
    Sink.prototype.all = function () { return this.a.slice(0, this.n); };
    function Tap(b) { this.b = b; this.i = 0; }
    Tap.prototype.u = function () { var b = this.b, c = b[this.i++], n = c & 127, m = 128; while (c > 127) { c = b[this.i++]; n += (c & 127) * m; m *= 128; } return n; };
    Tap.prototype.z = function () { var n = this.u(); return n % 2 ? -(n + 1) / 2 : n / 2; };
    // Opens what "deflate" (RFC 1950, 1951) packed into `want` bytes. The browser has this too, but only in a way that a file being opened would have to wait for.
    var LEN = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258], FAR = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
    function inflate(b, want) {
      var out = new Uint8Array(want), n = 0, i = 2, hold = 0, have = 0, last, kind, T, F, e, l, s, d, j, k, a, q;
      function bits(k) { while (have < k) { hold |= b[i++] << have; have += 8; } var v = hold & ((1 << k) - 1); hold >>>= k; have -= k; return v; }
      function table(len) { // for every possible run of the next bits: the symbol, and how many bits it took
        var max = 1, c = new Uint16Array(17), at = new Uint16Array(17), k, s, l, r, x, t;
        for (k = 0; k < len.length; k++) { c[len[k]]++; if (len[k] > max) max = len[k]; } c[0] = 0;
        for (k = 1, x = 0; k <= max; k++) { x = (x + c[k - 1]) << 1; at[k] = x; }
        t = new Uint16Array(1 << max);
        for (s = 0; s < len.length; s++) { l = len[s]; if (!l) continue; x = at[l]++; for (r = 0, k = 0; k < l; k++) { r = r << 1 | (x & 1); x >>= 1; } for (; r < t.length; r += 1 << l) t[r] = s << 4 | l; }
        return t;
      }
      do {
        last = bits(1); kind = bits(2);
        if (!kind) { i -= have >> 3; hold = have = 0; l = b[i] | b[i + 1] << 8; i += 4; out.set(b.subarray(i, i + l), n); n += l; i += l; continue; }
        if (kind === 1) { a = []; for (k = 0; k < 288; k++) a.push(k < 144 ? 8 : k < 256 ? 9 : k < 280 ? 7 : 8); T = table(a); a = []; for (k = 0; k < 30; k++) a.push(5); F = table(a); }
        else {
          s = bits(5) + 257; d = bits(5) + 1; q = bits(4) + 4; a = new Uint8Array(19); for (k = 0; k < q; k++) a['\x10\x11\x12\x00\x08\x07\x09\x06\x0a\x05\x0b\x04\x0c\x03\x0d\x02\x0e\x01\x0f'.charCodeAt(k)] = bits(3);
          T = table(a); a = new Uint8Array(s + d);
          for (k = 0; k < s + d;) { while (have < 15) { hold |= b[i++] << have; have += 8; } e = T[hold & (T.length - 1)]; hold >>>= e & 15; have -= e & 15; e >>= 4; if (e < 16) a[k++] = e; else { l = e === 16 ? a[k - 1] : 0; j = e === 16 ? 3 + bits(2) : e === 17 ? 3 + bits(3) : 11 + bits(7); while (j--) a[k++] = l; } }
          T = table(a.subarray(0, s)); F = table(a.subarray(s));
        }
        for (;;) {
          while (have < 15) { hold |= b[i++] << have; have += 8; }
          e = T[hold & (T.length - 1)]; hold >>>= e & 15; have -= e & 15; e >>= 4;
          if (e === 256) break; if (n >= want) throw new Error('the packed model is damaged'); if (e < 256) { out[n++] = e; continue; }
          e -= 257; l = LEN[e] + (e > 7 && e < 28 ? bits((e >> 2) - 1) : 0);
          while (have < 15) { hold |= b[i++] << have; have += 8; }
          e = F[hold & (F.length - 1)]; hold >>>= e & 15; have -= e & 15; e >>= 4; d = FAR[e] + (e > 3 ? bits((e >> 1) - 1) : 0);
          for (j = n - d; l--;) out[n++] = out[j++];
        }
        if (i > b.length + 8) throw new Error('the packed model is damaged');
      } while (!last);
      if (n !== want) throw new Error('the packed model is damaged'); return out;
    }
    function bytes64(s) { var t = root.atob(s), b = new Uint8Array(t.length), i; for (i = 0; i < b.length; i++) b[i] = t.charCodeAt(i); return b; }
    function base64(b) { var s = [], i; for (i = 0; i < b.length; i += 8190) s.push(String.fromCharCode.apply(null, b.subarray(i, i + 8190))); return root.btoa(s.join('')); }

    // ---------- models: from the file to something that can be drawn ----------
    var CREASE = Math.cos(40 * RAD), CLOSE = Math.cos(20 * RAD);
    // places are kept in steps of a centimetre, finer when the whole part is small: at least 10,000 steps across
    function stepFor(size) { return size > 1e7 ? Math.pow(10, Math.ceil(log10(size / 1e9))) : size > 0 ? Math.min(0.01, Math.pow(10, Math.floor(log10(size / 1e4) + 1e-9))) : 0.01; }
    function span3(v) { var lo = [1e300, 1e300, 1e300], hi = [-1e300, -1e300, -1e300], i, k; for (i = 0; i < v.length; i += 3) for (k = 0; k < 3; k++) { if (v[i + k] < lo[k]) lo[k] = v[i + k]; if (v[i + k] > hi[k]) hi[k] = v[i + k]; } return [lo, hi]; }
    // Corners at the same place get one number. `same(a, b)` can keep two of them apart, when they carry different values.
    function join(I, n, same) {
      var size = 1024, id = new Uint32Array(n), rep = new Uint32Array(n), m = 0, tab, i, h, k, x, y, z; while (size < n * 2) size *= 2; tab = new Int32Array(size).fill(-1);
      for (i = 0; i < n; i++) {
        x = I[i * 3]; y = I[i * 3 + 1]; z = I[i * 3 + 2]; h = Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791); h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h = (h ^ h >>> 13) & (size - 1);
        while ((k = tab[h]) >= 0) { k = rep[k]; if (I[k * 3] === x && I[k * 3 + 1] === y && I[k * 3 + 2] === z && (!same || same(k, i))) break; h = (h + 1) & (size - 1); }
        if (tab[h] < 0) { rep[m] = i; tab[h] = m++; } id[i] = tab[h];
      }
      return { id: id, rep: rep, n: m };
    }
    // how many corners the graphics card has to work out again for each triangle: 0.5 is ideal, 3 the worst
    function misses(t, n) { var at = new Uint32Array(n), time = 25, i; for (i = 0; i < t.length; i++) if (time - at[t[i]] > 24) at[t[i]] = ++time; return (time - 25) / (t.length / 3); }
    // Triangles in an order that goes around one corner and then around a corner used a moment ago (after Sander, Nehab and Barczak, 2007).
    // first and list: the triangles at each corner. Gives the numbers of the triangles.
    function walk(t, n, first, list) {
      var m = t.length / 3, out = new Uint32Array(m), done = new Uint8Array(m), live = new Uint32Array(n), at = new Uint32Array(n), stack = new Uint32Array(m * 3), top = 0, time = 25, next = 0, o = 0, f = 0, i, j, c, a, k, best, far, from;
      for (i = 0; i < n; i++) live[i] = first[i + 1] - first[i];
      while (f >= 0) {
        from = o; for (i = first[f]; i < first[f + 1]; i++) { k = list[i]; if (done[k]) continue; done[k] = 1; out[o++] = k; for (c = 0; c < 3; c++) { a = t[k * 3 + c]; stack[top++] = a; live[a]--; if (time - at[a] > 24) at[a] = ++time; } }
        best = -1; far = -1; for (j = from; j < o; j++) for (c = 0; c < 3; c++) { a = t[out[j] * 3 + c]; if (!live[a]) continue; k = time - at[a]; if (k + 2 * live[a] > 24) k = 0; if (k > far) { far = k; best = a; } }
        while (best < 0 && top) { a = stack[--top]; if (live[a]) best = a; } while (best < 0 && next < n) { if (live[next]) best = next; next++; }
        f = best;
      }
      return out;
    }
    // a direction in two numbers of 16 bits (the sphere folded into a square)
    function fold(N, i, x, y, z) { var s = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1, u = x / s, v = y / s, a; if (z < 0) { a = (1 - Math.abs(v)) * (u < 0 ? -1 : 1); v = (1 - Math.abs(u)) * (v < 0 ? -1 : 1); u = a; } N[i * 2] = Math.round(u * 32767); N[i * 2 + 1] = Math.round(v * 32767); }
    function unfold(N, i) { var u = N[i * 2] / 32767, v = N[i * 2 + 1] / 32767, z = 1 - Math.abs(u) - Math.abs(v), a, l; if (z < 0) { a = (1 - Math.abs(v)) * (u < 0 ? -1 : 1); v = (1 - Math.abs(u)) * (v < 0 ? -1 : 1); u = a; } l = Math.sqrt(u * u + v * v + z * z) || 1; return [u / l, v / l, z / l]; }
    // The direction of the light at each corner: the mean of its triangles, each weighted with its angle there. The corners are already split where the surface has a crease.
    function shine(v, t) {
      var n = v.length / 3, S = new Float32Array(n * 3), N = new Int16Array(n * 2), i, c, a, b, d, x, y, z, l, e = new Float64Array(9), w;
      for (i = 0; i < t.length; i += 3) {
        for (c = 0; c < 3; c++) { a = t[i + c] * 3; b = t[i + (c + 1) % 3] * 3; x = v[b] - v[a]; y = v[b + 1] - v[a + 1]; z = v[b + 2] - v[a + 2]; l = Math.sqrt(x * x + y * y + z * z) || 1; e[c * 3] = x / l; e[c * 3 + 1] = y / l; e[c * 3 + 2] = z / l; }
        x = e[1] * e[5] - e[2] * e[4]; y = e[2] * e[3] - e[0] * e[5]; z = e[0] * e[4] - e[1] * e[3]; l = Math.sqrt(x * x + y * y + z * z); if (!l) continue; x /= l; y /= l; z /= l;
        for (c = 0; c < 3; c++) { d = (c + 2) % 3 * 3; w = Math.acos(clamp(-(e[c * 3] * e[d] + e[c * 3 + 1] * e[d + 1] + e[c * 3 + 2] * e[d + 2]), -1, 1)); a = t[i + c] * 3; S[a] += x * w; S[a + 1] += y * w; S[a + 2] += z * w; }
      }
      for (i = 0; i < n; i++) fold(N, i, S[i * 3], S[i * 3 + 1], S[i * 3 + 2]);
      return N;
    }
    function around(T, n) { // the triangles at each corner: list[first[a]] to list[first[a + 1] - 1]
      var first = new Uint32Array(n + 1), list = new Uint32Array(T.length), at, i; for (i = 0; i < T.length; i++) first[T[i] + 1]++; for (i = 0; i < n; i++) first[i + 1] += first[i];
      at = first.slice(0, n); for (i = 0; i < T.length; i++) list[at[T[i]]++] = i / 3 | 0; return { first: first, list: list };
    }
    function facing(P, T) { // the direction of every triangle; 0, 0, 0 for one without an area
      var F = new Float32Array(T.length), i, a, b, c, ux, uy, uz, wx, wy, wz, x, y, z, l;
      for (i = 0; i < T.length; i += 3) {
        a = T[i] * 3; b = T[i + 1] * 3; c = T[i + 2] * 3; ux = P[b] - P[a]; uy = P[b + 1] - P[a + 1]; uz = P[b + 2] - P[a + 2]; wx = P[c] - P[a]; wy = P[c + 1] - P[a + 1]; wz = P[c + 2] - P[a + 2];
        x = uy * wz - uz * wy; y = uz * wx - ux * wz; z = ux * wy - uy * wx; l = Math.sqrt(x * x + y * y + z * z); if (l) { F[i] = x / l; F[i + 1] = y / l; F[i + 2] = z / l; }
      } return F;
    }
    // Some programs write neighbouring triangles with opposite faces up. Turns them so that neighbours agree; true when any was turned.
    function agree(T, U, F, A) {
      var m = T.length / 3, seen = new Uint8Array(m), todo = new Uint32Array(m), top, k, c, a, b, i, j, q, x, any = false;
      for (k = 0; k < m; k++) {
        if (seen[k]) continue; seen[k] = 1; todo[0] = k; top = 1;
        while (top) {
          j = todo[--top];
          for (c = 0; c < 3; c++) {
            a = T[j * 3 + c]; b = T[j * 3 + (c + 1) % 3];
            for (i = A.first[a]; i < A.first[a + 1]; i++) {
              q = A.list[i]; if (seen[q]) continue; x = T[q * 3] === a ? 0 : T[q * 3 + 1] === a ? 1 : 2;
              if (T[q * 3 + (x + 1) % 3] === b) { x = T[q * 3 + 1]; T[q * 3 + 1] = T[q * 3 + 2]; T[q * 3 + 2] = x; if (U !== T) { x = U[q * 3 + 1]; U[q * 3 + 1] = U[q * 3 + 2]; U[q * 3 + 2] = x; } F[q * 3] *= -1; F[q * 3 + 1] *= -1; F[q * 3 + 2] *= -1; any = true; }
              else if (T[q * 3 + (x + 2) % 3] !== b) continue;
              seen[q] = 1; todo[top++] = q;
            }
          }
        }
      }
      return any;
    }
    // Splits a corner where the surface has a crease: triangles that hang together around the corner by edges flatter than 40 degrees share it.
    function creases(T, U, F, A, n) {
      var C = new Uint32Array(T.length), val = new Uint32Array(T.length), nv = 0, p, s, e, i, j, k, q, a, b, c, d, ok, g = [], sg = [], todo = [], gs, base, x, y, z, seed, own = [], osg = [];
      for (p = 0; p < n; p++) {
        s = A.first[p]; e = A.first[p + 1]; if (s === e) continue; k = A.list[s] * 3; x = F[k]; y = F[k + 1]; z = F[k + 2]; ok = true; base = nv;
        for (i = s + 1; i < e; i++) { q = A.list[i] * 3; if (F[q] * x + F[q + 1] * y + F[q + 2] * z < CLOSE) { ok = false; break; } }
        d = e - s; if (!ok) {
          for (i = 0; i < d; i++) g[i] = -1; gs = 0; seed = [];
          if (d > 200) { // a hub with very many spokes: by direction only
            for (i = 0; i < d; i++) { q = A.list[s + i] * 3; for (j = 0; j < gs; j++) { a = F[q] * F[seed[j]] + F[q + 1] * F[seed[j] + 1] + F[q + 2] * F[seed[j] + 2]; if (Math.abs(a) > CREASE) break; } if (j === gs) { seed[gs++] = q; a = 1; } g[i] = j; sg[i] = a < 0 ? 1 : 0; }
          } else for (i = 0; i < d; i++) {
            if (g[i] >= 0) continue; g[i] = gs; sg[i] = 0; todo.length = 0; todo.push(i);
            while (todo.length) {
              j = todo.pop(); k = A.list[s + j] * 3; a = T[k] === p ? T[k + 1] : T[k]; b = T[k + 2] === p ? T[k + 1] : T[k + 2]; x = F[k]; y = F[k + 1]; z = F[k + 2];
              for (c = 0; c < d; c++) { if (g[c] >= 0) continue; q = A.list[s + c] * 3; if (T[q] !== a && T[q + 1] !== a && T[q + 2] !== a && T[q] !== b && T[q + 1] !== b && T[q + 2] !== b) continue; seed = F[q] * x + F[q + 1] * y + F[q + 2] * z; if (Math.abs(seed) <= CREASE) continue; g[c] = gs; sg[c] = seed < 0 ? 1 - sg[j] : sg[j]; todo.push(c); }
            } gs++;
          }
        }
        for (i = 0; i < d; i++) { // one corner for every group, side and value
          k = A.list[s + i] * 3; c = T[k] === p ? k : T[k + 1] === p ? k + 1 : k + 2; a = ok ? 0 : g[i] * 2 + sg[i];
          for (j = base; j < nv; j++) if (own[j - base] === a && val[j] === U[c]) break; if (j === nv) { own[j - base] = a; val[j] = U[c]; nv++; } C[c] = j;
        }
      }
      return { t: C, val: val, n: nv };
    }
    var BOX = 256; // so many triangles, pieces or points in a row share one box: the search for what is under the pointer skips whole boxes
    function boxes(v, ix, k) {
      var n = ix ? ix.length / k : v.length / 3, B = new Float32Array(Math.ceil(n / BOX) * 6), b, i, j, x, e; for (b = 0; b * BOX < n; b++) {
        for (j = 0; j < 3; j++) { B[b * 6 + j] = 1e30; B[b * 6 + 3 + j] = -1e30; } e = Math.min(n, (b + 1) * BOX) * k;
        for (i = b * BOX * k; i < e; i++) for (j = 0; j < 3; j++) { x = v[(ix ? ix[i] : i) * 3 + j]; if (x < B[b * 6 + j]) B[b * 6 + j] = x; if (x > B[b * 6 + 3 + j]) B[b * 6 + 3 + j] = x; }
      } return B;
    }
    function samples(v) { // places that stand for the whole part: the furthest in 26 directions, and some in between
      var n = v.length / 3, best = [], far = [], i, j, k, d, out = [], st = Math.max(1, Math.ceil(n / 40000)), few = Math.max(1, Math.ceil(n / 160)), D26 = [];
      for (i = -1; i < 2; i++) for (j = -1; j < 2; j++) for (k = -1; k < 2; k++) if (i || j || k) { D26.push([i, j, k]); far.push(-1e30); best.push(0); }
      for (i = 0; i < n; i += st) for (k = 0; k < 26; k++) { d = v[i * 3] * D26[k][0] + v[i * 3 + 1] * D26[k][1] + v[i * 3 + 2] * D26[k][2]; if (d > far[k]) { far[k] = d; best[k] = i; } }
      for (i = 0; i < n; i += few) best.push(i); best.forEach(function (q) { if (n) out.push(v[q * 3], v[q * 3 + 1], v[q * 3 + 2]); }); return Float32Array.from(out);
    }
    // what comes with a part, in the shortest form: numbers in 32 bits, classes as whole numbers with -1 for none, colours as three bytes. pick: which of the old places stay, in the new order
    function values(d, pick) {
      var r = { name: d.name || '', on: d.on, type: d.type }, n = pick ? pick.length : d.values.length, i, q, v = d.values, seen = {}, names = [];
      function at(i) { return v[pick ? pick[i] : i]; }
      if (d.type === 'text') { for (i = 0; i < v.length && names.length <= 40; i++) { q = '$' + v[i]; if (seen[q] === undefined) { seen[q] = names.length; names.push(String(v[i])); } } if (names.length > 40 || names.length > v.length / 2 + 1) { r.values = []; for (i = 0; i < n; i++) r.values.push(String(at(i))); return r; } r.type = 'class'; r.names = names; r.values = new Int16Array(n); for (i = 0; i < n; i++) r.values[i] = seen['$' + at(i)]; return r; }
      if (d.type === 'color') { r.values = new Uint8Array(n * 3); for (i = 0; i < n; i++) { q = at(i); q = q ? hex(q) : [150, 150, 150]; r.values[i * 3] = q[0]; r.values[i * 3 + 1] = q[1]; r.values[i * 3 + 2] = q[2]; } return r; }
      if (d.type === 'class') { r.names = d.names || []; if (d.colors) r.colors = d.colors; r.values = new Int16Array(n); for (i = 0; i < n; i++) { q = at(i); r.values[i] = q >= 0 && q < 32767 ? Math.round(q) : -1; } return r; }
      for (i = 0; i < n && !r.values; i++) { q = Math.abs(at(i)); if (q >= 16777216 && q < 1e20) r.values = new Float64Array(n); } // block numbers and dates such as 20190101 need all their figures
      r.values = r.values || new Float32Array(n); for (i = 0; i < n; i++) { q = at(i); r.values[i] = q > -1e20 && q < 1e20 ? q : NaN; } return r; // -1e32 and the like are how some programs write "no value"
    }
    // Which corners are used (1), and which of them lie absurdly far from all the others (2). A broken export often leaves a corner at 0, 0, 0; it would make the rest tiny and coarse.
    function strays(p, r) {
      var v = p.v, n = v.length / 3, ix = p.t || p.s, m = ix ? ix.length : n, use = new Uint8Array(n), st = Math.max(1, Math.floor(m / 3000)), mid = [], w = 100, i, j, l, lo = [1e300, 1e300, 1e300], hi = [-1e300, -1e300, -1e300], c;
      for (i = 0; i < m; i++) use[ix ? ix[i] : i] = 1;
      if (m >= 60) for (j = 0; j < 3; j++) { for (i = 0, l = []; i < m; i += st) l.push(v[(ix ? ix[i] : i) * 3 + j]); l.sort(function (a, b) { return a - b; }); mid.push(l[l.length >> 1]); w = Math.max(w, l[Math.floor(l.length * 0.97)] - l[Math.floor(l.length * 0.03)]); }
      for (i = 0, w *= 200; i < n; i++) {
        if (!use[i]) continue; if (mid.length) for (j = 0; j < 3; j++) if (Math.abs(v[i * 3 + j] - mid[j]) > w) use[i] = 2;
        if (use[i] > 1) { r.stray = r.stray || [v[i * 3], v[i * 3 + 1], v[i * 3 + 2]]; continue; } for (j = 0; j < 3; j++) { c = v[i * 3 + j]; if (c < lo[j]) lo[j] = c; if (c > hi[j]) hi[j] = c; }
      }
      r.far = 0; return { use: use, lo: lo, hi: hi };
    }
    function ready(p) {
      var r = { name: p.name || '', kind: p.kind, color: p.color || null, hole: !!p.hole, data: [], out: 0 }, s, i, k, n, m, q, I, W, V, T, U, F, A, C, kept, v, from, map, dv = (p.data || []).filter(function (d) { return d.on === 'vertices'; }), x, y, z, dd, use;
      if (p.kind === 'blocks') return readyGrid(p, r);
      s = strays(p, r); use = s.use; s = [s.lo, s.hi]; if (s[0][0] > s[1][0]) return null; q = stepFor(Math.max(s[1][0] - s[0][0], s[1][1] - s[0][1], s[1][2] - s[0][2])); dd = Math.max(0, Math.round(-log10(q))); r.q = q; r.o = s[0].map(function (c) { return +(Math.floor(c / q) * q).toFixed(dd); });
      n = p.v.length / 3; I = new Int32Array(n * 3); for (i = 0; i < I.length; i++) I[i] = Math.round((p.v[i] - r.o[i % 3]) / q);
      if (p.kind !== 'surface') { // corners in the order in which the pieces use them
        map = new Int32Array(n).fill(-1); from = new Uint32Array(n); kept = []; k = 0; T = [];
        if (p.kind === 'lines') for (i = 0; i < p.s.length; i += 2) { x = p.s[i]; y = p.s[i + 1]; if (use[x] > 1 || use[y] > 1) { r.far++; continue; } [x, y].forEach(function (a) { if (map[a] < 0) { map[a] = k; from[k++] = a; } T.push(map[a]); }); kept.push(i / 2); }
        else for (i = 0; i < n; i++) if (use[i] > 1) r.far++; else from[k++] = i;
        if (!k) return null; from = from.slice(0, k); r.v = new Float32Array(k * 3); for (i = 0; i < k; i++) for (n = 0; n < 3; n++) r.v[i * 3 + n] = I[from[i] * 3 + n] * q;
        if (p.kind === 'lines') { r.s = Uint32Array.from(T); r.n = kept.length; } else r.n = k;
        r.data = (p.data || []).map(function (d) { return values(d, d.on === 'segments' ? kept : from); }); return finish(r);
      }
      W = join(I, n); V = dv.length ? join(I, n, function (a, b) { return dv.every(function (d) { var x = d.values[a], y = d.values[b]; return x === y || (x !== x && y !== y); }); }) : W;
      m = p.t.length / 3; T = new Uint32Array(m * 3); U = V === W ? T : new Uint32Array(m * 3); kept = new Uint32Array(m); k = 0;
      for (i = 0; i < m; i++) { if (r.stray && (use[p.t[i * 3]] > 1 || use[p.t[i * 3 + 1]] > 1 || use[p.t[i * 3 + 2]] > 1)) { r.far++; continue; } x = W.id[p.t[i * 3]]; y = W.id[p.t[i * 3 + 1]]; z = W.id[p.t[i * 3 + 2]]; if (x === y || y === z || x === z) continue; if (U !== T) { U[k * 3] = V.id[p.t[i * 3]]; U[k * 3 + 1] = V.id[p.t[i * 3 + 1]]; U[k * 3 + 2] = V.id[p.t[i * 3 + 2]]; } T[k * 3] = x; T[k * 3 + 1] = y; T[k * 3 + 2] = z; kept[k++] = i; }
      v = new Float64Array(W.n * 3); for (i = 0; i < W.n; i++) for (n = 0; n < 3; n++) v[i * 3 + n] = I[W.rep[i] * 3 + n];
      F = facing(v, T); for (i = 0, n = 0; i < k; i++) if (F[i * 3] || F[i * 3 + 1] || F[i * 3 + 2]) { if (n < i) { for (x = 0; x < 3; x++) { T[n * 3 + x] = T[i * 3 + x]; if (U !== T) U[n * 3 + x] = U[i * 3 + x]; F[n * 3 + x] = F[i * 3 + x]; } kept[n] = kept[i]; } n++; }
      r.out = m - n - r.far; m = n; if (!m) return null; q = T === U; T = T.slice(0, m * 3); U = q ? T : U.slice(0, m * 3); F = F.slice(0, m * 3); kept = kept.slice(0, m); A = around(T, W.n);
      if (m > 1000 && misses(T, W.n) > 1.2) { C = walk(T, W.n, A.first, A.list); T = C3(T, C); U = q ? T : C3(U, C); F = C3(F, C); kept = C.map(function (c) { return kept[c]; }); A = around(T, W.n); }
      agree(T, U, F, A); C = creases(T, U, F, A, W.n);
      // new numbers for the corners, in the order in which the triangles use them
      map = new Int32Array(C.n).fill(-1); from = new Uint32Array(C.n); n = 0; for (i = 0; i < m * 3; i++) { k = C.t[i]; if (map[k] < 0) { map[k] = n; from[n++] = V.rep[C.val[k]]; } C.t[i] = map[k]; }
      r.v = new Float32Array(n * 3); for (i = 0; i < n; i++) for (k = 0; k < 3; k++) r.v[i * 3 + k] = I[from[i] * 3 + k] * r.q;
      r.t = C.t; r.n = m; r.N = shine(r.v, r.t);
      r.data = (p.data || []).map(function (d) { return values(d, d.on === 'vertices' ? from : kept); });
      return finish(r);
    }
    function C3(a, order) { var b = new a.constructor(a.length), i, k; for (i = 0; i < order.length; i++) { k = order[i] * 3; b[i * 3] = a[k]; b[i * 3 + 1] = a[k + 1]; b[i * 3 + 2] = a[k + 2]; } return b; }
    function readyGrid(p, r) {
      var g = p.grid; r.o = g.origin.slice(); r.q = 0; r.n = g.size[0] * g.size[1] * g.size[2]; r.grid = { size: g.size.slice(), axes: g.axes.map(function (a) { var l = Math.sqrt(dot(a, a)) || 1; return a.map(function (c) { return c / l; }); }), at: g.steps.map(function (s) { var a = new Float64Array(s.length + 1), i; for (i = 0; i < s.length; i++) a[i + 1] = a[i] + s[i]; return a; }) };
      r.data = (p.data || []).map(function (d) { return values(d); }); return finish(r);
    }
    // what can be worked out again from the rest: the box around the part, its samples, boxes for the search, how level it lies
    function finish(r) {
      var c, i, k, a, b, l, x, y, z, up = 0, all = 0, sx = 0, sy = 0, e = 0, g = r.grid, v = r.v;
      if (g) { v = []; for (c = 0; c < 8; c++) for (k = 0; k < 3; k++) v.push((c & 1 ? g.at[0][g.size[0]] * g.axes[0][k] : 0) + (c & 2 ? g.at[1][g.size[1]] * g.axes[1][k] : 0) + (c & 4 ? g.at[2][g.size[2]] * g.axes[2][k] : 0)); }
      c = span3(v); r.lo = c[0]; r.hi = c[1]; r.pts = samples(v); if (g) return r;
      r.box = boxes(v, r.t || r.s, r.t ? 3 : r.s ? 2 : 1);
      if (r.t) { for (i = 0, k = Math.max(1, Math.floor(r.n / 20000)) * 3; i < r.t.length; i += k) { a = r.t[i] * 3; b = r.t[i + 1] * 3; c = r.t[i + 2] * 3; x = (v[b + 1] - v[a + 1]) * (v[c + 2] - v[a + 2]) - (v[b + 2] - v[a + 2]) * (v[c + 1] - v[a + 1]); y = (v[b + 2] - v[a + 2]) * (v[c] - v[a]) - (v[b] - v[a]) * (v[c + 2] - v[a + 2]); z = (v[b] - v[a]) * (v[c + 1] - v[a + 1]) - (v[b + 1] - v[a + 1]) * (v[c] - v[a]); l = Math.sqrt(x * x + y * y + z * z); if (!l) continue; up += Math.abs(z); all += l; sx += (x * x - y * y) / l; sy += 2 * x * y / l; e += Math.sqrt(l); } r.flat = all ? up / all : 0; r.face = all ? [sx / all, sy / all] : [0, 0]; r.edge = e / Math.max(1, Math.ceil(r.t.length / k)); }
      return r;
    }
    function buffers(r) { var l = [r.v, r.t, r.s, r.N, r.pts, r.box].concat(r.data.map(function (d) { return d.values; })).concat(r.grid ? r.grid.at : []).concat(r.packed ? [r.packed.shape].concat(r.packed.data).map(function (q) { return q && q.b; }) : []), out = []; l.forEach(function (a) { if (a && a.buffer && out.indexOf(a.buffer) < 0) out.push(a.buffer); }); return out; }

    // A part as bytes. Corners: the difference from the middle of the edge that is already known, east, north and height apart.
    function shapeBytes(r) {
      var b = new Sink(), n, i, k, a, x, y, I, hw = 0, t = r.t, p;
      if (r.grid) return b.all(); n = r.v.length / 3; I = new Int32Array(n * 3); for (i = 0; i < I.length; i++) I[i] = Math.round(r.v[i] / r.q);
      if (t) {
        for (i = 0; i < t.length; i++) { b.u(hw - t[i]); if (t[i] === hw) hw++; }
        for (k = 0; k < 3; k++) for (i = 0, hw = 0; hw < n; i++) { a = t[i]; if (a !== hw) continue; hw++; b.z(I[a * 3 + k] - guess(I, t, i, a, k)); }
      } else {
        for (k = 0; k < 3; k++) for (i = 0, p = 0; i < n; i++) { b.z(I[i * 3 + k] - p); p = I[i * 3 + k]; }
        if (r.s) for (i = 0, p = -1; i < r.s.length; i += 2) { x = r.s[i]; y = r.s[i + 1]; b.z(x - p); b.z(y - x); p = y; }
      } return b.all();
    }
    function guess(I, t, i, a, k) { var c = i % 3, x = t[i - c + (c + 1) % 3], y = t[i - c + (c + 2) % 3]; return x < a ? y < a ? Math.round((I[x * 3 + k] + I[y * 3 + k]) / 2) : I[x * 3 + k] : y < a ? I[y * 3 + k] : a ? I[a * 3 - 3 + k] : 0; }
    function shapeFrom(o, b) {
      var r = { name: o.name, kind: o.kind, color: o.color, hole: !!o.hole, o: o.o, q: o.q, n: o.n, data: [] }, t, i, k, a, hw = 0, n = o.nv, I, tap = new Tap(b), p;
      if (o.grid) { r.grid = { size: o.grid.size, axes: o.grid.axes, at: o.grid.steps.map(function (s, j) { var c = o.grid.size[j], at = new Float64Array(c + 1), i; for (i = 0; i < c; i++) at[i + 1] = s.length > 1 ? at[i] + s[i] : s[0] * (i + 1); return at; }) }; return finish(r); }
      I = new Int32Array(n * 3);
      if (o.kind === 'surface') {
        t = r.t = new Uint32Array(o.n * 3); for (i = 0; i < t.length; i++) { t[i] = hw - tap.u(); if (t[i] === hw) hw++; }
        for (k = 0; k < 3; k++) for (i = 0, hw = 0; hw < n; i++) { a = t[i]; if (a !== hw) continue; hw++; I[a * 3 + k] = tap.z() + guess(I, t, i, a, k); }
      } else {
        for (k = 0; k < 3; k++) for (i = 0, p = 0; i < n; i++) I[i * 3 + k] = p += tap.z();
        if (o.kind === 'lines') { r.s = new Uint32Array(o.n * 2); for (i = 0, p = -1; i < r.s.length; i += 2) { r.s[i] = p + tap.z(); r.s[i + 1] = p = r.s[i] + tap.z(); } }
      }
      r.v = new Float32Array(n * 3); for (i = 0; i < r.v.length; i++) r.v[i] = I[i] * o.q; if (t) r.N = shine(r.v, t); return finish(r);
    }
    function dataBytes(d) { // {e, b}: numbers with the decimals that five figures need; where very large and very small ones stand together, the numbers as they are (e = 0)
      var b = new Sink(), i, v = d.values, e = 1, p = 0, q, l = [], st, top = 0; if (d.type === 'color') return { e: 1, b: v };
      if (d.type === 'class') { for (i = 0; i < v.length; i++) b.u(v[i] + 1); return { e: 1, b: b.all() }; }
      if (d.type === 'text') { q = JSON.stringify(v); q = root.TextEncoder ? new root.TextEncoder().encode(q) : Uint8Array.from(unescape(encodeURIComponent(q)), function (c) { return c.charCodeAt(0); }); return { e: 1, b: q }; }
      for (i = 0, st = Math.max(1, Math.floor(v.length / 20000)); i < v.length; i += st) if (v[i] === v[i]) l.push(figures(v[i])); e = Math.pow(10, decimals([l], null, 7)); for (i = 0; i < v.length; i++) { q = Math.abs(v[i]); if (q > top) top = q; }
      if (top * e > 1e15) return { e: 0, b: new Uint8Array(v.slice().buffer) };
      for (i = 0; i < v.length; i++) { if (v[i] !== v[i]) { b.u(0); continue; } q = Math.round(v[i] * e); p = q - p; b.u((p < 0 ? -2 * p - 1 : 2 * p) + 1); p = q; } return { e: e, b: b.all() };
    }
    function dataFrom(o, b, n) {
      var d = { name: o.name, on: o.on, type: o.type }, i, p = 0, q, t; if (o.names) d.names = o.names; if (o.colors) d.colors = o.colors;
      if (o.type === 'color') { d.values = b; return d; } if (o.type === 'text') { for (i = 0, t = []; i < b.length; i += 8190) t.push(String.fromCharCode.apply(null, b.subarray(i, i + 8190))); d.values = JSON.parse(decodeURIComponent(escape(t.join('')))); return d; }
      if (o.e === 0) { d.values = new (o.w ? Float64Array : Float32Array)(b.slice().buffer); return d; } t = new Tap(b); if (o.type === 'class') { d.values = new Int16Array(n); for (i = 0; i < n; i++) d.values[i] = t.u() - 1; return d; }
      d.values = new (o.w ? Float64Array : Float32Array)(n); for (i = 0; i < n; i++) { q = t.u(); if (!q) { d.values[i] = NaN; continue; } q--; p += q % 2 ? -(q + 1) / 2 : q / 2; d.values[i] = p / o.e; } return d;
    }
    function count(r, on) { return on === 'vertices' ? r.v.length / 3 : r.n; }
    // What goes into the saved file for one part. use: which values (all when left out). r.packed holds the bytes after the browser has pressed them, see squeeze().
    function packPart(r, use) {
      var o = { name: r.name, kind: r.kind, color: r.color, o: r.o, q: r.q, n: r.n, lo: r.lo.map(round3), hi: r.hi.map(round3) }, P = r.packed || {}, s;
      if (r.hole) o.hole = 1; if (r.v) o.nv = r.v.length / 3; if (r.grid) o.grid = { size: r.grid.size, axes: r.grid.axes, steps: r.grid.at.map(function (a) { var st = [], i, d = a[a.length - 1] / (a.length - 1); for (i = 1; i < a.length; i++) st.push(+(a[i] - a[i - 1]).toPrecision(9)); return st.every(function (c) { return Math.abs(c - d) < 1e-6 * d; }) ? [+d.toPrecision(12)] : st; }) };
      function text(b, raw, z) { var q = { r: raw, b: base64(b) }; if (z) q.z = 1; return q; }
      if (!r.grid) { s = P.shape; if (!s) { s = shapeBytes(r); s = { b: s, raw: s.length }; } o.s = text(s.b, s.raw, s.z); }
      o.d = (use || r.data.map(function (d, i) { return i; })).map(function (i) { var d = r.data[i], q = P.data && P.data[i], m; if (!q) { m = dataBytes(d); q = { b: m.b, raw: m.b.length, e: m.e }; } m = text(q.b, q.raw, q.z); m.name = d.name; m.on = d.on; m.type = d.type; if (q.e !== 1) m.e = q.e; if (d.values instanceof Float64Array) m.w = 1; if (d.names) m.names = d.names; if (d.colors) m.colors = d.colors; return m; });
      return o;
    }
    function round3(v) { return Math.round(v * 1000) / 1000; }
    function partSize(r, use) { // about how many characters packPart() will give, without making them
      var P = r.packed || {}, n = 260 + r.name.length, l = [r.grid ? null : P.shape]; if (!r.packed) return JSON.stringify(packPart(r, use)).length;
      (use || r.data.map(function (d, i) { return i; })).forEach(function (i) { var d = r.data[i]; n += 90 + JSON.stringify([d.name, d.names || 0, d.colors || 0]).length; if (P.data[i]) l.push(P.data[i]); else n += d.values.length / 4; });
      l.forEach(function (q) { if (q) n += q.b.length * 4 / 3; }); return Math.round(n);
    }
    function unpackPart(o) {
      function open(q) { var b = bytes64(q.b); return q.z ? inflate(b, q.r) : b; }
      var r = shapeFrom(o, o.s ? open(o.s) : null); r.data = o.d.map(function (m) { if (m.e === undefined) m.e = 1; return dataFrom(m, open(m), count(r, m.on)); }); return r;
    }
    // Presses the bytes of a part with the browser's own packer, away from the page's own work. Where that does not exist, the bytes stay as they are.
    function squeeze(b) { if (!root.CompressionStream || !b.length) return Promise.resolve({ b: b, raw: b.length }); return new root.Response(new root.Blob([b]).stream().pipeThrough(new root.CompressionStream('deflate'))).arrayBuffer().then(function (a) { return { b: new Uint8Array(a), raw: b.length, z: 1 }; }); }
    function pressed(r) {
      var out = r.packed || { shape: null, data: [] }, chain = r.grid || out.shape ? Promise.resolve() : squeeze(shapeBytes(r)).then(function (q) { out.shape = q; });
      r.data.forEach(function (d, i) { if (out.data[i]) return; chain = chain.then(function () { var m = dataBytes(d); return squeeze(m.b).then(function (q) { q.e = m.e; out.data[i] = q; }); }); }); return chain.then(function () { return out; });
    }

    // ---------- models: slices and what is under the pointer ----------
    // Where a surface crosses the plane n . p = d. For every triangle that it cuts: out(p, q, f, r, g, k): from the point at the share f of the edge p-q to the one at the share g of the edge p-r, in triangle k.
    function cutMesh(m, n, d, out) {
      var v = m.v, t = m.t, N = v.length / 3, s = new Float32Array(N), i, a, b, c, A, B, C, x, y, z; for (i = 0; i < N; i++) s[i] = v[i * 3] * n[0] + v[i * 3 + 1] * n[1] + v[i * 3 + 2] * n[2] - d;
      for (i = 0; i < t.length; i += 3) {
        a = t[i]; b = t[i + 1]; c = t[i + 2]; A = s[a] >= 0; B = s[b] >= 0; C = s[c] >= 0; if (A === B && B === C) continue;
        if (B === C) { x = a; y = b; z = c; } else if (A === C) { x = b; y = c; z = a; } else { x = c; y = a; z = b; }
        out(x, y, s[x] / (s[x] - s[y]), z, s[x] / (s[x] - s[z]), i / 3);
      }
    }
    function cellOf(E, x) { var a = 0, b = E.length - 2, m; while (a < b) { m = (a + b + 1) >> 1; if (E[m] <= x) a = m; else b = m - 1; } return a; }
    // The same for a grid of blocks: out(cell, [x, y, z, x, y, z, ...]) with the corners of the cut through that cell, in order. want(cell) says which cells count.
    function cutGrid(g, n, d, want, out) {
      var A = g.axes.map(function (a) { var c = dot(n, a); return Math.abs(c) < 1e-9 ? 0 : c; }), S = g.size, E = g.at, z = A.indexOf(0), p = (z + 1) % 3, q = (z + 2) % 3, i, j, k, c, lo, hi, a, b, i0, i1, u = [0, 0, 0], w0, w1, v0, v1;
      function place(c, l) { var o = [], h; for (h = 0; h < c.length; h++) for (k2 = 0; k2 < 3; k2++) o.push(c[h][0] * g.axes[0][k2] + c[h][1] * g.axes[1][k2] + c[h][2] * g.axes[2][k2]); out(l, o); } var k2;
      function box(c) { // the corners of the cut through the cell u
        var P0 = E[p][u[p]], P1 = E[p][u[p] + 1], Q0 = E[q][u[q]], Q1 = E[q][u[q] + 1], a, b, r, l = [], x, y, h, f, e, m = [0, 0, 0], s;
        if (z >= 0) { // one direction of the grid lies in the plane: the cut is a rectangle
          if (!A[q]) a = [[d / A[p], Q0], [d / A[p], Q1]]; else if (!A[p]) a = [[P0, d / A[q]], [P1, d / A[q]]];
          else { x = (d - A[q] * Q0) / A[p]; y = (d - A[q] * Q1) / A[p]; r = Math.max(P0, Math.min(x, y)); s = Math.min(P1, Math.max(x, y)); if (s - r < 1e-9 * (P1 - P0)) return; a = [[r, (d - A[p] * r) / A[q]], [s, (d - A[p] * s) / A[q]]]; }
          [[0, 0], [1, 0], [1, 1], [0, 1]].forEach(function (h) { var c = []; c[p] = a[h[0]][0]; c[q] = a[h[0]][1]; c[z] = E[z][u[z] + h[1]]; l.push(c); }); place(l, c); return;
        }
        for (h = 0; h < 3; h++) for (f = 0; f < 4; f++) { // a tilted grid: the points on its twelve edges, put in order around their middle
          a = []; b = (h + 1) % 3; r = (h + 2) % 3; a[b] = E[b][u[b] + (f & 1)]; a[r] = E[r][u[r] + (f >> 1)]; x = (d - A[b] * a[b] - A[r] * a[r]) / A[h]; if (x >= E[h][u[h]] && x < E[h][u[h] + 1]) { a[h] = x; l.push(a); m[0] += a[0]; m[1] += a[1]; m[2] += a[2]; }
        }
        if (l.length < 3) return; m = m.map(function (x) { return x / l.length; }); e = [l[0][0] - m[0], l[0][1] - m[1], l[0][2] - m[2]]; f = [A[1] * e[2] - A[2] * e[1], A[2] * e[0] - A[0] * e[2], A[0] * e[1] - A[1] * e[0]];
        l.forEach(function (c) { var w = [c[0] - m[0], c[1] - m[1], c[2] - m[2]]; c.a = Math.atan2(dot(w, f) / Math.sqrt(dot(A, A)), dot(w, e)); }); l.sort(function (a, b) { return a.a - b.a; }); place(l, c);
      }
      for (k = 0; k < S[2]; k++) {
        w0 = E[2][k] * A[2]; w1 = E[2][k + 1] * A[2]; if (w0 > w1) { a = w0; w0 = w1; w1 = a; }
        for (j = 0; j < S[1]; j++) {
          v0 = E[1][j] * A[1]; v1 = E[1][j + 1] * A[1]; if (v0 > v1) { a = v0; v0 = v1; v1 = a; } lo = w0 + v0; hi = w1 + v1; i0 = 0; i1 = S[0] - 1;
          if (A[0]) { a = (d - hi) / A[0]; b = (d - lo) / A[0]; if (a > b) { c = a; a = b; b = c; } if (b < 0 || a > E[0][S[0]]) continue; i0 = cellOf(E[0], a); i1 = cellOf(E[0], b); }
          for (i = i0; i <= i1; i++) { a = E[0][i] * A[0]; b = E[0][i + 1] * A[0]; if (lo + Math.min(a, b) > d || hi + Math.max(a, b) <= d) continue; c = i + S[0] * (j + S[1] * k); if (!want(c)) continue; u[0] = i; u[1] = j; u[2] = k; box(c); }
        }
      }
    }
    // The first triangle that a line of sight meets. The line is O + t Q, and a larger t is nearer to the viewer. ok(k, a, b): does that place count (hidden colours do not)?
    function rayMesh(m, O, Q, max, ok) {
      var v = m.v, t = m.t, B = m.box, best = null, top = -1e30, b, i, k, e, a, c, d, t0, t1, x, y, ux, uy, uz, wx, wy, wz, px, py, pz, sx, sy, sz, qx, qy, qz, det, f, g, h;
      for (b = 0; b < B.length; b += 6) {
        t0 = top; t1 = max; for (k = 0; k < 3 && t0 <= t1; k++) { if (Math.abs(Q[k]) < 1e-12) { if (O[k] < B[b + k] || O[k] > B[b + 3 + k]) t1 = -1e31; continue; } x = (B[b + k] - O[k]) / Q[k]; y = (B[b + 3 + k] - O[k]) / Q[k]; if (x > y) { a = x; x = y; y = a; } if (x > t0) t0 = x; if (y < t1) t1 = y; }
        if (t0 > t1 + 1e-6 * Math.abs(t1)) continue; e = Math.min(t.length, (b / 6 + 1) * BOX * 3);
        for (i = b / 6 * BOX * 3; i < e; i += 3) {
          a = t[i] * 3; c = t[i + 1] * 3; d = t[i + 2] * 3; ux = v[c] - v[a]; uy = v[c + 1] - v[a + 1]; uz = v[c + 2] - v[a + 2]; wx = v[d] - v[a]; wy = v[d + 1] - v[a + 1]; wz = v[d + 2] - v[a + 2];
          px = Q[1] * wz - Q[2] * wy; py = Q[2] * wx - Q[0] * wz; pz = Q[0] * wy - Q[1] * wx; det = ux * px + uy * py + uz * pz; if (!det) continue;
          sx = O[0] - v[a]; sy = O[1] - v[a + 1]; sz = O[2] - v[a + 2]; f = (sx * px + sy * py + sz * pz) / det; if (f < -1e-7 || f > 1.0000001) continue;
          qx = sy * uz - sz * uy; qy = sz * ux - sx * uz; qz = sx * uy - sy * ux; g = (Q[0] * qx + Q[1] * qy + Q[2] * qz) / det; if (g < -1e-7 || f + g > 1.0000001) continue;
          h = (wx * qx + wy * qy + wz * qz) / det; if (h <= top || h > max || (ok && !ok(i / 3, f, g))) continue; top = h; best = { t: h, k: i / 3, a: f, b: g };
        }
      }
      return best;
    }
    // The same through a grid of blocks, cell by cell from the viewer's side
    function rayGrid(g, O, Q, max, want) {
      var o = [], q = [], S = g.size, E = g.at, M = g.axes, det = dot(M[0], [M[1][1] * M[2][2] - M[1][2] * M[2][1], M[1][2] * M[2][0] - M[1][0] * M[2][2], M[1][0] * M[2][1] - M[1][1] * M[2][0]]), k, t0 = -1e30, t1 = max, x, y, i = [], c, far, n = 0;
      for (k = 0; k < 3; k++) { var a = M[(k + 1) % 3], b = M[(k + 2) % 3], w = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; o.push(dot(O, w) / det); q.push(dot(Q, w) / det); }
      for (k = 0; k < 3; k++) { if (Math.abs(q[k]) < 1e-12) { if (o[k] < 0 || o[k] > E[k][S[k]]) return null; continue; } x = -o[k] / q[k]; y = (E[k][S[k]] - o[k]) / q[k]; t0 = Math.max(t0, Math.min(x, y)); t1 = Math.min(t1, Math.max(x, y)); } if (t0 >= t1) return null;
      for (k = 0; k < 3; k++) i.push(cellOf(E[k], o[k] + q[k] * (t1 - 1e-7 * (t1 - t0))));
      while (n++ < 1e5) {
        c = i[0] + S[0] * (i[1] + S[1] * i[2]); if (want(c)) return { t: t1, k: c, at: i };
        far = -1e30; for (k = 0; k < 3; k++) { if (Math.abs(q[k]) < 1e-12) continue; x = (E[k][i[k] + (q[k] > 0 ? 0 : 1)] - o[k]) / q[k]; if (x > far) { far = x; y = k; } } // the next wall on the way away from the viewer
        i[y] += q[y] > 0 ? -1 : 1; t1 = far; if (i[y] < 0 || i[y] >= S[y]) return null;
      }
      return null;
    }
    function edges(t) { // each edge of the triangles once
      var m = t.length, size = 1024, tab, out = new Uint32Array(m * 2), n = 0, i, a, b, q, h; while (size < m * 1.4) size *= 2; tab = new Int32Array(size).fill(-1);
      for (i = 0; i < m; i++) { a = t[i]; b = t[i % 3 === 2 ? i - 2 : i + 1]; if (a > b) { q = a; a = b; b = q; } h = Math.imul(a, 0x9E3779B1) ^ Math.imul(b, 0x85EBCA6B); h = (h ^ h >>> 15) & (size - 1); while ((q = tab[h]) >= 0 && (out[q] !== a || out[q + 1] !== b)) h = (h + 1) & (size - 1); if (q < 0) { tab[h] = n; out[n++] = a; out[n++] = b; } }
      return out.slice(0, n);
    }

    // ---------- models: the parts of a scene ----------
    var QUIET = '#c9a45c #42708a #a9dba1 #ae5d67 #dbc9da #52b09f #717136 #9394d1'.split(' '), ZERO = [0, 0, 0];
    var KIND = { surface: ['Surface', 'triangle'], lines: ['Lines', 'piece'], points: ['Points', 'point'], blocks: ['Block model', 'block'] };
    function sizeWords(m) { return KIND[m.kind][0] + ', ' + fmt(m.n) + ' ' + KIND[m.kind][1] + (m.n === 1 ? '' : 's') + (m.grid ? ' (' + m.grid.size.join(' x ') + ')' : ''); }
    function five(v, n) { n = n || 5; return trim(Math.abs(v) < Math.pow(10, n) ? +v.toPrecision(n) : Math.round(v), 6); } // figures behind the point are rounded away, those in front of it never
    // values that run below zero get even steps; all others are treated like grades
    function anyCuts(v) {
      var s, n = 0, i, a, b, out = []; for (i = 0; i < v.length; i++) if (v[i] < 0) n++; if (n <= v.length * 0.005) return cutoffs(v);
      s = v.slice().sort(function (x, y) { return x - y; }); a = s[Math.floor(s.length * 0.04)]; b = s[Math.floor(s.length * 0.96)]; if (!(b > a)) return [round3(a)];
      n = step((b - a) / 6); for (i = Math.floor(a / n) + 1; i * n < b && out.length < 6; i++) out.push(+(i * n).toPrecision(8)); return out;
    }
    // The values that the parts carry. The same name in several parts is one value: one set of classes, one legend. A grade of the holes with that name shares its classes too.
    function groups(models) { // [{name, type, parts: {number of the part: number of its data}}]
      var out = [], at = {}; models.forEach(function (m, i) {
        m.data.forEach(function (d, j) { var k = d.type + ' ' + d.name.trim().toLowerCase(), F = at[k]; if (d.type === 'text') return; if (!F || F.parts[i] !== undefined) { F = at[k] = { name: d.name.trim() || (d.type === 'color' ? 'Colours in the file' : 'Value'), type: d.type, parts: {} }; out.push(F); } F.parts[i] = j; });
      }); return out;
    }
    function fields(D) {
      var out = groups(D.parts.map(function (p) { return p.m; })), per = Math.max(200, 20000 / Math.max(1, D.parts.length)), plain = function (s) { return s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/ (g t|gpt|ppm|ppb|pct)$/, ''); };
      D.parts.forEach(function (p, i) {
        p.f = [];
        p.m.data.forEach(function (d, j) {
          var k = -1, F, v = d.values, q, st, c; out.some(function (g, a) { if (g.parts[i] === j) k = a; return k >= 0; }); if (k < 0) return; F = out[k]; p.f.push(k);
          if (!F.codes) { F.unit = ''; F.none = 0; F.all = []; F.codes = []; F.sum = []; F.map = {}; F.seen = {}; }
          if (d.type === 'number') { st = Math.max(1, Math.floor(v.length / per)); for (q = 0; q < v.length; q++) if (v[q] !== v[q]) F.none++; else if (q % st === 0) F.all.push(v[q]); }
          else if (d.type === 'class') {
            F.map[i] = d.names.map(function (n, a) { n = String(n); if (F.seen['$' + n] === undefined) { F.seen['$' + n] = F.codes.length; F.codes.push({ code: n, colour: d.colors && d.colors[a] || ROCKS[F.codes.length % ROCKS.length] }); F.sum.push(0); } return F.seen['$' + n]; });
            for (q = 0; q < v.length; q++) { c = v[q] >= 0 ? F.map[i][v[q]] : undefined; if (c === undefined) F.none++; else F.sum[c]++; }
          }
        });
      });
      out.forEach(function (F) {
        if (F.type !== 'number') return; F.neg = F.all.some(function (x) { return x < 0; }); F.auto = anyCuts(F.all); F.all.sort(function (a, b) { return a - b; }); F.top = F.all.length ? F.all[Math.floor(F.all.length * 0.99)] : 0;
        D.grades.forEach(function (g, j) { if (F.twin === undefined && plain(g.name) === plain(F.name) && F.top > g.top / 30 && F.top < g.top * 30) F.twin = j; });
      });
      return out;
    }
    // How a part looks at first: its own colour; blocks, points and boreholes by their first value; the ground, and what holds something else, see-through.
    function partLook(D, p, i) {
      var m = p.m, get = function (y) { return p.f.filter(function (j) { return D.fields[j].type === y; })[0]; }, num = get('number'), cls = get('class'), col = get('color'), val = num === undefined ? cls : num, s = { off: 0, c: m.color || QUIET[i % QUIET.length], a: 0, by: -1 }, v, n, q, F, area = function (b) { return (b.hi[0] - b.lo[0]) * (b.hi[1] - b.lo[1]); }, low = false, holds = false;
      if (m.kind === 'blocks') {
        s.by = val !== undefined ? val : col !== undefined ? col : -1; if (num === undefined) return s;
        F = D.fields[num]; v = m.data[F.parts[i]].values; s.ff = num; s.min = F.auto.length ? F.auto[0] : null;
        F.auto.some(function (c) { n = 0; for (q = 0; q < v.length; q++) if (v[q] >= c) n++; if (n > v.length * 0.15) return false; if (n > v.length * 0.002) s.min = c; return true; }); return s;
      }
      if (col !== undefined) s.by = col; else if (val !== undefined && (m.kind === 'points' || m.hole || D.parts.length === 1)) s.by = val;
      if (m.kind !== 'surface') return s;
      D.parts.concat(D.holes.length ? [{ lo: D.ho.lo, hi: D.ho.hi, hole: 1 }] : []).forEach(function (b) {
        if (b === p) return; var in2 = [0, 1].every(function (k) { return b.lo[k] + b.hi[k] > 2 * p.lo[k] && b.lo[k] + b.hi[k] < 2 * p.hi[k]; }), t = 0.02 * Math.max(p.hi[2] - p.lo[2], p.hi[0] - p.lo[0]); if (b.hole && [0, 1, 2].every(function (k) { return b.lo[k] < p.hi[k] && b.hi[k] > p.lo[k]; })) holds = true;
        if (in2 && b.lo[2] + b.hi[2] < p.lo[2] + p.hi[2]) low = true; if (b.hole && in2) holds = true; else if (in2 && [0, 1, 2].every(function (k) { return b.lo[k] > p.lo[k] - t && b.hi[k] < p.hi[k] + t; }) && area(b) < area(p) * 0.98) holds = true;
      });
      s.a = m.flat > 0.8 && low ? 0.7 : holds ? 0.5 : 0; return s;
    }
    // the box around everything that can be seen, and the places that a view of it must hold
    function bounds(D, L) {
      var l = []; if (D.holes.length && !(L && L.nohole)) l.push(D.ho); D.parts.forEach(function (p, i) { if (!L || !L.parts[i].off) l.push(p); }); if (!l.length) l = (D.holes.length ? [D.ho] : []).concat(D.parts);
      D.lo = [1e15, 1e15, 1e15]; D.hi = [-1e15, -1e15, -1e15]; D.pts = [];
      l.forEach(function (q) { var k; for (k = 0; k < 3; k++) { D.lo[k] = Math.min(D.lo[k], q.lo[k]); D.hi[k] = Math.max(D.hi[k], q.hi[k]); } for (k = 0; k < q.pts.length; k++) D.pts.push(q.pts[k]); });
      var d = [0, 1, 2].map(function (k) { return D.hi[k] - D.lo[k]; }); D.size = Math.max(D.holes.length ? 1 : 1e-3, Math.sqrt(dot(d, d))); D.mid = [0, 1, 2].map(function (k) { return (D.hi[k] + D.lo[k]) / 2; });
    }

    // ---------- camera and picking ----------
    // The viewer looks towards azimuth az, down by `dip` degrees. Rows: right, up, back (towards the viewer).
    function axes(az, dip) {
      var a = az * RAD, p = dip * RAD, sa = Math.sin(a), ca = Math.cos(a), sp = Math.sin(p), cp = Math.cos(p);
      return [[ca, -sa, 0], [sa * sp, ca * sp, cp], [-sa * cp, -ca * cp, sp]];
    }
    // One camera for both kinds of view. c = {az, dip, vh: height of the view at the target, t: target, p: 0 flat .. 1 perspective}.
    // x, y in pixels from the top left; w is the size factor: 1 at the target, less when nearer.
    var LENS = 2 * Math.tan(14 * RAD);
    function projector(c, W, Hh, vex) {
      var R = axes(c.az, c.dip), k = c.p * LENS / c.vh, s = Hh / c.vh, tx = c.t[0], ty = c.t[1], tz = c.t[2] * vex;
      var f = function (x, y, z, o) {
        x -= tx; y -= ty; z = z * vex - tz; o = o || [0, 0, 0, 0];
        var ez = R[2][0] * x + R[2][1] * y + R[2][2] * z, w = 1 - k * ez, i = s / (w > 1e-3 ? w : 1e-3);
        o[0] = W / 2 + (R[0][0] * x + R[0][1] * y) * i; o[1] = Hh / 2 - (R[1][0] * x + R[1][1] * y + R[1][2] * z) * i; o[2] = w; o[3] = ez;
        return o;
      };
      f.R = R; f.k = k; f.s = s;
      return f;
    }
    // Nearest point to (x, y) on a line seen from A to B, each [px, py, w]. Gives the distance in pixels and the share of the
    // real length, which is not the share of the length on the screen when one end is further away.
    function near(A, B, x, y) {
      var dx = B[0] - A[0], dy = B[1] - A[1], l = dx * dx + dy * dy, u = l ? clamp(((x - A[0]) * dx + (y - A[1]) * dy) / l, 0, 1) : 0;
      return { d: Math.sqrt(Math.pow(A[0] + dx * u - x, 2) + Math.pow(A[1] + dy * u - y, 2)), t: u * A[2] / ((1 - u) * B[2] + u * A[2]), u: u };
    }

    // ---------- the data, ready to draw ----------
    function prepare(data) {
      var D = { data: data, holes: [], lo: [1e15, 1e15, 1e15], hi: [-1e15, -1e15, -1e15], nv: 0 }, i, pts = [], s, d;
      data.holes.forEach(function (q) {
        var n = q.path.length, h = { id: String(q.id), q: q, n: n, at: D.nv, total: q.total, X: new Float64Array(n), Y: new Float64Array(n), Z: new Float64Array(n), D: new Float64Array(n), T: new Float32Array(n * 3) }, i, a, b, l;
        for (i = 0; i < n; i++) {
          a = q.path[i]; h.X[i] = a[0]; h.Y[i] = a[1]; h.Z[i] = a[2];
          h.D[i] = q.depth ? q.depth[i] : i ? h.D[i - 1] + Math.sqrt(Math.pow(a[0] - h.X[i - 1], 2) + Math.pow(a[1] - h.Y[i - 1], 2) + Math.pow(a[2] - h.Z[i - 1], 2)) : 0;
          for (l = 0; l < 3; l++) { D.lo[l] = Math.min(D.lo[l], a[l]); D.hi[l] = Math.max(D.hi[l], a[l]); }
        }
        if (!(h.total > 0)) h.total = h.D[n - 1];
        for (i = 0; i < n; i++) { // direction at each point: the mean of the two pieces that meet there
          a = Math.max(0, i - 1); b = Math.min(n - 1, i + 1);
          var v = [h.X[b] - h.X[a], h.Y[b] - h.Y[a], h.Z[b] - h.Z[a]];
          if (i > 0 && i < n - 1) {
            var m = [h.X[i] - h.X[a], h.Y[i] - h.Y[a], h.Z[i] - h.Z[a]], w = [h.X[b] - h.X[i], h.Y[b] - h.Y[i], h.Z[b] - h.Z[i]], lm = Math.sqrt(dot(m, m)) || 1, lw = Math.sqrt(dot(w, w)) || 1;
            v = [m[0] / lm + w[0] / lw, m[1] / lm + w[1] / lw, m[2] / lm + w[2] / lw];
          }
          l = Math.sqrt(dot(v, v)); if (!l) { v = [0, 0, -1]; l = 1; }
          h.T[i * 3] = v[0] / l; h.T[i * 3 + 1] = v[1] / l; h.T[i * 3 + 2] = v[2] / l;
        }
        D.nv += n; D.holes.push(h);
      });
      s = Math.max(1, Math.ceil(D.nv / 6000));
      D.holes.forEach(function (h) { for (i = 0; i < h.n; i += i + s < h.n || i === h.n - 1 ? s : h.n - 1 - i) pts.push([h.X[i], h.Y[i], h.Z[i]]); });
      D.ho = { lo: D.lo, hi: D.hi, pts: pts }; D.parts = []; if (D.holes.length) bounds(D); D.hs = D.size; s = data.origin || ZERO; i = {};
      D.parts = (data.models || []).map(function (m, j) {
        var at = [0, 1, 2].map(function (k) { return m.o[k] - s[k]; }), p = { m: m, kind: m.kind, at: at, lo: m.lo.map(function (c, k) { return c + at[k]; }), hi: m.hi.map(function (c, k) { return c + at[k]; }), pts: [], name: m.name.trim() || KIND[m.kind][0] + ' ' + (j + 1) }, k;
        for (k = 0; k < m.pts.length; k += 3) p.pts.push([m.pts[k] + at[0], m.pts[k + 1] + at[1], m.pts[k + 2] + at[2]]);
        i[p.name] = (i[p.name] || 0) + 1; return p;
      });
      d = {}; D.parts.forEach(function (p) { if (i[p.name] < 2) return; p.name += ' (' + KIND[p.kind][0].toLowerCase() + ')'; d[p.name] = (d[p.name] || 0) + 1; if (d[p.name] > 1) p.name += ' ' + d[p.name]; }); // two parts with one name
      bounds(D); D.all = D.size; if (!D.holes.length) D.hs = D.size;
      D.gap = spacing(D.holes);
      D.grades = (data.grades || []).map(function (g) {
        var v = [], j;
        g.per.forEach(function (l) { for (j = 2; j < l.length; j += 3) if (l[j] > 0) v.push(l[j]); });
        var c = g.cuts && g.cuts.length ? g.cuts.slice() : cutoffs(v);
        v.sort(function (a, b) { return a - b; });
        return { name: g.name, unit: g.unit || '', per: g.per, gap: bare(D.holes, g.per), auto: c, top: v.length ? Math.max(c[c.length - 1] || 0, v[Math.min(v.length - 1, Math.floor(v.length * 0.99))]) : 1, n: v.length };
      });
      D.rocks = (data.rocks || []).map(function (r) {
        var sum = r.codes.map(function () { return 0; }), j;
        r.per.forEach(function (l) { for (j = 0; j < l.length; j += 3) sum[l[j + 2]] += l[j + 1] - l[j]; });
        return { name: r.name, codes: r.codes, per: r.per, gap: bare(D.holes, r.per), sum: sum, order: sum.map(function (v, k) { return k; }).sort(function (a, b) { return sum[b] - sum[a]; }) };
      });
      D.fields = fields(D);
      return D;
    }
    // how many metres of all the holes no interval covers
    function bare(holes, per) { var m = 0; holes.forEach(function (h, k) { var l = per[k] || [], end = h.D[h.n - 1], i, at = 0, s = 0; for (i = 0; i < l.length; i += 3) { s += Math.max(0, Math.min(end, l[i + 1]) - Math.max(at, l[i])); at = Math.max(at, l[i + 1]); } if (end - s > 0.011) m += end - s; }); return m; }
    // the usual distance from a collar to its nearest neighbour
    function spacing(holes) {
      var out = [], n = holes.length, st = Math.max(1, Math.floor(n / 400)), i, j, d, m;
      if (n < 2) return n ? holes[0].total : 1;
      for (i = 0; i < n; i += st) { m = 1e30; for (j = 0; j < n; j++) if (j !== i) { d = Math.pow(holes[i].X[0] - holes[j].X[0], 2) + Math.pow(holes[i].Y[0] - holes[j].Y[0], 2); if (d > 1 && d < m) m = d; } if (m < 1e30) out.push(Math.sqrt(m)); }
      return out.length ? out.sort(function (a, b) { return a - b; })[out.length >> 1] : holes[0].total;
    }
    function seg(h, d) { var a = 0, b = h.n - 2, m; while (a < b) { m = (a + b + 1) >> 1; if (h.D[m] <= d) a = m; else b = m - 1; } return a; }
    // place and direction at a depth: o = [x, y, z, tx, ty, tz]
    function locate(h, d, o) {
      var i = seg(h, d), l = h.D[i + 1] - h.D[i], f = l > 0 ? clamp((d - h.D[i]) / l, 0, 1) : 0, j = i * 3, T = h.T;
      o[0] = h.X[i] + (h.X[i + 1] - h.X[i]) * f; o[1] = h.Y[i] + (h.Y[i + 1] - h.Y[i]) * f; o[2] = h.Z[i] + (h.Z[i + 1] - h.Z[i]) * f;
      o[3] = T[j] + (T[j + 3] - T[j]) * f; o[4] = T[j + 1] + (T[j + 4] - T[j + 1]) * f; o[5] = T[j + 2] + (T[j + 5] - T[j + 2]) * f;
      return o;
    }
    // neighbouring intervals of one class become one piece: runs = [from, to, class, ...]
    function merge(per, cls) {
      var out = [], n = 0, i, a, b, c;
      for (i = 0; i < per.length; i += 3) {
        a = per[i]; b = per[i + 1]; c = cls(per[i + 2]);
        if (n && a < out[n - 2]) a = out[n - 2];
        if (b <= a + 1e-9) continue;
        if (n && out[n - 1] === c && a - out[n - 2] < 0.006) out[n - 2] = b; else { out.push(a, b, c); n += 3; }
      }
      return out;
    }

    H.clamp = clamp; H.step = step; H.fmt = fmt; H.trim = trim; H.grade = grade;
    H.dir = dir; H.desurvey = desurvey; H.arc = arc; H.path = path;
    H.palettes = PAL; H.rocks = ROCKS; H.colours = colours; H.classOf = classOf; H.cutoffs = cutoffs; H.best = best; H.hit = hit; H.merge = merge;
    H.pack = pack; H.unpack = unpack; H.axes = axes; H.projector = projector; H.near = near; H.prepare = prepare; H.locate = locate;
    H.ready = ready; H.pressed = pressed; H.buffers = buffers; H.packPart = packPart; H.unpackPart = unpackPart; H.inflate = inflate; H.stepFor = stepFor; H.cutMesh = cutMesh; H.cutGrid = cutGrid; H.rayMesh = rayMesh; H.rayGrid = rayGrid; H.edges = edges; H.unfold = unfold; H.anyCuts = anyCuts; H.sizeWords = sizeWords; H.partLook = partLook; H.quiet = QUIET; H.groups = groups; H.partSize = partSize;
    // ---------- styles of the view (they travel inside the saved file) ----------
    var CSS = [
      '.h3d,.h3d__set{--t:#e9eef0;--m:#a9b6bc;--l:rgba(255,255,255,.13);--p:rgba(14,21,24,.80);--f:rgba(255,255,255,.07);--a:#f4dea5;--g:#7cc4a3;box-sizing:border-box;font-size:13px;line-height:1.4;color:var(--t)}',
      '.h3d[data-bg=light]{--t:#14211f;--m:#4b5b63;--l:rgba(15,35,40,.17);--p:rgba(255,255,255,.88);--f:rgba(15,35,40,.06);--a:#8a5600;--g:#1b7a54}',
      '.h3d{position:relative;width:100%;height:100%;overflow:hidden;background:#121b1f;font-family:inherit;-webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent}',
      '.h3d[data-bg=light]{background:#f3f6f7}',
      '.h3d *,.h3d__set *{box-sizing:border-box}.h3d [hidden],.h3d__set [hidden]{display:none!important}',
      '.h3d canvas{position:absolute;left:0;top:0;width:100%;height:100%;display:block;margin:0;max-width:none}',
      '.h3d__gl{cursor:grab;outline:0;-webkit-touch-callout:none}.h3d__gl.is-drag{cursor:grabbing}.h3d__gl.is-hit{cursor:pointer}.h3d__gl:focus-visible{box-shadow:inset 0 0 0 2px var(--g)}',
      '.h3d__ink{pointer-events:none}',
      '.h3d button,.h3d__set button{font:inherit;color:inherit;background:none;border:0;margin:0;padding:0;cursor:pointer;text-align:inherit;letter-spacing:0}',
      '.h3d button:focus-visible,.h3d__set button:focus-visible,.h3d a:focus-visible,.h3d__set input:focus-visible,.h3d__set select:focus-visible{outline:2px solid var(--g);outline-offset:1px}',
      '.h3d__head{position:absolute;left:14px;top:12px;max-width:min(46%,30rem);pointer-events:none}.h3d__head b{display:block;font-size:15px;line-height:1.25;font-weight:650}.h3d__head span{display:block;color:var(--m);font-size:12px;margin-top:2px;white-space:pre-line}',
      '.h3d__key,.h3d__card,.h3d__tip,.h3d__bar,.h3d__hint,.h3d__sheet{background:var(--p);border:1px solid var(--l);border-radius:10px;-webkit-backdrop-filter:blur(7px);backdrop-filter:blur(7px)}',
      '.h3d__key{position:absolute;right:12px;top:12px;padding:7px 5px 6px;max-width:min(44%,15rem);max-height:calc(100% - 8.5rem);overflow:auto;font-size:12px;scrollbar-width:thin}',
      '.h3d__key button.h3d__kt{font-weight:650;gap:8px}.h3d__key .h3d__kt:not(:first-child){margin-top:6px}.h3d__kt:after{content:"";flex:none;width:6px;height:6px;margin:-3px 1px 0 auto;border-right:1.5px solid var(--m);border-bottom:1.5px solid var(--m);transform:rotate(45deg)}.h3d__kt[aria-expanded=false]:after{transform:rotate(-45deg);margin-top:0}',
      '.h3d__key button{display:flex;align-items:center;gap:7px;width:100%;padding:2px 6px;border-radius:6px;line-height:1.35}.h3d__key button:hover{background:var(--f)}.h3d__key i{flex:none;width:13px;height:13px;border-radius:4px;box-shadow:inset 0 0 0 1px rgba(255,255,255,.18)}.h3d[data-bg=light] .h3d__key i{box-shadow:inset 0 0 0 1px rgba(15,35,40,.28)}',
      '.h3d__key button[aria-pressed=false]{color:var(--m);text-decoration:line-through}.h3d__key button[aria-pressed=false] i{background:transparent!important;box-shadow:inset 0 0 0 1.5px var(--m)}.h3d__key button span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.h3d__bar{position:absolute;left:50%;bottom:calc(10px + var(--foot,0px));transform:translateX(-50%);display:flex;gap:1px;padding:3px;max-width:calc(100% - 12px)}',
      '.h3d__bar button{min-width:36px;height:34px;padding:0 10px;border-radius:7px;display:flex;align-items:center;justify-content:center;white-space:nowrap;font-size:12.5px}.h3d__bar button:hover{background:var(--f)}.h3d__bar button[aria-pressed=true]{background:var(--f);color:var(--a)}.h3d__bar button.is-icon{padding:0 7px}',
      '.h3d svg{width:19px;height:19px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round;display:block}',
      '.h3d__card{position:absolute;left:12px;width:min(17.5rem,calc(100% - 24px));padding:10px 12px;max-height:calc(100% - 9rem);overflow:auto;scrollbar-width:thin}.h3d__card h4{margin:0;font:inherit;font-weight:650;font-size:14px;padding-right:24px;overflow-wrap:anywhere}.h3d__card p{margin:4px 0 0;color:var(--m);font-size:12px}.h3d__card p b{color:var(--t);font-weight:600}',
      '.h3d__card .h3d__x{position:absolute;right:5px;top:5px;width:28px;height:28px;display:flex;align-items:center;justify-content:center;border-radius:7px;font-size:18px;color:var(--m)}.h3d__card .h3d__x:hover{background:var(--f);color:var(--t)}',
      '.h3d__card button.h3d__i{display:block;width:100%;padding:3px 7px;margin:3px 0 0;border-radius:6px;background:var(--f);font-size:12px}.h3d__card button.h3d__i:hover{box-shadow:inset 0 0 0 1px var(--l)}.h3d__card button.h3d__i b{color:var(--a);font-weight:650}.h3d__card small{display:block;margin-top:5px;color:var(--m);font-size:11px;line-height:1.35}',
      '.h3d__tip{position:absolute;left:0;top:0;padding:5px 9px;font-size:12px;pointer-events:none;max-width:17rem;z-index:3}.h3d__tip b{display:block;font-weight:650}.h3d__tip span{display:block;color:var(--m)}.h3d__tip span b{display:inline;color:var(--t)}',
      '.h3d__hint{position:absolute;left:50%;bottom:calc(58px + var(--foot,0px));transform:translateX(-50%);padding:6px 12px;font-size:12px;color:var(--t);pointer-events:none;width:max-content;max-width:calc(100% - 24px);text-align:center;transition:opacity .4s}.h3d__hint.is-off{opacity:0}',
      '.h3d__by{position:absolute;right:12px;bottom:5px;font-size:11px;color:var(--m);text-decoration:none}.h3d__by:hover{text-decoration:underline;color:var(--t)}',
      '.h3d__sheet{position:absolute;right:12px;top:12px;bottom:calc(56px + var(--foot,0px));width:min(19rem,calc(100% - 24px));overflow:auto;padding:12px 14px;z-index:4;background:var(--p);scrollbar-width:thin}',
      '.h3d__msg{position:absolute;left:0;right:0;top:50%;transform:translateY(-50%);padding:0 24px;text-align:center;color:var(--t);font-size:14px}.h3d__msg button{margin-top:10px;padding:8px 14px;border-radius:8px;background:var(--f);border:1px solid var(--l)}',
      '.h3d.is-full{position:fixed;left:0;top:0;right:0;bottom:0;width:auto;height:auto;z-index:2147483000}',
      '.h3d.is-slim .h3d__key{right:6px;top:6px;font-size:11px;padding:5px 2px 4px;max-width:46%;max-height:46%}.h3d.is-slim .h3d__key i{width:11px;height:11px}.h3d.is-slim .h3d__key button{padding:2px 5px;gap:5px}.h3d.is-slim .h3d__head{left:10px;top:8px;max-width:50%}.h3d.is-slim .h3d__head b{font-size:13.5px}.h3d.is-slim .h3d__head span{font-size:11px}',
      '.h3d.is-slim .h3d__bar button{height:40px;min-width:38px;padding:0 9px}.h3d.is-slim .h3d__bar button.is-icon{padding:0 6px}.h3d.is-slim.is-own .h3d__bar .h3d__fs{display:none}.h3d.is-slim .h3d__card{left:6px;right:6px;width:auto;top:auto!important;bottom:calc(60px + var(--foot,0px));max-height:44%}.h3d.is-slim .h3d__card .h3d__x{width:36px;height:36px;right:2px;top:2px}.h3d.is-slim .h3d__card button.h3d__i{padding:6px 8px}.h3d.is-slim .h3d__sheet{left:6px;right:6px;top:30%;width:auto;bottom:calc(60px + var(--foot,0px))}.h3d.is-slim .h3d__by{right:0;left:0;text-align:center}.h3d.is-slim .h3d__hint{bottom:calc(126px + var(--foot,0px))}.h3d.is-tiny .h3d__bar button{padding:0 5px;min-width:33px}.h3d.is-tiny .h3d__bar button.is-icon{padding:0 4px}',
      // the settings, on the page or in the sheet
      '.h3d__set{display:grid;gap:9px;font-size:13px}.h3d__set>div,.h3d__set>label{min-width:0}.h3d__set .h3d__h{margin:6px 0 -3px;font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:var(--m);font-weight:650}.h3d__set .h3d__h:first-child{margin-top:0}',
      '.h3d__set label.h3d__f,.h3d__set div.h3d__f{display:grid;grid-template-columns:minmax(0,5.9rem) minmax(0,1fr);gap:4px 8px;align-items:center;margin:0;font-size:13px;color:var(--t);font-weight:400}.h3d__set .h3d__w{grid-template-columns:3.2rem minmax(0,1fr)}.h3d__set .h3d__f>span:first-child{color:var(--m)}.h3d__set .h3d__f output{color:var(--t);font-variant-numeric:tabular-nums}',
      '.h3d__set select,.h3d__set input[type=text],.h3d__set input[type=search]{font:inherit;font-size:13px;color:var(--t);background:var(--f);border:1px solid var(--l);border-radius:7px;height:32px;padding:0 8px;width:100%;min-width:0;margin:0}.h3d__set select option{color:#14211f;background:#fff}.h3d__set input::placeholder{color:var(--m);opacity:1}',
      '.h3d__set input[type=range]{width:100%;margin:0;accent-color:var(--g);height:24px;background:none}.h3d__set label.h3d__c{display:flex;gap:8px;align-items:center;margin:0;color:var(--t);font-size:13px;font-weight:400;cursor:pointer}.h3d__set input[type=checkbox]{width:16px;height:16px;margin:0;accent-color:var(--g);flex:none}',
      '.h3d__sl{display:grid;grid-template-columns:minmax(0,1fr) 4.1rem;gap:8px;align-items:center}.h3d__sl output{font-size:12px}',
      '.h3d__seg{display:flex;border:1px solid var(--l);border-radius:7px;overflow:hidden}.h3d__seg button{flex:1 1 auto;padding:0 6px!important;height:30px;text-align:center!important;font-size:12.5px!important}.h3d__seg button+button{border-left:1px solid var(--l)!important}.h3d__seg button[aria-pressed=true]{background:var(--f)!important;color:var(--a)!important;font-weight:600}',
      '.h3d__cuts{display:flex;align-items:center;gap:0;margin-top:1px}.h3d__cuts i{flex:1 1 6px;min-width:5px;height:12px;border-radius:3px}.h3d__cuts input[type=text]{flex:0 1 3.1rem;padding:0 2px!important;height:28px!important;text-align:center;margin:0 2px!important;font-size:12px!important}',
      '.h3d__set small{color:var(--m);font-size:11.5px;line-height:1.35;display:block}.h3d__link{color:var(--a)!important;text-decoration:underline;font-size:12px!important}.h3d__set .h3d__wide{grid-column:1/-1}.h3d__go{height:30px;border:1px solid var(--l)!important;border-radius:7px;padding:0 10px!important;font-size:12.5px!important}.h3d__go:hover{background:var(--f)!important}',
      // the list of the parts of a model
      '.h3d__set svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round;display:block}.h3d__pl{display:grid;gap:1px;max-height:17.5rem;overflow:auto;scrollbar-width:thin;margin:0 -5px}',
      '.h3d__pr{display:grid;grid-template-columns:26px 20px minmax(0,1fr) 52px 26px;gap:4px;align-items:center;border-radius:7px;padding:1px 3px}.h3d__pr:hover{background:var(--f)}.h3d__pr>i{width:20px;height:14px;border-radius:4px}.h3d__ph,.h3d__ph:hover{background:none;padding-bottom:0}.h3d__ph small{grid-column:4/6;color:var(--m);font-size:11px;line-height:1.1}.h3d__pr.is-on{background:var(--f);box-shadow:inset 0 0 0 1px var(--l)}.h3d__pr.is-off .h3d__nm{color:var(--m)}.h3d__pr.is-off input{opacity:.4}',
      '.h3d__set .h3d__e{width:26px;height:26px;display:flex;align-items:center;justify-content:center;border-radius:6px;color:var(--m)}.h3d__set .h3d__e:hover{background:var(--f);color:var(--t)}.h3d__set .h3d__e[aria-pressed=true]{color:var(--t)}.h3d__set .h3d__nm{height:28px;padding:0 3px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.h3d__pr input[type=color]{width:20px;height:20px;padding:0;margin:0;border:1px solid var(--l);border-radius:5px;background:none;cursor:pointer;-webkit-appearance:none;appearance:none;overflow:hidden}.h3d__pr input::-webkit-color-swatch-wrapper{padding:0}.h3d__pr input::-webkit-color-swatch{border:0}.h3d__pr input::-moz-color-swatch{border:0}.h3d__set .h3d__pr input[type=range]{height:20px}.h3d__pr input.is-by::-webkit-color-swatch{opacity:0}.h3d__pr input.is-by::-moz-color-swatch{opacity:0}',
      '.h3d__more{display:grid;gap:8px;padding:9px 10px;border:1px solid var(--l);border-radius:8px}.h3d__pn{margin:0}.h3d__pn b{display:block;font-weight:650;overflow-wrap:anywhere}.h3d__two{display:flex;gap:6px}.h3d__two>*{flex:1 1 0!important;min-width:0;text-align:center!important}.h3d__card .h3d__two{margin-top:9px}.h3d__sm{margin:-2px 0 0;font-size:12px;color:var(--m)}.h3d__key p{margin:0;padding:0 6px 3px 26px;color:var(--m);font-size:11px;line-height:1.3}.h3d__key p.h3d__kn{display:flex;align-items:center;gap:7px;padding:2px 6px;font-size:inherit;line-height:1.35}.h3d.is-slim .h3d__key p.h3d__kn{padding:2px 5px;gap:5px}.h3d .h3d__key p.h3d__kn i{height:5px;border-radius:2px}',
      '@media (max-width:370px){.h3d__set .h3d__pr{grid-template-columns:30px 24px minmax(0,1fr) 30px}.h3d__pr input[type=range],.h3d__pr>span,.h3d__ph{display:none!important}}',
      '@media (pointer:coarse){.h3d__key button,.h3d__key p.h3d__kn{min-height:26px}.h3d__pr{grid-template-columns:34px 26px minmax(0,1fr) 60px 34px;padding:3px}.h3d__set .h3d__e{width:34px;height:34px}.h3d__pr input[type=color]{width:26px;height:26px}.h3d__set select,.h3d__set input[type=text],.h3d__set input[type=search]{font-size:16px;height:38px}.h3d__seg button{height:36px}.h3d__cuts input[type=text]{font-size:13px!important;height:34px!important}}'
    ].join('\n');

    var ICON = {
      home: '<svg viewBox="0 0 20 20"><path d="M10 2.6 16.8 6.4v7.4L10 17.4 3.2 13.8V6.4z"/><path d="M3.2 6.4 10 10.1l6.8-3.7M10 10.1v7.3"/></svg>',
      turn: '<svg viewBox="0 0 20 20"><path d="M16.6 11.2c-.9 1.6-3.5 2.7-6.6 2.7-4 0-7.2-1.8-7.2-4S6 5.900 10 5.900c2 0 3.900.5 5.200 1.200"/><path d="m15.800 3.800.2 3.600-3.500.4"/></svg>',
      full: '<svg viewBox="0 0 20 20"><path d="M3.500 7.500v-4h4M12.500 3.500h4v4M16.500 12.500v4h-4M7.500 16.500h-4v-4"/></svg>',
      eye: '<svg viewBox="0 0 20 20"><path d="M2.500 10S5.200 4.900 10 4.900 17.500 10 17.500 10 14.800 15.100 10 15.100 2.500 10 2.500 10z"/><circle cx="10" cy="10" r="2.300"/></svg>',
      shut: '<svg viewBox="0 0 20 20"><path d="M4 10.500c1.500 2.300 3.500 3.600 6 3.600s4.500-1.300 6-3.600M5.300 13l-1.600 1.900M10 14.100v2.500M14.700 13l1.600 1.900"/></svg>',
      only: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="5"/><path d="M10 2.500V7M10 13v4.500M2.500 10H7M13 10h4.500"/></svg>',
      set: '<svg viewBox="0 0 20 20"><path d="M3 6h7M14 6h3M3 14h3M10 14h7"/><circle cx="12" cy="6" r="2"/><circle cx="8" cy="14" r="2"/></svg>',
      shot: '<svg viewBox="0 0 20 20"><path d="M3 6.500h3l1.400-2h5.200l1.400 2h3v9.500H3z"/><circle cx="10" cy="11" r="2.900"/></svg>'
    };

    // ---------- drawing programs ----------
    // p: place in the project's units from the local origin; e: the same seen by the viewer (x right, y up, z towards the viewer)
    var VS = [
      'uniform mat3 uR; uniform vec3 uT, uK, uW; uniform vec2 uS; uniform float uV;',
      'vec3 eye(vec3 p) { return uR * (vec3(p.xy, p.z * uV) - uT); }',
      'vec4 clip(vec3 e) { return vec4(e.xy * uS, uK.y + uK.z * e.z, 1. - uK.x * e.z); }',
      'float px(float z) { return uW.z * (1. - uK.x * z); }',
      'float rad(float s, float z) { return s * max(uW.x, uW.y * px(z)); }',
      'void frame(vec3 t, float s, out vec3 a, out vec3 b) { float m = -1. / (s + t.z), n = t.x * t.y * m; a = vec3(1. + s * t.x * t.x * m, s * n, -s * t.x); b = vec3(n, s + t.y * t.y * m, -t.y); }',
      'const vec4 GONE = vec4(2., 2., 2., 1.);'
    ].join('\n') + '\n';
    var FS = [
      'uniform vec3 uN, uBg, uHc, uFog; uniform vec2 uC; uniform float uM;',
      'varying vec4 vN; varying vec3 vP, vC; varying float vZ;',
      'void main() {',
      '  if (uC.y >= 0. && abs(dot(uN, vP) - uC.x) > uC.y) discard;',
      '  float f = clamp((uFog.x - vZ) * uFog.y, 0., 1.) * uFog.z * .2;',
      '  if (uM > .5) { FRAG = vec4(mix(uHc, uBg, f), uM > 1.5 ? .5 : 1.); return; }',
      '  if (!gl_FrontFacing) { FRAG = vec4(mix(vC * .94, uBg, f), 1.); return; }',     // the inside of a hole that the slice cuts open
      // vN.w is 1 on the side that faces the viewer and 0 at the edge. The middle keeps the colour of the legend; light and shade are only towards the edges
      '  float s = dot(normalize(vN.xyz).xy, vec2(.6, -.8)), d = mix(.42 - .27 * clamp(s, -.6, 1.), 1., smoothstep(0., .9, vN.w)), g = (vN.w - .86) * 13.;',
      '  FRAG = vec4(mix(min(vC * d + .13 * exp(-g * g) * clamp(-s * 4., 0., 1.), 1.), uBg, f), 1.);',
      '}'
    ].join('\n');
    var SHADERS = {
      tube: [['aQ', 'iA', 'iB', 'iU', 'iV', 'iC'], [
        'attribute vec3 aQ, iA, iB; attribute vec4 iU, iV, iC; uniform float uH, uX, uQ;',
        'varying vec4 vN; varying vec3 vP, vC; varying float vZ;',
        'void main() {',
        '  vec3 p = mix(iA, iB, aQ.z), t = normalize(mix(iU.xyz, iV.xyz, aQ.z) * vec3(1., 1., uV)), a, b, e = eye(p);',
        '  frame(t, iU.z + iV.z >= 0. ? 1. : -1., a, b);',
        '  vec3 n = a * aQ.x + b * aQ.y, w = normalize(vec3(-uK.x * e.xy, 1. - uK.x * e.z)), q = uR * t; float r = rad(iC.a * uX, e.z) + uH * px(e.z);',
        '  vP = p + n * r * uQ * vec3(1., 1., 1. / uV); vN = vec4(uR * n, 0.); vN.w = dot(vN.xyz, w) / max(length(w - q * dot(q, w)), .05) * mix(.5, 1., uQ); vC = iC.rgb; e += vN.xyz * r; vZ = e.z;',
        '  gl_Position = iC.a > 0. ? clip(e) : GONE;',
        '}'].join('\n'), FS],
      lid: [['aQ', 'iA', 'iU', 'iC'], [
        'attribute vec3 aQ, iA; attribute vec4 iU, iC; uniform float uX, uQ;',
        'varying vec4 vN; varying vec3 vP, vC; varying float vZ;',
        'void main() {',
        '  vec3 t = normalize(iU.xyz * vec3(1., 1., uV)), a, b, e = eye(iA);',
        '  frame(t, t.z >= 0. ? 1. : -1., a, b);',
        '  vec3 n = a * aQ.x + b * aQ.y; float r = rad(iC.a * uX, e.z);',
        '  vec3 f = uR * t * sign(iU.w); vN = vec4(f.z < 0. ? -f : f, 1.); vC = iC.rgb; vP = iA + n * r * uQ * vec3(1., 1., 1. / uV); e += uR * n * r; vZ = e.z;',
        '  gl_Position = iC.a > 0. ? clip(e) : GONE;',
        '}'].join('\n'), FS.replace('!gl_FrontFacing', 'false')],
      ball: [['aQ', 'iA', 'iC'], [
        'attribute vec3 aQ, iA; attribute vec4 iC; uniform float uX;',
        'varying vec4 vN; varying vec3 vP, vC; varying float vZ;',
        'void main() { vec3 e = eye(iA); vN = vec4(uR * aQ, 0.); vN.w = vN.z; vC = iC.rgb; vP = iA; e += vN.xyz * rad(iC.a * uX, e.z); vZ = e.z; gl_Position = clip(e); }'].join('\n'), FS.replace('!gl_FrontFacing', 'false')],
      bar: [['aQ', 'iA', 'iB', 'iU', 'iV', 'iC'], [
        'attribute vec3 aQ, iA, iB; attribute vec4 iU, iV, iC; uniform vec2 uB; uniform float uX;',
        'varying vec4 vN; varying vec3 vP, vC; varying float vZ;',
        'void main() {', // flat bars that always face the viewer: they stand off the hole on its right side
        '  vec3 p = mix(iA, iB, aQ.x), e = eye(p), t = normalize(uR * (mix(iU.xyz, iV.xyz, aQ.x) * vec3(1., 1., uV))), s = cross(normalize(vec3(-uK.x * e.xy, 1. - uK.x * e.z)), t);',
        '  float l = length(s); s = l < .02 ? vec3(1., 0., 0.) : s / l;',
        '  e += s * (rad(uX, e.z) + aQ.y * iC.a * max(uB.x, uB.y * px(e.z)));',
        '  vN = vec4(0., 0., 1., 1.); vC = iC.rgb; vP = p; vZ = e.z; gl_Position = iC.a > 0. ? clip(e) : GONE;',
        '}'].join('\n'), FS.replace('!gl_FrontFacing', 'true')],
      shade: [['aQ', 'iA', 'iB'], [
        'attribute vec3 aQ, iA, iB; uniform float uZ; varying vec3 vP;',
        'void main() { // the hole seen from above, drawn on the floor',
        '  vec3 p = mix(iA, iB, aQ.x); vP = p; vec2 d = iB.xy - iA.xy; float l = length(d), r = rad(1., 0.); d = l < .001 ? vec2(1., 0.) : d / l;',
        '  p.xy += d * r * (aQ.x * 2. - 1.) + vec2(-d.y, d.x) * r * aQ.y; p.z = uZ; gl_Position = clip(eye(p));',
        '}'].join('\n'),
        'uniform vec3 uN; uniform vec2 uC; uniform vec4 uI; varying vec3 vP; void main() { if (uC.y >= 0. && abs(dot(uN, vP) - uC.x) > uC.y) discard; FRAG = uI; }'],
      grid: [['aQ'], [
        'attribute vec3 aQ; uniform vec3 uO, uA, uB; uniform vec2 uL; varying vec2 vQ; varying vec3 vP;',
        'void main() { vQ = aQ.xy * uL; vP = uO + uA * vQ.x + uB * vQ.y; gl_Position = clip(eye(vP)); }'].join('\n'), [
        'uniform vec3 uN; uniform vec2 uC, uL, uE, uG; uniform vec4 uI; varying vec2 vQ; varying vec3 vP;',
        'float ln(vec2 q, float s) { vec2 g = q / s, w = fwidth(g), a = (1. - min(abs(fract(g - .5) - .5) / w, 1.)) * clamp(1.5 - w * 5., 0., 1.); return max(a.x, a.y); }',
        'void main() {',
        '  vec2 q = vQ + uE, w = fwidth(vQ), b = min(vQ, uL - vQ) / w; float a = max(ln(q, uG.x), ln(q, uG.y) * .34), i = 0.;',
        '  a = max(a, 1. - min(min(b.x, b.y), 1.));',
        '  if (uC.y >= 0. && abs(dot(uN, vP) - uC.x) < uC.y) i = .16;',                   // the strip of ground that the slice shows
        '  FRAG = vec4(uI.rgb, uI.a * (a + i + .05));',
        '}'].join('\n')],
      back: [['aQ'], 'attribute vec3 aQ; varying vec2 vQ; void main() { vQ = aQ.xy; gl_Position = vec4(aQ.xy * 2. - 1., 0., 1.); }',
        'uniform vec3 uTop, uLow; varying vec2 vQ; void main() { float r = length((vQ - vec2(.5, .62)) * vec2(1.05, 1.25)); FRAG = vec4(mix(uTop, uLow, smoothstep(.05, .95, r)) + (fract(sin(dot(gl_FragCoord.xy, vec2(12.99, 78.23))) * 43758.5) - .5) / 255., 1.); }']
    };
    // The programs for models. GLASS: see-through things go to a sheet of their own as sums, so that their order does not matter
    // (weighted blending after McGuire and Bavoil, 2013): nothing flickers when the view turns.
    var MF = [
      'uniform vec3 uN, uBg, uFog, uHc, uUp; uniform vec2 uC, uDz; uniform float uAl, uHi, uLit;',
      'varying vec3 vP, vN; varying vec4 vC; varying float vZ;',
      'float haze() { return clamp((uFog.x - vZ) * uFog.y, 0., 1.) * uFog.z; }',
      'void slab() { if (uC.y >= 0. && abs(dot(uN, vP) - uC.x) > uC.y) discard; }',
      'void give(vec3 c, vec3 n, float s) {',
      '  float d = clamp(dot(n, vec3(-.36, .52, .775)), 0., 1.), r = pow(clamp(dot(n, vec3(-.191, .276, .942)), 0., 1.), 24.), a = 1. - pow(1. - uAl, 1. / max(abs(n.z), .3));',
      '  c = sqrt(c * c * mix(.2 + .13 * (dot(n, uUp) * .5 + .5) + .77 * d, 1., uLit)) + r * s;',
      '  c = mix(min(mix(c, uHc, uHi * (.16 + .8 * pow(1. - abs(n.z), 2.4))), 1.), uBg, haze());',
      '#ifdef GLASS',
      '  float w = a * exp2(-9. * clamp((uDz.x - vZ) * uDz.y, 0., 1.)); FRAG = vec4(c * w, a); oW = vec4(w);',
      '#else',
      '  FRAG = vec4(c, a);',
      '#endif',
      '}'
    ].join('\n') + '\n', MV = 'varying vec3 vP, vN; varying vec4 vC; varying float vZ;\n';
    var MODEL = {
      // aN: the direction, folded into two numbers. uNc > 0: the colour comes from the value at the place, class by class
      face: [['aP', 'aN', 'aC', 'aV'], 'attribute vec3 aP; attribute vec2 aN; attribute vec4 aC; attribute float aV; varying float vV;\n' + MV + [
        'void main() {',
        '  vec3 n = vec3(aN, 1. - abs(aN.x) - abs(aN.y)), e = eye(aP); if (n.z < 0.) n.xy = (1. - abs(n.yx)) * vec2(n.x < 0. ? -1. : 1., n.y < 0. ? -1. : 1.);',
        '  vP = aP; vN = uR * (n / vec3(1., 1., uV)); vC = aC; vV = aV; vZ = e.z; gl_Position = clip(e);',
        '}'].join('\n'), 'uniform float uNc, uCut[6]; uniform vec4 uCol[7], uNo; varying float vV;\n' + MF + [
        'void main() {',
        '  vec4 c = vC;',
        '  if (uNc > .5) {',
        '    float w = max(fwidth(vV), 1e-20); c = uCol[0];',
        '    for (int i = 0; i < 6; i++) if (float(i) + 1.5 < uNc) c = mix(c, uCol[i + 1], clamp((vV - uCut[i]) / w + .5, 0., 1.));',
        '    if (vV < -1e18) c = uNo;',
        '  }',
        '  if (c.a < .5) discard;',
        '  vec3 n = normalize(vN); give(c.rgb, gl_FrontFacing ? n : -n, .06);',
        '}'].join('\n')],
      // one side of a block; iC.a says which: 0 to 5 for the sides against and along the three directions of the grid
      cell: [['aQ', 'iA', 'iS', 'iC'], 'attribute vec3 aQ, iA; attribute vec2 iS; attribute vec4 iC; uniform mat3 uAx; varying vec2 vQ;\n' + MV + [
        'void main() {',
        '  float f = floor(iC.a * 255. + .5), s = mod(f, 2.) * 2. - 1.; vec3 p = iA, n;',
        '  if (f < 2.) { p.yz += aQ.xy * iS; n = uAx[0]; } else if (f < 4.) { p.xz += aQ.xy * iS; n = uAx[1]; } else { p.xy += aQ.xy * iS; n = uAx[2]; }',
        '  p = uAx * p; vec3 e = eye(p); vP = p; vN = uR * (n * s / vec3(1., 1., uV)); vC = vec4(iC.rgb, 1.); vQ = aQ.xy; vZ = e.z; gl_Position = clip(e);',
        '}'].join('\n'), 'varying vec2 vQ;\n' + MF + 'void main() { vec2 w = fwidth(vQ), b = min(vQ, 1. - vQ) / w; give(vC.rgb * (1. - .5 * clamp(1.6 - min(b.x, b.y), 0., 1.) * clamp(1.4 - max(w.x, w.y) * 5., 0., 1.)), normalize(vN), .03); }'],
      // a piece of a line: a ribbon that faces the viewer, shaded like a round rod with round ends
      stick: [['aQ', 'iA', 'iB', 'iC'], 'attribute vec3 aQ, iA, iB; attribute vec4 iC; uniform float uX; varying vec3 vL, vS, vF;\n' + MV + [
        'void main() {',
        '  float g = aQ.x * 2. - 1.; vec3 a = eye(iA), b = eye(iB), e = mix(a, b, aQ.x), v = normalize(vec3(-uK.x * e.xy, 1. - uK.x * e.z)), t = b - a; t -= v * dot(v, t);',
        '  float l = length(t), r = rad(iC.a * uX, e.z); t = l < 1e-6 ? vec3(0., 1., 0.) : t / l; vS = cross(v, t); vF = v;',
        '  vP = mix(iA, iB, aQ.x); vN = t; vC = vec4(iC.rgb, 1.); vZ = e.z; vL = vec3(aQ.y, aQ.x * l / r + g, l / r); gl_Position = clip(e + (vS * aQ.y + t * g) * r);',
        '}'].join('\n'), 'uniform float uEven; varying vec3 vL, vS, vF;\n' + MF + [
        'void main() {',
        '  slab(); float q = vL.y < 0. ? vL.y : max(vL.y - vL.z, 0.), k = 1. - vL.x * vL.x - q * q; if (k < 0.) discard;',
        '  if (uEven > .5) FRAG = vec4(mix(mix(vC.rgb, uHc, uHi * .8), uBg, haze()), 1.); else give(vC.rgb, normalize(vS * vL.x + vN * q + vF * sqrt(k)), .1);',
        '}'].join('\n')],
      ball2: [['aP', 'aC'], 'attribute vec3 aP; attribute vec4 aC; uniform float uX, uPr;\n' + MV + 'void main() { vec3 e = eye(aP); vP = aP; vN = e; vC = aC; vZ = e.z; gl_Position = clip(e); gl_PointSize = clamp(2. * rad(uX, e.z) / px(e.z), 1.5, 60.) * uPr; }',
        MF + 'void main() { slab(); vec2 q = gl_PointCoord * 2. - 1.; float k = 1. - dot(q, q); if (k < 0.) discard; give(vC.rgb * (.55 + .45 * min(k * 3., 1.)), vec3(q.x, -q.y, sqrt(k)), .12); }'],
      // the cut through blocks, and thin lines
      flat: [['aP', 'aC'], 'attribute vec3 aP; attribute vec4 aC; uniform float uMu, uPull;\n' + MV + 'void main() { vec3 e = eye(aP); vP = aP; vN = vec3(0.); vC = vec4(aC.rgb * uMu, aC.a); e += normalize(vec3(-uK.x * e.xy, 1. - uK.x * e.z)) * px(e.z) * uPull; vZ = e.z; gl_Position = clip(e); }',
        MF + 'void main() { FRAG = vec4(mix(vC.rgb, uBg, haze()), uAl); }'],
      mixer: [['aQ'], 'attribute vec3 aQ; varying vec2 vQ; void main() { vQ = aQ.xy; gl_Position = vec4(aQ.xy * 2. - 1., 0., 1.); }',
        'uniform sampler2D uA, uB, uD; varying vec2 vQ; void main() { vec3 s = texture(uA, vQ).rgb; vec4 g = texture(uB, vQ); float w = texture(uD, vQ).r; FRAG = vec4(w > 0. ? mix(g.rgb / w, s, g.a) : s, 1.); }']
    };
    var THEME = {
      dark: { top: '#223038', low: '#0b1215', mid: '#131d21', t: '#e9eef0', m: '#9fafb6', line: '#c9dadf', la: 0.2, shade: [0, 0, 0, 0.42], trace: '#c3d0d5', none: '#38424a', collar: '#ffffff', one: '#8fb4c2', gold: '#ffe3a0', halo: '#10191d' },
      light: { top: '#ffffff', low: '#dfe7ea', mid: '#f0f4f5', t: '#14211f', m: '#4b5b63', line: '#1d343d', la: 0.26, shade: [0.1, 0.18, 0.22, 0.17], trace: '#4c5c64', none: '#4c5c64', collar: '#17252c', one: '#3f7288', gold: '#c97b00', halo: '#f6f9f9' }
    };
    var WAYS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
    function way(az) { return WAYS[Math.round(((az % 360) + 360) % 360 / 45) % 8]; }
    function h(tag, at, kids) {
      var e = DOC.createElement(tag), k;
      for (k in at) {
        if (typeof at[k] === 'function') e['on' + k] = at[k];
        else if (k === 'text') e.textContent = at[k];
        else if (k === 'icon') e.innerHTML = ICON[at[k]];
        else if (at[k] !== false && at[k] !== null && at[k] !== undefined) e.setAttribute(k, at[k] === true ? '' : at[k]);
      }
      (kids ? [].concat(kids) : []).forEach(function (c) { if (c) e.appendChild(typeof c === 'string' ? DOC.createTextNode(c) : c); });
      return e;
    }
    function typed(s) { s = String(s).trim().replace(/\s/g, ''); return s === '' ? NaN : +(/^[1-9]\d{0,2}(,\d{3})+$/.test(s) ? s.replace(/,/g, '') : s.indexOf('.') < 0 ? s.replace(',', '.') : s.replace(/,/g, '')); }

    // the look to start with, worked out from the data
    function looks(D) {
      var wide = clamp(Math.min(D.hs / 90, D.gap * 0.26), D.hs / 1500, D.hs / 40);
      return {
        by: D.grades.length ? 'g' : D.rocks.length ? 'r' : 'n', g: 0, r: 0, side: 'none', sg: 0, sz: 1, pal: 'bright', cuts: {}, hide: {}, cut: {}, waste: 3,
        wide: +wide.toPrecision(2), px: 0, wpx: 7, fat: 1, vex: 1, bg: 'dark', names: 1, grid: 'floor', flat: 0, turn: 0,
        slice: { on: 0, kind: 'n', az: 0, pos: 0, half: round125(D.holes.length ? Math.max(D.gap * 0.5, D.hs / 80) : D.size / 80) },
        parts: D.parts.map(function (p, i) { return partLook(D, p, i); }), mesh: 0, psz: 1, nohole: 0 // models: see partLook()
      };
    }

    // ---------- the view ----------
    // el: the box to fill. data: see pack(). opts: {look, panel: element for the settings, file: true when the view is the whole page}
    H.create = function (el, data, opts) {
      opts = opts || {};
      var D, L, W = 0, Hh = 0, cam = { az: 0, dip: 20, vh: 100, t: [0, 0, 0], p: 1 }, goal = null, C, gl, two, ext, P = {}, B = {}, M = {}, BG, dead = false;
      var ver = 1, dirty = 3, queued = 0, moving = 0, slow = false, beat = { t: 0, ms: 16, late: 0, asked: 0 }, seen = true, turning = false, moved = false, S = { v: 0 }, sel = null, selAt = 0, hov = null, shown = {}, ui = {}, api = {}, lose = null, mod = null, uint = true, mute = false;
      var framed = false; try { framed = root.self !== root.top; } catch (e) { framed = true; }
      var free = !!opts.file && !framed, act = free, calm = !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches), touch = !!(root.matchMedia && root.matchMedia('(pointer:coarse)').matches);

      if (!DOC.getElementById('h3d-css')) DOC.head.appendChild(h('style', { id: 'h3d-css', text: CSS }));
      var box = h('div', { class: 'h3d' }), cv = h('canvas', { class: 'h3d__gl', tabindex: '0', role: 'application' }), ov = h('canvas', { class: 'h3d__ink', 'aria-hidden': 'true' }), cx = ov.getContext('2d');
      var head = h('div', { class: 'h3d__head' }), key = h('div', { class: 'h3d__key', role: 'group', 'aria-label': 'Legend. Press a row to hide or show it, press a heading to fold it' }), card = h('div', { class: 'h3d__card', hidden: true, 'aria-live': 'polite' });
      var bar = h('div', { class: 'h3d__bar', role: 'toolbar', 'aria-label': 'View' }), tip = h('div', { class: 'h3d__tip', hidden: true }), note = h('div', { class: 'h3d__hint is-off' }), sheet = h('div', { class: 'h3d__sheet', hidden: true });
      [cv, ov, head, key, card, bar, tip, note, sheet].forEach(function (e) { box.appendChild(e); });
      el.appendChild(box);

      // ---------- graphics ----------
      function start() {
        var o = { antialias: true, alpha: false, stencil: true, depth: true, preserveDrawingBuffer: false }, k;
        gl = null; two = opts.webgl !== 1;
        try { gl = two ? cv.getContext('webgl2', o) : null; } catch (e) { gl = null; }
        if (!gl) { two = false; try { gl = cv.getContext('webgl', o) || cv.getContext('experimental-webgl', o); } catch (e) { gl = null; } }
        if (!gl) return false;
        ext = two ? null : gl.getExtension('ANGLE_instanced_arrays');
        if (!two && (!ext || !gl.getExtension('OES_standard_derivatives'))) return false;
        P = {}; B = {}; M = {}; lose = gl.getExtension('WEBGL_lose_context');
        uint = two || !!gl.getExtension('OES_element_index_uint'); ui.stage = null; ui.flat = !two || opts.sheets === 0 || !(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
        for (k in SHADERS) P[k] = program(SHADERS[k]);
        M.box = mesh([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]); M.strip = mesh([0, -1, 0, 1, -1, 0, 0, 1, 0, 1, 1, 0]); M.ball = {};
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        return true;
      }
      function program(q, glass) {
        var p = gl.createProgram(), u = {}, i, n, a;
        var vh = two ? '#version 300 es\n#define attribute in\n#define varying out\n' : '', fh = two ? '#version 300 es\n#define varying in\nprecision highp float;\nlayout(location = 0) out vec4 oC;\n#define FRAG oC\n' + (glass ? '#define GLASS\nlayout(location = 1) out vec4 oW;\n' : '') : '#extension GL_OES_standard_derivatives : enable\n#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\n#define FRAG gl_FragColor\n';
        [[gl.VERTEX_SHADER, vh + VS + q[1]], [gl.FRAGMENT_SHADER, fh + q[2]]].forEach(function (s) {
          var x = gl.createShader(s[0]); gl.shaderSource(x, s[1]); gl.compileShader(x);
          if (!gl.getShaderParameter(x, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error('3D program: ' + gl.getShaderInfoLog(x));
          gl.attachShader(p, x);
        });
        q[0].forEach(function (name, j) { gl.bindAttribLocation(p, j, name); });
        gl.linkProgram(p);
        if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error('3D program: ' + gl.getProgramInfoLog(p));
        n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0;
        for (i = 0; i < n; i++) { a = gl.getActiveUniform(p, i); u[a.name] = gl.getUniformLocation(p, a.name); }
        return { p: p, u: u, a: q[0] };
      }
      function mesh(list) { var b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(list), gl.STATIC_DRAW); return { b: b, n: list.length / 3 }; }
      function ring(n, flat) { // the outline of a hole with n sides: as a sleeve, or as a flat lid
        var k = (flat ? 'l' : 'r') + n, v = [], i, a;
        if (M[k]) return M[k];
        for (i = 0; i <= n; i++) { a = i / n * 2 * Math.PI; if (flat) { if (i < n) v.push(Math.cos(a), Math.sin(a), 0); } else v.push(Math.cos(a), Math.sin(a), 1, Math.cos(a), Math.sin(a), 0); }
        return M[k] = mesh(v);
      }
      function globe(n) {
        var v = [], i, j;
        if (M.ball[n]) return M.ball[n];
        function pt(a, b) { var t = a / n * Math.PI, f = b / n * Math.PI; v.push(Math.sin(t) * Math.cos(f), Math.sin(t) * Math.sin(f), Math.cos(t)); }
        for (i = 0; i < n; i++) for (j = 0; j < 2 * n; j++) { pt(i, j); pt(i + 1, j); pt(i, j + 1); pt(i, j + 1); pt(i + 1, j); pt(i + 1, j + 1); }
        return M.ball[n] = mesh(v);
      }
      var LAY = { // where each number sits in one instance: [count, type, start]; f = float, b = signed byte, u = byte
        36: { iA: [3, 'f', 0], iB: [3, 'f', 12], iU: [4, 'b', 24], iV: [4, 'b', 28], iC: [4, 'u', 32] },
        20: { iA: [3, 'f', 0], iU: [4, 'b', 12], iC: [4, 'u', 16] },
        16: { iA: [3, 'f', 0], iC: [4, 'u', 12] },
        28: { iA: [3, 'f', 0], iB: [3, 'f', 12], iC: [4, 'u', 24] },
        24: { iA: [3, 'f', 0], iS: [2, 'f', 12], iC: [4, 'u', 20] }
      };
      function put3(p, shape, set, mode) {
        var i, q, n = p.a.length;
        if (set && (mute || !set.n)) return;
        gl.bindBuffer(gl.ARRAY_BUFFER, shape.b); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0); each(0, 0);
        if (set) {
          gl.bindBuffer(gl.ARRAY_BUFFER, set.b);
          for (i = 1; i < n; i++) { q = LAY[set.w][p.a[i]]; gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, q[0], q[1] === 'f' ? gl.FLOAT : q[1] === 'b' ? gl.BYTE : gl.UNSIGNED_BYTE, q[1] !== 'f', set.w, q[2]); each(i, 1); }
        }
        for (i = set ? n : 1; i < 6; i++) gl.disableVertexAttribArray(i);
        if (!set) gl.drawArrays(mode, 0, shape.n); else if (two) gl.drawArraysInstanced(mode, 0, shape.n, set.n); else ext.drawArraysInstancedANGLE(mode, 0, shape.n, set.n);
      }
      function each(i, d) { if (two) gl.vertexAttribDivisor(i, d); else ext.vertexAttribDivisorANGLE(i, d); }

      // ---------- from data to buffers ----------
      function block(n, w) { var a = new ArrayBuffer(Math.max(1, n) * w); return { a: a, f: new Float32Array(a), b: new Int8Array(a), u: new Uint8Array(a), n: 0, w: w }; }
      function tube(q, A, Z, c, s) {
        var i = q.n * 9, j = q.n * 36 + 24, k; q.n++;
        for (k = 0; k < 3; k++) { q.f[i + k] = A[k]; q.f[i + 3 + k] = Z[k]; q.b[j + k] = A[3 + k] * 127; q.b[j + 4 + k] = Z[3 + k] * 127; q.u[j + 8 + k] = c[k]; }
        q.u[j + 11] = s;
      }
      function lid(q, A, side, c, s) { var i = q.n * 5, j = q.n * 20 + 12, k; q.n++; for (k = 0; k < 3; k++) { q.f[i + k] = A[k]; q.b[j + k] = A[3 + k] * 127; q.u[j + 4 + k] = c[k]; } q.b[j + 3] = side * 127; q.u[j + 7] = s; }
      // from depth a to depth b, cut where the path bends; gives back both ends
      function piece(q, o, a, b, c, s) {
        var i = seg(o, a), A = locate(o, a, []), first = A, Z;
        while (i + 1 < o.n - 1 && o.D[i + 1] < b - 1e-6) { i++; if (o.D[i] > a + 1e-6) { Z = [o.X[i], o.Y[i], o.Z[i], o.T[i * 3], o.T[i * 3 + 1], o.T[i * 3 + 2]]; tube(q, A, Z, c, s); A = Z; } }
        Z = locate(o, b, []); tube(q, A, Z, c, s);
        return [first, Z];
      }
      function load(name, q) { // to the graphics card
        var o = B[name] || (B[name] = { b: gl.createBuffer() });
        gl.bindBuffer(gl.ARRAY_BUFFER, o.b); gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(q.a, 0, q.n * q.w), gl.STATIC_DRAW); o.n = q.n; o.w = q.w;
      }
      function cutsOf(g) { return L.cuts[g] && L.cuts[g].length ? L.cuts[g] : srcOf(g).auto; }
      function scale(g) { var c = cutsOf(g), x = colours(L.pal, c.length + 1, L.bg); return { cuts: c, hex: x, rgb: x.map(hex), n: x.length }; }
      function shut(kind, i) { return L.hide[kind + i] || {}; }
      function base() { // the thin line of every hole and the mark at every collar
        var T = THEME[L.bg], q = block(D.nv, 36), b = block(D.holes.length, 16), c = hex(T.trace), k = hex(T.collar);
        D.holes.forEach(function (o, i) { piece(q, o, 0, o.D[o.n - 1], c, 34); b.f[i * 4] = o.X[0]; b.f[i * 4 + 1] = o.Y[0]; b.f[i * 4 + 2] = o.Z[0]; b.u.set([k[0], k[1], k[2], 100], i * 16 + 12); b.n++; });
        load('line', q); load('ball', b);
      }
      function paint() { // what the colours and widths stand for
        var G = L.by === 'g' && D.grades[L.g], K = L.by === 'r' && D.rocks[L.r], src = G || K, col, wid, hid, cls, n = 0, q, e, sc, S1, top, o2, d2, b2, reach;
        if (src) {
          if (G) { sc = scale(L.g); col = sc.rgb; cls = function (v) { return classOf(v, sc.cuts); }; wid = col.map(function (c, i) { return L.fat && col.length > 1 ? Math.round(64 + 76 * i / (col.length - 1)) : 100; }); hid = shut('g', L.g); }
          else { col = K.codes.map(function (c) { return hex(c.colour); }); cls = function (v) { return v; }; wid = col.map(function () { return 100; }); hid = shut('r', L.r); }
          src.per.forEach(function (l) { n += l.length / 3; });
          q = block(n + D.nv, 36); e = block(2 * n + 2, 20);
          D.holes.forEach(function (o, k) {
            var r = merge(src.per[k], cls), i, a, b, c, E, end = o.D[o.n - 1], x, y; o.run = [];
            for (i = 0; i < r.length; i += 3) {
              c = r[i + 2]; a = Math.max(0, r[i]); b = Math.min(end, r[i + 1]);
              if (hid[c] || b <= a + 1e-9) continue;
              E = piece(q, o, a, b, col[c], wid[c]); o.run.push(a, b, wid[c]);
              x = i && !hid[r[i - 1]] && a - r[i - 2] < 0.006 ? wid[r[i - 1]] : 0; y = i + 3 < r.length && !hid[r[i + 5]] && r[i + 3] - b < 0.006 ? wid[r[i + 5]] : 0;
              if (x < wid[c]) lid(e, E[0], -1, col[c], wid[c]);
              if (y < wid[c]) lid(e, E[1], 1, col[c], wid[c]);
            }
          });
        } else {
          q = block(D.nv, 36); e = block(D.holes.length * 2, 20); col = hex(THEME[L.bg].one);
          D.holes.forEach(function (o) { var E = piece(q, o, 0, o.D[o.n - 1], col, 80); o.run = [0, o.D[o.n - 1], 80]; lid(e, E[0], -1, col, 80); lid(e, E[1], 1, col, 80); });
        }
        load('tube', q); load('lid', e);
        B.disc = B.disc || null; reach = 5 * L.sz; n = 0;
        S1 = L.side !== 'none' && D.grades[L.sg]; D.holes.forEach(function (o) { o.off = []; });
        if (S1) {
          sc = scale(L.sg); top = S1.top; hid = shut('g', L.sg); S1.per.forEach(function (l) { n += l.length / 3; });
          o2 = block(L.side === 'discs' ? n : 0, 36); d2 = block(L.side === 'discs' ? 2 * n : 0, 20); b2 = block(L.side === 'bars' ? n + D.nv : 0, 36);
          D.holes.forEach(function (o, k) {
            var l = S1.per[k], i, a, b, c, f, m, t, E, end = o.D[o.n - 1];
            for (i = 0; i < l.length; i += 3) {
              a = l[i]; b = Math.min(end, l[i + 1]); c = classOf(l[i + 2], sc.cuts);
              if (!(l[i + 2] > 0) || b <= a || hid[c]) continue;
              f = Math.min(1, l[i + 2] / top);
              if (L.side === 'bars') { piece(b2, o, a, b, sc.rgb[c], Math.max(1, Math.round(f * 255))); o.off.push(a, b, Math.max(1, Math.round(f * 255))); continue; }
              f = Math.sqrt(f); if (f * reach < 1.15) continue;                    // it would hide inside the hole
              m = (a + b) / 2; t = Math.min((b - a) * 0.3, L.wide * 0.28); o.off.push(m - t, m + t, Math.round(f * 255));
              E = [locate(o, m - t, []), locate(o, m + t, [])]; tube(o2, E[0], E[1], sc.rgb[c], Math.round(f * 255)); lid(d2, E[0], -1, sc.rgb[c], Math.round(f * 255)); lid(d2, E[1], 1, sc.rgb[c], Math.round(f * 255));
            }
          });
          load('disc', o2); load('dlid', d2); load('bar', b2);
        } else { ['disc', 'dlid', 'bar'].forEach(function (k) { if (B[k]) B[k].n = 0; }); }
        D.parts.forEach(function (p, i) { if (L.parts[i].off) p.hue = null; else skin(i); });
        picked();
      }
      function picked() { if (!gl) return; if (!sel) { if (B.sel) B.sel.n = 0; return; } var r = sel.run || [], q = block(2 * sel.n + r.length + 2, 36), c = [255, 255, 255], at = 0, i, end = sel.D[sel.n - 1]; for (i = 0; i < r.length; i += 3) { if (r[i] > at + 0.006) piece(q, sel, at, r[i], c, 34); piece(q, sel, r[i], r[i + 1], c, r[i + 2]); at = r[i + 1]; } if (end > at + 0.006) piece(q, sel, at, end, c, 34); load('sel', q); }

      // ---------- models: colours and buffers ----------
      function prog(k, glass) { var n = k + (glass ? '!' : ''); return P[n] || (P[n] = program(MODEL[k], glass)); }
      function keep(pt, name, kind, data) { var b = pt.g.b; if (b[name]) gl.deleteBuffer(b[name]); b[name] = gl.createBuffer(); gl.bindBuffer(kind, b[name]); gl.bufferData(kind, data, gl.STATIC_DRAW); }
      function drop(pt) { if (pt.g) for (var k in pt.g.b) gl.deleteBuffer(pt.g.b[k]); pt.g = null; }
      function keyOf(j) { return D.fields[j].twin === undefined ? 'f' + j : D.fields[j].twin; }           // under this name the classes are kept: a number for a grade of the holes
      function srcOf(k) { return typeof k === 'number' ? D.grades[k] : D.fields[+k.slice(1)]; }
      function hideOf(k) { return typeof k === 'number' ? 'g' + k : k; }
      function tone(j, i) { // the colours of a value: of each class, which ones are hidden, and the class of a number
        var F = D.fields[j], to, sc;
        if (F.type === 'class') { to = F.map[i]; return { rgb: F.codes.map(function (c) { return hex(c.colour); }), hid: L.hide['f' + j] || {}, of: function (v) { return v >= 0 && v < to.length ? to[v] : -1; } }; }
        sc = scale(keyOf(j)); return { rgb: sc.rgb, cuts: sc.cuts, hid: L.hide[hideOf(keyOf(j))] || {}, of: function (v) { return v === v ? classOf(v, sc.cuts) : -1; } };
      }
      function plainly(c) { // lines and points in the colour of the background would be lost: white becomes dark and black becomes light, as CAD programs do it
        var l = (c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11) / 255; return L.bg === 'light' && l > 0.86 ? [60, 72, 79] : L.bg !== 'light' && l < 0.13 ? [205, 212, 216] : c;
      }
      function skin(i) { // what the colours of a part stand for, as buffers
        var pt = D.parts[i], m = pt.m, s = L.parts[i], j = s.by, F = j >= 0 ? D.fields[j] : null, d = F ? m.data[F.parts[i]] : null, T = F && F.type !== 'color' ? tone(j, i) : null, own = m.kind === 'lines' || m.kind === 'points' ? plainly(hex(s.c)) : hex(s.c), g = pt.g || (pt.g = { b: {} }), v = d && d.values, t = m.t, n, a, f, u, k, c, q, e;
        pt.mark = (pt.mark || 0) + 1; pt.tone = T; pt.d = d;
        pt.raw = function (e) { // the value of one triangle, piece, point or block
          var a, b, c; if (d.on !== 'vertices' || m.kind === 'points') return v[e];
          if (m.kind === 'lines') { a = v[m.s[e * 2]]; b = v[m.s[e * 2 + 1]]; return d.type === 'number' ? (a + b) / 2 : a; }
          a = v[t[e * 3]]; b = v[t[e * 3 + 1]]; c = v[t[e * 3 + 2]]; return d.type === 'number' ? (a + b + c) / 3 : a === b || a === c ? a : b === c ? b : a;
        };
        pt.hue = function (e) { // and its colour; null when that class is hidden
          var k; if (!F) return own; if (T) { k = T.of(pt.raw(e)); return T.hid[k] ? null : T.rgb[k] || bareRgb(); }
          k = (d.on === 'vertices' && m.kind !== 'points' ? (t ? t[e * 3] : m.s[e * 2]) : e) * 3; return [v[k], v[k + 1], v[k + 2]];
        };
        if (m.kind === 'surface') {
          g.mode = !F ? 0 : d.on !== 'vertices' || F.type === 'class' ? 3 : F.type === 'number' ? 1 : 2; u = g.mode === 3 || !uint; n = u ? t.length : m.v.length / 3;
          if (g.un !== u) { // places and directions: each corner once, or three corners of its own for every triangle
            a = new ArrayBuffer(n * 16); f = new Float32Array(a); q = new Int16Array(a); for (k = 0; k < n; k++) { c = u ? t[k] : k; f[k * 4] = m.v[c * 3]; f[k * 4 + 1] = m.v[c * 3 + 1]; f[k * 4 + 2] = m.v[c * 3 + 2]; q[k * 8 + 6] = m.N[c * 2]; q[k * 8 + 7] = m.N[c * 2 + 1]; }
            keep(pt, 'v', gl.ARRAY_BUFFER, a); if (!u) keep(pt, 't', gl.ELEMENT_ARRAY_BUFFER, t); if (g.b.e) { gl.deleteBuffer(g.b.e); g.b.e = null; } g.un = u; g.n = n; g.val = g.rgb = -1;
          }
          if (g.mode === 1 && g.val !== j) { a = new Float32Array(n); for (k = 0; k < n; k++) { e = v[u ? t[k] : k]; a[k] = e === e ? e : -1e30; } keep(pt, 'x', gl.ARRAY_BUFFER, a); g.val = j; }
          if (g.mode === 2 && g.rgb !== j) { a = new Uint8Array(n * 4); for (k = 0; k < n; k++) { c = (u ? t[k] : k) * 3; a[k * 4] = v[c]; a[k * 4 + 1] = v[c + 1]; a[k * 4 + 2] = v[c + 2]; a[k * 4 + 3] = 255; } keep(pt, 'c', gl.ARRAY_BUFFER, a); g.rgb = j; }
          if (g.mode === 3) { a = new Uint8Array(n * 4); for (k = 0; k < m.n; k++) { c = pt.hue(k); if (c) for (e = k * 12; e < k * 12 + 12; e += 4) { a[e] = c[0]; a[e + 1] = c[1]; a[e + 2] = c[2]; a[e + 3] = 255; } } keep(pt, 'c', gl.ARRAY_BUFFER, a); g.rgb = -1; }
        } else if (m.kind === 'blocks') cells(pt, i, s, F, T, own);
        else if (m.kind === 'lines') {
          q = block(m.n, 28); f = m.hole ? 170 : 100; for (k = 0; k < m.n; k++) { c = pt.hue(k); if (!c) continue; a = m.s[k * 2] * 3; e = m.s[k * 2 + 1] * 3; n = q.n++ * 7; for (u = 0; u < 3; u++) { q.f[n + u] = m.v[a + u]; q.f[n + 3 + u] = m.v[e + u]; q.u[n * 4 + 24 + u] = c[u]; } q.u[n * 4 + 27] = f; }
          keep(pt, 'l', gl.ARRAY_BUFFER, new Uint8Array(q.a, 0, q.n * 28)); g.n = q.n;
        } else {
          q = block(m.n, 16); for (k = 0; k < m.n; k++) { c = pt.hue(k); if (!c) continue; n = q.n++ * 4; for (u = 0; u < 3; u++) { q.f[n + u] = m.v[k * 3 + u]; q.u[n * 4 + 12 + u] = c[u]; } q.u[n * 4 + 15] = 255; }
          keep(pt, 'p', gl.ARRAY_BUFFER, new Uint8Array(q.a, 0, q.n * 16)); g.n = q.n;
        }
      }
      var FEW = 4e6; // more sides of blocks than this are not drawn
      function cells(pt, i, s, F, T, own) { // which blocks pass, and the sides of them that touch no other shown block
        var m = pt.m, G = m.grid, S = G.size, X = S[0], Y = S[1], Z = S[2], XY = X * Y, E = G.at, n = m.n, k = pt.mask || (pt.mask = new Uint16Array(n)), v = pt.d && pt.d.values, lim = s.ff >= 0 && s.min !== null && s.min !== undefined && typeof s.min === 'number' ? m.data[D.fields[s.ff].parts[i]].values : null, c, h, x, y, z, w, q = null, nf = 0, lo = [1e9, 1e9, 1e9], hi = [-1, -1, -1], shown = 0, sum = [0, 0, 0];
        for (c = 0; c < n; c++) { if (lim && !(lim[c] >= s.min)) k[c] = 0; else if (!T) k[c] = 1; else { h = T.of(v[c]); k[c] = h < 0 || T.hid[h] ? 0 : h + 1; } }
        function side(f, a, b, d, l1, l2) {
          if (!q) { nf++; return; } if (q.n >= FEW) return; var j = q.n++ * 6, o = j * 4 + 20, r = T ? T.rgb[k[c] - 1] : F ? [v[c * 3], v[c * 3 + 1], v[c * 3 + 2]] : own;
          q.f[j] = a; q.f[j + 1] = b; q.f[j + 2] = d; q.f[j + 3] = l1; q.f[j + 4] = l2; q.u[o] = r[0]; q.u[o + 1] = r[1]; q.u[o + 2] = r[2]; q.u[o + 3] = f;
        }
        for (w = 0; w < 2; w++) { // counted first, then written
          if (w) q = block(Math.min(nf, FEW), 24);
          for (c = 0, z = 0; z < Z; z++) for (y = 0; y < Y; y++) for (x = 0; x < X; x++, c++) {
            if (!k[c]) continue; if (!w) { shown++; if (x < lo[0]) lo[0] = x; if (x > hi[0]) hi[0] = x; if (y < lo[1]) lo[1] = y; if (y > hi[1]) hi[1] = y; if (z < lo[2]) lo[2] = z; if (z > hi[2]) hi[2] = z; sum[0] += x; sum[1] += y; sum[2] += z; }
            var x0 = E[0][x], x1 = E[0][x + 1], y0 = E[1][y], y1 = E[1][y + 1], z0 = E[2][z], z1 = E[2][z + 1];
            if (!x || !k[c - 1]) side(0, x0, y0, z0, y1 - y0, z1 - z0); if (x === X - 1 || !k[c + 1]) side(1, x1, y0, z0, y1 - y0, z1 - z0);
            if (!y || !k[c - X]) side(2, x0, y0, z0, x1 - x0, z1 - z0); if (y === Y - 1 || !k[c + X]) side(3, x0, y1, z0, x1 - x0, z1 - z0);
            if (!z || !k[c - XY]) side(4, x0, y0, z0, x1 - x0, y1 - y0); if (z === Z - 1 || !k[c + XY]) side(5, x0, y0, z1, x1 - x0, y1 - y0);
          }
        }
        keep(pt, 'q', gl.ARRAY_BUFFER, new Uint8Array(q.a, 0, q.n * 24)); pt.g.n = q.n; pt.much = nf > FEW; pt.shown = shown;
        if (!shown) { lo = [0, 0, 0]; hi = [X - 1, Y - 1, Z - 1]; } // the view is fitted to the blocks that are shown
        pt.pts = []; pt.lo = [1e15, 1e15, 1e15]; pt.hi = [-1e15, -1e15, -1e15]; pt.mean = shown ? inScene(G, pt.at, sum.map(function (a, j) { return E[j][Math.min(S[j] - 1, Math.round(a / shown))]; })) : null;
        for (c = 0; c < 8; c++) { x = inScene(G, pt.at, [E[0][c & 1 ? hi[0] + 1 : lo[0]], E[1][c & 2 ? hi[1] + 1 : lo[1]], E[2][c & 4 ? hi[2] + 1 : lo[2]]]); pt.pts.push(x); for (y = 0; y < 3; y++) { pt.lo[y] = Math.min(pt.lo[y], x[y]); pt.hi[y] = Math.max(pt.hi[y], x[y]); } }
      }
      function inScene(G, at, p) { return [0, 1, 2].map(function (k) { return at[k] + G.axes[0][k] * p[0] + G.axes[1][k] * p[1] + G.axes[2][k] * p[2]; }); }

      // what the slice shows of a surface or a block model, kept until something changes
      function slicePart(i) {
        var pt = D.parts[i], m = pt.m, n = cutter(), d = L.slice.pos - dot(n, pt.at), key = n.join() + '|' + L.slice.pos + '|' + pt.mark, g = pt.g, T = pt.tone, own = hex(L.parts[i].c), pos = [], col = [], tri = [], v = m.v, x = pt.d && pt.d.values, q, k, a, f;
        if (pt.cutKey === key && g.cut) return; pt.cutKey = key; g.cut = 1; pt.line = null;
        function add(A, B, c, k) { if (c) { pos.push(A[0], A[1], A[2], B[0], B[1], B[2]); col.push(c); tri.push(k); } }
        function mid(A, B, f) { return [A[0] + (B[0] - A[0]) * f, A[1] + (B[1] - A[1]) * f, A[2] + (B[2] - A[2]) * f]; }
        function tint(c) { return T.hid[c] ? null : T.rgb[c] || bareRgb(); }
        if (m.kind === 'surface') {
          cutMesh(m, n, d, function (p, q, f, r, h, k) {
            var A = mid([v[p * 3], v[p * 3 + 1], v[p * 3 + 2]], [v[q * 3], v[q * 3 + 1], v[q * 3 + 2]], f), B = mid([v[p * 3], v[p * 3 + 1], v[p * 3 + 2]], [v[r * 3], v[r * 3 + 1], v[r * 3 + 2]], h), a, b, l, last;
            if (g.mode !== 1) { add(A, B, g.mode ? pt.hue(k) : own, k); return; }
            a = x[p] + (x[q] - x[p]) * f; b = x[p] + (x[r] - x[p]) * h; if (a !== a || b !== b) { add(A, B, tint(-1), k); return; } // split where the value passes from one class to the next
            l = T.cuts.map(function (c) { return (c - a) / (b - a); }).filter(function (c) { return c > 0 && c < 1; }).sort(function (a, b) { return a - b; }).concat(1); last = 0;
            l.forEach(function (c) { add(mid(A, B, last), mid(A, B, c), tint(T.of(a + (b - a) * (last + c) / 2)), k); last = c; });
          });
          q = block(tri.length, 28); for (k = 0; k < tri.length; k++) { for (a = 0; a < 6; a++) q.f[k * 7 + a] = pos[k * 6 + a]; q.u.set([col[k][0], col[k][1], col[k][2], 100], k * 28 + 24); }
          keep(pt, 'cut', gl.ARRAY_BUFFER, q.a); g.nc = tri.length; pt.line = { p: Float32Array.from(pos), k: tri };
        } else {
          cutGrid(m.grid, n, d, function (c) { return pt.mask[c]; }, function (c, p) {
            var r = T ? T.rgb[pt.mask[c] - 1] : pt.hue(c), l = p.length / 3, j; for (j = 1; j < l - 1; j++) { pos.push(p[0], p[1], p[2], p[j * 3], p[j * 3 + 1], p[j * 3 + 2], p[j * 3 + 3], p[j * 3 + 4], p[j * 3 + 5]); col.push(r, r, r); }
            for (j = 0; j < l; j++) { a = j * 3; f = (j + 1) % l * 3; tri.push(p[a], p[a + 1], p[a + 2], p[f], p[f + 1], p[f + 2]); }
          });
          q = block(col.length + tri.length / 3, 16); for (k = 0; k < col.length; k++) { q.f[k * 4] = pos[k * 3]; q.f[k * 4 + 1] = pos[k * 3 + 1]; q.f[k * 4 + 2] = pos[k * 3 + 2]; q.u[k * 16 + 12] = col[k][0]; q.u[k * 16 + 13] = col[k][1]; q.u[k * 16 + 14] = col[k][2]; }
          for (a = 0; a < tri.length / 3; a++, k++) { q.f[k * 4] = tri[a * 3]; q.f[k * 4 + 1] = tri[a * 3 + 1]; q.f[k * 4 + 2] = tri[a * 3 + 2]; }
          keep(pt, 'cut', gl.ARRAY_BUFFER, q.a); g.nc = col.length; g.nl = tri.length / 3;
        }
      }

      // ---------- models: drawing ----------
      function arrays(l) { var on = {}, i; l.forEach(function (q) { gl.bindBuffer(gl.ARRAY_BUFFER, q[1]); gl.enableVertexAttribArray(q[0]); gl.vertexAttribPointer(q[0], q[2], q[3], q[4], q[5], q[6]); each(q[0], 0); on[q[0]] = 1; }); for (i = 0; i < 6; i++) if (!on[i]) gl.disableVertexAttribArray(i); }
      function bareRgb() { return hex(THEME[L.bg].none); } // the colour of a place without a value: darker than every class, so that light and shade cannot turn it into the lowest one
      function classes(u, pt) { // the classes of a value, for the program that colours place by place
        var T = pt.tone, c = [], k = T.cuts.concat([0, 0, 0, 0, 0, 0]).slice(0, 6), j; for (j = 0; j < 7; j++) c = c.concat(T.rgb[j] ? [T.rgb[j][0] / 255, T.rgb[j][1] / 255, T.rgb[j][2] / 255, T.hid[j] ? 0 : 1] : [0, 0, 0, 0]);
        gl.uniform1f(u.uNc, T.rgb.length); gl.uniform1fv(u['uCut[0]'], k); gl.uniform4fv(u['uCol[0]'], c); k = bareRgb(); gl.uniform4f(u.uNo, k[0] / 255, k[1] / 255, k[2] / 255, T.hid[-1] ? 0 : 1);
      }
      // stage 0: the cut faces of blocks, below everything. 1: what is solid. 2: what is see-through. 3: mesh lines
      function models(stage, use, glass) {
        var on = L.slice.on, px = cam.vh / Hh, F = gl.FLOAT, U = gl.UNSIGNED_BYTE, order = D.parts.map(function (p, i) { return i; }), R2 = C.R[2], bg = THEME[L.bg];
        if (stage === 2 && !glass) order.sort(function (a, b) { return deep(a) - deep(b); }); // without a sheet of their own: from the back to the front
        function deep(i) { var p = D.parts[i], a = 0, k; for (k = 0; k < 3; k++) a += Math.max(R2[k] * (p.lo[k] - cam.t[k]), R2[k] * (p.hi[k] - cam.t[k])); return a; }
        order.forEach(function (i) {
          var pt = D.parts[i], m = pt.m, s = L.parts[i], g = pt.g, u, c = rgb1(s.c), hi = mod && mod.p === i ? 1 : 0, thru = s.a > 0.004 && !on && !m.s && m.kind !== 'points', a;
          if (s.off || !g || s.a > 0.996 && thru) return;
          if (on && (m.kind === 'surface' || m.kind === 'blocks')) {
            slicePart(i);
            if (m.kind === 'surface') { if (stage === 1 && g.nc) { u = use(prog('stick'), 0, 1.5 * L.psz, pt.at); gl.uniform1f(u.uHi, hi); gl.uniform1f(u.uEven, 1); gl.uniform2f(u.uC, 0, -1); put3(prog('stick'), M.strip, { b: g.b.cut, n: g.nc, w: 28 }, gl.TRIANGLE_STRIP); } return; }
            if (stage || !g.nc) return; u = use(prog('flat'), 0, 0, pt.at); gl.depthMask(false); arrays([[0, g.b.cut, 3, F, false, 16, 0], [1, g.b.cut, 4, U, true, 16, 12]]); gl.uniform1f(u.uMu, L.bg === 'light' ? 1 : 0.94); gl.uniform1f(u.uPull, 0); gl.drawArrays(gl.TRIANGLES, 0, g.nc);
            a = clamp((Math.min(m.grid.at[0][1], m.grid.at[1][1], m.grid.at[2][1]) * Math.abs(dot(cutter(), [R2[0], R2[1], R2[2]])) / px - 2.5) / 6, 0, 1) * 0.55; if (a > 0) { gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE); gl.uniform1f(u.uMu, 0); gl.uniform1f(u.uAl, a); gl.drawArrays(gl.LINES, g.nc, g.nl); gl.disable(gl.BLEND); }
            gl.depthMask(true); return;
          }
          if (stage === 3) { // the edges of the triangles, fainter where they stand close together
            if (m.kind !== 'surface' || !uint) return; if (!g.b.e) { a = edges(m.t); g.ne = a.length; if (g.un) { u = new Uint32Array(m.v.length / 3); for (c = 0; c < m.t.length; c++) u[m.t[c]] = c; for (c = 0; c < a.length; c++) a[c] = u[a[c]]; } keep(pt, 'e', gl.ELEMENT_ARRAY_BUFFER, a); }
            a = clamp((m.edge / px - 1.2) / 8, 0, 1) * 0.5; if (a < 0.01) return; u = use(prog('flat'), 0, 0, pt.at); arrays([[0, g.b.v, 3, F, false, 16, 0]]); c = rgb1(bg.t); gl.vertexAttrib4f(1, c[0], c[1], c[2], 1); gl.uniform1f(u.uMu, 1); gl.uniform1f(u.uPull, 1.5); gl.uniform1f(u.uAl, a * (1 - s.a * 0.6)); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, g.b.e); gl.drawElements(gl.LINES, g.ne, gl.UNSIGNED_INT, 0); return;
          }
          if (stage !== (thru ? 2 : 1)) return;
          if (m.kind === 'lines') { if (!g.n) return; u = use(prog('stick'), 0, 1.15 * L.psz, pt.at); gl.uniform1f(u.uHi, hi); gl.uniform1f(u.uEven, 0); put3(prog('stick'), M.strip, { b: g.b.l, n: g.n, w: 28 }, gl.TRIANGLE_STRIP); return; }
          if (m.kind === 'points') { if (!g.n) return; u = use(prog('ball2'), 0, 3.2 * L.psz, pt.at); gl.uniform1f(u.uX, 1); gl.uniform1f(u.uHi, hi * 0.6); gl.uniform1f(u.uPr, gl.drawingBufferHeight / Hh); arrays([[0, g.b.p, 3, F, false, 16, 0], [1, g.b.p, 4, U, true, 16, 12]]); gl.drawArrays(gl.POINTS, 0, g.n); return; }
          function go(cull) {
            if (cull) { gl.enable(gl.CULL_FACE); gl.cullFace(cull); }
            if (m.kind === 'blocks') put3(prog('cell', glass), M.box, { b: g.b.q, n: g.n, w: 24 }, gl.TRIANGLE_STRIP);
            else if (g.un) gl.drawArrays(gl.TRIANGLES, 0, g.n); else { gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, g.b.t); gl.drawElements(gl.TRIANGLES, m.t.length, gl.UNSIGNED_INT, 0); }
            if (cull) gl.disable(gl.CULL_FACE);
          }
          if (m.kind === 'blocks') { if (!g.n) return; u = use(prog('cell', glass), 0, 0, pt.at); a = m.grid.axes; gl.uniformMatrix3fv(u.uAx, false, [].concat(a[0], a[1], a[2])); }
          else {
            u = use(prog('face', glass), 0, 0, pt.at); a = [[0, g.b.v, 3, F, false, 16, 0], [1, g.b.v, 2, gl.SHORT, true, 16, 12]]; if (g.mode > 1) a.push([2, g.b.c, 4, U, true, 4, 0]); if (g.mode === 1) a.push([3, g.b.x, 1, F, false, 4, 0]);
            arrays(a); if (g.mode < 2) gl.vertexAttrib4f(2, c[0], c[1], c[2], 1); gl.vertexAttrib1f(3, 0); if (g.mode === 1) classes(u, pt); else gl.uniform1f(u.uNc, 0);
          }
          gl.uniform1f(u.uHi, hi); gl.uniform1f(u.uAl, 1 - s.a); if (s.by >= 0) gl.uniform1f(u.uLit, m.kind === 'blocks' ? 0.3 : 0.5); // colours that mean a number stay close to the legend
          gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(0.5, 2 + 3 * (i % 40));                       // faces of two parts that lie on each other: always the same one wins
          if (stage === 2 && !glass && m.kind === 'surface') { go(gl.FRONT); go(gl.BACK); } else go(0);
          gl.disable(gl.POLYGON_OFFSET_FILL);
        });
      }
      // two sheets to draw on: the whole scene, and the sums of what is see-through. Null where the graphics cannot do that
      function sheets() {
        var w = gl.drawingBufferWidth, hh = gl.drawingBufferHeight, n = w * hh, s = (slow && moving) || n > 3.6e6 ? 0 : n > 1.7e6 ? 2 : 4, q = ui.stage, ok = true, real = 0, G = gl, l;
        if (ui.flat) return null; if (q && q.w === w && q.h === hh && q.s === s) return q; if (q) fold2(q);
        l = G.getInternalformatParameter(G.RENDERBUFFER, G.RGBA16F, G.SAMPLES) || []; for (n = 0; n < l.length; n++) if (l[n] <= s && l[n] > real) real = l[n];
        function rb(f) { var b = G.createRenderbuffer(); G.bindRenderbuffer(G.RENDERBUFFER, b); G.renderbufferStorageMultisample(G.RENDERBUFFER, real, f, w, hh); return b; }
        function tx(f) { var x = G.createTexture(); G.bindTexture(G.TEXTURE_2D, x); G.texStorage2D(G.TEXTURE_2D, 1, f, w, hh); [[G.TEXTURE_MIN_FILTER, G.NEAREST], [G.TEXTURE_MAG_FILTER, G.NEAREST], [G.TEXTURE_WRAP_S, G.CLAMP_TO_EDGE], [G.TEXTURE_WRAP_T, G.CLAMP_TO_EDGE]].forEach(function (p) { G.texParameteri(G.TEXTURE_2D, p[0], p[1]); }); return x; }
        function fb(bufs, depth, tex) {
          var f = G.createFramebuffer(); G.bindFramebuffer(G.FRAMEBUFFER, f); bufs.forEach(function (b, k) { G.framebufferRenderbuffer(G.FRAMEBUFFER, G.COLOR_ATTACHMENT0 + k, G.RENDERBUFFER, b); }); if (depth) G.framebufferRenderbuffer(G.FRAMEBUFFER, G.DEPTH_STENCIL_ATTACHMENT, G.RENDERBUFFER, depth);
          if (tex) G.framebufferTexture2D(G.FRAMEBUFFER, G.COLOR_ATTACHMENT0, G.TEXTURE_2D, tex, 0); else G.drawBuffers(bufs.map(function (b, k) { return G.COLOR_ATTACHMENT0 + k; })); if (G.checkFramebufferStatus(G.FRAMEBUFFER) !== G.FRAMEBUFFER_COMPLETE) ok = false; return f;
        }
        q = { w: w, h: hh, s: s, r: [rb(G.RGBA8), rb(G.RGBA16F), rb(G.R16F), rb(G.DEPTH24_STENCIL8)], x: [tx(G.RGBA8), tx(G.RGBA16F), tx(G.R16F)] }; q.f = [fb([q.r[0]], q.r[3]), fb([q.r[1], q.r[2]], q.r[3]), fb([], null, q.x[0]), fb([], null, q.x[1]), fb([], null, q.x[2])];
        if (!ok) { fold2(q); ui.flat = true; ui.stage = null; G.bindFramebuffer(G.FRAMEBUFFER, null); return null; }
        return ui.stage = q;
      }
      function fold2(q) { q.f.forEach(function (f) { gl.deleteFramebuffer(f); }); q.r.forEach(function (r) { gl.deleteRenderbuffer(r); }); q.x.forEach(function (x) { gl.deleteTexture(x); }); }
      function melt(q, use) { // both sheets together on the canvas
        [[0, 0, 2], [1, 0, 3], [1, 1, 4]].forEach(function (c) { gl.bindFramebuffer(gl.READ_FRAMEBUFFER, q.f[c[0]]); gl.readBuffer(gl.COLOR_ATTACHMENT0 + c[1]); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, q.f[c[2]]); gl.blitFramebuffer(0, 0, q.w, q.h, 0, 0, q.w, q.h, gl.COLOR_BUFFER_BIT, gl.NEAREST); });
        gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); var u = use(prog('mixer'), 0, 0);
        ['uA', 'uB', 'uD'].forEach(function (n, k) { gl.activeTexture(gl.TEXTURE0 + k); gl.bindTexture(gl.TEXTURE_2D, q.x[k]); gl.uniform1i(u[n], k); }); gl.activeTexture(gl.TEXTURE0);
        put3(prog('mixer'), M.box, null, gl.TRIANGLE_STRIP); [0, 1, 2].forEach(function (k) { gl.activeTexture(gl.TEXTURE0 + k); gl.bindTexture(gl.TEXTURE_2D, null); }); gl.activeTexture(gl.TEXTURE0);
      }

      // ---------- the slice ----------
      function cutter() {
        var s = L.slice, a = (s.kind === 'n' ? 0 : s.kind === 'e' ? 90 : s.az) * RAD;
        return s.kind === 'z' ? [0, 0, 1] : [Math.sin(a), Math.cos(a), 0];
      }
      function span(n) { var a = 1e15, b = -1e15; D.pts.forEach(function (p) { var v = dot(p, n); if (v < a) a = v; if (v > b) b = v; }); return [a, b]; }
      function within(x, y, z) { if (!L.slice.on) return true; var n = cutter(); return Math.abs(n[0] * x + n[1] * y + n[2] * z - L.slice.pos) <= L.slice.half; }

      // ---------- one picture ----------
      function origin() { return D.data.origin || [0, 0, 0]; }
      function planes() { // the floor, and a wall behind the holes when they are seen from the side
        var R = C.R, v = [-R[2][0], -R[2][1], -R[2][2]], O = origin(), base = step(D.size / 7), st = step(cam.vh * Math.min(1, W / Hh / 1.35) / (W < 560 ? 3.4 : 5.5)), pad = D.size * 0.03, out = [], lo, hi, z, s = L.slice, n, a;
        lo = [0, 1, 2].map(function (k) { return Math.floor((D.lo[k] + O[k] - pad) / base) * base - O[k]; }); hi = [0, 1, 2].map(function (k) { return Math.ceil((D.hi[k] + O[k] + pad) / base) * base - O[k]; });
        if (L.grid === 'none') return out;
        function face(x) { return clamp((Math.abs(x) - 0.86) / 0.1, 0, 1); }
        z = L.grid === 'ground' ? D.ground : lo[2];
        a = clamp((Math.abs(v[2]) - 0.02) / 0.1, 0, 1);
        if (a > 0) out.push({ o: [lo[0], lo[1], z], u: [1, 0, 0], v: [0, 1, 0], l: [hi[0] - lo[0], hi[1] - lo[1]], e: [lo[0] + O[0], lo[1] + O[1]], st: st, a: a, n: [' E', ' N'], floor: 1 });
        if (s.on && s.kind === 'a') {
          n = cutter(); a = face(dot(v, n)); var side = [n[1], -n[0], 0], r = span(side), f = dot(v, n) > 0 ? 1 : -1, d = s.pos + f * s.half;
          if (a > 0) out.push({ o: [n[0] * d + side[0] * r[0], n[1] * d + side[1] * r[0], lo[2]], u: side, v: [0, 0, 1], l: [r[1] - r[0], hi[2] - lo[2]], e: [0, lo[2] + O[2]], st: st, a: a, n: [' ' + D.data.unit, ''] });
          return out;
        }
        if (face(v[1]) > 0) out.push({ o: [lo[0], v[1] > 0 ? hi[1] : lo[1], lo[2]], u: [1, 0, 0], v: [0, 0, 1], l: [hi[0] - lo[0], hi[2] - lo[2]], e: [lo[0] + O[0], lo[2] + O[2]], st: st, a: face(v[1]), n: [' E', ''] });
        if (face(v[0]) > 0) out.push({ o: [v[0] > 0 ? hi[0] : lo[0], lo[1], lo[2]], u: [0, 1, 0], v: [0, 0, 1], l: [hi[1] - lo[1], hi[2] - lo[2]], e: [lo[1] + O[1], lo[2] + O[2]], st: st, a: face(v[0]), n: [' N', ''] });
        return out;
      }
      function rgb1(c) { return hex(c).map(function (v) { return v / 255; }); }
      function render() {
        var T = THEME[L.bg], R, c, r, near, far, k, a, b, sl, half, u, lw = L.px ? 0 : L.wide / 2, lp = L.px ? L.wpx / 2 : 0.85, n, j, sides, reach, fog, one = cam.vh / Hh, lazy = slow && moving, glass, Z;
        function smooth(r, many, max) { return Math.max(5, Math.min(max, Math.ceil(3.8 * Math.sqrt(Math.max(1, r) * 1.6)), Math.floor((lazy ? 2.5e5 : 1.1e6) / (many + 1)))); } // as many sides as the size on the screen asks for, as few as the number of pieces allows
        if (!gl || gl.isContextLost()) return;
        C = projector(cam, W, Hh, L.vex); R = C.R; k = C.k;
        c = [D.mid[0] - cam.t[0], D.mid[1] - cam.t[1], (D.mid[2] - cam.t[2]) * L.vex]; r = D.size * 0.5 * Math.max(1, L.vex) * 1.35 + (L.side === 'none' ? L.wide * 2 : L.wide * 5 * L.sz) + cam.vh * 0.02;
        c = dot(R[2], c); near = c + r; far = c - r; if (k > 0) near = Math.min(near, 0.985 / k); if (far > near - 1) far = near - 1;
        b = (k * (near + far) - 2) / (near - far); a = -(1 - k * near) - b * near;
        n = cutter(); half = L.slice.on ? L.slice.half : -1; fog = [near === c + r ? c + r * 0.55 : near, 1 / (r * 1.7), 0.3 * cam.p];
        function use(p, m, px, o) { // the numbers that every program shares; o: where the places of a part start
          o = o || ZERO;
          gl.useProgram(p.p); u = p.u;
          if (u.uR) gl.uniformMatrix3fv(u.uR, false, [R[0][0], R[1][0], R[2][0], R[0][1], R[1][1], R[2][1], R[0][2], R[1][2], R[2][2]]);
          if (u.uT) gl.uniform3f(u.uT, cam.t[0] - o[0], cam.t[1] - o[1], (cam.t[2] - o[2]) * L.vex);
          if (u.uK) gl.uniform3f(u.uK, k, a, b);
          if (u.uS) gl.uniform2f(u.uS, 2 * Hh / W / cam.vh, 2 / cam.vh);
          if (u.uV) gl.uniform1f(u.uV, L.vex);
          if (u.uW) gl.uniform3f(u.uW, m, px, cam.vh / Hh);
          if (u.uN) gl.uniform3f(u.uN, n[0], n[1], n[2]);
          if (u.uC) gl.uniform2f(u.uC, L.slice.pos - dot(n, o), half);
          if (u.uBg) gl.uniform3fv(u.uBg, rgb1(T.mid));
          if (u.uFog) gl.uniform3f(u.uFog, fog[0], fog[1], fog[2]);
          if (u.uM) gl.uniform1f(u.uM, 0);
          if (u.uH) gl.uniform1f(u.uH, 0);
          if (u.uX) gl.uniform1f(u.uX, 2.55);
          if (u.uQ) gl.uniform1f(u.uQ, 1);
          if (u.uUp) gl.uniform3f(u.uUp, R[0][2], R[1][2], R[2][2]);
          if (u.uDz) gl.uniform2f(u.uDz, near, 1 / (near - far));
          if (u.uAl) gl.uniform1f(u.uAl, 1); if (u.uLit) gl.uniform1f(u.uLit, 0);
          if (u.uHi) { gl.uniform1f(u.uHi, 0); gl.uniform3fv(u.uHc, rgb1(T.gold)); }
          return u;
        }
        glass = !L.slice.on && D.parts.some(function (q, i) { var s = L.parts[i]; return !s.off && s.a > 0.004 && s.a < 0.997 && (q.kind === 'surface' || q.kind === 'blocks'); }); Z = glass ? sheets() : null; if (two) gl.bindFramebuffer(gl.FRAMEBUFFER, Z ? Z.f[0] : null);
        gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
        gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.disable(gl.STENCIL_TEST); gl.disable(gl.DEPTH_TEST); gl.depthMask(true);
        gl.clearColor(0, 0, 0, 1); gl.clearStencil(0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
        use(P.back, 0, 0); gl.uniform3fv(u.uTop, rgb1(T.top)); gl.uniform3fv(u.uLow, rgb1(T.low)); put3(P.back, M.box, null, gl.TRIANGLE_STRIP);
        gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
        if (D.parts.length) { models(0, use); models(1, use); } mute = !!L.nohole;

        n = cutter(); sides = smooth(Math.max(lw / one, lp), B.tube.n + B.line.n, 24);
        use(P.tube, lw, lp); put3(P.tube, ring(sides), B.line, gl.TRIANGLE_STRIP); put3(P.tube, ring(sides), B.tube, gl.TRIANGLE_STRIP);
        reach = [lw * 5 * L.sz, L.px ? lp * 5 * L.sz : 4 * L.sz];
        if (B.tube.n < 60000) { // a thin edge in the colour of the background keeps crossing holes apart
          use(P.tube, lw, lp); gl.uniform1f(u.uM, 1); gl.uniform1f(u.uH, 1.3); gl.uniform3fv(u.uHc, rgb1(T.halo)); gl.enable(gl.CULL_FACE); gl.cullFace(gl.FRONT);
          put3(P.tube, ring(sides), B.tube, gl.TRIANGLE_STRIP); gl.disable(gl.CULL_FACE);
        }
        use(P.lid, lw, lp); put3(P.lid, ring(sides, 1), B.lid, gl.TRIANGLE_FAN);
        if (B.bar && B.bar.n) { use(P.bar, lw, lp); gl.uniform1f(u.uX, L.by === 'g' && L.fat ? 1.45 : 1.15); gl.uniform2f(u.uB, reach[0] * 1.6, L.px ? reach[1] * 1.6 : 5 * L.sz); put3(P.bar, M.box, B.bar, gl.TRIANGLE_STRIP); }
        j = Math.min(12, Math.ceil(smooth(Math.max(1.4 * lw / one, knob()), 0, 24) / 2), Math.floor(Math.sqrt((lazy ? 5e4 : 3e5) / D.holes.length)));
        use(P.ball, L.px ? 0 : lw * 1.4, L.px ? lp * 1.5 : knob()); gl.uniform1f(u.uX, 2.55); put3(P.ball, globe(Math.max(3, j)), B.ball, gl.TRIANGLES);
        if (B.sel && B.sel.n) { // the chosen hole: a gold edge, and a gold shine where other holes stand in front of it
          use(P.tube, lw, lp); gl.uniform1f(u.uM, 1); gl.uniform1f(u.uH, 2.6); gl.uniform3fv(u.uHc, rgb1(T.gold)); gl.enable(gl.CULL_FACE); gl.cullFace(gl.FRONT); put3(P.tube, ring(sides), B.sel, gl.TRIANGLE_STRIP);
          gl.uniform1f(u.uM, 2); gl.uniform1f(u.uH, 0.4); gl.cullFace(gl.BACK); gl.depthFunc(gl.GREATER); gl.depthMask(false); gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE); put3(P.tube, ring(sides), B.sel, gl.TRIANGLE_STRIP);
          gl.disable(gl.BLEND); gl.depthMask(true); gl.depthFunc(gl.LEQUAL); gl.disable(gl.CULL_FACE);
        }
        if (B.disc && B.disc.n) {
          j = smooth(Math.max(reach[0] / one, reach[1]) * 0.7, B.disc.n * 2, 32); use(P.tube, reach[0], reach[1]); gl.uniform1f(u.uX, 1); gl.uniform1f(u.uQ, 0); put3(P.tube, ring(j), B.disc, gl.TRIANGLE_STRIP);
          use(P.lid, reach[0], reach[1]); gl.uniform1f(u.uX, 1); gl.uniform1f(u.uQ, 0); put3(P.lid, ring(j, 1), B.dlid, gl.TRIANGLE_FAN);
        }
        mute = false;

        gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE); gl.depthMask(false);
        if (D.parts.length && L.mesh && !L.slice.on) models(3, use);
        planes().forEach(function (q) {
          if (q.floor && L.grid === 'floor' && R[2][2] > 0 && !L.nohole) { // the plan of the holes as a shadow, each spot once
            gl.enable(gl.STENCIL_TEST); gl.stencilFunc(gl.EQUAL, 0, 255); gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
            use(P.shade, lw * 0.9, 1); gl.uniform1f(u.uZ, q.o[2]); gl.uniform4f(u.uI, T.shade[0], T.shade[1], T.shade[2], T.shade[3] * q.a); put3(P.shade, M.strip, B.line, gl.TRIANGLE_STRIP);
            gl.disable(gl.STENCIL_TEST);
          }
          use(P.grid, 0, 0); if (!q.floor) gl.uniform2f(u.uC, 0, -1); gl.uniform3fv(u.uO, q.o); gl.uniform3fv(u.uA, q.u); gl.uniform3fv(u.uB, q.v); gl.uniform2fv(u.uL, q.l);
          gl.uniform2f(u.uE, ((q.e[0] % q.st) + q.st) % q.st, ((q.e[1] % q.st) + q.st) % q.st); gl.uniform2f(u.uG, q.st, /^2/.test(q.st.toPrecision(1)) ? q.st / 4 : q.st / 5);
          var lc = rgb1(T.line); gl.uniform4f(u.uI, lc[0], lc[1], lc[2], T.la * q.a); put3(P.grid, M.box, null, gl.TRIANGLE_STRIP);
        });
        if (glass && !Z) models(2, use);
        gl.depthMask(true); gl.disable(gl.BLEND);
        if (Z) { // what is see-through, as sums on its own sheet
          gl.bindFramebuffer(gl.FRAMEBUFFER, Z.f[1]); gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 1]); gl.clearBufferfv(gl.COLOR, 1, [0, 0, 0, 0]);
          gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); models(2, use, 1); gl.depthMask(true); melt(Z, use);
        }
      }

      // ---------- words and marks on top ----------
      function ink(c2, burn) {
        var T = THEME[L.bg], occ = [], font = BG || (BG = root.getComputedStyle(box).fontFamily || 'sans-serif'), slim = W < 620, foot = slim ? 72 : 14, low = Hh - foot - (burn ? (D.data.credit ? 8 : -4) : ui.foot), i, j, k, a, b, x, y, w, o = [0, 0, 0, 0], q = [0, 0, 0, 0], s, st;
        if (!C) return; ui.cost = burn ? -200 : 0; ui.cov = ui.cov || {};
        if (burn) { slim = false; low = Hh - 16 - (burn.credit ? 6 : 0); }
        c2.lineJoin = 'round'; c2.textBaseline = 'middle';
        if (!burn) c2.clearRect(0, 0, W, Hh);
        function say(t, X, Y, al, col, size, wt) { c2.font = (wt || 500) + ' ' + size + 'px ' + font; c2.textAlign = al; c2.lineWidth = 3.4; c2.strokeStyle = T.halo; c2.strokeText(t, X, Y); c2.fillStyle = col; c2.fillText(t, X, Y); }
        function room(x0, y0, x1, y1) { for (var j = 0; j < occ.length; j++) if (x0 < occ[j][2] && x1 > occ[j][0] && y0 < occ[j][3] && y1 > occ[j][1]) return false; occ.push([x0, y0, x1, y1]); return true; }
        if (burn) occ = occ.concat(burn.boxes); else occ = occ.concat(ui.boxes || []);
        a = Math.abs(C.R[2][2]); occ.push([0, low - 26, 150, Hh], [W - 100, low - 34 - (slim ? 36 : 44) * a, W, Hh]);

        // coordinates at the ends of the grid lines, or where they leave the picture
        planes().forEach(function (g) {
          if (g.a < 0.35) return;
          function at(u, v, t) { return C(g.o[0] + g.u[0] * u + g.v[0] * v, g.o[1] + g.u[1] * u + g.v[1] * v, g.o[2] + g.u[2] * u + g.v[2] * v, t); }
          function edge(f0, f1) { var m = at(f0[0], f0[1], o), z = at(f1[0], f1[1], q); return m[2] < 0.03 || z[2] < 0.03 ? 0 : m[1] - z[1] - (m[0] - z[0]) * 0.4; }
          [0, 1].forEach(function (f) {
            var len = g.l[f], other = g.l[1 - f], first = Math.ceil(g.e[f] / g.st - 1e-6), end = f ? edge([0, len / 2], [other, len / 2]) : edge([len / 2, 0], [len / 2, other]), j, n = 0;
            for (j = first; j * g.st <= g.e[f] + len + 1e-6 && n < 60; j++, n++) {
              var m = j * g.st - g.e[f], A = (f ? at(0, m, [0, 0, 0, 0]) : at(m, 0, [0, 0, 0, 0])), Z = (f ? at(other, m, [0, 0, 0, 0]) : at(m, other, [0, 0, 0, 0])), t, dx, dy, l, e0 = 0, e1 = 1, r;
              if (end < 0) { t = A; A = Z; Z = t; }                                     // A is the end that gets the label
              if (A[2] < 0.03 || Z[2] < 0.03) continue;
              dx = Z[0] - A[0]; dy = Z[1] - A[1]; l = Math.sqrt(dx * dx + dy * dy); if (l < 24) continue;
              r = [[-dx, A[0] - 8], [dx, W - 8 - A[0]], [-dy, A[1] - 8], [dy, Hh - 8 - A[1]]];  // the part inside the picture
              for (var z = 0; z < 4; z++) { if (Math.abs(r[z][0]) < 1e-9) { if (r[z][1] < 0) e0 = 2; } else { t = r[z][1] / r[z][0]; if (r[z][0] < 0) e0 = Math.max(e0, t); else e1 = Math.min(e1, t); } }
              if (e0 >= e1) continue;
              t = fmt(j * g.st, dec(g.st)) + g.n[f]; c2.font = '500 11px ' + font; w = c2.measureText(t).width;
              x = A[0] + dx * e0; y = A[1] + dy * e0; dx /= l; dy /= l;
              if (e0 === 0) { x -= dx * (w / 2 * Math.abs(dx) + 6 + Math.abs(dy) * 4); y -= dy * 11; }
              else { x += dx * (w / 2 * Math.abs(dx) + 4) ; y += dy * 9; }
              x = clamp(x, w / 2 + 5, W - w / 2 - 5); y = clamp(y, 9, Hh - 9);
              if (g.floor && D.holes.length && !L.nohole && (pickHole(x, y, 1, 0, 1) || pickHole(x - w / 2, y, 1, 0, 1) || pickHole(x + w / 2, y, 1, 0, 1))) continue;           // not on top of a hole
              if (D.parts.length && covered(x, y, A[3], ui.cov[t] || (ui.cov[t] = {}))) continue;                       // nor on what stands before it
              c2.globalAlpha = g.a;
              if (room(x - w / 2 - 4, y - 7, x + w / 2 + 4, y + 7)) say(t, x, y, 'center', T.m, 11);
              c2.globalAlpha = 1;
            }
          });
        });
        // heights on the corner that stands furthest left, when no wall carries them
        a = Math.abs(C.R[2][2]); b = Math.max(Math.abs(C.R[2][0]), Math.abs(C.R[2][1]));
        if (L.grid !== 'none' && a < 0.8 && b < 0.9 && !L.slice.on) {
          var O = origin(), pad = D.size * 0.03, bs = step(D.size / 7), X = [D.lo[0], D.hi[0]].map(function (v, j) { return (j ? Math.ceil((v + O[0] + pad) / bs) : Math.floor((v + O[0] - pad) / bs)) * bs - O[0]; }), Y = [D.lo[1], D.hi[1]].map(function (v, j) { return (j ? Math.ceil((v + O[1] + pad) / bs) : Math.floor((v + O[1] - pad) / bs)) * bs - O[1]; });
          var z0 = Math.floor((D.lo[2] + O[2] - pad) / bs) * bs - O[2], z1 = D.hi[2], bestX = 1e9, c = null;
          [[0, 0], [0, 1], [1, 0], [1, 1]].forEach(function (f) { C(X[f[0]], Y[f[1]], z0, o); if (o[2] > 0.03 && o[0] < bestX) { bestX = o[0]; c = [X[f[0]], Y[f[1]]]; } });
          if (c) {
            C(c[0], c[1], z0, o); C(c[0], c[1], z1, q);
          }
          if (c && Math.min(o[0], q[0]) > 44 && q[1] > 0) {
            st = step((z1 - z0) / Math.max(1, Math.abs(o[1] - q[1]) / 46));
            c2.strokeStyle = T.m; c2.globalAlpha = 0.6; c2.lineWidth = 1; c2.beginPath(); c2.moveTo(o[0], o[1]); c2.lineTo(q[0], q[1]);
            for (i = Math.ceil((z0 + O[2]) / st - 1e-6); i * st <= z1 + O[2] + 1e-6; i++) { C(c[0], c[1], i * st - O[2], o); c2.moveTo(o[0], o[1]); c2.lineTo(o[0] - 5, o[1]); }
            c2.stroke(); c2.globalAlpha = 1;
            for (i = Math.ceil((z0 + O[2]) / st - 1e-6); i * st <= z1 + O[2] + 1e-6; i++) { C(c[0], c[1], i * st - O[2], o); s = fmt(i * st, dec(st)); c2.font = '500 11px ' + font; w = c2.measureText(s).width; if (o[0] > w + 12 && room(o[0] - w - 11, o[1] - 7, o[0] - 5, o[1] + 7)) say(s, o[0] - 9, o[1], 'right', T.m, 11); }
          }
        }
        // depths along the chosen hole: a ring around its front, with the number at the left end
        if (sel && !burn) {
          a = cam.vh / Hh; st = step(Math.max(46 * a, sel.total / 40)); c2.lineWidth = 1.4;
          for (i = 1; i * st < sel.total - st * 0.2; i++) {
            k = locate(sel, i * st, []); if (!within(k[0], k[1], k[2])) continue;
            k = hoop(sel, i * st, 0); j = k.length - 1; if (j < 1) continue; if (Math.abs(k[0][0] - k[j][0]) > Math.abs(k[0][1] - k[j][1]) * 0.3 ? k[0][0] > k[j][0] : k[0][1] > k[j][1]) k.reverse();
            x = k[0][0] - k[j][0]; y = k[0][1] - k[j][1]; w = Math.sqrt(x * x + y * y) || 1; x /= w; y /= w; q[0] = k[0][0] + x * 9; q[1] = k[0][1] + y * 9;
            c2.beginPath(); c2.moveTo(q[0], q[1]); c2.lineTo(k[0][0] + x * 2, k[0][1] + y * 2); if (w > 7) k.forEach(function (p) { c2.lineTo(p[0], p[1]); }); c2.strokeStyle = T.halo; c2.lineWidth = 3; c2.globalAlpha = 0.5; c2.stroke(); c2.globalAlpha = 1; c2.strokeStyle = T.gold; c2.lineWidth = 1.4; c2.stroke();
            s = trim(i * st, 1); c2.font = '600 11px ' + font; w = c2.measureText(s).width; x = q[0] + x * 3; y = q[1] + y * 3;
            if (room(x - w - 2, y - 7, x + 2, y + 7)) say(s, x, y, 'right', T.gold, 11, 600);
          }
        }
        // names: the chosen hole first, then those that were there a moment ago, so that they do not flicker
        if (L.names && !L.nohole) {
          var now = {}, list = [], put = 0, many = 0, air; // the more collars in the picture, the more room around each name
          D.holes.forEach(function (g) { C(g.X[0], g.Y[0], g.Z[0], o); if (o[2] > 0.03 && o[0] > 0 && o[0] < W && o[1] > 0 && o[1] < Hh) many++; });
          air = many > 60 ? Math.min(30, (many - 60) / 9) : 0;
          D.holes.forEach(function (g, j) { if (g === sel || (hov && g === hov.h)) list.unshift(j); else if (shown[j]) list.push(j); });
          D.holes.forEach(function (g, j) { if (g !== sel && !(hov && g === hov.h) && !shown[j]) list.push(j); });
          for (i = 0; i < list.length && put < 260; i++) {
            var g = D.holes[list[i]], big = g === sel || (hov && g === hov.h), e = top(g);
            if (!e) continue;
            C(e[0], e[1], e[2], o); if (o[2] < 0.03 || o[0] < 0 || o[0] > W || o[1] < 0 || o[1] > Hh) continue;
            if (!g.tw || g.tf !== font) { c2.font = '600 11.5px ' + font; g.tw = c2.measureText(g.id).width; g.tf = font; }
            if (!big && D.parts.length && covered(o[0], o[1], o[3], g)) continue;
            y = o[1] - Math.max(knob(), halfwidth(o[2]) * 1.4) - 9; x = o[0]; w = g.tw / 2 + 3;
            if (R3(x, w)) x = clamp(x, w + 2, W - w - 2);
            if (y < 8) y = o[1] + 16;
            if (big ? room(x - w, y - 7, x + w, y + 7) : room(x - w - air, y - 7 - air * 0.55, x + w + air, y + 7 + air * 0.55)) { say(g.id, x, y, 'center', big ? T.gold : T.t, 11.5, 600); now[list[i]] = 1; put++; }
          }
          if (!burn) shown = now;
        }
        if (hov && hov.h && !burn) { // where the pointer is: a ring around the front of the hole, or a circle around a thin one
          C(hov.x, hov.y, hov.z, o); c2.beginPath(); if (halfwidth(o[2]) < 5) c2.arc(o[0], o[1], halfwidth(o[2]) + 4, 0, 7); else hoop(hov.h, hov.d, 1.5).forEach(function (p, j) { if (j) c2.lineTo(p[0], p[1]); else c2.moveTo(p[0], p[1]); });
          c2.lineCap = 'round'; c2.strokeStyle = T.halo; c2.lineWidth = 4; c2.stroke(); c2.strokeStyle = T.t; c2.lineWidth = 1.8; c2.stroke(); c2.lineCap = 'butt';
        }

        if (mod && mod.x !== undefined && !burn && within(mod.x, mod.y, mod.z)) { C(mod.x, mod.y, mod.z, o); if (o[2] > 0.03) { c2.beginPath(); c2.arc(o[0], o[1], 5, 0, 7); c2.strokeStyle = T.halo; c2.lineWidth = 4.5; c2.stroke(); c2.strokeStyle = T.gold; c2.lineWidth = 2; c2.stroke(); } } // the place that was clicked

        // scale bar
        a = cam.vh / Hh; b = step(70 * a); if (b / a > 150) b = b / 2; w = b / a; x = slim ? 12 : 16; y = low;
        c2.fillStyle = T.halo; c2.fillRect(x - 2, y - 6, w + 4, 8); c2.fillStyle = T.t; c2.fillRect(x, y - 4, w, 4); c2.fillStyle = T.halo; c2.fillRect(x + w / 4 + 0.5, y - 3, w / 4 - 1, 2); c2.fillRect(x + w * 0.75 + 0.5, y - 3, w / 4 - 1.500, 2);
        s = trim(b, Math.max(2, dec(b))) + ' ' + D.data.unit; say(s, x, y - 15, 'left', T.t, 11.5, 600); k = c2.measureText(s).width;
        s = (cam.p > 0.05 ? 'at the centre' : '') + (L.vex !== 1 ? (cam.p > 0.05 ? ', ' : '') + 'heights x' + trim(L.vex, 1) : '');
        if (s) say(s, x + k + 6, y - 15, 'left', L.vex !== 1 ? T.gold : T.m, 11);
        compass(c2, W - (slim ? 34 : 42), low + 4, slim ? 17 : 21, T, font, say);
      }
      // The half of a ring around the hole that faces the viewer, as places on the screen from one side to the other. more: so many pixels further out
      function hoop(o, d, more) {
        var p = locate(o, d, []), w = thick(), V = L.vex, R = C.R, q = C(p[0], p[1], p[2], [0, 0, 0, 0]), one = cam.vh / Hh * q[2], run = o.run || [], f = 34, i, T, E, U, A, n, r, ex, ey, out = []; if (q[2] < 0.03) return out;
        for (i = 0; i < run.length; i += 3) if (d >= run[i] - 1e-6 && d <= run[i + 1] + 1e-6) f = Math.max(f, run[i + 2]);
        r = f / 100 * Math.max(w.w, w.p * one) + more * one; ex = -C.k * (q[0] - W / 2) * one; ey = C.k * (q[1] - Hh / 2) * one; // towards the viewer, as the screen has it
        E = [0, 1, 2].map(function (j) { return R[0][j] * ex + R[1][j] * ey + R[2][j] * q[2]; }); T = [p[3], p[4], p[5] * V]; function unit(a) { n = Math.sqrt(dot(a, a)) || 1; return a.map(function (c) { return c / n; }); } function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
        E = unit(E); T = unit(T); U = cross(T, E); i = Math.sqrt(dot(U, U)); if (i < 0.03) U = cross(T, Math.abs(T[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]); U = unit(U); A = cross(U, T); n = i < 0.03 ? 32 : 16;
        for (i = 0; i <= n; i++) { ex = i / 16 * Math.PI; ey = Math.sin(ex); ex = Math.cos(ex); out.push(C(p[0] + r * (U[0] * ex + A[0] * ey), p[1] + r * (U[1] * ex + A[1] * ey), p[2] + r * (U[2] * ex + A[2] * ey) / V, [0, 0, 0, 0])); }
        return out;
      }
      function knob() { return D.holes.length < 250 ? 2.2 : D.holes.length < 1000 ? 1.5 : 1; }                // smallest mark of a collar, in pixels
      function R3(x, w) { return x - w < 2 || x + w > W - 2; }
      function halfwidth(w) { return Math.max((L.px ? L.wpx / 2 : L.wide / 2 / (cam.vh / Hh * w)), 1); }
      function compass(c2, x, low, r, T, font, say) { // the words on the bottom line, the dial above them; gives back its top
        var R = C.R, up = R[1], i, a, X, Y, tilt = Math.abs(R[2][2]), sn = R[0][1], cs = R[1][1], y = 0;
        function pt(a, m) { var e = Math.sin(a) * m, n = Math.cos(a) * m; return [x + (R[0][0] * e + R[0][1] * n), y - (up[0] * e + up[1] * n)]; }
        a = Math.round(Math.asin(clamp(R[2][2], -1, 1)) / RAD); X = a > 88 ? 'from above' : a < -88 ? 'from below' : 'looking ' + way(cam.az); Y = Math.abs(a) > 2 && Math.abs(a) < 89 ? Math.abs(a) + '\u00b0 ' + (a > 0 ? 'down' : 'up') : '';
        c2.font = '500 11px ' + font; i = Math.max(c2.measureText(X).width, c2.measureText(Y).width); x = Math.min(x, W - i / 2 - 8);
        if (Y) { say(Y, x, low - 3, 'center', T.m, 11); low -= 14; }
        say(X, x, low - 3, 'center', T.m, 11);
        y = low - 14 - Math.max(r * tilt, pt(0, r + 8)[1] + 6, 2);
        c2.lineWidth = 1.2; c2.strokeStyle = T.m; c2.globalAlpha = 0.8; c2.beginPath(); c2.ellipse(x, y, r, Math.max(0.6, r * tilt), 0, 0, 7); c2.stroke(); c2.globalAlpha = 1;
        [[0, T.gold], [Math.PI, T.m]].forEach(function (q) { var p = pt(q[0], r), l = pt(q[0] + Math.PI / 2, r * 0.2), m = pt(q[0] - Math.PI / 2, r * 0.2); c2.beginPath(); c2.moveTo(p[0], p[1]); c2.lineTo(l[0], l[1]); c2.lineTo(m[0], m[1]); c2.closePath(); c2.fillStyle = q[1]; c2.fill(); });
        a = pt(0, r + 8); if (Math.sqrt(sn * sn + cs * cs) > 0.25) say('N', a[0], a[1], 'center', T.gold, 11, 700);
      }
      // where the name goes: the collar, or the highest place that the slice leaves
      function top(o) {
        if (within(o.X[0], o.Y[0], o.Z[0])) return [o.X[0], o.Y[0], o.Z[0]];
        var n = cutter(), i, a, b, t, r = null;
        for (i = 0; i < o.n - 1 && !r; i++) {
          a = n[0] * o.X[i] + n[1] * o.Y[i] + n[2] * o.Z[i] - L.slice.pos; b = n[0] * o.X[i + 1] + n[1] * o.Y[i + 1] + n[2] * o.Z[i + 1] - L.slice.pos;
          if (Math.min(a, b) > L.slice.half || Math.max(a, b) < -L.slice.half) continue;
          t = a > L.slice.half ? (a - L.slice.half) / (a - b) : a < -L.slice.half ? (-L.slice.half - a) / (b - a) : 0;
          r = [o.X[i] + (o.X[i + 1] - o.X[i]) * t, o.Y[i] + (o.Y[i + 1] - o.Y[i]) * t, o.Z[i] + (o.Z[i + 1] - o.Z[i]) * t];
        }
        return r;
      }

      // ---------- frames ----------
      function ratio() { return Math.min(root.devicePixelRatio || 1, 2) * (slow && moving ? 0.6 : 1); }
      function fitCanvas() {
        var r = ratio(), w = Math.max(1, Math.round(W * r)), hh = Math.max(1, Math.round(Hh * r)), f = Math.min(root.devicePixelRatio || 1, 2.5), a = Math.round(W * f), b = Math.round(Hh * f);
        if (cv.width !== w || cv.height !== hh) { cv.width = w; cv.height = hh; dirty |= 1; }
        if (ov.width !== a || ov.height !== b) { ov.width = a; ov.height = b; dirty |= 2; }
        cx.setTransform(a / W, 0, 0, b / Hh, 0, 0);
      }
      function later(bits) { dirty |= bits || 3; if (!queued && !dead) { beat.asked = root.performance.now(); queued = root.requestAnimationFrame(frame); } }
      function frame(t) {
        queued = 0; if (dead || !gl || !W) return;
        var dt = t - beat.t, lag = t - Math.max(beat.t, beat.asked), busy = moving || goal || turning;
        if (busy && beat.t && lag < 1500) { // late pictures in a row mean a slow computer; a pause of the hand does not
          beat.ms += (lag - beat.ms) * 0.2; beat.late = lag > 48 ? beat.late + 1 : Math.max(0, beat.late - 2);
          if (beat.late > 8) slow = true; if (slow && turning && beat.late > 25 && beat.ms > 130) turn(false);
        }
        beat.t = busy ? t : 0;
        if (goal) {
          var f = goal.ms ? clamp((t - (goal.t0 = goal.t0 || t)) / goal.ms, 0, 1) : 1, s = f < 1 ? 1 - Math.pow(1 - f, 3) : 1, a = goal.a, b = goal.b;
          cam = { az: a.az + (b.az - a.az) * s, dip: a.dip + (b.dip - a.dip) * s, vh: Math.exp(Math.log(a.vh) + (Math.log(b.vh) - Math.log(a.vh)) * s), t: [0, 1, 2].map(function (k) { return a.t[k] + (b.t[k] - a.t[k]) * s; }), p: a.p + (b.p - a.p) * s };
          ver++; dirty |= 3; if (f >= 1) goal = null;
        }
        if (turning && !goal && seen) { cam.az += Math.min(dt > 0 && dt < 200 ? dt : 16, 60) * 0.0065; ver++; dirty |= 3; }
        moving = goal || turning || drag ? 1 : 0; if (!moving) { beat.t = 0; beat.late = 0; }
        fitCanvas();
        if (dirty & 1) render();
        if (dirty & 3) ink(cx);
        dirty = 0;
        if (goal || (turning && seen)) later(0); else if (slow && ratio() * W > cv.width + 2) later(3);
        if (api.onframe) api.onframe();
      }
      function redraw() { if (!gl || !W) return; C = null; fitCanvas(); render(); ink(cx); dirty = 0; } // now, not at the next frame

      // ---------- moving about ----------
      function halt() { if (turning) turn(false); goal = null; }
      function go(b, ms) {
        var d = ((b.az - cam.az) % 360 + 540) % 360 - 180;
        goal = { a: { az: cam.az, dip: cam.dip, vh: cam.vh, t: cam.t.slice(), p: cam.p }, b: { az: cam.az + d, dip: b.dip, vh: b.vh, t: b.t, p: b.p }, ms: calm ? 0 : ms === undefined ? 650 : ms };
        later(3);
      }
      function limits() { return [D.size / 4000, D.all * 8]; }
      // the smallest view that holds every hole and leaves room for the words around it
      function fit(az, dip, p, pts, burn) {
        var R = axes(az, dip), t = D.mid.slice(), vh = D.size * 1.1, i, j, x0, x1, y0, y1, w, k, u, v, ez, s, slim = W < 620, pad, asp = W / Hh, mw, mh, q, vx = L.vex;
        pts = pts || D.pts; t[2] *= vx;
        pad = burn ? [30, burn.head + 26, burn.key + 26, 58] : slim ? [16, Math.max(60, (ui.head || 0) + 26), 16, 124 + ui.foot] : [58, Math.max(46, (ui.head || 0) + 34), Math.min(W * 0.24, (ui.key || 0) + 24), 74 + ui.foot];
        if (!burn && !slim && W < 900) pad[0] = 40;
        mw = Math.max(0.3, 1 - (pad[0] + pad[2]) / W); mh = Math.max(0.3, 1 - (pad[1] + pad[3]) / Hh);
        for (i = 0; i < 24; i++) {
          k = p * LENS / vh; x0 = y0 = 1e15; x1 = y1 = -1e15;
          for (j = 0; j < pts.length; j++) {
            q = pts[j]; u = q[0] - t[0]; v = q[1] - t[1]; w = q[2] * vx - t[2]; ez = R[2][0] * u + R[2][1] * v + R[2][2] * w; s = 1 / Math.max(0.12, 1 - k * ez);
            w = [(R[0][0] * u + R[0][1] * v) * s, (R[1][0] * u + R[1][1] * v + R[1][2] * w) * s];
            if (w[0] < x0) x0 = w[0]; if (w[0] > x1) x1 = w[0]; if (w[1] < y0) y0 = w[1]; if (w[1] > y1) y1 = w[1];
          }
          s = Math.max((x1 - x0) / (vh * asp * mw), (y1 - y0) / (vh * mh), 1e-3); u = (x0 + x1) / 2; v = (y0 + y1) / 2;
          for (j = 0; j < 3; j++) t[j] += R[0][j] * u + R[1][j] * v;
          vh = Math.max(vh * Math.pow(s, 0.85), D.size / 400);
          if (Math.abs(s - 1) < 0.002 && Math.abs(u) + Math.abs(v) < vh * 0.002) break;
        }
        if (slim && !burn) { w = (y1 - y0) * Hh / vh / Math.max(1, Hh - pad[3] - Math.max(pad[1], (ui.keyLow || 0) + 24)); if (w > 1 && w < 1.2) vh *= w; } // a little smaller when that is enough to clear the legend
        u = -(pad[0] - pad[2]) / 2 * vh / Hh; v = (pad[1] - pad[3]) / 2 * vh / Hh;
        if (slim && !burn) { w = (Hh - pad[1] - pad[3] - (y1 - y0) * Hh / vh) / 2; v += clamp((ui.keyLow || 0) + 24 - pad[1] - w, 0, Math.max(0, w)) * vh / Hh; } // below the legend when there is room
        for (j = 0; j < 3; j++) t[j] += R[0][j] * u + R[1][j] * v;
        t[2] /= vx;
        return { az: az, dip: dip, vh: vh, t: t, p: p };
      }
      function heading() { // where the holes go on average, seen from the side and a little from behind
        var x = 0, y = 0, z = 0, a, b;
        if (D.data.view) return D.data.view;
        if (!D.holes.length) { // models only: towards the way most of the surfaces face, a little from the side
          D.parts.forEach(function (q) { if (q.m.face) { x += q.m.face[0]; y += q.m.face[1]; } }); if (Math.sqrt(x * x + y * y) < 0.15) return [32, 24];
          a = 90 - Math.atan2(y, x) / 2 / RAD; b = [a + 38, a - 38, a + 142, a + 218].map(function (v) { return ((v % 360) + 540) % 360 - 180; }).sort(function (p, q) { return Math.abs(p) - Math.abs(q); }); return [b[0], 22];
        }
        D.holes.forEach(function (o) { x += o.X[o.n - 1] - o.X[0]; y += o.Y[o.n - 1] - o.Y[0]; z += Math.abs(o.Z[o.n - 1] - o.Z[0]); });
        if (Math.sqrt(x * x + y * y) < 0.08 * z) return [32, 24];
        a = Math.atan2(x, y) / RAD; b = [a + 52, a - 52].map(function (v) { return ((v % 360) + 540) % 360 - 180; });
        return [Math.abs(b[0]) < Math.abs(b[1]) ? b[0] : b[1], 22];
      }
      function shownPts() { if (!L.slice.on) return D.pts; var p = D.pts.filter(function (q) { return within(q[0], q[1], q[2]); }); return p.length > 1 ? p : D.pts; }
      function view(name, ms) {
        var h0 = heading();
        halt(); moved = false;
        go(name === 'above' ? fit(0, 90, 0, shownPts()) : name === 'south' ? fit(0, 0, 0, shownPts()) : name === 'west' ? fit(90, 0, 0, shownPts()) : name === 'slice' ? (L.slice.kind === 'z' ? fit(0, 90, 0, shownPts()) : fit(L.slice.kind === 'n' ? 0 : L.slice.kind === 'e' ? 90 : L.slice.az, 0, 0, shownPts())) : fit(h0[0], h0[1], L.flat ? 0 : 1, shownPts()), ms);
      }
      function pan(dx, dy) { var a = cam.vh / Hh, R = axes(cam.az, cam.dip), j, m; for (j = 0; j < 3; j++) { m = (-dx * R[0][j] + dy * R[1][j]) * a; cam.t[j] += j === 2 ? m / L.vex : m; } moved = true; keepIn(); ver++; later(3); }
      function keepIn() { for (var j = 0; j < 3; j++) cam.t[j] = clamp(cam.t[j], D.lo[j] - D.size, D.hi[j] + D.size); }
      function zoom(f, x, y) { // the place under the pointer stays where it is
        var l = limits(), v = clamp(cam.vh * f, l[0], l[1]), R = axes(cam.az, cam.dip), a = (cam.vh - v) / Hh, j, m;
        x = (x === undefined ? 0 : x - W / 2) * a; y = (y === undefined ? 0 : Hh / 2 - y) * a;
        for (j = 0; j < 3; j++) { m = R[0][j] * x + R[1][j] * y; cam.t[j] += j === 2 ? m / L.vex : m; }
        cam.vh = v; moved = true; keepIn(); ver++; later(3);
      }
      function orbit(dx, dy) {
        cam.az += dx * 0.38; cam.dip = clamp(cam.dip + dy * 0.34, -90, 90); ver++;
        if (!L.flat && cam.p < 1) cam.p = Math.min(1, cam.p + 0.06);                                    // depth comes back as soon as the view turns
        later(3);
      }
      function turn(on) { turning = !!on; L.turn = turning ? 1 : 0; if (ui.turn) ui.turn.setAttribute('aria-pressed', String(turning)); if (on) { goal = null; } later(3); }

      // ---------- what is under the pointer ----------
      function screen() { // every point of every hole on the screen, worked out once for each position of the camera
        if (S.v === ver && S.W === W && S.H === Hh && S.x === L.vex) return S;
        var a = S.a && S.a.length === D.nv * 4 ? S.a : new Float32Array(D.nv * 4), b = S.b && S.b.length === D.holes.length * 5 ? S.b : new Float32Array(D.holes.length * 5), o = [0, 0, 0, 0], p = projector(cam, W, Hh, L.vex);
        D.holes.forEach(function (g, k) {
          var x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, w = 1e9, i, j;
          for (i = 0; i < g.n; i++) { p(g.X[i], g.Y[i], g.Z[i], o); if (o[2] < w) w = o[2]; j = (g.at + i) * 4; a[j] = o[0]; a[j + 1] = o[1]; a[j + 2] = o[2]; a[j + 3] = o[3]; if (o[0] < x0) x0 = o[0]; if (o[0] > x1) x1 = o[0]; if (o[1] < y0) y0 = o[1]; if (o[1] > y1) y1 = o[1]; }
          if (w < 0.02) { x0 = y0 = -1e9; x1 = y1 = 1e9; } b[k * 5] = x0; b[k * 5 + 1] = y0; b[k * 5 + 2] = x1; b[k * 5 + 3] = y1; b[k * 5 + 4] = Math.max(w, 0.02);
        });
        return S = { v: ver, W: W, H: Hh, x: L.vex, a: a, b: b };
      }
      // lim: nothing that lies further away than this. rough: only whether a hole is there, by its middle line
      function pickHole(x, y, tol, lim, rough) {
        var s = screen(), n = cutter(), on = L.slice.on, out = null, top = 1e15, k, i, g, j, A, Z, r, t0, t1, a, b, q, m, rp, best, ray, one = cam.vh / Hh, most = rough ? 1.2 : L.side === 'discs' ? Math.max(1.45, 5 * L.sz) : L.side === 'bars' ? 1.5 + 8 * L.sz : 1.45;
        for (k = 0; k < D.holes.length; k++) {
          j = k * 5; m = Math.max(tol, most * halfwidth(s.b[j + 4])) + 6; if (x < s.b[j] - m || x > s.b[j + 2] + m || y < s.b[j + 1] - m || y > s.b[j + 3] + m) continue;
          g = D.holes[k]; best = null;
          for (i = 0; i < g.n - 1; i++) {
            j = (g.at + i) * 4; A = [s.a[j], s.a[j + 1], s.a[j + 2], s.a[j + 3]]; Z = [s.a[j + 4], s.a[j + 5], s.a[j + 6], s.a[j + 7]]; if (A[2] < 0.02 || Z[2] < 0.02) continue;
            r = near(A, Z, x, y); if (r.d > m + 40) continue;
            if (on) { // only the part that the slice leaves
              a = n[0] * g.X[i] + n[1] * g.Y[i] + n[2] * g.Z[i] - L.slice.pos; b = n[0] * g.X[i + 1] + n[1] * g.Y[i + 1] + n[2] * g.Z[i + 1] - L.slice.pos; t0 = 0; t1 = 1;
              if (Math.abs(b - a) < 1e-9) { if (Math.abs(a) > L.slice.half) continue; } else { q = [(-L.slice.half - a) / (b - a), (L.slice.half - a) / (b - a)]; t0 = Math.max(0, Math.min(q[0], q[1])); t1 = Math.min(1, Math.max(q[0], q[1])); if (t0 >= t1) continue; }
              r.t = clamp(r.t, t0, t1); q = projector(cam, W, Hh, L.vex)(g.X[i] + (g.X[i + 1] - g.X[i]) * r.t, g.Y[i] + (g.Y[i + 1] - g.Y[i]) * r.t, g.Z[i] + (g.Z[i + 1] - g.Z[i]) * r.t); r.d = Math.sqrt(Math.pow(q[0] - x, 2) + Math.pow(q[1] - y, 2));
            }
            if (!best || r.d < best.d - 1e-6) best = { d: r.d, t: r.t, i: i, w: A[2] + (Z[2] - A[2]) * r.t, e: A[3] + (Z[3] - A[3]) * r.t };
          }
          if (rough) { if (best && best.d <= Math.max(tol, halfwidth(best.w) * 1.2 + 3)) return true; continue; }
          if (!best && !on) continue;
          ray = ray || stretched(x, y); q = front(g, ray, x, y, m); if (q && q.t < lim - 2 * one) q = null; // hidden by a part of the model
          if (q) { if (-1e9 - q.t < top) { top = -1e9 - q.t; A = locate(g, q.d, []); out = { h: g, k: k, d: q.d, x: A[0], y: A[1], z: A[2], px: 0, on: 1 }; } continue; }
          if (!best || best.e < lim - L.wide - 6 * one) continue; // passing by: the depth where the line of sight comes nearest to the hole
          rp = halfwidth(best.w); if (best.d > Math.max(tol, rp + 3) || best.d >= top) continue; top = best.d; i = best.i;
          out = { h: g, k: k, d: g.D[i] + (g.D[i + 1] - g.D[i]) * best.t, x: g.X[i] + (g.X[i + 1] - g.X[i]) * best.t, y: g.Y[i] + (g.Y[i + 1] - g.Y[i]) * best.t, z: g.Z[i] + (g.Z[i + 1] - g.Z[i]) * best.t, px: best.d };
        }
        return out;
      }
      function stretched(x, y) { var s = sight(x, y); s.O[2] *= L.vex; s.Q[2] *= L.vex; s.qq = dot(s.Q, s.Q); return s; } // the line of sight in the space in which the tubes are round
      function thick() { return { w: L.px ? 0 : L.wide / 2, p: L.px ? L.wpx / 2 : 0.85 }; }                             // half the width of a hole: in the unit, and at least so many pixels
      // What the line of sight q meets first of the hole o: the tube, its ends, the mark at the collar, a disc or a bar, worked out as the
      // graphics card draws them. Gives { t: place on the line, d: depth along the hole }. m: how many pixels away the middle line can be.
      function front(o, q, x, y, m) {
        var O = q.O, Q = q.Q, V = L.vex, w = thick(), one = cam.vh / Hh, K = cam.p * LENS / cam.vh, on = L.slice.on, n = on && cutter(), s = screen(), out = null, run = o.run || [], i, j, u = 0, a, b, A, B, NA, NB, l, r, P, N, t, f, off = o.off || [], end = o.D[o.n - 1];
        function px(t) { return one * Math.max(0.02, 1 - K * t); }
        function on3(X) { return !on || Math.abs(n[0] * X[0] + n[1] * X[1] + n[2] * X[2] / V - L.slice.pos) <= L.slice.half; }
        function at(t) { return [O[0] + Q[0] * t, O[1] + Q[1] * t, O[2] + Q[2] * t]; }
        function less(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
        function take(t, d) { if (t < q.max && (!out || t > out.t)) out = { t: t, d: d }; }
        function place(d) { var p = locate(o, d, []); return { p: [p[0], p[1], p[2] * V], n: [p[3], p[4], p[5] * V] }; }
        function when(P) { return dot(less(P, O), Q) / q.qq; } // where the line passes nearest to a place
        // The round outside between A and B, whose rings stand at right angles to NA and NB. The part between the shares fa and fb counts. flat: the slice looks at the middle line
        function rod(A, B, NA, NB, r, fa, fb, tell, flat) {
          var D = less(B, A), Z = less(O, A), dd = dot(D, D), dq = dot(D, Q), dz = dot(D, Z), a = q.qq - dq * dq / dd, b = dot(Z, Q) - dz * dq / dd, c = dot(Z, Z) - dz * dz / dd - r * r, h = b * b - a * c, dN = less(NB, NA), i, j, t, X, Y, f, g; if (!(a > 1e-12) || h < 0) return; h = Math.sqrt(h);
          for (i = 0; i < 2; i++) { // the near wall, and the far wall where the slice has opened the hole
            t = (-b + (i ? -h : h)) / a; X = at(t); Y = less(X, A); f = dot(Y, D) / dd; for (j = 0; j < 2; j++) { g = dot(Y, dN) - dot(D, NA) - 2 * f * dot(D, dN); if (g) f -= (dot(Y, NA) + f * (dot(Y, dN) - dot(D, NA)) - f * f * dot(D, dN)) / g; }
            if (f >= fa - 1e-9 && f <= fb + 1e-9 && on3(flat ? [A[0] + D[0] * f, A[1] + D[1] * f, A[2] + D[2] * f] : X)) take(t, tell(clamp(f, fa, fb)));
          }
        }
        function lid(P, N, r, d, flat) { var z = dot(Q, N), t, X, Y; if (Math.abs(z) < 1e-9) return; t = dot(less(P, O), N) / z; X = at(t); Y = less(X, P); if (dot(Y, Y) <= r * r && on3(flat ? P : X)) take(t, d); }
        for (i = 0; i < o.n - 1; i++) {
          j = (o.at + i) * 4; a = s.a[j + 2]; b = s.a[j + 6]; if (a < 0.02 && b < 0.02) continue; if (a > 0.02 && b > 0.02 && near([s.a[j], s.a[j + 1], a], [s.a[j + 4], s.a[j + 5], b], x, y).d > m) continue;
          A = [o.X[i], o.Y[i], o.Z[i] * V]; B = [o.X[i + 1], o.Y[i + 1], o.Z[i + 1] * V]; j = i * 3; NA = [o.T[j], o.T[j + 1], o.T[j + 2] * V]; NB = [o.T[j + 3], o.T[j + 4], o.T[j + 5] * V]; l = o.D[i + 1] - o.D[i]; if (!(l > 0)) continue;
          r = Math.max(w.w, w.p * px(when(A.map(function (c, k) { return (c + B[k]) / 2; })))); f = function (f) { return o.D[i] + l * f; };
          rod(A, B, NA, NB, r * 0.34, 0, 1, f); while (u < run.length && run[u + 1] <= o.D[i]) u += 3;
          for (j = u; j < run.length && run[j] < o.D[i + 1]; j += 3) rod(A, B, NA, NB, r * run[j + 2] / 100, Math.max(0, (run[j] - o.D[i]) / l), Math.min(1, (run[j + 1] - o.D[i]) / l), f);
        }
        for (j = 0; j < run.length; j += 3) { // the ends of the coloured pieces. Just inside, so that the depth belongs to the piece
          P = place(run[j]); t = when(P.p); r = run[j + 2] / 100 * Math.max(w.w, w.p * px(t)); N = less(P.p, at(t)); if (dot(N, N) < r * r * 4) lid(P.p, P.n, r, run[j]); P = place(run[j + 1]); N = less(P.p, at(when(P.p))); if (dot(N, N) < r * r * 4) lid(P.p, P.n, r, run[j + 1] - Math.min(1e-3, (run[j + 1] - run[j]) / 3));
        }
        P = place(0); t = when(P.p); N = less(P.p, at(t)); r = Math.max(w.w * 1.4, (L.px ? w.p * 1.5 : knob()) * px(t)); f = r * r - dot(N, N); if (f > 0 && on3(P.p)) take(t + Math.sqrt(f / q.qq), 0); // the ball at the collar
        for (j = 0; j < off.length; j += 3) {
          f = (off[j] + off[j + 1]) / 2; P = place(f); t = when(P.p); N = less(P.p, at(t)); r = off[j + 2] / 255;
          if (L.side === 'discs') { r *= Math.max(w.w * 5 * L.sz, (L.px ? w.p * 5 : 4) * L.sz * px(t)); l = r + off[j + 1] - off[j]; if (dot(N, N) > l * l * V * V) continue; A = place(off[j]); B = place(off[j + 1]); i = f; rod(A.p, B.p, A.n, B.n, r, 0, 1, function () { return i; }, 1); lid(A.p, A.n, r, f, 1); lid(B.p, B.n, r, f, 1); continue; }
          b = (L.by === 'g' && L.fat ? 1.45 : 1.15) * Math.max(w.w, w.p * px(t)); r *= Math.max(w.w * 8 * L.sz, (L.px ? w.p * 8 : 5) * L.sz * px(t)); l = b + r + (off[j + 1] - off[j]) * V; if (dot(N, N) > l * l) continue; // a bar: flat, on the right side of the hole
          A = place(off[j]).p; B = less(place(off[j + 1]).p, A); N = [Q[1] * B[2] - Q[2] * B[1], Q[2] * B[0] - Q[0] * B[2], Q[0] * B[1] - Q[1] * B[0]]; a = Math.sqrt(dot(N, N)); if (a < 1e-9) continue; N = N.map(function (c) { return c / a; }); P = [B[1] * N[2] - B[2] * N[1], B[2] * N[0] - B[0] * N[2], B[0] * N[1] - B[1] * N[0]];
          a = dot(Q, P); if (Math.abs(a) < 1e-9) continue; t = dot(less(A, O), P) / a; P = less(at(t), A); a = dot(P, B) / dot(B, B); f = dot(P, N); if (a >= 0 && a <= 1 && f >= b && f <= b + r && on3([A[0] + B[0] * a, A[1] + B[1] * a, A[2] + B[2] * a])) take(t, off[j] + (off[j + 1] - off[j]) * a);
        }
        if (out) out.d = clamp(out.d, 0, end); return out;
      }
      // ---------- models: what is under the pointer ----------
      function sight(x, y) { // every place on the line of sight through a point of the screen is O + t Q; a larger t is nearer to the viewer
        var R = axes(cam.az, cam.dip), k = cam.p * LENS / cam.vh, s = cam.vh / Hh, X = (x - W / 2) * s, Y = (Hh / 2 - y) * s, O = [], Q = [], j, z;
        for (j = 0; j < 3; j++) { z = j === 2 ? L.vex : 1; O[j] = (R[0][j] * X + R[1][j] * Y) / z + cam.t[j]; Q[j] = (R[2][j] - k * (R[0][j] * X + R[1][j] * Y)) / z; }
        return { O: O, Q: Q, max: k > 0 ? 0.98 / k : D.all * 6 * L.vex };
      }
      // the piece of a line, or the point, that lies nearest to a place on the screen. A(k, o) gives both ends of number k
      function along(pt, n, A, x, y, tol, box) {
        var p = projector(cam, W, Hh, L.vex), o = [], a = [0, 0, 0, 0], b = [0, 0, 0, 0], best = null, k, r, j, z, at = pt.at, x0, x1, y0, y1, q;
        for (k = 0; k < n; k++) {
          if (box && k % BOX === 0) { // whole boxes that lie elsewhere on the screen
            x0 = y0 = 1e9; x1 = y1 = -1e9; z = k / BOX * 6;
            for (j = 0; j < 8; j++) { p(box[z + (j & 1 ? 3 : 0)] + at[0], box[z + 1 + (j & 2 ? 3 : 0)] + at[1], box[z + 2 + (j & 4 ? 3 : 0)] + at[2], a); if (a[2] < 0.02) { x0 = y0 = -1e9; x1 = y1 = 1e9; break; } if (a[0] < x0) x0 = a[0]; if (a[0] > x1) x1 = a[0]; if (a[1] < y0) y0 = a[1]; if (a[1] > y1) y1 = a[1]; }
            if (x < x0 - tol || x > x1 + tol || y < y0 - tol || y > y1 + tol) { k += BOX - 1; continue; }
          }
          A(k, o); p(o[0] + at[0], o[1] + at[1], o[2] + at[2], a); p(o[3] + at[0], o[4] + at[1], o[5] + at[2], b); if (a[2] < 0.02 || b[2] < 0.02) continue;
          r = near(a, b, x, y); if (r.d > tol || (best && r.d > best.d - 0.01)) continue;
          q = [0, 1, 2].map(function (j) { return o[j] + (o[j + 3] - o[j]) * r.t + at[j]; }); if (within(q[0], q[1], q[2])) best = { d: r.d, k: k, f: r.t, x: q[0], y: q[1], z: q[2], e: a[3] + (b[3] - a[3]) * r.t };
        }
        return best;
      }
      function corner(m, k, x, y, z) { // the shares of the second and third corner at a place in triangle k
        var t = m.t, v = m.v, a = t[k * 3] * 3, b = t[k * 3 + 1] * 3, c = t[k * 3 + 2] * 3, u = [v[b] - v[a], v[b + 1] - v[a + 1], v[b + 2] - v[a + 2]], w = [v[c] - v[a], v[c + 1] - v[a + 1], v[c + 2] - v[a + 2]], p = [x - v[a], y - v[a + 1], z - v[a + 2]], uu = dot(u, u), uw = dot(u, w), ww = dot(w, w), pu = dot(p, u), pw = dot(p, w), d = uu * ww - uw * uw;
        return d ? [clamp((ww * pu - uw * pw) / d, 0, 1), clamp((uu * pw - uw * pu) / d, 0, 1)] : [0, 0];
      }
      function under(x, y, tol) { // every part below the pointer, the nearest place of each
        var s = sight(x, y), out = [], on = L.slice.on, n = on ? cutter() : null, px = cam.vh / Hh;
        D.parts.forEach(function (pt, i) {
          var m = pt.m, l = L.parts[i], T = pt.tone, h = null, O, v, t, c, some; if (l.off || !pt.hue) return;
          O = [s.O[0] - pt.at[0], s.O[1] - pt.at[1], s.O[2] - pt.at[2]]; some = T && Object.keys(T.hid).length;
          if (m.kind === 'surface') {
            if (on) { if (!pt.line) return; v = pt.line.p; h = along(pt, pt.line.k.length, function (k, o) { for (var j = 0; j < 6; j++) o[j] = v[k * 6 + j]; }, x, y, tol, null); if (h) h.k = pt.line.k[h.k]; }
            else if (l.a < 0.98) h = rayMesh(m, O, s.Q, s.max, some ? function (k, a, b) { return pt.g.mode === 1 ? !T.hid[T.of(worth(pt, pt.d, k, a, b))] : !!pt.hue(k); } : null);
          } else if (m.kind === 'blocks') {
            if (!pt.mask) return; if (!on) { if (l.a < 0.98) h = rayGrid(m.grid, O, s.Q, s.max, function (c) { return pt.mask[c]; }); }
            else { v = dot(n, s.Q); t = (L.slice.pos - dot(n, s.O)) / v; if (Math.abs(v) > 1e-6 && t < s.max) { c = rayGrid(m.grid, [O[0] + s.Q[0] * t, O[1] + s.Q[1] * t, O[2] + s.Q[2] * t], s.Q, 1e-6, function () { return true; }); if (c && c.t === 1e-6 && pt.mask[c.k]) h = { t: t, k: c.k }; } }
          } else if (m.kind === 'lines') h = along(pt, m.n, function (k, o) { var a = m.s[k * 2] * 3, b = m.s[k * 2 + 1] * 3, j; for (j = 0; j < 3; j++) { o[j] = m.v[a + j]; o[j + 3] = m.v[b + j]; } }, x, y, Math.max(tol, 4), m.box);
          else h = along(pt, m.n, function (k, o) { for (var j = 0; j < 3; j++) o[j] = o[j + 3] = m.v[k * 3 + j]; }, x, y, Math.max(tol, 5), m.box);
          if (!h) return; if ((m.kind === 'lines' || m.kind === 'points') && !pt.hue(h.k)) return;
          if (h.t !== undefined) { h.x = s.O[0] + s.Q[0] * h.t; h.y = s.O[1] + s.Q[1] * h.t; h.z = s.O[2] + s.Q[2] * h.t; h.e = h.t; } else if (!on || m.kind !== 'surface') h.e += 4 * px;
          h.p = i; h.op = on || m.s || m.kind === 'points' ? 1 : 1 - l.a; out.push(h);
        });
        return out.sort(function (a, b) { return b.e - a.e; });
      }
      // Does something solid of the model stand in front of a place? Then no word goes there. When this takes too long for one picture, the last answer (kept in q) counts.
      function covered(x, y, e, q) {
        if (!D.parts.length || L.slice.on) return false; if (ui.cost > 5) return !!q.cov; var t = root.performance.now(), s = null, r = false, i, pt, l, O, h;
        for (i = 0; i < D.parts.length && !r; i++) {
          pt = D.parts[i]; l = L.parts[i]; if (l.off || l.a > 0.45 || !pt.hue || (pt.kind !== 'surface' && !pt.mask)) continue; s = s || sight(x, y); O = [s.O[0] - pt.at[0], s.O[1] - pt.at[1], s.O[2] - pt.at[2]];
          h = pt.mask ? rayGrid(pt.m.grid, O, s.Q, s.max, function (c) { return pt.mask[c]; }) : rayMesh(pt.m, O, s.Q, s.max, null); r = !!h && h.t > e + D.size * 0.004;
        }
        ui.cost += root.performance.now() - t; return q.cov = r;
      }
      // What a click means: the hole or the part in front. A thing that is more than half see-through gives way to what stands behind it.
      function pick(x, y, tol) {
        var l = D.parts.length ? under(x, y, tol) : [], f = l.filter(function (q) { return q.op >= 0.5; })[0], o = L.nohole ? null : pickHole(x, y, tol, f && !L.slice.on ? f.e : -1e30);
        return o || f || l[0] || null;
      }
      function worth(pt, d, k, a, b) { // a number between the corners of a triangle
        var v = d.values, t = pt.m.t; return v[t[k * 3]] * (1 - a - b) + v[t[k * 3 + 1]] * a + v[t[k * 3 + 2]] * b;
      }
      function told(r) { // everything the part carries at that place: [name, words, does it make the colour]
        var pt = D.parts[r.p], m = pt.m, s = L.parts[r.p], c;
        return m.data.map(function (d, j) {
          var v = d.values, x, k = r.k; if (d.type === 'color') return null;
          if (d.on === 'vertices' && m.kind === 'surface') { c = c || corner(m, k, r.x - pt.at[0], r.y - pt.at[1], r.z - pt.at[2]); if (d.type === 'number') x = worth(pt, d, k, c[0], c[1]); else x = v[m.t[k * 3 + (c[0] > 0.5 ? 1 : c[1] > 0.5 ? 2 : 0)]]; }
          else if (d.on === 'vertices' && m.kind === 'lines') { x = v[m.s[k * 2 + (r.f > 0.5 ? 1 : 0)]]; if (d.type === 'number') x = v[m.s[k * 2]] * (1 - r.f) + v[m.s[k * 2 + 1]] * r.f; }
          else x = v[k];
          return [d.name || 'Value', d.type === 'number' ? (x === x ? five(x) : 'no value') : d.type === 'class' ? (x >= 0 && d.names[x] !== undefined ? String(d.names[x]) : 'no value') : String(x), s.by >= 0 && D.fields[s.by].parts[r.p] === j];
        }).filter(Boolean).sort(function (a, b) { return b[2] - a[2]; });
      }
      function spotWords(r) { var O = D.data.origin || ZERO, k = dec(D.size / 500); return fmt(r.x + O[0], k) + ' E, ' + fmt(r.y + O[1], k) + ' N, elevation ' + fmt(r.z + O[2], Math.max(1, k)) + (D.data.unit ? ' ' + D.data.unit : ''); }
      function choosePart(r) { sel = null; picked(); mod = r; ui.part = r ? r.p : ui.part; note.classList.add('is-off'); fillCard(); place(); marks(); later(3); if (api.onselect) api.onselect(r && D.parts[r.p].name); }
      function partCard() {
        var pt = D.parts[mod.p], m = pt.m, l = mod.k === undefined ? [] : told(mod), g = m.grid, b, k = mod.k;
        card.appendChild(h('button', { type: 'button', class: 'h3d__x', 'aria-label': 'Close', click: function () { choosePart(null); cv.focus({ preventScroll: true }); }, text: '\u00d7' }));
        card.appendChild(h('h4', { text: pt.name })); card.appendChild(h('p', { text: sizeWords(m) }));
        if (k !== undefined) {
          card.appendChild(h('p', {}, [h('b', { text: spotWords(mod) })]));
          if (g) card.appendChild(h('p', { text: 'Block ' + [k % g.size[0], Math.floor(k / g.size[0]) % g.size[1], Math.floor(k / g.size[0] / g.size[1])].map(function (q, j) { return q + 1 + ' of ' + g.size[j]; }).join(', ') }));
          l.slice(0, 12).forEach(function (q) { card.appendChild(h('p', {}, [q[0] + ': ', h('b', { text: q[1] })])); }); if (l.length > 12) card.appendChild(h('small', { text: 'and ' + (l.length - 12) + ' more values' }));
        }
        b = h('div', { class: 'h3d__two' }, [h('button', { type: 'button', class: 'h3d__go', text: alone(mod.p) ? 'Show all' : 'Only this one', click: function () { only(mod.p); } }), h('button', { type: 'button', class: 'h3d__go', text: 'Hide it', click: function () { eye(mod.p, 0); } })]);
        if (D.parts.length + (D.holes.length ? 1 : 0) > 1) card.appendChild(b);
      }

      // ---------- models: the list of the parts ----------
      function isOff(i) { return i < 0 ? !!L.nohole : !!L.parts[i].off; }
      function setOff(i, off) { if (i < 0) L.nohole = off ? 1 : 0; else { L.parts[i].off = off ? 1 : 0; if (!off && !D.parts[i].hue) skin(i); } }
      function everyone(f) { if (D.holes.length) f(-1); D.parts.forEach(function (p, i) { f(i); }); }
      function alone(i) { var n = 0; everyone(function (j) { if (!isOff(j)) n++; }); return n === 1 && !isOff(i); }
      function eye(i, on) { setOff(i, !on); shifted(); }
      function shifted(fly) { // other things are to be seen now: the box, the grid and the lists follow
        if (mod && isOff(mod.p)) mod = null; if (sel && L.nohole) sel = null; picked(); bounds(D, L); fillCard(); legend(); marks(); place(); ver++;
        if (W && (fly || !moved)) { halt(); go(fit(cam.az, cam.dip, L.flat ? 0 : cam.p, shownPts()), 450); moved = false; } words(); later(3);
      }
      function only(i) { var back = alone(i); everyone(function (j) { setOff(j, !back && j !== i); }); ui.part = i < 0 ? ui.part : i; shifted(1); }
      function near2(i) { halt(); var p = i < 0 ? D.ho : D.parts[i]; if (isOff(i)) { setOff(i, 0); shifted(); } go(fit(cam.az, cam.dip, L.flat ? 0 : 1, p.pts), 500); moved = true; }
      function list() { // one row for each part: eye, colour, name, see-through, only this one
        var box = ctl.list; box.textContent = ''; ctl.rows = {}; if (D.parts.some(function (p) { return p.kind === 'surface' || p.kind === 'blocks'; })) box.appendChild(h('div', { class: 'h3d__pr h3d__ph', 'aria-hidden': 'true' }, [h('i'), h('i'), h('i'), h('small', { text: 'see-through' })]));
        everyone(function (i) {
          var s = i < 0 ? null : L.parts[i], pt = D.parts[i], name = i < 0 ? 'Drill holes (' + fmt(D.holes.length) + ')' : pt.name, r = {}, glassy = i >= 0 && (pt.kind === 'surface' || pt.kind === 'blocks');
          r.eye = h('button', { type: 'button', class: 'h3d__e', click: function () { eye(i, isOff(i)); } });
          r.col = i < 0 ? h('i') : h('input', { type: 'color', value: s.c, title: 'Colour', 'aria-label': 'Colour of ' + name, input: function () { s.c = r.col.value; s.by = -1; skin(i); legend(); later(3); }, change: function () { more(); marks(); } });
          r.name = h('button', { type: 'button', class: 'h3d__nm', title: name + (i < 0 ? '' : '. ' + sizeWords(pt.m)) + '. Double click: only this one', text: name, click: function () { if (i < 0) return; ui.part = ui.part === i && !ctl.more.hidden ? -1 : i; more(); marks(); }, dblclick: function () { only(i); more(); } });
          r.a = glassy ? h('input', { type: 'range', min: 0, max: 100, step: 5, title: 'See-through', 'aria-label': 'How see-through ' + name + ' is', input: function () { s.a = +r.a.value / 100; if (ui.part === i && ctl.glass) ctl.glass.value = r.a.value; later(3); } }) : h('span');
          r.only = h('button', { type: 'button', class: 'h3d__e', title: 'Only this one', 'aria-label': 'Show only ' + name, icon: 'only', click: function () { only(i); } });
          r.words = name.toLowerCase(); box.appendChild(r.el = h('div', { class: 'h3d__pr' }, [r.eye, r.col, r.name, r.a, r.only])); ctl.rows[i] = r;
        });
      }
      function ribbon(i) { // the colours of a part that is coloured by a value
        var F = D.fields[L.parts[i].by]; return !F ? null : F.type === 'color' ? ['#b5705f', '#c9a45c', '#7fae87', '#6f9fb8'] : F.type === 'class' ? F.codes.slice(0, 5).map(function (c) { return c.colour; }) : scale(keyOf(L.parts[i].by)).hex;
      }
      function beside(l) { return 'linear-gradient(90deg,' + (l.length > 1 ? l : l.concat(l)).join(',') + ')'; }
      function marks() { // the rows show how things stand
        if (!ctl.rows) return; var q = ctl.find ? ctl.find.value.trim().toLowerCase() : '', n = 0, all = 0;
        everyone(function (i) {
          var r = ctl.rows[i], off = isOff(i), t = r.name.textContent; r.el.hidden = !!q && r.words.indexOf(q) < 0; r.el.className = 'h3d__pr' + (off ? ' is-off' : '') + (i >= 0 && ui.part === i ? ' is-on' : ''); all++; if (!off) n++;
          if (r.off !== off) { r.off = off; r.eye.innerHTML = ICON[off ? 'shut' : 'eye']; r.eye.title = off ? 'Show it' : 'Hide it'; r.eye.setAttribute('aria-label', (off ? 'Show ' : 'Hide ') + t); r.eye.setAttribute('aria-pressed', String(!off)); }
          if (i < 0) { r.col.style.background = L.by === 'n' ? THEME[L.bg].one : beside(L.by === 'g' ? scale(L.g).hex : D.rocks[L.r].codes.slice(0, 5).map(function (c) { return c.colour; })); return; } t = ribbon(i); r.col.style.background = t ? beside(t) : ''; r.col.classList.toggle('is-by', !!t); if (r.col.value !== L.parts[i].c) r.col.value = L.parts[i].c; if (r.a.type) r.a.value = L.parts[i].a * 100; r.name.setAttribute('aria-expanded', String(ui.part === i)); r.only.setAttribute('aria-pressed', String(!off && n === 1 && alone(i)));
        });
        if (ctl.count) ctl.count.textContent = n === all ? (all === 2 ? 'Both' : 'All ' + all) + ' are shown. ' : n + ' of ' + all + ' are shown. ';
      }
      function repaint(i) { skin(i); if (D.parts[i].kind === 'blocks') bounds(D, L); if (L.slice.on) words(); legend(); marks(); later(3); if (mod) { fillCard(); layout(); } }
      function more() { // the settings of the chosen part
        var b = ctl.more, i = ui.part, pt = D.parts[i], s, m, F, k, w, c, f; if (!b) return; b.textContent = ''; ctl.glass = null; b.hidden = !pt; if (!pt) return; s = L.parts[i]; m = pt.m; F = D.fields[s.by];
        b.appendChild(h('p', { class: 'h3d__pn' }, [h('b', { text: pt.name }), h('small', { text: sizeWords(m) })]));
        if (pt.f.length) {
          c = choice([[-1, 'Its own colour']].concat(pt.f.map(function (j) { return [j, D.fields[j].name]; })), function (v) { s.by = +v; repaint(i); more(); }); c.value = s.by; b.appendChild(field('Colour by', c));
          if (F && F.type === 'number') { w = h('small', {}); f = h('div', { class: 'h3d__cuts' }); b.appendChild(h('div', {}, [w, f])); cutBox(keyOf(s.by), w, f); }
        }
        if (m.kind === 'blocks') {
          k = pt.f.filter(function (j) { return D.fields[j].type === 'number'; });
          if (k.length) {
            f = h('input', { type: 'text', inputmode: 'decimal', value: s.min === null || s.min === undefined ? '' : String(s.min), placeholder: 'all', 'aria-label': 'Show the blocks from this value up', change: function () { var v = typed(f.value); s.min = v === v ? v : null; if (s.ff === undefined) s.ff = k[0]; repaint(i); more(); } });
            c = choice(k.map(function (j) { return [j, D.fields[j].name]; }), function (v) { s.ff = +v; s.min = D.fields[s.ff].auto[0]; repaint(i); more(); }); c.value = s.ff; c.setAttribute('aria-label', 'Value of the cut-off'); b.appendChild(field('Show from', h('div', { class: 'h3d__two' }, [k.length > 1 ? c : null, f])));
          }
          b.appendChild(h('small', { text: fmt(pt.shown) + ' of ' + fmt(m.n) + ' blocks are shown.' + (pt.much ? ' These are too many to draw: choose a higher cut-off.' : '') }));
        }
        if (m.kind === 'surface' || m.kind === 'blocks') { ctl.glass = slide(0, 100, 5, function (v) { s.a = v / 100; marks(); later(3); }); ctl.glass.value = s.a * 100; b.appendChild(field('See-through', ctl.glass)); }
        b.appendChild(h('div', { class: 'h3d__two' }, [h('button', { type: 'button', class: 'h3d__go', text: 'Go to it', click: function () { near2(i); } }), D.parts.length + D.holes.length > 1 ? h('button', { type: 'button', class: 'h3d__go', text: 'Only this one', click: function () { only(i); } }) : null]));
      }
      function partSettings() { // the head of the settings when there are models
        var some = D.parts.filter(function (p) { return p.kind === 'surface'; }).length, thin2 = D.parts.some(function (p) { return p.kind === 'lines' || p.kind === 'points'; }), all, n = D.parts.length + (D.holes.length ? 1 : 0);
        set.appendChild(heading2('Parts'));
        if (D.parts.length > 12) { ctl.find = h('input', { type: 'search', placeholder: 'Find a part', 'aria-label': 'Find a part', input: function () { marks(); } }); set.appendChild(ctl.find); }
        set.appendChild(ctl.list = h('div', { class: 'h3d__pl' })); list();
        if (n > 1) set.appendChild(h('p', { class: 'h3d__sm', role: 'group', 'aria-label': 'All parts' }, [ctl.count = h('span'), h('button', { type: 'button', class: 'h3d__link', text: 'Show all', click: function () { everyone(function (i) { setOff(i, 0); }); shifted(); } }), ' ', h('button', { type: 'button', class: 'h3d__link', text: 'Hide all', click: function () { everyone(function (i) { setOff(i, 1); }); shifted(); } })]));
        set.appendChild(ctl.more = h('div', { class: 'h3d__more', hidden: true }));
        if (some > 1) { all = slide(0, 100, 5, function (v) { D.parts.forEach(function (p, i) { if (p.kind === 'surface') L.parts[i].a = v / 100; }); marks(); if (ctl.glass) ctl.glass.value = v; later(3); }); all.value = 40; set.appendChild(field('All surfaces', all)); all.title = 'See-through, for all surfaces at once'; }
        if (some) set.appendChild(tick('Lines of the mesh', 'mesh', function () { later(3); if (L.mesh && !D.parts.some(function (q, i) { return !L.parts[i].off && q.kind === 'surface' && q.m.edge * Hh / cam.vh > 2; })) hint('From here the triangles are too small to see. Zoom in', 3500); }));
        more();
        if (thin2) { ctl.psz = slide(0.4, 5, 0.2, function (v) { L.psz = v; later(3); }); set.appendChild(field('Line width', ctl.psz)); }
      }

      function unitText(g) { return (g.unit ? ' ' + g.unit : '') + ' ' + g.name; }
      function facts(k, d) { // rock and every grade at a depth: [name, words, from and to, does it make the colour]
        var out = [], g = mainGrade();
        D.rocks.forEach(function (r, j) { var i = hit(r.per[k], d), c = i < 0 ? null : r.codes[r.per[k][i + 2]], on = L.by === 'r' && j === L.r; if (c || on) out.push([(D.rocks.length > 1 ? r.name + ': ' : ''), c ? c.code + (c.text && c.text !== c.code ? ' (' + c.text + ')' : '') : 'not logged here', '', on]); });
        D.grades.forEach(function (q, j) { var i = hit(q.per[k], d), l = q.per[k]; if (i >= 0) out.push(['', grade(l[i + 2]) + unitText(q), j === g ? trim(l[i], 2) + ' to ' + trim(l[i + 1], 2) + ' ' + D.data.dunit : '', j === g]); else if (j === g) out.push([q.name + ': ', 'not sampled here', '', true]); });
        return out;
      }
      function showTip(r, x, y) {
        tip.textContent = ''; if (!r) { tip.hidden = true; return; }
        if (r.p !== undefined) { tip.appendChild(h('b', { text: D.parts[r.p].name })); told(r).slice(0, 3).forEach(function (f) { tip.appendChild(h('span', {}, [f[0] + ': ', h('b', { text: f[1] })])); }); tip.appendChild(h('span', { text: 'elevation ' + fmt(r.z + origin()[2], Math.max(1, dec(D.size / 500))) + ' ' + D.data.unit })); }
        else tip.appendChild(h('b', { text: r.h.id + ', ' + fmt(r.d, 1) + ' ' + D.data.dunit }));
        if (r.h) { var l = facts(r.k, r.d), n = l.length; if (n > 9) l = l.filter(function (f) { return f[3]; }).concat(l.filter(function (f) { return !f[3]; })).slice(0, 8); l.forEach(function (f) { tip.appendChild(h('span', {}, [f[0], h('b', { text: f[1] }), f[2] ? ', ' + f[2] : ''])); }); if (n > l.length) tip.appendChild(h('span', { text: 'and ' + (n - l.length) + ' more: click the hole' })); }
        tip.hidden = false; var w = tip.offsetWidth, hh = tip.offsetHeight;
        x = x + 16 + w > W ? x - w - 14 : x + 16; y = clamp(y + 14 + hh > Hh ? y - hh - 12 : y + 14, 4, Math.max(4, Hh - hh - 4)); tip.style.transform = 'translate(' + Math.round(Math.max(4, x)) + 'px,' + Math.round(y) + 'px)';
      }
      function mainGrade() { return L.by === 'g' ? L.g : L.side !== 'none' ? L.sg : D.grades.length ? L.g : -1; }
      function cutFor(g) { var c = cutsOf(g); return L.cut[g] > 0 ? L.cut[g] : c[c.length >> 1]; }
      function place() {
        var c = goal ? goal.b : cam, p, w, y, z, i, v, q = [0, 0, 0, 0], n = 0, m = 0, r;
        ui.side = 0; if (!sel || card.hidden || W < 620) { layout(); return; }
        layout(); p = projector(c, W, Hh, L.vex); w = card.offsetWidth; y = card.offsetTop - 8; z = y + card.offsetHeight + 16; r = W - ui.key - 24 - w;
        for (i = 0; i <= 40; i++) { v = locate(sel, sel.total * i / 40, []); p(v[0], v[1], v[2], q); if (q[1] < z && q[0] > 4 && q[0] < w + 24 && q[1] > y) n++; if (q[1] < z && q[0] > r - 12 && q[0] < r + w + 12 && q[1] > 4) m++; }
        ui.side = n > m && r > w + 24 ? r : 0; layout();
      }
      function choose(o, d) { note.classList.add('is-off'); if (mod) { mod = null; marks(); } sel = o; selAt = d === undefined ? -1 : d; picked(); fillCard(); place(); later(3); if (api.onselect) api.onselect(o && o.id); }
      function fillCard() {
        var o = sel, g = mainGrade(), k, n = D.data.dunit, O = D.data.origin, q, list, c;
        card.textContent = ''; card.hidden = !o && !mod; if (mod) { partCard(); return; } if (!o) return;
        k = D.holes.indexOf(o); q = o.q;
        card.appendChild(h('button', { class: 'h3d__x', 'aria-label': 'Close', click: function () { choose(null); cv.focus({ preventScroll: true }); }, text: '\u00d7' }));
        card.appendChild(h('h4', { text: o.id }));
        card.appendChild(h('p', {}, [h('b', { text: trim(o.total, 2) + ' ' + n }), ' deep', q.dip !== undefined && q.how !== 2 ? ', dip ' : '', q.how !== 2 && q.dip !== undefined ? h('b', { text: trim(q.dip, 1) + '\u00b0' }) : '', q.how !== 2 && q.az !== undefined ? ', azimuth ' : '', q.how !== 2 && q.az !== undefined ? h('b', { text: trim(q.az, 1) + '\u00b0' }) : '']));
        card.appendChild(h('p', { text: q.how === 2 ? 'No dip or azimuth in the tables: drawn straight down.' : q.how === 1 ? 'No downhole survey: drawn straight at the angle of the collar.' : q.n === 1 ? 'One survey: drawn straight.' : q.n ? 'Path from ' + q.n + ' surveys.' : '' }));
        card.appendChild(h('p', { text: O ? fmt(o.X[0] + O[0]) + ' E, ' + fmt(o.Y[0] + O[1]) + ' N, height ' + fmt(o.Z[0] + O[2]) : 'Local grid: ' + fmt(o.X[0]) + ' E, ' + fmt(o.Y[0]) + ' N, height ' + fmt(o.Z[0]) }));
        if (selAt >= 0) { list = facts(k, selAt); card.appendChild(h('p', {}, ['At ', h('b', { text: fmt(selAt, 1) + ' ' + n }), list.length ? ': ' : ': no data'].concat(list.map(function (f, i) { return h('span', {}, [i ? ', ' : '', f[0], h('b', { text: f[1] })]); })))); }
        if (g >= 0) {
          c = cutFor(g); list = best(D.grades[g].per[k], c, L.waste, 3);
          card.appendChild(h('p', {}, [h('b', { text: 'Best intervals' }), ' from ' + grade(c) + unitText(D.grades[g])]));
          list.slice(0, 3).forEach(function (r) { card.appendChild(h('button', { class: 'h3d__i', title: 'Go there', click: function () { centre(o, (r.from + r.to) / 2, 1); } }, [h('b', { text: trim(r.len, 2) + ' ' + n + ' at ' + grade(r.g) + (D.grades[g].unit ? ' ' + D.grades[g].unit : '') }), ' from ' + trim(r.from, 2) + ' to ' + trim(r.to, 2)])); });
          card.appendChild(h('small', { text: list.length ? 'Lengths along the hole, not true width. Up to ' + trim(L.waste, 1) + ' ' + n + ' of lower grade inside.' : 'Nothing reaches that grade in this hole.' }));
        }
      }
      function centre(o, d, close) { // bring a place on a hole to the middle
        var p = locate(o, d, []), v = close ? Math.min(cam.vh, Math.max(o.total * 0.55, L.wide * 12)) : Math.min(cam.vh, Math.max(o.total * 1.7, L.wide * 20));
        halt(); selAt = d; if (sel !== o) choose(o, d); else { fillCard(); layout(); }
        var b = { az: cam.az, dip: cam.dip, vh: v, t: [p[0], p[1], p[2]], p: cam.p }, R = axes(b.az, b.dip), j, m = W < 620 ? -Hh * 0.13 * v / Hh : 0; for (j = 0; j < 3; j++) b.t[j] += R[1][j] * m / (j === 2 ? L.vex : 1);
        moved = true; go(b, 600); place();
      }

      // ---------- mouse, fingers, keys ----------
      var fingers = {}, nf = 0, drag = null, tapped = { t: 0, x: 0, y: 0 }, hinted = 0;
      function spot(e) { var r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
      function wake() { if (act) return; act = true; cv.style.touchAction = 'none'; }
      function rest() { if (free || !act) return; act = false; cv.style.touchAction = 'pan-y'; }
      function hint(t, ms) { note.textContent = t; note.classList.remove('is-off'); root.clearTimeout(hinted); hinted = root.setTimeout(function () { note.classList.add('is-off'); }, ms || 2600); }
      cv.style.touchAction = act ? 'none' : 'pan-y';
      function two2() { var k = Object.keys(fingers), a = fingers[k[0]], b = fingers[k[1]]; return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, d: Math.max(12, Math.sqrt(Math.pow(a[0] - b[0], 2) + Math.pow(a[1] - b[1], 2))) }; }
      function down(e) {
        if (e.button > 2) return;
        var p = spot(e); halt(); note.classList.add('is-off'); ui.tap = null;
        if (e.pointerType !== 'touch') wake();
        fingers[e.pointerId] = p; nf = Object.keys(fingers).length; showTip(null); hov = null;
        try { cv.setPointerCapture(e.pointerId); } catch (x) { /* a pointer that is already gone */ }
        drag = { p: p, x: p[0], y: p[1], t: e.timeStamp, far: 0, pan: e.button === 1 || e.button === 2 || e.shiftKey || (e.ctrlKey && e.button === 0), touch: e.pointerType === 'touch', many: nf > 1 || (drag && drag.many) };
        if (nf === 2) drag.two = two2();
        cv.classList.add('is-drag'); if (e.button === 1) e.preventDefault(); later(2);
      }
      function move(e) {
        var p = spot(e), r, w;
        if (!fingers[e.pointerId]) { // only passing over
          if (e.pointerType === 'touch') return;
          r = pick(p[0], p[1], 7); cv.classList.toggle('is-hit', !!r); showTip(r, p[0], p[1]);
          if (r || hov) { hov = r; later(2); }
          return;
        }
        fingers[e.pointerId] = p; if (!drag) return;
        if (nf >= 2) { w = two2(); if (drag.two) { pan(w.x - drag.two.x, w.y - drag.two.y); zoom(drag.two.d / w.d, w.x, w.y); } drag.two = w; wake(); return; }
        drag.far = Math.max(drag.far, Math.abs(p[0] - drag.x) + Math.abs(p[1] - drag.y));
        if (drag.touch && !act) { if (drag.far <= 8) return; if (Math.abs(p[1] - drag.y) > Math.abs(p[0] - drag.x)) drag.page = 1; if (drag.page) return; }
        if (drag.far > (drag.touch ? 8 : 3)) { wake(); if (drag.pan) pan(p[0] - drag.p[0], p[1] - drag.p[1]); else orbit(p[0] - drag.p[0], p[1] - drag.p[1]); drag.p = p; }
      }
      function up(e) {
        var d = drag, p = spot(e), r, twice;
        if (!fingers[e.pointerId]) return;
        delete fingers[e.pointerId]; nf = Object.keys(fingers).length;
        if (nf) { drag = { p: fingers[Object.keys(fingers)[0]], x: 0, y: 0, far: 99, many: true, touch: true, t: 0 }; return; }
        drag = null; cv.classList.remove('is-drag'); later(3);
        if (e.type !== 'pointerup' || !d || d.many || d.far > (d.touch ? 8 : 3) || d.pan || d.page) return;
        wake(); r = pick(p[0], p[1], d.touch ? 22 : 9); if (d.touch) ui.tap = [e.timeStamp, e.clientX, e.clientY];
        twice = e.timeStamp - tapped.t < 380 && Math.abs(p[0] - tapped.x) + Math.abs(p[1] - tapped.y) < 26; tapped = { t: twice ? 0 : e.timeStamp, x: p[0], y: p[1] };
        if (r && r.p !== undefined) { choosePart(r); if (twice) { moved = true; go({ az: cam.az, dip: cam.dip, vh: Math.max(limits()[0], cam.vh * 0.5), t: [r.x, r.y, r.z], p: cam.p }, 500); } }
        else if (r && (d.touch || twice)) centre(r.h, r.d, twice); else if (r) choose(r.h, r.d); else if (twice) zoomTo(p, 0.5); else if (sel || mod) choose(null);
      }
      box.addEventListener('click', function (e) { var t = ui.tap; if (t && e.target !== cv && e.detail && e.timeStamp - t[0] < 700 && Math.abs(e.clientX - t[1]) + Math.abs(e.clientY - t[2]) < 40) { ui.tap = null; e.preventDefault(); e.stopPropagation(); } }, true);
      function zoomTo(p, f) { var c = { az: cam.az, dip: cam.dip, vh: cam.vh, t: cam.t.slice(), p: cam.p }, b; zoom(f, p[0], p[1]); b = cam; cam = c; go(b, 300); }
      function leave() { showTip(null); if (hov) { hov = null; later(2); } }
      function menu(e) { e.preventDefault(); }
      function wheel(e) {
        var p = spot(e), d = e.deltaY * (e.deltaMode === 1 ? 28 : e.deltaMode === 2 ? 300 : 1);
        if (!act && !e.ctrlKey && !e.metaKey) { hint('Click the view first, then the wheel zooms'); return; }
        e.preventDefault(); halt(); showTip(null); zoom(Math.exp(clamp(d * (e.ctrlKey && Math.abs(d) < 30 ? 0.012 : 0.0014), -0.6, 0.6)), p[0], p[1]);
      }
      function outside(e) { if (!box.contains(e.target)) rest(); }
      DOC.addEventListener('pointerdown', outside, true);
      function press(e) {
        var k = e.key, s = e.shiftKey, a = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[k];
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        if (a) { halt(); if (s) pan(-a[0] * 40, -a[1] * 40); else orbit(a[0] * 13, a[1] * 12); }
        else if (k === '+' || k === '=') { halt(); zoom(0.83); } else if (k === '-' || k === '_') { halt(); zoom(1.2); }
        else if (k === 'Home' || k === '0') view('home'); else if (k === '1') view('above'); else if (k === '2') view('south'); else if (k === '3') view('west');
        else if (k === ' ') turn(!turning); else if (k === 'Escape') { if (sel || mod) choose(null); else if (box.classList.contains('is-full')) full(false); else return; } else return;
        e.preventDefault();
      }

      // ---------- buttons ----------
      function full(on) {
        var f = DOC.fullscreenElement || DOC.webkitFullscreenElement;
        on = on === undefined ? !box.classList.contains('is-full') : on;
        box.classList.toggle('is-full', on); if (ui.full) ui.full.setAttribute('aria-pressed', String(on)); if (on) wake();
        try { if (on && !f && (box.requestFullscreen || box.webkitRequestFullscreen)) { var q = (box.requestFullscreen || box.webkitRequestFullscreen).call(box); if (q && q.catch) q.catch(function () { }); } else if (!on && f) (DOC.exitFullscreen || DOC.webkitExitFullscreen).call(DOC); } catch (e) { /* the box still fills the window */ }
        resize();
      }
      function onFull() { if (!(DOC.fullscreenElement || DOC.webkitFullscreenElement) && box.classList.contains('is-full')) { box.classList.remove('is-full'); if (ui.full) ui.full.setAttribute('aria-pressed', 'false'); resize(); } }
      DOC.addEventListener('fullscreenchange', onFull); DOC.addEventListener('webkitfullscreenchange', onFull);
      function button(text, label, fn, icon, o) { var b = h('button', { type: 'button', title: label, 'aria-label': label, class: icon ? 'is-icon' : null, click: fn }, text ? [text] : null); if (icon) b.innerHTML = ICON[icon]; if (o) b.setAttribute('aria-pressed', 'false'); bar.appendChild(b); return b; }
      button('Above', 'Look from above', function () { view('above'); }); button('South', 'Look from the south, towards north', function () { view('south'); }); button('West', 'Look from the west, towards east', function () { view('west'); });
      button('', 'Whole model in 3D', function () { view('home'); }, 'home'); ui.turn = button('', 'Turn slowly', function () { turn(!turning); }, 'turn', 1);
      if (opts.file) button('', 'Save this view as a picture', function () { save(); }, 'shot');
      ui.full = button('', 'Fill the screen', function () { full(); }, 'full', 1); ui.full.classList.add('h3d__fs'); if (free) box.classList.add('is-own');
      if (!opts.panel) ui.set = button('', 'Settings', function () { sheet.hidden = !sheet.hidden; ui.set.setAttribute('aria-pressed', String(!sheet.hidden)); if (!sheet.hidden) card.hidden = true; else fillCard(); layout(); later(2); }, 'set', 1);

      // ---------- legend ----------
      function classWords(c, i) { function t(v) { return five(v, 7); } return !c.length ? 'all' : i === 0 ? 'under ' + t(c[0]) : i === c.length ? t(c[i - 1]) + ' and over' : t(c[i - 1]) + ' to ' + t(c[i]); }
      function keys() { // what the colours mean, as lists: [heading, [[colour, words, hidden, kind, index]]]
        var out = [], done = {}, add = function (g) { // g: number of a grade, or the name of a value that parts carry
          var F = srcOf(g), s = scale(g), rows = [], i, x = L.hide[hideOf(g)] || {}, low = typeof g === 'number' ? 0 : 9, none = false;
          D.parts.forEach(function (p, j) { var q = L.parts[j]; if (q.off || q.by < 0 || keyOf(q.by) !== g) return; if (p.kind !== 'blocks') { low = 0; none = true; } else low = Math.min(low, typeof q.min === 'number' && q.ff === q.by ? classOf(q.min, s.cuts) : 0); }); // blocks under their cut-off are not shown, so their classes are left out
          for (i = s.n - 1; i >= Math.min(low, s.n - 1); i--) rows.push([s.hex[i], classWords(s.cuts, i), !!x[i], hideOf(g), i]); if (none && F.none) rows.push([THEME[L.bg].none, 'no value', !!x[-1], hideOf(g), -1]);
          if (g === L.g && L.by === 'g' && !L.nohole && F.gap) rows.push([THEME[L.bg].trace, 'not sampled', false, '', 0]); done[g] = 1; out.push([F.name + (F.unit ? ' ' + F.unit : ''), rows]);
        };
        if (L.by === 'g') add(L.g);
        if (L.by === 'r') { var r = D.rocks[L.r], x = shut('r', L.r); out.push([r.name, r.order.filter(function (i) { return r.sum[i] > 0; }).map(function (i) { return [r.codes[i].colour, r.codes[i].code + (r.codes[i].text && r.codes[i].text !== r.codes[i].code ? ' ' + r.codes[i].text : ''), !!x[i], 'r' + L.r, i]; }).concat(r.gap ? [[THEME[L.bg].trace, 'not logged', false, '', 0]] : [])]); }
        if (L.side !== 'none' && D.grades[L.sg] && !(L.by === 'g' && L.g === L.sg)) add(L.sg);
        if (L.nohole) { out = []; done = {}; } if (D.parts.length) out = out.concat(partKeys(add, done, out));
        return out;
      }
      function partKeys(add, done, out) { // the values that the parts show, then the parts themselves
        var rows = [], more2 = [];
        D.parts.forEach(function (p, i) {
          var s = L.parts[i], F = D.fields[s.by], k = 'f' + s.by, x; if (s.off || !F || F.type === 'color') return; if (F.type === 'number') { if (!done[keyOf(s.by)]) add(keyOf(s.by)); return; } if (done[k]) return; done[k] = 1; x = L.hide[k] || {};
          more2.push([F.name, F.codes.map(function (c, j) { return j; }).filter(function (j) { return F.sum[j]; }).sort(function (a, b) { return F.sum[b] - F.sum[a]; }).map(function (j) { return [F.codes[j].colour, F.codes[j].code, !!x[j], k, j]; }).concat(F.none && p.kind !== 'blocks' ? [[THEME[L.bg].none, 'no value', !!x[-1], k, -1]] : [])]);
        });
        if (D.holes.length) rows.push([THEME[L.bg].collar, 'Drill holes', !!L.nohole, 'p', -1]);
        D.parts.forEach(function (p, i) {
          var s = L.parts[i]; rows.push([s.c, p.name, !!s.off, 'p', i, ribbon(i)]); if (p.kind === 'blocks' && !s.off) rows.push([null, fmt(p.shown) + ' of ' + fmt(p.m.n) + (typeof s.min === 'number' && s.ff >= 0 ? ', ' + D.fields[s.ff].name + ' from ' + five(s.min, 7) : '')]);
        });
        return more2.concat([['Parts', rows]]);
      }
      var folded = {};
      // On a phone the legend would lie on the holes. Of two long lists the rocks start folded (or the second list, when both are metals), 1; in a low window every list does, 2.
      // A press on the heading opens a list, and what the visitor chose stays.
      function crowded(K) { return !W || W >= 620 ? 0 : Hh < 540 ? 2 : K.length > 1 && K.reduce(function (n, k) { return n + (touch ? 32 : 25) + (touch ? 26 : 19) * k[1].length; }, 10) > Hh * 0.38 ? 1 : 0; }
      function idOf(k) { return k[1].length ? k[1][0][3] : ''; }
      function legend() {
        var at = key.scrollTop, K = keys(), first = K.map(idOf).filter(function (i) { return i.charAt(0) === 'r'; })[0] || (K.length ? idOf(K[K.length - 1]) : ''); key.textContent = ''; ui.crowded = crowded(K);
        K.forEach(function (k) {
          var id = idOf(k), shutUp = folded[id] === undefined ? ui.crowded === 2 || (ui.crowded === 1 && (id === first || id === 'p')) || (id === 'p' && k[1].length > 16) : folded[id];
          key.appendChild(h('button', { type: 'button', class: 'h3d__kt', 'aria-expanded': String(!shutUp), title: shutUp ? 'Open the legend' : 'Fold the legend', click: function () { folded[id] = !shutUp; legend(); later(2); } }, [h('span', { text: k[0] })]));
          if (!shutUp) k[1].forEach(function (r) { if (!r[0]) { key.appendChild(h('p', { text: r[1] })); return; } if (!r[3]) { key.appendChild(h('p', { class: 'h3d__kn' }, [h('i', { style: 'background:' + r[0] }), h('span', { text: r[1] })])); return; } key.appendChild(h('button', { type: 'button', 'aria-pressed': String(!r[2]), title: (r[2] ? 'Show ' : 'Hide ') + r[1], click: function () { if (r[3] === 'p') { eye(r[4], r[2]); return; } var x = L.hide[r[3]] || (L.hide[r[3]] = {}); if (x[r[4]]) delete x[r[4]]; else x[r[4]] = 1; paint(); if (D.parts.length) { bounds(D, L); more(); } legend(); later(3); } }, [h('i', { style: 'background:' + (r[5] ? beside(r[5]) : r[0]) }), h('span', { text: r[1] })])); });
        });
        key.hidden = !key.firstChild; key.scrollTop = at; layout();
      }
      function titles() {
        head.textContent = ''; if (D.data.title) head.appendChild(h('b', { text: D.data.title })); if (D.data.note) head.appendChild(h('span', { text: D.data.note }));
        cv.setAttribute('aria-label', '3D view of ' + [D.holes.length ? D.holes.length + ' drill hole' + (D.holes.length === 1 ? '' : 's') : '', D.parts.length ? D.parts.length + ' part' + (D.parts.length === 1 ? '' : 's') + ' of a model' : ''].filter(Boolean).join(' and ') + (D.data.title ? ', ' + D.data.title : '') + '. Arrow keys turn it, plus and minus zoom, Shift with arrows moves it, Home shows all, 1, 2 and 3 look from above, south and west.');
        if (ui.by) { ui.by.remove(); ui.by = null; }
        if (opts.file && D.data.credit) { ui.by = h('a', { class: 'h3d__by', href: D.parts.length ? 'https://geomindai.com/blog/omf-dxf-model-viewer/' : 'https://geomindai.com/blog/3d-drill-hole-viewer/', target: '_blank', rel: 'noopener', text: 'Made with the free viewer at geomindai.com' }); box.appendChild(ui.by); }
        ui.foot = ui.by ? 20 : 0; box.style.setProperty('--foot', ui.foot + 'px'); layout();
      }
      function layout() { // where the words on top of the picture must not go
        var r = [], add = function (e) { if (e && !e.hidden && e.offsetWidth) r.push([e.offsetLeft - 4 - (e === bar || e === note ? e.offsetWidth / 2 : 0), e.offsetTop - 4, e.offsetLeft + e.offsetWidth + 4 - (e === bar || e === note ? e.offsetWidth / 2 : 0), e.offsetTop + e.offsetHeight + 4]); };
        card.style.top = head.offsetHeight && !ui.side ? head.offsetTop + head.offsetHeight + 10 + 'px' : '12px'; card.style.left = ui.side ? ui.side + 'px' : '';
        [head, key, card, bar, sheet].forEach(add); if (ui.by) add(ui.by); ui.boxes = r; ui.key = key.hidden ? 0 : key.offsetWidth; ui.head = head.offsetHeight ? head.offsetTop + head.offsetHeight : 0; ui.keyLow = key.hidden ? 0 : key.offsetTop + key.offsetHeight;
      }

      // ---------- settings ----------
      var set = h('div', { class: 'h3d__set' }), ctl = {};
      function field(label, node, id) { var f = h(node.tagName === 'DIV' ? 'div' : 'label', { class: 'h3d__f' }, [h('span', { text: label }), node]); if (id) ctl[id] = f; return f; }
      function choice(list, fn) { var s = h('select', { change: function () { fn(s.value); } }, list.map(function (q) { return h('option', { value: q[0], text: q[1] }); })); return s; }
      function segs(list, get, fn, label) { var d = h('div', { class: 'h3d__seg', role: 'group', 'aria-label': label }, list.map(function (q) { return h('button', { type: 'button', 'data-v': q[0], text: q[1], title: q[2], click: function () { fn(q[0]); } }); })); d.sync = function () { [].forEach.call(d.children, function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-v') === String(get()))); }); }; return d; }
      function slide(a, b, s, fn, name) { return h('input', { type: 'range', min: a, max: b, step: s, 'aria-label': name, input: function () { fn(+this.value); } }); }
      function byHand(k) { (L.own = L.own || {})[k] = 1; }                                            // these stay when other data comes
      function tick(label, name, fn) { var i = h('input', { type: 'checkbox', change: function () { L[name] = i.checked ? 1 : 0; fn(); } }); ctl[name] = i; return h('label', { class: 'h3d__c' }, [i, label]); }
      function heading2(t) { return h('p', { class: 'h3d__h', text: t }); }
      function settings() {
        var by = D.grades.map(function (g, i) { return ['g' + i, g.name + (g.unit ? ' (' + g.unit + ')' : '')]; }).concat(D.rocks.map(function (r, i) { return ['r' + i, 'Rock: ' + r.name]; }), [['n', 'One colour']]), x;
        set.textContent = ''; ctl = {}; if (D.parts.length) partSettings(); ctl.own = [];
        function mine(e) { set.appendChild(e); ctl.own.push(e); } // only for drill holes
        if (D.holes.length > 1) {
          x = h('input', { type: 'search', list: 'h3d-names', placeholder: 'Find a hole', 'aria-label': 'Find a hole', autocomplete: 'off', spellcheck: 'false', change: function () { var v = x.value.trim().toLowerCase(), f; if (!v) return; f = D.holes.filter(function (o) { return o.id.toLowerCase() === v; })[0] || D.holes.filter(function (o) { return o.id.toLowerCase().indexOf(v) >= 0; })[0]; x.setCustomValidity(''); if (f) { x.value = f.id; centre(f, f.total / 2); selAt = -1; fillCard(); } else { x.value = ''; x.placeholder = 'No hole with "' + v + '"'; } } });
          var names = h('datalist', { id: 'h3d-names' }, D.holes.slice(0, 4000).map(function (o) { return h('option', { value: o.id }); }));
          set.appendChild(h('div', {}, [x, names]));
        }
        mine(heading2(D.parts.length ? 'Drill holes' : 'Colour'));
        ctl.by = choice(by, function (v) { L.by = v.charAt(0); if (L.by !== 'n') L[L.by] = +v.slice(1); change(); }); mine(field('Colour by', ctl.by));
        ctl.cuts = h('div', { class: 'h3d__cuts' }); set.appendChild(ctl.cutsBox = h('div', {}, [ctl.cutsWord = h('small', {}), ctl.cuts]));
        ctl.pal = choice(Object.keys(PAL).map(function (k) { return [k, PAL[k].name]; }), function (v) { L.pal = v; change(); }); set.appendChild(field('Colours', ctl.pal, 'palBox'));
        set.appendChild(tick('Thicker where the grade is higher', 'fat', change)); ctl.fatBox = set.lastChild;
        if (D.grades.length) {
          ctl.side = segs([['none', 'Nothing'], ['discs', 'Discs'], ['bars', 'Bars']], function () { return L.side; }, function (v) { L.side = v; change(); }, 'Beside the hole'); set.appendChild(field('Beside the hole', ctl.side));
          ctl.sg = choice(D.grades.map(function (g, i) { return [i, g.name + (g.unit ? ' (' + g.unit + ')' : '')]; }), function (v) { L.sg = +v; change(); }); set.appendChild(field('Shows', ctl.sg, 'sgBox'));
          ctl.sz = slide(0.3, 3, 0.1, function (v) { L.sz = v; later(3); }); ctl.sz.onchange = function () { change(); }; set.appendChild(field('Size', ctl.sz, 'szBox')); set.appendChild(ctl.sizeWord = h('small', {}));
        }
        set.appendChild(heading2('Slice'));
        ctl.kind = choice([['', 'Off'], ['n', 'Section, looking north'], ['e', 'Section, looking east'], ['a', 'Section, any direction'], ['z', 'Level, seen from above']], function (v) { slice(v); }); set.appendChild(field('Slice', ctl.kind)).classList.add('h3d__w');
        ctl.az = h('input', { type: 'text', inputmode: 'decimal', change: function () { var v = typed(ctl.az.value); if (isFinite(v)) { L.slice.az = ((v % 360) + 360) % 360; slice('a'); } sync(); } }); set.appendChild(field('Looking towards', ctl.az, 'azBox'));
        ctl.pos = slide(0, 1, 0.001, function (v) { L.slice.pos = v; words(); later(3); }, 'Position of the slice'); ctl.posWord = h('output', {}); set.appendChild(field('Position', h('div', {}, [ctl.pos, ctl.posWord]), 'posBox'));
        ctl.half = h('input', { type: 'text', inputmode: 'decimal', change: function () { var v = typed(ctl.half.value); if (v > 0) { L.slice.half = v; byHand('half'); } sync(); later(3); } }); set.appendChild(field('Each side, ' + D.data.unit, ctl.half, 'halfBox'));
        ctl.look = h('button', { type: 'button', class: 'h3d__go', text: 'Look straight at it', click: function () { view('slice'); } }); set.appendChild(ctl.look);
        set.appendChild(heading2('Scene'));
        ctl.wide = slide(0, 100, 1, function (v) { byHand('wide'); if (L.px) L.wpx = 1 + v / 100 * 24; else L.wide = width(v / 100); words(); later(3); }, 'Hole width'); ctl.wideWord = h('output', {}); mine(field('Hole width', h('div', { class: 'h3d__sl' }, [ctl.wide, ctl.wideWord]))); ctl.wide.onchange = function () { change(); };
        ctl.px = segs([[0, D.data.unit === 'ft' ? 'feet' : 'metres'], [1, 'pixels']], function () { return L.px; }, function (v) { L.px = v; change(); }, 'Hole width in'); mine(field('Width in', ctl.px));
        ctl.vex = slide(1, 10, 0.5, function (v) { L.vex = v; words(); ver++; later(3); }, 'Heights, so many times'); ctl.vex.onchange = function () { if (!moved) { halt(); go(fit(cam.az, cam.dip, cam.p, shownPts()), 300); } sync(); }; ctl.vexWord = h('output', {}); set.appendChild(field('Heights', h('div', { class: 'h3d__sl' }, [ctl.vex, ctl.vexWord])));
        ctl.grid = choice([['floor', D.parts.length ? 'Below everything' : 'Below the holes']].concat(D.holes.length ? [['ground', 'At ground level']] : [], [['none', 'Off']]), function (v) { L.grid = v; later(3); }); set.appendChild(field('Grid', ctl.grid));
        ctl.bg = segs([['dark', 'Dark'], ['light', 'Light']], function () { return L.bg; }, function (v) { L.bg = v; change(); }, 'Background'); set.appendChild(field('Background', ctl.bg));
        mine(tick('Hole names', 'names', function () { later(2); })); set.appendChild(tick('No perspective (for measuring)', 'flat', function () { halt(); go({ az: cam.az, dip: cam.dip, vh: cam.vh, t: cam.t.slice(), p: L.flat ? 0 : 1 }, 300); }));
        if (D.grades.length) {
          set.appendChild(heading2('Best intervals of a hole'));
          ctl.cut = h('input', { type: 'text', inputmode: 'decimal', change: function () { var v = typed(ctl.cut.value), g = mainGrade(); if (g >= 0) L.cut[g] = v > 0 ? v : 0; fillCard(); layout(); sync(); } }); ctl.cutBox = field('Grade at least', ctl.cut); set.appendChild(ctl.cutBox);
          ctl.waste = h('input', { type: 'text', inputmode: 'decimal', change: function () { var v = typed(ctl.waste.value); if (v >= 0) L.waste = v; fillCard(); layout(); sync(); } }); set.appendChild(field('Waste inside, up to', ctl.waste));
        }
        if (!D.holes.length) ctl.own.forEach(function (e) { e.hidden = true; });
        sync();
      }
      function width(f) { return D.hs / 1500 * Math.pow(75, f); }                                     // the slider runs from very thin to very thick
      function busiest(n, r) { // the position where a slice of this width holds the most metres of hole
        var w = Math.max(L.slice.half * 2, (r[1] - r[0]) / 400), N = 240, b = [], st = (r[1] - r[0]) / N || 1, i, j, m = Math.max(1, Math.round(w / st)), sum = 0, top = -1, at = 0, mid = (N - m) / 2, q = [], d, k;
        if (!D.holes.length || L.nohole) { sum = 0; m = 0; D.parts.forEach(function (p, j) { if (L.parts[j].off) return; d = p.mean || p.lo.map(function (c, a) { return (c + p.hi[a]) / 2; }); sum += dot(d, n); m++; }); return m ? clamp(sum / m, r[0], r[1]) : (r[0] + r[1]) / 2; } // models only: through their middle
        for (i = 0; i <= N; i++) b.push(0);
        D.holes.forEach(function (h) { k = Math.min(60, Math.max(4, Math.ceil(h.total / D.size * 200))); d = h.D[h.n - 1]; for (i = 0; i < k; i++) { locate(h, d * (i + 0.5) / k, q); j = Math.floor((q[0] * n[0] + q[1] * n[1] + q[2] * n[2] - r[0]) / st); b[clamp(j, 0, N)] += d / k; } });
        for (i = 0; i <= N; i++) { sum += b[i]; if (i >= m) sum -= b[i - m]; j = i - m + 1; if (sum > top * 1.02 || (sum > top * 0.98 && Math.abs(j - mid) < Math.abs(at - mid))) { top = Math.max(top, sum); at = j; } }
        return clamp(r[0] + (at + m / 2) * st, r[0], r[1]);
      }
      function slice(kind) {
        var s = L.slice, r; halt();
        if (!kind) { s.on = 0; view('home'); } else { s.kind = kind; r = span(cutter()); if (!s.on || s.pos < r[0] || s.pos > r[1] || s.was !== kind + s.az) s.pos = busiest(cutter(), r); s.was = kind + s.az; s.on = 1; view('slice'); }
        sync(); later(3);
      }
      function words() {
        var s = L.slice, O = origin(), n = cutter(), v = s.pos + (s.kind === 'a' ? 0 : dot(O, n)), r = span(n), u = D.data.unit;
        if (ctl.posWord) ctl.posWord.textContent = s.kind === 'n' ? fmt(v) + ' N' : s.kind === 'e' ? fmt(v) + ' E' : s.kind === 'z' ? 'height ' + fmt(v) + ' ' + u : fmt(s.pos - r[0]) + ' of ' + fmt(r[1] - r[0]) + ' ' + u;
        if (ctl.wideWord) ctl.wideWord.textContent = L.px ? trim(L.wpx, 0) + ' pixels' : trim(+L.wide.toPrecision(2), 2) + ' ' + u;
        if (ctl.vexWord) ctl.vexWord.textContent = L.vex === 1 ? 'true height' : 'x' + trim(L.vex, 1);
      }
      function cutBox(k, word, box2) { // the cut-offs of a grade or of a value of the parts, to type over
        var c = scale(k), F = srcOf(k), hk = hideOf(k), v = c.cuts, n = v.length; word.textContent = ''; word.appendChild(DOC.createTextNode('Cut-offs' + (F.unit ? ', ' + F.unit : '') + '. Type over them. '));
        if (L.cuts[k]) word.appendChild(h('button', { type: 'button', class: 'h3d__link', text: 'Back to automatic', click: function () { delete L.cuts[k]; delete L.hide[hk]; change(); } }));
        box2.textContent = '';
        c.hex.forEach(function (x, i) { box2.appendChild(h('i', { style: 'background:' + x })); if (i < n) box2.appendChild(h('input', { type: 'text', inputmode: 'decimal', value: String(v[i]), 'aria-label': 'Cut-off ' + (i + 1), change: function () { var l = [].map.call(box2.querySelectorAll('input'), function (e) { return typed(e.value); }).filter(function (q) { return F.neg ? isFinite(q) : q > 0; }).sort(function (a, b) { return a - b; }).filter(function (q, j, z) { return !j || q > z[j - 1]; }); if (l.length) { if (l.length !== n) delete L.hide[hk]; L.cuts[k] = l; } change(); } })); });
        if (n < 6) box2.appendChild(h('button', { type: 'button', class: 'h3d__go', style: 'margin-left:4px;padding:0 7px!important;height:28px', title: 'One more cut-off', 'aria-label': 'One more cut-off', text: '+', click: function () { var l = v.slice(), a = l[n - 1]; l.push(n ? +(a > 0 && !F.neg ? a * 2 : a + (n > 1 ? a - l[n - 2] : 1)).toPrecision(3) : 1); L.cuts[k] = l; delete L.hide[hk]; change(); } }));
      }
      function sync() { // the controls show what is on
        var g = L.by === 'g', s = L.slice, r, c, k;
        ctl.by.value = L.by === 'n' ? 'n' : L.by + L[L.by]; ctl.pal.value = L.pal; ctl.fat.checked = !!L.fat; ctl.names.checked = !!L.names; ctl.flat.checked = !!L.flat; ctl.grid.value = L.grid;
        ctl.cutsBox.hidden = !g; ctl.fatBox.hidden = !g; ctl.palBox.hidden = !g && L.side === 'none' && !L.parts.some(function (q) { return q.by >= 0 && D.fields[q.by].type === 'number'; });
        if (D.parts.length) { marks(); if (ctl.mesh) ctl.mesh.checked = !!L.mesh; if (ctl.psz) ctl.psz.value = L.psz; }
        if (g) {
          cutBox(L.g, ctl.cutsWord, ctl.cuts);
        }
        if (ctl.side) {
          ctl.side.sync(); ctl.sg.value = L.sg; ctl.sz.value = L.sz; k = L.side !== 'none'; ctl.sgBox.hidden = !k || D.grades.length < 2; ctl.szBox.hidden = !k; ctl.sizeWord.hidden = !k;
          if (k) { r = D.grades[L.sg]; ctl.sizeWord.textContent = (L.side === 'bars' ? 'The longest bar means ' : 'The widest disc means ') + grade(r.top) + (r.unit ? ' ' + r.unit : '') + ' or more.'; }
        }
        ctl.kind.value = s.on ? s.kind : ''; ctl.azBox.hidden = !(s.on && s.kind === 'a'); ctl.posBox.hidden = ctl.halfBox.hidden = ctl.look.hidden = !s.on; ctl.az.value = trim(s.az, 1) + '\u00b0'; ctl.half.value = trim(s.half, 1);
        r = span(cutter()); ctl.pos.min = r[0]; ctl.pos.max = r[1]; ctl.pos.step = Math.max((r[1] - r[0]) / 500, 0.01); ctl.pos.value = s.pos;
        ctl.wide.value = L.px ? (L.wpx - 1) / 24 * 100 : 100 * Math.log(L.wide / (D.hs / 1500)) / Math.log(75); ctl.px.sync(); ctl.vex.value = L.vex; ctl.bg.sync();
        if (ctl.cut) { k = mainGrade(); ctl.cutBox.hidden = k < 0; if (k >= 0) { ctl.cut.value = String(cutFor(k)); ctl.cutBox.firstChild.textContent = D.grades[k].name + ' at least' + (D.grades[k].unit ? ', ' + D.grades[k].unit : ''); } ctl.waste.value = trim(L.waste, 1); }
        words(); if (api.onlook) api.onlook();
      }
      function change() { if (!gl) return; box.setAttribute('data-bg', L.bg); base(); paint(); if (D.parts.length) { bounds(D, L); more(); } legend(); sync(); if (sel || mod) fillCard(); layout(); later(3); }

      // ---------- pictures ----------
      // o = {w, h, scale, view: 'home' | 'above' | 'south' | 'west' or nothing for the view as it is}. Gives a canvas with the title and the legend in it.
      function picture(o) {
        o = o || {};
        var s = o.scale || 2, w = Math.round(o.w || W), hh = Math.round(o.h || Hh), was = [W, Hh, cam, slow, hov], c = DOC.createElement('canvas'), c2 = c.getContext('2d'), burn, v, h0, T = THEME[L.bg];
        W = w; Hh = hh; slow = false; hov = null; cam = { az: cam.az, dip: cam.dip, vh: cam.vh, t: cam.t.slice(), p: cam.p };
        cv.width = Math.round(w * s); cv.height = Math.round(hh * s);
        c.width = cv.width; c.height = cv.height; c2.setTransform(c.width / w, 0, 0, c.height / hh, 0, 0);
        burn = frameWords(c2, true);
        if (o.view) { h0 = heading(); v = { above: [0, 90, 0], south: [0, 0, 0], west: [90, 0, 0] }[o.view] || [h0[0], h0[1], L.flat ? 0 : 1]; cam = fit(v[0], v[1], v[2], shownPts(), burn); }
        else if (!moved && (o.w || o.h)) cam = fit(cam.az, cam.dip, cam.p, shownPts(), burn);             // the whole model, in a picture of another shape
        else cam.vh = was[2].vh * Math.max(1, was[0] / was[1] / (w / hh));
        render(); c2.setTransform(1, 0, 0, 1, 0, 0); c2.drawImage(cv, 0, 0, c.width, c.height); c2.setTransform(c.width / w, 0, 0, c.height / hh, 0, 0);
        ink(c2, burn); frameWords(c2, false, T);
        W = was[0]; Hh = was[1]; cam = was[2]; slow = was[3]; hov = was[4]; ver++;
        if (W) redraw();
        return c;
      }
      // title at the top left, legend at the top right, credit at the bottom; first only measured, then drawn
      function frameWords(c2, only) {
        var T = THEME[L.bg], font = BG || (BG = root.getComputedStyle(box).fontFamily || 'sans-serif'), y = 16, x = 18, kw = 0, kh = 0, list = keys(), r = [], lines, wmax = W * 0.55, credit = D.data.credit;
        function put(t, X, Y, f, col, al) { c2.font = f + font; if (only) return; c2.textAlign = al || 'left'; c2.textBaseline = 'middle'; c2.fillStyle = col; c2.fillText(t, X, Y); }
        function wrap(t, f) { var out = [], l = ''; c2.font = f + font; String(t).split(/\s+/).forEach(function (q) { var n = l ? l + ' ' + q : q; if (l && c2.measureText(n).width > wmax) { out.push(l); l = q; } else l = n; }); if (l) out.push(l); return out; }
        if (D.data.title) { lines = wrap(D.data.title, '650 17px '); lines.forEach(function (t) { put(t, x, y + 9, '650 17px ', T.t); y += 22; }); }
        if (D.data.note) { lines = wrap(D.data.note, '500 12px '); lines.slice(0, 4).forEach(function (t) { put(t, x, y + 7, '500 12px ', T.m); y += 16; }); }
        r.push([0, 0, D.data.title || D.data.note ? wmax + x : 0, y]);
        list.forEach(function (k) {
          var rows = k[1].filter(function (q) { return !q[2]; }), off = k[1].filter(function (q) { return q[2] && q[3] !== 'p'; }), max = Math.floor((Hh - 150) / 17 / list.length); if (off.length) rows = rows.concat(off.length > 3 ? [[null, off.length + ' more are hidden']] : off.map(function (q) { return [null, q[1] + ' (hidden)']; })); c2.font = '650 12px ' + font; kw = Math.max(kw, c2.measureText(k[0]).width); c2.font = '500 12px ' + font;
          k.rows = rows.length > max ? rows.slice(0, max - 1).concat([[null, 'and ' + (rows.length - max + 1) + ' more']]) : rows;
          k.rows.forEach(function (q) { kw = Math.max(kw, Math.min(190, c2.measureText(q[1]).width + 20)); }); kh += 22 + k.rows.length * 17;
        });
        if (kw) {
          kw += 22; var X = W - kw - 14, Y = 14; r.push([X - 4, Y - 4, W, Y + kh + 12]);
          if (!only) {
            c2.fillStyle = L.bg === 'light' ? 'rgba(255,255,255,.86)' : 'rgba(14,21,24,.80)'; c2.strokeStyle = L.bg === 'light' ? 'rgba(15,35,40,.17)' : 'rgba(255,255,255,.13)'; c2.lineWidth = 1; c2.fillRect(X, Y, kw, kh + 6); c2.strokeRect(X + 0.5, Y + 0.5, kw - 1, kh + 5);
            Y += 4; list.forEach(function (k) { put(k[0], X + 11, Y + 11, '650 12px ', T.t); Y += 22; k.rows.forEach(function (q) { if (q[0]) { (q[5] || [q[0]]).forEach(function (v, j, l) { c2.fillStyle = v; c2.fillRect(X + 11 + 12 * j / l.length, Y + 2, 12 / l.length, 12); }); c2.strokeStyle = L.bg === 'light' ? 'rgba(15,35,40,.28)' : 'rgba(255,255,255,.18)'; c2.strokeRect(X + 11.5, Y + 2.5, 11, 11); } var t = q[1]; c2.font = '500 12px ' + font; while (t.length > 3 && c2.measureText(t).width > 172) t = t.slice(0, -2); put(t === q[1] ? t : t + '...', X + 30, Y + 8.5, '500 12px ', T.t); Y += 17; }); });
          }
        }
        if (credit) { put('Made with the free viewer at geomindai.com', W / 2, Hh - 11, '500 10.5px ', T.m, 'center'); r.push([W / 2 - 125, Hh - 24, W / 2 + 125, Hh]); }
        return { head: y, key: kw, boxes: r, credit: credit };
      }
      function save() {
        picture({ scale: 2 }).toBlob(function (b) {
          var a = h('a', { href: root.URL.createObjectURL(b), download: (D.data.title || (D.parts.length ? 'model' : 'drill holes')).replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase().slice(0, 60) + '.png' });
          DOC.body.appendChild(a); a.click(); a.remove(); root.setTimeout(function () { root.URL.revokeObjectURL(a.href); }, 60000);
        }, 'image/png');
      }

      // ---------- size, life and death ----------
      function resize() {
        var w = box.clientWidth, hh = box.clientHeight, first = !W;
        if (!w || !hh || (w === W && hh === Hh)) return;
        var a = W ? W / Hh : 0; W = w; Hh = hh; box.classList.toggle('is-slim', W < 620); box.classList.toggle('is-tiny', W < 300); if (D && crowded(keys()) !== (ui.crowded || 0)) legend(); else layout(); ver++;
        if (first && gl) { // a saved view: the whole model is fitted to this window, a detail keeps its width
          var h0 = heading(), k = api.keep; if (!k || k.all) cam = fit(k ? k.az : h0[0], k ? k.dip : h0[1], k ? k.p : L.flat ? 0 : 1, shownPts()); else { moved = true; cam.vh *= Math.max(1, (k.asp || 1) / (W / Hh)); }
        } else if (a && !moved && gl) { cam = goal ? goal.b : cam; goal = null; cam = fit(cam.az, cam.dip, cam.p, shownPts()); }
        else if (a) cam.vh *= Math.min(a, 1.4) / Math.min(W / Hh, 1.4);                                 // a narrower window still shows the same width
        if (gl) redraw(); later(3);
      }
      function feed(d, look, keepView) {
        var old = L, k; if (D && gl) D.parts.forEach(drop); D = prepare(d); slow = false; sel = mod = null; hov = null; ui.part = D.parts.length === 1 ? 0 : -1; shown = {}; S = { v: 0 };
        k = D.holes.map(function (o) { return o.Z[0]; }).sort(function (a, b) { return a - b; }); D.ground = k.length ? k[k.length >> 1] : D.lo[2];
        L = looks(D); look = look || {};
        if (old && !look.bg) ['bg', 'names', 'grid', 'flat', 'pal', 'fat', 'mesh', 'psz'].forEach(function (n) { L[n] = old[n]; });
        for (k in look) if (look[k] !== undefined && k !== 'cam' && k !== 'parts') L[k] = typeof look[k] === 'object' && look[k] ? JSON.parse(JSON.stringify(look[k])) : look[k];
        (look.parts || []).forEach(function (q, i) { if (L.parts[i] && q) for (var j in q) L.parts[i][j] = q[j]; }); L.parts.forEach(function (q, i) { if (D.parts[i].f.indexOf(q.by) < 0) q.by = -1; if (D.parts[i].f.indexOf(q.ff) < 0) delete q.ff; });
        if (!D.grades[L.g]) L.g = 0; if (!D.grades[L.sg]) { L.sg = 0; if (!D.grades.length) L.side = 'none'; } if (!D.rocks[L.r]) L.r = 0;
        if ((L.by === 'g' && !D.grades.length) || (L.by === 'r' && !D.rocks.length)) L.by = D.grades.length ? 'g' : D.rocks.length ? 'r' : 'n';
        box.setAttribute('data-bg', L.bg); titles(); base(); paint(); bounds(D, L); settings(); legend(); fillCard(); layout(); goal = null;
        api.keep = look.cam || null; moved = !!look.cam && !look.cam.all;
        if (look.cam) { cam = { az: look.cam.az, dip: look.cam.dip, vh: look.cam.vh, t: look.cam.t.slice(), p: look.cam.p }; if (look.cam.all && W) cam = fit(cam.az, cam.dip, cam.p, shownPts()); }
        else if (W && !keepView) { k = heading(); cam = fit(k[0], k[1], L.flat ? 0 : 1, shownPts()); }
        ver++; turn(L.turn && !calm); later(3);
      }
      function fail(t, again) { var m = h('div', { class: 'h3d__msg', role: 'alert' }, [h('div', { text: t }), again ? h('button', { type: 'button', text: 'Start it again', click: again }) : null]); box.appendChild(m); return m; }
      function lost(e) { e.preventDefault(); if (!dead && !ui.lost) ui.lost = fail('The browser stopped the 3D view to save memory.', again); }
      function back() { if (ui.lost) { ui.lost.remove(); ui.lost = null; } D.parts.forEach(function (p) { p.g = p.hue = null; }); start(); base(); paint(); redraw(); }
      function again() { // the browser may give the graphics back; if not, a new canvas takes the place of the old one
        try { if (lose) lose.restoreContext(); } catch (e) { /* it was not taken away by us */ }
        root.setTimeout(function () {
          if (dead || !gl.isContextLost()) return;
          var n = cv.cloneNode(false); box.replaceChild(n, cv); cv = n; listen();
          try { if (start()) back(); else gl = null; } catch (e) { gl = null; }
        }, 500);
      }
      function listen() {
        [['pointerdown', down], ['pointermove', move], ['pointerup', up], ['pointercancel', up], ['pointerleave', leave], ['contextmenu', menu], ['keydown', press], ['webglcontextlost', lost], ['webglcontextrestored', back]].forEach(function (q) { cv.addEventListener(q[0], q[1]); });
        cv.addEventListener('wheel', wheel, { passive: false });
      }
      listen();

      try { if (!start()) gl = null; } catch (e) { gl = null; api.error = String(e.message || e); }
      if (!gl) {
        [key, bar, head, card].forEach(function (e) { e.remove(); }); api.failed = true;
        fail('This browser does not show 3D (WebGL is off or missing). Try an up-to-date Chrome, Edge, Firefox or Safari.');
        api.destroy = function () { box.remove(); }; return api;
      }
      if (opts.panel) { opts.panel.appendChild(set); } else sheet.appendChild(set);
      var ro = root.ResizeObserver ? new root.ResizeObserver(resize) : null, io = root.IntersectionObserver ? new root.IntersectionObserver(function (l) { seen = l[l.length - 1].isIntersecting; if (!seen) rest(); if (seen && turning) later(0); if (l[l.length - 1].intersectionRatio > 0.55) tell(); }, { threshold: [0, 0.6] }) : null;
      if (ro) ro.observe(box); else root.addEventListener('resize', resize);
      if (io) io.observe(box);
      feed(data, opts.look || data.look); resize();
      function tell() { if (ui.told) return; ui.told = 1; hint(D.parts.length ? (touch ? 'Drag to turn, pinch to zoom, tap a part' : 'Drag to turn it, click a part for its name and values') : touch ? 'Drag to turn, pinch to zoom, tap a hole' : 'Drag to turn it, click a hole for its numbers', 6500); }
      if (free || !io) tell();

      api.replace = function (d, look, keepView) { feed(d, look, keepView); };
      api.view = view; api.turn = turn; api.picture = picture; api.full = full; api.hint = hint;
      api.find = function (id) { var o = D.holes.filter(function (q) { return q.id === id; })[0]; if (o) centre(o, o.total / 2); return !!o; };
      api.select = function (id, d) { choose(D.holes.filter(function (q) { return q.id === id; })[0] || null, d); };
      api.set = function (p) { for (var k in p) L[k] = p[k]; change(); if (p.vex || p.slice) { ver++; later(3); } };
      api.words = function (t, n, credit) { D.data.title = t; D.data.note = n; if (credit !== undefined) D.data.credit = credit; titles(); later(2); };
      api.look = function () { var o = JSON.parse(JSON.stringify(L)), c = goal ? goal.b : cam; delete o.slice.was; o.cam = { az: +(((c.az % 360) + 360) % 360).toFixed(2), dip: +c.dip.toFixed(2), vh: +c.vh.toPrecision(6), t: c.t.map(function (v) { return +v.toFixed(2); }), p: c.p > 0.5 ? 1 : 0, asp: +(W / Hh || 1).toFixed(3), all: moved ? 0 : 1 }; return o; };
      api.camera = function (c) { if (c) { goal = null; for (var k in c) cam[k] = c[k]; ver++; redraw(); } return cam; };
      api.pick = pick; api.redraw = redraw; api.data = function () { return D; }; api.project = function (x, y, z) { return projector(cam, W, Hh, L.vex)(x, y, z); };
      api.info = function () { return { webgl: two ? 2 : 1, holes: D.holes.length, pieces: B.tube.n, lines: B.line.n, discs: B.disc ? B.disc.n : 0, bars: B.bar ? B.bar.n : 0, slow: slow, ms: beat.ms, turning: turning, active: act, names: Object.keys(shown).length, size: [W, Hh, cv.width, cv.height], parts: D.parts.length, triangles: D.parts.reduce(function (n, p, i) { return n + (p.kind === 'surface' && !L.parts[i].off ? p.m.n : 0); }, 0), sheets: !!ui.stage && !ui.flat, samples: ui.stage ? ui.stage.s : -1 }; };
      api.parts = function () { return D.parts.map(function (p, i) { return { name: p.name, kind: p.kind, n: p.m.n, shown: p.shown, look: L.parts[i] }; }); };
      api.fields = function () { return D.fields.map(function (f) { return { name: f.name, type: f.type, parts: f.parts, twin: f.twin }; }); };
      api.part = function (i, o) { var off = isOff(i), k; for (k in o) if (k === 'off') setOff(i, o.off); else L.parts[i][k] = o[k]; if (!isOff(i)) skin(i); if (off !== isOff(i)) shifted(); else { bounds(D, L); legend(); marks(); } more(); later(3); };
      api.only = only; api.eye = eye; api.told = told; api.near = near2;
      api.destroy = function () { dead = true; if (queued) root.cancelAnimationFrame(queued); if (ro) ro.disconnect(); if (io) io.disconnect(); DOC.removeEventListener('pointerdown', outside, true); DOC.removeEventListener('fullscreenchange', onFull); DOC.removeEventListener('webkitfullscreenchange', onFull); var x = gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); set.remove(); box.remove(); };
      return api;
    };
    // the saved file calls this with the packed data
    // Models are opened part by part, so that the page can say how far it is; opts.ready(view) is called at the end, with nothing when it failed.
    H.open = function (el, packed, opts) {
      opts = opts || {}; opts.file = true; var l = packed.m || [], out = {}, done = [], n = l.length, say, v, now = function () { return root.performance.now(); };
      function end() { packed.m = null; packed.models = done; v = H.create(el, unpack(packed), opts); if (say) say.remove(); for (var k in v) out[k] = v[k]; if (opts.ready) opts.ready(v); return v; }
      if (!n) return end();
      say = h('p', { role: 'status', style: 'position:absolute;left:0;right:0;top:46%;text-align:center;margin:0' }); el.appendChild(say);
      (function next() {
        say.textContent = 'Opening the model' + (n > 1 ? ', part ' + Math.min(n, done.length + 1) + ' of ' + n : '') + ' ...';
        root.setTimeout(function () { try { var t = now(); do { done.push(unpackPart(l[done.length])); l[done.length - 1] = null; } while (done.length < n && now() - t < 80); if (done.length < n) next(); else end(); } catch (e) { say.remove(); if (opts.ready) opts.ready(null); } }, 20);
      })();
      return out;
    };
    root.Hole3D = H;
    return H;
  }

  var H = engine(root);
  H.source = function () { return '(' + engine.toString() + ')(this)'; };
  if (typeof module !== 'undefined' && module.exports) module.exports = H;
})(typeof self !== 'undefined' ? self : typeof globalThis !== 'undefined' ? globalThis : this);
