/* GeoMind AI: SEG-Y viewer. Reads headers and traces from the file on the visitor's own disk, piece by piece. Nothing is sent. */
(function (root) {
  'use strict';
  // EBCDIC (code page 037) for bytes 64 to 255. Lower bytes are control codes and become a space.
  var EBC = '  \xe2\xe4\xe0\xe1\xe3\xe5\xe7\xf1\xa2.<(+|&\xe9\xea\xeb\xe8\xed\xee\xef\xec\xdf!$*);\xac-/\xc2\xc4\xc0\xc1\xc3\xc5\xc7\xd1|,%_>?\xf8\xc9\xca\xcb\xc8\xcd\xce\xcf\xcc`:#@\'="\xd8abcdefghi\xab\xbb\xf0\xfd\xfe\xb1\xb0jklmnopqr\xaa\xba\xe6\xb8\xc6\xa4\xb5~stuvwxyz\xa1\xbf\xd0\xdd\xde\xae^\xa3\xa5\xb7\xa9\xa7\xb6\xbc\xbd\xbe[]\xaf\xa8\xb4\xd7{ABCDEFGHI\xad\xf4\xf6\xf2\xf3\xf5}JKLMNOPQR\xb9\xfb\xfc\xf9\xfa\xff\\\xf7STUVWXYZ\xb2\xd4\xd6\xd2\xd3\xd50123456789\xb3\xdb\xdc\xd9\xda\x9f';
  var FMT = { 1: [4, '4-byte IBM floating point'], 2: [4, '4-byte integer'], 3: [2, '2-byte integer'], 4: [4, '4-byte fixed point with gain (obsolete)'], 5: [4, '4-byte IEEE floating point'], 6: [8, '8-byte IEEE floating point'], 7: [3, '3-byte integer'], 8: [1, '1-byte integer'], 9: [8, '8-byte integer'], 10: [4, '4-byte unsigned integer'], 11: [2, '2-byte unsigned integer'], 12: [8, '8-byte unsigned integer'], 15: [3, '3-byte unsigned integer'], 16: [1, '1-byte unsigned integer'] };
  // Binary file header: first byte in the file, bytes used, name. u: unsigned.
  var BIN = [[3201, 4, 'Job identification number'], [3205, 4, 'Line number'], [3209, 4, 'Reel number'], [3213, 2, 'Data traces per ensemble'], [3215, 2, 'Auxiliary traces per ensemble'], [3217, 2, 'Sample interval (microseconds for time data)', 'u'], [3219, 2, 'Sample interval of the field recording', 'u'], [3221, 2, 'Samples per trace', 'u'], [3223, 2, 'Samples per trace in the field recording', 'u'], [3225, 2, 'Data sample format code'], [3227, 2, 'Ensemble fold'], [3229, 2, 'Trace sorting code'], [3231, 2, 'Vertical sum code'], [3233, 2, 'Sweep frequency at start (Hz)'], [3235, 2, 'Sweep frequency at end (Hz)'], [3237, 2, 'Sweep length (ms)'], [3239, 2, 'Sweep type code'], [3241, 2, 'Trace number of sweep channel'], [3243, 2, 'Sweep taper length at start (ms)'], [3245, 2, 'Sweep taper length at end (ms)'], [3247, 2, 'Taper type'], [3249, 2, 'Correlated data traces'], [3251, 2, 'Binary gain recovered'], [3253, 2, 'Amplitude recovery method'], [3255, 2, 'Measurement system (1 metres, 2 feet)'], [3257, 2, 'Impulse signal polarity'], [3259, 2, 'Vibratory polarity code'], [3503, 2, 'Fixed length trace flag'], [3505, 2, 'Number of extended text headers']];
  var TR = [[1, 4, 'Trace number in line'], [5, 4, 'Trace number in file'], [9, 4, 'Field record number'], [13, 4, 'Trace number in field record'], [17, 4, 'Energy source point number'], [21, 4, 'Ensemble (CDP) number'], [25, 4, 'Trace number in ensemble'], [29, 2, 'Trace identification code'], [31, 2, 'Vertically summed traces'], [33, 2, 'Horizontally stacked traces'], [35, 2, 'Data use'], [37, 4, 'Source to receiver distance'], [41, 4, 'Receiver group elevation'], [45, 4, 'Surface elevation at source'], [49, 4, 'Source depth'], [53, 4, 'Datum elevation at receiver'], [57, 4, 'Datum elevation at source'], [61, 4, 'Water depth at source'], [65, 4, 'Water depth at receiver'], [69, 2, 'Scalar for elevations and depths'], [71, 2, 'Scalar for coordinates'], [73, 4, 'Source X'], [77, 4, 'Source Y'], [81, 4, 'Receiver group X'], [85, 4, 'Receiver group Y'], [89, 2, 'Coordinate units'], [91, 2, 'Weathering velocity'], [93, 2, 'Subweathering velocity'], [95, 2, 'Uphole time at source (ms)'], [97, 2, 'Uphole time at group (ms)'], [99, 2, 'Source static correction (ms)'], [101, 2, 'Group static correction (ms)'], [103, 2, 'Total static applied (ms)'], [105, 2, 'Lag time A (ms)'], [107, 2, 'Lag time B (ms)'], [109, 2, 'Delay recording time (ms)'], [111, 2, 'Mute time start (ms)'], [113, 2, 'Mute time end (ms)'], [115, 2, 'Samples in this trace', 'u'], [117, 2, 'Sample interval of this trace', 'u'], [119, 2, 'Gain type'], [121, 2, 'Instrument gain constant (dB)'], [123, 2, 'Instrument early gain (dB)'], [125, 2, 'Correlated'], [127, 2, 'Sweep frequency at start (Hz)'], [129, 2, 'Sweep frequency at end (Hz)'], [131, 2, 'Sweep length (ms)'], [133, 2, 'Sweep type'], [135, 2, 'Sweep taper at start (ms)'], [137, 2, 'Sweep taper at end (ms)'], [139, 2, 'Taper type'], [141, 2, 'Alias filter frequency (Hz)'], [143, 2, 'Alias filter slope (dB/octave)'], [145, 2, 'Notch filter frequency (Hz)'], [147, 2, 'Notch filter slope (dB/octave)'], [149, 2, 'Low-cut frequency (Hz)'], [151, 2, 'High-cut frequency (Hz)'], [153, 2, 'Low-cut slope (dB/octave)'], [155, 2, 'High-cut slope (dB/octave)'], [157, 2, 'Year'], [159, 2, 'Day of year'], [161, 2, 'Hour'], [163, 2, 'Minute'], [165, 2, 'Second'], [167, 2, 'Time basis code'], [169, 2, 'Trace weighting factor'], [171, 2, 'Group number of roll switch'], [173, 2, 'Group number of first trace'], [175, 2, 'Group number of last trace'], [177, 2, 'Gap size'], [179, 2, 'Over travel'], [181, 4, 'Ensemble (CDP) X'], [185, 4, 'Ensemble (CDP) Y'], [189, 4, 'In-line number'], [193, 4, 'Cross-line number'], [197, 4, 'Shotpoint number'], [201, 2, 'Scalar for shotpoint number'], [203, 2, 'Trace value unit code'], [215, 2, 'Scalar for times']];

  function view(u8) { return new DataView(u8.buffer, u8.byteOffset, u8.byteLength); }
  function int(dv, at, n, little, u) { return n === 2 ? (u ? dv.getUint16(at, little) : dv.getInt16(at, little)) : (u ? dv.getUint32(at, little) : dv.getInt32(at, little)); }
  function fields(u8, list, first, little) { var dv = view(u8), o = {}; list.forEach(function (f) { o[f[0]] = int(dv, f[0] - first, f[1], little, f[3]); }); return o; }
  function scale(v, s) { return s > 0 ? v * s : s < 0 ? v / -s : v; }

  // Text header: EBCDIC or ASCII, whichever gives more readable characters.
  function text(u8) {
    var e = '', a = '', i, c, score = function (t) { return (t.match(/[A-Za-z0-9 ]/g) || []).length; };
    for (i = 0; i < u8.length; i++) { c = u8[i]; e += c < 64 ? (c === 0x25 || c === 0x15 ? '\n' : ' ') : EBC[c - 64]; a += c === 10 ? '\n' : c < 32 || c > 126 ? (c === 0 || c === 13 || c === 9 ? ' ' : '\u00b7') : String.fromCharCode(c); }
    var ebc = score(e) >= score(a), t = ebc ? e : a, lines = []; if (t.indexOf('\n') >= 0) lines = t.split('\n'); else for (i = 0; i < t.length; i += 80) lines.push(t.slice(i, i + 80));
    lines = lines.map(function (l) { return l.replace(/\s+$/, ''); }); while (lines.length && !lines[lines.length - 1]) lines.pop();
    return { code: ebc ? 'EBCDIC' : 'ASCII', lines: lines, empty: !lines.some(function (l) { return l.replace(/^C\s*\d+/, '').trim(); }) };
  }

  // True when 98% of the bytes are printable in one of the two codes. Used for old files that have extra text headers and no revision number.
  function wordy(u8) { var e = 0, a = 0; u8.forEach(function (c) { if (c >= 64 && c < 255) e++; if ((c >= 32 && c < 127) || c === 10 || c === 13) a++; }); return Math.max(e, a) >= 0.98 * u8.length; }

  // Samples of one trace as numbers.
  function decode(u8, n, fmt, little) {
    var dv = view(u8), o = new Float64Array(n), i, w, b;
    for (i = 0; i < n; i++) switch (fmt) {
      case 1: w = dv.getUint32(i * 4, little); o[i] = (w & 0xffffff) ? (w >>> 31 ? -1 : 1) * (w & 0xffffff) * Math.pow(16, ((w >>> 24) & 127) - 70) : 0; break;   // 0.QQQQQQ x 16^(C-64), and 2^24 = 16^6
      case 2: o[i] = dv.getInt32(i * 4, little); break; case 3: o[i] = dv.getInt16(i * 2, little); break; case 5: o[i] = dv.getFloat32(i * 4, little); break; case 6: o[i] = dv.getFloat64(i * 8, little); break;
      case 7: case 15: b = i * 3; w = little ? u8[b] | u8[b + 1] << 8 | u8[b + 2] << 16 : u8[b] << 16 | u8[b + 1] << 8 | u8[b + 2]; o[i] = fmt === 7 && w & 0x800000 ? w - 0x1000000 : w; break;
      case 8: o[i] = dv.getInt8(i); break; case 16: o[i] = u8[i]; break; case 10: o[i] = dv.getUint32(i * 4, little); break; case 11: o[i] = dv.getUint16(i * 2, little); break;
      case 9: o[i] = Number(dv.getBigInt64(i * 8, little)); break; case 12: o[i] = Number(dv.getBigUint64(i * 8, little)); break; default: return null;
    }
    return o;
  }

  // Reads small pieces through one kept block, so that neighbouring headers do not cost one disk access each.
  function pieces(src, size) {
    var at = -1, buf = null; return function (from, n) {
      if (from + n > src.size) return Promise.reject(new Error('The file ends too early.'));
      if (buf && from >= at && from + n <= at + buf.length) return Promise.resolve(buf.subarray(from - at, from - at + n));
      return src.read(from, Math.min(src.size, from + Math.max(n, size))).then(function (b) { at = from; buf = b; if (b.length < n) throw new Error('The file could not be read completely.'); return b.subarray(0, n); });
    };
  }

  // src: {size, read(from, to) -> Promise<Uint8Array>}. want: {format, order} typed by the visitor, or nothing.
  async function open(src, want) {
    want = want || {}; var F = { src: src, notes: [], checks: [] }, bad = function (m) { var e = new Error(m); e.plain = true; return e; };
    if (src.size < 3840) throw bad('This file is ' + src.size + ' bytes. A SEG-Y file has at least 3,600 bytes of headers and one trace.');
    var head = await src.read(0, Math.min(src.size, 3728)), base = 0, order = null, k, bin, dv;
    var look = function (b) {   // the byte order at this start, or null
      if (head.length < b + 3600) return null; var d = view(head), key = d.getUint32(b + 3296), big = d.getInt16(b + 3224), lit = d.getInt16(b + 3224, true);
      if (key === 0x01020304) return 'big'; if (key === 0x04030201) return 'little'; if (key === 0x02010403) return 'pairs'; if (FMT[big]) return 'big'; if (FMT[lit]) return 'little'; return null;
    };
    order = look(0); if (!order && /^.{4}SY\d/.test(String.fromCharCode.apply(null, head.subarray(0, 10))) && (order = look(128))) base = 128;
    if (order === 'pairs') throw bad('The bytes of this file are swapped in pairs. This page does not read that order.');
    if (want.order) order = want.order;
    if (!order) { if (!want.format) throw bad('This does not look like a SEG-Y file: bytes 3225 and 3226 hold no sample format we know (they say ' + view(head).getInt16(3224) + '). If you are sure it is SEG-Y, choose the sample format and byte order under "Reading options".'); order = 'big'; }
    var little = order === 'little'; F.order = order; F.base = base; bin = head.subarray(base + 3200, base + 3600); dv = view(bin); F.bin = fields(bin, BIN, 3201, little); F.text = [text(head.subarray(base, base + 3200))];
    var b0 = bin[300], b1 = bin[301]; F.major = b0 === 1 || b0 === 2 ? b0 : little && b0 === 0 && (b1 === 1 || b1 === 2) ? b1 : 0; F.minor = F.major && F.major === b0 ? b1 : 0; F.odd = !F.major && (b0 || b1);
    var code = want.format || F.bin[3225]; if (!FMT[code]) throw bad('The sample format code is ' + F.bin[3225] + ', which the standard does not define. Choose the format under "Reading options".'); F.format = code; F.bytes = FMT[code][0]; F.formatName = FMT[code][1];
    var ext = F.major || (F.bin[3505] && F.bin[3505] >= -1 && F.bin[3505] <= 100 && src.size >= base + 6800 && wordy(await src.read(base + 3600, base + 6800))) ? F.bin[3505] : 0, first = base + 3600, extra = 0, tail = 0, ns = F.bin[3221], dt = F.bin[3217], i, t; if (F.major === 2) {
      var v = dv.getInt32(68, little); if (v > 0) ns = v; v = dv.getFloat64(72, little); if (v > 0 && isFinite(v)) dt = v; extra = dv.getInt16(306, little) || (F.minor ? 0 : dv.getInt32(306, little)); if (extra < 0 || extra > 100) extra = 0;   // four bytes in revision 2.0, two in 2.1
      tail = Math.max(0, dv.getInt32(328, little)) * 3200;
    }
    if (ext < 0) { for (i = 0; i < 2000; i++) { if (first + 3200 > src.size) throw bad('The extended text headers have no end mark.'); t = text(await src.read(first, first + 3200)); F.text.push(t); first += 3200; if (/\(\(\s*SEG:\s*EndText\s*\)\)/i.test(t.lines.join('').replace(/\s+/g, ' '))) break; } }
    else { if (first + ext * 3200 > src.size) { F.checks.push(['bad', 'The header promises ' + ext + ' extended text headers, more than the file holds. We ignored them.']); ext = 0; } for (i = 0; i < Math.min(ext, 50); i++) F.text.push(text(await src.read(first + i * 3200, first + (i + 1) * 3200))); first += ext * 3200; }
    if (F.major === 2) { var off = Number(dv.getBigUint64(320, little)); if (off >= base + 3600 && off < src.size) first = off; }
    if (tail > src.size - first) tail = 0; F.first = first; F.extra = extra; var end = src.size - tail, H = 240 * (1 + extra), need = first + 240; if (need > src.size) throw bad('The file has headers and no trace.');
    var h1 = fields(await src.read(first, first + 240), TR, 1, little), tn = h1[115], fixed = F.bin[3503] === 1, fit = function (n) { return n > 0 && (end - first) % (H + n * F.bytes) === 0; };
    if (!ns && !tn) throw bad('Both the file header and the first trace say 0 samples per trace, so the traces cannot be found.');
    if (!ns) { ns = tn; F.checks.push(['warn', 'The file header has no number of samples. We used the ' + tn + ' of the first trace.']); }
    else if (tn && tn !== ns && ns < 65536) { F.checks.push(['warn', 'The file header says ' + ns + ' samples per trace, the first trace says ' + tn + '.']); if (!fixed && !fit(ns) && (fit(tn) || first + H + ns * F.bytes > end)) ns = tn; }
    F.ns = ns; F.size = H + ns * F.bytes; F.count = Math.floor((end - first) / F.size); F.left = (end - first) - F.count * F.size;
    // Do all traces have the same length? Ask about 60 of them. When not, walk through the file.
    var step = Math.max(1, Math.floor(F.count / 60)), same = F.count > 0, get = pieces(src, 240); if (!fixed) for (i = 0; i < F.count && same; i += step) { t = view(await get(first + i * F.size, 240)).getUint16(114, little); if (t && t !== ns && ns < 65536) same = false; }
    if (!fixed && (!same || F.left)) {
      var w = pieces(src, 65536), at = first, list = [], lens = [], n = 0, cut = false, sane = h1[117] > 0, q; while (at + 240 <= end) { q = view(await w(at, 240)); n = q.getUint16(114, little) || ns; if (q.getUint16(116, little) !== h1[117]) sane = false; if (at + H + n * F.bytes > end) break; list.push(at); lens.push(n); at += H + n * F.bytes; if (list.length >= 500000) { cut = true; break; } }
      if (list.length && (at === end || cut || (!same && sane)) && lens.some(function (q) { return q !== ns; })) { F.offsets = list; F.lens = lens; F.count = list.length; F.left = cut ? 0 : end - at; F.ns = lens.reduce(function (a, b) { return Math.max(a, b); }, 0); F.checks.push(['warn', 'The traces do not all have the same length: ' + lens.reduce(function (a, b) { return Math.min(a, b); }, Infinity) + ' to ' + F.ns + ' samples.' + (cut ? ' Only the first 500,000 traces are listed.' : '')]); }
    }
    if (!F.count) throw bad('The first trace is cut off: it should hold ' + ns + ' samples of ' + F.bytes + ' bytes.');
    F.dt = dt || h1[117]; if (!dt && F.dt) F.checks.push(['warn', 'The file header has no sample interval. We used the one of the first trace.']);
    F.h1 = h1; await check(F, h1); return F;
  }
  function where(F, i) { return F.offsets ? F.offsets[i] : F.first + i * F.size; }
  function length(F, i) { return F.lens ? F.lens[i] : F.ns; }
  async function header(F, i, get) { return fields(await (get || function (a, n) { return F.src.read(a, a + n); })(where(F, i), 240), TR, 1, F.order === 'little'); }
  async function samples(F, i, get) { var n = length(F, i), a = where(F, i) + 240 * (1 + F.extra), len = n * F.bytes; return decode(get ? await get(a, len) : await F.src.read(a, a + len), n, F.format, F.order === 'little'); }

  // What is unusual in this file, in plain words.
  async function check(F, h1) {
    var c = F.checks, last = F.count > 1 ? await header(F, F.count - 1) : h1, xy = [[73, 77, 'source'], [81, 85, 'receiver'], [181, 185, 'CDP']], has = [];
    if (F.odd) c.push(['warn', 'The revision number in bytes 3501 and 3502 is not one we know. The file was read as revision 0.']);
    if (F.bin[3225] !== F.format) c.push(['warn', 'You chose the sample format. The file itself says code ' + F.bin[3225] + '.']);
    if (F.order === 'little') c.push(['note', 'The bytes are in little-endian order. Revisions 0 and 1 of the standard ask for big-endian, so some programs will not open this file.']);
    if (F.text[0].code === 'ASCII') c.push([F.major ? 'note' : 'warn', 'The text header is in ASCII. ' + (F.major ? 'Revision 1 and later allow that.' : 'The original 1975 standard asks for EBCDIC, so older programs may show it as unreadable signs.')]);
    if (F.text[0].empty) c.push(['warn', 'The text header is empty. Nobody can tell from this file where, when and how the data was made.']);
    if (F.left > 0) c.push(['bad', F.left.toLocaleString('en-US') + ' bytes are left after the last whole trace. The file may be cut off, or the format or the number of samples may be wrong.']);
    if (!F.dt) c.push(['bad', 'There is no sample interval in the file, so the vertical scale is in samples.']); else if (h1[117] && F.major < 2 && h1[117] !== F.dt) c.push(['warn', 'The file header says a sample interval of ' + F.dt + ', the first trace says ' + h1[117] + '.']);
    xy.forEach(function (p) { if (h1[p[0]] || h1[p[1]] || last[p[0]] || last[p[1]]) { has.push(p[2]); if (F.count > 1 && h1[p[0]] === last[p[0]] && h1[p[1]] === last[p[1]]) c.push(['warn', 'The first and the last trace have the same ' + p[2] + ' coordinates.']); } });
    if (!has.length) c.push(['warn', 'There are no coordinates in the standard places (bytes 73, 81 and 181). They may be in other bytes, in the text header or in a separate navigation file.']); else if (!h1[89]) c.push(['note', 'The file has coordinates (' + has.join(', ') + ') and does not say their unit. No SEG-Y field names the datum or the zone in revisions 0 and 1: ask for it.']);
    if (h1[71] === 0 && has.length) c.push(['note', 'The coordinate scalar is 0. The standard says to read it as 1.']); else if (has.length && [1, 10, 100, 1000, 10000].indexOf(Math.abs(h1[71])) < 0) c.push(['warn', 'The coordinate scalar is ' + h1[71] + ', which is not 1, 10, 100, 1000 or 10,000. Check the coordinates on a map.']);
    F.has = has;
    if (F.format === 1 || F.format === 5) try {   // IBM numbers are written so that the first hexadecimal digit of the fraction is never 0. In IEEE numbers it is 0 about once in 16
      var seen = 0, zero = 0, ks = [0, 0.25, 0.5, 0.75, 1].map(function (p) { return Math.floor(p * (F.count - 1)); }).filter(function (v, i, a) { return a.indexOf(v) === i; });
      for (var t = 0; t < ks.length; t++) { var n = Math.min(length(F, ks[t]), 20000), a = where(F, ks[t]) + 240 * (1 + F.extra), v = view(await F.src.read(a, a + n * 4)); for (var j = 0; j < n; j++) { var w = v.getUint32(j * 4, F.order === 'little'); if (w & 0x7fffffff) { seen++; if (!(w & 0xf00000)) zero++; } } }
      if (seen >= 500 && F.format === 1 && zero > 0.02 * seen) c.push(['bad', 'The samples do not look like IBM numbers, which is how they are read now. Choose IEEE float under "Reading options" and compare the two pictures.']);
      if (seen >= 500 && F.format === 5 && zero === 0) c.push(['warn', 'The samples may be IBM numbers, and they are read as IEEE now. If the picture looks wrong, choose IBM float under "Reading options".']);
    } catch (e) { /* a file that is cut off is reported above */ }
  }

  // A coordinate as a number people can plot. unit: 2 seconds of arc, 3 decimal degrees, 4 degrees minutes seconds.
  function coord(v, scalar, unit) { var x = scale(v, scalar), s, a, d, m; if (unit === 2) return x / 3600; if (unit === 4) { s = x < 0 ? -1 : 1; a = Math.abs(x); d = Math.floor(a / 10000 + 1e-9); m = Math.floor((a - d * 10000) / 100 + 1e-9); return s * (d + m / 60 + (a - d * 10000 - m * 100) / 3600); } return x; }

  // The picture: at most `cols` traces between from and to (counted from 0), each brought to `rows` values. The strongest sample in each cell is kept.
  async function section(F, from, to, cols, rows) {
    var n = to - from + 1, step = Math.ceil(n / cols), pick = [], i, j, ns = 0; for (i = from; i <= to; i += step) { pick.push(i); ns = Math.max(ns, length(F, i)); }
    rows = Math.min(rows, ns); var out = new Float32Array(pick.length * rows), get = pieces(F.src, step === 1 ? 4194304 : 0), weird = 0; out.fill(NaN);
    for (i = 0; i < pick.length; i++) { var s = await samples(F, pick[i], get); for (j = 0; j < s.length; j++) { var v = s[j], r = Math.floor(j * rows / ns), q = i * rows + r; if (!isFinite(v)) { weird++; continue; } if (isNaN(out[q]) || Math.abs(v) > Math.abs(out[q])) out[q] = v; } }
    return { pick: pick, step: step, rows: rows, ns: ns, data: out, weird: weird };
  }
  // The amplitude below which `share` percent of the values lie.
  function level(data, share) { var a = [], st = Math.max(1, Math.floor(data.length / 200000)), i; for (i = 0; i < data.length; i += st) if (!isNaN(data[i])) a.push(Math.abs(data[i])); a.sort(function (p, q) { return p - q; }); if (!a.length) return 0; return a[Math.min(a.length - 1, Math.max(0, Math.ceil(a.length * share / 100) - 1))] || a[a.length - 1]; }
  function balance(sec) { var d = new Float32Array(sec.data), i, j, r = sec.rows; for (i = 0; i < sec.pick.length; i++) { var s = 0, n = 0; for (j = 0; j < r; j++) if (!isNaN(d[i * r + j])) { s += d[i * r + j] * d[i * r + j]; n++; } s = n ? Math.sqrt(s / n) : 0; if (s) for (j = 0; j < r; j++) d[i * r + j] /= s; } return d; }
  function cell(c) { var t = String(c == null ? '' : c); if (typeof c !== 'number' && /^[=+\-@\t\r]/.test(t)) t = "'" + t; return /[",\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; }
  function line(r) { return r.map(cell).join(',') + '\r\n'; }

  // A small made-up line: 120 traces, 260 samples of 0.5 ms, IBM floating point, EBCDIC, big-endian, revision 1.
  function ibm(v) { if (!v) return 0; var s = v < 0 ? 0x80000000 : 0, a = Math.abs(v), e = 64; while (a >= 1) { a /= 16; e++; } while (a < 0.0625) { a *= 16; e--; } var m = Math.round(a * 16777216); if (m === 16777216) { m = 1048576; e++; } return (s + e * 16777216 + m) >>> 0; }
  function example() {
    var nt = 120, ns = 260, u = new Uint8Array(3600 + nt * (240 + ns * 4)), dv = new DataView(u.buffer), i, j, seed = 11, rnd = function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; }, T = ['MADE-UP EXAMPLE FROM GEOMINDAI.COM. IT DESCRIBES NO REAL PLACE', 'LINE EX-1, SINGLE CHANNEL PROFILE, 120 TRACES', 'SAMPLE INTERVAL 0.5 MS, 260 SAMPLES, RECORD LENGTH 130 MS', 'SOURCE X IN BYTES 73-76, SOURCE Y IN BYTES 77-80, SCALAR -10', 'COORDINATES ARE INVENTED METRES, NOT A REAL GRID'];
    for (i = 0; i < 40; i++) { var l = 'C' + (i < 9 ? ' ' : '') + (i + 1) + ' ' + (i === 39 ? 'END TEXTUAL HEADER' : T[i] || ''); while (l.length < 80) l += ' '; for (j = 0; j < 80; j++) u[i * 80 + j] = 64 + EBC.indexOf(l[j]); }
    var B = function (at, v, n) { if (n === 4) dv.setInt32(at - 1, v); else dv.setInt16(at - 1, v); }; B(3201, 1, 4); B(3205, 1, 4); B(3213, 1, 2); B(3217, 500, 2); B(3221, ns, 2); B(3225, 1, 2); B(3227, 1, 2); B(3255, 1, 2); B(3501, 256, 2); B(3503, 1, 2);
    var rick = function (t) { var a = Math.PI * 180 * t; a *= a; return (1 - 2 * a) * Math.exp(-a); };
    for (i = 0; i < nt; i++) {
      var o = 3600 + i * (240 + ns * 4), H = function (at, v, n) { if (n === 4) dv.setInt32(o + at - 1, v); else dv.setInt16(o + at - 1, v); }; H(1, i + 1, 4); H(5, i + 1, 4); H(9, 1001 + i, 4); H(13, 1, 4); H(17, 1001 + i, 4); H(29, 1, 2); H(71, -10, 2); H(73, 5000000 + i * 25, 4); H(77, 60000000 + i * 10, 4); H(89, 1, 2); H(115, ns, 2); H(117, 500, 2); H(157, 2026, 2); H(159, 100, 2); H(161, 9, 2); H(163, Math.floor(i / 60), 2); H(165, i % 60, 2);
      var bed = 0.022 + 0.004 * Math.sin(i / 19), l2 = 0.045 + 0.00012 * i, l3 = 0.083 - 0.00016 * i + (i > 74 ? 0.007 : 0), dx = (i - 38) * 0.00065, hyp = Math.sqrt(0.062 * 0.062 + dx * dx * 4);
      for (j = 0; j < ns; j++) { var t = j * 0.0005, v = 900 * rick(t - bed) - 520 * rick(t - l2) + (t > bed ? 430 * rick(t - l3) + 330 * rick(t - hyp) * Math.exp(-Math.abs(dx) * 40) : 0) - 200 * rick(t - 2 * bed) + 60 * rnd(); dv.setUint32(o + 240 + j * 4, ibm(v)); }
    }
    return u;
  }

  var api = { open: open, header: header, samples: samples, section: section, level: level, balance: balance, coord: coord, scale: scale, decode: decode, text: text, example: example, ibm: ibm, line: line, fields: fields, TR: TR, BIN: BIN, FMT: FMT };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }

  // ------------------------------------------------------------------ page
  var box = document.getElementById('sy'); if (!box) return;
  var $ = function (id) { return document.getElementById('sy-' + id); }, F = null, S = null, turn = 0, file = null, name = '', isEx = false, cur = 0;
  function el(t, c, s) { var e = document.createElement(t); if (c) e.className = c; if (s != null) e.textContent = s; return e; }
  function n0(v) { return v.toLocaleString('en-US'); }
  function msg(t, bad) { $('msg').textContent = ''; if (t) $('msg').appendChild(el('p', bad ? 'calc__msg' : '', t)); }
  function from(f) { return { size: f.size, read: function (a, b) { return f.slice(a, b).arrayBuffer().then(function (q) { return new Uint8Array(q); }); } }; }
  function fail(e) { console.info(e && e.message); return e && e.plain ? e.message : 'This file could not be read: ' + (e && e.message ? e.message : 'unknown reason'); }
  async function load(f, nm, ex) {
    var me = ++turn; file = f; name = nm; isEx = ex; msg('Reading ' + nm + ' ...'); $('app').hidden = true; $('done').textContent = ''; F = S = null; $('next').hidden = true;
    try { var got = await open(from(f), { format: +$('fmt').value || null, order: $('ord').value || null }); if (me !== turn) return; F = got; } catch (e) { if (me === turn) { msg(fail(e), true); $('opts').open = true; } return; }
    msg(ex ? 'This is a made-up line. Choose your own file above when you are ready.' : ''); $('app').hidden = false; $('next').hidden = ex; stats(); heads(); $('from').value = 1; $('to').value = Math.min(F.count, 20000); await one(0); await draw();
  }
  function ms() { return F.dt / 1000; }
  function stats() {
    var b = $('stats'); b.textContent = ''; $('xy').value = { source: '73', receiver: '81', CDP: '181' }[F.has[0]] || '73'; [[n0(F.count), F.count === 1 ? 'trace' : 'traces'], [n0(F.ns), 'samples per trace'], [F.dt ? +ms().toPrecision(6) + ' ms' : 'none', 'sample interval'], [F.dt ? +((F.ns - 1) * ms()).toPrecision(6) + ' ms' : '-', 'trace length']].forEach(function (p) { var q = el('p'); q.appendChild(el('b', '', p[0])); q.appendChild(document.createTextNode(p[1])); b.appendChild(q); });
    $('what').textContent = name + ', ' + (F.src.size >= 1e6 ? (F.src.size / 1e6).toFixed(1) + ' MB' : n0(F.src.size) + ' bytes') + '. SEG-Y revision ' + F.major + '.' + F.minor + '. Samples: ' + F.formatName + ' (code ' + F.format + '). ' + (F.order === 'big' ? 'Big-endian' : 'Little-endian') + '. Text header: ' + F.text[0].code + '.';
    var c = $('checks'); c.textContent = ''; if (!F.checks.length) { var ok = el('li'); ok.appendChild(el('span', '', 'Good')); ok.appendChild(document.createTextNode(' Nothing unusual found in the headers. Look at the picture too: this list cannot tell if the samples make sense.')); c.appendChild(ok); } F.checks.slice().sort(function (a, b) { var r = { bad: 0, warn: 1, note: 2 }; return r[a[0]] - r[b[0]]; }).forEach(function (q) { var l = el('li'), s = el('span', q[0] === 'bad' ? 'is-bad' : '', { bad: 'Problem', warn: 'Check', note: 'Note' }[q[0]]); l.appendChild(s); l.appendChild(document.createTextNode(' ' + q[1])); c.appendChild(l); });
  }
  function table(host, list, o, all) {
    host.textContent = ''; var t = el('table', 'bv__table'), h = el('tr'), th = el('thead'), b = el('tbody'); ['Bytes', 'Field', 'Value'].forEach(function (q) { h.appendChild(el('th', '', q)); }); th.appendChild(h); t.appendChild(th); var n = 0;
    list.forEach(function (f) { if (!all && !o[f[0]]) return; n++; var r = el('tr'); r.appendChild(el('td', '', f[0] + '-' + (f[0] + f[1] - 1))); r.appendChild(el('td', '', f[2])); r.appendChild(el('td', '', String(o[f[0]]))); b.appendChild(r); }); if (!n) { var r = el('tr'), d = el('td', '', 'All fields are zero.'); d.colSpan = 3; r.appendChild(d); b.appendChild(r); } t.appendChild(b); host.appendChild(t);
  }
  function heads() { $('text').textContent = F.text.map(function (t, i) { return (i ? '\n--- Extended text header ' + i + ' ---\n' : '') + t.lines.join('\n'); }).join('\n'); table($('bin'), BIN, F.bin, $('all').checked); }
  async function one(i) {
    var me = turn; i = Math.max(0, Math.min(F.count - 1, i)); cur = i; $('tr').value = i + 1; try { var h = await header(F, i), s = F.format === 4 ? null : await samples(F, i); if (me !== turn || i !== cur) return; table($('th'), TR, h, $('all').checked);
      var lo = Infinity, hi = -Infinity, q = 0, k = 0; if (s) for (var j = 0; j < s.length; j++) if (isFinite(s[j])) { lo = Math.min(lo, s[j]); hi = Math.max(hi, s[j]); q += s[j] * s[j]; k++; } var x = h[73] || h[77] ? [73, 77, 'Source'] : h[81] || h[85] ? [81, 85, 'Receiver'] : h[181] || h[185] ? [181, 185, 'CDP'] : null;
      $('tx').textContent = 'Trace ' + n0(i + 1) + ' of ' + n0(F.count) + '.' + (k ? ' Lowest ' + +lo.toPrecision(6) + ', highest ' + +hi.toPrecision(6) + ', RMS ' + +Math.sqrt(q / k).toPrecision(6) + '.' : '') + (x ? ' ' + x[2] + ' position with the scalar applied: ' + +coord(h[x[0]], h[71], h[89]).toFixed(7) + ', ' + +coord(h[x[1]], h[71], h[89]).toFixed(7) + (h[89] === 2 || h[89] === 4 ? ' (decimal degrees)' : '') + '.' : ''); mark();
    } catch (e) { $('tx').textContent = fail(e); }
  }
  function range() { var a = parseInt($('from').value, 10), b = parseInt($('to').value, 10); if (!(a >= 1) || !(b >= a) || a > F.count) return null; return [a - 1, Math.min(b, F.count) - 1]; }
  async function draw() {
    if (!F) return; var me = turn, r = range(); S = null; $('png').disabled = $('smp').disabled = true; if (F.format === 4) { $('cap').textContent = 'Format code 4 is obsolete, and this page does not draw it. The headers below are complete.'; $('cv').hidden = true; return; } if (!r) { $('cap').textContent = 'Type a first and last trace between 1 and ' + n0(F.count) + '.'; return; }
    $('cap').textContent = 'Reading traces ...'; try { var h = await header(F, r[0]), s = await section(F, r[0], r[1], 1200, 1000); if (me !== turn) return; S = s; S.r = r; S.t0 = scale(h[109], h[215]); } catch (e) { $('cap').textContent = fail(e); return; } $('cv').hidden = false; $('png').disabled = $('smp').disabled = false; paint();
  }
  function nice(span, n) { var p = Math.pow(10, Math.floor(Math.log10(span / n))), q = span / n / p; return (q < 1.5 ? 1 : q < 3.5 ? 2 : q < 7.5 ? 5 : 10) * p; }
  function picture(cv, W, HH, dpr, paper) {
    var c = cv.getContext('2d'), L = 56, T = 30, R = 10, B = 12, w = W - L - R, h = HH - T - B, n = S.pick.length, r = S.rows, d = $('bal').checked ? balance(S) : S.data, m = level(d, +$('clip').value) || 1, col = $('pal').value, im = document.createElement('canvas'), x, i, j, v, g; cv.width = W * dpr; cv.height = HH * dpr; cv.style.height = HH + 'px'; c.scale(dpr, dpr);
    c.fillStyle = paper ? '#fff' : '#0c1214'; c.fillRect(0, 0, W, HH); im.width = n; im.height = r; x = im.getContext('2d'); g = x.createImageData(n, r); for (i = 0; i < n; i++) for (j = 0; j < r; j++) { v = d[i * r + j]; var k = (j * n + i) * 4, a = isNaN(v) ? 0 : Math.max(-1, Math.min(1, v / m)); if (isNaN(v)) { g.data[k + 3] = 0; continue; } if (col === 'grey') g.data[k] = g.data[k + 1] = g.data[k + 2] = Math.round(127.5 - 127.5 * a); else { g.data[k] = a < 0 ? Math.round(255 + 205 * a) : 255 - Math.round(60 * a); g.data[k + 1] = Math.round(255 - 215 * Math.abs(a)); g.data[k + 2] = a > 0 ? Math.round(255 - 215 * a) : 255 + Math.round(75 * a); } g.data[k + 3] = 255; }
    x.putImageData(g, 0, 0); c.imageSmoothingEnabled = n > w; c.drawImage(im, L, T, w, h); c.font = '14px Arial, sans-serif'; c.fillStyle = paper ? '#14202a' : '#cfd8dc'; c.strokeStyle = paper ? '#14202a' : '#5d6a72'; c.lineWidth = 1; c.strokeRect(L, T, w, h);
    var tot = F.dt ? S.ns * ms() : S.ns, t0 = F.dt ? S.t0 : 0, st = nice(tot, h / 60), t = Math.ceil(t0 / st - 1e-9) * st, last = -99; c.textAlign = 'right'; for (; t <= t0 + tot; t += st) { var y = T + (t - t0) / tot * h; c.beginPath(); c.moveTo(L - 5, y); c.lineTo(L, y); c.stroke(); if (y > T + 4) c.fillText(String(+t.toPrecision(6)), L - 8, y + 5); } c.fillText(F.dt ? 'ms' : 'sample', L - 8, 20);
    c.textAlign = 'center'; var sp = S.r[1] - S.r[0] + 1; st = Math.max(1, nice(sp, w / 90)); for (t = Math.ceil((S.r[0] + 1) / st) * st; t <= S.r[1] + 1; t += st) { var q = L + (t - S.r[0] - 0.5) / (S.step * n) * w; if (q > L + 18 && q < W - 24 && q - last > 50) { c.fillText(String(t), q, 20); c.beginPath(); c.moveTo(q, T - 5); c.lineTo(q, T); c.stroke(); last = q; } }
    S.box = { L: L, w: w, T: T, h: h };
  }
  function paint() {
    if (!S) return; var W = Math.max(250, $('fig').clientWidth), H = W < 520 ? 400 : 520; picture($('cv'), W, H, Math.min(2, window.devicePixelRatio || 1), false); mark();
    $('cap').textContent = 'Traces ' + n0(S.r[0] + 1) + ' to ' + n0(S.r[1] + 1) + ' from left to right' + (S.step > 1 ? ', one in every ' + S.step + ' drawn' : '') + '. ' + (S.rows < S.ns ? 'The strongest sample in each row of the picture is shown. ' : '') + ($('pal').value === 'grey' ? 'Dark is positive.' : 'Red is positive, blue is negative.') + (S.weird ? ' ' + n0(S.weird) + ' samples are not numbers and were left out: the sample format may be wrong.' : '') + ' Click a trace to read its header.';
  }
  function mark() { var m = $('mk'); if (!S || cur < S.r[0] || cur > S.r[1]) { m.hidden = true; return; } var b = S.box; m.hidden = false; m.style.left = b.L + (Math.floor((cur - S.r[0]) / S.step) + 0.5) / S.pick.length * b.w + 'px'; m.style.top = b.T + 'px'; m.style.height = b.h + 'px'; }
  function save(parts, end, type) { var a = document.createElement('a'), u = URL.createObjectURL(parts instanceof Blob ? parts : new Blob(parts, { type: type || 'text/csv' })); a.href = u; a.download = (name.replace(/\.[^.]*$/, '').replace(/[^\w-]+/g, '-') || 'segy') + end; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 5000); }
  async function each(btn, fn, max) { var old = btn.textContent, me = turn, n = Math.min(F.count, max), get = pieces(F.src, F.size > 200000 ? 240 : 1048576), out = [], s = ''; btn.disabled = true; try { for (var i = 0; i < n; i++) { s += fn(await header(F, i, get), i); if (i % 2000 === 1999) { out.push(s); s = ''; btn.textContent = Math.round(i / n * 100) + '%'; await new Promise(function (r) { setTimeout(r, 0); }); if (me !== turn) return null; } } out.push(s); $('done').textContent = F.count > max ? 'Only the first ' + n0(max) + ' of ' + n0(F.count) + ' traces were saved.' : n0(n) + ' traces saved.'; return out; } catch (e) { $('done').textContent = fail(e); return null; } finally { btn.textContent = old; btn.disabled = false; } }
  $('hcsv').addEventListener('click', async function () { var o = await each(this, function (h, i) { return line([i + 1].concat(TR.map(function (f) { return h[f[0]]; }))); }, 200000); if (o) save([line(['Trace'].concat(TR.map(function (f) { return f[2] + ' [' + f[0] + '-' + (f[0] + f[1] - 1) + ']'; })))].concat(o), '-trace-headers.csv'); });
  $('ncsv').addEventListener('click', async function () { var p = +$('xy').value, u = F.h1[89], deg = u === 2 || u === 3 || u === 4, o = await each(this, function (h, i) { var q = h[201]; return line([i + 1, h[9], [1, 10, 100, 1000, 10000].indexOf(Math.abs(q)) < 0 ? h[197] : scale(h[197], q), h[21], coord(h[p], h[71], h[89]), coord(h[p + 4], h[71], h[89])]); }, 500000); if (o) save([line(['trace', 'field_record', 'shotpoint', 'cdp', deg ? 'longitude' : 'x', deg ? 'latitude' : 'y'])].concat(o), '-track.csv'); });
  $('smp').addEventListener('click', async function () {
    if (!S) return; var a = S.r[0], n = Math.min(S.r[1] - a + 1, Math.max(1, Math.floor(1000000 / F.ns)), 1000), all = [], i, j, get = pieces(F.src, 1048576), out = [], s = ''; try { for (i = 0; i < n; i++) all.push(await samples(F, a + i, get)); } catch (e) { $('done').textContent = fail(e); return; }
    out.push(line([F.dt ? 'time_ms' : 'sample'].concat(all.map(function (_, q) { return 'trace_' + (a + q + 1); })))); for (j = 0; j < F.ns; j++) { s += line([F.dt ? +(S.t0 + j * ms()).toPrecision(9) : j + 1].concat(all.map(function (q) { return j < q.length && isFinite(q[j]) ? +q[j].toPrecision(9) : ''; }))); if (j % 500 === 499) { out.push(s); s = ''; } } out.push(s); save(out, '-samples.csv'); $('done').textContent = 'Samples of traces ' + n0(a + 1) + ' to ' + n0(a + n) + ' saved, one column for each trace.' + (n < S.r[1] - a + 1 ? ' One CSV holds up to 1,000 traces or a million values. Choose the next range for the rest.' : '');
  });
  $('tsav').addEventListener('click', function () { save([$('text').textContent.replace(/\n/g, '\r\n') + '\r\n'], '-text-header.txt', 'text/plain'); });
  $('png').addEventListener('click', function () { if (!S) return; var keep = S.box, c = document.createElement('canvas'); picture(c, 1400, 800, 1.5, true); S.box = keep; c.toBlob(function (b) { if (b) save(b, '.png'); }, 'image/png'); });
  $('cv').addEventListener('click', function (e) { if (!S) return; var b = this.getBoundingClientRect(), f = (e.clientX - b.left - S.box.L) / S.box.w; if (f < 0 || f >= 1) return; one(S.pick[Math.min(S.pick.length - 1, Math.floor(f * S.pick.length))]); });
  $('tr').addEventListener('change', function () { if (F) one((parseInt(this.value, 10) || 1) - 1); }); $('prev').addEventListener('click', function () { if (F) one(cur - 1); }); $('nxt').addEventListener('click', function () { if (F) one(cur + 1); });
  $('all').addEventListener('change', function () { if (F) { heads(); one(cur); } }); ['from', 'to'].forEach(function (k) { $(k).addEventListener('change', draw); }); ['clip', 'bal', 'pal'].forEach(function (k) { $(k).addEventListener('input', paint); });
  ['fmt', 'ord'].forEach(function (k) { $(k).addEventListener('change', function () { if (file) load(file, name, isEx); }); });
  function pick(f) { if (f) load(f, f.name, false); }
  $('input').addEventListener('change', function () { var f = this.files[0]; pick(f); this.value = ''; });
  $('drop').addEventListener('dragover', function (e) { e.preventDefault(); this.classList.add('is-over'); }); $('drop').addEventListener('dragleave', function () { this.classList.remove('is-over'); }); $('drop').addEventListener('drop', function (e) { e.preventDefault(); this.classList.remove('is-over'); pick(e.dataTransfer.files[0]); });
  function demo() { $('fmt').value = ''; $('ord').value = ''; load(new Blob([example()]), 'example-line.sgy', true); } $('example').addEventListener('click', demo);
  var lw = 0; window.addEventListener('resize', function () { var w = $('fig').clientWidth; if (w !== lw) { lw = w; paint(); } }); demo();
})(this);
