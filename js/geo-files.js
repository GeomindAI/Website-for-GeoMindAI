/* GeoMind AI: opens Access databases (gINT .gpj, .glb and .gdt, .mdb, .accdb) and writes Excel, CSV and zip files.
   Everything runs in the browser and nothing is sent. The layout of the Jet file format is described in the notes
   of the open-source mdbtools and Jackcess projects; the code here is our own. */
(function (root) {
  'use strict';

  // ------------------------------------------------------------------ small helpers
  function u16(b, o) { return b[o] | b[o + 1] << 8; }
  function u24(b, o) { return b[o] | b[o + 1] << 8 | b[o + 2] << 16; }
  function u32(b, o) { return (b[o] | b[o + 1] << 8 | b[o + 2] << 16 | b[o + 3] << 24) >>> 0; }
  function i32(b, o) { return b[o] | b[o + 1] << 8 | b[o + 2] << 16 | b[o + 3] << 24; }
  function view(b) { return new DataView(b.buffer, b.byteOffset, b.byteLength); }
  function fail(code, message) { var e = new Error(message); e.code = code; return e; }

  function rc4(key, data) {
    var s = new Uint8Array(256), out = new Uint8Array(data.length), i, j = 0, a = 0, t;
    for (i = 0; i < 256; i++) s[i] = i;
    for (i = 0; i < 256; i++) { j = (j + s[i] + key[i % key.length]) & 255; t = s[i]; s[i] = s[j]; s[j] = t; }
    for (i = 0, j = 0; i < data.length; i++) { a = (a + 1) & 255; j = (j + s[a]) & 255; t = s[a]; s[a] = s[j]; s[j] = t; out[i] = data[i] ^ s[(s[a] + s[j]) & 255]; }
    return out;
  }

  // A date as Access keeps it: days since 30 December 1899. The part after the point is the time of day, also for negative days.
  function Stamp(serial) { this.serial = serial; }
  Stamp.prototype.toString = function () {
    var day = Math.trunc(this.serial), sec = Math.round(Math.abs(this.serial - day) * 86400), two = function (n) { return ('0' + n).slice(-2); };
    if (sec === 86400) { sec = 0; day += 1; }
    var d = new Date(Date.UTC(1899, 11, 30) + day * 864e5), time = two(Math.floor(sec / 3600)) + ':' + two(Math.floor(sec / 60) % 60) + (sec % 60 ? ':' + two(sec % 60) : '');
    if (day === 0 && sec) return time;
    return ('000' + d.getUTCFullYear()).slice(-4) + '-' + two(d.getUTCMonth() + 1) + '-' + two(d.getUTCDate()) + (sec ? ' ' + time : '');
  };
  // A cell that Excel shows as a percentage: 0.95 is 95%.
  function Share(part) { this.part = part; }
  Share.prototype.toString = function () { return +(this.part * 100).toPrecision(12) + '%'; };
  function Blob0(size) { this.size = size; }
  Blob0.prototype.toString = function () { return '[picture or file, ' + (this.size < 1024 ? this.size + ' bytes' : Math.round(this.size / 1024) + ' KB') + ']'; };

  // ------------------------------------------------------------------ Access (Jet 3, Jet 4 and ACE)
  var TYPES = { 1: 'yes/no', 2: 'byte', 3: 'integer', 4: 'long', 5: 'currency', 6: 'single', 7: 'double', 8: 'date', 9: 'binary', 10: 'text', 11: 'object', 12: 'memo', 15: 'guid', 16: 'decimal', 18: 'complex', 19: 'big integer', 20: 'date' };
  var NUMBER = { 2: 1, 3: 1, 4: 1, 5: 1, 6: 1, 7: 1, 16: 1, 19: 1 };
  var CODEPAGE = { 874: 'windows-874', 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5', 1250: 'windows-1250', 1251: 'windows-1251', 1252: 'windows-1252', 1253: 'windows-1253', 1254: 'windows-1254', 1255: 'windows-1255', 1256: 'windows-1256', 1257: 'windows-1257', 1258: 'windows-1258' };

  function openAccess(buffer) {
    var bytes = new Uint8Array(buffer), magic = String.fromCharCode.apply(null, bytes.subarray(4, 19));
    if (magic !== 'Standard Jet DB' && magic !== 'Standard ACE DB') throw u32(bytes, 0) === 1 && bytes.length % 2048 === 0 ? fail('too-old', 'this looks like an Access 2.0 file, from before 1997') : fail('not-access', 'this is not an Access database');
    var version = bytes[0x14], jet3 = version === 0, SIZE = jet3 ? 2048 : 4096, pages = Math.floor(bytes.length / SIZE); if (pages < 4) throw fail('damaged', 'only the beginning of the file is there');
    var head = rc4([0xC7, 0xDA, 0x39, 0x6B], bytes.subarray(0x18, 0x18 + (jet3 ? 126 : 128))), key = head.subarray(0x26, 0x2A), coded = key.some(function (x) { return x; });
    var latin = new TextDecoder(CODEPAGE[u16(head, 0x24)] || 'windows-1252'), wide = new TextDecoder('utf-16le');

    // The database password is only a word in the header: it does not scramble the data.
    var word = head.slice(0x2A, 0x2A + (jet3 ? 20 : 40));
    if (!jet3) { var born = new Uint8Array(4); new DataView(born.buffer).setInt32(0, Math.trunc(view(head).getFloat64(0x5A, true)) | 0, true); word = word.map(function (x, i) { return x ^ born[i % 4]; }); }
    var locked = word.some(function (x) { return x; }), secret = locked ? (jet3 ? latin : wide).decode(word).replace(/\0[\s\S]*$/, '') : '';

    var kept = {}, order = [];
    function page(n) {
      if (n < 0 || n >= pages) throw fail('damaged', 'the file points to a page that is not there');
      var raw = bytes.subarray(n * SIZE, (n + 1) * SIZE);
      if (!coded || n === 0) return raw;
      if (!kept[n]) {
        kept[n] = rc4([key[0] ^ n & 255, key[1] ^ n >> 8 & 255, key[2] ^ n >> 16 & 255, key[3] ^ n >>> 24], raw);
        order.push(n); if (order.length > 4000) delete kept[order.shift()];
      }
      return kept[n];
    }

    // One row of a data page as it lies there. The place of row r ends where row r - 1 begins.
    var ROWS = jet3 ? 8 : 12;
    function slot(p, r) { return u16(p, ROWS + 2 + 2 * r); }
    function record(n, r) {
      var p = page(n); if (p[0] !== 1 || r >= u16(p, ROWS)) return null;
      var at = slot(p, r) & 0x1FFF, end = r ? slot(p, r - 1) & 0x1FFF : SIZE;
      return at < end && end <= SIZE ? p.subarray(at, end) : null;
    }

    function text(b) {
      if (jet3) return latin.decode(b);
      if (b.length < 2 || b[0] !== 0xFF || b[1] !== 0xFE) return wide.decode(b.length % 2 ? b.subarray(0, b.length - 1) : b);
      // "Compressed" text: one byte per letter, and a zero byte switches to two bytes per letter and back.
      var out = '', small = true, i = 2, chunk = [];
      while (i < b.length) {
        if (b[i] === 0) { small = !small; i++; }
        else if (small) chunk.push(b[i++]);
        else if (i + 1 < b.length) { chunk.push(b[i] | b[i + 1] << 8); i += 2; }
        else break;
        if (chunk.length > 8000) { out += String.fromCharCode.apply(null, chunk); chunk = []; }
      }
      return out + String.fromCharCode.apply(null, chunk);
    }

    // Memo and object fields hold a pointer when the value is long. `now` is the table being read, so that a text that breaks off is counted.
    var now = {};
    function long(b) {
      if (b.length < 12) return new Uint8Array(0);
      var size = u32(b, 0) & 0x3FFFFFFF, flag = b[3] & 0xC0;
      if (flag === 0x80) return b.subarray(12, 12 + size);
      var row = b[4], at = u24(b, 5), rec, parts = [], got = 0, guard = 0;
      if (flag === 0x40) { rec = at < pages ? record(at, row) : null; if (!rec) now.torn++; return rec ? rec.subarray(0, size) : new Uint8Array(0); }
      while (at && guard++ < 1e6 && got < size) { rec = at < pages ? record(at, row) : null; if (!rec || rec.length < 4) break; parts.push(rec.subarray(4)); got += rec.length - 4; row = rec[0]; at = u24(rec, 1); }
      if (got < size) now.torn++;
      var all = new Uint8Array(got), o = 0; parts.forEach(function (q) { all.set(q, o); o += q.length; });
      return all.subarray(0, size);
    }

    function value(c, b) {
      var v = view(b), i, n;
      switch (c.type) {
        case 2: return b[0];
        case 3: return v.getInt16(0, true);
        case 4: return v.getInt32(0, true);
        case 5: return Number(v.getBigInt64(0, true)) / 10000;
        case 6: return +v.getFloat32(0, true).toPrecision(7);          // 0.1 stays 0.1, as Access shows it
        case 7: return v.getFloat64(0, true);
        case 8: return new Stamp(v.getFloat64(0, true));
        case 9: return new Blob0(b.length);
        case 10: return text(b);
        case 11: return new Blob0(long(b).length);
        case 12: return text(long(b));
        case 15: n = function (o, l) { var s = ''; for (var k = 0; k < l; k++) s += ('0' + b[o + k].toString(16)).slice(-2); return s.toUpperCase(); };
          return '{' + ('0000000' + u32(b, 0).toString(16)).slice(-8).toUpperCase() + '-' + ('000' + u16(b, 4).toString(16)).slice(-4).toUpperCase() + '-' + ('000' + u16(b, 6).toString(16)).slice(-4).toUpperCase() + '-' + n(8, 2) + '-' + n(10, 6) + '}';
        case 16: n = BigInt(0); for (i = 3; i >= 0; i--) n = n << BigInt(32) | BigInt(u32(b, 1 + 4 * (3 - i))); return decimal(n, b[0] & 0x80, c.scale);
        case 19: return Number(v.getBigInt64(0, true));
        default: return b.length ? new Blob0(b.length) : null;
      }
    }
    function decimal(n, minus, scale) {
      var s = n.toString(); while (s.length <= scale) s = '0' + s;
      if (scale) s = (s.slice(0, -scale) + '.' + s.slice(-scale)).replace(/\.?0+$/, '');
      if (minus && s !== '0') s = '-' + s;
      return s.replace(/\D/g, '').length > 15 ? s : +s;
    }

    // The definition of a table. A long one runs over several pages.
    function define(n) {
      var parts = [], at = n, guard = 0, size = 0;
      while (at && guard++ < 500) { var p = page(at); if (p[0] !== 2) throw at === 2 && version > 1 ? fail('encrypted', 'the file is encrypted') : fail('damaged', 'a table definition is damaged'); p = parts.length ? p.subarray(8) : p; parts.push(p); size += p.length; at = u32(page(at), 4); }
      var d = new Uint8Array(size), o = 0; parts.forEach(function (q) { d.set(q, o); o += q.length; });
      var L = jet3 ? { rows: 12, vars: 23, cols: 25, idx: 31, map: 35, start: 43, step: 8, one: 18, num: 1, slotV: 3, show: 5, flag: 13, fix: 14, len: 16, scale: 10 } : { rows: 16, vars: 43, cols: 45, idx: 51, map: 55, start: 63, step: 12, one: 25, num: 5, slotV: 7, show: 9, flag: 15, fix: 21, len: 23, scale: 12 };
      var count = u16(d, L.cols), cols = [], q = L.start + u32(d, L.idx) * L.step, i;
      if (count > 255 || q + count * L.one > d.length) throw fail('damaged', 'a table definition is damaged');
      for (i = 0; i < count; i++, q += L.one) cols.push({ type: d[q], num: u16(d, q + L.num), slot: u16(d, q + L.slotV), show: u16(d, q + L.show), fixed: !!(d[q + L.flag] & 1), at: u16(d, q + L.fix), size: u16(d, q + L.len), scale: d[q + L.scale] });
      for (i = 0; i < count; i++) { var l = jet3 ? d[q] : u16(d, q); q += jet3 ? 1 : 2; cols[i].name = (jet3 ? latin : wide).decode(d.subarray(q, q + l)); q += l; }
      cols.sort(function (a, b) { return a.show - b.show || a.num - b.num; });
      return { page: n, rows: u32(d, L.rows), cols: cols, map: [d[L.map], u24(d, L.map + 1)], lost: 0, torn: 0 };
    }

    // The pages that hold a table's rows, from its usage map.
    function pagesOf(def) {
      var m = record(def.map[1], def.map[0]), list = [];
      var bits = function (b, from, base) { for (var i = from; i < b.length; i++) if (b[i]) for (var k = 0; k < 8; k++) if (b[i] >> k & 1) list.push(base + (i - from) * 8 + k); };
      if (m && m[0] === 0) bits(m, 5, u32(m, 1));
      else if (m && m[0] === 1) for (var i = 1; i + 3 < m.length; i += 4) { var at = u32(m, i); if (at && at < pages && page(at)[0] === 5) bits(page(at), 4, (i - 1) / 4 * (SIZE - 4) * 8); }
      else if (def.rows) def.lost++;
      return list.filter(function (n) { if (n >= pages || page(n)[0] !== 1) { def.lost++; return false; } return u32(page(n), 4) === def.page; });
    }

    function crack(def, b) {
      var wideCount = jet3 ? 1 : 2, n = jet3 ? b[0] : u16(b, 0), mask = (n + 7) >> 3, end = b.length, last = end - 1, vars = 0, offs = [], i;
      if (!n || mask + wideCount > end) return null;
      var some = def.cols.some(function (c) { return !c.fixed && c.type !== 1; });
      if (some && !jet3) {
        vars = u16(b, last - mask - 1);
        if (mask + 3 + vars * 2 + 2 > end + 1) return null;
        for (i = 0; i <= vars; i++) offs.push(u16(b, last - mask - 3 - i * 2));
      } else if (some) {
        vars = b[last - mask];
        var jumps = Math.floor((end - 1) / 256), p = last - mask - jumps - 1, used = 0;
        if (Math.floor((p - vars) / 256) < jumps) jumps--;
        for (i = 0; i <= vars; i++) { while (used < jumps && i === b[last - mask - used - 1]) used++; offs.push(b[p - i] + used * 256); }
      }
      return def.cols.map(function (c) {
        var on = c.num < n && b[end - mask + (c.num >> 3)] >> (c.num & 7) & 1, from, to;
        if (c.type === 1) return !!on;
        if (!on) return null;
        if (c.fixed) { from = wideCount + c.at; to = from + c.size; }
        else { if (c.slot >= vars) return null; from = offs[c.slot]; to = offs[c.slot + 1]; }
        if (!(from <= to && to <= end)) { def.torn++; return null; }
        try { return value(c, b.subarray(from, to)); } catch (e) { def.torn++; return null; }
      });
    }

    function rowsOf(def) {
      var out = [], moved = {}, seen = []; now = def;
      pagesOf(def).forEach(function (n) {
        var p = page(n), count = u16(p, ROWS);
        for (var r = 0; r < count; r++) {
          var s = slot(p, r); if (s & 0x8000) continue;                 // deleted
          var b = record(n, r); if (!b) continue;
          if (s & 0x4000) { if (b.length < 4) continue; var to = u24(b, 1), tr = b[0]; moved[to + ':' + tr] = 1; b = record(to, tr); if (!b) continue; seen.push(['', b]); }   // moved to another page when it grew
          else seen.push([n + ':' + r, b]);
        }
      });
      seen.forEach(function (q) { if (q[0] && moved[q[0]]) return; var row = crack(def, q[1]); if (row) out.push(row); });
      return out;
    }

    // The list of tables sits in the table MSysObjects, always on page 2.
    var cat = define(2), at = {}; cat.cols.forEach(function (c, i) { at[c.name] = i; });
    if (at.Id == null || at.Name == null || at.Type == null) throw fail('damaged', 'its list of tables cannot be read');
    // What a damaged file cannot give back is said, never passed over: the table itself knows how many rows it should have.
    var harm = function (def, got) { var m = [], miss = def.rows - got; if (miss > 0) m.push(miss.toLocaleString('en') + ' of its ' + def.rows.toLocaleString('en') + ' rows cannot be read'); else if (def.lost) m.push('a part of it is missing'); if (def.torn) m.push(def.torn.toLocaleString('en') + (def.torn === 1 ? ' value is' : ' values are') + ' damaged'); return m.join(', '); };
    var tables = [], linked = [], known = rowsOf(cat), damage = [];
    if (bytes.length % SIZE) damage.push('The file is cut short');
    if (harm(cat, known.length)) damage.push('Its list of tables is incomplete, so whole tables may be missing');
    known.forEach(function (r) {
      var name = r[at.Name], type = r[at.Type], flags = r[at.Flags] || 0;
      if (type === 4 || type === 6) linked.push(name);
      if (type !== 1 || flags & 0x80000002 || /^(MSys|~TMP|f_[0-9A-F]{32}_)/i.test(name)) return;
      var t = { name: name, hidden: !!(flags & 8), columns: [], count: 0, error: '', harm: '' }, def = null;
      try { def = define(r[at.Id] & 0xFFFFFF); t.columns = def.cols.map(function (c) { return { name: c.name, type: TYPES[c.type] || 'type ' + c.type, number: !!NUMBER[c.type], size: c.size }; }); t.count = def.rows; } catch (e) { t.error = e.message; }
      t.rows = function () { if (!t._rows) { t._rows = []; if (def) try { t._rows = rowsOf(def); t.harm = harm(def, t._rows.length); } catch (e) { t.error = e.message; } } return t._rows; };
      tables.push(t);
    });
    tables.sort(function (a, b) { return a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1; });
    return { version: jet3 ? 'Access 97' : version === 1 ? 'Access 2000 to 2003' : 'Access 2007 or later', locked: locked, opens: function (typed) { return !locked || typed === secret; }, coded: coded, tables: tables, linked: linked, damage: damage };
  }

  // ------------------------------------------------------------------ text files
  // UTF-8 or UTF-16, and the older Windows encoding.
  function decode(buffer) {
    var b = new Uint8Array(buffer), zero = 0; for (var i = 1; i < Math.min(b.length, 400); i += 2) if (!b[i]) zero++;
    if (b[0] === 0xFE && b[1] === 0xFF) return new TextDecoder('utf-16be').decode(b);
    if ((b[0] === 0xFF && b[1] === 0xFE) || zero > 100 || (b.length > 8 && b.length < 400 && zero > b.length / 4)) return new TextDecoder('utf-16le').decode(b);
    try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(b); } catch (e) { return new TextDecoder('windows-1252').decode(b); }
  }
  function parseDelimited(text, only) {
    text = text.replace(/^\uFEFF/, '');
    var head = text.slice(0, 20000).split(/\r?\n/).slice(0, 25).map(function (l) { return l.replace(/"[^"]*"/g, ''); }).filter(function (l) { return l.trim(); }), delim = only || ',', best = 0;
    if (!only) [',', ';', '\t', '|'].forEach(function (d) {              // the separator is the one that cuts most lines into the same number of parts
      var seen = {}, top = 0, parts = 1; head.forEach(function (l) { var n = l.split(d).length; if (n > 1) { seen[n] = (seen[n] || 0) + 1; if (seen[n] > top || (seen[n] === top && n > parts)) { top = seen[n]; parts = n; } } });
      var score = top / head.length * 100 + parts; if (top && score > best) { best = score; delim = d; }
    });
    var rows = [], row = [], cell = '', q = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
      else if (c === '"' && cell === '') q = true;
      else if (c === delim) { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
      else cell += c;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    rows.delim = delim; return rows;
  }

  // ------------------------------------------------------------------ Excel (.xlsx is a zip of XML files)
  function unxml(s) {
    return s.replace(/&#x([0-9a-f]+);/gi, function (_, h) { return String.fromCodePoint(parseInt(h, 16)); }).replace(/&#(\d+);/g, function (_, d) { return String.fromCodePoint(+d); })
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  }
  function attr(tag, name) { var m = new RegExp('(?:^|\\s)' + name + '\\s*=\\s*"([^"]*)"').exec(tag); return m ? unxml(m[1]) : null; }
  async function unzip(buffer, want) {
    var bytes = new Uint8Array(buffer), v = view(bytes), end = -1, out = {};
    for (var i = bytes.length - 22; i >= 0 && i > bytes.length - 66000; i--) if (v.getUint32(i, true) === 0x06054b50) { end = i; break; }
    if (end < 0) throw fail('not-zip', bytes[0] === 80 && bytes[1] === 75 ? 'its end is missing, so it was not copied or downloaded completely' : 'this is not an .xlsx or .zip file');
    var n = v.getUint16(end + 10, true), p = v.getUint32(end + 16, true), dec = new TextDecoder();
    for (var k = 0; k < n; k++) {
      if (v.getUint32(p, true) !== 0x02014b50) throw fail('damaged', 'the file is damaged');
      var method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), at = v.getUint32(p + 42, true), name = dec.decode(bytes.subarray(p + 46, p + 46 + nl));
      p += 46 + nl + xl + cl; if (!want(name)) continue;
      var start = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true), data = bytes.subarray(start, start + size);
      if (method === 8) data = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
      else if (method !== 0) throw fail('method', 'the file uses a compression method this page cannot read');
      out[name.replace(/^\//, '')] = data;
    }
    return out;
  }
  // A number in a date format is a date: "2026-05-12", not 46154. A number in a percent format is a percentage. 1 is a date, 2 a percentage.
  function dateFormats(xmlText) {
    var custom = {}, is = [], m = /<cellXfs[\s\S]*?<\/cellXfs>/.exec(xmlText);
    xmlText.replace(/<numFmt\s[^>]*>/g, function (t) { custom[attr(t, 'numFmtId')] = attr(t, 'formatCode'); return ''; });
    (m ? m[0] : '').replace(/<xf\s[^>]*>/g, function (t) { var id = +attr(t, 'numFmtId'), f = (custom[id] || '').replace(/"[^"]*"|\\.|\[[^\]]*\]/g, ''); is.push(id >= 14 && id <= 22 || id >= 45 && id <= 47 || /[ymdh]/i.test(f) && !/general/i.test(f) ? 1 : id === 9 || id === 10 || /%/.test(f) ? 2 : 0); return ''; });
    return is;
  }
  // typed: numbers, dates and percentages come as such, and cells that were joined are listed. Otherwise every cell is text.
  async function readXlsx(buffer, typed) {
    var inside = [], raw = await unzip(buffer, function (n) { inside.push(n.replace(/^\//, '')); return /^\/?xl\/(workbook\.xml|styles\.xml|sharedStrings\.xml|_rels\/workbook\.xml\.rels|worksheets\/[^/]+\.xml)$/i.test(n); }), f = {}, dec = new TextDecoder(); Object.keys(raw).forEach(function (k) { f[k] = dec.decode(raw[k]); });
    if (!f['xl/workbook.xml']) { var has = function (re) { return inside.some(function (n) { return re.test(n); }); }; throw fail('not-xlsx', has(/^xl\/workbook\.bin$/i) ? 'it is a binary Excel file (.xlsb). Open it in Excel and save it as .xlsx first' : has(/^content\.xml$/i) && has(/^mimetype$/i) ? 'it is an OpenDocument file (.ods). Open it and save it as .xlsx first' : has(/^word\//i) ? 'it is a Word document, not a table' : has(/^ppt\//i) ? 'it is a PowerPoint file, not a table' : has(/\.(gpj|gdt|glb|mdb|accdb|ags|xlsx|csv|tsv|txt)$/i) ? 'it is a zip file. Unpack it first, then open what is inside' : 'there is no workbook inside'); }
    var text = function (x) { var s = ''; x.replace(/<(?:\w+:)?rPh[\s\S]*?<\/(?:\w+:)?rPh>/g, '').replace(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g, function (_, t) { s += unxml(t); return ''; }); return s; };
    var shared = [], rel = {}, sheets = [], dates = dateFormats(f['xl/styles.xml'] || ''), old = /date1904\s*=\s*"(1|true)"/.test(f['xl/workbook.xml']) ? 1462 : 0;
    (f['xl/sharedStrings.xml'] || '').replace(/<(?:\w+:)?si(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?si>/g, function (_, x) { shared.push(text(x)); return ''; });
    (f['xl/_rels/workbook.xml.rels'] || '').replace(/<Relationship\s[^>]*>/g, function (t) { rel[attr(t, 'Id')] = attr(t, 'Target').replace(/^\/?(xl\/)?/, 'xl/'); return ''; });
    f['xl/workbook.xml'].replace(/<(?:\w+:)?sheet\s[^>]*>/g, function (t) { sheets.push({ name: attr(t, 'name'), file: rel[attr(t, 'r:id')] }); return ''; });
    return sheets.filter(function (s) { return f[s.file]; }).map(function (s) {
      var hollow = 0, rows = [], re = /<(?:\w+:)?c(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g, last = 0;
      f[s.file].replace(/<(?:\w+:)?row(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g, function (_, ra, body) {
        var r = +(attr(ra || '', 'r') || last + 1), cells = [], m, col = 0, void0 = 0; last = r; re.lastIndex = 0;
        while (body && (m = re.exec(body))) {
          var ref = attr(m[1] || '', 'r'), t = attr(m[1] || '', 't'), x = m[2] || '', val = '';
          if (ref) { col = 0; for (var i = 0; i < ref.length && ref.charCodeAt(i) > 64; i++) col = col * 26 + ref.charCodeAt(i) - 64; col--; }
          var vm = /<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/.exec(x);
          if (t === 'inlineStr') val = text(x); else if (vm) val = t === 's' ? (shared[+vm[1]] || '') : t === 'e' ? (typed ? vm[1] : '') : t === 'b' ? (vm[1] === '1' ? 'TRUE' : 'FALSE') : unxml(vm[1]);
          if (vm && (!t || t === 'n') && val !== '' && !isNaN(+val)) { var kind = dates[+attr(m[1] || '', 's')], day = +val + (old || (+val >= 1 && +val < 60 ? 1 : 0)); if (typed) val = kind === 1 ? new Stamp(day) : kind === 2 ? new Share(+val) : +val; else if (kind === 1) val = String(new Stamp(day)); }          // Excel counts a 29 February 1900 that never was
          if ((!vm || !vm[1]) && t !== 'inlineStr' && /<(?:\w+:)?f[\s\/>]/.test(x)) void0++;
          while (cells.length < col) cells.push('');
          cells[col] = val; col++;
        }
        while (rows.length < r - 1 && rows.length < 1048576) rows.push([]);
        if (void0 && cells.some(function (v) { return v !== ''; })) hollow += void0; rows[r - 1] = cells; return '';
      });
      var out = { name: s.name, rows: rows, hollow: hollow }; if (typed) { out.merged = []; f[s.file].replace(/<(?:\w+:)?mergeCell\s[^>]*>/g, function (t) { var q = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(attr(t, 'ref') || ''), n = function (l) { var k = 0; for (var i = 0; i < l.length; i++) k = k * 26 + l.charCodeAt(i) - 64; return k - 1; }; if (q) out.merged.push([+q[2] - 1, n(q[1]), +q[4] - 1, n(q[3])]); return ''; }); }
      return out;
    });
  }

  // The rules of AGS 4 that can be tested without the data dictionary. One message for a column, with the number of rows, not one for each row.
  function agsRules(groups, byName, say) {
    ['PROJ', 'TRAN', 'UNIT', 'TYPE'].forEach(function (k) { if (!byName[k]) say({ PROJ: '13', TRAN: '14', UNIT: '15', TYPE: '17' }[k], 1, 'The file has no ' + k + ' group.'); });
    ['PROJ', 'TRAN'].forEach(function (k) { if (byName[k] && byName[k].rows.length > 1) say(k === 'PROJ' ? '13' : '14', byName[k].line, 'The ' + k + ' group must hold one line of data; it holds ' + byName[k].rows.length + '.'); });
    var column = function (g, h) { var G = byName[g], c = G ? G.heads.indexOf(h) : -1, o = {}; if (c >= 0) G.rows.forEach(function (r) { o[r[c]] = 1; }); return o; }, units = column('UNIT', 'UNIT_UNIT'), types = column('TYPE', 'TYPE_TYPE'), codes = {}, A = byName.ABBR, join = '+', T = byName.TRAN;
    if (A) { var ah = A.heads.indexOf('ABBR_HDNG'), ac = A.heads.indexOf('ABBR_CODE'); A.rows.forEach(function (r) { codes[r[ah] + '|' + r[ac]] = 1; }); } if (T && T.rows[0] && T.heads.indexOf('TRAN_RCON') >= 0) join = T.rows[0][T.heads.indexOf('TRAN_RCON')] || '+';
    var needsCodes = false, told = {};
    groups.forEach(function (g) {
      if (!/^[A-Z0-9]{4}$/.test(g.name)) say('19', g.line, 'The group name "' + g.name.slice(0, 20) + '" does not have four letters.');
      g.heads.forEach(function (h, c) {
        var t = g.types[c] || '', u = g.units[c] || '', m, test = null, what = '', kind = '';
        if (h && (h.length > 9 || !/^[A-Z0-9_]+$/.test(h))) say('19', g.line, 'The heading "' + h.slice(0, 24) + '" is not made of up to nine capital letters, digits and "_".');
        if (byName.UNIT && u && !units[u] && !told['u' + u]) { told['u' + u] = 1; say('15', g.line, 'The unit "' + u + '" (' + h + ') is not listed in the UNIT group.'); }
        if (byName.TYPE && t && !types[t] && !told['t' + t]) { told['t' + t] = 1; say('17', g.line, 'The type "' + t + '" (' + h + ') is not listed in the TYPE group.'); }
        if ((m = /^(\d+)DP$/i.exec(t))) { test = new RegExp('^-?\\d+' + (+m[1] ? '\\.\\d{' + m[1] + '}' : '') + '$'); what = 'with ' + m[1] + ' decimals (type ' + t + ')'; kind = 'number'; }
        else if (/^\d+(SF|SCI)$/i.test(t) || t === 'U') { test = /^[-+]?\d*\.?\d+(e[-+]?\d+)?$/i; what = '(type ' + t + ')'; kind = 'number'; }
        else if (t === 'YN') { test = /^(Y|N|YES|NO)$/i; what = '(type YN)'; kind = 'plain Y or N'; }
        else if (t === 'DT' && u) { var shape = u.replace(/[-\/:.]/g, '\\$&').replace(/yyyy|dd|mm|hh|ss/gi, function (x) { return '\\d{' + x.length + '}'; }); test = new RegExp('^' + shape + '$', 'i'); what = 'written as ' + u; kind = 'date'; }
        else if (t === 'PA') { needsCodes = true; if (A) { var miss = {}; g.rows.forEach(function (r) { if (r[c]) r[c].split(join).forEach(function (k) { if (k && !codes[h + '|' + k]) miss[k] = 1; }); }); miss = Object.keys(miss); if (miss.length) say('16', g.line, h + ': the code' + (miss.length > 1 ? 's ' : ' ') + miss.slice(0, 5).map(function (k) { return '"' + k + '"'; }).join(', ') + (miss.length > 5 ? ' and ' + (miss.length - 5) + ' more' : '') + (miss.length > 1 ? ' are' : ' is') + ' not explained in the ABBR group.'); } }
        var wrong = function (v) { if (!test.test(v)) return true; if (kind !== 'date' || !/yyyy/i.test(u)) return false; var y = +v.substr(u.search(/yyyy/i), 4), mo = u.search(/mm/i), da = u.search(/dd/i), month = mo >= 0 ? +v.substr(mo, 2) : 1, dd = da >= 0 ? +v.substr(da, 2) : 1; return month < 1 || month > 12 || dd < 1 || dd > new Date(Date.UTC(y, month, 0)).getUTCDate(); };
        if (test) { var bad = [], at = 0; g.rows.forEach(function (r, i) { if (r[c] && wrong(r[c])) { if (!bad.length) at = g.lines[i]; bad.push(r[c]); } }); if (bad.length) say('8', at, h + ': "' + String(bad[0]).slice(0, 24) + '" is not a ' + (kind === 'date' && test.test(bad[0]) ? 'day that exists' : kind + ' ' + what) + (bad.length > 1 ? ', and ' + (bad.length - 1) + ' more like it' : '') + '.'); }
      });
    });
    if (needsCodes && !A) say('16', 1, 'The file has no ABBR group, but it uses codes that need one.');
  }

  // ------------------------------------------------------------------ AGS 3 and 4: text, one group after another
  function readAGS(text) {
    var mark = text.charCodeAt(0) === 0xFEFF; text = text.replace(/^\uFEFF/, '').replace(/\x1A\s*$/, '');
    var ends = text.split(/\r\n/).length - 1, all = text.split(/\r\n|\n|\r/), groups = [], byName = {}, g = null, issues = [], same = {}, say = function (rule, line, what) { var k = rule + what; if (same[k]) { same[k].more.push(line); return; } issues.push(same[k] = { rule: rule, line: line, what: what, more: [] }); }, padded = { n: 0, line: 0 }, spaced = { n: 0, line: 0 }, torn = '', whole = /[\r\n]\s*$/.test(text);
    var first3 = text.search(/(^|[\r\n])\s*"?\*\*\??[A-Z]/i), first4 = text.search(/(^|[\r\n])\s*"?GROUP"?\s*,/i), old = first3 >= 0 && (first4 < 0 || first3 < first4);
    if (first3 < 0 && first4 < 0) throw fail('not-ags', 'this is not an AGS file');
    var quotes = function (l) { return l.split('"').length - 1; }, cut = function (l) { return parseDelimited(l, ',')[0] || []; }, before = '', open = false;
    // Splits on "," when a quote inside a text was not doubled: 6" casing is the usual case.
    var loose = function (l) { var t = l.trim().replace(/,$/, ''); return /^"[\s\S]*"$/.test(t) ? t.slice(1, -1).split(/"\s*,\s*"/).map(function (x) { return x.replace(/""/g, '"'); }) : null; };
    var NEAT = /^"[^"]*"(?:,"[^"]*")*$/;          // nearly every line looks like this, and needs none of the checks below
    var fresh = old ? /^\s*"(\*|<(UNITS|CONT)>)/i : /^\s*"?(GROUP|HEADING|UNIT|TYPE|DATA)"?\s*,/i;
    for (var i = 0; i < all.length; i++) {
      var l = all[i], n = i + 1, want = g ? g.heads.length + (old ? 0 : 1) : 0, c = null, neat = NEAT.test(l); if (!neat && !/[^\s,"]/.test(l)) { if (/,/.test(l) && !padded.n++) padded.line = n; continue; }
      if (neat) c = l.slice(1, -1).split('","'); else if (quotes(l) % 2) {
        c = loose(l); if (c && c.length === want) say(old ? '8' : '5', n, old ? 'A quote stands inside a text. AGS 3 does not allow that. The line was read as well as possible.' : 'A quote inside a text is not written twice. The line was read as well as possible.');
        else {
          c = null; while (quotes(l) % 2 && i + 1 < all.length && i - n < 40 && !fresh.test(all[i + 1])) l += '\n' + all[++i];          // a line break inside a text
          if (l.indexOf('\n') >= 0) say(old ? '2' : '6', n, 'A text runs over more than one line.'); if (quotes(l) % 2) { if (i === all.length - 1 && !whole) torn = 'The file stops in the middle of line ' + n + ', so its end is missing'; else say(old ? '8' : '5', n, 'A quote is missing.'); l += '"'; }
        }
      } else if (old) { var o3 = /^\s*"[^"]*"\s*(,\s*"[^"]*"\s*)*,?\s*$/.test(l) || !/[^,\s]\s*"\s*[^,\s]|[^,\s]\s*""\s*[^,\s]/.test(l.trim().slice(1, -1)) ? null : loose(l); if (o3 && (!want || o3.length === want)) { c = o3; say('8', n, 'A quote stands inside a text. AGS 3 does not allow that. The line was read as well as possible.'); } }
      else if (!/^\s*("([^"]|"")*"\s*(,\s*"([^"]|"")*"\s*)*),*\s*$/.test(l)) {
        var q = loose(l); if (q && q.length === want) c = q; say('5', n, 'Not every value is between double quotes, or a quote inside a text is not written twice.');
      }
      c = c || cut(l); var key = (c[0] || '').trim(), tail = !neat && /,\s*$/.test(l);
      // a spreadsheet fills every line with empty cells up to the longest one
      if (!old && c.length > 1 && tail) { var need = key.toUpperCase() === 'GROUP' ? 2 : key.toUpperCase() === 'HEADING' ? 2 : want || 2, had = c.length; while (c.length > need && c[c.length - 1].trim() === '') c.pop(); while (c.length < want && /^(UNIT|TYPE|DATA)$/i.test(key)) c.push(''); if (c.length !== had) { if (!padded.n++) padded.line = n; } }
      if (!neat && /^\s+"|"\s+,|,\s+"/.test(l) && c.every(function (v) { return v.indexOf('\n') < 0; }) && /^\s*"[^"]*"\s*(,\s*"[^"]*"\s*)*,*\s*$/.test(l)) { if (!spaced.n++) spaced.line = n; }
      if (old) {
        if (tail && c[c.length - 1] === '') { c.pop(); if (want && c.length > want && !c[c.length - 1].trim()) { while (c.length > want && !c[c.length - 1].trim()) c.pop(); if (!padded.n++) padded.line = n; } }
        if (/^\*\*/.test(key)) { g = { name: key.replace(/^\*\*\??/, '').trim().toUpperCase(), line: n, heads: [], units: [], types: [], rows: [], lines: [] }; groups.push(g); before = 'group'; open = false; continue; }
        if (!g) { say('4', n, 'Data before the first group.'); continue; }
        if (/^\*/.test(key)) { c.forEach(function (h) { h = h.trim().replace(/^\*\??/, '').toUpperCase(); if (h) g.heads.push(h); }); before = 'heads'; continue; }
        if (/^<UNITS>$/i.test(key)) { if (before === 'units') g.units = g.units.concat(c.slice(1)); else g.units = [''].concat(c.slice(1)); before = 'units'; open = tail; continue; }
        if (before === 'units' && open && g.units.length < g.heads.length) { g.units = g.units.concat(c); open = tail; continue; }           // a long line of units goes on
        if (/^<CONT>$/i.test(key)) { var r = g.rows[g.rows.length - 1]; if (r) for (var k = 1; k < c.length; k++) if (c[k] !== '') r[k] = r[k] ? r[k] + (/\s$/.test(r[k]) || /^\s/.test(c[k]) ? '' : ' ') + c[k] : c[k]; before = 'data'; continue; }
        g.rows.push(c); g.lines.push(n); before = 'data'; if (i === all.length - 1 && !whole && c.length < g.heads.length) torn = torn || 'The file stops in the middle of line ' + n + ', so its end is missing'; if (c.length > g.heads.length) say('4', n, 'Group ' + g.name + ': ' + c.length + ' values for ' + g.heads.length + ' headings.');
      } else {
        key = key.toUpperCase();
        if (key === 'GROUP') { if (/[a-z]/.test(c[1] || '')) say('19', n, 'The group name "' + c[1].trim().slice(0, 20) + '" is not in capital letters.'); g = { name: (c[1] || '').trim().toUpperCase(), line: n, heads: [], units: [], types: [], rows: [], lines: [] }; groups.push(g); if (c.length > 2) say('4', n, 'The GROUP line holds more than one name.'); }
        else if (!g) say('4', n, 'Data before the first group.');
        else if (key === 'HEADING') g.heads = c.slice(1).map(function (h) { return h.trim().toUpperCase(); });
        else if (key === 'UNIT' || key === 'TYPE') { g[key === 'UNIT' ? 'units' : 'types'] = c.slice(1).map(function (h) { return h.trim(); }); if (c.length - 1 !== g.heads.length) say('4', n, 'Group ' + g.name + ': the ' + key + ' line has ' + (c.length - 1) + ' values for ' + g.heads.length + ' headings.'); }
        else if (key === 'DATA') { g.rows.push(c.slice(1)); g.lines.push(n); if (c.length - 1 !== g.heads.length && !torn && i === all.length - 1 && !whole && c.length - 1 < g.heads.length) torn = 'The file stops in the middle of line ' + n + ', so its end is missing'; else if (c.length - 1 !== g.heads.length && !torn) say('4', n, 'Group ' + g.name + ': ' + (c.length - 1) + ' values for ' + g.heads.length + ' headings.'); }
        else say('3', n, 'The line starts with "' + key.slice(0, 20) + '", not with GROUP, HEADING, UNIT, TYPE or DATA.');
      }
    }
    // The same group a second time, with other headings, is allowed in AGS 3 and a mistake in AGS 4. Both are put together.
    groups = groups.filter(function (q) {
      var p = byName[q.name]; if (!p) { byName[q.name] = q; return true; } if (!old) say('2', q.line, 'Group ' + q.name + ' appears twice.');
      var to = q.heads.map(function (h, i) { var at = p.heads.indexOf(h); if (at < 0) { at = p.heads.length; p.heads.push(h); p.units[at] = q.units[i] || ''; p.types[at] = q.types[i] || ''; } return at; }), id = p.heads.indexOf(old ? 'HOLE_ID' : 'LOCA_ID'), single = /^(HOLE|LOCA|PROJ)$/.test(q.name);
      q.rows.forEach(function (r, i) { var row = []; to.forEach(function (at, k) { row[at] = r[k] == null ? '' : r[k]; }); var same = single && (q.name === 'PROJ' ? p.rows[0] : p.rows.filter(function (x) { return id >= 0 && x[id] === row[id]; })[0]); if (same) row.forEach(function (v, k) { if (v && !same[k]) same[k] = v; }); else { p.rows.push(row); p.lines.push(q.lines[i]); } }); return false;
    });
    groups.forEach(function (q) {
      q.rows.forEach(function (r) { for (var k = 0; k < q.heads.length; k++) if (r[k] == null) r[k] = ''; });
      if (!q.heads.length) say('2', q.line, 'Group ' + q.name + ' has no headings.');
      if (!old && !q.units.length) say('2', q.line, 'Group ' + q.name + ' has no UNIT line.'); if (!old && !q.types.length) say('2', q.line, 'Group ' + q.name + ' has no TYPE line.');
      if (!q.rows.length) say('2', q.line, 'Group ' + q.name + ' holds no data.');
      var twice = q.heads.filter(function (h, i) { return q.heads.indexOf(h) !== i; }); if (twice.length) say('7', q.line, 'Group ' + q.name + ' uses the heading ' + twice[0] + ' twice.');
    });
    if (!old) agsRules(groups, byName, torn ? function (r, l, w) { if (!/^The file has no /.test(w)) say(r, l, w); } : say); else if (!byName.PROJ) say('13', 1, 'The file has no PROJ group.');          // the groups at the end of a cut file are missing because it was cut
    var edge = {}; groups.forEach(function (q) { q.heads.forEach(function (h, k) { if (!/_ID$|_REF$/.test(h) && !/^(ID|PA)$/.test(q.types[k] || '')) return; q.rows.forEach(function (r, i) { if (r[k] && r[k] !== r[k].trim()) { if (!edge[h]) edge[h] = { n: 0, line: q.lines[i], v: r[k] }; edge[h].n++; } }); }); });
    Object.keys(edge).forEach(function (h) { var e = edge[h]; say(old ? '' : '10c', e.line, h + ': "' + e.v.slice(0, 24) + '" has spaces at its edge' + (e.n > 1 ? ', and ' + (e.n - 1).toLocaleString('en') + ' more like it' : '') + '. Other programs may take it for another name.'); });
    if (!old && ends < all.length - 1) say('2a', 1, 'Some lines do not end with a carriage return and a line feed.'); if (!old && mark) say('1', 1, 'The file starts with a hidden mark (a byte order mark). Save it as plain text.');
    var odd = 0, oddAt = 0; for (var li = 0; li < all.length; li++) if (/[^\u0000-\u007F]/.test(all[li])) { odd++; oddAt = oddAt || li + 1; } if (odd) say('1', oddAt, 'Letters outside plain ASCII, such as "' + /[^\u0000-\u007F]/.exec(all[oddAt - 1])[0] + '", stand in ' + odd + (odd === 1 ? ' line.' : ' lines.'));
    var edition = '', tr = byName.TRAN; if (tr && tr.rows[0]) edition = tr.rows[0][tr.heads.indexOf('TRAN_AGS')] || ''; if (!edition && byName.PROJ && byName.PROJ.rows[0]) edition = byName.PROJ.rows[0][byName.PROJ.heads.indexOf('PROJ_AGS')] || '';
    if (padded.n) say('4', padded.line, 'Lines end with empty commas (' + padded.n.toLocaleString('en') + (padded.n === 1 ? ' line' : ' lines') + '). A spreadsheet does this when it saves the file. The values were read without them.'); if (spaced.n) say('6', spaced.line, 'Spaces stand between the values and the commas (' + spaced.n.toLocaleString('en') + (spaced.n === 1 ? ' line' : ' lines') + ').');
    issues.forEach(function (q) { if (q.more.length) q.what += ' The same on ' + (q.more.length === 1 ? 'line ' : 'lines ') + q.more.slice(0, 12).join(', ') + (q.more.length > 12 ? ' and ' + (q.more.length - 12).toLocaleString('en') + ' more' : '') + '.'; delete q.more; });
    issues.sort(function (a, b) { return a.line - b.line; });
    return { version: old ? 3 : 4, edition: edition, groups: groups, issues: issues, torn: torn, get: function (name) { return byName[name]; } };
  }

  // ------------------------------------------------------------------ writing
  var CRC = (function () { var t = new Uint32Array(256); for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ c >>> 1 : c >>> 1; t[n] = c >>> 0; } return t; })();
  function Pieces(list) { var enc = new TextEncoder(); this.list = list.map(function (t) { return typeof t === 'string' ? enc.encode(t) : t; }); this.length = this.list.reduce(function (s, b) { return s + b.length; }, 0); }
  function crc(all) { var c = 0xFFFFFFFF; (all instanceof Pieces ? all.list : [all]).forEach(function (b) { for (var i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ c >>> 8; }); return (c ^ 0xFFFFFFFF) >>> 0; }
  // The bytes go into the compressor piece by piece. Through a Blob, Chrome now and then loses a very large one.
  function feed(list) { var i = 0, at = 0; return new ReadableStream({ pull: function (c) { while (i < list.length && at >= list[i].length) { i++; at = 0; } if (i >= list.length) return c.close(); c.enqueue(list[i].subarray(at, at + 1048576)); at += 1048576; } }); }
  async function squeeze(b) {
    if (typeof CompressionStream === 'undefined' || b.length < 200) return null;
    try { return new Uint8Array(await new Response(feed(b instanceof Pieces ? b.list : [b]).pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()); } catch (e) { return null; }
  }
  // Now and then Chrome loses a large file between making it and saving it, and then nothing arrives. So the last byte is read first, and a lost file is made again.
  async function sound(make) {
    for (var n = 0; ; n++) {
      var b = await make(); if (!b || !b.size) return b;
      try { await b.slice(b.size - 1).arrayBuffer(); return b; } catch (e) { b = null; if (n > 3) throw new Error('the browser has no room for a file of this size. Close other tabs and try again, or save it in smaller parts'); }
      await new Promise(function (r) { setTimeout(r, 400 << n); });
    }
  }
  // files: [{ name, data }] where data is text or bytes
  async function zip(files, type) {
    var enc = new TextEncoder(), parts = [], dir = [], at = 0, now = new Date();
    var time = now.getHours() << 11 | now.getMinutes() << 5 | now.getSeconds() >> 1, day = (now.getFullYear() - 1980) << 9 | (now.getMonth() + 1) << 5 | now.getDate();
    for (var i = 0; i < files.length; i++) {
      var data = files[i].data, raw = typeof data === 'string' ? enc.encode(data) : Array.isArray(data) ? new Pieces(data) : data, small = await squeeze(raw), body = small && small.length < raw.length ? small : raw, name = enc.encode(files[i].name);
      if (raw.length > 4294967295 || at > 4294967295) throw new Error('the file would be larger than 4 GB. Save the tables as CSV one by one');
      var h = new Uint8Array(30 + name.length), v = view(h), c = new Uint8Array(46 + name.length), w = view(c), sum = crc(raw), m = body === raw ? 0 : 8;
      v.setUint32(0, 0x04034b50, true); w.setUint32(0, 0x02014b50, true); w.setUint16(4, 20, true);
      [[v, 4], [w, 6]].forEach(function (q) { var x = q[0], o = q[1]; x.setUint16(o, 20, true); x.setUint16(o + 2, 0x800, true); x.setUint16(o + 4, m, true); x.setUint16(o + 6, time, true); x.setUint16(o + 8, day, true); x.setUint32(o + 10, sum, true); x.setUint32(o + 14, body.length, true); x.setUint32(o + 18, raw.length, true); x.setUint16(o + 22, name.length, true); });
      w.setUint32(42, at, true); h.set(name, 30); c.set(name, 46);
      parts.push(h); if (body instanceof Pieces) parts = parts.concat(body.list); else parts.push(body); dir.push(c); at += h.length + body.length;
    }
    var size = dir.reduce(function (s, c) { return s + c.length; }, 0), e = new Uint8Array(22), z = view(e);
    z.setUint32(0, 0x06054b50, true); z.setUint16(8, dir.length, true); z.setUint16(10, dir.length, true); z.setUint32(12, size, true); z.setUint32(16, at, true);
    parts = parts.concat(dir, [e]); return sound(function () { return new Blob(parts, { type: type || 'application/zip' }); });
  }

  function xml(s) { return String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function letters(n) { var s = ''; n++; while (n) { s = String.fromCharCode(65 + (n - 1) % 26) + s; n = Math.floor((n - 1) / 26); } return s; }
  function sheetNames(names) {
    var used = {};
    return names.map(function (n) {
      var base = String(n).replace(/[\\\/?*\[\]:]/g, ' ').replace(/^'+|'+$/g, '').trim().slice(0, 31) || 'Sheet', out = base, k = 2;
      if (/^history$/i.test(out)) out = base = 'History table';           // Excel keeps this name for itself
      while (used[out.toLowerCase()]) { var tail = ' (' + k++ + ')'; out = base.slice(0, 31 - tail.length) + tail; }
      used[out.toLowerCase()] = 1; return out;
    });
  }
  // sheets: [{ name, head: [..], rows: [[..]] }]. Text stays text, so 12-05 does not turn into a date and nothing runs as a formula.
  // A table with more rows than Excel can hold goes on in a second sheet.
  var MOST = 1048575;
  async function workbook(sheets) {
    var split = 0; sheets = [].concat.apply([], sheets.map(function (s) { if (s.rows.length <= MOST) return [s]; var out = []; for (var i = 0; i < s.rows.length; i += MOST) out.push({ name: s.name, head: s.head, rows: s.rows.slice(i, i + MOST) }); split += out.length - 1; return out; }));
    var names = sheetNames(sheets.map(function (s) { return s.name; })), files = [], notes = [];
    var cell = function (v, r, c) {
      var ref = letters(c) + r;
      if (v == null || v === '') return '';
      if (typeof v === 'number' && isFinite(v)) return '<c r="' + ref + '"><v>' + v + '</v></c>';
      if (typeof v === 'boolean') return '<c r="' + ref + '" t="b"><v>' + (v ? 1 : 0) + '</v></c>';
      if (v instanceof Stamp && v.serial >= 61) return '<c r="' + ref + '" s="' + (v.serial % 1 ? 3 : 2) + '"><v>' + v.serial + '</v></c>';
      if (v instanceof Share) return '<c r="' + ref + '" s="' + (Math.abs(v.part * 100 - Math.round(v.part * 100)) < 1e-9 ? 4 : 5) + '"><v>' + v.part + '</v></c>';
      var s = String(v); if (s.length > 32767) { s = s.slice(0, 32767); notes.push(ref); }
      return '<c r="' + ref + '" t="inlineStr"><is><t xml:space="preserve">' + xml(s) + '</t></is></c>';
    };
    sheets.forEach(function (s, i) {
      var rows = s.rows, wide = s.head.map(function (h, c) { var w = String(h).length; for (var r = 0; r < Math.min(rows.length, 60); r++) w = Math.max(w, Math.min(60, String(rows[r][c] == null ? '' : rows[r][c]).length)); return Math.max(8, w + 2); });
      var out = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"' + (i ? '' : ' tabSelected="1"') + '><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'];
      if (wide.length) out.push('<cols>' + wide.map(function (w, c) { return '<col min="' + (c + 1) + '" max="' + (c + 1) + '" width="' + w + '" customWidth="1"/>'; }).join('') + '</cols>');
      out.push('<sheetData><row r="1">' + s.head.map(function (h, c) { return '<c r="' + letters(c) + '1" s="1" t="inlineStr"><is><t xml:space="preserve">' + xml(h) + '</t></is></c>'; }).join('') + '</row>');
      var done = [], some = 0; rows.forEach(function (r, k) { var line = '<row r="' + (k + 2) + '">'; for (var c = 0; c < r.length; c++) line += cell(r[c], k + 2, c); out.push(line + '</row>'); if (++some > 4000) { done.push(new TextEncoder().encode(out.join(''))); out = []; some = 0; } });
      out.push('</sheetData></worksheet>'); done.push(out.join(''));
      files.push({ name: 'xl/worksheets/sheet' + (i + 1) + '.xml', data: done });
    });
    var many = function (f) { return names.map(f).join(''); };
    files.unshift(
      { name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' + many(function (n, i) { return '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'; }) + '</Types>' },
      { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
      { name: 'xl/workbook.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' + many(function (n, i) { return '<sheet name="' + xml(n) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>'; }) + '</sheets></workbook>' },
      { name: 'xl/_rels/workbook.xml.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + many(function (n, i) { return '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>'; }) + '<Relationship Id="rId' + (names.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>' },
      { name: 'xl/styles.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/><numFmt numFmtId="165" formatCode="yyyy\\-mm\\-dd\\ hh:mm:ss"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE4EFE9"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="6"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="9" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="10" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>' });
    var blob = await zip(files, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    return { blob: blob, names: names, cut: notes.length, split: split };
  }

  // A text such as =HYPERLINK(...) would run as a formula when Excel opens the file. An apostrophe in front keeps it a text. "-2" and "- brown clay" stay as they are.
  var FORMULA = /^[=@\t\r]|^[+-]\S.*([A-Za-z]\(|\||![$A-Z]*\d)/;
  function csv(head, rows) {
    var q = function (v) { v = v == null ? '' : typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : typeof v === 'string' && FORMULA.test(v) ? "'" + v : String(v); return /[",\r\n]/.test(v) || /^\s|\s$/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    return '\uFEFF' + [head].concat(rows).map(function (r) { return r.map(q).join(','); }).join('\r\n') + '\r\n';
  }
  function fileNames(names, ext) {
    var used = {};
    return names.map(function (n) { var base = String(n).replace(/[\\\/:*?"<>|\u0000-\u001F]/g, '_').replace(/[. ]+$/, '') || 'table', out = base, k = 2; while (used[out.toLowerCase()]) out = base + '_' + k++; used[out.toLowerCase()] = 1; return out + ext; });
  }
  async function keep(parts, type, name) { save(await sound(function () { return new Blob(parts, { type: type }); }), name); }
  function save(blob, name) {
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 60000);
  }

  var api = { openAccess: openAccess, readAGS: readAGS, readXlsx: readXlsx, unzip: unzip, parseDelimited: parseDelimited, decode: decode, Stamp: Stamp, Share: Share, Binary: Blob0, zip: zip, workbook: workbook, csv: csv, fileNames: fileNames, sheetNames: sheetNames, save: save, keep: keep, sound: sound, rc4: rc4 };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.GeoFiles = api;
})(typeof window !== 'undefined' ? window : globalThis);
