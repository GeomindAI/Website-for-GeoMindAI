/* GeoMind AI: drill hole database checker. Reads CSV, text and Excel files in the browser; nothing is sent. */
(function (root) {
  'use strict';
  var RAD = Math.PI / 180;

  // ------------------------------------------------------------------ reading files
  function parseDelimited(text) {
    text = text.replace(/^\uFEFF/, '');
    // The separator is the one that cuts most lines into the same number of parts.
    var head = text.slice(0, 20000).split(/\r?\n/).slice(0, 25).map(function (l) { return l.replace(/"[^"]*"/g, ''); }).filter(function (l) { return l.trim(); }), delim = ',', best = 0;
    [',', ';', '\t', '|'].forEach(function (d) {
      var seen = {}, top = 0, parts = 1; head.forEach(function (l) { var n = l.split(d).length; if (n > 1) { seen[n] = (seen[n] || 0) + 1; if (seen[n] > top || (seen[n] === top && n > parts)) { top = seen[n]; parts = n; } } });
      var score = top / head.length * 100 + parts; if (top && score > best) { best = score; delim = d; }
    });
    var rows = [], row = [], cell = '', q = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c;
      } else if (c === '"' && cell === '') q = true;
      else if (c === delim) { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(cell); rows.push(row); row = []; cell = '';
      } else cell += c;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    rows.delim = delim;
    return rows;
  }
  // UTF-8 or UTF-16, and the older Windows encoding that Excel still writes for French text.
  function decode(buffer) {
    var b = new Uint8Array(buffer), zero = 0; for (var i = 1; i < Math.min(b.length, 400); i += 2) if (!b[i]) zero++;
    if (b[0] === 0xFE && b[1] === 0xFF) return new TextDecoder('utf-16be').decode(b);
    if ((b[0] === 0xFF && b[1] === 0xFE) || zero > 100 || (b.length > 8 && b.length < 400 && zero > b.length / 4)) return new TextDecoder('utf-16le').decode(b);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch (e) { return new TextDecoder('windows-1252').decode(b); }
  }

  function unxml(s) {
    return s.replace(/&#x([0-9a-f]+);/gi, function (_, h) { return String.fromCodePoint(parseInt(h, 16)); })
      .replace(/&#(\d+);/g, function (_, d) { return String.fromCodePoint(+d); })
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  }
  function attr(tag, name) { var m = new RegExp('(?:^|\\s)' + name + '\\s*=\\s*"([^"]*)"').exec(tag); return m ? unxml(m[1]) : null; }

  // A small .xlsx reader: an .xlsx file is a zip of XML files.
  async function unzip(buffer, want) {
    var v = new DataView(buffer), bytes = new Uint8Array(buffer), end = -1, out = {};
    for (var i = bytes.length - 22; i >= 0 && i > bytes.length - 66000; i--) if (v.getUint32(i, true) === 0x06054b50) { end = i; break; }
    if (end < 0) throw new Error('not an .xlsx file');
    var n = v.getUint16(end + 10, true), p = v.getUint32(end + 16, true), dec = new TextDecoder();
    for (var k = 0; k < n; k++) {
      if (v.getUint32(p, true) !== 0x02014b50) throw new Error('damaged file');
      var method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), at = v.getUint32(p + 42, true);
      var name = dec.decode(bytes.subarray(p + 46, p + 46 + nl));
      p += 46 + nl + xl + cl;
      if (!want(name)) continue;
      var start = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true), data = bytes.subarray(start, start + size);
      if (method === 8) data = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
      else if (method !== 0) throw new Error('a compression method this page cannot read');
      out[name.replace(/^\//, '')] = dec.decode(data);
    }
    return out;
  }
  async function readXlsx(buffer) {
    var f = await unzip(buffer, function (n) { return /^\/?xl\/(workbook\.xml|sharedStrings\.xml|_rels\/workbook\.xml\.rels|worksheets\/[^/]+\.xml)$/i.test(n); });
    if (!f['xl/workbook.xml']) throw new Error('no workbook inside');
    var text = function (x) { var s = ''; x.replace(/<(?:\w+:)?rPh[\s\S]*?<\/(?:\w+:)?rPh>/g, '').replace(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g, function (_, t) { s += unxml(t); return ''; }); return s; };
    var shared = [], rel = {}, sheets = [];
    (f['xl/sharedStrings.xml'] || '').replace(/<(?:\w+:)?si(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?si>/g, function (_, x) { shared.push(text(x)); return ''; });
    (f['xl/_rels/workbook.xml.rels'] || '').replace(/<Relationship\s[^>]*>/g, function (t) { rel[attr(t, 'Id')] = attr(t, 'Target').replace(/^\/?(xl\/)?/, 'xl/'); return ''; });
    f['xl/workbook.xml'].replace(/<(?:\w+:)?sheet\s[^>]*>/g, function (t) { sheets.push({ name: attr(t, 'name'), file: rel[attr(t, 'r:id')] }); return ''; });
    return sheets.filter(function (s) { return f[s.file]; }).map(function (s) {
      var rows = [], re = /<(?:\w+:)?c(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g, last = 0;
      f[s.file].replace(/<(?:\w+:)?row(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g, function (_, ra, body) {
        var r = +(attr(ra || '', 'r') || last + 1), cells = [], m, col = 0; last = r;
        re.lastIndex = 0;
        while (body && (m = re.exec(body))) {
          var ref = attr(m[1] || '', 'r'), t = attr(m[1] || '', 't'), x = m[2] || '', val = '';
          if (ref) { col = 0; for (var i = 0; i < ref.length && ref.charCodeAt(i) > 64; i++) col = col * 26 + ref.charCodeAt(i) - 64; col--; }
          var vm = /<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/.exec(x);
          if (t === 'inlineStr') val = text(x); else if (vm) val = t === 's' ? (shared[+vm[1]] || '') : t === 'e' ? '' : unxml(vm[1]);
          while (cells.length < col) cells.push('');
          cells[col] = val; col++;
        }
        while (rows.length < r - 1) rows.push([]);
        rows[r - 1] = cells;
        return '';
      });
      return { name: s.name, rows: rows };
    });
  }

  // ------------------------------------------------------------------ understanding a table
  var ROLE = {
    hole: /^((drill)?hole|dh|bh|ddh|borehole|bore|well|collar|point|location|loca)(id|name|no|num|number|nr)?$|^(no|num|numero|nom|id)?(sondage|forage|trou)(id|no|nom|num|numero)?$/,
    from: /^((depth|samp|sample|interval|geol|m)?from|from(m|ft|depth|metres|meters)|start(depth)?|top(depth)?|dem?)$/,
    to: /^((depth|samp|sample|interval|geol|m)?to|to(m|ft|depth|metres|meters)|(end|finish)(depth)?|bottom(depth)?|base|am?)$/,
    east: /^((utm|utm83|utm27|nad83|nad27|wgs84|grid|collar|mine|orig|nat|final|local)?(x|e|east|easting|est|estant)|(east|xcoord|xcollar|xutm|xnad|xwgs|utme|utmx)\w*|longitude|long|lon)$/,
    north: /^((utm|utm83|utm27|nad83|nad27|wgs84|grid|collar|mine|orig|nat|final|local)?(y|n|north|northing|nord|nordant)|(north|ycoord|ycollar|yutm|ynad|ywgs|utmn|utmy)\w*|latitude|lat)$/,
    rl: /^(altitude|(z|elev|elevation|rl)(coord|coordinate|collar|utm|masl|m)?|collar(z|rl|elev|elevation))$/,
    depth: /^((survey|measured|test|record)?depth(m|ft)?|station|depth(m|ft)?|md|at|distance|prof(ondeur)?m?)$/,
    total: /^((eoh|td|endofhole)(m|ft)?|(max|total|hole|final|end|endofhole|eoh|drilled)(depth|length)(m|ft)?|(depth|length)(m|ft|total|max|eoh)?|(longueur|prof(ondeur)?)(m|totale?|finale?|max)?)$/,
    dip: /^((survey|collar|true)?(dip|inclination|incl?|plunge)|(dip|inclination|incl?)(deg|degrees|angle|true|corr\w*)?|plongee|pendage|inclinaison)$/,
    az: /^((survey|collar|true|grid|mag|magnetic|nat|corr(ected)?)?(azimut\w*|(azi|az|azim|bearing|brg)(true|grid|nat|utm|mag|deg|degrees|tn|gn|mn|nad83|nad27|corr\w*)?))$/,
    sample: /^(samp(le)?|tag|echantillon)(id|no|num|number|name|tag|nr)?$|^(no|num|numero|id)echantillon$/,
    code: /^((prim(ary)?|maj(or)?|main)?(lith(o(logy)?)?|rock)\d?(code|type|unit|\d)?|code|geology|geolcode|unit|(alt(eration)?|min(eralization)?)(code|type|1)?|description|lithologie|roche)$/
  };
  var SAMPLE2 = /^(client|customer|field)?samp(le)?(description|desc|identification|identifier|ident|reference|ref|numbers?)$|^(client|customer|field)(samp(le)?)?(id|no|ref)$/;
  var LITH = /^((prim(ary)?|maj(or)?|main)?(lith\w*|rock\w*|geol\w*)|roche|unit|code)$/, NOT_LITH = /alter|miner|vein|struct|suscept|magsus|density|sulph|sulf/i;
  // First cell of the heading lines in laboratory files.
  var META = /^((analyte|element)(symbol|name|code)?|(analysis|analytical)?method(code|name)?|units?(symbol|ofmeasure)?|symbol|detection(limit)?|(lower|upper|min|max)?(detection|reporting)?limit|[lu]?dl|mdl|lod|lld|rdl|scheme|description)$/;
  var NOT_VALUE = /(\bkg\b|^wei-|date|weight|wt(?![ _.]*(%|pct))|recov|rqd|batch|cert|job|lab|row|index|^id$|^no$|length|interval|width|thick|year|zone|core|size|priority|hole|sample|comment|depth|density|^sg$|seq|method|detect|\bm?dl\b|\blod\b|longueur|poids|prof|largeur|echantillon|sondage|fract|joint|count|hardness)/i;
  function plain(h) { return String(h == null ? '' : h).normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
  function norm(h) { return plain(h).toLowerCase().replace(/[^a-z0-9%]/g, ''); }
  // DH-001, dh001 and DH-1 give the same key. Number groups stay apart, so A-2-66 is not A-26-6.
  function idKey(s) { return (String(s).toLowerCase().match(/[a-z]+|\d+/g) || []).map(function (q) { return q.replace(/^0+(?=\d)/, ''); }).join('-'); }

  // {n: number or null, q: '<', '>', 'text' or ''}
  function num(v, comma) {
    if (v == null) return { n: null, q: '' };
    var s = String(v).trim(); if (s === '') return { n: null, q: '' };
    var q = ''; if (/^[<>]/.test(s)) { q = s[0]; s = s.slice(1).replace(/^=/, '').trim(); }
    if (comma && /^-?\d+,\d+$/.test(s)) s = s.replace(',', '.');
    else if (/^-?[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
    return /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(s) ? { n: +s, q: q } : { n: null, q: 'text' };
  }
  function unitOf(h) {
    var s = String(h).toLowerCase();
    return /ppb/.test(s) ? 'ppb' : /ppm|g\/t|gpt|g_t|g\.t|mg\/kg|(^|[^a-z])gt([^a-z]|$)/.test(s) ? 'ppm' : /pct|%|percent/.test(s) ? '%' : /oz ?\/ ?tonne/.test(s) ? 'oz/tonne' : /oz|opt/.test(s) ? 'oz' : '';
  }
  var TO_PPM = { ppb: 0.001, ppm: 1, '%': 10000, oz: 34.2857, 'oz/tonne': 31.1035 };
  function element(h) { h = String(h == null ? '' : h).replace(/_/g, ' '); if (/^\s*(re-?assay|co-?ord|in[ _-]situ)/i.test(h)) return ''; var m = /^\s*(au|ag|cu|zn|pb|ni|co|mo|li|as|sb|fe|mn|u|w|sn|pt|pd|bi|te|ti|v|cr|s|c|p|k|al|ca|mg|na|la|ce|nd|pr|dy|tb|y|nb|ta|be|cs|rb|ba|hg|cd|ga|ge|in|re|sc|se|sr|th|tl|zr|hf|gold|silver|copper|zinc|lead|nickel|lithium)(?![a-z]|\d*o\d*(?![a-z]))/i.exec(h) || /(?:^|[^a-z])(au|ag|cu|zn|pb|ni|pt|pd|gold|silver|copper|zinc|nickel)(?![a-z])/i.exec(h); return m ? ({ gold: 'au', silver: 'ag', copper: 'cu', zinc: 'zn', lead: 'pb', nickel: 'ni', lithium: 'li' }[m[1].toLowerCase()] || m[1].toLowerCase()) : ''; }
  function oxide(h) { var m = /(?:^|[^a-z])(li2o|fe2o3|feo|u3o8|al2o3|sio2|cao|mgo|na2o|k2o|tio2|mno|p2o5|cr2o3|v2o5|nb2o5|ta2o5|wo3|sno2|zro2|moo3|bao|sro|rb2o|cs2o|treo|la2o3|ceo2|nd2o3|pr6o11|y2o3|tb4o7|dy2o3)(?![a-z0-9])/i.exec(String(h == null ? '' : h).replace(/_/g, ' ')); return m ? m[1].toLowerCase() : ''; }
  // Lithium and lithium oxide are different numbers, so they never count as the same column.
  function analyte(h) { return /(^|[^a-z])(au|ag|cu|zn|pb|ni)?[ _-]*(eq|equiv\w*|cut|capp?ed|topcut)([^a-z]|$)/i.test(h) ? '' : element(h) || oxide(h); }   // equivalents and cut grades are calculated, not assayed

  var UNIT_CELL = /^(ppm|ppb|ppt|%|pct|percent|g\/t|gpt|g\/tonne|mg\/kg|oz\/(t|st|ton|tonne)|opt|kg|m|ft)$/i;
  function makeTable(name, raw) {
    var cells = function (i) { return Array.from(raw[i] || [], function (c) { return String(c == null ? '' : c).trim(); }); };
    // The header is the first of the top 15 rows with the most column names we know.
    var at = 0, top = -1;
    for (var i = 0; i < Math.min(15, raw.length); i++) {
      var hits = 0; (raw[i] || []).forEach(function (c) { var k = norm(c); if (k && (Object.keys(ROLE).some(function (r) { return ROLE[r].test(k); }) || SAMPLE2.test(k) || analyte(c))) hits++; });
      if (hits > top) { top = hits; at = i; }
    }
    var headers = cells(at), rows = [], first = at + 1;
    // Laboratory files: a block of heading lines that start with Analyte, Method, Unit, Detection limit.
    var kind = function (i) { var f = cells(i).filter(Boolean), k = norm(f[0]); return f.length < 2 || i < 0 ? '' : /unit/.test(k) && META.test(k) ? 'unit' : /analyte|element|symbol/.test(k) && META.test(k) ? 'name' : /limit|detection|dl$|lod|lld/.test(k) && META.test(k) ? 'limit' : META.test(k) ? 'other' : (ROLE.sample.test(k) || SAMPLE2.test(k)) && !f.some(function (c) { return num(c).n != null; }) ? 'sample' : ''; };
    var lo = at, hi = at, block = []; while (lo > 0 && kind(lo - 1)) lo--; while (hi + 1 < raw.length && kind(hi + 1)) hi++;
    for (var b = lo; b <= hi; b++) block.push({ k: kind(b), c: cells(b) });
    if (block.some(function (q) { return q.k && q.k !== 'sample'; }) && block.every(function (q) { return q.k && !q.c.some(function (c) { return ROLE.hole.test(norm(c)); }); })) {
      var wide = block.reduce(function (m, q) { return Math.max(m, q.c.length); }, 0), id = block[0].c.findIndex(Boolean), usable = block.filter(function (q) { return q.k !== 'limit'; });
      headers = []; first = hi + 1;
      for (var w = 0; w < wide; w++) {
        var col = usable.map(function (q) { return { k: q.k, v: q.c[w] || '' }; }), pick = function (f) { var m = col.filter(function (q) { return q.v && f(q); })[0]; return m ? m.v : ''; };
        var unit = pick(function (q) { return UNIT_CELL.test(q.v); }), nm = pick(function (q) { return q.k === 'name' && !UNIT_CELL.test(q.v); }) || pick(function (q) { return analyte(q.v) === q.v.toLowerCase(); }) || pick(function (q) { return analyte(q.v); }) || pick(function (q) { return q.k === 'sample'; });
        headers.push(w === id ? 'Sample ID' : (nm + (unit && !unitOf(nm) ? ' ' + unit : '')).trim());
      }
    }
    // Other files split the heading too: the name on one line, the unit on the next.
    for (var last = first + 3; first < last && raw[first]; first++) {
      var line = cells(first), full = line.filter(Boolean);
      if (!full.length || (full.length < 2 && !UNIT_CELL.test(full[0])) || full.some(function (c) { return num(c).n != null; }) || !full.some(function (c) { return UNIT_CELL.test(c) || element(c) === c.toLowerCase(); })) break;
      line.forEach(function (c, k) { if (c && UNIT_CELL.test(c)) headers[k] = (headers[k] || '') + ' ' + c; else if (c && element(c) && !element(headers[k] || '')) headers[k] = c + ' ' + (headers[k] || ''); });
    }
    for (var j = first; j < raw.length; j++) if (raw[j] && raw[j].some(function (c) { return String(c).trim() !== ''; })) rows.push({ line: j + 1, c: raw[j] });
    var t = { name: name, headers: headers, rows: rows, col: {}, values: [], comma: false, note: '' }, used = {}, N = headers.map(norm);
    // Is the comma a decimal sign? "0,523", "12,5" and "500000,523" say yes. "1,500" alone does not say.
    var sampleRows = rows.slice(0, 400), dc = 0, dp = 0, open = 0;
    sampleRows.forEach(function (r) { r.c.forEach(function (c) { c = String(c == null ? '' : c).trim(); if (/^-?\d+,\d{1,2}$|^-?\d+,\d{4,}$|^-?0\d*,\d+$|^-?\d{4,},\d+$/.test(c)) dc++; else if (/^-?\d{1,3},\d{3}$/.test(c)) open++; else if (/^-?\d+\.\d+$/.test(c)) dp++; }); });
    t.comma = dc > dp || (dp === 0 && (dc > 0 || (open > 0 && raw.delim === ';')));
    if (open && !t.comma && !dp) t.note = 'Numbers such as 1,500 were read as 1500. If the comma is a decimal sign, save the file with points.';
    var idx = function (re, re2) { for (var k = 0; k < N.length; k++) if (!used[k] && re.test(N[k]) && (!re2 || re2.test(N[k]))) return k; return -1; };
    var set = function (role, k) { if (k >= 0) { used[k] = 1; t.col[role] = k; } return k >= 0; }, take = function (role) { return set(role, idx(ROLE[role])); };
    take('hole');
    // A collar table can hold "End depth", or start and end dates. Those are not From and To.
    var metres = function (k) { var ok = 0, all = 0; if (k < 0) return false; sampleRows.forEach(function (r) { var v = num(r.c[k], t.comma); if (v.n != null || v.q) { all++; if (v.n != null && v.n < 20000) ok++; } }); return !all || ok / all > 0.5; };
    var fk = idx(ROLE.from), tk = idx(ROLE.to), xy = idx(ROLE.east) >= 0 && idx(ROLE.north) >= 0;
    if (!xy || (metres(fk) && metres(tk))) { set('from', fk); set('to', tk); }
    take('sample') || set('sample', idx(SAMPLE2)); take('dip');
    var az = []; N.forEach(function (h, k) { if (!used[k] && ROLE.az.test(h)) az.push([/true|grid|nat|utm|corr|tn$|gn$|nad/.test(h) ? 0 : /mag|mn$/.test(h) ? 2 : 1, k]); });
    az.sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; }); if (az.length) { set('az', az[0][1]); if (az[0][0] === 2) t.note = 'The azimuths in this table are magnetic. Check that this is what you want.'; }
    take('east'); take('north'); take('rl');
    var c = t.col, has = function (r) { return c[r] != null; }, graded = false;
    if (has('from') && has('to')) {
      set('code', idx(ROLE.code, LITH)) || take('code');
      t.values = valueColumns(t, used); graded = t.values.some(function (k) { return analyte(headers[k]); });
      if (graded) t.values = t.values.filter(function (k) { return analyte(headers[k]) || unitOf(headers[k]); });
      t.type = graded || (has('sample') && !has('code')) ? 'assay' : 'log';
      if (/intercept|signif|highlight/i.test(name) || (rows.length < 300 && rows.filter(function (r) { return r.c.some(function (v) { return /^incl(uding)?\.?$/i.test(String(v == null ? '' : v).trim()); }); }).length >= Math.max(1, rows.length * 0.05))) { t.type = 'skip'; t.note = 'This looks like a table of reported intercepts, so it is left out.'; }
    }
    else if (has('east') && has('north') && has('hole')) { take('total'); t.type = 'collar'; }
    else if (has('hole') && (has('dip') || has('az'))) {
      take('depth'); t.type = 'survey';
      var words = 0; sampleRows.forEach(function (r) { if (r.c.some(function (v) { return /\b(joint|vein|veinlet|fault|foliation|bedding|contact|fracture|shear|cleavage|jnt|vn|flt|fol)\b/i.test(String(v == null ? '' : v)); })) words++; });
      // Neighbouring readings that point in quite different directions are joints or veins, not a drill hole.
      var turns = [], prev = {}; rows.forEach(function (r) { var id = String(r.c[c.hole]), a = { dip: num(r.c[c.dip], t.comma).n, az: num(r.c[c.az], t.comma).n }; if (a.dip == null || a.az == null) return; if (prev[id]) turns.push(bendAngle(prev[id], a)); prev[id] = a; });
      if ((turns.length >= 5 && median(turns) > 15) || N.some(function (h) { return /^(alpha|beta|strike|dipdir\w*|struct\w*|vein\w*|joint\w*|fract\w*|foliation)/.test(h); }) || (words > 2 && words / sampleRows.length > 0.2)) { t.type = 'skip'; t.note = 'This looks like structure readings, not downhole surveys, so it is left out.'; }
    }
    else if (has('sample')) { t.values = valueColumns(t, used); t.type = t.values.length ? 'cert' : 'skip'; }
    else t.type = 'skip';
    if (t.type === 'survey' && c.depth == null) t.type = 'skip';
    return t;
  }
  function valueColumns(t, used) {
    var out = [];
    t.headers.forEach(function (h, k) {
      if (used[k] || !h || NOT_VALUE.test(plain(h))) return;
      var n = 0, full = 0; t.rows.slice(0, 2000).forEach(function (r) { var v = num(r.c[k], t.comma); if (v.n != null || v.q) { full++; if (v.n != null) n++; } });
      if (full && n / full > 0.5) out.push(k);
    });
    return out;
  }

  // ------------------------------------------------------------------ checks
  var CHECKS = {
    dupHole: ['high', 'Collars', 'Hole ID used more than once', 'Keep one row per hole. If both rows are real holes, give one of them its own ID.'],
    noXY: ['high', 'Collars', 'Missing or zero coordinates', 'Find the collar survey file and fill in the position.'],
    noDepth: ['med', 'Collars', 'Missing total depth', 'Enter the end-of-hole depth from the driller\'s log.'],
    farAway: ['high', 'Collars', 'Hole far from all the others', 'Look for a typing error, a wrong UTM zone or datum, or swapped columns.'],
    swapped: ['high', 'Collars', 'East and north look swapped', 'Swap the two values back, then check the hole on a map.'],
    samePlace: ['low', 'Collars', 'Two holes at the same spot', 'Fine for a wedge, a re-drill or a fan of holes. If not, one row was copied.'],
    oddRL: ['med', 'Collars', 'Elevation far from the others', 'Compare it with a terrain model.'],
    idVariant: ['high', 'All tables', 'Same hole written in different ways', 'Choose one spelling. Until then these rows do not join.'],
    noHole: ['high', 'All tables', 'Row with no hole ID', 'Fill in the hole ID. Merged cells in Excel leave every row but the first one empty.'],
    orphan: ['high', 'All tables', 'Rows for a hole that has no collar', 'Add the collar or correct the hole ID. These rows cannot be placed.'],
    noSurvey: ['med', 'Surveys', 'Hole with no downhole survey', 'Ask the driller or the survey company for the file. Until then the hole is only assumed to be straight.'],
    dipRange: ['high', 'Surveys', 'Dip outside -90 to 90, or missing', 'Go back to the survey tool\'s own file.'],
    azRange: ['high', 'Surveys', 'Azimuth outside 0 to 360, or missing', 'Go back to the survey tool\'s own file.'],
    svNoDepth: ['high', 'Surveys', 'Survey with no depth', 'Go back to the survey tool\'s own file.'],
    dipSign: ['high', 'Surveys', 'Dip sign differs from the rest of the hole', 'Use one rule for the whole table. Down is usually negative.'],
    dipUp: ['med', 'Surveys', 'Holes with the opposite dip sign', 'Right for a hole drilled upward from underground. If it was not, change the sign.'],
    svDeep: ['high', 'Surveys', 'Survey deeper than the hole', 'Correct the depth, or the total depth in the collar table.'],
    svDup: ['med', 'Surveys', 'Two surveys at the same depth', 'Keep the better one and mark the other as not used.'],
    bend: ['high', 'Surveys', 'Bend that a drill hole rarely makes', 'Usually one bad reading, often a magnetic one near steel or magnetic rock. Compare with the readings above and below.'],
    svShort: ['low', 'Surveys', 'Lower part of the hole has no survey', 'Ask if a deeper reading exists.'],
    svFlat: ['med', 'Surveys', 'Every survey in the hole is identical', 'These may be the planned values, not measured ones.'],
    noInterval: ['high', 'Intervals', 'From or To is missing', 'Go back to the log or the sample sheet.'],
    control: ['low', 'Intervals', 'Sample with no From and To', 'Fine for a standard, blank or duplicate. Make sure a column says so.'],
    backwards: ['high', 'Intervals', 'From is not smaller than To', 'Go back to the log or the sample sheet.'],
    negDepth: ['high', 'Intervals', 'Negative depth', 'Go back to the original record. It may stand for "not known".'],
    sameInterval: ['med', 'Intervals', 'Same interval sampled twice', 'Fine for a core duplicate: say so in a sample type column. If not, the same metres count twice.'],
    overlap: ['high', 'Intervals', 'Overlapping intervals', 'The same metres count twice. Correct From and To, or store re-assays in their own columns.'],
    ivDeep: ['high', 'Intervals', 'Interval deeper than the hole', 'Correct the interval, or the total depth in the collar table.'],
    feet: ['high', 'Intervals', 'Depths look like feet, not metres', 'Compare with the original log before you convert.'],
    gapLog: ['med', 'Intervals', 'Gap in the log', 'Log the missing part, or enter it as lost core or not logged.'],
    logEnds: ['low', 'Intervals', 'Log does not cover the whole hole', 'Give overburden, casing and lost core their own rows, so nobody has to guess.'],
    gapAssay: ['low', 'Intervals', 'Gap between samples', 'Fine if the rock was left unsampled on purpose. Write that down.'],
    dupSample: ['high', 'Assays', 'Sample number used on more than one interval', 'Check the sample book. One of the two results may belong to another sample.'],
    missing99: ['high', 'Assays', 'Number that stands for "no result"', 'Replace -99, -999 and similar with an empty cell before anyone averages the column.'],
    negative: ['med', 'Assays', 'Negative grade', 'Usually "below detection". Decide on one replacement rule and write it down.'],
    zero: ['low', 'Assays', 'Grade of exactly zero', 'A laboratory reports "below detection", not zero. Check if these were ever assayed.'],
    textValue: ['med', 'Assays', 'Text in a grade column', 'Move the comment to its own column.'],
    overLimit: ['med', 'Assays', 'Over-limit result (">")', 'Look for the re-assay by an ore-grade method.'],
    tooHigh: ['high', 'Assays', 'Grade above what is possible', 'Check the unit of the column.'],
    unitMix: ['med', 'Assays', 'One hole reads hundreds of times higher', 'It can be real. Rule out a file imported in ppb instead of ppm first.'],
    copied: ['low', 'Assays', 'Same grade many times in a row', 'Compare with the certificate: a value may have been filled down.'],
    certDiff: ['high', 'Lab results', 'Database differs from the lab result', 'The certificate wins, unless a re-assay replaced it. Then record that.'],
    certRound: ['med', 'Lab results', 'Database value is rounded', 'Digits were lost on import. Load the value again from the certificate.'],
    unitMissing: ['med', 'Lab results', 'Unit missing in the column heading', 'Write the unit in the heading, such as Au_ppm. The next person will have to guess.'],
    certUnit: ['high', 'Lab results', 'Difference is exactly a unit error', 'The value was stored without converting it (ppb, ppm or percent).'],
    certNone: ['low', 'Lab results', 'Sample not in the lab file', 'Find its certificate. Without it the value cannot be proved.'],
    certBlank: ['med', 'Lab results', 'Grade with no lab result', 'The lab gave no number for this sample. Find out where the grade in the database came from.'],
    unitMixed: ['high', 'Lab results', 'Two units mixed in one column', 'Some rows were converted and others were not. Compare the import dates and load the column again.'],
    certExtra: ['med', 'Lab results', 'Lab result that is not in the database', 'It may be a control sample. If not, it was never imported.'],
    codeVariant: ['med', 'Logs', 'Same code written in different ways', 'Choose one spelling and correct the rest.'],
    codeRare: ['low', 'Logs', 'Code used only once', 'Check that it is not a typing error.'],
    codeNone: ['med', 'Logs', 'Interval with no code', 'Enter the code from the log.']
  };
  var RANK = { high: 3, med: 2, low: 1 };

  function median(a) { if (!a.length) return NaN; var b = a.slice().sort(function (x, y) { return x - y; }), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; }
  function r2(v) { return +v.toFixed(3); }
  function bendAngle(a, b) {
    var i1 = (90 + a.dip) * RAD, i2 = (90 + b.dip) * RAD, c = Math.cos(i2 - i1) - Math.sin(i1) * Math.sin(i2) * (1 - Math.cos((b.az - a.az) * RAD));
    return Math.acos(Math.max(-1, Math.min(1, c))) / RAD;
  }

  function check(tables, opt) {
    opt = opt || {};
    var maxBend = opt.bend || 5, tol = opt.tol || 0.1, spacing = opt.spacing || 60;
    var issues = [], T = { collar: [], survey: [], assay: [], log: [], cert: [] };
    tables.forEach(function (t) { if (T[t.type]) T[t.type].push(t); });
    var add = function (id, t, hole, r, detail, at) { issues.push({ id: id, sev: CHECKS[id][0], area: CHECKS[id][1], title: CHECKS[id][2], fix: CHECKS[id][3], table: t ? t.name : '', hole: hole || '', line: r ? r.line : '', depth: at == null ? '' : r2(at), detail: detail || '' }); };
    var get = function (t, r, role) { return t.col[role] == null ? { n: null, q: '' } : num(r.c[t.col[role]], t.comma); };
    var str = function (t, r, role) { var k = t.col[role]; return k == null || r.c[k] == null ? '' : String(r.c[k]).trim(); };

    var notes = [], filled = function (t, r, roles) { return t.col.hole != null && roles.some(function (q) { return get(t, r, q).n != null; }); };
    var nameless = function (t, r, roles) { if (filled(t, r, roles)) add('noHole', t, '', r, '', get(t, r, t.col.from != null ? 'from' : 'depth').n); };

    // collars
    var holes = {}, order = [], geo = false;
    T.collar.forEach(function (t) {
      t.rows.forEach(function (r) {
        var id = str(t, r, 'hole'); if (!id) { nameless(t, r, ['east', 'north', 'total']); return; }
        var h = { id: id, x: get(t, r, 'east').n, y: get(t, r, 'north').n, z: get(t, r, 'rl').n, total: get(t, r, 'total').n, dip: get(t, r, 'dip').n, az: get(t, r, 'az').n, survey: [], row: r, table: t };
        if (holes[id]) { add('dupHole', t, id, r, 'First seen on line ' + holes[id].row.line); return; }
        holes[id] = h; order.push(id);
        if (t.col.total != null && !(h.total > 0)) { h.total = null; add('noDepth', t, id, r); }
      });
    });
    // Zero is a real coordinate on a small local grid, but not among UTM values.
    var all = order.map(function (k) { return holes[k]; }), size = function (a) { return median(all.filter(function (h) { return h[a] != null; }).map(function (h) { return Math.abs(h[a]); })) > 1000; }, bigX = size('x'), bigY = size('y');
    all.forEach(function (h) { if (h.x == null || h.y == null || (!h.x && !h.y) || (!h.x && bigX) || (!h.y && bigY)) { h.x = h.y = null; add('noXY', h.table, h.id, h.row); } });
    var placed = all.filter(function (h) { return h.x != null; });
    geo = placed.length > 0 && placed.every(function (h) { return Math.abs(h.x) <= 180 && Math.abs(h.y) <= 90; }) && placed.filter(function (h) { return /^(long|lon|longitude)$/.test(norm(h.table.headers[h.table.col.east])) || (/\.\d{3,}$/.test(String(h.x)) && /\.\d{3,}$/.test(String(h.y))); }).length > placed.length / 2;
    if (!geo && placed.length >= 4) {
      var mx = median(placed.map(function (h) { return h.x; })), my = median(placed.map(function (h) { return h.y; }));
      var dist = function (x, y) { return Math.sqrt((x - mx) * (x - mx) + (y - my) * (y - my)); }, md = median(placed.map(function (h) { return dist(h.x, h.y); }));
      placed.forEach(function (h) {
        var d = dist(h.x, h.y); if (d < Math.max(5000, md * 15)) return;
        h.far = true;
        if (dist(h.y, h.x) < Math.max(5000, md * 15)) add('swapped', h.table, h.id, h.row, 'East ' + r2(h.x) + ', north ' + r2(h.y));
        else add('farAway', h.table, h.id, h.row, Math.round(d / 1000) + ' km from the middle of the project');
      });
      var zs = placed.filter(function (h) { return h.z != null; }), mz = median(zs.map(function (h) { return h.z; })), dz = median(zs.map(function (h) { return Math.abs(h.z - mz); }));
      zs.forEach(function (h) { if (Math.abs(h.z - mz) > Math.max(150, dz * 12)) add('oddRL', h.table, h.id, h.row, r2(h.z) + ' against a middle value of ' + r2(mz)); });
      var seen = {}; placed.forEach(function (h) { var k = Math.round(h.x) + '|' + Math.round(h.y); if (seen[k]) add('samePlace', h.table, h.id, h.row, 'Same place as ' + seen[k]); else seen[k] = h.id; });
    }

    // hole IDs across tables
    var hasCollar = order.length > 0, byKey = {}, orphanSeen = {}, tally = {};
    order.forEach(function (id) { var k = idKey(id); if (byKey[k] && byKey[k] !== id) add('idVariant', holes[id].table, id, holes[id].row, 'Also written ' + byKey[k]); else byKey[k] = id; });
    var resolve = function (t, r) {
      var id = str(t, r, 'hole'); if (!id) return null;
      if (!holes[id]) {
        var key = t.name + '|' + id;
        if (hasCollar && !orphanSeen[key]) {
          orphanSeen[key] = 1;
          var other = byKey[idKey(id)];
          if (!tally[t.name]) { tally[t.name] = {}; t.rows.forEach(function (q) { var k = str(t, q, 'hole'); tally[t.name][k] = (tally[t.name][k] || 0) + 1; }); }
          var count = tally[t.name][id], rows = count + (count === 1 ? ' row' : ' rows');
          if (other) add('idVariant', t, id, r, rows + ' here. The collar table writes ' + other); else add('orphan', t, id, r, rows);
        }
        if (hasCollar && byKey[idKey(id)]) return holes[byKey[idKey(id)]];
        if (!hasCollar) { holes[id] = { id: id, x: null, y: null, z: null, total: null, survey: [], loose: true }; order.push(id); byKey[idKey(id)] = id; }
        else return { id: id, survey: [], total: null, orphan: true };
      }
      return holes[id];
    };

    // surveys
    var stations = [];
    T.survey.forEach(function (t) {
      // Which sign means down? Decided hole by hole, because underground holes can go up.
      var side = {}, pos = 0, neg = 0;
      t.rows.forEach(function (r) { var id = str(t, r, 'hole'), d = get(t, r, 'dip').n; if (!id || d == null || Math.abs(d) > 90) return; var q = side[id] = side[id] || { up: [], down: [] }; if (d > 0) q.up.push(d); else if (d < 0) q.down.push(d); });
      Object.keys(side).forEach(function (id) { var q = side[id]; q.sign = q.up.length > q.down.length ? 1 : q.down.length > q.up.length ? -1 : 0; if (q.sign > 0) pos++; else if (q.sign < 0) neg++; });
      var flip = pos > 0 && neg / (pos + neg) < 0.2, base = flip ? 1 : -1, few = Math.min(pos, neg) / (pos + neg);   // flip: the table counts down as positive
      if (flip) notes.push(t.name + ': the dips are positive, so positive was read as downward.');
      if (few >= 0.2) add('dipUp', t, '', null, pos + ' of ' + (pos + neg) + ' holes have positive dips. Positive was read as upward');
      else if (few > 0) Object.keys(side).forEach(function (id) { if (side[id].sign === -base) add('dipUp', t, id, null, 'All its dips are ' + (base < 0 ? 'positive' : 'negative') + ', unlike the other holes'); });
      t.rows.forEach(function (r) {
        if (!str(t, r, 'hole')) { nameless(t, r, ['depth', 'dip', 'az']); return; }
        var h = resolve(t, r);
        var d = get(t, r, 'depth').n, dip = get(t, r, 'dip').n, az = get(t, r, 'az').n, ok = d != null;
        if (dip == null && az == null && d == null) return;
        if (d == null) add('svNoDepth', t, h.id, r, 'Dip ' + dip + ', azimuth ' + az);
        else if (d < 0) { add('negDepth', t, h.id, r, 'Survey at ' + r2(d) + ' m', d); ok = false; }
        if (az == null && dip != null && Math.abs(dip) >= 89) az = 0;   // a vertical hole has no azimuth
        if (t.col.dip != null && (dip == null || dip > 90 || dip < -90)) { add('dipRange', t, h.id, r, dip == null ? 'Empty' : String(dip), d); ok = false; }
        if (t.col.az != null && (az == null || az < 0 || az > 360)) { add('azRange', t, h.id, r, az == null ? 'Empty' : String(az), d); ok = false; }
        if (d != null && h.total && d > h.total + tol) add('svDeep', t, h.id, r, 'Hole ends at ' + r2(h.total) + ' m', d);
        var q = side[str(t, r, 'hole')], sign = q && (q.sign || base);
        if (ok && dip != null && Math.abs(dip) > 20 && dip * sign < 0 && Math.abs(-dip - median(sign > 0 ? q.up : q.down)) < 20) { add('dipSign', t, h.id, r, 'Dip ' + dip, d); dip = -dip; }
        if (ok && dip != null && az != null) { h.survey.push({ depth: d, dip: flip ? -dip : dip, az: az, r: r, t: t }); }
        h.seen = true;
      });
      stations.push(t);
    });
    order.forEach(function (id) {
      var h = holes[id], s = h.survey.sort(function (a, b) { return a.depth - b.depth; });
      if (T.survey.length && !h.seen && !h.loose) add('noSurvey', T.survey[0], id, null, h.total ? 'Hole is ' + r2(h.total) + ' m deep' : '');
      for (var i = 1; i < s.length; i++) {
        var gap = s[i].depth - s[i - 1].depth;
        if (gap < 1e-6) { add('svDup', s[i].t, id, s[i].r, '', s[i].depth); continue; }
        var b = bendAngle(s[i - 1], s[i]), rate = b / gap * 30;
        if (b > 1.5 && rate > maxBend) add('bend', s[i].t, id, s[i].r, r2(+b.toFixed(1)) + ' degrees in ' + r2(gap) + ' m', s[i].depth);
      }
      if (s.length > 2 && Math.abs(s[0].dip) < 89 && s.every(function (q) { return q.dip === s[0].dip && q.az === s[0].az; })) add('svFlat', s[0].t, id, s[0].r, s.length + ' readings of ' + s[0].dip + ' / ' + s[0].az);
      if (s.length && h.total && h.total - s[s.length - 1].depth > spacing) add('svShort', s[0].t, id, null, 'Last survey at ' + r2(s[s.length - 1].depth) + ' m, hole ends at ' + r2(h.total) + ' m', s[s.length - 1].depth);
    });

    // intervals
    var lithLog = function (t) { var h = t.col.code == null ? '' : norm(t.headers[t.col.code]); return LITH.test(h) && (/lith|rock|geol|roche/.test(h) || !NOT_LITH.test(t.name)); };
    var controls = function (t) {
      var ks = []; t.headers.forEach(function (h, k) { if (k !== t.col.code && /^((samp(le)?|qc|qaqc|control|check)(type|class|cat(egory)?|code|kind)|qc|qaqc|type|duplicate|dup)$/.test(norm(h))) ks.push(k); });
      var hit = function (r) { return ks.some(function (k) { var v = String(r.c[k] == null ? '' : r.c[k]); return /dup|std|stand|blank|blk|crm|srm|repl|repeat|check|control|\bqc\b|\b[fcp]d\b/i.test(v) && !(/half|quarter|whole/i.test(v) && !/dup/i.test(v)); }); };
      // If most rows match, the column says something else, such as "QC passed".
      return ks.length && t.rows.filter(hit).length <= t.rows.length * 0.4 ? hit : function () { return false; };
    };
    var metres = 0, samples = 0;
    T.assay.concat(T.log).forEach(function (t) {
      var by = {}, isLog = t.type === 'log', feet = {}, control = controls(t), marked = 0;
      // Alteration and vein logs may overlap, leave gaps or describe one point. A rock log or a recovery table may not.
      var strict = !isLog || lithLog(t) || t.headers.some(function (h) { return /recov|rqd/i.test(h); });
      t.rows.forEach(function (r) {
        if (!str(t, r, 'hole')) { nameless(t, r, ['from', 'to']); return; }
        var h = resolve(t, r), ctl = control(r);
        var a = get(t, r, 'from').n, b = get(t, r, 'to').n;
        if (ctl) { marked++; if (a == null || b == null) return; }
        if (a == null && b == null && str(t, r, 'sample')) { add('control', t, h.id, r, str(t, r, 'sample')); return; }
        if (a == null || b == null) { add('noInterval', t, h.id, r, '', a == null ? b : a); return; }
        if (a < 0 || b < 0) { add('negDepth', t, h.id, r, 'From ' + r2(a) + ' to ' + r2(b), a); return; }
        if (a > b || (a === b && strict)) { add('backwards', t, h.id, r, 'From ' + r2(a) + ' to ' + r2(b), a); return; }
        (by[h.id] = by[h.id] || { h: h, list: [] }).list.push({ a: a, b: b, r: r, ctl: ctl });
      });
      if (marked) notes.push(t.name + ': ' + marked + (marked === 1 ? ' row is' : ' rows are') + ' marked as control samples and left out of the overlap and gap tests.');
      Object.keys(by).forEach(function (id) {
        var h = by[id].h, L = by[id].list.sort(function (p, q) { return p.a - q.a || p.b - q.b; }), deep = L.reduce(function (m, q) { return Math.max(m, q.b); }, 0), end = 0;
        if (h.total && deep / h.total > 3.05 && deep / h.total < 3.45 && L.length > 3) { feet[id] = 1; add('feet', t, id, null, 'Deepest interval ' + r2(deep) + ', hole depth ' + r2(h.total)); }
        var before = null;
        L.forEach(function (q) {
          if (q.ctl) { if (h.total && !feet[id] && q.b > h.total + tol) add('ivDeep', t, id, q.r, 'Ends at ' + r2(q.b) + ' m, hole ends at ' + r2(h.total) + ' m', q.a); return; }
          var i = before, same = i && q.a === i.a && q.b === i.b; before = q;
          if (!isLog) samples++;
          if (same && !isLog && t.col.sample != null) { add('sameInterval', t, id, q.r, str(t, i.r, 'sample') + ' and ' + str(t, q.r, 'sample') + ', ' + r2(q.a) + ' to ' + r2(q.b) + ' m', q.a); return; }
          if (!isLog) metres += q.b - q.a;
          if (!strict) { /* only the hole depth is tested below */ }
          else if (i && q.a < end - 0.0201) add('overlap', t, id, q.r, r2(q.a) + ' to ' + r2(q.b) + ' starts before ' + r2(end) + ' m', q.a);
          else if (i && q.a > end + tol) add(isLog ? 'gapLog' : 'gapAssay', t, id, q.r, r2(end) + ' to ' + r2(q.a) + ' m', end);
          if (h.total && !feet[id] && q.b > h.total + tol) add('ivDeep', t, id, q.r, 'Ends at ' + r2(q.b) + ' m, hole ends at ' + r2(h.total) + ' m', q.a);
          end = Math.max(end, q.b);
        });
        if (isLog && lithLog(t) && !feet[id]) {
          if (L[0].a > 1) add('logEnds', t, id, L[0].r, 'Starts at ' + r2(L[0].a) + ' m', 0);
          if (h.total && h.total - end > 1) add('logEnds', t, id, null, 'Ends at ' + r2(end) + ' m, hole ends at ' + r2(h.total) + ' m', end);
        }
      });
    });

    // assays
    var bySample = {}, sampleKey = function (s) { s = String(s).trim().toUpperCase(); return /^0+\d+$/.test(s) ? s.replace(/^0+(?=\d)/, '') : s; };
    T.assay.forEach(function (t) {
      var ids = {};
      t.rows.forEach(function (r) {
        var s = str(t, r, 'sample'), hole = str(t, r, 'hole'); if (!s) return;
        var key = sampleKey(s); (bySample[key] = bySample[key] || []).push({ t: t, r: r, hole: hole, s: s });
        if (ids[key]) add('dupSample', t, hole, r, s + ', also on line ' + ids[key], get(t, r, 'from').n); else ids[key] = r.line;
      });
      t.values.forEach(function (k) {
        var name = t.headers[k], unit = unitOf(name), cap = { '%': 100, ppm: 1e6, ppb: 1e9, oz: 29166 }[unit] || Infinity, holesV = {}, all = [], runV = null, runN = 0, runR = null, runHole = '';
        var low = Infinity; t.rows.forEach(function (r) { var v = num(r.c[k], t.comma).n; if (v > 0 && v < low) low = v; });
        var flush = function () { if (runN >= 8 && runV > low * 2) add('copied', t, runHole, runR, name + ' ' + runV + ', ' + runN + ' samples in a row', get(t, runR, 'from').n); };
        t.rows.forEach(function (r) {
          var v = num(r.c[k], t.comma), hole = str(t, r, 'hole'), at = get(t, r, 'from').n;
          if (v.q === 'text') add('textValue', t, hole, r, name + ': "' + String(r.c[k]).trim().slice(0, 30) + '"', at);
          else if (v.q === '>') add('overLimit', t, hole, r, name + ' >' + v.n, at);
          else if (v.n != null && v.q !== '<') {
            if (/^-(9{2,}|8{2,}|7{2,})(\.\d+)?$/.test(String(v.n)) || v.n === -9) add('missing99', t, hole, r, name + ' ' + v.n, at);
            else if (v.n < 0) add('negative', t, hole, r, name + ' ' + v.n, at);
            else if (v.n === 0) { if (analyte(name)) add('zero', t, hole, r, name, at); }
            else if (v.n > cap) add('tooHigh', t, hole, r, name + ' ' + v.n, at);
            else { all.push(v.n); (holesV[hole] = holesV[hole] || []).push(v.n); }
          }
          if (v.n != null && !v.q && v.n === runV && hole === runHole) runN++; else { flush(); runV = v.q ? null : v.n; runN = 1; runR = r; runHole = hole; }
        });
        flush();
        var m = median(all); Object.keys(holesV).forEach(function (h) { if (holesV[h].length >= 5 && Object.keys(holesV).length > 3 && median(holesV[h]) > 200 * m) add('unitMix', t, h, null, name + ': middle value ' + r2(median(holesV[h])) + ' against ' + r2(m) + ' for all holes'); });
      });
    });

    // laboratory results
    var cert = null;
    if (T.cert.length && Object.keys(bySample).length) {
      cert = { compared: 0, wrong: 0, missing: 0, extra: 0, rounded: 0, skipped: [] };
      var lab = {}, columns = function (t) { return t.values.map(function (k) { return { k: k, h: t.headers[k], el: analyte(t.headers[k]) || norm(t.headers[k]), u: unitOf(t.headers[k]) }; }); };
      T.cert.forEach(function (t) { var cs = columns(t); t.rows.forEach(function (r) { var s = str(t, r, 'sample'); if (s && (bySample[sampleKey(s)] || !/^\*|\b(meas|cert|orig|dup|split|rep|method blank)\b/i.test(s))) (lab[sampleKey(s)] = lab[sampleKey(s)] || []).push({ t: t, r: r, cs: cs }); }); });
      // Does the database value fit this lab value? 0 no, 1 yes, 2 only after rounding away digits.
      var fit = function (o, dv, typed, du, f) {
        var want = o.v.n * f;
        if (typed.replace(/\D/g, '').length > 14) typed = String(+(+typed).toPrecision(14));   // Excel stores 0.07 as 0.070000000000000007
        if (o.v.q === '<' || want < 0) return Math.abs(dv.n) <= Math.abs(want) * 1.001 && dv.q !== '>' ? 1 : 0;
        if (o.v.q === '>') return dv.n >= want * 0.999 ? 1 : 0;
        if (Math.abs(dv.n - want) <= Math.max(want * 0.006, 0.00051)) return 1;
        var dec = (typed.split(/[.,]/)[1] || '').length, near = function (d) { var p = Math.pow(10, d); return dv.n !== 0 && Math.abs(dv.n - Math.round(want * p) / p) < 1e-9; };
        return near(Math.max(dec, du === 'ppb' ? 0 : 2)) ? (Math.abs(dv.n - want) > want * 0.05 ? 2 : 1) : near(dec) ? 2 : 0;
      };
      T.assay.forEach(function (t) {
        var cs = columns(t), at = function (d) { return get(t, d.r, 'from').n; };
        t.rows.forEach(function (r) { var s = str(t, r, 'sample'); if (s && !lab[sampleKey(s)]) { cert.missing++; add('certNone', t, str(t, r, 'hole'), r, s); } });
        cs.forEach(function (c) {
          var list = [], known = T.cert.some(function (q) { return q.values.some(function (k) { return (analyte(q.headers[k]) || norm(q.headers[k])) === c.el; }); });
          if (!known) { if (t.rows.some(function (r) { return lab[sampleKey(str(t, r, 'sample'))]; })) cert.skipped.push(c.h); return; }
          t.rows.forEach(function (r) {
            var s = str(t, r, 'sample'), opts = []; if (!s || !lab[sampleKey(s)]) return;
            lab[sampleKey(s)].forEach(function (l) { l.cs.forEach(function (j) { if (j.el === c.el) { var v = num(l.r.c[j.k], l.t.comma); if (v.n != null) opts.push({ v: v, u: j.u, h: j.h }); } }); });
            if (!opts.length && num(r.c[c.k], t.comma).n != null) { var has = lab[sampleKey(s)].some(function (l) { return l.cs.some(function (j) { return j.el === c.el; }); }); add(has ? 'certBlank' : 'certNone', t, str(t, r, 'hole'), r, s + ', ' + c.h + ' ' + num(r.c[c.k], t.comma).n + (has ? '' : ': the lab file has this sample, but not this metal'), get(t, r, 'from').n); }
            if (opts.length) list.push({ r: r, s: s, opts: opts, dv: num(r.c[c.k], t.comma), hole: str(t, r, 'hole') });
          });
          if (!list.length) return;
          // A heading without a unit: find the factor that most rows agree on, and say so once.
          var guess = 1, blind = list.filter(function (d) { return d.dv.n > 0 && !d.dv.q && d.opts.some(function (o) { return !(c.u && o.u) && o.v.n > 0 && !o.v.q; }); }), votes = function (g) { return blind.filter(function (d) { return d.opts.some(function (o) { return o.v.n > 0 && Math.abs(d.dv.n / (o.v.n * g) - 1) < 0.03; }); }).length; };
          if (blind.length >= 5) { var most = votes(1); [1000, 0.001, 10000, 0.0001].forEach(function (g) { var n = votes(g); if (n > most && n >= 5 && n >= blind.length / 2) { most = n; guess = g; } }); }
          // The database heading names a unit: believe the factor only if it makes the lab file ppb, ppm or percent.
          if (guess !== 1 && c.u && ![0.001, 1, 10000].some(function (u) { return Math.abs(TO_PPM[c.u] * guess / u - 1) < 0.01; })) guess = 1;
          if (guess !== 1) {
            var times = Math.round(Math.max(guess, 1 / guess)), plain1 = votes(1);
            add('unitMissing', t, '', null, c.h + ' in the database, ' + blind[0].opts[0].h + ' in the lab file: they differ by a factor of ' + times + ', and were compared that way');
            if (plain1) add('unitMixed', t, '', null, c.h + ': ' + most + ' rows differ from the lab by a factor of ' + times + ', ' + plain1 + (plain1 === 1 ? ' row does not' : ' rows do not'));
          }
          // Two columns for one metal: a blank is normal only where the column is mostly blank beside its twin.
          var twinsOf = function (r) { return cs.filter(function (q) { return q !== c && q.el === c.el && num(r.c[q.k], t.comma).n != null; }); }, beside = list.filter(function (d) { return twinsOf(d.r).length; }), sparse = beside.filter(function (d) { return d.dv.n == null; }).length > beside.length / 2;
          var factor = function (o) { return c.u && o.u ? TO_PPM[o.u] / TO_PPM[c.u] : guess; };
          list.forEach(function (d) {
            var dv = d.dv, twins = twinsOf(d.r);
            if (dv.q === 'text' || (dv.n == null && twins.length && sparse)) return;
            // An over-limit result (">") does not count once the lab has given the real number.
            var hard = d.opts.filter(function (o) { return o.v.q !== '>'; }), use = hard.length ? hard : d.opts;
            cert.compared++;
            if (dv.n == null) { cert.wrong++; add('certDiff', t, d.hole, d.r, d.s + ', ' + c.h + ': empty, lab ' + use[0].v.q + use[0].v.n, at(d)); return; }
            var test = function (os, v, col, f) { return os.map(function (o) { return fit(o, v, String(d.r.c[col.k]).trim(), col.u, f(o)); }); }, got = test(use, dv, c, factor);
            if (got.indexOf(1) >= 0) return;
            if (hard.length < d.opts.length && hard.length && d.opts.some(function (o) { return o.v.q === '>' && Math.abs(dv.n / (o.v.n * factor(o)) - 1) < 0.01; }) && test(d.opts.filter(function (o) { return o.v.q === '>'; }), dv, c, factor).indexOf(1) >= 0 && twins.some(function (q) { return test(hard, num(d.r.c[q.k], t.comma), q, function (o) { return q.u && o.u ? TO_PPM[o.u] / TO_PPM[q.u] : 1; }).indexOf(1) >= 0; })) return;
            var o = use[0], ratio = dv.n / (o.v.n * factor(o)), said = d.s + ', ' + c.h + ': database ' + dv.q + dv.n + ', lab ' + o.v.q + o.v.n + (o.h !== c.h ? ' (' + o.h + ')' : '');
            if (got.indexOf(2) >= 0) { cert.rounded++; add('certRound', t, d.hole, d.r, said, at(d)); return; }
            cert.wrong++;
            var unit = o.v.n > 0 && [1000, 0.001, 10000, 0.0001, 34.2857, 1 / 34.2857].some(function (u) { return Math.abs(ratio / u - 1) < 0.01; });
            add(unit ? 'certUnit' : 'certDiff', t, d.hole, d.r, said, at(d));
          });
        });
      });
      Object.keys(lab).forEach(function (s) { if (!bySample[s]) { cert.extra++; add('certExtra', lab[s][0].t, '', lab[s][0].r, str(lab[s][0].t, lab[s][0].r, 'sample')); } });
    }

    // codes
    T.log.concat(T.assay).forEach(function (t) {
      if (t.col.code == null || /description/i.test(t.headers[t.col.code])) return;
      var raw = {}, group = {};
      t.rows.forEach(function (r) { var v = r.c[t.col.code]; v = v == null ? '' : String(v); if (!v.trim()) { if (t.type === 'log' && lithLog(t)) add('codeNone', t, str(t, r, 'hole'), r, '', get(t, r, 'from').n); return; } (raw[v] = raw[v] || []).push(r); });
      Object.keys(raw).forEach(function (v) { var k = v.toLowerCase().replace(/[^a-z0-9]/g, '') || v; (group[k] = group[k] || []).push(v); });
      Object.keys(group).forEach(function (k) {
        var g = group[k].sort(function (a, b) { return raw[b].length - raw[a].length; });
        g.slice(1).forEach(function (v) { add('codeVariant', t, str(t, raw[v][0], 'hole'), raw[v][0], '"' + v + '" (' + raw[v].length + ') and "' + g[0] + '" (' + raw[g[0]].length + ')', get(t, raw[v][0], 'from').n); });
        if (g.length === 1 && raw[g[0]].length === 1 && t.rows.length >= 40) add('codeRare', t, str(t, raw[g[0]][0], 'hole'), raw[g[0]][0], '"' + g[0] + '"', get(t, raw[g[0]][0], 'from').n);
      });
    });

    issues.sort(function (a, b) { return RANK[b.sev] - RANK[a.sev]; });
    var worst = {}; issues.forEach(function (q) { if (q.hole) { var id = holes[q.hole] ? q.hole : byKey[idKey(q.hole)]; if (id) worst[id] = Math.max(worst[id] || 0, RANK[q.sev]); } });
    var real = order.filter(function (id) { return !hasCollar || !holes[id].loose; });
    return { issues: issues, holes: real.map(function (id) { var h = holes[id]; h.worst = worst[id] || 0; return h; }), clean: real.filter(function (id) { return (worst[id] || 0) < 3; }).length, samples: samples, metres: metres, cert: cert, notes: notes, degrees: geo, tables: T };
  }

  // ------------------------------------------------------------------ results as text
  function groups(issues) {
    var g = {}, out = []; issues.forEach(function (q) { if (!g[q.id]) { g[q.id] = { id: q.id, sev: q.sev, area: q.area, title: q.title, fix: q.fix, list: [] }; out.push(g[q.id]); } g[q.id].list.push(q); });
    return out.sort(function (a, b) { return RANK[b.sev] - RANK[a.sev] || b.list.length - a.list.length; });
  }
  var SEV = { high: 'High', med: 'Medium', low: 'Low' };
  function csvCell(v) { v = String(v == null ? '' : v); if (/^\d{1,4}[-\/]\d{1,2}([-\/]\d{1,4})?$|^(\d{1,2}[- ]?)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[- ]?\d{0,4}$/i.test(v)) return '"=""' + v + '"""';   // or Excel turns hole 12-05 into a date
    if (/^[=+@\t\r]/.test(v) || (/^-/.test(v) && isNaN(+v))) v = "'" + v; return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
  function register(res) {
    var rows = [['Severity', 'Area', 'Problem', 'File or sheet', 'Line', 'Hole', 'Depth', 'Detail', 'Suggested fix', 'Status', 'Checked by']];
    res.issues.forEach(function (q) { rows.push([SEV[q.sev], q.area, q.title, q.table, q.line, q.hole, q.depth, q.detail, q.fix, '', '']); });
    return rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n');
  }
  // Counts only: no hole names, coordinates, sample numbers or grades.
  function aiText(res) {
    var t = res.tables, n = function (k) { return t[k].reduce(function (s, q) { return s + q.rows.length; }, 0); };
    return 'I ran automatic checks on a drill hole database. Below are counts only, with no hole names, coordinates or grades.\n\n' +
      'Size: ' + res.holes.length + ' holes, ' + n('survey') + ' survey rows, ' + n('assay') + ' assay rows, ' + n('log') + ' log rows.\n' +
      'Holes with no serious problem: ' + res.clean + ' of ' + res.holes.length + '.\n' +
      (res.cert ? 'Compared with lab results: ' + res.cert.compared + ' values, ' + res.cert.wrong + ' different, ' + res.cert.rounded + ' rounded.\n' : 'Not compared with lab certificates.\n') +
      '\nProblems found (severity, count, problem):\n' + groups(res.issues).map(function (g) { return '- ' + SEV[g.sev] + ', ' + g.list.length + ', ' + g.title; }).join('\n') +
      '\n\nAct as a careful database geologist. 1) Put these in the order I should fix them, and say what each one could do to a resource estimate. 2) For each, name the original record I should look at before I change anything. 3) List what these checks cannot find. Do not invent details about my project; ask me if you need something.';
  }

  // ------------------------------------------------------------------ made-up example
  function example() {
    var seed = 7, rnd = function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }, f = function (v, d) { return v.toFixed(d); };
    var collar = ['HoleID,East,North,RL,Depth'], survey = ['HoleID,Depth,Dip,Azimuth'], assay = ['HoleID,SampleID,From,To,Au_ppm'], lith = ['HoleID,From,To,Lith'], lab = ['Sample,Au_ppb'], no = 100001;
    var codes = ['BAS', 'GAB', 'DIO', 'SED', 'QV'];
    for (var i = 1; i <= 24; i++) {
      var id = 'EX-26-' + ('00' + i).slice(-3), x = 500000 + ((i - 1) % 6) * 80 + rnd() * 6, y = 5400000 + Math.floor((i - 1) / 6) * 90 + rnd() * 6, z = 312 + rnd() * 8, depth = 150 + Math.round(rnd() * 10) * 9, dip = -50 - Math.round(rnd() * 12), az = 355 + rnd() * 4;
      var cid = id, cx = x, cy = y;
      if (i === 5) { cx = y; cy = x; }
      if (i === 9) cy = y + 100000;
      collar.push([cid, f(cx, 1), f(cy, 1), f(z, 1), f(depth, 1)].join(','));
      if (i === 3) collar.push([cid, f(cx, 1), f(cy, 1), f(z, 1), f(depth, 1)].join(','));
      if (i !== 7) for (var d = 0; d <= depth; d += 30) {
        dip += rnd() * 0.8; az += (rnd() - 0.35) * 1.2;
        var a2 = i === 2 && d === 90 ? az + 24 : az, dd = i === 10 && d === 60 ? -dip : dip;
        survey.push([id, d, f(dd, 1), f((a2 + 360) % 360, 1)].join(','));
      }
      if (i === 4) survey.push([id, f(depth + 30, 0), f(dip, 1), f((az + 360) % 360, 1)].join(','));
      var hid = i === 6 ? 'EX-26-6' : id, from = 6;
      while (from < depth - 1.5) {
        var to = from + 1.5, core = Math.abs(from / depth - 0.55) < 0.07, g = core ? Math.exp(rnd() * 2.6 - 0.6) : 0.005 + rnd() * rnd() * 0.12, s = 'X' + no++;
        g = Math.round(g * 1000) / 1000; lab.push(s + ',' + (g <= 0.006 ? '<5' : Math.round(g * 1000)));
        var dbv = g <= 0.006 ? (i === 13 ? '-0.005' : '0.0025') : String(g), a = from, b = to;
        if (i === 8 && from > 60 && from < 66) dbv = String(Math.round(g * 1000));
        if (i === 11 && Math.abs(from - 81) < 0.1) dbv = String(Math.round(g * 100) / 10 + 0.1);
        if (i === 1 && Math.abs(from - 60) < 0.1) a = from - 0.5;
        if (i === 12 && Math.abs(from - 99) < 0.1) dbv = '-999';
        if (!(i === 2 && from > 100 && from < 109)) assay.push([hid, s, a, b, dbv].join(','));
        from = to;
      }
      var lf = 0; while (lf < depth) { var lt = Math.min(depth, lf + 9 + Math.round(rnd() * 24)), c = codes[Math.floor(rnd() * 5)]; if (i === 4 && lf === 0) c = 'Bas'; if (depth - lt < 6) lt = depth; if (!(i === 9 && lf > 50 && lf < 85)) lith.push([id, lf, i === 11 && lt === depth ? depth + 12 : lt, c].join(',')); lf = lt; }
    }
    return [['collar.csv', collar], ['survey.csv', survey], ['assay.csv', assay], ['lithology.csv', lith], ['lab-results.csv', lab]].map(function (q) { return makeTable(q[0], parseDelimited(q[1].join('\n'))); });
  }

  var api = { parseDelimited: parseDelimited, decode: decode, analyte: analyte, readXlsx: readXlsx, makeTable: makeTable, check: check, register: register, aiText: aiText, groups: groups, example: example, num: num, idKey: idKey, element: element, unitOf: unitOf };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }

  // ------------------------------------------------------------------ page
  var box = document.getElementById('dc'); if (!box) return;
  var $ = function (id) { return document.getElementById(id); }, esc = function (s) { var d = document.createElement('div'); d.textContent = s == null ? '' : s; return d.innerHTML.replace(/"/g, '&quot;'); };
  var tables = example(), isExample = true, res = null, notes = [];
  var TYPES = { collar: 'Collars', survey: 'Downhole surveys', assay: 'Assays', log: 'Geology log', cert: 'Lab results', skip: 'Leave out' };
  var NEED = { collar: ['hole', 'east', 'north', 'rl', 'total'], survey: ['hole', 'depth', 'dip', 'az'], assay: ['hole', 'from', 'to', 'sample'], log: ['hole', 'from', 'to', 'code'], cert: ['sample'], skip: [] };
  var LABEL = { hole: 'Hole ID', east: 'East', north: 'North', rl: 'Elevation', total: 'Total depth', depth: 'Depth', dip: 'Dip', az: 'Azimuth', from: 'From', to: 'To', sample: 'Sample ID', code: 'Code' };

  function drawFiles() {
    $('dc-files').innerHTML = (isExample ? '<p class="calc__msg" style="color:var(--gold)">Showing a made-up example with errors planted in it. Add your own files to replace it.</p>' : '') +
      notes.map(function (n) { return '<p class="calc__msg">' + esc(n) + '</p>'; }).join('') +
      tables.map(function (t, i) {
        var opts = function (sel) { return '<option value="">none</option>' + t.headers.map(function (h, k) { return '<option value="' + k + '"' + (k === sel ? ' selected' : '') + '>' + esc(h || 'Column ' + (k + 1)) + '</option>'; }).join(''); };
        var miss = NEED[t.type].filter(function (r) { return t.col[r] == null && !(r === 'rl' || r === 'sample' && t.type === 'assay' || r === 'code'); });
        return '<div class="dc__file"><div class="dc__row"><span class="dc__name">' + esc(t.name) + '<small>' + t.rows.length.toLocaleString('en') + ' rows</small></span>' +
          '<select data-type="' + i + '" aria-label="What ' + esc(t.name) + ' holds">' + Object.keys(TYPES).map(function (k) { return '<option value="' + k + '"' + (k === t.type ? ' selected' : '') + '>' + TYPES[k] + '</option>'; }).join('') + '</select></div>' +
          (t.note ? '<p class="calc__msg">' + esc(t.note) + '</p>' : '') +
          (miss.length ? '<p class="calc__msg">Not found: ' + miss.map(function (r) { return LABEL[r]; }).join(', ') + '. Choose the columns below.</p>' : '') +
          (NEED[t.type].length ? '<details' + (miss.length || t.open ? ' open' : '') + '><summary>Columns</summary><div class="dc__cols">' + NEED[t.type].map(function (r) { return '<label>' + LABEL[r] + '<select data-col="' + i + '|' + r + '">' + opts(t.col[r]) + '</select></label>'; }).join('') + '</div>' +
            (t.type === 'assay' || t.type === 'cert' ? '<p>Grades read: ' + (t.values.map(function (k) { return esc(t.headers[k]); }).join(', ') || 'none') + '</p>' : '') + '</details>' : '') + '</div>';
      }).join('');
  }

  // Holes in 3D, drawn as SVG. tilt 90 = from above, 0 = from the side.
  function path(h) {
    var s = h.survey.length ? h.survey.slice() : (h.dip != null && h.az != null ? [{ depth: 0, dip: -Math.abs(h.dip), az: h.az }] : [{ depth: 0, dip: -90, az: 0 }]);
    if (s[0].depth > 0) s.unshift({ depth: 0, dip: s[0].dip, az: s[0].az });
    if (h.total > s[s.length - 1].depth) s.push({ depth: h.total, dip: s[s.length - 1].dip, az: s[s.length - 1].az });
    var p = [[h.x, h.y, h.z || 0]];
    for (var i = 1; i < s.length; i++) { var d = s[i].depth - s[i - 1].depth, q = p[p.length - 1], v = [0, 0, 0]; [s[i - 1], s[i]].forEach(function (k) { var c = Math.cos(k.dip * RAD); v[0] += c * Math.sin(k.az * RAD) / 2; v[1] += c * Math.cos(k.az * RAD) / 2; v[2] += Math.sin(k.dip * RAD) / 2; }); p.push([q[0] + v[0] * d, q[1] + v[1] * d, q[2] + v[2] * d]); }
    return p;
  }
  function drawMap() {
    var hs = res.holes.filter(function (h) { return h.x != null && !h.far; }), el = $('dc-map');
    if (res.degrees || !hs.length) { el.innerHTML = '<p class="caption">' + (res.degrees ? 'The collars are in degrees, so the picture and the distance checks are left out. Use UTM or another grid in metres to see them.' : 'Add a collar table to see the holes drawn.') + '</p>'; $('dc-view').hidden = true; return; }
    $('dc-view').hidden = false;
    var turn = $('dc-turn').value * RAD, tilt = $('dc-tilt').value * RAD, P = hs.slice(0, 1500).map(function (h) { return { h: h, p: path(h) }; }), all = [];
    var cx = median(hs.map(function (h) { return h.x; })), cy = median(hs.map(function (h) { return h.y; }));
    P.forEach(function (q) { q.s = q.p.map(function (v) { var x = v[0] - cx, y = v[1] - cy, a = x * Math.cos(turn) - y * Math.sin(turn), b = x * Math.sin(turn) + y * Math.cos(turn), o = [a, -(b * Math.sin(tilt) + v[2] * Math.cos(tilt))]; all.push(o); return o; }); });
    var X = all.map(function (o) { return o[0]; }), Y = all.map(function (o) { return o[1]; }), lo = function (a) { return a.reduce(function (m, v) { return Math.min(m, v); }, Infinity); }, hi = function (a) { return a.reduce(function (m, v) { return Math.max(m, v); }, -Infinity); };
    var x0 = lo(X), x1 = hi(X), y0 = lo(Y), y1 = hi(Y), k = Math.min(620 / Math.max(x1 - x0, 1), 320 / Math.max(y1 - y0, 1)), ox = (680 - (x1 - x0) * k) / 2, oy = (380 - (y1 - y0) * k) / 2;
    var col = ['#7cc4a3', '#7cc4a3', '#f2c462', '#f08a72'], word = ['no problem found', 'low only', 'medium', 'high'], many = P.length > 30;
    P.sort(function (a, b) { return a.h.worst - b.h.worst; });
    el.innerHTML = '<svg viewBox="0 0 680 380" role="img" aria-label="Drill holes coloured by their worst problem">' + P.map(function (q) {
      var pts = q.s.map(function (o) { return (ox + (o[0] - x0) * k).toFixed(1) + ',' + (oy + (o[1] - y0) * k).toFixed(1); }), c = pts[0].split(',');
      return '<g><title>' + esc(q.h.id) + ': ' + word[q.h.worst] + '</title><polyline points="' + pts.join(' ') + '" fill="none" stroke="' + col[q.h.worst] + '" stroke-width="2.4" stroke-linecap="round"' + (q.h.survey.length ? '' : ' stroke-dasharray="4 5"') + '/><circle cx="' + c[0] + '" cy="' + c[1] + '" r="' + (many ? 2.5 : 4) + '" fill="' + col[q.h.worst] + '"/>' + (many ? '' : '<text x="' + (+c[0] + 6) + '" y="' + (+c[1] - 6) + '" font-size="11" fill="#aab6bd">' + esc(q.h.id) + '</text>') + '</g>';
    }).join('') + '</svg><p class="dc__key"><span style="--c:#f08a72">High</span><span style="--c:#f2c462">Medium</span><span style="--c:#7cc4a3">Low or none</span><span class="dash">No survey</span></p>' +
      (res.holes.some(function (h) { return h.far; }) ? '<p class="caption">Left out of the picture because they plot far away: ' + res.holes.filter(function (h) { return h.far; }).slice(0, 8).map(function (h) { return esc(h.id); }).join(', ') + '.</p>' : '');
  }

  function run() {
    var v = function (id, d) { var n = parseFloat(String($(id).value).replace(',', '.')); return n > 0 ? n : d; };
    res = check(tables, { bend: v('dc-bend', 5), tol: v('dc-tol', 0.1), spacing: v('dc-space', 60) });
    var g = groups(res.issues), n = function (s) { return res.issues.filter(function (q) { return q.sev === s; }).length; }, out = $('dc-out');
    if (!res.holes.length && !res.samples) { out.innerHTML = '<p class="calc__msg">No drill hole table recognised yet. Choose what each file holds in the list above.</p>'; $('dc-map').innerHTML = ''; $('dc-view').hidden = true; $('dc-save').hidden = true; return; }
    $('dc-save').hidden = false;
    out.innerHTML = '<div class="dc__stats"><p><b>' + Math.floor(1000 * res.clean / Math.max(1, res.holes.length)) / 10 + '%</b> of ' + res.holes.length + ' holes have no serious problem</p><p><b style="color:var(--coral)">' + n('high') + '</b> high</p><p><b style="color:var(--amber)">' + n('med') + '</b> medium</p><p><b style="color:var(--green)">' + n('low') + '</b> low</p></div>' +
      (res.cert ? '<p>' + (res.cert.compared ? '<b style="color:var(--text)">' + res.cert.wrong + ' of ' + res.cert.compared.toLocaleString('en') + ' grades (' + (100 * res.cert.wrong / res.cert.compared).toFixed(2) + '%) differ from the lab results' + (res.cert.rounded ? ', and ' + res.cert.rounded.toLocaleString('en') + ' more lost digits' : '') + '.</b>' : 'Lab results were added, but no matching grade column was found.') + '</p>' : '<p>Not compared with the laboratory. Add the lab\'s result files to do that.</p>') +
      (res.cert && res.cert.skipped.length ? '<p>Not compared, because the lab files hold no such column: ' + res.cert.skipped.map(esc).join(', ') + '.</p>' : '') + res.notes.map(function (q) { return '<p>' + esc(q) + '</p>'; }).join('') +
      (g.length ? '<div class="dc__list">' + g.map(function (q) {
        return '<details><summary><span class="sev sev--' + q.sev + '">' + SEV[q.sev] + '</span><span class="dc__t">' + esc(q.title) + '</span><span class="dc__n">' + q.list.length + '</span></summary><p>' + esc(q.fix) + '</p><ul>' + q.list.slice(0, 6).map(function (i) { return '<li>' + [i.hole && '<b>' + esc(i.hole) + '</b>', i.depth !== '' && i.depth + ' m', i.detail && esc(i.detail), i.line && '<small>' + esc(i.table) + ', line ' + i.line + '</small>'].filter(Boolean).join(' &middot; ') + '</li>'; }).join('') + '</ul>' + (q.list.length > 6 ? '<p>And ' + (q.list.length - 6) + ' more in the issue register.</p>' : '') + '</details>';
      }).join('') + '</div>' : '<p>None of the checks found a problem. That does not prove the data is right: see below what these checks cannot find.</p>');
    drawMap();
  }

  function regrade(t) { if (t.type !== 'assay' && t.type !== 'cert') return; var used = {}; NEED[t.type].forEach(function (r) { if (t.col[r] != null) used[t.col[r]] = 1; }); t.values = valueColumns(t, used); if (t.values.some(function (k) { return analyte(t.headers[k]); })) t.values = t.values.filter(function (k) { return analyte(t.headers[k]) || unitOf(t.headers[k]); }); }
  async function load(files) {
    var fresh = [], bad = [];
    for (var i = 0; i < files.length; i++) {
      var f = files[i];
      try {
        if (/\.xls$/i.test(f.name)) throw new Error('old Excel format. Save it as .xlsx first');
        if (/\.(xlsx|xlsm)$/i.test(f.name)) (await readXlsx(await f.arrayBuffer())).forEach(function (s) { if (s.rows.length > 1) fresh.push(makeTable(s.name, s.rows)); });
        else if (/\.(csv|txt|tsv|dat|asc)$/i.test(f.name)) fresh.push(makeTable(f.name, parseDelimited(decode(await f.arrayBuffer()))));
        else throw new Error('not an Excel or CSV file');
      } catch (e) { bad.push(f.name + ': could not be read (' + e.message + ').'); }
    }
    notes = bad;
    if (fresh.length) { tables = isExample ? fresh : tables.concat(fresh); isExample = false; }
    drawFiles(); run();
  }

  $('dc-input').addEventListener('change', function () { load([].slice.call(this.files)); this.value = ''; });
  var drop = $('dc-drop');
  ['dragover', 'dragenter'].forEach(function (e) { drop.addEventListener(e, function (ev) { ev.preventDefault(); drop.classList.add('is-over'); }); });
  ['dragleave', 'drop'].forEach(function (e) { drop.addEventListener(e, function (ev) { ev.preventDefault(); drop.classList.remove('is-over'); }); });
  drop.addEventListener('drop', function (ev) { load([].slice.call(ev.dataTransfer.files)); });
  $('dc-files').addEventListener('change', function (e) {
    var d = e.target.dataset, t;
    if (d.type != null) { t = tables[+d.type]; t.type = e.target.value; t.note = ''; regrade(t); if (t.type === 'survey' && t.col.depth == null && t.col.total != null) t.col.depth = t.col.total; drawFiles(); }
    else if (d.col) { var q = d.col.split('|'); t = tables[+q[0]]; if (e.target.value === '') delete t.col[q[1]]; else t.col[q[1]] = +e.target.value; t.open = true; regrade(t); drawFiles(); var again = document.querySelector('[data-col="' + d.col + '"]'); if (again) again.focus(); }
    run();
  });
  $('dc-clear').addEventListener('click', function () { tables = example(); isExample = true; notes = []; drawFiles(); run(); });
  ['dc-bend', 'dc-tol', 'dc-space'].forEach(function (id) { $(id).addEventListener('input', run); });
  ['dc-turn', 'dc-tilt'].forEach(function (id) { $(id).addEventListener('input', drawMap); });
  $('dc-csv').addEventListener('click', function () { var a = document.createElement('a'), u = URL.createObjectURL(new Blob(['\uFEFF' + register(res)], { type: 'text/csv' })); a.href = u; a.download = 'drill-database-issue-register.csv'; a.click(); setTimeout(function () { URL.revokeObjectURL(u); }, 5000); });
  $('dc-ai').addEventListener('click', function () {
    var b = this, t = aiText(res), show = function () { $('dc-aitext').hidden = false; $('dc-aitext').value = t; };
    show(); if (navigator.clipboard) navigator.clipboard.writeText(t).then(function () { var o = b.textContent; b.textContent = 'Copied'; setTimeout(function () { b.textContent = o; }, 1800); }, function () { $('dc-aitext').select(); });
  });
  drawFiles(); run();
})(this);
