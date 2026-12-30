/* GeoMind AI: draws borehole logs (boring logs, strip logs) as SVG and as PDF. Our own code, no libraries; nothing is sent. */
(function (root) {
  'use strict';

  // ------------------------------------------------------------------ text: widths of Helvetica, letters 32 to 255
  var HEAD = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
  var HEADB = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];
  var HIGH = [750,556,350,222,556,333,1000,556,556,333,1000,667,333,1000,350,611,350,350,222,222,333,333,350,556,1000,333,1000,500,333,944,350,500,667,278,333,556,556,556,556,260,556,333,737,370,556,584,333,737,552,400,549,333,333,333,576,537,333,333,333,365,556,834,834,834,611,667,667,667,667,667,667,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,500,556,556,556,556,278,278,278,278,556,556,556,556,556,556,556,549,611,556,556,556,556,500,556,500];
  var CP = { 8364: 128, 8218: 130, 402: 131, 8222: 132, 8230: 133, 8224: 134, 8225: 135, 710: 136, 8240: 137, 352: 138, 8249: 139, 338: 140, 381: 142, 8216: 145, 8217: 146, 8220: 147, 8221: 148, 8226: 149, 8211: 150, 8212: 151, 732: 152, 8482: 153, 353: 154, 8250: 155, 339: 156, 382: 158, 376: 159 };
  var NEAR = { '\u2264': '<=', '\u2265': '>=', '\u2212': '-', '\u2032': "'", '\u2033': '"', '\u2248': '~', '\u2010': '-', '\u2011': '-', '\u2009': ' ', '\u202F': ' ', '\u2002': ' ', '\u2003': ' ', '\u03BC': '\u00B5', '\u03C6': 'phi', '\u03C3': 'sigma', '\u0394': 'delta', '\u00D8': '\u00D8', '\u2205': '\u00D8', '\u25BC': 'v', '\u2192': '->' };
  function code(ch) { var c = ch.charCodeAt(0); return c > 31 && c < 127 || c > 159 && c < 256 ? c : CP[c] || 0; }
  function clean(s) { return String(s == null ? '' : s).replace(/[\u2010-\u2012\u2212\u2264\u2265\u2032\u2033\u2248\u2009\u202F\u2002\u2003\u03BC\u03C6\u03C3\u0394\u2205\u25BC\u2192]/g, function (c) { return NEAR[c] || '-'; }).replace(/[\t\u00A0]/g, ' ').replace(/[\u0000-\u0009\u000B-\u001F]/g, ''); }
  function step(ch, bold) { var c = code(ch); return !c ? 600 : c > 127 ? HIGH[c - 128] : (bold ? HEADB : HEAD)[c - 32]; }
  function width(s, size, bold) { var w = 0; for (var i = 0; i < s.length; i++) w += step(s[i], bold); return w * size / 1000; }
  function reach(s, size, max, bold) { var w = 0, i = 0, m = max * 1000 / size + 1e-6; for (; i < s.length; i++) { w += step(s[i], bold); if (w > m) break; } return i; }      // how many letters fit
  function wrap(s, size, max, bold) {
    var out = [];
    clean(s).split(/\n/).forEach(function (para) {
      var line = '';
      para.split(/ +/).forEach(function (word) {
        for (var n; word.length > 1 && (n = reach(word, size, max, bold)) < word.length;) {        // a word longer than the column is cut
          if (line) { out.push(line); line = ''; }
          n = Math.max(1, n); out.push(word.slice(0, n)); word = word.slice(n);
        }
        var next = line ? line + ' ' + word : word;
        if (width(next, size, bold) <= max) line = next; else { out.push(line); line = word; }
      });
      if (line || !para) out.push(line);
    });
    return out;
  }
  function shrink(s, size, max, least) { while (size > least && width(clean(s), size) > max) size -= 0.3; return size; }
  function fit(s, size, max, bold) { s = clean(s).replace(/\n/g, ' '); if (reach(s, size, max, bold) >= s.length) return s; return s.slice(0, reach(s, size, max - width('\u2026', size, bold), bold)).replace(/ $/, '') + '\u2026'; }

  // ------------------------------------------------------------------ a page is a list of drawing steps
  function Page(w, h) { this.w = w; this.h = h; this.ops = []; }
  Page.prototype = {
    line: function (a, b, c, d, w, col, dash) { this.ops.push({ k: 'seg', p: [a, b, c, d], w: w || 0.5, c: col || '#000', dash: dash }); },
    segs: function (p, w, col) { if (p.length) this.ops.push({ k: 'seg', p: p, w: w, c: col || '#000' }); },
    dots: function (p, r, col) { if (p.length) this.ops.push({ k: 'dot', p: p, w: r * 2, c: col || '#000' }); },
    rect: function (x, y, w, h, fill, line, lw) { this.ops.push({ k: 'poly', p: [x, y, x + w, y, x + w, y + h, x, y + h], fill: fill, c: line, w: lw || 0.5 }); },
    poly: function (p, fill, line, lw, open) { this.ops.push({ k: 'poly', p: p, fill: fill, c: line, w: lw || 0.5, open: open }); },
    ring: function (x, y, rx, ry, fill, line, lw) { this.ops.push({ k: 'ring', x: x, y: y, rx: rx, ry: ry, fill: fill, c: line, w: lw || 0.5 }); },
    text: function (s, x, y, size, o) { s = clean(s); if (s) { o = o || {}; for (var i = 0; i < s.length; i++) if (!code(s[i])) { this.odd = true; break; } this.ops.push({ k: 'text', s: s, x: o.right ? x - width(s, size, o.bold) : o.mid ? x - width(s, size, o.bold) / 2 : x, y: y, size: size, bold: o.bold, c: o.c || '#000', up: o.up }); } },
    clip: function (x, y, w, h) { this.ops.push({ k: 'clip', x: x, y: y, w: w, h: h }); },
    img: function (x, y, w, h, pic) { this.ops.push({ k: 'img', x: x, y: y, w: w, h: h, pic: pic }); },
    end: function () { this.ops.push({ k: 'end' }); }
  };
  function r2(v) { return Math.round(v * 100) / 100; }

  var serial = 0;
  function svg(page, o) {
    o = o || {}; var out = [], id = 'bl' + (++serial) + '-', clips = [], esc = function (s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
    page.ops.forEach(function (q) {
      var p = q.p, d = '', i;
      if (q.k === 'seg') { for (i = 0; i < p.length; i += 4) d += 'M' + r2(p[i]) + ' ' + r2(p[i + 1]) + 'L' + r2(p[i + 2]) + ' ' + r2(p[i + 3]); out.push('<path d="' + d + '" fill="none" stroke="' + q.c + '" stroke-width="' + q.w + '"' + (q.dash ? ' stroke-dasharray="' + q.dash.join(' ') + '"' : '') + '/>'); }
      else if (q.k === 'dot') { for (i = 0; i < p.length; i += 2) d += 'M' + r2(p[i]) + ' ' + r2(p[i + 1]) + 'h.01'; out.push('<path d="' + d + '" fill="none" stroke="' + q.c + '" stroke-width="' + q.w + '" stroke-linecap="round"/>'); }
      else if (q.k === 'poly') { for (i = 0; i < p.length; i += 2) d += (i ? 'L' : 'M') + r2(p[i]) + ' ' + r2(p[i + 1]); out.push('<path d="' + d + (q.open ? '' : 'Z') + '" fill="' + (q.fill || 'none') + '"' + (q.c ? ' stroke="' + q.c + '" stroke-width="' + q.w + '"' : '') + '/>'); }
      else if (q.k === 'ring') out.push('<ellipse cx="' + r2(q.x) + '" cy="' + r2(q.y) + '" rx="' + r2(q.rx) + '" ry="' + r2(q.ry) + '" fill="' + (q.fill || 'none') + '"' + (q.c ? ' stroke="' + q.c + '" stroke-width="' + q.w + '"' : '') + '/>');
      else if (q.k === 'text') out.push('<text x="' + r2(q.x) + '" y="' + r2(q.y) + '" font-size="' + q.size + '"' + (q.bold ? ' font-weight="700"' : '') + ' fill="' + q.c + '"' + (q.up ? ' transform="rotate(-90 ' + r2(q.x) + ' ' + r2(q.y) + ')"' : '') + '>' + esc(q.s) + '</text>');
      else if (q.k === 'clip') { clips.push('<clipPath id="' + id + clips.length + '"><rect x="' + r2(q.x) + '" y="' + r2(q.y) + '" width="' + r2(q.w) + '" height="' + r2(q.h) + '"/></clipPath>'); out.push('<g clip-path="url(#' + id + (clips.length - 1) + ')">'); }
      else if (q.k === 'img') out.push('<image x="' + r2(q.x) + '" y="' + r2(q.y) + '" width="' + r2(q.w) + '" height="' + r2(q.h) + '" href="' + esc(q.pic.data) + '"/>');
      else if (q.k === 'end') out.push('</g>');
    });
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + page.w + ' ' + page.h + '"' + (o.size ? ' width="' + page.w + 'pt" height="' + page.h + 'pt"' : '') + (o.label ? ' role="img" aria-label="' + esc(o.label) + '"' : '') + ' font-family="Helvetica, Arial, sans-serif" xml:space="preserve"><defs>' + clips.join('') + '</defs><rect width="' + page.w + '" height="' + page.h + '" fill="#fff"/>' + out.join('') + '</svg>';
  }

  // ------------------------------------------------------------------ PDF, written by hand
  function rgb(c) { var h = c.length === 4 ? c[1] + c[1] + c[2] + c[2] + c[3] + c[3] : c.slice(1), n = parseInt(h, 16); return [n >> 16, n >> 8 & 255, n & 255].map(function (v) { return Math.round(v / 2.55) / 100; }).join(' '); }
  function lit(s) { var o = ''; for (var i = 0; i < s.length; i++) { var c = code(s[i]) || 63; o += c === 40 || c === 41 || c === 92 ? '\\' + String.fromCharCode(c) : c > 126 ? '\\' + ('00' + c.toString(8)).slice(-3) : String.fromCharCode(c); } return '(' + o + ')'; }
  function content(page, pics) {
    var H = page.h, out = [], n = function (v) { return String(r2(v)); }, y = function (v) { return n(H - v); };
    page.ops.forEach(function (q) {
      var p = q.p, d = [], i, s;
      if (q.k === 'seg' || q.k === 'dot') {
        if (q.k === 'dot') for (i = 0; i < p.length; i += 2) d.push(n(p[i]) + ' ' + y(p[i + 1]) + ' m ' + n(p[i]) + ' ' + y(p[i + 1]) + ' l');
        else for (i = 0; i < p.length; i += 4) d.push(n(p[i]) + ' ' + y(p[i + 1]) + ' m ' + n(p[i + 2]) + ' ' + y(p[i + 3]) + ' l');
        out.push((q.k === 'dot' ? '1 J ' : '0 J ') + (q.dash ? '[' + q.dash.join(' ') + '] 0 d ' : '') + rgb(q.c) + ' RG ' + n(q.w) + ' w', d.join('\n'), 'S' + (q.dash ? ' [] 0 d' : ''));
      } else if (q.k === 'poly' || q.k === 'ring') {
        if (q.k === 'poly') { for (i = 0; i < p.length; i += 2) d.push(n(p[i]) + ' ' + y(p[i + 1]) + (i ? ' l' : ' m')); if (!q.open) d.push('h'); }
        else { var k = 0.5523, a = q.rx, b = q.ry, X = q.x, Y = H - q.y; d.push(n(X + a) + ' ' + n(Y) + ' m'); [[a, k * b, k * a, b, 0, b], [-k * a, b, -a, k * b, -a, 0], [-a, -k * b, -k * a, -b, 0, -b], [k * a, -b, a, -k * b, a, 0]].forEach(function (c) { d.push([X + c[0], Y + c[1], X + c[2], Y + c[3], X + c[4], Y + c[5]].map(n).join(' ') + ' c'); }); d.push('h'); }
        s = (q.fill ? rgb(q.fill) + ' rg ' : '') + (q.c ? rgb(q.c) + ' RG ' + n(q.w) + ' w ' : ''); out.push(s, d.join('\n'), q.fill && q.c ? 'B' : q.fill ? 'f' : 'S');
      } else if (q.k === 'text') out.push('BT /' + (q.bold ? 'F2' : 'F1') + ' ' + n(q.size) + ' Tf ' + rgb(q.c) + ' rg ' + (q.up ? '0 1 -1 0 ' : '1 0 0 1 ') + n(q.x) + ' ' + y(q.y) + ' Tm ' + lit(q.s) + ' Tj ET');
      else if (q.k === 'clip') out.push('q ' + n(q.x) + ' ' + n(H - q.y - q.h) + ' ' + n(q.w) + ' ' + n(q.h) + ' re W n');
      else if (q.k === 'img') out.push('q ' + n(q.w) + ' 0 0 ' + n(q.h) + ' ' + n(q.x) + ' ' + n(H - q.y - q.h) + ' cm /Im' + (pics || []).indexOf(q.pic) + ' Do Q');
      else if (q.k === 'end') out.push('Q');
    });
    return out.join('\n');
  }
  async function deflate(b) { if (typeof CompressionStream === 'undefined') return null; try { return new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer()); } catch (e) { return null; } }
  async function pdf(pages, info) {
    var pics = []; pages.forEach(function (p) { p.ops.forEach(function (q) { if (q.k === 'img' && pics.indexOf(q.pic) < 0) pics.push(q.pic); }); }); var first = 6 + pages.length * 2, named = pics.map(function (_, i) { return '/Im' + i + ' ' + (first + i) + ' 0 R'; }).join(' ');
    var enc = function (s) { var b = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 255; return b; };
    var parts = [], at = 0, marks = [], put = function (b) { if (typeof b === 'string') b = enc(b); parts.push(b); at += b.length; };
    var object = function (n, body, stream) { marks[n] = at; put(n + ' 0 obj\n' + body + '\n'); if (stream) { put('stream\n'); put(stream); put('\nendstream\n'); } put('endobj\n'); };
    var wide = function (s) { s = String(s || ''); var h = 'FEFF'; for (var i = 0; i < s.length; i++) h += ('000' + s.charCodeAt(i).toString(16)).slice(-4); return '<' + h.toUpperCase() + '>'; };
    var d = new Date(), two = function (n) { return ('0' + n).slice(-2); }, when = 'D:' + d.getFullYear() + two(d.getMonth() + 1) + two(d.getDate()) + two(d.getHours()) + two(d.getMinutes()) + two(d.getSeconds());
    put('%PDF-1.4\n%\u00E2\u00E3\u00CF\u00D3\n');
    object(1, '<< /Type /Catalog /Pages 2 0 R >>');
    object(2, '<< /Type /Pages /Count ' + pages.length + ' /Kids [' + pages.map(function (_, i) { return 6 + i * 2 + ' 0 R'; }).join(' ') + '] >>');
    object(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    object(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    object(5, '<< /Title ' + wide(info && info.title) + ' /Producer (geomindai.com borehole log tool) /CreationDate (' + when + ') >>');
    for (var i = 0; i < pages.length; i++) {
      var raw = enc(content(pages[i], pics)), small = await deflate(raw);
      object(6 + i * 2, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + pages[i].w + ' ' + pages[i].h + '] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>' + (named ? ' /XObject << ' + named + ' >>' : '') + ' >> /Contents ' + (7 + i * 2) + ' 0 R >>');
      object(7 + i * 2, '<< /Length ' + (small || raw).length + (small ? ' /Filter /FlateDecode' : '') + ' >>', small || raw);
    }
    // the logo, as the JPEG picture that the page made of it
    pics.forEach(function (q, i) { var raw = atob(q.data.split(',')[1]), b = new Uint8Array(raw.length); for (var k = 0; k < raw.length; k++) b[k] = raw.charCodeAt(k); object(first + i, '<< /Type /XObject /Subtype /Image /Width ' + q.w + ' /Height ' + q.h + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + b.length + ' >>', b); });
    var from = at, n = marks.length; put('xref\n0 ' + n + '\n0000000000 65535 f \n' + marks.slice(1).map(function (m) { return ('000000000' + m).slice(-10) + ' 00000 n \n'; }).join('') + 'trailer\n<< /Size ' + n + ' /Root 1 0 R /Info 5 0 R >>\nstartxref\n' + from + '\n%%EOF\n');
    return new Blob(parts, { type: 'application/pdf' });
  }

  // ------------------------------------------------------------------ patterns
  function rnd(a, b) { var s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); }
  function grid(x, y, w, h, sx, sy, f) { for (var j = Math.floor(y / sy) - 1; j * sy < y + h + sy; j++) for (var i = -1; i * sx < w + sx; i++) f(x + (i + (j & 1 ? 0.5 : 0)) * sx, j * sy, i, j); }
  var INK = '#1b1b1b';
  var DRAW = {
    dots: function (g, x, y, w, h, s, r) { var p = []; grid(x, y, w, h, s, s * 0.8, function (a, b, i, j) { p.push(a + (rnd(i, j) - 0.5) * s * 0.6, b + (rnd(j, i) - 0.5) * s * 0.5); }); g.dots(p, r || 0.42, INK); },
    stones: function (g, x, y, w, h, s) { grid(x, y, w, h, s, s * 0.85, function (a, b, i, j) { var k = 0.24 + 0.16 * rnd(i, j); g.ring(a + s * 0.25, b, s * k * 1.15, s * k * 0.85, null, INK, 0.45); }); },
    vert: function (g, x, y, w, h, s, lw) { var p = []; for (var a = x + s / 2; a < x + w; a += s) p.push(a, y, a, y + h); g.segs(p, lw || 0.4, INK); },
    slash: function (g, x, y, w, h, s, lw) { var p = []; for (var a = Math.floor((y - w) / s) * s; a < y + h + w; a += s) p.push(x, a + w, x + w, a); g.segs(p, lw || 0.45, INK); },
    back: function (g, x, y, w, h, s, lw) { var p = []; for (var a = Math.floor((y - w) / s) * s; a < y + h + w; a += s) p.push(x, a, x + w, a + w); g.segs(p, lw || 0.45, INK); },
    level: function (g, x, y, w, h, s, lw) { var p = []; for (var a = Math.ceil(y / s) * s; a < y + h; a += s) p.push(x, a, x + w, a); g.segs(p, lw || 0.4, INK); },
    dash: function (g, x, y, w, h, s, l) { var p = []; grid(x, y, w, h, l * 1.7, s, function (a, b) { p.push(a, b, a + l, b); }); g.segs(p, 0.45, INK); },
    brick: function (g, x, y, w, h, s, lean) { var p = []; for (var j = Math.floor(y / s) - 1; j * s < y + h; j++) { p.push(x, j * s, x + w, j * s); for (var a = x + (j & 1 ? s : 0); a < x + w + s; a += s * 2) p.push(a + (lean || 0), j * s, a, (j + 1) * s); } g.segs(p, 0.45, INK); },
    plus: function (g, x, y, w, h, s) { var p = []; grid(x, y, w, h, s, s * 0.8, function (a, b) { p.push(a - 1.4, b, a + 1.4, b, a, b - 1.4, a, b + 1.4); }); g.segs(p, 0.5, INK); },
    vee: function (g, x, y, w, h, s) { var p = []; grid(x, y, w, h, s, s * 0.8, function (a, b) { p.push(a - 1.5, b - 1.5, a, b + 1.3, a, b + 1.3, a + 1.5, b - 1.5); }); g.segs(p, 0.5, INK); },
    wave: function (g, x, y, w, h, s) { var p = []; for (var j = Math.floor(y / s); j * s < y + h + s; j++) for (var a = 0; a < w; a += 2) { var f = function (t) { return j * s + Math.sin((t + (j & 1) * 3) / 2.2) * 1.1; }; p.push(x + a, f(a), x + a + 2, f(a + 2)); } g.segs(p, 0.45, INK); },
    tuft: function (g, x, y, w, h, s) { var p = []; grid(x, y, w, h, s, s * 0.75, function (a, b) { p.push(a, b, a, b - 3, a - 0.6, b, a - 2, b - 2.2, a + 0.6, b, a + 2, b - 2.2, a - 2.4, b + 0.5, a + 2.4, b + 0.5); }); g.segs(p, 0.45, INK); },
    tri: function (g, x, y, w, h, s) { grid(x, y, w, h, s, s * 0.9, function (a, b, i, j) { var k = 1 + rnd(i, j) * 0.8; g.poly([a - k * 1.3, b + k, a + k * 1.3, b + k, a, b - k * 1.2], null, INK, 0.4); }); },
    few: function (g, x, y, w, h, s, r) { grid(x, y, w, h, s, s * 0.8, function (a, b, i, j) { var k = r * (0.75 + 0.5 * rnd(i, j)); g.ring(a + s * 0.3, b + (rnd(j, i) - 0.5) * 2, k * 1.2, k * 0.85, null, INK, 0.45); }); },
    xs: function (g, x, y, w, h, s) { var p = []; grid(x, y, w, h, s, s * 0.8, function (a, b) { p.push(a - 1.1, b - 1.1, a + 1.1, b + 1.1, a - 1.1, b + 1.1, a + 1.1, b - 1.1); }); g.segs(p, 0.45, INK); },
    solid: function (g, x, y, w, h) { g.rect(x, y, w, h, '#222'); },
    cross: function (g, x, y, w, h) { g.segs([x, y, x + w, y + h, x + w, y, x, y + h], 0.6, INK); }
  };
  // name, colour when colours are on, and what is drawn
  var SYM = {
    GW: ['Well-graded gravel', '#f0c890', ['stones', 8], ['dots', 4]], GP: ['Poorly graded gravel', '#f0c890', ['stones', 8]], GM: ['Silty gravel', '#e8cc9c', ['stones', 9], ['vert', 5]], GC: ['Clayey gravel', '#e2c69a', ['stones', 9], ['slash', 6]],
    SW: ['Well-graded sand', '#f7e6a4', ['dots', 4.6, 0.65], ['dots', 3.1]], SP: ['Poorly graded sand', '#f7e6a4', ['dots', 3.6]], SM: ['Silty sand', '#eee4a8', ['dots', 4], ['vert', 6]], SC: ['Clayey sand', '#e6dea6', ['dots', 4], ['slash', 7]],
    ML: ['Silt', '#dfe6c4', ['vert', 3.2]], CL: ['Lean clay', '#c8dcbc', ['slash', 5]], 'CL-ML': ['Silty clay', '#d3e1c0', ['slash', 6], ['vert', 6]], OL: ['Organic silt or lean clay', '#c5bd9c', ['vert', 5], ['dash', 6, 4]],
    MH: ['Elastic silt', '#d4deb8', ['vert', 4, 0.9]], CH: ['Fat clay', '#b2cfa6', ['slash', 3, 0.6]], OH: ['Organic silt or fat clay', '#b5ad8e', ['slash', 4], ['dash', 6, 4]], PT: ['Peat', '#c2a27c', ['tuft', 9]],
    TOPSOIL: ['Topsoil', '#cdb493', ['tuft', 10], ['dots', 7]], FILL: ['Fill', '#d9d9d9', ['slash', 8], ['back', 8]], ASPHALT: ['Asphalt', '#555555', ['solid']], CONCRETE: ['Concrete', '#d5d5d5', ['tri', 9], ['dots', 5]], TILL: ['Glacial till', '#d8ceb0', ['tri', 9], ['slash', 8]], COBBLES: ['Cobbles and boulders', '#e6c08c', ['stones', 13]],
    SANDSTONE: ['Sandstone', '#f1d9a0', ['dots', 3.8], ['level', 9]], SILTSTONE: ['Siltstone', '#dcdcb8', ['dash', 4, 3], ['dots', 6]], SHALE: ['Shale', '#c4ccd0', ['level', 2.6]], MUDSTONE: ['Mudstone or claystone', '#cfcdb9', ['dash', 3.4, 6]], LIMESTONE: ['Limestone', '#bcd8ea', ['brick', 6]], DOLOMITE: ['Dolomite', '#c9d3ee', ['brick', 6, 2.5]], CHALK: ['Chalk', '#eef3f6', ['brick', 9]], CONGLOMERATE: ['Conglomerate or breccia', '#ecc69a', ['stones', 9], ['level', 12]], COAL: ['Coal', '#333333', ['solid']], GYPSUM: ['Evaporite', '#f3dbe9', ['back', 5], ['level', 8]],
    GRANITE: ['Granitic rock', '#f4c6bf', ['plus', 7]], GABBRO: ['Gabbroic or mafic intrusive rock', '#b7cbb4', ['plus', 5]], ULTRAMAFIC: ['Ultramafic rock', '#a9b8d8', ['plus', 5], ['slash', 9]], BASALT: ['Basalt or mafic volcanic rock', '#a9cfae', ['vee', 6]], FELSIC: ['Felsic volcanic rock', '#f6e2a0', ['vee', 8]], TUFF: ['Tuff', '#e3d9b2', ['vee', 8], ['dots', 5]], PORPHYRY: ['Porphyry', '#f0b7a6', ['plus', 9], ['dots', 5]],
    GNEISS: ['Gneiss', '#dccbe6', ['wave', 5]], SCHIST: ['Schist', '#d0c4dc', ['wave', 3.2]], SLATE: ['Slate or phyllite', '#c0c6d4', ['back', 3]], QUARTZITE: ['Quartzite', '#f4e9cf', ['dots', 4], ['brick', 11]], MARBLE: ['Marble', '#dfe7f3', ['brick', 8], ['back', 9]], VEIN: ['Quartz vein', '#ffffff', ['back', 4]], IRON: ['Iron formation', '#d99b8c', ['level', 3], ['dots', 5]], FAULT: ['Fault or shear zone', '#e2b6b6', ['slash', 4], ['back', 7]], ROCK: ['Bedrock', '#cfd3d6', ['back', 6]],
    WATER: ['Water', '#cfe6f7', ['wave', 7]], OVERBURDEN: ['Overburden', '#d9cfb8', ['dots', 5], ['few', 15, 2.2]], VOID: ['Void or no recovery', '#ffffff', ['cross']]
  };
  var ALIAS = { TS: 'TOPSOIL', TOPS: 'TOPSOIL', CI: 'CL', MI: 'ML', CV: 'CH', CE: 'CH', MV: 'MH', ME: 'MH', ASPH: 'ASPHALT', AC: 'ASPHALT', ACC: 'ASPHALT', CONC: 'CONCRETE', PCC: 'CONCRETE', LS: 'LIMESTONE', LMST: 'LIMESTONE', SS: 'SANDSTONE', SDST: 'SANDSTONE', SH: 'SHALE', SLST: 'SILTSTONE', MDST: 'MUDSTONE', DOL: 'DOLOMITE', FL: 'FILL', OB: 'OVERBURDEN', BR: 'ROCK' };
  var DUAL = { GW: 1, GP: 1, SW: 1, SP: 1, GC: 1, SC: 1, CL: 1, ML: 1, CH: 1, MH: 1, SM: 1, GM: 1, OL: 1, OH: 1 };
  // Words, most telling first. The last soil noun before "with", a comma or a bracket names the soil: "silty SAND with gravel" is a sand.
  var WORDS = [[/rubble|crushed (concrete|asphalt|brick)/, 'FILL'], [/asphalt|tarmac|bitum|bitmac|black ?top|pavement/, 'ASPHALT'], [/concrete|beton|b\u00E9ton/, 'CONCRETE'], [/top ?soil|terre v\u00E9g|oberboden|mutterboden|(?:suelo|tierra|capa) vegetal|terreno vegetale/, 'TOPSOIL'], [/aggregate base|base (course|aggregate)|sub ?base|road ?base|crushed (stone|rock|limestone|aggregate|gravel)|rip ?rap|hard ?core|\b(fly|coal|bottom|boiler) ash\b|\bcinders?\b|\bslag\b|\bclinker\b/, 'FILL'], [/\b(fault|shear)[- ]?(zone|gouge|breccia)|\bgouge\b|mylonite/, 'FAULT'], [/\bfill\b|made ground|remblai|\brelleno\b|auff(?:\u00FC|ue)llung|aufsch(?:\u00FC|ue)ttung|\briporto\b/, 'FILL'], [/\bpeat\b|tourbe|\bmuck\b|\btorf\b|\bturba\b|\btorba\b/, 'PT'], [/sandstone|arenite|wacke|gr\u00E8s/, 'SANDSTONE'], [/siltstone/, 'SILTSTONE'], [/mudstone|claystone|argillite|marl\b/, 'MUDSTONE'], [/shale/, 'SHALE'], [/chalk/, 'CHALK'], [/limestone|calcaire|carbonate/, 'LIMESTONE'], [/dolo(mite|stone)|dolomie/, 'DOLOMITE'], [/conglomerate|breccia|br\u00E8che/, 'CONGLOMERATE'], [/\bcoal\b|lignite|charbon/, 'COAL'], [/gypsum|anhydrite|halite|\bsalt\b|potash|sylvinite/, 'GYPSUM'],
    [/iron formation|\bbif\b|banded iron/, 'IRON'], [/quartzite/, 'QUARTZITE'], [/quartz.{0,12}vein|vein.{0,8}quartz|\bqv\b/, 'VEIN'], [/porphyr/, 'PORPHYRY'], [/komatiite|peridotite|dunite|pyroxenite|ultramafi|serpentin/, 'ULTRAMAFIC'], [/gabbro|diabase|dolerite|norite|anorthosite/, 'GABBRO'], [/granit|granodiorite|tonalite|monzonite|syenite|diorite|pegmatite|aplite/, 'GRANITE'], [/\btuff|volcaniclastic|ignimbrite|volcanic ash|\bash[- ](?:flow|fall)/, 'TUFF'], [/rhyolite|dacite|felsic|trachyte/, 'FELSIC'], [/basalt|andesite|mafic|volcanic|lava/, 'BASALT'], [/gneiss|migmatite|amphibolite/, 'GNEISS'], [/schist/, 'SCHIST'], [/slate|phyllite/, 'SLATE'], [/marble|skarn/, 'MARBLE'], [/fault|shear|gouge|mylonite/, 'FAULT'], [/bed ?rock|\brock\b|\broc\b/, 'ROCK'],
    [/\bvoid\b|no recovery|not? sampled|core loss|cavity/, 'VOID'], [/^water$/, 'WATER'], [/overburden|\bovb\b|mort[- ]terrain/, 'OVERBURDEN'], [/\btill\b|moraine|diamict/, 'TILL'], [/cobble|boulder|\bblocs?\b|galet/, 'COBBLES']];
  // French, Spanish, Italian and German soil words. There the main soil stands first: "sable et gravier", "Sand, kiesig".
  var ABROAD = [[/\bargil(?:eux|euse)s?\b|\barcillos[oa]s?\b|\bargillos[oa]\b|\btonig\w*/g, 'clayey'], [/\bargiles?\b|\barcillas?\b|\bargill[ae]\b|(?:^|[^\d\s]\s*|\s)\bton\b(?=[,;.\s]|$)/g, ' clay'], [/\bsableu(?:x|se)s?\b|\barenos[oa]s?\b|\bsabbios[oa]\b|\b(?:fein|mittel|grob)?sandig\w*/g, 'sandy'], [/\bsables?\b|\barenas?\b|\bsabbi[ae]\b|\b(?:fein|mittel|grob)sande?\b/g, 'sand'], [/\bgraveleu(?:x|se)s?\b|\bgravos[oa]s?\b|\bghiaios[oa]\b|\b(?:fein|mittel|grob)?kiesig\w*/g, 'gravelly'], [/\bgraviers?\b|\bgraves?\b|\bgravas?\b|\bghiai[ae]\b|\b(?:fein|mittel|grob)?kiese?\b/g, 'gravel'], [/\bsilteu(?:x|se)s?\b|\blimon(?:eux|euse)s?\b|\blimos[oa]s?\b|\bschluffig\w*/g, 'silty'], [/\blimons?\b|\blimos?\b|\bschluff\w*/g, 'silt']];
  var ROCKS = {}; 'SANDSTONE SILTSTONE SHALE MUDSTONE LIMESTONE DOLOMITE CHALK CONGLOMERATE COAL GRANITE GABBRO ULTRAMAFIC BASALT FELSIC TUFF PORPHYRY GNEISS SCHIST SLATE QUARTZITE MARBLE IRON'.split(' ').forEach(function (k) { ROCKS[k] = 1; });
  function soil(text) {
    var low0 = text.toLowerCase(), t = low0; ABROAD.forEach(function (q) { t = t.replace(q[0], q[1]); }); var abroad = t !== low0;
    t = t.replace(/\b(silty|clayey|sandy|gravelly),\s+(?=(?:silty|clayey|sandy|gravelly)\b)/g, '$1 '); var head = t.split(/\bwith\b|\btrace|\bsome\b|\blittle\b|\bavec\b|\btraces\b|[,;:(]|\. /)[0], m, last = null, re = /\b(sand|gravel|clay|silt)s?\b/g;
    if (!/\b(sand|gravel|clay|silt)s?\b/.test(head)) head = t; else if (t.charAt(head.length) === ',') t.slice(head.length).split(',').slice(1).every(function (p) { var q = /^\s*(?:slightly |very )?(silty|clayey|sandy|gravelly|well[- ]graded|poorly[- ]graded|fat|lean|elastic|organic)\s*$/.exec(p.split(/\bwith\b|\btrace|\bsome\b|[;:(.]/)[0]); if (q) { head = q[1] + ' ' + head; return true; } return /^\s*(?:very )?(?:fine|medium|coarse|loose|dense|soft|stiff|firm|hard|brown|gr[ae]y|tan|red|black|white|moist|wet|dry)[\w \-]*$/.test(p); });
    while ((m = re.exec(head))) { last = m[1]; if (head === t || abroad) break; } if (!last) return null; var twin = !abroad && /\b(sand|gravel)s?\s*(?:and|&|\/|\+)\s*(silt|clay)s?\b|\b(silt|clay)s?\s*(?:and|&|\/|\+)\s*(sand|gravel)s?\b/.exec(head); if (twin) { var co = twin[1] || twin[4], fi = twin[2] || twin[3]; return (co === 'sand' ? 'S' : 'G') + (fi === 'silt' ? 'M' : 'C'); }
    var silty = /silty/.test(head), clayey = /clayey/.test(head), well = /well[- ]graded/.test(head), organic = /organic/.test(head), more = /with (silt|clay)\b/.exec(t);
    if (last === 'sand' || last === 'gravel') { var L = last === 'sand' ? 'S' : 'G'; if (silty && clayey) return L + 'C-' + L + 'M'; if (/slightly silty/.test(head)) return L + (well ? 'W' : 'P') + '-' + L + 'M'; if (silty) return L + 'M'; if (clayey) return L + 'C'; var base = L + (well ? 'W' : 'P'); return more && /graded/.test(head) ? base + '-' + L + (more[1] === 'silt' ? 'M' : 'C') : base; }
    if (last === 'clay') return organic ? 'OH' : /\bfat\b|high plastic/.test(t) ? 'CH' : silty && !/lean|stiff|firm|soft|hard/.test(head) ? 'CL-ML' : 'CL';
    return organic ? 'OL' : /elastic|high plastic/.test(t) ? 'MH' : 'ML';
  }
  function quoted(t) {
    var re = /[(\[]\s*([A-Z]{2})(?:\s*[-\/]\s*([A-Z]{2}))?\s*[)\]]/g, m, good = function (a, b) { return (DUAL[a] || a === 'PT') && (!b || DUAL[b]) ? a + (b ? '-' + b : '') : null; }, k; t = clean(t);
    while ((m = re.exec(t))) if ((k = good(m[1], m[2]))) return k; m = /^\s*([A-Z]{2})(?:\s?[-\/]\s?([A-Z]{2}))?(?:\s*[:;,.]\s|\s+-\s)/.exec(t); return m ? good(m[1], m[2]) : null;
  }
  var HUE = /\bsalt[- ](?:and|&|n)[- ]pepper\b|\b(?:slate|coal|chalk|brick|ash|charcoal|concrete|sandstone|marble|basalt)[- ]?(?=gr[ae]y|black|white|red\b|brown|blue)/g;
  // Which pattern belongs to a code or a description. Returns null when nothing fits.
  function symbolFor(sym, text) {
    var s = clean(sym).trim(), u = s.toUpperCase().replace(/\s*[\/_]\s*|\s+-\s*|-\s+/g, '-').replace(/^USCS[ -]*/, ''), i;
    if (SYM[u]) return u; if (ALIAS[u]) return ALIAS[u]; if (/^[GSMCO][WPMCLH][SG]$/.test(u) && DUAL[u.slice(0, 2)]) return u.slice(0, 2);
    var two = u.split('-'); if (two.length === 2 && DUAL[two[0]] && DUAL[two[1]]) return two[0] + '-' + two[1];
    if (DUAL[u.slice(0, 2)] && /^[A-Z]{2}[ \d(]/.test(u)) return u.slice(0, 2);
    var from = function (t) {
      var b = quoted(t); if (b) return b; if (/[(\[][^)\]]*\b(?:fill|made ground|remblai)\s*\??\s*[)\]]/i.test(t)) return 'FILL'; var low = t.toLowerCase().replace(HUE, ' '), caps = function (x) { return (x.match(/\b[A-Z]{4,}(?: [A-Z]{4,})*\b/g) || []).join(' ').toLowerCase(); }, loud = caps(t.replace(/\([^)]*\)/g, ' ')) || caps(t);      // British logs put the main soil in capitals
      if (loud && loud.length < low.replace(/\s/g, '').length * 0.7) { for (i = 0; i < WORDS.length; i++) if (WORDS[i][0].test(loud)) return WORDS[i][1]; var q = /\b(sand|gravel|clay|silt)\b/.exec(loud); if (q && /graded|\bwith (silt|clay)\b/.test(low) || q && new RegExp('\\b' + q[1] + 's?\\s*(?:,\\s*(?:slightly |very )?(?:silty|clayey|sandy|gravelly|fat|lean|elastic|organic|well|poorly)\\b|(?:and|&|\\/|\\+)\\s*(?:sand|gravel|silt|clay)\\b)').test(low)) return soil(low); if (q) return soil(low.split(new RegExp('\\b' + q[1] + '\\b'))[0].split(/[.;] ?/).pop() + ' ' + q[1]) || soil(loud); }
      // "limestone gravel" and "gravel of limestone" are gravels, "clay shale" is a shale
      var head = low.split(/[,;(:]| with /)[0]; for (i = 0; i < WORDS.length; i++) if (WORDS[i][0].test(head)) { if (ROCKS[WORDS[i][1]]) { if (/\b(?:cobbles?|boulders?)\b/.test(head.slice(head.search(WORDS[i][0]))) && !/\bwith\b|\band\b/.test(head)) return 'COBBLES'; var where = head.search(WORDS[i][0]), noun = /\b(sand|gravel|clay|silt)s?\b(?!.*\b(?:sand|gravel|clay|silt)s?\b)/.exec(head); if (noun && (noun.index > where && !/\bin\b|\bover\b/.test(head) || /\bof\b/.test(head.slice(noun.index, where)))) return soil(head) || WORDS[i][1]; } if (WORDS[i][1] === 'ROCK') for (var j = 0; j < i; j++) if (ROCKS[WORDS[j][1]] && WORDS[j][0].test(low)) return WORDS[j][1]; return WORDS[i][1]; }
      var c = soil(low); if (c) return c;
      for (i = 0; i < WORDS.length; i++) if (WORDS[i][0].test(low)) return WORDS[i][1];
      return null;
    };
    return (s.length > 2 && from(s)) || (text ? from(clean(text)) : null);
  }
  // AGS legend codes: the hundred gives the main soil, the 800s name the rock. The words of the description refine it when they agree.
  var LEG = { 1: 'FILL', 2: 'CL', 3: 'ML', 4: 'SP', 5: 'GP', 6: 'PT', 7: 'COBBLES' }, LEGS = { 101: 'TOPSOIL', 103: 'ASPHALT', 104: 'CONCRETE', 801: 'MUDSTONE', 802: 'SILTSTONE', 803: 'SANDSTONE', 804: 'LIMESTONE', 805: 'CHALK', 806: 'COAL', 807: 'CONGLOMERATE', 808: 'CONGLOMERATE', 809: 'BASALT', 810: 'GABBRO', 811: 'GRANITE', 812: 'SLATE', 813: 'SCHIST', 814: 'GNEISS', 815: 'TUFF', 816: 'GYPSUM', 817: 'SHALE', 818: 'IRON', 819: 'SLATE', 820: 'GYPSUM', 997: null, 998: 'VOID', 999: 'VOID' };
  function family(k) { return !k ? '' : SYM[k] && k.length > 2 && !/-/.test(k) ? k : /^G/.test(k) ? 'gravel' : /^S/.test(k) ? 'sand' : /^PT/.test(k) ? 'peat' : /^(ML|MH|OL)/.test(k) ? 'silt' : 'clay'; }
  function legend(leg, text, words) { var q = /^([1-9])\d\d$/.exec(clean(leg).trim()), k = words && symbolFor(words) || null, said = symbolFor('', text); if (!k && !q) return null; if (!k) k = leg in LEGS ? LEGS[leg] : LEG[q[1]] || null; return said && (!k || family(said) === family(k)) ? said : k; }
  function symbolName(k) { if (!k) return ''; if (SYM[k]) return SYM[k][0]; var t = k.split('-'); return SYM[t[0]] && SYM[t[1]] ? SYM[t[0]][0] + ' with ' + ({ M: 'silt', C: 'clay', L: SYM[t[1]][0].toLowerCase() }[t[1][1]] || SYM[t[1]][0].toLowerCase()) : k; }
  // British logs use their own legend: dashes for clay, crosses for silt, dots for sand, circles for gravel, and a mixture shows all of its parts.
  var UK = { clay: ['clay', '#c8dcbc', ['dash', 5, 5.5]], silt: ['silt', '#dfe6c4', ['xs', 6.4]], sand: ['sand', '#f7e6a4', ['dots', 3.6]], gravel: ['gravel', '#f0c890', ['stones', 8]], peat: ['peat', '#c2a27c', ['tuft', 9]], COBBLES: ['cobbles', '#e6c08c', ['stones', 13]] }, PART = [['clay', /clayey/, 'clayey', ['dash', 9, 4.5]], ['silt', /silty/, 'silty', ['xs', 11]], ['sand', /sandy/, 'sandy', ['dots', 6.4, 0.5]], ['gravel', /gravelly/, 'gravelly', ['few', 14, 2]], ['COBBLES', /cobbly|bouldery/, 'cobbly', ['few', 20, 3.6]], ['peat', /organic|peaty/, 'organic', ['tuft', 15]]];
  var PAIR = { 302: 'clay', 430: 'gravel' };      // the two codes that stand for a mixture of equals
  function british(k, text, leg, words) {
    if (!k) return k; if (k === 'MUDSTONE' || k === 'SILTSTONE') { SYM['UK ' + k] = SYM['UK ' + k] || [SYM[k][0], SYM[k][1], k === 'MUDSTONE' ? ['dash', 5, 5.5] : ['xs', 6.4], ['level', 10]]; return 'UK ' + k; }
    var f = family(k), main = UK[f]; if (!main) return k; var head = clean(text).split(/[.;]/)[0].toLowerCase(), code = clean(words).toLowerCase(), two = /\b(sand|gravel|clay|silt)s?\s*(?:and|\/|&)\s*(sand|gravel|clay|silt)s?\b/.exec(head), pair = two && (two[1] === f || two[2] === f) && two[1] !== two[2] ? (two[1] === f ? two[2] : two[1]) : PAIR[clean(leg)] || ''; if (pair === f) pair = leg === '302' ? 'silt' : leg === '430' ? 'sand' : '';
    var more = PART.filter(function (q) { return q[0] !== f && q[0] !== pair && (q[1].test(head) || q[1].test(code)); }), id = 'UK ' + f + (pair ? '+' + pair : '') + more.map(function (q) { return ' ' + q[0]; }).join(''), name = more.map(function (q) { return q[2]; }).concat(two && two[2] === f && pair ? pair + ' and ' + main[0] : pair ? main[0] + ' and ' + pair : main[0]).join(' ');
    if (!SYM[id]) SYM[id] = [name[0].toUpperCase() + name.slice(1), main[1], main[2]].concat(pair ? [pair === 'gravel' ? ['few', 10, 2.6] : UK[pair][2]] : [], more.map(function (q) { return q[3]; })); return id;
  }
  var OTHER = ['#8fb8de', '#f2c087', '#a7d3a0', '#e6a5a0', '#c3b1e1', '#e3d38b', '#9fd3cf', '#dba7c8', '#b9c88f', '#c9b29b', '#a5b4cf', '#f0b9a0'];
  function tint(s) { var h = 7; s = String(s); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return OTHER[h % OTHER.length]; }
  function pattern(g, k, x, y, w, h, colour, name) {
    if (h <= 0 || w <= 0) return;
    g.clip(x, y, w, h);
    if (k && SYM[k]) { if (colour) g.rect(x, y, w, h, SYM[k][1]); SYM[k].slice(2).forEach(function (d) { DRAW[d[0]].apply(null, [g, x, y, w, h].concat(d.slice(1))); }); }
    else if (k) { var t = k.split('-'); [0, 1].forEach(function (i) { g.clip(x + i * w / 2, y, w / 2, h); var q = SYM[t[i]]; if (colour) g.rect(x, y, w, h, q[1]); q.slice(2).forEach(function (d) { DRAW[d[0]].apply(null, [g, x, y, w, h].concat(d.slice(1))); }); g.end(); }); g.line(x + w / 2, y, x + w / 2, y + h, 0.4); }
    else if (name) g.rect(x, y, w, h, tint(name));
    g.end();
  }

  // ------------------------------------------------------------------ samples
  var SAMPLERS = { spt: 'Split spoon (SPT)', tube: 'Thin-walled or driven tube', core: 'Core run', liner: 'Ring, lined or large split-barrel sampler', bag: 'Bag, jar or bulk sample', auger: 'Auger cuttings', probe: 'Dynamic probe or cone', other: 'Sample or test' };
  function sampler(t) {
    t = clean(t).trim().toLowerCase(); if (!t) return 'other';
    // the blows of a probe, of a ring sampler or of a spoon wider than 2 inches are no N value
    if (/^(dcp|dcpt|dpsh|dph|dpm|dpl|dpg|dp|probe)\b|dynamic (cone|prob)|mackintosh|wildcat|^(tcp|bpt|lpt|vst|vs|fvt|fv|vane)\b|becker|texas cone|\bvane\b|large penetration/.test(t)) return 'probe';
    if (/^(2\.5|3(\.0)?|3\.5)\s*(-?\s*in\w*\.?|"|''|\u201D)?\s*(-\s*)?(o\.?d\.?\s*)?(ss|split|spoon)\b/.test(t)) return 'liner';
    if (/^(ss|spt|sp|ds|std|spoon)\b|split|standard pen|^s\/?s$|^s-?pt|(?:^|[\s\/_(-])spt\b/.test(t)) return 'spt';
    if (/^(mc|ca|cal|cr|ring|liner|mcs|cms|cmss|rs|rg|ds?&?m)\b|\bmod\.?[\s-]*cal|california|modified|dames|ring|liner/.test(t)) return 'liner';
    if (/^(st|sh|u|ud|ut|uw|uf|tw|to|pt|os|p|ut?\s?\d+|tube|shelby)\b|shelby|tube|undisturbed|piston|osterberg|^(twt|tws|twst)\b|thin[- ]?wall|pitcher|dennison|denison/.test(t)) return 'tube';
    if (/^(rc|core|cs|c|cr|nq|hq|pq|bq|nx|bx|hx|run|rock|dc)\b|core|coring|^[nhpb]q/.test(t)) return 'core';
    if (/^(au|as|a|auger|cut|ct|cuttings)\b|auger|cutting|flight/.test(t)) return 'auger';
    if (/^(g|gb|gs|gr|b|bs|bu|bulk|bag|d|jar|j|es|lb|lt|grab|es?w?|w)\b|grab|bulk|bag|jar|hand/.test(t)) return 'bag';
    return 'other';
  }
  function drawSampler(g, k, x, y, w, h) {
    h = Math.max(h, 3); g.rect(x, y, w, h, '#fff', '#000', 0.6);
    if (k === 'spt') { g.poly([x, y, x + w, y, x + w / 2, y + h / 2], '#000'); g.poly([x, y + h, x + w, y + h, x + w / 2, y + h / 2], '#000'); }
    else if (k === 'tube') g.rect(x, y, w, h, '#000');
    else if (k === 'core') g.segs([x + w / 3, y, x + w / 3, y + h, x + 2 * w / 3, y, x + 2 * w / 3, y + h], 0.6);
    else if (k === 'liner') g.poly([x, y, x + w, y + h, x, y + h], '#000');
    else if (k === 'bag') g.rect(x + w * 0.25, y + h * 0.2, w * 0.5, h * 0.6, '#000');
    else if (k === 'auger') { var p = [], s = Math.max(3, Math.min(6, h / 2)); g.clip(x, y, w, h); for (var a = y - s; a < y + h; a += s) p.push(x, a, x + w, a + s); g.segs(p, 0.9); g.end(); }
  }
  // What a blow count says. "3-4-6" is 10; "2-3-4-6" (a 24 inch drive) is 7; "1,2/2,3,3,4" (British, 75 mm each) is 12; "50/3" is a refusal; "WOH/12-2" is 2.
  // n: the N value, over: refusal, single: one number only, short: the drive was too short for an N value, about: worked out from a longer drive, push, blows: "45 blows" of a tube, date: Excel made a date of it, odd: not understood.
  var MONTH = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?', DATES = new RegExp('^\\d{4}-\\d\\d?-\\d\\d?(?:[ T].*)?$|^\\d{1,2}\\s*[-\\/. ]\\s*' + MONTH + '(?:\\s*[-\\/. ,]\\s*\\d{2,4})?$|^' + MONTH + '\\s*[-\\/. ]\\s*\\d{1,4}(?:\\s*,?\\s*\\d{4})?$|^\\d{1,2}[-\\/.]\\d{1,2}[-\\/.](?:19|20)\\d\\d$|^\\d{1,2}\\/\\d{1,2}\\/0\\d$', 'i');
  function nValue(b, unit) {
    var t = clean(b).trim(), m, given = null, named = false, OVER = { n: 50, over: true }; if (/^(?:[-.\s_*]*|n\.?\s?\/?\s?a\.?|n\.?\s?r\.?|none|nil|not? (?:recorded|taken|done|available|data|test(?:ed)?))$/i.test(t)) return null; if (DATES.test(t)) return { n: null, date: true };
    if (/^["'\u201C\u2018]/.test(t)) t = t.replace(/^["'\u201C\u2018]+\s*/, '').replace(/(\d)\s*["'\u201D\u2019]+$/, '$1');      // the quotes of a spreadsheet, not inches
    t = t.toLowerCase().replace(/[\u2013\u2014]/g, '-').replace(/[\u201C\u201D]|''|\u2019\u2019/g, '"').replace(/[\u2018\u2019`]/g, "'").replace(/\(?\s*\bn\s*\(?60\)?\s*=\s*[\d.]+\s*\)?|\br(?:ec?(?:ov(?:ery)?)?)?\.?\s*[=:]\s*[\d.]+\s*(?:"|%|in\b\.?|cm|mm)?/g, ' ');
    // what some crews write beside the counts: the strength of the pocket penetrometer, the recovery, the number of the sample
    if (/^\W*(?:spt|blow ?counts?|blows)?\s*[:=]?\s*[\dhw]/.test(t)) t = t.replace(/^\W*(?:spt|blow ?counts?|blows)\s*[:=]?\s*(?=[\dhw])/, '').replace(/[(\[]?\s*\b(?:pp|qp|tv|sv|su|qu|mc|pid)\s*[=:]\s*[\d.]+\+?\s*(?:tsf|ksf|kpa|psf|ppm|%)?\s*[)\]]?/g, ' ').replace(/[,;]?\s*\b\d+(?:\.\d+)?\s*(?:"|in\b\.?|inches|%|cm|mm)\s*(?:of )?rec(?:overy|ov)?\b\.?/g, ' ').replace(/([\d)])\s*[,;]?\s*[(\[]?\s*\b\d+(?:\.\d+)?\s*%\s*[)\]]?\s*$/, '$1').replace(/([\d)])\s+(?:ss|s|spt|ds|st)\s?-\s?\d+[a-z]?\s*$/, '$1').replace(/[(\[]\s*(\d+)\s*\/\s*(?:12\s*(?:"|in\w*)?|1\s*(?:'|ft\.?|foot)|300\s*mm)\s*[)\]]\s*$/, '($1)').replace(/(\d[-,;\/\s]+\d+)\s*(?:bpf|blows?\s*(?:\/|per)\s*(?:ft|foot|6\s*(?:"|in\w*)))\.?\s*$/, '$1').replace(/[\s,;]+$/, '').trim();
    if ((m = /^(?:n\s*=\s*)?(\d+)\s*(?:bpf|b\s*\/\s*ft?|bl(?:ows?)?\.?\s*(?:\/|per)\s*(?:ft|foot|feet|'|12\s*(?:"|in\w*)))\.?$/.exec(t))) return { n: +m[1], single: true }; if (/\b(?:self|own)[- ]?weight\b|\bfell\b|\bsank\b|\bsunk\b/.test(t) && !/\d/.test(t.replace(/\d+\s*(?:mm|cm|m|in|")(?![a-z])/g, ''))) return { n: 0 };
    t = t.replace(/\bw(?:eigh)?t\.? of (?:the )?(?:hammer|rods?)\b|\b(?:hammer|rods?) w(?:eigh)?t\b\.?|\bh\.?\s?w\b\.?|\bw\.?\s?(?:o\.?)?\s?[hr]\b\.?/g, 'H').replace(/\b(?:hydraulically )?(?:pushed|push|pressed)\b/g, 'P').replace(/(^|[-,;\/\s])p(?=$|[-,;\/\s])/g, '$1P').replace(/\b(?:refusal|refused|ref|bounc\w+|no (?:further )?(?:advance|penetration|movement|progress))\b\.?/g, 'R').replace(/(^|[-,;\/\s(])r(?=$|[-,;\/\s)])/g, '$1R');
    if (/R/.test(t) || /^\(?\s*n?\s*=?\s*>+\s*\d+\s*\)?$|\d\s*\+\s*\)?$/.test(t)) return OVER; if (/P/.test(t)) return { n: null, push: true };
    t = spans(t.replace(/([)\]])[\s*.,;\-]+$/, '$1'), OVER, unit); m = /(?:\bn\s*[=:]\s*|^n\s?)(\d+)\s*\)?\s*$/.exec(t) || /[(\[]\s*(\d+)\s*[)\]]\s*$/.exec(t); if (m) { given = +m[1]; named = /^\W*n/.test(m[0]); t = t.slice(0, m.index).replace(/[\s(,;\-]+$/, ''); if (!t.trim()) return { n: given, single: true }; }
    var r = drives(t.replace(/^n\s*=?\s*(?=\d)/, ''), OVER, unit); if (given == null) return r; var sum = r.odd || r.over ? null : r.n; return sum != null && sum !== given && !named ? { n: sum, given: given } : { n: given, calc: sum, over: r.over };
  }
  // Brackets hold the distance of each count, "12 (6) 15 (6)" and "50(3)", or the N value at the end, "5-7-9 (16)".
  function spans(t, OVER, unit) {
    var B = /([\dH])\s*[(\[]\s*<?\s*(\d*\.?\d+)\s*[)\]]/g, all = t.match(B) || [], far = function (s, v, d) { return v + '/' + d + (+d > 24 ? 'mm' : +d < 1 ? 'ft' : '"'); }; if (!all.length) return t; if (all.length > 1) return t.replace(B, far);
    var m = /^(.*[\dH])\s*[(\[]\s*(\d*\.?\d+)\s*[)\]]\s*$/.exec(t); if (!m) return t; var r = drives(m[1], OVER, unit), d = +m[2], last = +(/(\d+(?:\.\d+)?)\s*$/.exec(m[1]) || [])[1]; if (r.n === d && !r.over && !(r.single && d === 12)) return t;
    return last >= 25 && d <= 6 || (r.single || /^\s*H$/.test(m[1])) && /^(6|12|18|24)$/.test(m[2]) || d % 1 ? t.replace(B, far) : t;
  }
  function inches(v, u) { var f = /^(?:(\d+)\s+)?(\d+)\/(\d+)$/.exec(v), n = f ? (+f[1] || 0) + f[2] / f[3] : +v; return even(/^(?:'|f)/.test(u) ? n * 12 : u === 'cm' ? n / 2.54 : u === 'mm' ? n / 25.4 : u === 'm' ? n * 39.37 : n); }
  function even(L) { [3, 6, 12, 18, 24].forEach(function (x) { if (Math.abs(L - x) < x * 0.025) L = x; }); return L; }      // 150 mm is the drive of 6 inches
  function drives(t, OVER, unit) {
    var hit = /blow|\bbl\b/.test(t), whole = /\([^()]*\)\s*$/.test(t) && t.split('(').length === 2, m, sum = function (l) { return l.reduce(function (a, c) { return a + c; }, 0); };
    t = t.replace(/\bblows?\b|\bbl\b/g, ' ').replace(/\bfor\b|\bover\b|\bin\b(?=\s*[\d.<])|=/g, '/').replace(/\(\s*(<?\s*[\d.\/]+\s*(?:"|'|in\w*|ft|cm|mm|m))\.?\s*\)/g, '/$1').replace(/\s*\/(?:\s*\/)+\s*/g, '/').replace(/[*.\s]+$/, '').trim();
    if (hit && /^\d+$/.test(t)) return { n: null, blows: +t }; if (/^\d+\.\d+\.\d+$/.test(t)) t = t.replace(/\./g, '-');
    // British: two seating increments, a slash, and the test drive, perhaps with the distance when it stopped early
    m = /^(\d+)\s*([,;\-])\s*(\d+)\s*\/\s*(\d+(?:\s*[,;\-]\s*\d+)*)(?:\s*\/\s*(\d+(?:\.\d+)?)\s*(mm|cm|m)?)?$/.exec(t); if (m) {
      var main = m[4].split(/\s*[,;\-]\s*/).map(Number), all = sum(main), far = m[5] ? m[6] === 'cm' ? m[5] * 10 : m[6] === 'm' ? m[5] * 1000 : +m[5] : 0;
      if (main.length === 4 || m[6] || m[2] === ',' && !(+m[1] + +m[3] > 25 && main.length === 1 && main[0] <= 12)) return far && far < 295 || main.length < 4 && all >= 50 ? OVER : main.length === 4 || far >= 295 ? { n: all } : { n: null, short: true };
    }
    if (/^\d+(?:\s*\/\s*\d+){2,}$/.test(t)) { var l = t.split('/').map(Number); if (l[l.length - 2] >= 50 && l[l.length - 1] <= 6) return OVER; t = l.join('-'); }
    var rest = t, inc = [], some = false, q; while (rest) {
      m = /^[\s,;+\-\/]*(H|\d+(?:\.\d+)?)/.exec(rest); if (!m) { if (/^[\s,;+\-\/]*$/.test(rest)) break; return { n: null, odd: true }; } rest = rest.slice(m[0].length); var H = m[1] === 'H', v = H ? 0 : +m[1], L = 6;
      if ((q = /^\s*[-\/]?\s*<?\s*((?:\d+\s+)?[1-9]\/(?:2|4|8|16)|\d*\.?\d+)\s*("|'|inch(?:es)?|in|feet|ft|cm|mm|m)(?![a-z])\.?/.exec(rest))) L = inches(q[1], q[2]);
      else if ((q = /^\s*\/\s*<?\s*(\d*\.?\d+)/.exec(rest)) && (H || v >= 25 || /^(6|12|18|24|0?\.50?|1\.0|1\.50?|0?\.15|0?\.30?|0?\.45|150|300|450)$/.test(q[1]))) L = v < 25 && /^0?\.(15|30?|45)$/.test(q[1]) ? q[1] * 39.37 : /^1\.\d/.test(q[1]) && v < 25 || +q[1] < 1 ? q[1] * 12 : +q[1] > 24 ? q[1] / 25.4 : +q[1], L = even(L); else q = null;
      if (q) { rest = rest.slice(q[0].length); some = true; if (v >= 50 && L < 11.7 || v >= 25 && L < 5.85) return OVER; } inc.push({ v: v, L: L || 0.01, H: H, own: !!q });
    }
    if (!inc.length) return { n: null, odd: true }; if (inc.length === 1) { q = inc[0]; if (!q.own) return q.H ? { n: 0 } : q.v % 1 ? { n: null, odd: true } : { n: q.v, single: true }; if (q.L < 11.7) return { n: null, short: true }; return q.v && q.L > 12.1 ? { n: Math.max(1, Math.round(q.v * 12 / q.L)), about: true } : { n: q.v }; }
    if (!some && inc.length === 2) return { n: null, short: true }; if (!some && inc.length === 6) return unit === 'ft' && !/,/.test(t) ? { n: null, odd: true } : { n: sum(inc.slice(2).map(function (x) { return x.v; })) };
    var end = inc[inc.length - 1]; if (inc.length > 2 && end.own && !end.H && end.v < 50 && end.L > 6.2 && !inc.some(function (x) { return x !== end && x.own; }) && (whole || Math.abs(end.L - 6 * inc.length) < 0.6)) end.L = 6;
    // blows over a length that is only partly inside the test: nobody can say how many belong to it
    var from = 0, doubt = 0; inc.forEach(function (x) { var a0 = from, b0 = from += x.L; if (x.v > 0 && x.L > 6.3 && (a0 < 5.8 && b0 > 6.3 || a0 < 17.8 && b0 > 18.3)) doubt += x.v; }); if (doubt > 2) return { n: null, odd: true };
    var at = 0, n = 0; inc.forEach(function (x) { n += x.v * Math.max(0, Math.min(at + x.L, 18) - Math.max(at, 6)) / x.L; at += x.L; }); if (at < 17.5) return { n: null, short: true }; var all = { n: n > 0 ? Math.max(1, Math.floor(n + 1e-6)) : 0 }; if (doubt) all.about = true; return all;      // the blows between 6 and 18 inches of depth
  }

  // ------------------------------------------------------------------ what a sample, a water level or a piece of a well says
  function some(v) { return v != null && v !== ''; }
  // 786.15 is stored a hair below, so toFixed(1) says 786.1. Half goes up, as by hand.
  function fixed(v, d) { var p = Math.pow(10, d); return ((v < 0 ? -1 : 1) * Math.round(+(Math.abs(v) * p).toPrecision(12)) / p).toFixed(d); }
  function show(v, d) { if (v == null || v === '') return ''; return typeof v === 'number' ? (d == null ? String(+v.toPrecision(11)) : fixed(v, d)) : String(v); }
  // Without a type the letters of the number tell it: SS-1 is a split spoon, ST-2 a tube.
  function kindOf(p) { var k = sampler(p.type), m; if (k === 'other' && !clean(p.type).trim() && (m = /^([A-Za-z]{2,5})[\s\-_.]*\d*[A-Za-z]?$/.exec(clean(p.no).trim()))) return sampler(m[1]); return k; }
  // The blows of a sample: the text to print, the N value (N as text, n as a number) and whether it may stand in the graph. Only a split spoon gives an N value:
  // the blows on a tube or on a ring sampler are printed as they are.
  function blowsOf(p, unit) {
    var k = kindOf(p), b = clean(p.blows).trim(), said = clean(p.said).trim(), q = b ? nValue(b, unit) : null, driven = k === 'tube' || k === 'liner' || k === 'probe', other = driven || k !== 'spt' && k !== 'other', out = { kind: k, text: b, n: null, N: '', over: false, plot: false, q: q };
    if (some(p.n) && !isNaN(+p.n)) { out.n = +p.n; out.N = show(+p.n); out.over = !!(q && q.over && out.n >= 50); out.plot = !driven; out.given = true; return out; }
    if (said) { var w = nValue(said, unit); out.N = said; out.given = true; if (w && w.n != null) { out.n = w.n; out.over = !!w.over; out.plot = !driven; } return out; }
    if (!q) return out; if (q.blows != null) return out; var one = q.single && /^\d+$/.test(b);
    if (other) { if (one) out.text = b + ' blows'; return out; }
    if (q.n != null) { out.n = q.n; out.over = !!q.over; out.N = q.over ? 'R' : String(q.n); out.plot = true; } return out;
  }
  // Every water reading in words: depth, time, note.
  function waterWords(w, unit, d) {
    var when = clean(w.when).trim() || (w.after === false ? 'while drilling' : w.after === true ? 'after drilling' : ''), note = clean(w.note).trim(), dry = clean(w.dry === true ? w.text || 'dry' : w.dry || '').trim(), said = clean(w.text).trim();
    var head = w.depth == null ? dry || (said && said !== when ? said : 'no depth given') : (w.about ? 'about ' : '') + (w.depth < 0 ? show(-w.depth, d) + ' ' + unit + ' above the ground' : show(w.depth, d) + (w.to != null ? ' to ' + show(w.to, d) : '') + ' ' + unit); if (!when && w.depth != null) when = 'time not given';
    return [head, when && head.toLowerCase().indexOf(when.toLowerCase()) < 0 ? when : '', note && head.toLowerCase().indexOf(note.toLowerCase()) < 0 && note !== when ? note : ''].filter(Boolean).join(', ');
  }
  function waterState(w) { return w.after !== false && /\bend\b|complet|finish/i.test(clean(w.when)) ? 'end' : w.after === true ? 'later' : w.after === false ? 'during' : 'unknown'; }
  function waterMark(g, w, x, y, colour) { var ink = colour ? '#1d5f91' : '#000'; g.poly([x - 4, y - 7, x + 4, y - 7, x, y], w === 'later' ? ink : w === 'unknown' ? (colour ? '#a9cbe2' : '#bbb') : '#fff', ink, 0.8); if (w === 'end') g.poly([x, y - 7, x + 4, y - 7, x, y], ink); g.segs([x - 5, y + 1.2, x + 5, y + 1.2, x - 3, y + 2.8, x + 3, y + 2.8], 0.7, ink); }
  var WELL = { concrete: 'Concrete', grout: 'Grout', seal: 'Bentonite seal', filter: 'Sand or gravel filter', cuttings: 'Cuttings or backfill', other: 'Other filling', pipe: 'Solid pipe', screen: 'Slotted pipe (screen)' };
  function wellKind(w) { var t = clean(w.kind).toLowerCase(); return /screen|slot|perforat/.test(t) ? 'screen' : /riser|pipe|casing|blank|solid/.test(t) ? 'pipe' : /concrete/.test(t) ? 'concrete' : /grout|cement/.test(t) ? 'grout' : /bent|seal|pellet|chip/.test(t) ? 'seal' : /sand|filter|gravel|pack/.test(t) ? 'filter' : /cutting|back ?fill|native|spoil|arising|soil/.test(t) ? 'cuttings' : 'other'; }
  function drawWell(g, k, x, y, w, h) {
    g.clip(x, y, w, h); if (k === 'concrete') { DRAW.tri(g, x, y, w, h, 7); DRAW.dots(g, x, y, w, h, 4.5); } else if (k === 'grout') DRAW.slash(g, x, y, w, h, 4); else if (k === 'seal') DRAW.solid(g, x, y, w, h); else if (k === 'filter') DRAW.dots(g, x, y, w, h, 3.4); else if (k === 'cuttings') { DRAW.slash(g, x, y, w, h, 9); DRAW.back(g, x, y, w, h, 9); }
    if (k === 'pipe' || k === 'screen') { g.rect(x + w / 2 - 3, y, 6, h, '#fff', '#000', 0.6); if (k === 'screen') { var sl = []; for (var q = y; q < y + h; q += 2.4) sl.push(x + w / 2 - 3, q, x + w / 2 + 3, q); g.segs(sl, 0.5); } } g.end();
    if (k !== 'pipe' && k !== 'screen') g.rect(x, y, w, h, null, '#000', 0.4);
  }

  // ------------------------------------------------------------------ the log
  var PAPER = { letter: [612, 792], a4: [595.276, 841.89] };
  var STEPS = [1, 2, 2.5, 5, 10, 15, 20, 25, 30, 40, 50, 60, 80, 100, 120, 150, 200, 250, 300, 400, 500, 600, 800, 1000, 1500, 2000, 3000, 5000], TICK = { 0.1: 0.02, 0.2: 0.05, 0.5: 0.1, 1: 0.2, 2: 0.5, 5: 1, 10: 1, 20: 5, 50: 10, 100: 20, 200: 50, 500: 100, 1000: 200, 2000: 500, 5000: 1000 };
  var NAMES = { MC: 'Moisture (MC)', LL: 'Liquid limit (LL)', PL: 'Plastic limit (PL)', PI: 'Plasticity index (PI)', PP: 'Pocket penetrometer (PP)', UC: 'Unconfined strength (UC)', 'Dry dens.': 'Dry density', 'Fines %': 'Fines (%)', 'SCR %': 'Solid core recovery (SCR)' };
  // The depth where the hole ends, when somebody wrote it down.
  function ended(h) { return typeof h.depth === 'number' && h.depth > 0 ? h.depth : null; }
  // The deepest thing on the log. A single reading counts with its own depth. Water below the end of the hole is a mistake, not a reason for one more page.
  function deepest(h) {
    var m = 0, e = ended(h), up = function (v) { if (typeof v === 'number' && v > m) m = v; }; up(e); (h.layers || []).forEach(function (l) { up(l.top); up(l.base); }); (h.samples || []).forEach(function (s) { up(s.top); up(s.base); }); (h.values || []).forEach(function (v) { up(v.top); if (!v.point) up(v.base); });
    if (e == null) { (h.water || []).forEach(function (w) { up(w.depth); }); (h.well || []).forEach(function (w) { up(w.top); up(w.base); }); } return m || 1;
  }
  // How far the hole goes down for each unit drilled: 1 when it is vertical, the sine of the dip when it is not, null when nobody can tell.
  function drop1(h) { if ((h.dip == null || h.dip === '') && h.said && h.said.dip) return null; var d = h.dip == null || h.dip === '' ? 90 : +h.dip; if (isNaN(d) || Math.abs(d) === 90) return h.up ? -1 : 1; if (!d) return h.az > 0 ? 0 : 1; if (h.dipUnsure || Math.abs(d) > 90) return null; return Math.sin(Math.abs(d) * Math.PI / 180) * (h.up ? -1 : 1); }
  // The same for a hole that changes its angle on the way: a function that turns a depth along the hole into a vertical one.
  function plumb(h) {
    var P = (h.path || []).filter(function (q) { return typeof q.dip === 'number' && typeof q.top === 'number'; }), one = drop1(h); if (P.length < 2) return one == null ? null : function (d) { return d * one; };
    var R = P.map(function (q) { return drop1({ dip: q.dip, az: q.az, up: h.up, dipUnsure: h.dipUnsure }); }); if (R.indexOf(null) >= 0) return null; return function (d) { var z = 0; P.forEach(function (q, i) { var a = i ? q.top : 0, b = P[i + 1] ? P[i + 1].top : Infinity; if (d > a) z += (Math.min(d, b) - a) * R[i]; }); return z; };
  }
  // Depth shown on one page when the visitor leaves the choice to us: the round number that gives few pages.
  function autoScale(h, o) { var d = deepest(h), t = o.unit === 'ft' ? [[10, 10], [20, 20], [25, 75], [40, 120], [50, 200], [100, 600], [200, 1200], [500, 3000]] : [[5, 5], [10, 30], [20, 60], [50, 300], [100, 700], [200, 1400], [500, 3500]]; for (var i = 0; i < t.length; i++) if (d <= t[i][1] + 1e-9) return t[i][0]; return Math.ceil(d / 6 / 100) * 100; }

  // Moves labels apart so that none cover each other, as close to their own depth as the page allows.
  function spread(list, top, bottom) {
    var y = top; list.forEach(function (q) { q.at = Math.max(q.want, y); y = q.at + q.h; });
    var end = bottom; for (var i = list.length - 1; i >= 0; i--) { if (list[i].at + list[i].h > end) list[i].at = end - list[i].h; end = list[i].at; }
    return !list.length || list[0].at >= top - 0.01;
  }
  // The name that a layer keeps on its next page: the words up to the soil or the rock, not only the first of them.
  function headOf(text) { var p = clean(text).split(/\n/)[0].split(/([,;.:])\s/), out = p[0], i = 1; var noun = function (t) { return soil(t) || symbolFor('', t); }; while (i < p.length && !noun(out) && out.length < 90) { out += p[i] + ' ' + (p[i + 1] || ''); i += 2; } return (noun(out) ? out : p[0]).slice(0, 110).trim(); }
  // One value in a cell of a given width: smaller letters first, then two or three lines.
  function pack(v, w, size, least, most) { var s = clean(v).replace(/\n/g, ' '), z = shrink(s, size, w, least); if (width(s, z) <= w) return { z: z, l: [s] }; var l = wrap(s, least + 0.4, w); if (l.length > most) { l = l.slice(0, most); l[most - 1] = fit(l[most - 1] + ' \u2026', least + 0.4, w); l.cut = true; } return { z: least + 0.4, l: l, cut: l.cut }; }

  // A hole a little longer than the usual page goes on one sheet, if all of its words can still be read there. When words or samples do not fit, the pages hold less depth.
  // the pattern of one layer: its own symbol first, then the code of the file, then the words
  function keyFor(l, style) { var k = l.sym === null ? null : symbolFor(l.sym) || symbolFor(l.code) || legend(l.leg, l.text, l.legText) || symbolFor('', l.text); return style === 'uk' ? british(k, l.text || l.legText, clean(l.leg).trim(), l.legText) : k; }

  function layout(hole, o) {
    if (o && +o.perPage > 0) return draw(hole, o);
    var deep = deepest(hole), one = ((o && o.unit) === 'm' ? [[10, 12], [12, 15]] : [[20, 30], [30, 40]]).filter(function (q) { return deep > q[0] + 1e-9 && deep <= q[1] + 1e-9; })[0]; if (one) { var single = draw(hole, Object.assign({}, o, { perPage: one[1] })); if (single.small >= 7 && !single.short) return single; }
    var best = draw(hole, o), first = best, less = STEPS.filter(function (s) { return s < best.perPage; }).reverse(); for (var i = 0; i < 5 && i < less.length && (best.short || best.small < 6); i++) { if (deep / less[i] > Math.max(6, first.count * 3)) break; var next = draw(hole, Object.assign({}, o, { perPage: less[i] })); if (next.short && !best.short) break; best = next; }
    return best;
  }
  function draw(hole, o) {
    o = Object.assign({ unit: 'ft', paper: 'letter', style: 'us', colour: false, perPage: 0, credit: true, key: false }, o || {});
    var h = Object.assign({ layers: [], samples: [], water: [], values: [], well: [], remarks: [] }, hole), notes = [], hints = [], size = PAPER[o.paper] || PAPER.letter, uk = o.style === 'uk', strip = o.style === 'strip', M = uk ? 26 : 34, PW = size[0], PH = size[1], L = M, R = PW - M, unit = o.unit, two = uk ? 2 : null, say = function (f) { return h.said && some(h.said[f]) ? clean(h.said[f]) : ''; };
    ['water', 'values', 'well', 'remarks'].forEach(function (k) { h[k] = h[k] || []; });
    h.layers = h.layers.filter(function (l) { return l.top != null; }).map(function (l) { return Object.assign({}, l); }).sort(function (a, b) { return a.top - b.top; });
    h.samples = h.samples.filter(function (s) { return s.top != null; }).map(function (s) { return Object.assign({}, s); }).sort(function (a, b) { return a.top - b.top; });
    var bottom = ended(h), total = deepest(h), pit = /\b(test|trial|inspection|observation)[- ]?(pit|trench)\b|\btrench\b/i.test([o.title, h.method, h.type].join(' ')) || /^(TP|TT)[\s\-_.]*\d/i.test(clean(h.id).trim());
    // the last layer may have no end: it is drawn a little further, without a line below it
    h.layers.forEach(function (l, i) { if (l.base != null) return; var nx = h.layers[i + 1]; if (nx) l.base = nx.top; else if (bottom != null && bottom > l.top) l.base = bottom; else { l.open = true; l.base = total > l.top ? total : l.top + Math.max(unit === 'ft' ? 1 : 0.3, total * 0.06); } }); total = Math.max(total, deepest(h));
    var per = +o.perPage > 0 ? +o.perPage : autoScale(h, o), count = Math.max(1, Math.ceil(total / per - 1e-6)); if (count > 60) { per = STEPS.filter(function (s) { return total / s <= 60; })[0] || total / 60; count = Math.ceil(total / per); notes.push('The hole is deep, so each page holds ' + per + ' ' + unit + '.'); }
    var star = false; h.layers.forEach(function (l) {
      var own = clean(l.code).trim() || clean(l.sym).trim() || quoted(l.text) || ''; l._k = keyFor(l);
      l._c = own || (!strip && l._k && /^[A-Z]{2}(-[A-Z]{2})?$/.test(l._k) && !some(l.leg) ? l._k + '*' : ''); if (uk) l._k = keyFor(l, 'uk');
    });
    var cs = h.layers.map(function (l) { return l._c.replace(/\*$/, ''); }).filter(Boolean), kinds = function (re) { return cs.filter(function (c) { return re.test(c); }).length; }, codeName = !cs.length || kinds(/^([GS][WPMC]|[MCO][LHI]|PT)([\s\/-]+([GS][WPMC]|[MCO][LHI]))?$/i) >= cs.length / 2 ? 'USCS' : kinds(/^A-?[1-8]([-\s(].*)?$/i) >= cs.length / 2 ? 'AASHTO' : 'Symbol';
    h.samples.forEach(function (s) { s._b = blowsOf(s, unit); if (some(s.scr) && !uk) s.tests = Object.assign({}, s.tests, { 'SCR %': s.scr }); if (!some(s.rec) && some(s.recSaid)) s.rec = clean(s.recSaid); if (!some(s.rqd) && some(s.rqdSaid)) s.rqd = clean(s.rqdSaid); });
    var has = function (k) { return h.samples.some(function (s) { return some(s[k]); }); }, blown = h.samples.some(function (s) { return s._b.text || s._b.N; });
    var tests = [], order = ['MC', 'WC', 'LL', 'PL', 'PI', 'Fines %', 'Dry dens.', 'PP', 'UC', 'SCR %'], TU = o.testUnit || h.testUnit || {}; h.samples.forEach(function (s) { Object.keys(s.tests || {}).forEach(function (k) { if (some(s.tests[k]) && tests.indexOf(k) < 0) tests.push(k); }); });
    tests.sort(function (a, b) { var p = order.indexOf(a), q = order.indexOf(b); return (p < 0 ? 99 : p) - (q < 0 ? 99 : q); });
    var curves = [], first = [/^(cone )?tip|^qc\b|^qt\b|cone resist/i, /sleeve|^fs\b/i, /friction ratio|^rf\b/i, /pore|^u2?\b/i, /^au\b|gold/i, /^ag\b|silver/i, /^cu\b|copper/i, /^(zn|pb|ni|co|mo|li|li2o|u|u3o8|fe|w|sn|pt|pd)\b/i], rank = function (k) { for (var i = 0; i < first.length; i++) if (first[i].test(k)) return i; return 99; }; h.values.forEach(function (v) { Object.keys(v.v || {}).forEach(function (k) { if (curves.indexOf(k) < 0) curves.push(k); }); });
    curves = curves.map(function (k, i) { return [k, i]; }).sort(function (a, b) { return rank(a[0]) - rank(b[0]) || a[1] - b[1]; }).map(function (q) { return q[0]; });

    // Columns, left to right. Everything the hole has is on offer; what does not fit beside a readable description is left out, in the order below, unless the visitor chose the columns.
    var z = typeof h.z === 'number' ? h.z : null, sampled = h.samples.length > 0, npts = h.samples.some(function (s) { return s._b.plot; }), wet = tests.some(function (t) { return /^(MC|LL|PL|WC)$/i.test(t); }), graph = !uk && !strip && !pit && (npts || wet);
    var offer = [], fall = plumb(h), slanted = drop1(h) !== 1 || (h.path || []).length > 1; if (z != null && fall == null) notes.push(h.dip == null || h.dip === '' ? 'The dip "' + say('dip') + '" is not a number of degrees, so the elevations of the layers are left out.' : 'This hole is at an angle, and the file does not say whether ' + show(Math.abs(h.dip)) + '\u00B0 is measured from the horizontal or from the vertical. So the elevations of its layers are left out. In the log generator, type the dip from the horizontal with a minus sign, such as -60, and they are worked out.');
    [['bounds', 'Depth of layer bottoms', !uk && h.layers.length > 0], ['level', uk ? 'Level' : 'Elevation', z != null && fall != null], ['code', strip ? 'Code' : codeName === 'Symbol' ? 'Symbol' : codeName + ' symbol', !uk && (!strip || h.layers.some(function (l) { return l._c; }))], ['water', 'Water', h.water.some(function (w) { return w.depth != null; })], ['samples', 'Samples', sampled], ['blows', 'Blow counts', !uk && blown], ['rec', has('rqd') ? 'Recovery and RQD' : 'Recovery', !uk && (has('rec') || has('rqd'))]].concat(tests.map(function (t) { return ['test:' + t, NAMES[t] || t, true]; }), curves.map(function (t) { return ['curve:' + t, t, true]; }), [['plot', npts && wet ? 'Graph of N value and moisture' : npts ? 'Graph of N value' : 'Graph of moisture and limits', graph], ['well', 'Well', h.well.length]]).forEach(function (q) { if (q[2]) offer.push({ id: q[0], label: q[1], on: q[3] !== false }); });
    var on = function (id) { return offer.some(function (q) { return q.id === id && q.on; }); }, tight = 1, cols, free, U = function (t) { return TU[t] ? ' (' + TU[t] + ')' : ''; };
    var lay = function () {
      cols = []; var add = function (k, w, t, x) { cols.push(Object.assign({ k: k, w: Math.round(w * ((uk ? /test|curve|sdepth|stype|results|base|level|well|water/ : /test|curve|rec|blows|sno|plot/).test(k) ? tight : 1)), t: t }, x || {})); };
      if (uk) {
        if (on('well')) add('well', 26, 'Well'); if (on('water')) add('water', 30, 'Water');
        if (on('samples')) { var gg = { g: 'Samples and in situ testing' }; add('sdepth', 52, 'Depth (' + unit + ')', gg); add('stype', 34, 'Type', gg); add('results', 76, 'Results', gg); }
        tests.forEach(function (t) { if (on('test:' + t)) add('test', 23, t + U(t), { key: t, g: 'Lab' + (tests.every(function (x) { return /^(MC|WC|LL|PL|PI)$/.test(x); }) ? ' %' : '') }); });
        add('base', 34, 'Depth (' + unit + ')'); if (on('level')) add('level', 38, 'Level (' + unit + ')'); add('graphic', 36, 'Legend'); add('desc', 0, 'Stratum description'); curves.forEach(function (t) { if (on('curve:' + t)) add('curve', 54, t, { key: t }); }); add('scale', 26, 'Scale (' + unit + ')');
      } else {
        add('scale', 32, 'Depth (' + unit + ')'); if (on('level')) add('level', 38, (on('bounds') ? 'Depth, elev. (' : 'Elev. (') + unit + ')'); else if (on('bounds')) add('base', 32, 'Bottom (' + unit + ')');
        add('graphic', 32, strip ? 'Lithology' : 'Graphic log'); if (on('code')) add('code', strip ? 36 : 34, strip ? 'Code' : codeName); add('desc', 0, strip ? 'Description' : 'Material description');
        if (on('water')) add('water', 26, 'Water');
        if (on('samples')) { add('sbox', 16, 'Sample', { up: true }); add('sno', 36, 'Type and number'); }
        if (on('blows')) add('blows', 52, 'Blows\n(N value)');
        if (on('rec')) { var ru = h.recUnit || '%'; if (strip) { if (has('rec')) add('rec', 34, 'Recovery (' + ru + ')', { key: 'rec', bar: ru === '%' }); if (has('rqd')) add('rec', 34, 'RQD (%)', { key: 'rqd', bar: true }); } else if (has('rec') && has('rqd')) add('rec', 40, 'Rec. ' + ru + ' (RQD %)', { both: true }); else add('rec', 28, has('rec') ? 'Rec. (' + ru + ')' : 'RQD (%)', { key: has('rec') ? 'rec' : 'rqd' }); }
        tests.forEach(function (t) { if (on('test:' + t)) add('test', 27, t + U(t), { key: t }); });
        curves.forEach(function (t) { if (on('curve:' + t)) add('curve', 54, t, { key: t }); });
        if (on('plot')) add('plot', 88, npts && wet ? 'N value and moisture' : npts ? 'N value' : 'Moisture and limits (%)'); if (on('well')) add('well', 30, 'Well');
      }
      return free = R - L - cols.reduce(function (s, c) { return s + c.w; }, 0);
    };
    var mine = o.columns || {}; offer.forEach(function (q) { if (mine[q.id] === false) q.on = false; else if (mine[q.id] === true) q.on = true; });      // { id: true or false } as ticked by the visitor
    var drop = function (id) { offer.forEach(function (q) { if (q.id === id) q.on = false; }); return lay(); }, NEED = uk ? 144 : 150, left = [], names = function (l) { return l.slice(0, 8).map(function (q) { return q.label; }).join(', ') + (l.length > 8 ? ' and ' + (l.length - 8) + ' more' : ''); };
    if (lay() < NEED) { tight = 0.84; lay(); }
    if (free < NEED) {
      var gone = function (id) { if (!on(id) || mine[id] === true) return; left.push(offer.filter(function (q) { return q.id === id; })[0]); drop(id); };
      if (on('plot')) ['MC', 'LL', 'PL', 'WC'].forEach(function (t) { if (on('test:' + t)) gone('test:' + t); });       // the graph shows them
      if (free < NEED && !uk) gone('water');                                   // its triangles then stand on the graphic log
      for (var ti = offer.length - 1; ti >= 0 && free < NEED; ti--) if (/^(test|curve):/.test(offer[ti].id) && offer[ti].on) gone(offer[ti].id);
      if (free < NEED && !uk) { gone('level'); if (free < NEED) gone('bounds'); }
      if (free < NEED) gone('plot');
      // a column that was taken out too early goes back when there is room after all
      ['bounds', 'level', 'water'].concat(tests.map(function (t) { return 'test:' + t; }), curves.map(function (t) { return 'curve:' + t; })).forEach(function (id) { var q = left.filter(function (x) { return x.id === id; })[0]; if (!q) return; q.on = true; if (lay() < NEED) { q.on = false; lay(); } else left.splice(left.indexOf(q), 1); });
      var seen = on('plot') ? left.filter(function (q) { return /^test:(MC|WC|LL|PL)$/.test(q.id); }) : []; if (left.some(function (q) { return q.id === 'water'; })) hints.push('The water levels stand on the graphic log, because the page has no room for a column of their own. Their depths are below the log.'); left = left.filter(function (q) { return seen.indexOf(q) < 0 && q.id !== 'water'; });
      if (seen.length) hints.push('Drawn in the graph, without a column of their own: ' + names(seen) + '. Tick a column to print the numbers as well.');
      if (left.length) notes.push('Left out, because the page has no room for ' + (left.length > 1 ? 'them' : 'it') + ': ' + names(left) + '.');
    }
    for (var li = offer.length - 1; li >= 0 && free < 92; li--) if (offer[li].on) { notes.push('Left out, because the page has no room for it: ' + offer[li].label + '.'); drop(offer[li].id); }
    var x0 = L; cols.forEach(function (c) { if (c.k === 'desc') c.w = free; c.x = x0; x0 += c.w; });
    curves.forEach(function (k) { var m = 0; h.values.forEach(function (v) { if (v.v[k] > m) m = +v.v[k]; }); var p = Math.pow(10, Math.floor(Math.log(m || 1) / Math.LN10)); cols.forEach(function (c) { if (c.key === k) c.max = m ? [1, 2, 2.5, 5, 10].map(function (f) { return f * p; }).filter(function (f) { return f >= m - 1e-12; })[0] : 1; }); });
    var pair = !uk && on('level') && on('bounds'), blue = o.colour ? '#1d5f91' : '#000', col = function (key) { return cols.filter(function (c) { return c.k === key; })[0]; }, D = col('desc'), G = col('graphic'), Cc = col('code'); star = !!Cc && h.layers.some(function (l) { return /\*$/.test(l._c); });

    // what has no place in the columns goes in words below the log, or on a page of its own when it is long
    var inside = function (d) { return h.layers.some(function (l) { return d >= l.top - 1e-9 && d <= l.base + 1e-9; }); }, loose = h.remarks.filter(function (q) { return some(q.text) && (q.depth == null || !inside(q.depth)); }), more = [], wide = R - L - 8, deeper = bottom != null && h.layers.some(function (l) { return l.top >= bottom - 1e-9; });      // layers below the end of the hole leave no room for the words there
    var para = [['Water', h.water.map(function (w) { return waterWords(w, unit, two); }).filter(Boolean).join('; ')], ['Well', h.well.map(function (w) { return (w.top == null && w.base == null ? '' : w.base == null || w.top == null ? 'at ' + show(w.top == null ? w.base : w.top, two) + ' ' + unit + ' ' : show(w.top, two) + ' to ' + show(w.base, two) + ' ' + unit + ' ') + clean(w.kind).trim(); }).join('; ')], ['Remarks', loose.map(function (q) { return (q.depth == null ? '' : 'at ' + show(q.depth, two) + (q.to != null ? ' to ' + show(q.to, two) : '') + ' ' + unit + ': ') + clean(q.text).trim(); }).join('; ')], ['Notes', clean(h.notes).trim()]].concat(deeper ? [['End of the hole', show(bottom, two) + ' ' + unit + '. The layers below that depth contradict it.']] : []).filter(function (q) { return q[1]; }).map(function (q) { return { name: q[0], text: q[1], l: wrap(q[0] + ': ' + q[1], 7, wide) }; });
    var lines7 = function () { return para.reduce(function (s, q) { return s + q.l.length; }, 0); };

    // heading: only the boxes that hold something, plus the ones every log needs
    if (typeof h.x !== 'number' || typeof h.y !== 'number') h.x = h.y = null; var cents = uk && h.x != null && (h.x % 1 || h.y % 1) ? 2 : null, asked = h.x == null && (say('x') || say('y')) ? [say('x'), say('y')].filter(Boolean).join(', ') : '';
    var date = function (v) { return clean(v).replace(/^(\d{4}-\d\d-\d\d)[T ](\d\d:\d\d)(:\d\d(\.\d+)?)?Z?$/, function (x, d, t) { return t === '00:00' ? d : d + ' ' + t; }); }, tidy = function (v) { return (String(v).split('.')[1] || '').length > 3 ? +v.toFixed(2) : v; }, bends = (h.path || []).filter(function (q, i, l) { return i && q.dip !== l[i - 1].dip; }), turn = bends[bends.length - 1];
    var F = [['Project', h.project, 2], ['Project no.', h.number], ['Client', h.client], ['Location', h.location, 2], ['Station', [h.station, h.offset].filter(some).join(', ')], [uk ? 'Ground level' : 'Surface elevation', z != null ? show(Math.abs(z * 1000 - Math.round(z * 1000)) > 1e-6 ? tidy(Math.round(z * 100) / 100) : tidy(z), two) + ' ' + unit + (h.datum ? ' (' + h.datum + ')' : '') : say('z')], [h.x != null || asked ? 'Easting, northing' + (h.crs ? ' (' + h.crs + ')' : '') : 'Coordinate system', h.x != null ? show(h.x, cents) + ', ' + show(h.y, cents) : asked || h.crs || '', 1], ['Total depth', bottom != null ? (h.nearly ? 'about ' : '') + show(tidy(bottom), two) + ' ' + unit : say('depth')], ['Date started', date(h.start)], ['Date finished', date(h.end)], [h.dipUnsure ? 'Inclination, azimuth' : 'Dip, azimuth', some(h.dip) ? (h.up ? '+' : '') + show(h.dip) + '\u00B0' + (some(h.az) ? ', ' + show(h.az) + '\u00B0' : say('az') ? ', ' + say('az') : '') + (turn ? ', from ' + show(turn.top) + ' ' + unit + ' ' + show(turn.dip) + '\u00B0' : '') : [say('dip'), some(h.az) ? 'azimuth ' + show(h.az) + '\u00B0' : say('az') ? 'azimuth ' + say('az') : ''].filter(Boolean).join(', ')], [pit ? 'Excavation method' : 'Drilling method', h.method], [pit ? 'Excavated by' : 'Drilled by', h.contractor], ['Equipment', h.rig], ['Hammer', h.hammer], [pit ? 'Size of the pit' : 'Hole diameter', h.diameter], ['Logged by', h.logger], ['Checked by', h.checker], ['Backfill', h.backfill]].filter(function (f) { return some(f[1]) || /^(Project|Location|Total depth|Date started|Logged by)$/.test(f[0]); });
    var rows = [], row = [], room = 4; F.forEach(function (f) { var s = f[2] || 1; if (s > room) { rows.push(row); row = []; room = 4; } row.push([f[0], clean(f[1]).trim(), s]); room -= s; }); if (row.length) rows.push(row); rows.forEach(function (r) { var used = r.reduce(function (s, f) { return s + f[2]; }, 0); r[r.length - 1][2] += 4 - used; });
    rows.forEach(function (r) { r.forEach(function (f) { var w = (R - L) / 4 * f[2] - 6, p = pack(f[1], w, uk ? 8.2 : 8.4, uk ? 5.4 : 5.8, 2); f[3] = p; if (p.cut) more.push({ name: f[0], text: f[1] }); }); });

    var cellsOf = function (s) {
      var B = s._b, cell = [], put = function (key, v) { var c = col(key); if (c && some(v)) cell.push({ c: c, v: v, p: pack(v, c.w - 4, 6.6, 5.4, 3) }); };
      put('sno', [s.type, s.no].filter(some).join(' ')); put('blows', B.text ? B.text + (B.N && B.N !== B.text && !(/\(\s*\d+\s*\)\s*$|N\s*=/.test(B.text)) ? ' (' + B.N + ')' : '') : B.N); var rc = col('rec'); if (strip) cols.forEach(function (c) { if (c.k === 'rec' && some(s[c.key])) cell.push({ c: c, v: show(s[c.key]), p: pack(show(s[c.key]), c.w - 4, 6.4, 5, 1) }); }); else if (rc) put('rec', rc.both ? (some(s.rec) ? show(s.rec) : some(s.rqd) ? '-' : '') + (some(s.rqd) ? ' (' + show(s.rqd) + ')' : '') : show(s[rc.key]));
      put('sdepth', show(s.top, two) + (s.base != null && s.base > s.top ? ' - ' + show(s.base, two) : '')); put('stype', s.type && s.no ? s.type + (s.type.length < 4 && /^\d/.test(s.no) ? '' : ' ') + s.no : s.type || s.no); if (uk) put('results', ukResult(s, B, h.recUnit));
      cols.forEach(function (c) { if (c.k === 'test' && s.tests && some(s.tests[c.key])) { var v = show(s.tests[c.key]); cell.push({ c: c, v: c.key + ' ' + v, p: pack(v, c.w - 3, 6.6, 5, 1) }); } }); return cell;
    };
    var full = []; h.samples.forEach(function (s) { cellsOf(s).forEach(function (x) { if (x.p.cut) full.push('at ' + show(s.top, two) + ' ' + unit + ': ' + clean(x.v).trim()); }); }); if (full.length) more.push({ name: 'Too long for its column', text: full.join('; ') });
    ['Notes', 'Remarks', 'Well', 'Water'].forEach(function (n) { if (lines7() <= 9) return; var q = para.filter(function (p) { return p.name === n; })[0]; if (q && q.l.length > 1) { more.push(q); q.l = [n + ': see page ' + (count + 1) + '.']; } });
    var spill = []; more.forEach(function (q) { wrap(q.name + ': ' + q.text, 8.6, wide).forEach(function (s, i) { spill.push([s, !i]); }); }); var perSpill = Math.floor((PH - 2 * M - 74) / 11.2), spills = Math.ceil(spill.length / perSpill), of = count + spills;
    var small6 = 'Lines between layers are approximate; the change may be gradual.' + (slanted && on('level') ? ' Elevations follow the ' + ((h.path || []).length > 1 ? 'survey' : 'dip at the top') + ' of the hole.' : '') + (star ? ' * Symbol read from the words of the description.' : '');
    var FH = uk ? 19 : 21, HD = uk ? 28 : 30, top = M + HD + rows.length * FH + (uk ? 4 : 6), HH = uk ? 31 : 34, y0 = top + HH, foot = 9 + lines7() * 8.4 + wrap(small6 + ' Depth scale: 1 inch is 100 ft on letter paper.', 5.8, R - L - 4).length * 6.8, y1 = PH - M - foot, pages = [], small = 8, used = { soils: {}, own: {}, plain: {}, samplers: {}, water: {}, well: {}, plot: false, limits: false, over: false }, lost = 0, dropped = 0, crowded = 0, chopped = {};
    // the last page keeps a strip for the words at the end of the hole; a British or a metric log gets a round scale when the page allows it
    var last = (bottom != null ? bottom : total) - (count - 1) * per, need = !deeper && (per - last) * (y1 - y0) / per < 15 ? 15 : 0, k = (y1 - y0 - need) / per, S1 = unit === 'm' ? 2834.65 / k : 864 / k, nice = unit === 'm' ? [5, 10, 20, 25, 50, 75, 100, 125, 150, 200, 250, 300, 400, 500, 750, 1000, 1500, 2000, 2500, 5000].filter(function (s) { return s >= S1 - 1e-6 && s <= S1 * (uk ? 1.13 : 1.07); })[0] : 0; if (nice) { k = 2834.65 / nice; S1 = nice; }
    small6 += unit === 'm' ? ' Depth scale 1:' + Math.round(S1) + ' on ' + (o.paper === 'a4' ? 'A4' : 'letter') + ' paper.' : ' Depth scale: 1 inch is ' + +(S1 / 12).toPrecision(3) + ' ft.'; var yb = y0 + per * k;
    var title = o.title || (uk ? (pit ? 'Trial pit log' : 'Borehole log') : strip ? 'Drill hole log' : pit ? 'Test pit log' : 'Boring log'), endWords = bottom != null ? (uk ? (pit ? 'End of trial pit at ' : 'End of borehole at ') : strip ? 'End of hole at ' : pit ? 'Bottom of test pit at ' : 'Bottom of boring at ') + (h.nearly ? 'about ' : '') + show(bottom, two) + ' ' + unit : 'Deepest record at ' + show(+deepest(hole).toFixed(3), two) + ' ' + unit + '. The total depth is not given.';
    var ew = shrink(endWords, 7.4, D.w - 12, 5.6), el = wrap(endWords, ew, D.w - 12);
    var heads = function (g, no) {
      var tx = L; if (o.logo && o.logo.w && o.logo.h) { var lk = Math.min(130 / o.logo.w, 27 / o.logo.h), lw = o.logo.w * lk; g.img(L, M - 4, lw, o.logo.h * lk, o.logo); tx = L + lw + 12; }
      var iw = shrink(h.id || '', 16, (R - L) * 0.45, 7), idt = fit(h.id || '', iw, (R - L) * 0.5, true), tw = R - tx - width(idt, iw, true) - 20, tz = shrink(title, 17, tw / 1.06, 7.5), ts = fit(title, tz, tw, true); if (ts !== clean(title)) chopped['The title'] = 1; if (idt !== clean(h.id || '')) chopped['The name of the hole'] = 1; g.text(ts, tx, M + 17, tz, { bold: true }); g.text(idt, R, M + 14, iw, { bold: true, right: true }); g.text('Page ' + no + ' of ' + of, R, M + 25, 7.5, { right: true, c: '#444' });
    }, tail = function (g) { if (o.credit) g.text('Drawn with the free log tool at geomindai.com', R, PH - M + 4, 5.8, { right: true, c: '#666' }); if (!o.foot) return; var fl = wrap(clean(o.foot).replace(/\s*\n\s*/g, ' '), 5.6, o.credit ? R - L - 150 : R - L - 6); if (fl.length > 3) { chopped['The line at the foot'] = 1; fl = fl.slice(0, 3); fl[2] = fit(fl[2] + ' \u2026', 5.6, o.credit ? R - L - 150 : R - L - 6); } fl.forEach(function (s, i) { g.text(s, L + 2, PH - M + 4 + i * 6.2, 5.6, { c: '#444' }); }); };

    for (var n = 0; n < count; n++) {
      var g = new Page(PW, PH), a = n * per, b = a + per, final = n === count - 1, Y = function (d) { return y0 + (Math.min(Math.max(d, a), b) - a) * k; }, fb = yb + (final ? need : 0); pages.push(g); heads(g, n + 1);
      var stops = bottom != null ? bottom > a + 1e-9 && bottom <= b + 1e-9 : final, end = Y(bottom != null ? bottom : total);
      // title and heading boxes
      rows.forEach(function (r, i) { var q = L, u = (R - L) / 4, t = M + HD + i * FH; r.forEach(function (f) { g.rect(q, t, u * f[2], FH, null, '#000', 0.5); g.text(fit(f[0], uk ? 5.5 : 5.8, u * f[2] - 5), q + 3, t + (uk ? 6.2 : 7), uk ? 5.5 : 5.8, { c: '#444' }); f[3].l.forEach(function (s, j) { g.text(s, q + 3, f[3].l.length > 1 ? t + (uk ? 11.8 : 13) + j * (uk ? 5.9 : 6.3) : t + (uk ? 15.4 : 17), f[3].z); }); q += u * f[2]; }); });
      // column headings
      g.rect(L, top, R - L, HH, '#eeeeee', '#000', 0.6);
      cols.forEach(function (c, i) {
        if (c.g) { if (!i || cols[i - 1].g !== c.g) { var span = cols.filter(function (q) { return q.g === c.g; }).reduce(function (s, q) { return s + q.w; }, 0); g.text(fit(c.g, 6.4, span - 4, true), c.x + span / 2, top + 9, 6.4, { bold: true, mid: true }); g.line(c.x, top + 13, c.x + span, top + 13, 0.4); } }
        var t = wrap(c.t, 6.3, c.w - 3, true).slice(0, 4), base = c.g ? top + 13 : top, hh = c.g ? HH - 13 : HH, scale = c.k === 'plot' || c.k === 'curve' || c.bar; if (scale) hh -= 8;
        if (c.up) g.text(fit(c.t, 6.3, hh - 4, true), c.x + c.w / 2 + 2.2, base + hh - 3, 6.3, { bold: true, up: true });
        else { var pitch = Math.min(7, (hh - 1) / t.length), hs = Math.min(6.3, pitch * 0.94); t.forEach(function (s, j) { g.text(s, c.x + c.w / 2, base + hh / 2 + hs * 0.35 + (j - (t.length - 1) / 2) * pitch, hs, { bold: true, mid: true }); }); }
        if (c.k === 'plot') [20, 40, 60, 80].forEach(function (v) { g.text(String(v), c.x + c.w * v / 100, top + HH - 2.5, 5.4, { mid: true }); });
        if (c.k === 'curve' || c.bar) { g.text('0', c.x + 2, top + HH - 2.5, 5.4); g.text(c.bar ? '100' : show(c.max), c.x + c.w - 2, top + HH - 2.5, 5.4, { right: true }); }
        if (i) g.line(c.x, c.g && cols[i - 1].g === c.g ? top + 13 : top, c.x, fb, 0.5);
      });
      g.rect(L, y0, R - L, fb - y0, null, '#000', 0.8);

      // layers and their words
      var here = h.layers.filter(function (l) { return l.top < b - 1e-9 && l.base > a + 1e-9 || (l.top === l.base && l.top >= a && l.top < b); }), big = 8, blocks, floor = fb - (stops && !deeper ? 3.6 + el.length * (ew + 1) : 1), tags = {}, short = {}, rise = function (l) { return (z - fall(l.base)).toFixed(unit === 'ft' ? 1 : 2); };
      // a boundary whose number does not fit beside its neighbour is written into the words of its layer
      if (col('base') || col('level')) { here.forEach(function (l, i) { if (l.base > b + 1e-9 || l.open) return; var up = Y(l.top); here.forEach(function (q, j) { if (j !== i && q.base < l.base - 1e-9) up = Math.max(up, Y(q.base)); if (j !== i && q.top < l.base - 1e-9) up = Math.max(up, Y(q.top)); }); var room = Y(l.base) - up, one = pair && room >= 6.8 && room < 13.6 ? show(l.base, two) + ' / ' + rise(l) : ''; if (one && width(one, 5) <= col('level').w - 4) short[i] = one; else if (room < (pair ? 13.6 : 6.8)) tags[i] = { say: '[' + show(l.top, two) + ' to ' + show(l.base, two) + ' ' + unit + ']', all: room < 6.8 }; }); }
      for (; big >= 5; big -= 0.5) {
        blocks = here.map(function (l, i) {
          var on2 = l.top < a - 1e-9, body = clean(l.text).trim() || (l._k && !SYM[clean(l.sym).trim().toUpperCase()] ? symbolName(l._k) : '') || symbolName(l._k) || clean(l.sym).trim(), f = clean(l.strat).trim(), thin = Cc && l._c && (Y(l.base) - Y(l.top)) <= 7 && !/\*$/.test(l._c) && body.toUpperCase().indexOf(l._c.toUpperCase()) < 0 ? l._c + ': ' : '';
          if (f && body.toLowerCase().indexOf(f.toLowerCase()) < 0) body += (body ? ' ' : '') + '(' + f + ')'; if (l.open) body += (body ? ' ' : '') + '[bottom not given]'; if (tags[i]) body += (body ? ' ' : '') + tags[i].say;
          var w = wrap(on2 ? headOf(body) + ' (continued)' : thin + body, big, D.w - 12); h.remarks.forEach(function (q) { if (some(q.text) && q.depth != null && q.depth >= Math.max(l.top, a) - 1e-9 && (q.depth < Math.min(l.base, b) - 1e-9 || Math.abs(q.depth - l.base) < 1e-9 && q.depth <= b + 1e-9 && !(here[i + 1] && Math.abs(here[i + 1].top - q.depth) < 1e-9))) w = w.concat(wrap('At ' + show(q.depth, two) + (q.to != null ? ' to ' + show(q.to, two) : '') + ' ' + unit + ': ' + clean(q.text).trim(), big, D.w - 12)); });
          return { l: l, w: w, h: w.length * big * 1.17 + 3.5, want: Y(l.top), more: on2 };
        });
        if (spread(blocks, y0, floor)) break;
      }
      small = Math.min(small, big); if (big < 5) { big = 5; dropped++; var space = floor - y0, all5 = blocks.reduce(function (s, q) { return s + q.h; }, 0); blocks.forEach(function (q) { var m = Math.max(1, Math.floor(q.w.length * space / all5 * 0.92)); if (m < q.w.length) { q.w = q.w.slice(0, m); q.w[m - 1] = fit(q.w[m - 1] + ' \u2026', big, D.w - 12); } q.h = q.w.length * big * 1.17 + 1; }); spread(blocks, y0, floor); }
      var from = uk ? col('base').x : G.x;
      blocks.forEach(function (q, i) {
        var l = q.l, t = Y(l.top), u = Y(l.base); var hue = l._k ? '' : clean(l.code || l.sym || headOf(l.text)).trim(); if (l._k) { used.soils[l._k] = 1; var oc = clean(l.code || l.sym).trim(); used.own[l._k + '|' + (oc && oc.length < 10 ? oc : /^[A-Z]{2}(-[A-Z]{2})?$/.test(l._k) ? l._k : '')] = 1; } else if (hue) used.plain[hue] = l.code || l.sym ? headOf(l.text) : '';
        pattern(g, l._k, G.x, t, G.w, u - t, o.colour, hue);
        var line = function (depth, soft, last) {
          var yy = Y(depth), next = blocks[i + 1], ty = last ? yy : next ? next.at : yy, dash = soft ? [3, 2] : null, bend = D.x + 7;
          g.line(from, yy, D.x, yy, 0.6, '#000', dash);
          if (!last && Math.abs(ty - yy) > 0.6) { g.line(D.x, yy, bend, ty, 0.5, '#000', dash); g.line(bend, ty, D.x + D.w, ty, 0.5, '#000', dash); } else if (!last || blocks[i].at + blocks[i].h <= yy + 1) g.line(D.x, yy, D.x + D.w, yy, 0.6, '#000', dash);
        };
        var nx = blocks[i + 1], gap = nx && nx.l.top > l.base + 1e-6 && nx.l.top >= a, close = bottom != null && Math.abs(l.base - bottom) < 1e-9;                    // nothing recorded between the two: both edges are drawn
        if (!l.open && !close && (l.base < b - 1e-9 || Math.abs(l.base - total) < 1e-9 && l.base <= b)) line(l.base, l.soft, i === blocks.length - 1 || gap); else if (close && nx) line(l.base, false, gap);
        if (gap) line(nx.l.top, false, false);
        q.w.forEach(function (s, j) { g.text(s, D.x + 9, q.at + big * 0.98 + j * big * 1.17, big, { bold: false }); });
        if (Cc && l._c) { var ch = u - t, fs = shrink(l._c, 7, Cc.w - 5, 4.8), cl = width(l._c, fs, true) <= Cc.w - 2 ? [l._c] : wrap(l._c, 5.6, Cc.w - 3, true).slice(0, 3); if (cl.length > 1) fs = 5.6; if (ch > 7) cl.forEach(function (s, j) { g.text(s, Cc.x + Cc.w / 2, (t + u) / 2 + 2.5 + (j - (cl.length - 1) / 2) * (fs + 0.6), fs, { mid: true, bold: true }); }); }
      });
      // depth and level of each boundary
      ['base', 'level'].forEach(function (key) { var c = col(key); if (!c) return; here.forEach(function (l, i) { if (l.base > b + 1e-9 || l.open) return; var yy = Y(l.base); if (!uk) g.line(c.x, yy, c.x + c.w, yy, 0.3, '#777'); if (tags[i] && tags[i].all) return; if (short[i]) { g.text(short[i], c.x + c.w - 3, yy - 2, shrink(short[i], 6.6, c.w - 4, 5), { right: true }); return; } if (pair && !tags[i]) g.text(show(l.base, two), c.x + c.w - 3, yy - 9, 6.6, { right: true }); g.text(key === 'base' ? show(l.base, two) : rise(l), c.x + c.w - 3, yy - 2, 6.6, { right: true, c: pair ? '#555' : '#000' }); }); });
      // depth scale
      var Sc = col('scale'), majors = Object.keys(TICK).map(Number).sort(function (p, q) { return p - q; }), big5 = majors.filter(function (s) { return s * k >= 24; })[0] || per, easy = { 0.2: 1, 0.5: 1, 2: 5, 20: 50 }[big5]; if (easy && easy * k <= 145 && easy <= per / 2) big5 = easy; var sub = big5 === 1 && k >= 45 ? 0.1 : TICK[big5] || big5 / 5; while (sub * k < 2.6 && sub < big5) sub = sub * (big5 / sub > 5 ? 2 : 5); if (big5 / sub % 1 > 1e-6) sub = big5 / 2; var steps = Math.round(big5 / sub), tick = [];
      for (var m = Math.ceil(a / sub - 1e-9); m * sub <= Math.min(b, total) + 1e-9; m++) { var dep = m * sub, main = m % steps === 0, yy = Y(dep); tick.push(Sc.x + Sc.w, yy, Sc.x + Sc.w - (main ? 8 : steps > 5 && m % (steps / 2) === 0 ? 6 : 3.5), yy); var last5 = stops && Math.abs(yy - end) <= 5; if (main && yy - y0 > 4 && (fb - yy > 3 || last5) && (!last5 || dep <= (bottom == null ? total : bottom) + 1e-9)) g.text(show(+dep.toFixed(3), uk && big5 < 5 ? 2 : null), Sc.x + Sc.w - (uk ? 9 : 10), last5 ? Math.min(yy + (uk ? 2.3 : 2.6), end - 2) : yy + (uk ? 2.3 : 2.6), uk ? 6 : 7.4, { right: true, bold: true }); }
      g.segs(tick, 0.5);

      // samples: the box at its true depth, the words beside it, moved a little when two would cover each other
      var sam = h.samples.filter(function (s) { return s.top >= a - 1e-9 && s.top < b - 1e-9 || final && Math.abs(s.top - b) < 1e-9 || s.top < a && s.base > a + 1e-9; }), slots = sam.filter(function (s) { return s.top >= a - 1e-9; }).map(function (s) {
        var t = Y(s.top), u = Y(s.base != null ? s.base : s.top), cell = cellsOf(s);
        var high = Math.max.apply(null, [1].concat(cell.map(function (q) { return q.p.l.length; }))), hh = high > 1 ? high * 6.4 + 1.4 : 7.4; return { s: s, cell: cell, want: uk ? t : Math.max(y0, (t + u) / 2 - hh / 2), h: hh };
      });
      var tall = slots.reduce(function (s, q) { return s + q.h; }, 0); if (tall > fb - y0) { slots.forEach(function (q) { q.h = 7.4; q.cell.forEach(function (x) { if (x.p.l.length > 1) { var one = fit(x.v, 5.4, x.c.w - 3); if (one !== clean(x.v).replace(/\n/g, ' ')) crowded++; x.p = { z: 5.4, l: [one] }; } }); }); if (slots.length * 7.4 > fb - y0) { var keep = Math.floor((fb - y0) / 7.4), step = slots.length / keep; lost += slots.length - keep; slots = slots.filter(function (_, i) { return Math.floor(i / step) !== Math.floor((i - 1) / step); }); } }
      var above = slots.filter(function (q) { return bottom == null || q.s.top < bottom - 1e-9; }), roomy = above.reduce(function (s, q) { return s + q.h; }, 0); if (stops && bottom != null && roomy <= end - y0 - 1) { spread(above, y0 + 0.5, end - 0.6); spread(slots.filter(function (q) { return above.indexOf(q) < 0; }), end + 0.6, fb); } else spread(slots, y0 + 0.5, fb);
      sam.forEach(function (s) { var t = Math.max(Y(s.top), y0 + 0.8), u = Y(s.base != null ? s.base : s.top), box = col('sbox'); used.samplers[s._b.kind] = 1; if (box) drawSampler(g, s._b.kind, box.x + 3, t, box.w - 6, u - t); });
      if (strip) cols.forEach(function (c) { if (c.k !== 'rec') return; sam.forEach(function (s) { var v = s[c.key], num1 = typeof v === 'number' ? v : NaN; if (!some(v)) return; var t = Y(s.top), u = Y(s.base != null ? s.base : s.top); if (c.bar && !isNaN(num1) && u - t > 0.5) { g.rect(c.x, t, Math.max(0.4, Math.min(Math.max(num1, 0), 100) / 100 * c.w), u - t, c.key === 'rqd' ? (o.colour ? '#b9cfdd' : '#c4c4c4') : o.colour ? '#d9e4dc' : '#e4e4e4', o.colour ? '#6d7f8a' : '#666', 0.3); } }); });
      slots.forEach(function (q) { q.cell.forEach(function (x) { x.p.l.forEach(function (s, j) { g.text(s, x.c.x + x.c.w / 2, q.at + 6 + j * 6.4 + (x.p.l.length < 2 ? (q.h - 7.4) / 2 : 0), x.p.z, { mid: true }); }); }); });
      // N values and moisture against depth
      var P = col('plot'); if (P) {
        [20, 40, 60, 80].forEach(function (v) { g.line(P.x + P.w * v / 100, y0, P.x + P.w * v / 100, yb, 0.3, '#999', [1.5, 1.5]); });
        var X = function (v) { return P.x + Math.min(Math.max(v, 0), 100) / 100 * P.w; }, pts = [], mid = function (s) { return Math.max(y0 + 2.8, Y(((s.top || 0) + (s.base != null ? s.base : s.top)) / 2)); }, get = function (s, re) { var kk = Object.keys(s.tests || {}).filter(function (q) { return re.test(q); })[0], v = kk ? parseFloat(s.tests[kk]) : NaN; return isNaN(v) ? null : v; };
        g.clip(P.x, y0, P.w, yb - y0);
        sam.forEach(function (s) { var yy = mid(s), pl = get(s, /^PL$/i), ll = get(s, /^LL$/i), mc = get(s, /^(MC|WC)$/i); if (pl != null && ll != null) { g.segs([X(pl), yy, X(ll), yy, X(pl), yy - 2, X(pl), yy + 2, X(ll), yy - 2, X(ll), yy + 2], 0.7, '#444'); used.limits = true; } if (mc != null) { g.ring(X(mc), yy, 1.7, 1.7, '#000'); used.limits = true; } });
        // a limit without a partner, or a word such as NP, is written at its depth when it has no column of its own
        sam.forEach(function (s) { var w = [], both = get(s, /^PL$/i) != null && get(s, /^LL$/i) != null, mc = get(s, /^(MC|WC)$/i); ['LL', 'PL'].forEach(function (k) { var v = (s.tests || {})[k]; if (on('test:' + k) || v == null || v === '' || both) return; var t = get(s, new RegExp('^' + k + '$')) == null ? String(v) : k + ' ' + v; if (w.indexOf(t) < 0) w.push(t); }); if (!w.length) return; w = w.join(' '); var lx = Math.min((mc != null ? X(mc) : P.x) + 3.6, P.x + P.w - width(w, 5) - 8), ly = mid(s); g.rect(lx - 0.6, ly - 2.6, width(w, 5) + 1.2, 5.2, '#fff'); g.text(w, lx, ly + 1.8, 5); });
        // a refusal stands at the right edge, never at 50: it is harder than every number on the graph
        sam.forEach(function (s) { if (!s._b.plot || s._b.n == null) return; pts.push([s._b.over ? P.x + P.w - 4 : X(s._b.n), mid(s), s._b.over]); }); if (pts.length > 1) g.poly(pts.reduce(function (p, q) { return p.concat(q[0], q[1]); }, []), null, '#000', 0.6, true);
        pts.forEach(function (q) { used.plot = true; if (q[2]) { used.over = true; g.poly([q[0] - 2, q[1] - 2.6, q[0] - 2, q[1] + 2.6, q[0] + 3, q[1]], '#000'); } else g.poly([q[0] - 2.4, q[1] + 2, q[0] + 2.4, q[1] + 2, q[0], q[1] - 2.6], '#000'); }); g.end();
      }
      // grades as bars, single readings such as a cone test as a line
      cols.forEach(function (c) {
        if (c.k !== 'curve') return; var pts2 = [], lastD = null, stepD = null, W = function (q) { return c.x + Math.max(q, 0) / c.max * (c.w - 2); }; g.clip(c.x, y0, c.w, yb - y0);
        h.values.forEach(function (v) {
          var q = +v.v[c.key]; if (!some(v.v[c.key]) || isNaN(q)) return; if (v.point) { if (v.top < a - per * 0.02 || v.top > b + per * 0.02) return; var gap2 = lastD != null ? v.top - lastD : 0; if (lastD != null && (gap2 < -1e-9 || stepD != null && gap2 > stepD * 6 && gap2 > per * 0.01)) { if (pts2.length > 2) g.poly(pts2, null, o.colour ? '#1f5a43' : '#000', 0.7, true); pts2 = []; } else if (gap2 > 0) stepD = stepD == null ? gap2 : Math.min(Math.max(stepD * 0.9 + gap2 * 0.1, 1e-6), Math.max(stepD, gap2)); lastD = v.top; pts2.push(W(q), y0 + (v.top - a) * k); return; }
          if (v.top >= b || v.base <= a) return; var t = Y(v.top), u = Y(v.base); g.rect(c.x, t, Math.max(0.3, W(q) - c.x), Math.max(0.4, u - t), o.colour ? '#4d7f68' : '#777', u - t > 6 ? '#fff' : null, 0.2);
        }); if (pts2.length > 2) g.poly(pts2, null, o.colour ? '#1f5a43' : '#000', 0.7, true); g.end();
      });
      // water: two marks close to each other carry their numbers at the side, so that no triangle covers a number
      var wc = col('water') || G, marks = h.water.filter(function (w) { return w.depth != null && w.depth >= 0 && w.depth >= a - 1e-9 && (w.depth < b - 1e-9 || final && w.depth <= b + 1e-9); }).sort(function (p, q) { return p.depth - q.depth; }), low = -99;
      marks.forEach(function (w, i) {
        var yy = Y(w.depth), near = !!col('water') && (i > 0 && yy - Y(marks[i - 1].depth) < 18 || i + 1 < marks.length && Y(marks[i + 1].depth) - yy < 18), xx = near ? wc.x + 5.5 : wc.x + wc.w / 2, state = waterState(w);
        used.water[state] = 1; waterMark(g, state, xx, yy, o.colour); if (!col('water')) return; var wd = show(w.depth, two);
        if (near) { low = Math.max(yy - 1.4, low + 6.4); g.text(wd, xx + 5.5, low, shrink(wd, 5.8, wc.w - 11, 4.4), { c: blue }); } else { low = yy + 10; if (low > fb - 1) low = yy - 9; g.text(wd, xx, low, 6.2, { mid: true, c: blue }); }
      });
      // well or backfill: the fillings first, the pipe on top of them
      var WL = col('well'); if (WL) h.well.map(function (w) { return { w: w, k: wellKind(w) }; }).sort(function (p, q) { return /pipe|screen/.test(p.k) - /pipe|screen/.test(q.k); }).forEach(function (q) { var w = q.w; if (w.top == null || w.base == null || w.top >= b || w.base <= a) return; used.well[q.k] = 1; drawWell(g, q.k, WL.x + 4, Y(w.top), WL.w - 8, Y(w.base) - Y(w.top)); });
      // the end of the hole: the line goes around the words of the last layer
      if (stops) {
        var ours = blocks.filter(function (q) { return bottom == null || q.l.top < bottom - 1e-9; }), lastB = ours[ours.length - 1], tb = lastB && ours.length === blocks.length ? Math.max(end, lastB.at + lastB.h - 1) : end;
        if (bottom != null) { g.line(L, end, D.x, end, 1.1); if (tb - end > 0.6) { g.line(D.x, end, D.x + 7, tb, 1.1); g.line(D.x + 7, tb, D.x + D.w, tb, 1.1); } else g.line(D.x, end, D.x + D.w, end, 1.1); if (D.x + D.w < R - 0.5) g.line(D.x + D.w, end, R, end, 1.1); }
        if (!deeper) el.forEach(function (s, j) { g.text(s, D.x + 9, tb + 2 + (j + 1) * (ew + 1), ew, { bold: true }); });
      }
      // foot
      var fy = fb + 9; para.forEach(function (q) { q.l.forEach(function (s) { g.text(s, L + 2, fy, 7); fy += 8.4; }); }); wrap(small6, 5.8, R - L - 4).slice(0, 2).forEach(function (s) { g.text(s, L + 2, fy, 5.8, { c: '#444' }); fy += 6.8; }); tail(g);
    }
    for (var sp = 0; sp < spills; sp++) { var gs = new Page(PW, PH), sy = M + 58; pages.push(gs); heads(gs, count + sp + 1); gs.line(L, M + 34, R, M + 34, 0.8); spill.slice(sp * perSpill, (sp + 1) * perSpill).forEach(function (q) { gs.text(q[0], L + 4, sy, 8.6); sy += 11.2; }); tail(gs); }
    if (spills) hints.push('Long notes stand on a page of their own after the log.');
    if (dropped) notes.push('Some descriptions are too long for their page and were cut. Choose less depth per page to see all of the text.');
    if (crowded) notes.push('The samples stand close together, so ' + (crowded > 1 ? crowded + ' of their texts were' : 'one of their texts was') + ' cut. Choose less depth per page to see all of it.'); Object.keys(chopped).forEach(function (w) { notes.push(w + ' is too long for the page and was cut.'); });
    if (lost) notes.push(lost + (lost > 1 ? ' sample rows do' : ' sample row does') + ' not fit at this scale. Choose less depth per page to see ' + (lost > 1 ? 'them all.' : 'it.'));
    var deepW = bottom == null ? [] : h.water.filter(function (w) { return w.depth > bottom + 1e-9; }); if (deepW.length) notes.push('Water at ' + deepW.map(function (w) { return show(w.depth); }).join(', ') + ' ' + unit + ' is below the end of the hole, so it stands only in the words under the log.');
    if (o.key) pages = pages.concat(keyPages([used], o));
    return { pages: pages, notes: notes, hints: hints, perPage: per, count: count, total: total, columns: offer, small: small, short: !!(dropped || lost), used: used, scale: S1, starred: star };
  }
  // What a British log prints beside a sample: N=12 (1,2/3,3,3,3), 8,10/50 for 215mm, 28 blows, TCR 95 %, SCR 80 %, RQD 62 %.
  function ukResult(s, B, unit) {
    var u = unit && unit !== '%' ? ' ' + unit : ' %', pc = function (v, w) { return typeof v === 'number' ? show(v) + w : show(v); }, core = B.kind === 'core' || some(s.scr) || some(s.rqd), out = [];
    if (B.text || B.N) out.push(B.over && B.text && !B.given ? B.text : B.n != null && /^\d+$/.test(B.N) ? 'N=' + B.N + (B.text && B.text !== B.N && !/^\(?N\s*=/.test(B.text) ? ' (' + B.text + ')' : '') : B.N && B.text && B.N !== B.text ? B.N + ' (' + B.text + ')' : B.text || B.N);
    if (some(s.rec)) out.push((core ? 'TCR ' : 'Rec. ') + pc(s.rec, u)); if (some(s.scr)) out.push('SCR ' + pc(s.scr, ' %')); if (some(s.rqd)) out.push('RQD ' + pc(s.rqd, ' %')); return out.join(', ') || clean(s.result).trim();
  }
  // One key for everything that was drawn, on one log or on many.
  function keyPages(all, o) {
    var size = PAPER[o.paper] || PAPER.letter, PW = size[0], PH = size[1], M = 34, L = M, R = PW - M, out = [], g, ky, cx, uk = o.style === 'uk', sum = function (k) { var u = {}; all.forEach(function (q) { Object.keys(q[k] || {}).forEach(function (x) { u[x] = 1; }); }); return Object.keys(u); }, any = function (k) { return all.some(function (q) { return q[k]; }); };
    var sheet = function () { g = new Page(PW, PH); out.push(g); g.text('Key to symbols', L, M + 17, 17, { bold: true }); if (o.credit) g.text('Drawn with the free log tool at geomindai.com', R, PH - M + 4, 5.8, { right: true, c: '#666' }); ky = M + 44; cx = L; }, next = function (hh) { if (ky + hh > PH - M - 24) { if (cx > L) sheet(); else { ky = M + 44; cx = L + 274; } } }, say = function (s, dy) { wrap(s, 8, 210).slice(0, 2).forEach(function (t, i) { g.text(t, cx + 52, ky + dy + i * 9, 8); }); };
    sheet(); sum('soils').sort(function (a, b) { return symbolName(a) < symbolName(b) ? -1 : 1; }).forEach(function (s) { next(30); pattern(g, s, cx, ky, 44, 22, o.colour); g.rect(cx, ky, 44, 22, null, '#000', 0.6); var mine = sum('own').filter(function (x) { return x.indexOf(s + '|') === 0 && x.length > s.length + 1; }).map(function (x) { return x.slice(s.length + 1); }).filter(function (x) { return x.toUpperCase() !== symbolName(s).toUpperCase(); }), code = !uk && mine.length ? mine.slice(0, 5).join(', ') : ''; if (code) g.text(fit(code, 8, 210, true), cx + 52, ky + 9, 8, { bold: true }); say(uk && s === 'FILL' ? 'Made ground' : symbolName(s), code ? 19 : 14); ky += 30; });
    var bare = {}; all.forEach(function (q) { Object.keys(q.plain || {}).forEach(function (x) { bare[x] = bare[x] || q.plain[x]; }); }); Object.keys(bare).sort().forEach(function (s) { next(30); pattern(g, null, cx, ky, 44, 22, o.colour, s); g.rect(cx, ky, 44, 22, null, '#000', 0.6); if (bare[s]) { g.text(fit(s, 8, 210, true), cx + 52, ky + 9, 8, { bold: true }); say(bare[s], 19); } else say(s, 14); ky += 30; });
    sum('samplers').forEach(function (s) { next(30); drawSampler(g, s, cx + 17, ky, 10, 22); say(SAMPLERS[s], 14); ky += 30; });
    if (any('plot')) { next(26); g.poly([cx + 19.6, ky + 13, cx + 24.4, ky + 13, cx + 22, ky + 8.4], '#000'); say('Blow count, N value', 14); ky += 26; } if (any('over')) { next(26); g.poly([cx + 20, ky + 8.4, cx + 20, ky + 13.6, cx + 25, ky + 11], '#000'); say('Refusal, drawn at the right edge of the graph', 14); ky += 26; }
    if (any('limits')) { next(26); g.segs([cx + 8, ky + 10, cx + 36, ky + 10, cx + 8, ky + 7, cx + 8, ky + 13, cx + 36, ky + 7, cx + 36, ky + 13], 0.7); g.ring(cx + 20, ky + 10, 1.8, 1.8, '#000'); say('Plastic limit, moisture content, liquid limit (%)', 13); ky += 26; }
    [['during', uk ? 'Water strike, or level while drilling' : 'Water level while drilling'], ['end', 'Water level at the end of drilling'], ['later', 'Water level later'], ['unknown', 'Water level, time not given']].forEach(function (q) { if (sum('water').indexOf(q[0]) < 0) return; next(26); waterMark(g, q[0], cx + 22, ky + 13, o.colour); say(q[1], 13); ky += 26; });
    Object.keys(WELL).forEach(function (k) { if (sum('well').indexOf(k) < 0) return; next(30); drawWell(g, k, cx + 11, ky, 22, 22); say(WELL[k], 14); ky += 30; });
    return out;
  }

  var api = { layout: layout, keyFor: keyFor, svg: svg, pdf: pdf, content: content, wrap: wrap, width: width, symbolFor: symbolFor, symbolName: symbolName, quoted: quoted, legend: legend, family: family, sampler: sampler, nValue: nValue, blowsOf: blowsOf, kindOf: kindOf, waterWords: waterWords, wellKind: wellKind, keyPages: keyPages, SYM: SYM, pattern: pattern, Page: Page, SAMPLERS: SAMPLERS, tint: tint };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.BoreholeLog = api;
})(typeof window !== 'undefined' ? window : globalThis);
