/* GeoMind AI: drill holes in 3D from collar, survey, assay and geology tables, models from OMF, DXF, OBJ, STL, PLY and GOCAD files,
   and the whole view as one HTML file. Files are read in the browser; nothing is sent.
   The drawing is done by hole-3d.js, models are read by model-files.js, tables are read and files saved by geo-files.js. */
(function (root) {
  'use strict';
  var node = typeof module !== 'undefined' && module.exports, H = node ? require('./hole-3d.js') : root.Hole3D, RAD = Math.PI / 180;
  function median(a) { if (!a.length) return NaN; a = a.slice().sort(function (x, y) { return x - y; }); var m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; }

  function dict() { return Object.create(null); }                                                        // a hole may be called "constructor"

  // ------------------------------------------------------------------ understanding a table
  // The names of the columns as people write them, without accents, blanks and signs. English, French, Spanish, Portuguese, and the usual programs.
  var ROLE = {
    hole: /^((drill)?hole|dh|bh|ddh|borehole|bore|well|collar|point|location|loca|dhhole)(id|name|no|num|number|nr)?$|^(no|num|numero|nom|nombre|id)?(sondage|forage|trou|sondaje|sondeo|sondagem|taladro|barreno|pozo|furo)(id|no|nom|nombre|num|numero)?$|^(no|n|num|numero|nom|nome|nombre|id|code|codigo)(de|du|del|do)?(sondage|forage|trou|sondaje|sondeo|sondagem|taladro|barreno|pozo|furo)$/,
    from: /^((depth|interval|m)?from|from(m|ft|depth|metres|meters)|start(depth)?|top(depth)?|debut|prof(ondeur)?(de|debut)|dem?|desdem?)$/,
    to: /^((depth|interval|m)?to|to(m|ft|depth|metres|meters)|(end|finish)(depth)?|bottom(depth)?|base|fin|prof(ondeur)?(a|fin)|am?|hastam?|atem?)$/,
    east: /^((utm|utm83|utm27|nad83|nad27|wgs84|grid|mine|orig|nat|final|local)?(x|e|east|easting|est|este|leste|estant)|(east|xcoord|xcollar|xutm|xnad|xwgs|utme|utmx)\w*|(coord|point)(x|e|east|este?)|(longitude?|long|lon|lng)(wgs84|nad83|dd|deg|degrees|decimal)?)$/,
    north: /^((utm|utm83|utm27|nad83|nad27|wgs84|grid|mine|orig|nat|final|local)?(y|n|north|northing|nord|norte|nordant)|(north|ycoord|ycollar|yutm|ynad|ywgs|utmn|utmy)\w*|(coord|point)(y|n|north|norte?)|(latitude?|lat)(wgs84|nad83|dd|deg|degrees|decimal)?)$/,
    rl: /^(altitude?|cotam?|gl(m|ft)?|(ground|surface)(level|elevation|elev|rl)(m|ft|masl)?|(coord|point)z|(mine|local|grid|utm)?(z|elev|elevation|elevacion|elevacao|rl)(coord|coordinate|collar|utm|masl|m|ft)?)$/,
    depth: /^((measured|test|record)?depth(m|ft)?|station|md|at|distance|prof(ondeur|undidade?)?m?)$/,
    total: /^((eoh|td|endofhole|t(ot)?depth)(m|ft)?|(max|total|hole|final|end|endofhole|eoh|drilled)(depth|length)(m|ft)?|(depth|length)(m|ft|total|max|eoh)?|bottom(depth)?|(longueur|comprimento|largo|prof(ondeur|undidade?)?)(m|total|totale|final|finale?|max)?)$/,
    dip: /^((true)?(dip|inclination|incl?|plunge)|(dip|inclination|incl?)(deg|degrees|angle|true|corr\w*)?|plongee|pendage|inclinaison|inclinacion|inclinacao|mergulho|buzamiento)$/,
    az: /^((true|grid|mag|magnetic|nat|corr(ected)?)?(azimut\w*|rumbo|(azi|az|azim|bearing|brg)(true|grid|nat|utm|mag|deg|degrees|tn|gn|mn|nad83|nad27|corr\w*)?))$/,
    sample: /^(samp(le)?|tag|echantillon|muestra|amostra)(id|no|num|number|name|tag|nr)?$|^(no|num|numero|id)(echantillon|muestra|amostra)$/,
    code: /^((prim(ary)?|maj(or)?|main)?(lith(o(logy)?)?|rock)\d?(code|type|unit|\d)?|code|geology|geolcode|unit|(alt(eration)?|min(eralization)?)(code|type|1)?|description|lithologie|roche|litologia|roca|tipoderoca)$/
  };
  // Some programs put the name of the table in front: DH_East, SURVDEPTH, SAMPFROM, GEOLTO, LOCATIONX.
  var FRONT = /^(ddh|dh|bh|hole|survey|surv|sample|samp|geology|geol|collar|coll|location|loc|assay|asy|litho|lith)(?=.)/, FRONTED = { from: 1, to: 1, east: 1, north: 1, rl: 1, depth: 1, total: 1, dip: 1, az: 1 };
  function named(role, n) { return ROLE[role].test(n) || !!FRONTED[role] && FRONT.test(n) && ROLE[role].test(n.replace(FRONT, '')); }
  var DEGREES = /^(\w{0,8}?)(longitude?|long|lon|lng|latitude?|lat)(wgs84|nad83|dd|deg|degrees|decimal)?$/;
  var SAMPLE2 = /^(client|customer|field)?samp(le)?(description|desc|identification|identifier|ident|reference|ref|numbers?)$|^(client|customer|field)(samp(le)?)?(id|no|ref)$/;
  var LITH = /^((prim(ary)?|maj(or)?|main)?(lith\w*|rock\w*|geol\w*)|roche|roca|litologia|unit|code)$/;
  // Columns of words that can stand for the rock when none of the usual names is there, the likely ones first. And columns of words that never do.
  var GEOLOGY = /lit|rock|roc|geo|strat|form|facies|soil|sol|material|unit|domain|layer|couche|suelo|solo/, NOT_CODE = /^(time|notes?|author|user|lab|tray|box|image|file|path|area|site|rig|qaqc|by|id|no|number|from|to)$|^(date|comment|remark|descr|observ|geologist|logg|sampl|batch|certif|laborat|photo|project|propert|prospect|company|operator|driller|status|method|colou?r|hole|sondage|survey)/;
  function wordsOf(h) { return plain(h).replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z]+/).filter(Boolean); }
  var NOT_VALUE = /(\bkg\b|^wei-|date|weight|wt(?![ _.]*(%|pct))|recov|rqd|batch|cert|job|lab|row|index|^id$|^no$|length|interval|width|thick|year|zone|core|size|priority|hole|sample|comment|depth|density|^sg$|seq|method|detect|\bm?dl\b|\blod\b|longueur|poids|prof|largeur|echantillon|sondage|fract|joint|count|hardness)/i;
  // In a log, measured columns such as RQD, recovery, density or magnetic susceptibility can be drawn too.
  // A metal with its unit is a grade, whatever else the heading says, except for these.
  var NOT_GRADE = /recov|recup|detect|\bm?dl\b|\blod\b|date|comment|weight|(^|[^\/] ?)\bkg\b|length|interval|width|thick|\bdepth|priority|index|\b(sd|rsd|error|diff|limit)\b/i;
  function refused(h, not) { var s = plain(h).replace(/_/g, ' '); return (not.test(plain(h)) || not.test(s)) && !(analyte(h) && unitOf(h) && !NOT_GRADE.test(s)); }
  var NOT_MEASURED = /(date|batch|cert|job|lab|row|index|^id$|^no$|length|interval|year|size|priority|hole|sample|comment|depth|seq|method|\blod\b|longueur|prof|echantillon|sondage|logged|geologist)/i;
  function plain(h) { return String(h == null ? '' : h).normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
  function norm(h) { return plain(h).toLowerCase().replace(/[^a-z0-9%]/g, ''); }
  // DH-001, dh001 and DH-1 give the same key. Number groups stay apart, so A-2-66 is not A-26-6. Letters of every alphabet count.
  function idKey(s) { return (String(s).normalize('NFC').toLowerCase().match(/\p{L}+|\d+/gu) || []).map(function (q) { return q.replace(/^0+(?=\d)/, ''); }).join('-'); }
  function minus(s) { return s.replace(/[\u2010-\u2015\u2212\ufe58\ufe63\uff0d]/g, '-'); }                 // every kind of minus sign
  function filled(c) { return c != null && (typeof c === 'number' || String(c).trim() !== ''); }
  var ERROR = /^#(n\/a|div\/0!|ref!|value!|name\?|num!|null!|spill!|calc!)/i, NONE = { n: null, q: '' }, WORDS = { n: null, q: 'text' };
  // {n: number or null, q: '<', '>', '%', 'text' or ''}
  function num(v, comma) {
    if (typeof v === 'number') return v === v ? { n: v, q: '' } : NONE;
    if (v == null) return NONE;
    var s = String(v).trim(), q = ''; if (s === '') return NONE;
    if (/^[-+]?\d+(\.\d+)?$/.test(s) && !comma) return { n: +s, q: '' };
    s = minus(s).replace(/^([-+])\s+/, '$1'); if (/^[<>]/.test(s)) { q = s[0]; s = s.slice(1).replace(/^=/, '').trim(); } else if (/\d\s*%$/.test(s)) { q = '%'; s = s.slice(0, -1).trim(); }
    if (/^[-+]?\d{1,3}([ \u00a0\u2009\u202f']\d{3})+([.,]\d+)?$/.test(s)) s = s.replace(/[ \u00a0\u2009\u202f']/g, '');  // 5 412 850,50
    if (comma && (/^[-+]?\d{1,3}(\.\d{3})+,\d+$|^[-+]?\d{1,3}(\.\d{3}){2,}$/.test(s) || (comma === 2 && /^[-+]?[1-9]\d{0,2}\.\d{3}$/.test(s)))) s = s.replace(/\./g, ''); // 5.412.850,50
    if (comma && /^[-+]?\d+,\d+$/.test(s)) s = s.replace(',', '.');
    else if (/^[-+]?[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
    return /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(s) ? { n: +s, q: q } : WORDS;
  }
  var ROSE = 'N NNE NE ENE E ESE SE SSE S SSW SW WSW W WNW NW NNW'.split(' ');
  // An angle as people write it: -60, "-60°", "7,5". An azimuth can also be "N45E" (45) or "SW" (225), a correction "12 W" (-12). Anything else: NaN
  function degrees(v, role) {
    if (typeof v === 'number') return v; var s = String(v == null ? '' : v), m, a, n; if (/^-?\d+(\.\d+)?$/.test(s)) return +s;
    s = minus(s).replace(/[\u00b0\u00ba\u02da]|\bdeg(rees?)?\b\.?/gi, ' ').replace(/\s+/g, ' ').trim(); n = function (t) { return +t.replace(',', '.'); };
    if (/^[-+]? ?(\d+([.,]\d*)?|[.,]\d+)$/.test(s)) return n(s.replace(' ', '')); if (role === 'dip') return NaN;
    if (role) {
      m = /^([NS]) ?(\d+(?:[.,]\d+)?) ?([EW])$/i.exec(s); if (m) { a = n(m[2]); return a > 90 ? NaN : /n/i.test(m[1]) ? (/e/i.test(m[3]) ? a : (360 - a) % 360) : /e/i.test(m[3]) ? 180 - a : 180 + a; }
      a = ROSE.indexOf(s.toUpperCase()); return a >= 0 ? a * 22.5 : NaN;
    }
    m = /^([EW]) ?(\d+(?:[.,]\d+)?)$/i.exec(s); if (m) return (/w/i.test(m[1]) ? -1 : 1) * n(m[2]); m = /^(\d+(?:[.,]\d+)?) ?([EW])$/i.exec(s); return m ? (/w/i.test(m[2]) ? -1 : 1) * n(m[1]) : NaN;
  }
  // 48°39'04.4"N, 78 07 24 W, 78.12 W: degrees as a number, or NaN
  function arc(v) {
    var m = /^([NSEW])?\s*([-+]?\d{1,3}(?:[.,]\d+)?)\s*(?:[\u00b0\u00ba\u02da:d]|\s|$)\s*(?:(\d{1,2}(?:[.,]\d+)?)\s*(?:['\u2032\u2019:m]|\s|$)\s*)?(?:(\d{1,2}(?:[.,]\d+)?)\s*(?:"|\u2033|\u201d|''|s)?\s*)?([NSEW])?$/i.exec(minus(String(v == null ? '' : v)).trim()); if (!m || !(m[1] || m[5] || m[3] || /[\u00b0\u00ba\u02da]/.test(v))) return NaN;
    var n = function (t) { return t ? +t.replace(',', '.') : 0; }, d = n(m[2]); return (/[sw]/i.test(m[1] || m[5] || '') || d < 0 || m[2].charAt(0) === '-' ? -1 : 1) * (Math.abs(d) + n(m[3]) / 60 + n(m[4]) / 3600);
  }
  function unitOf(h) {
    var s = String(h).toLowerCase().replace(/_/g, ' ');                                                    // 1 mg/t is 1 ppb
    return /ppb|(^|[^a-z])mg ?\/ ?t(onnes?)?([^a-z]|$)/.test(s) ? 'ppb' : /g ?\/ ?t(onnes?|ons?)?([^a-z]|$)|gpt|(^|[^a-z])g[ .]?t([^a-z]|$)/.test(s) ? 'g/t' : /ppm|mg ?\/ ?kg/.test(s) ? 'ppm' : /pct|%|percent/.test(s) ? '%' : /oz ?[\/ ] ?tonne/.test(s) ? 'oz/tonne' : /oz|opt([^a-z]|$)/.test(s) ? 'oz/ton' : '';
  }
  var ELEMENT = /^\s*(au|ag|cu|zn|pb|ni|co|mo|li|as|sb|fe|mn|u|w|sn|pt|pd|bi|te|ti|v|cr|s|c|p|k|al|ca|mg|na|la|ce|nd|pr|dy|tb|y|nb|ta|be|cs|rb|ba|hg|cd|ga|ge|in|re|sc|se|sr|th|tl|zr|hf|gold|silver|copper|zinc|lead|nickel|lithium|or|oro|ouro|argent|plata|prata|cuivre|cobre|plomb|plomo|chumbo|cobalt|iron|uranium|platinum|palladium|molybdenum|tungsten|tin)(?![a-z]|\d*o\d*(?![a-z]))/i, NAMES = { gold: 'au', silver: 'ag', copper: 'cu', zinc: 'zn', lead: 'pb', nickel: 'ni', lithium: 'li', or: 'au', oro: 'au', ouro: 'au', argent: 'ag', plata: 'ag', prata: 'ag', cuivre: 'cu', cobre: 'cu', plomb: 'pb', plomo: 'pb', chumbo: 'pb', cobalt: 'co', iron: 'fe', uranium: 'u', platinum: 'pt', palladium: 'pd', molybdenum: 'mo', tungsten: 'w', tin: 'sn' };
  function element(h) { h = String(h == null ? '' : h).replace(/_/g, ' '); if (/^\s*(re-?assay|co-?ord|in[ _-]situ|co ?[23](?!\d)|or [a-z]{4})/i.test(h)) return ''; var m = ELEMENT.exec(h) || /(?:^|[^a-z])(au|ag|cu|zn|pb|ni|pt|pd|gold|silver|copper|zinc|nickel)(?![a-z])/i.exec(h); return m ? NAMES[m[1].toLowerCase()] || m[1].toLowerCase() : ''; }
  // A sum, a ratio, a recovery, a part of the metal, or grade times length: not the metal alone, so the heading keeps its words
  function mixed(h) {
    var s = plain(h).replace(/_/g, ' ').replace(/[(\[]?\s*(ppm|ppb|pct|percent|%|m?g ?\/ ?(t(on)?(ne)?|kg)|gpt|opt|oz ?\/ ?t\w*)\s*[)\]]?/gi, ' '), n = 0;
    s.split(/[^A-Za-z0-9]+/).forEach(function (w) { if (w && /^[A-Z]/.test(w) && ELEMENT.exec(w) && !/^(As|In|Or|I|S|C|P|K|V|W|Y|U|B)$/.test(w)) n++; });
    return n > 1 || /[+*\u00d7]|\bAS\b|\b(x|sol(uble)?|acid|cn|cyanide|rec(ov\w*)?|recup\w*|ratio|residual|resid|sul(ph|f)ides?|sum|times|gxt|gxm|gt ?m|non[ -]?sul\w*)\b/i.test(s.replace(/\bas\b/g, ' '));
  }
  function oxide(h) { var m = /(?:^|[^a-z])(li2o|fe2o3|feo|u3o8|al2o3|sio2|cao|mgo|na2o|k2o|tio2|mno|p2o5|cr2o3|v2o5|nb2o5|ta2o5|wo3|sno2|zro2|moo3|bao|sro|rb2o|cs2o|treo|la2o3|ceo2|nd2o3|pr6o11|y2o3|tb4o7|dy2o3)(?![a-z0-9])/i.exec(String(h == null ? '' : h).replace(/_/g, ' ')); return m ? m[1].toLowerCase() : ''; }
  function analyte(h) { return /(^|[^a-z])(au|ag|cu|zn|pb|ni)?[ _-]*(eq|equiv\w*|cut|capp?ed|topcut)([^a-z]|$)/i.test(h) ? '' : element(h) || oxide(h); }
  function bent(a, b) { return Math.acos(Math.max(-1, Math.min(1, H.dir(a.dip, a.az).reduce(function (s, v, i) { return s + v * H.dir(b.dip, b.az)[i]; }, 0)))) / RAD; }
  function known(h) { var k = role(h); return !!k && (Object.keys(ROLE).some(function (r) { return named(r, k); }) || SAMPLE2.test(k) || !!analyte(h)); }
  // "Top (m)", "Este_m", "Elev (usft)": the name without its unit of length
  function role(h) { var s = plain(h).trim(), q = s.replace(/\s*[(\[]\s*(m|ft|us ?-?ft|feet|foot|met(er|re)s?|masl|final|['\u2032\u2019])\s*[)\]]\s*$|[ _.](m|ft|usft|feet|met(er|re)s?)$|\s*['\u2032\u2019]$/i, ''); return norm(q || s); }
  function heads(c) { var n = 0; if (!c) return 0; for (var i = 0; i < c.length; i++) { if (!filled(c[i])) continue; if (num(c[i]).n != null) return -1; if (known(c[i])) n++; } return n; }  // names that we know in a row without numbers

  var UNIT_CELL = /^\(?(ppm|ppb|ppt|%|pct|percent|g\/t|gpt|g\/tonne|mg\/kg|oz\/(t|st|ton|tonne)|opt|kg|m|ft|deg|degrees|\u00b0|metres|meters|feet)\)?$/i;
  function makeTable(name, raw) {
    var tidy = function (c) { return String(c == null ? '' : c).replace(/\s+/g, ' ').trim(); }, cells = function (i) { return Array.from(raw[i] || [], tidy); }, i, k, at = 0, top = 0, hits, numbers, skip = raw.skip || 0;
    // The heading is the first of the top 40 rows with the most column names we know, and not a row of numbers.
    for (i = 0; i < Math.min(40, raw.length); i++) {
      hits = numbers = 0; (raw[i] || []).forEach(function (c) { if (!filled(c)) return; if (num(c).n != null) numbers++; else if (known(c)) hits++; });
      if (hits > top && hits >= numbers) { top = hits; at = i; }
    }
    var headers = cells(at), rows = [], first = at + 1, over = at ? cells(at - 1) : [], right = over.slice(), words = over.filter(Boolean);
    // Some headings stand in two rows: "Hole" over "ID", "Coordinates" over "East", "Depth" over "(m)".
    if (words.length > 1 && words.some(function (w) { return w !== words[0]; }) && !words.some(function (w) { return num(w).n != null; })) {
      for (k = 1; k < headers.length; k++) if (!over[k]) over[k] = over[k - 1] || '';
      headers = headers.map(function (h, k) { var u = over[k] || ''; return known(h) || !u ? h : h ? known(u + ' ' + h) ? u + ' ' + h : h : known(right[k]) ? right[k] : ''; });
    }
    for (var last = first + 3; first < last && raw[first]; first++) { // and the units, or the second half of the names, in the row below
      var line = cells(first), full = line.filter(Boolean);
      if (!full.length || (full.length < 2 && !UNIT_CELL.test(full[0])) || full.some(function (c) { return num(c).n != null; }) || !full.some(function (c) { return UNIT_CELL.test(c) || known(c); })) break;
      line.forEach(function (c, k) {
        var h = headers[k] || ''; if (!c || norm(c) === norm(h) && c !== '%') return;
        if (UNIT_CELL.test(c)) headers[k] = (h + ' ' + c).trim(); else if (element(c) && !element(h)) headers[k] = known(h) || !h ? c : c + ' ' + h; else if (known(c) && !analyte(h)) headers[k] = c; else if (h && known(h + ' ' + c)) headers[k] = h + ' ' + c;
      });
    }
    for (i = 0; i < headers.length; i++) headers[i] = headers[i] || '';
    for (i = first; i < raw.length; i++) if (raw[i] && raw[i].some(filled)) rows.push({ line: i + 1 + skip, c: raw[i] });
    var t = { name: name, headers: headers, rows: rows, col: {}, values: [], offer: [], codes: [], comma: false, note: '', fate: null }, used = {}, N = headers.map(role);
    // Is the comma a decimal sign? "0,523", "12,5" and "500000,523" say yes. "1,500" alone does not say. Cells that Excel keeps as numbers say nothing.
    var some = rows.slice(0, 400), dc = 0, dp = 0, open = 0, dots = 0, multi = 0, signs = 0;
    rows.every(function (r, i) { r.c.forEach(function (c) { if (typeof c !== 'string' || c.indexOf(',') < 0 && c.indexOf('.') < 0) return; signs++; c = minus(c.trim()); if (/^-?\d{1,3}(\.\d{3}){2,}$/.test(c)) multi++; if (/^-?\d+,\d{1,2}$|^-?\d+,\d{4,}$|^-?0\d*,\d+$|^-?\d{4,},\d+$|^-?\d{1,3}([. \u00a0\u2009\u202f]\d{3})+,\d+$/.test(c)) dc++; else if (/^-?\d{1,3},\d{3}$/.test(c)) open++; else if (/^-?[1-9]\d{0,2}(\.\d{3})+$/.test(c)) dots++; else if (/^-?\d+\.\d+$|^-?\d{1,3}(,\d{3})+\.\d+$/.test(c)) dp++; }); return i < 400 || signs < 3000; });
    t.comma = dc > dp + dots || (dp === 0 && (dc > 0 || (open > 0 && raw.delim === ';'))); if (multi && !dp && !open) t.comma = true; if (t.comma && dots && !dp) t.comma = 2; t.dots = !t.comma && dots && !dp; dp += dots;
    if (open && !t.comma && !dp) t.note = 'Numbers such as 1,500 were read as 1500. If the comma is a decimal sign, save the file with points.';
    var idx = function (role, re2) { for (var f = 0; f < 2; f++) for (var k = 0; k < N.length; k++) if (!used[k] && (f ? named(role, N[k]) : ROLE[role].test(N[k])) && (!re2 || re2.test(N[k]))) return k; return -1; };
    var set = function (role, k) { if (k >= 0) { used[k] = 1; t.col[role] = k; } return k >= 0; }, take = function (role, re2) { return set(role, idx(role, re2)); };
    var holds = function (k) { return k >= 0 && rows.some(function (r) { return num(r.c[k], t.comma).n != null; }); };
    take('hole');
    // A collar table can hold "End depth", or start and end dates. Those are not From and To.
    var metres = function (k) { var ok = 0, all = 0; if (k < 0) return false; some.forEach(function (r) { var v = num(r.c[k], t.comma); if (v.n != null || v.q) { all++; if (v.n != null && v.n < 20000) ok++; } }); return !all || ok / all > 0.5; };
    var fk = idx('from'), tk = idx('to'), xy = idx('east') >= 0 && idx('north') >= 0;
    if (!xy || (metres(fk) && metres(tk))) { set('from', fk); set('to', tk); }
    take('sample') || set('sample', SAMPLE2 && N.findIndex(function (n, k) { return !used[k] && SAMPLE2.test(n); })); take('dip', /dip|plunge|plong|pendage|mergulho|buzam/) || take('dip');
    var az = []; N.forEach(function (h, k) { if (!used[k] && named('az', h)) az.push([/true|grid|nat|utm|corr|tn$|gn$|nad/.test(h) ? 0 : /mag|mn$/.test(h) ? 2 : 1, k]); });
    az.sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; }); if (az.length) { set('az', az[0][1]); if (az[0][0] === 2) t.note = 'The azimuths in this table are magnetic. To turn them to grid north, type the correction under "How we read the angles".'; }
    // Metres before degrees, when a table has both and the metres are filled in.
    var sides = ['east', 'north'].map(function (role) { var l = []; N.forEach(function (n, k) { if (!used[k] && named(role, n)) l.push(k); }); return { all: l, m: l.filter(function (k) { return !DEGREES.test(N[k]); }), d: l.filter(function (k) { return DEGREES.test(N[k]); }) }; });
    var metric = sides[0].m.length && sides[1].m.length && (!sides[0].d.length || holds(sides[0].m[0]) && holds(sides[1].m[0]));
    sides.forEach(function (s, i) { var l = metric ? s.m : s.d.length && sides[1 - i].d.length ? s.d : s.all; if (l.length) set(i ? 'north' : 'east', l[0]); });
    // 345.678 and 412.850: three digits behind every point can also be thousands. Only the person knows.
    if (t.dots && t.col.east != null && t.col.north != null && [t.col.east, t.col.north].every(function (k) { var n = 0; return rows.every(function (r) { var v = r.c[k]; if (!filled(v)) return true; n++; return typeof v === 'string' && /^-?[1-9]\d{0,2}\.\d{3}$/.test(v.trim()); }) && n; })) t.note = 'East and north such as ' + String(rows[0].c[t.col.east]).trim() + ' were read with the point as a decimal sign. If it separates the thousands, save the file without it: the holes would stand 1,000 times too close together.';
    if (metric && sides[0].d.length && sides[1].d.length) t.both = headers[sides[1].d[0]] + ' and ' + headers[sides[0].d[0]];
    take('rl');
    var c = t.col, has = function (r) { return c[r] != null; };
    if (has('from') && has('to')) {
      if (has('hole') && has('east') && has('north')) { // everything on one sheet: the collar in every row of the samples. One row for each hole: a collar table with the start and the end of drilling
        var ids = dict(), n = 0; rows.forEach(function (r) { var id = String(r.c[c.hole] == null ? '' : r.c[c.hole]).trim(); if (id && !ids[id]) { ids[id] = 1; n++; } }); take('total');
        if (n > rows.length * 0.8) { if (c.total == null) c.total = c.to; delete c.from; delete c.to; t.type = 'collar'; return t; } t.flat = true;
      }
      sort(t, used, idx, name);
    }
    else if (has('east') && has('north') && has('hole')) { take('total'); t.type = 'collar'; }
    else if ((has('dip') || has('az')) && (has('hole') || has('dip') && has('az') && idx('depth') >= 0)) {
      take('depth'); t.type = 'survey';
      var said = 0; some.forEach(function (r) { if (r.c.some(function (v) { return typeof v !== 'number' && /\b(joint|vein|veinlet|fault|foliation|bedding|contact|fracture|shear|cleavage|jnt|vn|flt|fol)\b/i.test(String(v == null ? '' : v)); })) said++; });
      // Neighbouring readings that point in quite different directions are joints or veins, not a drill hole.
      var turns = [], prev = dict(); rows.slice(0, 5000).forEach(function (r) { var id = String(r.c[c.hole]), a = { dip: degrees(r.c[c.dip], 'dip'), az: degrees(r.c[c.az], 'az') }; if (a.dip !== a.dip || a.az !== a.az) return; if (prev[id]) turns.push(bent(prev[id], a)); prev[id] = a; });
      if ((turns.length >= 5 && median(turns) > 15) || N.some(function (h) { return /^(alpha|beta|strike|dipdir\w*|struct\w*|vein\w*|joint\w*|fract\w*|foliation)/.test(h); }) || (said > 2 && said / some.length > 0.2)) { t.type = 'skip'; t.note = 'This looks like structure readings, not downhole surveys, so it is left out.'; }
    }
    else { t.type = 'skip'; t.note = has('sample') ? 'Lab results without hole, From and To cannot be placed on a hole, so this table is left out.' : 'We did not recognise this table, so it is left out. Choose what it holds.'; }
    if (open && !t.comma && !dp && t.values.some(function (k) { var n = 0; return /^(au|pt|pd)$/.test(analyte(headers[k])) && /^(ppm|g\/t|)$/.test(unitOf(headers[k])) && rows.every(function (r) { var v = r.c[k]; if (!filled(v)) return true; n++; return typeof v === 'string' && /^[<>]?\s*\d{1,3},\d{3}$/.test(v.trim()); }) && n > 2; })) { t.comma = true; t.note = 'Numbers such as 1,049 were read as 1.049: as 1049 the gold would be too high in every sample.'; }
    if (t.type === 'survey' && c.depth == null) { t.type = 'skip'; t.note = 'No depth column found, so this table is left out. Choose what it holds.'; }
    return t;
  }
  // A table with From and To: samples or a log? Which columns are results, which are codes, and which numbers are only offered?
  function sort(t, used, idx, name) {
    var c = t.col, code = idx('code', LITH), graded; if (code < 0) code = idx('code'); if (code >= 0) { c.code = code; used[code] = 1; }
    t.values = valueColumns(t, used, NOT_VALUE); graded = t.values.some(function (k) { return analyte(t.headers[k]); });
    t.type = graded || (c.sample != null && c.code == null) ? 'assay' : 'log'; regrade(t);
    if (/intercept|signif|highlight/i.test(name) || (t.rows.length < 300 && t.rows.filter(function (r) { return r.c.some(function (v) { return typeof v !== 'number' && /^incl(uding)?\.?$/i.test(String(v == null ? '' : v).trim()); }); }).length >= Math.max(1, t.rows.length * 0.05))) { t.type = 'skip'; t.note = 'This looks like a table of reported intercepts, so it is left out.'; }
  }
  // The columns that hold numbers. A column named after a metal is one as soon as it holds a single number, whatever else stands in it.
  function valueColumns(t, used, not) {
    var out = [], n = t.rows.length, step = Math.max(1, Math.floor(n / 1500));
    t.headers.forEach(function (h, k) {
      if (used[k] || !h) return; if (refused(h, not)) { if (analyte(h) && unitOf(h) && not === NOT_VALUE) (t.left = t.left || []).push(h); return; } var i, v, have = 0, full = 0, metal = !!analyte(h);
      for (i = 0; i < n; i += step) { v = num(t.rows[i].c[k], t.comma); if (v.n != null) have++; if (v.n != null || v.q) full++; }
      for (i = 0; metal && !have && i < n; i++) if (num(t.rows[i].c[k], t.comma).n != null) have = full = 1;
      if (metal ? have : full && have / full > 0.5) out.push(k);
    });
    return out;
  }
  // The columns of a log that hold words of which many come again: rock, alteration, weathering. [column, how likely it is the rock]
  function codeColumns(t, used) {
    var out = [], rows = t.rows, step = Math.max(1, Math.floor(rows.length / 1500));
    t.headers.forEach(function (h, k) {
      var n = norm(h), usual = ROLE.code.test(n), i, s, seen = dict(), kinds = 0, full = 0, words = 0, long = 0; if (used[k] || !n || (!usual && wordsOf(h).some(function (w) { return NOT_CODE.test(w); }))) return;
      for (i = 0; i < rows.length; i += step) { s = rows[i].c[k]; if (!filled(s)) continue; full++; if (typeof s === 'number' || num(s, t.comma).n != null) { if (!usual) continue; } s = String(s).trim().toLowerCase(); if (UNIT_CELL.test(s) || ERROR.test(s)) continue; words++; long += s.length; if (!seen[s]) { seen[s] = 1; kinds++; } }
      if (!words || words < full * 0.6 || (kinds < 2 && words > 5 && !usual) || long / words > 28 || kinds > Math.max(12, Math.min(80, words * 0.6))) return;
      out.push([k, usual && LITH.test(n) ? 0 : usual ? 1 : GEOLOGY.test(n) ? 2 : 3]);
    });
    return out;
  }
  // after a change by hand, and at the start: which columns hold numbers to draw, which are only offered, which hold codes
  function regrade(t) {
    var used = {}, all, best, c = t.col; Object.keys(c).forEach(function (r) { used[c[r]] = 1; }); t.values = []; t.offer = []; t.codes = []; if (t.type !== 'assay' && t.type !== 'log') return;
    if (t.type === 'log') {
      all = codeColumns(t, used); best = all.slice().sort(function (a, b) { return a[1] - b[1] || a[0] - b[0]; })[0];
      if (best && !(t.hand && t.hand.code) && (c.code == null || /^descr/.test(norm(t.headers[c.code])))) { if (c.code != null) delete used[c.code]; c.code = best[0]; used[best[0]] = 1; t.guess = best[1] > 1; }
      t.codes = all.map(function (q) { return q[0]; }).filter(function (k) { return k !== c.code; }).slice(0, 5); t.codes.forEach(function (k) { used[k] = 1; });
      t.values = valueColumns(t, used, NOT_MEASURED); return;
    }
    t.values = valueColumns(t, used, NOT_VALUE); all = valueColumns(t, used, NOT_MEASURED);
    if (t.values.some(function (k) { return analyte(t.headers[k]); })) t.values = t.values.filter(function (k) { return analyte(t.headers[k]) || unitOf(t.headers[k]); });
    t.offer = all.filter(function (k) { return t.values.indexOf(k) < 0; });
  }

  // ------------------------------------------------------------------ from a file to tables
  // Two tables on one sheet: one below the other with an empty row between them, or side by side with an empty column. Gives [rows, words for the name].
  function pieces(raw) {
    var starts = [], blank = true, first = '', out = [], j, c;
    for (j = 0; j < raw.length; j++) {
      c = raw[j]; if (!c || !c.some(filled)) { blank = true; continue; }
      if ((blank || j < 40 && !first) && heads(c) >= 3) { if (!first) first = c.map(norm).join('|'); else if (blank && c.map(norm).join('|') !== first) starts.push(j); }
      blank = false;
    }
    [0].concat(starts).forEach(function (a, i) {
      var part = i || starts.length ? raw.slice(a, starts[i] || raw.length) : raw, at = 0, top = 0, n, k, groups = [], open; part.skip = a; part.delim = raw.delim;
      for (j = 0; j < Math.min(40, part.length); j++) { n = heads(part[j]); if (n > top) { top = n; at = j; } }
      c = part[at] || []; // side by side: a column with nothing in it, and then a heading for the hole again
      for (k = 0, open = true; k < c.length; k++) {
        if (!filled(c[k]) && !part.some(function (r) { return r && filled(r[k]); })) { open = true; continue; }
        if (open && (!groups.length || ROLE.hole.test(norm(c[k])) && heads(c.slice(k, k + 4)) >= 2)) groups.push(k); open = false;
      }
      if (groups.length < 2) { out.push([part, a ? ', row ' + (a + 1) : '']); return; }
      groups.forEach(function (k, g) { var q = part.map(function (r) { return r ? r.slice(g ? k : 0, groups[g + 1] || r.length) : r; }), s = '', m = k + 1; q.skip = a; q.delim = raw.delim; while (m) { s = String.fromCharCode(65 + (m - 1) % 26) + s; m = Math.floor((m - 1) / 26); } out.push([q, g ? ', column ' + s : a ? ', row ' + (a + 1) : '']); });
    });
    return out;
  }
  // Text files whose columns are kept apart by blanks only.
  function blanks(rows) {
    var text = rows.filter(function (r) { return r.some(filled); }), cut = function (s) { return (String(s).match(/"[^"]*"|\S+/g) || []).map(function (q) { return q.replace(/^"|"$/g, ''); }); }, n;
    if (text.length < 2 || text.slice(0, 50).some(function (r) { return r.length > 1; })) return rows;
    n = text.slice(0, 50).map(function (r) { return cut(r[0]).length; }).sort(function (a, b) { return a - b; }); n = n[n.length >> 1]; if (n < 3) return rows;
    return rows.map(function (r) { return cut(r[0]); });
  }
  var OLD = 'this is the old Excel format. Save it as .xlsx first';
  // One file with tables. Gives the list of tables; list.empty names the sheets that hold nothing. Errors say what to do.
  async function open(name, buf, G) {
    var b = new Uint8Array(buf, 0, Math.min(8, buf.byteLength)), start = String.fromCharCode.apply(null, b), out = [], sheets, dry, xl = /\.(xls[xmb]?|xlt[xm])$/i.test(name); out.empty = [];
    function stop(w) { throw new Error(w); }
    if (start.slice(0, 4) === '%PDF') stop('this is a PDF, not an Excel or CSV file. Ask for the tables themselves');
    if (xl) {
      if (/\.xlsb$/i.test(name)) stop('this is the binary form of Excel. Save it as .xlsx first');
      if (b[0] === 0xD0 && b[1] === 0xCF) stop(/\.xls$/i.test(name) ? OLD : 'it is locked with a password, or it is an old Excel file with a new name. Open it in Excel and save it as .xlsx without a password');
      if (start.slice(0, 2) !== 'PK') stop(/\.xls$/i.test(name) ? OLD : 'this is not an Excel file, whatever its name says. Open it in the program that it comes from and save it as .xlsx or CSV');
      try { sheets = await G.readXlsx(buf, true); } catch (e) { stop(e.code === 'not-xlsx' ? 'there is no Excel workbook inside' : e.code === 'method' ? e.message : 'the file is damaged or only a part of it was saved. Open it in Excel and save it again'); }
    } else { sheets = blanks(G.parseDelimited(G.decode(buf))); sheets = [{ name: name, rows: sheets }]; }
    sheets.forEach(function (s) {
      var rows = s.rows, n = 0, over = {}, i; for (i = 0; i < rows.length && n < 2; i++) if (rows[i] && rows[i].some(filled)) n++;
      if (n < 2) { out.empty.push((xl ? 'The sheet "' + s.name + '"' : name) + (n ? ' has a heading and nothing below it' : ' is empty')); return; }
      (s.merged || []).forEach(function (q) { // a merged cell is one value for all the rows that it covers
        var v = (rows[q[0]] || [])[q[1]], r, k = q[1]; if (q[2] <= q[0] || !filled(v)) return;
        for (r = q[0] + 1; r <= q[2] && r < rows.length; r++) { if (!rows[r] || !rows[r].some(filled)) continue; while (rows[r].length < k) rows[r].push(''); if (!filled(rows[r][k])) { rows[r][k] = v; over[r + 1] = 1; } }
      });
      pieces(rows).forEach(function (p) { var t = makeTable(s.name + p[1], p[0]); if (!t.rows.length) { out.empty.push('The sheet "' + t.name + '" has a heading and nothing below it'); return; } t.file = name; t.sheet = s.name.replace(/\.\w{1,4}$/, ''); t.over = t.rows.filter(function (r) { return over[r.line]; }).length; out.push(t); });
    });
    // Columns without a single value can be formulas whose results were never stored: a program wrote the file, not Excel.
    dry = xl && out.filter(function (t) { return t.type !== 'skip' && t.headers.some(function (h, k) { return h && known(h) && !t.rows.some(function (r) { return filled(r.c[k]); }); }); });
    if (dry && dry.length && G.unzip) {
      sheets = await G.unzip(buf, function (n) { return /worksheets\/[^/]+\.xml$/i.test(n); }); var n = 0, dec = new TextDecoder();
      Object.keys(sheets).forEach(function (k) { dec.decode(sheets[k]).replace(/<(?:\w+:)?c(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?c>/g, function (_, x) { if (/<(?:\w+:)?f[\s>/]/.test(x) && !/<(?:\w+:)?v(?:\s[^>]*)?>[^<]/.test(x)) n++; return ''; }); });
      if (n) dry.forEach(function (t) { t.dry = n; });
    }
    if (!out.length) stop(out.empty.length === 1 && !xl ? 'it has no rows' : 'it has no table with rows');
    return out;
  }

  // ------------------------------------------------------------------ degrees to metres: UTM on WGS 84
  // Series of Krueger to the sixth order, better than a millimetre inside a zone.
  function utm(lat, lon, zone, south) { // south: for all holes the same half of the earth, so that a project on the equator stays in one piece
    var f = 1 / 298.257223563, n = f / (2 - f), e = Math.sqrt(f * (2 - f)), k = 0.9996 * 6378137 / (1 + n) * (1 + n * n / 4 + Math.pow(n, 4) / 64 + Math.pow(n, 6) / 256), p = [n, n * n, Math.pow(n, 3), Math.pow(n, 4), Math.pow(n, 5), Math.pow(n, 6)];
    var a = [p[0] / 2 - 2 * p[1] / 3 + 5 * p[2] / 16 + 41 * p[3] / 180 - 127 * p[4] / 288 + 7891 * p[5] / 37800, 13 * p[1] / 48 - 3 * p[2] / 5 + 557 * p[3] / 1440 + 281 * p[4] / 630 - 1983433 * p[5] / 1935360, 61 * p[2] / 240 - 103 * p[3] / 140 + 15061 * p[4] / 26880 + 167603 * p[5] / 181440, 49561 * p[3] / 161280 - 179 * p[4] / 168 + 6601661 * p[5] / 7257600, 34729 * p[4] / 80640 - 3418889 * p[5] / 1995840, 212378941 * p[5] / 319334400];
    var s = Math.sin(lat * RAD), l = (lon - (zone * 6 - 183)) * RAD, t = Math.sinh(Math.atanh(s) - e * Math.atanh(e * s)), x = Math.atan2(t, Math.cos(l)), y = Math.asinh(Math.sin(l) / Math.sqrt(t * t + Math.cos(l) * Math.cos(l))), X = x, Y = y;
    a.forEach(function (c, i) { var j = 2 * (i + 1); X += c * Math.sin(j * x) * Math.cosh(j * y); Y += c * Math.cos(j * x) * Math.sinh(j * y); });
    return [500000 + k * Y, k * X + ((south === undefined ? lat < 0 : south) ? 1e7 : 0)];
  }

  // ------------------------------------------------------------------ rock colours
  // Common habits of geological maps where the name or a usual code tells the rock, then the plain list. Every one can be changed.
  // Kept paler than the grade colours, because both can be on the screen at once.
  var FAMILIES = [
    [/^(overburden|till|soil|topsoil|sand(?!st)|gravel|clay(?!st)|casing|mortterrain|quaternary|glacial|alluv|collu|laterite|saprol)|^(ovb|ovbd|obd|ob|cas|mt|qt|sap|lat)\d*$/, ['#8f8580', '#b2a9a4', '#6e655f']],
    [/^(quartzvein|quartzvn|qtzv|quartz$|veine?|vein)|^(qv|qvn|qtz|qz|vn|vnqz|vqz|qzv)\d*$/, ['#f3f0e9', '#ccc9c2']],
    [/fault|shear|gouge|mylonit|cisaill|faille/, ['#d08a45', '#ecb584', '#a9661a']], [/^(flt|fz|sz|sh?z|gg)\d*$/, ['#d08a45', '#ecb584', '#a9661a']], [/graphit|^(gph|grph)\d*$/, ['#676a6d', '#8b8d90']],
    [/ultramaf|komati|peridot|dunit|serpentin|pyroxen|^(um|umf|umv|kom|per|dun|serp|srp|v4|i4|pyx)\w?$/, ['#a390d2', '#c7b9ed', '#7f6cab']],
    [/diabas|dolerit|dyke|dike|lampro|^(dia|diab|dol|dyk|dk|lamp|lam|i3b)\d*$/, ['#a5543c', '#bf806c']],
    [/gabbro|diorit(?!e?porph)|maficintru|^(gab|gb|gbo|dio|di|mi|i3|i3a|i2)\d*$/, ['#1f7189', '#5d93a5']],
    [/basalt|andesit|^mafic|maficvolc|^(bas|mv|mvo|v3|v3b|v2|and|bslt|maf)\d*$/, ['#6db062', '#9fca98', '#4c8343']],
    [/rhyol|dacit|felsicvolc|felsictuff|^tuff|^felsicv|^(rhy|ryo|fv|fvo|dac|v1|tuf|tf|lt|xt)\d*$/, ['#dcc88c', '#eedfb2', '#b5a267']],
    [/granit|granod|tonal|syenit|monzo|pegmat|porphyr|felsic|^(gra|grd|grn|gd|ton|syn|sye|mon|peg|por|qfp|fp|qp|fi|i1)\d*$/, ['#e59bb3', '#f6c9d7', '#bd768e']],
    [/ironform|formationdefer|^chert|^(if|bif|fmt|cht|chrt)\d*$/, ['#9c4f82', '#b87ba2']],
    [/sandst|clayst|shale|mudst|silt|wacke|argill|conglom|limest|dolom|marble|quartzit|schist|sediment|phyllit|^(sed|ss|sst|sh|mds|mst|slt|wke|gwk|gw|arg|cgl|cong|lst|ls|ms|s\d)\w?$/, ['#93bbe8', '#c2dcf7', '#6f95c1']]
  ];
  function rockColours(codes, fixed) {
    var used = {}, spare = H.rocks.slice(), h = 20; fixed = Object.assign(dict(), fixed);
    codes.forEach(function (c) { if (fixed[c.code]) used[c.colour = fixed[c.code]] = 1; });
    codes.forEach(function (c) {
      if (fixed[c.code]) return;
      var key = norm(c.code), f = FAMILIES.filter(function (q) { return q[0].test(key); })[0], x = f && f[1].filter(function (q) { return !used[q]; })[0];
      if (!x && c.other) x = '#77838a';
      while (!x && spare.length) { var s = spare.shift(); if (!used[s]) x = s; }
      if (!x) { h = (h + 137.5) % 360; var m = function (k) { var a = (k + h / 30) % 12, l = 0.45 + (Math.round(h) % 3) * 0.1; return Math.round(255 * (l - 0.24 * Math.max(-1, Math.min(a - 3, 9 - a, 1)))).toString(16).padStart(2, '0'); }; x = '#' + m(0) + m(8) + m(4); }
      used[x] = 1; c.colour = x;
    });
    return codes;
  }

  // ------------------------------------------------------------------ from tables to a model
  var ORDER = ['au', 'cu', 'ni', 'zn', 'li2o', 'li', 'u3o8', 'u', 'treo', 'ag', 'pb', 'co', 'mo', 'w', 'wo3', 'sn', 'fe', 'pt', 'pd'];
  var PPM = { ppb: 0.001, ppm: 1, 'g/t': 1, '%': 10000, 'oz/ton': 34.2857, 'oz/tonne': 31.1035 }, WORD = { ft: 'feet', m: 'metres' };
  function some(list) { return list.slice(0, 5).join(', ') + (list.length > 5 ? ' and ' + (list.length - 5).toLocaleString('en') + ' more' : ''); }
  function many(n, one, more) { return n.toLocaleString('en') + ' ' + (n === 1 ? one : more || one + 's'); }
  function feet(h) { return /(^|[^a-z])(us)?(ft|feet|foot)([^a-z]|$)|[a-z](_|\.)?ft$|[a-z\s(\[]\s*['\u2032\u2019]\s*[)\]]?\s*$/i.test(String(h || '')); }
  function inUnit(h) { return feet(h) ? 'ft' : /(^|[^a-z])(m|met(er|re)s?|masl)([^a-z]|$)/i.test(plain(h)) ? 'm' : ''; }
  function title(t) { return t.name.replace(/\.\w{1,5}$/, ''); }
  // The heading without its unit, and gold as au: columns with the same bare name hold the same thing.
  function bare(h) {
    return norm(plain(h).replace(/_/g, ' ').replace(/[(\[]?\s*\b(ppm|ppb|ppt|pct|percent|g\/t(onne)?|gpt|g t|gt|mg\/kg|opt|oz\/t\w*)\b\s*[)\]]?/gi, ' ')).replace(/(ppm|ppb|pct|gpt|%)$/, '').replace(/^(gold|silver|copper|zinc|lead|nickel|lithium)/, function (m) { return NAMES[m]; });
  }
  // What became of every row and every column of a table, in one or two sentences.
  function account(t) {
    var f = t.fate, l, used = {}, no = [], off = [], s, n = function (v) { return v.toLocaleString('en'); }; if (!f) return '';
    l = Object.keys(f.out).sort(function (a, b) { return f.out[b] - f.out[a]; });
    s = many(t.rows.length, 'row') + (l.length ? ': ' + n(f.used) + ' used. Not used: ' + l.map(function (w) { var q = t.lost[w]; return n(f.out[w]) + ' ' + w + ' (' + (f.out[w] === 1 ? 'row ' : 'rows ') + q.slice(0, 5).join(', ') + (f.out[w] > 5 ? ' and more' : '') + ')'; }).join('; ') : t.rows.length === 1 ? ', used' : ', all used') + '.';
    if (!t.full) t.full = t.headers.map(function (h, k) { return t.rows.some(function (r) { return filled(r.c[k]); }); });
    Object.keys(t.col).forEach(function (r) { if ((t.idle || []).indexOf(r) < 0) used[t.col[r]] = 1; }); (t.loaded || []).concat(t.codes || []).forEach(function (k) { used[k] = 1; });
    t.headers.forEach(function (h, k) { if (used[k] || !t.full[k]) return; (t.values.concat(t.offer || []).indexOf(k) >= 0 ? off : no).push(h || 'column ' + (k + 1) + ', which has no heading'); });
    if (off.length) s += ' Numbers not loaded: ' + off.slice(0, 12).join(', ') + (off.length > 12 ? ' and ' + (off.length - 12) + ' more' : '') + '.';
    if (no.length) s += ' Columns not used: ' + no.slice(0, 12).join(', ') + (no.length > 12 ? ' and ' + (no.length - 12) + ' more' : '') + '.';
    return s;
  }
  // Intervals of one hole, [from, to, value, ...], put in order so that no two lie over each other: the shorter one wins, of two equal ones the first.
  // tell(kind, number) hears 'twice' (the same From and To again), 'hidden' (all of it lies under others) and 'under' (a part of it does). Pieces that differ by less than about 1 cm are rounding.
  function settle(l, tell) {
    var n = l.length / 3, ix = [], i, clear = true, q = [], a, z, to;
    for (i = 0; i < n; i++) { ix.push(i); if (i && l[i * 3] < l[i * 3 - 2] - 1e-9) clear = false; } if (clear) return l;
    ix.sort(function (x, y) { return l[x * 3] - l[y * 3] || l[x * 3 + 1] - l[y * 3 + 1] || x - y; });
    for (a = 0; a < n; a = z) { // one group of intervals that touch each other's metres
      to = l[ix[a] * 3 + 1]; for (z = a + 1; z < n && l[ix[z] * 3] < to - 1e-9; z++) to = Math.max(to, l[ix[z] * 3 + 1]);
      if (z === a + 1) q.push(l[ix[a] * 3], l[ix[a] * 3 + 1], l[ix[a] * 3 + 2]); else sweep(ix.slice(a, z));
    }
    function sweep(g) {
      var cut = [], live = [], p, k = 0, w, len, last = -1, seen = {}, gone = {}, j; g.forEach(function (x) { cut.push(l[x * 3], l[x * 3 + 1]); }); cut.sort(function (x, y) { return x - y; }); cut = cut.filter(function (v, i) { return !i || v > cut[i - 1] + 1e-9; });
      for (p = 0; p < cut.length - 1; p++) {
        while (k < g.length && l[g[k] * 3] < cut[p] + 1e-9) live.push(g[k++]); w = -1; len = 0;
        for (j = live.length - 1; j >= 0; j--) { if (l[live[j] * 3 + 1] < cut[p + 1] - 1e-9) { live.splice(j, 1); continue; } var m = l[live[j] * 3 + 1] - l[live[j] * 3]; if (w < 0 || m < len - 1e-9 || (m < len + 1e-9 && live[j] < w)) { w = live[j]; len = m; } }
        if (w < 0) { last = -1; continue; }
        if (w === last) q[q.length - 2] = cut[p + 1]; else q.push(cut[p], cut[p + 1], l[w * 3 + 2]); seen[w] = (seen[w] || 0) + cut[p + 1] - cut[p]; last = w;
      }
      g.forEach(function (x) { var d = l[x * 3 + 1] - l[x * 3] - (seen[x] || 0), key = l[x * 3] + ' ' + l[x * 3 + 1]; if (gone[key]) tell('twice', x, gone[key] - 1); else if (!seen[x]) tell('hidden', x); else if (d > 0.0105) tell('under', x); gone[key] = gone[key] || x + 1; });
    }
    return q;
  }
  /* o = {dip: {table name: 'auto' | 'up' | 'down' | 'vertical' | 'every'}, add: degrees for every azimuth, far: draw holes that lie far away too,
          unit: 'm' | 'ft' | 'deg' for the coordinates, dunit: 'm' | 'ft' for depths, use: keys of the number columns to load, colours: {code: '#rrggbb'}}
     dip: 'up' = the usual sign, negative is down; 'down' = positive is down; 'vertical' = angle from vertical, 0 is straight down; 'every' = every hole goes down, whatever the sign.
     Nothing gets lost in silence: every row of every table is counted in t.fate, as used or under the reason why not, and every number of a loaded column in columns[].fate. */
  function build(tables, o) {
    o = o || {};
    var notes = [], T = { collar: [], survey: [], assay: [], log: [] }, holes = [], byId = dict(), byKey = dict(), read = { dip: [] }, unit, dunit, usual, k, zone = 0, heads, lists;
    function say(kind, text, names) { notes.push({ kind: kind, text: text + (names && names.length ? ': ' + some(names) : '') + '.', names: names || [] }); }
    function get(t, r, role) { return t.col[role] == null ? NONE : num(r.c[t.col[role]], t.comma); }
    function str(t, r, role) { var c = t.col[role]; return c == null || r.c[c] == null ? '' : String(r.c[c]).trim(); }
    function ang(t, r, role) { var c = t.col[role], v = c == null ? null : r.c[c], n; if (!filled(v)) return NONE; n = degrees(v, role); return n === n ? { n: n, q: '' } : WORDS; }
    function lose(t, r, why) { var f = t.fate; f.used--; f.out[why] = (f.out[why] || 0) + 1; (t.lost[why] = t.lost[why] || []).length < 9 && t.lost[why].push(r.line); }
    tables.forEach(function (t) { t.fate = null; t.lost = {}; t.idle = []; t.loaded = []; t.only = ''; if (T[t.type]) { T[t.type].push(t); t.fate = { used: t.rows.length, out: {} }; } });
    lists = T.assay.concat(T.log); heads = T.collar.length ? T.collar : lists.filter(function (t) { return t.flat && t.col.east != null && t.col.north != null; });
    var out = { notes: notes, tables: T, read: read, holes: holes, columns: [], data: null, why: '' };
    function stop(why) { out.why = why; tables.forEach(function (t) { t.fate = null; }); return out; }
    if (!heads.length) return stop('Add the collar table: one row per hole with the hole ID, east, north and elevation. Without it we do not know where the holes start.');
    if (!T.collar.length) say('info', some(heads.map(function (t) { return t.name; })) + ': the first row of each hole was taken as its collar');
    lists.forEach(function (t) { if (heads.indexOf(t) < 0) t.idle = ['east', 'north', 'rl', 'total', 'dip', 'az']; });

    // units: every column in the unit of its own heading, unless the visitor chose one for all
    function ut(t, role) { return t.col[role] == null ? '' : inUnit(t.headers[t.col[role]]); }
    function xyUnit(t) { return ut(t, 'east') || ut(t, 'north'); }
    function conv(a, b) { return a === b ? 1 : a === 'ft' ? 0.3048 : 1 / 0.3048; }
    var plan = o.unit === 'm' || o.unit === 'ft' ? o.unit : '', deep = [], saidUnits = { ft: 0, m: 0 };
    unit = plan || heads.map(xyUnit).filter(Boolean)[0] || 'm';
    heads.forEach(function (t) { deep.push([t, 'total']); }); T.survey.forEach(function (t) { deep.push([t, 'depth']); }); lists.forEach(function (t) { deep.push([t, 'from'], [t, 'to']); }); deep = deep.filter(function (q) { return q[0].col[q[1]] != null; });
    deep.forEach(function (q) { var u = ut(q[0], q[1]); if (u) saidUnits[u]++; }); usual = saidUnits.ft && !saidUnits.m ? 'ft' : saidUnits.m && !saidUnits.ft ? 'm' : unit;
    dunit = o.dunit || lists.map(function (t) { return ut(t, 'from') || ut(t, 'to'); }).filter(Boolean)[0] || usual;
    function fd(t, role) { return o.dunit ? 1 : conv(ut(t, role) || ut(t, role === 'from' ? 'to' : role === 'to' ? 'from' : role) || usual, dunit); }
    deep.forEach(function (q) { if (fd(q[0], q[1]) !== 1) say('info', q[0].name + ': "' + q[0].headers[q[0].col[q[1]]] + '" is in ' + WORD[dunit === 'ft' ? 'm' : 'ft'] + ' and was turned into ' + WORD[dunit] + (lists.length ? ', the unit of From and To' : '')); });

    // collars
    var twice = [], nowhere = [], nameless = 0, twins = [], moved = 0, again = 0, quoted = [];
    function spot(t, r, role) { var v = get(t, r, role), a; if (v.n == null && v.q) { a = arc(r.c[t.col[role]]); if (a === a) return { n: a, q: 'arc' }; } return v; }
    heads.forEach(function (t) {
      var below = 0, above = 0; t.rows.forEach(function (r) { var v = get(t, r, 'total').n; if (v < 0) below++; else if (v > 0) above++; }); below = below && !above ? -1 : 1; // -100 for a hole of 100 m, in the whole table
      if (below < 0) say('info', t.name + ': the hole depths are negative, so they were read without the minus sign');
      t.rows.forEach(function (r) {
        var id = str(t, r, 'hole'), x = spot(t, r, 'east'), y = spot(t, r, 'north'), z = get(t, r, 'rl').n, total = below * get(t, r, 'total').n || null, dip, az, h, l, put = 0, other = false, arcs = x.q === 'arc' || y.q === 'arc'; x = x.n; y = y.n;
        if (!id) { if (!t.flat) { nameless++; lose(t, r, 'without a hole ID'); } return; }
        h = byId[id]; if (h && t.flat) { again++; if (x !== h.x || y !== h.y) moved++; return; }
        dip = ang(t, r, 'dip'); az = ang(t, r, 'az'); if (dip.q) quoted.push(id + ' "' + str(t, r, 'dip') + '"'); if (az.q) quoted.push(id + ' "' + str(t, r, 'az') + '"'); dip = dip.n; az = az.n;
        function near(q) { return x == null || y == null || q.x == null || Math.abs(q.x - x) + Math.abs(q.y - y) < (Math.abs(x) <= 180 && Math.abs(y) <= 90 ? 2e-5 : 2); }
        l = byKey[idKey(id)]; if (!h && l) { h = l.filter(near)[0]; if (h) byId[id] = h; else twins.push(id + ' and ' + l[0].id); } // DH-1 and DH-01 are two holes when they stand at two places
        if (h) { // a second row fills what the first one left empty
          other = !near(h);
          if (h.x == null && x != null && y != null) { h.x = x; h.y = y; h.arc = arcs; h.from.xy = t; put = 1; } if (h.z == null && z != null) { h.z = z; h.from.z = t; put = 1; } if (!(h.total > 0) && total > 0) { h.total = total; h.from.total = t; put = 1; }
          if (h.dip == null && dip != null) { h.dip = dip; h.az = az; h.from.dip = t; put = 1; } else if (h.az == null && az != null) { h.az = az; put = 1; }
          if (!put) lose(t, r, 'for a hole that has a row already'); if (!put || other) twice.push(h.id + (h.t === t ? '' : ' (' + t.name + ')')); return;
        }
        h = { id: id, x: x, y: y, z: z, total: total > 0 ? total : null, dip: dip, az: az, arc: arcs, t: t, r: r, from: { xy: t, z: t, total: t, dip: t }, sv: [], deep: 0 };
        byId[id] = h; (byKey[idKey(id)] = byKey[idKey(id)] || []).push(h); holes.push(h);
      });
    });
    if (moved > again * 0.2) return stop('East and north in ' + some(heads.map(function (t) { return t.name; })) + ' change from row to row, so they are the places of the samples and not of the collars. Add the collar table: one row per hole.');
    if (nameless) say('warn', many(nameless, 'collar row') + ' without a hole ID left out');
    if (twice.length) say('warn', many(twice.length, 'hole') + ' listed twice in the collar table, the first row was used', twice);
    if (twins.length) say('info', many(twins.length, 'pair') + ' of names that differ only in zeros, signs or capitals kept as two holes each, because they stand at different places', twins);
    if (quoted.length) say('warn', 'Angles in the collar table that are no numbers were not used', quoted);
    function gone(h, why) { h.out = why; if (!h.t.flat) lose(h.t, h.r, why); }
    var big = function (a) { return median(holes.filter(function (h) { return h[a] != null; }).map(function (h) { return Math.abs(h[a]); })) > 1000; }, bigX = big('x'), bigY = big('y');
    holes.forEach(function (h) { if (h.x == null || h.y == null || (!h.x && bigX) || (!h.y && bigY)) { h.x = null; nowhere.push(h.id); gone(h, 'without coordinates'); } });
    if (nowhere.length) say('warn', many(nowhere.length, 'hole') + ' without coordinates cannot be drawn', nowhere);

    // degrees: the headings Latitude and Longitude decide, then what the numbers look like. They are turned into metres first.
    var placed = holes.filter(function (h) { return h.x != null; }), earth = [], stray = [], CHOOSE = 'choose Degrees for "Coordinates are in" under "How we read the angles"';
    if (!plan) heads.forEach(function (t) {
      var l = placed.filter(function (h) { return h.from.xy === t; }), known = DEGREES.test(role(t.headers[t.col.east])) && DEGREES.test(role(t.headers[t.col.north])) || l.some(function (h) { return h.arc; }) || o.unit === 'deg', fits = function (h) { return Math.abs(h.x) <= 180 && Math.abs(h.y) <= 90; }, inside = l.filter(fits), spread, places = dict(), n = 0, far;
      if (!l.length) return; function range(a) { var v = l.map(function (h) { return h[a]; }); return v.reduce(function (m, q) { return Math.max(m, q); }, -1e300) - v.reduce(function (m, q) { return Math.min(m, q); }, 1e300); }
      if (!known) {
        spread = Math.max(range('x'), range('y')); l.forEach(function (h) { var q = h.x + ' ' + h.y; if (!places[q]) { places[q] = 1; n++; } });
        far = l.filter(function (h) { return /\.\d{3,}$/.test(String(h.x)) && /\.\d{3,}$/.test(String(h.y)); }).length > l.length / 2; if (xyUnit(t)) return; // far: three decimals or more
        if (spread >= 2) { if (far && inside.length === l.length) say('info', t.name + ': all coordinates are small enough to be degrees, but were read as metres of a local grid. If they are degrees, ' + CHOOSE); return; }
        if (inside.length < l.length) { if (l.every(function (h) { return Math.abs(h.x) <= 90 && Math.abs(h.y) <= 180; }) && (far || n > 1)) say('warn', t.name + ': these coordinates look like degrees with latitude and longitude swapped. They were read as metres. Swap the columns for East and North, then ' + CHOOSE); return; }
        if (!far) { if (n > 1) say('warn', t.name + ': read as metres, all collars stand within 2 m of each other. If these numbers are degrees, ' + CHOOSE); return; }
      }
      l.forEach(function (h) { (fits(h) ? earth : stray).push(h); });
    });
    if (earth.length) {
      var lon = median(earth.map(function (h) { return h.x; })), lat = median(earth.map(function (h) { return h.y; })), where = H.trim(Math.abs(lat), 2) + '\u00b0 ' + (lat < 0 ? 'S' : 'N') + ', ' + H.trim(Math.abs(lon), 2) + '\u00b0 ' + (lon < 0 ? 'W' : 'E'); zone = Math.max(1, Math.min(60, Math.floor((lon + 180) / 6) + 1));
      earth.forEach(function (h) { var q = utm(h.y, h.x, zone, lat < 0), f = conv('m', unit); h.x = q[0] * f; h.y = q[1] * f; }); out.zone = zone;
      say('info', 'The collars are in degrees, around ' + where + '. We turned them into metres, UTM zone ' + zone + ' on WGS 84, so east and north on the grid are UTM values. If that is not the right place, check the signs');
      if (Math.abs(lat) > 72) say('warn', 'The degrees put the holes near a pole (' + where + '). Latitude and longitude look swapped: check the columns for East and North');
      if (stray.length) say('warn', many(stray.length, 'hole') + ' with coordinates that are too large for degrees, in a table of degrees. ' + (stray.length === 1 ? 'It was' : 'They were') + ' read as metres', stray.map(function (h) { return h.id; }));
    }
    else if (o.unit === 'deg') say('warn', 'The numbers for east and north are too large for degrees, so they were read as ' + WORD[unit]);
    read.unit = earth.length ? 'deg' : unit; read.dunit = dunit;
    heads.forEach(function (t) { if (t.both) say('info', t.name + ': the columns ' + t.both + ' were not used, because the table has east and north too'); });
    heads.forEach(function (t) { // coordinates and elevations in another unit than the first collar table
      var f = plan || !xyUnit(t) ? 1 : conv(xyUnit(t), unit), uz = ut(t, 'rl') || (earth.length ? 'm' : plan || xyUnit(t) || unit), z = conv(uz, unit);
      placed.forEach(function (h) { if (f !== 1 && h.from.xy === t && earth.indexOf(h) < 0) { h.x *= f; h.y *= f; } h.f = h.from.z === t ? z : h.f; });
      if (f !== 1) say('info', t.name + ': east and north are in ' + WORD[xyUnit(t)] + ' and were turned into ' + WORD[unit]);
      if (z !== 1 && t.col.rl != null) say('info', t.name + ': "' + t.headers[t.col.rl] + '" is in ' + WORD[uz] + ' and was turned into ' + WORD[unit] + ', like east and north');
    });
    k = conv(dunit, unit);
    if (k !== 1) say('info', 'Depths are in ' + WORD[dunit] + ' and coordinates in ' + WORD[unit] + '. The paths were worked out with that in mind; depths are shown as you gave them');
    var mx = median(placed.map(function (h) { return h.x; })), my = median(placed.map(function (h) { return h.y; }));
    if (!earth.length && unit === 'm' && my >= 1e5 && my <= 9e5 && (mx > 3.95e6 || (mx > 1e6 && heads.some(function (t) { return xyUnit(t) || /utm|nad|wgs/i.test(t.headers[t.col.east]); })))) say('warn', 'East and north look swapped: east is around ' + H.fmt(mx) + ' and north around ' + H.fmt(my) + ', and in UTM east is always below 1,000,000. If your grid is UTM, swap the two columns in the list of tables');

    // heights
    var NINES = /^-?9{2,}(\.9+)?$/, tall = unit === 'ft' ? 3.28 : 1, zs = [], mz, odd = [], flat, high = [], mad;
    placed.forEach(function (h) { if (h.z == null) return; h.raw = h.z; h.z *= h.f; if (!NINES.test(String(h.raw)) && h.z !== 0) zs.push(h.z); }); mz = median(zs);
    flat = placed.filter(function (h) { return h.z == null; });
    placed.forEach(function (h) { if (h.z != null && ((h.z === 0 && mz > 50) || Math.abs(h.raw) >= 9999 || (NINES.test(String(h.raw)) && !(Math.abs(h.z - mz) < 100 * tall) && zs.length))) { odd.push(h.id + ' (' + h.raw + ')'); h.z = null; } });
    zs = placed.filter(function (h) { return h.z != null; }).map(function (h) { return h.z; }); mz = median(zs); mad = median(zs.map(function (z) { return Math.abs(z - mz); }));
    if (zs.length > 4) placed.forEach(function (h) { if (h.z != null && Math.abs(h.z - mz) > Math.max(300 * tall, mad * 12)) high.push(h.id + ' (' + H.trim(h.z, 1) + ')'); });
    placed.forEach(function (h) { if (h.z == null) h.z = zs.length ? mz : 0; });
    if (!zs.length) say('warn', 'No elevations found, so every collar was put at height 0'); else if (flat.length) say('warn', many(flat.length, 'hole') + ' without elevation put at the middle height of the others, ' + H.trim(mz, 1), flat.map(function (h) { return h.id; }));
    if (odd.length) say('warn', many(odd.length, 'elevation') + ' cannot be right, the middle height of the others was used', odd);
    if (high.length && high.length < zs.length / 5) say('warn', many(high.length, 'collar') + ' much higher or lower than the others (middle ' + H.trim(mz, 1) + '), drawn as ' + (high.length === 1 ? 'it stands' : 'they stand'), high);

    // holes far from all the others: usually a typing error, and they would shrink the rest to a dot
    if (placed.length >= 4) {
      mx = median(placed.map(function (h) { return h.x; })); my = median(placed.map(function (h) { return h.y; })); var dist = function (x, y) { return Math.sqrt((x - mx) * (x - mx) + (y - my) * (y - my)); }, md = median(placed.map(function (h) { return dist(h.x, h.y); })), far = placed.filter(function (h) { return dist(h.x, h.y) >= Math.max(5000, md * 15); });
      out.far = far.length;
      if (far.length && !o.far) {
        say('warn', many(far.length, 'hole') + ' left out, more than ' + Math.round(Math.min.apply(null, far.map(function (h) { return dist(h.x, h.y); })) / 1000).toLocaleString('en') + (unit === 'm' ? ' km' : ' thousand feet') + ' from the others. Check the coordinates', far.map(function (h) { return h.id + (dist(h.y, h.x) < Math.max(5000, md * 15) ? ' (east and north look swapped)' : ''); }));
        far.forEach(function (h) { gone(h, 'far away from the other holes'); }); placed = placed.filter(function (h) { return !h.out; });
      }
    }
    if (!placed.length) return stop('No hole in the collar table has coordinates. Check the columns for East and North.');
    placed.forEach(function (h, i) { h.i = i; if (h.total) h.total *= fd(h.from.total, 'total'); });

    // Which hole a row belongs to. A row without a name belongs to the hole above it as long as the depth goes on; a table without names can be called like its hole.
    var found = dict(), lost = dict(), two = dict(), spelled = dict(), bySheet = [], orphan = [];
    function find(id) { var q = found[id], l; if (q !== undefined) return q; q = byId[id] || null; if (q && q.id !== id) spelled[id] = q.id; if (!q && (l = byKey[idKey(id)])) { if (l.length === 1) { q = l[0]; spelled[id] = q.id; } else q = l; } return found[id] = q; }
    function called(t) {
      var hit = null; [t.sheet, title(t)].some(function (s) { var key, best = ''; if (!s) return false; hit = byId[s] || (byKey[idKey(s)] || []).length === 1 && byKey[idKey(s)][0]; if (hit) return true; key = '-' + idKey(s) + '-'; Object.keys(byKey).forEach(function (q) { if (q.indexOf('-') > 0 && q.length > best.length && key.indexOf('-' + q + '-') >= 0) best = q; }); hit = best && byKey[best].length === 1 && byKey[best][0]; return !!hit; }); return hit || null;
    }
    function owners(t, role, empty, why) {
      var own = [], above = '', deep = -Infinity, fill = 0, left = 0, one = t.col.hole == null ? called(t) : null; if (one) { t.only = one.id; bySheet.push(t.name); } else if (t.col.hole == null) orphan.push(t.name);
      t.rows.forEach(function (r, i) {
        var id, d, h; own[i] = null; if (empty(r)) { lose(t, r, why); return; }
        if (t.col.hole == null && !one) { lose(t, r, 'without a hole ID, because no column holds one'); return; }
        id = one ? one.id : str(t, r, 'hole'); d = get(t, r, role).n;
        if (!id) { if (above && d != null && d >= deep) { id = above; fill++; } else { if (d != null) above = ''; left++; lose(t, r, 'without a hole ID'); return; } }
        if (id !== above) { above = id; deep = -Infinity; } if (d != null) deep = d;
        h = one || find(id);
        if (!h) { lost[id] = (lost[id] || 0) + 1; lose(t, r, 'for a hole that is not in the collar table'); }
        else if (h.length) { two[id] = (two[id] || 0) + 1; lose(t, r, 'with a hole name that fits two holes'); }
        else if (h.out) lose(t, r, 'for a hole that is not drawn'); else own[i] = h;
      });
      if (fill) say(fill > t.rows.length / 2 ? 'info' : 'warn', t.name + ': ' + many(fill, 'row') + ' without a hole ID ' + (fill === 1 ? 'was' : 'were') + ' read as part of the hole above, because the depth goes on there');
      if (left) say('warn', t.name + ': ' + many(left, 'row') + ' without a hole ID left out. The depth does not go on from the row above, so we cannot tell the hole');
      return own;
    }
    tables.forEach(function (t) { if (t.fate && t.over) say('info', t.name + ': merged cells were read as one value for all the rows that they cover (' + many(t.over, 'row') + ')'); if (t.fate && t.dry) say('warn', t.name + ': the workbook holds ' + many(t.dry, 'formula') + ' without results, which happens when a program and not Excel wrote it. Open it in Excel and save it again'); });

    // dips: which sign goes down. Decided for each table, because a table follows one habit.
    function habit(t, role, l) { // l: [[hole, dip], ...]
      var side = dict(), pos = 0, neg = 0, n = 0, most = 0, all = [], asked = (o.dip || {})[t.name] || 'auto', use = asked, found = 0, incl = /incl/.test(norm(t.headers[t.col.dip])), a = [], b = [];
      l.forEach(function (q) { var d = q[1], s; if (d == null || Math.abs(d) > 90) return; n++; most = Math.max(most, Math.abs(d)); all.push(Math.abs(d)); s = side[q[0].id] = side[q[0].id] || { up: [], down: [], first: d, h: q[0] }; if (d > 0) s.up.push(d); else if (d < 0) s.down.push(d); });
      Object.keys(side).forEach(function (id) { var q = side[id]; q.sign = q.up.length > q.down.length ? 1 : q.down.length > q.up.length ? -1 : 0; if (q.sign > 0) pos++; else if (q.sign < 0) neg++; if (role === 'survey' && q.h.dip != null) { a.push(Math.abs(Math.abs(q.h.dip) - Math.abs(q.first))); b.push(Math.abs(Math.abs(q.h.dip) - (90 - Math.abs(q.first)))); } });
      if (asked === 'auto') {
        use = pos > neg ? 'down' : 'up';
        if (a.length && median(b) < 5 && median(a) > median(b) + 10) { use = 'vertical'; found = 1; }     // the collar table says 60 and the survey starts at 30
        else if (n && !most) { found = 2; if (incl) use = 'vertical'; }
        else if (incl && !neg && !a.length && median(all) < 45) { use = 'vertical'; found = 3; }
        else if (n && !a.length && !incl && median(all) < 20 && !(pos && neg)) found = 4;
      }
      return { t: t, role: role, side: side, pos: pos, neg: neg, n: n, use: use, asked: asked, found: found, head: t.headers[t.col.dip] };
    }
    function down(v, use) { return use === 'every' ? -Math.abs(v) : use === 'down' ? -v : use === 'vertical' ? Math.abs(v) - 90 : v; }
    var strange = [], turned = [], hc, hs;
    function swapped(t, l) { // l: [[dip, azimuth], ...]
      var d = l.filter(function (q) { return q[0] != null && q[1] != null; }), wide = d.filter(function (q) { return Math.abs(q[0]) > 90; }).length; if (!d.length) return;
      if ((wide > d.length * 0.3 && d.every(function (q) { return Math.abs(q[1]) <= 90; })) || (median(d.map(function (q) { return q[1]; })) < -20 && d.every(function (q) { return q[1] <= 0 && q[1] >= -90 && q[0] >= 0; }))) turned.push(t.name);
    }
    T.collar.concat(T.collar.length ? [] : heads).forEach(function (t) { swapped(t, placed.filter(function (h) { return h.from.dip === t; }).map(function (h) { return [h.dip, h.az]; })); });
    placed.forEach(function (h) { // codes such as -99 and 999, and angles that cannot be
      if (h.dip != null && Math.abs(h.dip) > 90) { strange.push(h.id + ' (dip ' + h.dip + ')'); h.dip = null; }
      if (h.az != null && (h.az < -360 || h.az > 720 || /^-9+(\.9+)?$/.test(String(h.az)))) { strange.push(h.id + ' (azimuth ' + h.az + ')'); h.az = null; }
    });
    if (strange.length) say('warn', many(strange.length, 'angle') + ' in the collar table that cannot be right, not used', strange);
    hc = heads.map(function (t) { return habit(t, 'collar', placed.filter(function (h) { return h.from.dip === t; }).map(function (h) { return [h, h.dip]; })); });
    T.survey.forEach(function (t) { swapped(t, t.rows.map(function (r) { return [ang(t, r, 'dip').n, ang(t, r, 'az').n]; })); });
    if (turned.length) say('warn', 'Dip and azimuth look swapped in ' + some(turned) + '. Swap the two columns in the list of tables');
    hs = T.survey.map(function (t) { var own = owners(t, 'depth', function (r) { return !str(t, r, 'depth') && !str(t, r, 'dip') && !str(t, r, 'az'); }, 'without depth, dip and azimuth'), q = habit(t, 'survey', t.rows.map(function (r, i) { return own[i] && [own[i], ang(t, r, 'dip').n]; }).filter(Boolean)); q.own = own; return q; });
    hc.concat(hs).forEach(function (q) {
      var t = q.t.name, HOW = 'change it under "How we read the angles"'; if (!q.n) return;
      read.dip.push({ table: t, use: q.use, asked: q.asked, pos: q.pos, neg: q.neg });
      if (q.asked !== 'auto') return;
      if (q.found === 1) say('info', t + ': the angles look like angles from vertical (the collar table has the matching dips), so 0 was read as straight down. If that is wrong, ' + HOW);
      else if (q.found === 2) say('warn', t + ': all angles in "' + q.head + '" are 0, ' + (q.use === 'vertical' ? 'read as straight down, because the heading speaks of an inclination' : 'so the holes are drawn flat') + '. If the column was never filled in, or 0 means ' + (q.use === 'vertical' ? 'flat' : 'straight down') + ', ' + HOW);
      else if (q.found === 3) say('warn', t + ': "' + q.head + '" holds small positive angles only, so they were read as angles from vertical, 0 is straight down. If they are dips, ' + HOW);
      else if (q.found === 4) say('warn', t + ': "' + q.head + '" holds small angles only, so the holes are drawn nearly flat. If they were measured from vertical, ' + HOW);
      else if (q.use === 'down') say('info', t + (q.neg ? ': the dips of ' + q.pos + ' of ' + many(q.pos + q.neg, 'hole') + ' are positive, so positive was read as down' : ': the dips are positive, so positive was read as down. If these holes go up, ' + HOW));
      else if (q.pos) say('info', t + ': negative was read as down. ' + many(q.pos, 'hole') + ' of ' + (q.pos + q.neg) + (q.pos === 1 ? ' has' : ' have') + ' positive dips');
    });
    hc.forEach(function (q) { placed.forEach(function (h) { if (h.from.dip === q.t && h.dip != null) h.dip = down(h.dip, q.use); }); });

    // surveys
    var add = +o.add || 0, skipped = 0, slips = [], before = 0, words = [], pairs = dict(), clash = [], sharp = [], differ = [], wedge = [], stand = dict(), mm = dunit === 'ft' ? 0.3048 : 1, at1 = function (id, d) { return id + ' at ' + H.trim(d, 1); };
    hs.forEach(function (q) {
      var t = q.t, f = fd(t, 'depth');
      t.rows.forEach(function (r, i) {
        var h = q.own[i], d, dip, az, s; if (!h) return; d = get(t, r, 'depth'); dip = ang(t, r, 'dip'); az = ang(t, r, 'az');
        [['depth', d], ['dip', dip], ['az', az]].forEach(function (v) { if (v[1].q && words.length < 400) words.push(h.id + ' "' + str(t, r, v[0]) + '"'); }); d = d.q ? null : d.n; dip = dip.n; az = az.n;
        if (az == null && dip != null && Math.abs(down(dip, q.use)) >= 89) az = 0;                    // a vertical hole has no azimuth
        if (d == null || dip == null || az == null || dip < -90 || dip > 90 || az < -360 || az > 720 || /^-9+(\.9+)?$/.test(String(az))) { skipped++; lose(t, r, 'without a usable depth, dip or azimuth'); return; }
        if (d < 0) { before++; lose(t, r, 'with a negative depth'); return; }
        s = q.side[h.id];
        if (q.asked === 'auto' && q.use !== 'vertical' && q.use !== 'every' && s && s.sign && Math.abs(dip) > 20 && dip * s.sign < 0 && Math.abs(-dip - median(s.sign > 0 ? s.up : s.down)) < 20) { slips.push(at1(h.id, d * f)); dip = -dip; }
        h.sv.push({ d: d * f, dip: down(dip, q.use), az: az + add, t: t, r: r });
      });
    });
    placed.forEach(function (h) { var q = h.x.toFixed(1) + ' ' + h.y.toFixed(1); (stand[q] = stand[q] || []).push(h); });
    placed.forEach(function (h) {
      var by = [], kept = [], last = null, l = h.sv, i, b, first; if (!l.length) return;
      if (T.survey.length > 1) { // two tables that measured the same part of a hole: the one with more surveys. One that goes on where the other ends is joined.
        T.survey.forEach(function (t) { var m = l.filter(function (s) { return s.t === t; }); if (m.length) by.push({ t: t, l: m, lo: m.reduce(function (v, s) { return Math.min(v, s.d); }, 1e9), hi: m.reduce(function (v, s) { return Math.max(v, s.d); }, 0) }); });
        by.sort(function (a, b) { return b.l.length - a.l.length; }).forEach(function (q) { var w = kept.filter(function (k) { return q.lo < k.hi - 1e-6 && q.hi > k.lo + 1e-6; })[0]; if (!w) { kept.push(q); return; } q.l.forEach(function (s) { lose(s.t, s.r, 'of a hole that has more surveys in another table'); }); i = q.t.name + '" and "' + w.t.name + '" measured the same part of a hole. "' + w.t.name; (pairs[i] = pairs[i] || []).push(h.id); });
        l = kept.reduce(function (s, q) { return s.concat(q.l); }, []);
      }
      l = l.map(function (s, i) { return [s, i]; }).sort(function (a, b) { return a[0].d - b[0].d || a[1] - b[1]; }).map(function (q) { return q[0]; });
      h.sv = l = l.filter(function (s) { if (last && s.d - last.d < 1e-6) { lose(s.t, s.r, 'at a depth that already has a survey'); if (bent(last, s) > 0.5) clash.push(at1(h.id, s.d)); return false; } last = s; return true; }); first = l[0];
      for (i = 1; i < l.length; i++) { b = bent(l[i - 1], l[i]); if (b > 10 && b > 0.3 * (l[i].d - l[i - 1].d) * mm) { sharp.push(at1(h.id, l[i].d) + ' (' + Math.round(b) + ' degrees)'); break; } }
      if (h.dip != null && h.az != null && first.d * mm <= 50) { b = bent({ dip: h.dip, az: h.az + add }, first); if (b > 10) differ.push(h.id + ' (' + Math.round(b) + ' degrees)'); }
      if (first.d * mm > 20) { b = stand[h.x.toFixed(1) + ' ' + h.y.toFixed(1)].filter(function (q) { return q !== h && q.sv.length && q.sv.reduce(function (m, s) { return Math.min(m, s.d); }, 1e9) < first.d - 1; })[0]; if (b) wedge.push(h.id + ' (from ' + b.id + ')'); }
    });
    if (skipped) say('warn', many(skipped, 'survey row') + ' without a usable depth, dip or azimuth left out');
    if (words.length) say('warn', 'Words where a depth or an angle should be in the surveys', words);
    if (before) say('warn', many(before, 'survey row') + ' with a negative depth left out');
    if (slips.length) say('warn', many(slips.length, 'dip') + ' with the opposite sign from the rest of the hole read with the same sign. If the hole really turns, choose the sign yourself under "How we read the angles"', slips);
    Object.keys(pairs).forEach(function (q) { say('warn', 'The survey tables "' + q + '" has more surveys, or came first, and was used', pairs[q]); });
    if (clash.length) say('warn', many(clash.length, 'survey') + ' that ' + (clash.length === 1 ? 'does' : 'do') + ' not agree with another one at the same depth left out, the first was used', clash);
    if (sharp.length) say('warn', many(sharp.length, 'hole') + ' with an unusually sharp bend. Check the survey', sharp);
    if (differ.length) say('warn', many(differ.length, 'hole') + ' where the first survey points another way than the collar table. The survey was used', differ);
    if (wedge.length) say('warn', many(wedge.length, 'hole') + ' that start' + (wedge.length === 1 ? 's' : '') + ' at the collar of another one and ' + (wedge.length === 1 ? 'has' : 'have') + ' no survey near the top. ' + (wedge.length === 1 ? 'It looks like a wedge, but it is' : 'They look like wedges, but they are') + ' drawn straight from the collar to the first survey. Copy the upper surveys from the mother hole', wedge);

    // intervals: first every row, then the columns
    var spans = new Map(), bad = { gone: 0, neg: 0, back: 0, less: 0, more: 0, minus: 0, text: 0, said: [], same: 0, clash: [], error: 0, errs: [], code: 0, codes: [], ask: [] }, laps = { assay: dict(), log: dict() }, wanted, cols = [], groups = [], at = dict(), side2 = dict();
    lists.forEach(function (t) {
      var n = t.rows.length, own = owners(t, 'from', function (r) { return !str(t, r, 'hole') && !str(t, r, 'from') && !str(t, r, 'to'); }, 'without hole, From and To (standards and blanks, for example)'), f = fd(t, 'from'), g = fd(t, 'to'), s = { at: new Int32Array(n).fill(-1), a: new Float64Array(n), b: new Float64Array(n) }; spans.set(t, s);
      t.rows.forEach(function (r, i) {
        var h = own[i], a, b; if (!h) return; a = get(t, r, 'from'); b = get(t, r, 'to');
        if (a.n == null || b.n == null || a.q || b.q) { bad.gone++; lose(t, r, a.q || b.q ? 'where From or To is not a plain number' : 'without From or To'); return; } a = a.n * f; b = b.n * g;
        if (a < 0 || b < 0) { bad.neg++; lose(t, r, 'with a negative depth'); return; }
        if (b <= a) { bad.back++; lose(t, r, 'where To is not deeper than From'); return; }
        s.at[i] = h.i; s.a[i] = a; s.b[i] = b; if (b > h.deep) h.deep = b;
      });
    });
    // The metres where a column has something, hole by hole; and the part of the shorter list that another one covers too.
    function metres(m, codes) { var s = spans.get(m.t), o = { per: dict(), sum: 0, n: 0 }; m.t.rows.forEach(function (r, i) { var v = r.c[m.c]; if (s.at[i] < 0 || !filled(v) || !codes && num(v, m.t.comma).n == null) return; (o.per[s.at[i]] = o.per[s.at[i]] || []).push([s.a[i], s.b[i]]); o.sum += s.b[i] - s.a[i]; o.n++; }); Object.keys(o.per).forEach(function (i) { o.per[i].sort(function (a, b) { return a[0] - b[0]; }); }); return o; }
    function shared(a, b) { var s = 0; Object.keys(a.per).forEach(function (i) { var x = a.per[i], y = b.per[i], p = 0, q = 0, d; if (!y) return; while (p < x.length && q < y.length) { d = Math.min(x[p][1], y[q][1]) - Math.max(x[p][0], y[q][0]); if (d > 0) s += d; if (x[p][1] < y[q][1]) p++; else q++; } }); return s / (Math.min(a.sum, b.sum) || 1); }
    // Members of several tables under one name: joined when they go on from each other, kept apart when they cover the same metres. The shorter samples first.
    function clusters(l, codes) {
      var out = []; if (l.length < 2) return l.length ? [l] : []; l.forEach(function (m) { m.m = metres(m, codes); m.len = m.m.n ? Math.round(Math.log(m.m.sum / m.m.n) * 3) : 99; });
      l.slice().sort(function (a, b) { return a.len - b.len || b.m.n - a.m.n || a.nth - b.nth; }).forEach(function (m) { var c = out.filter(function (c) { return c.every(function (q) { return q.t !== m.t && shared(q.m, m.m) <= 0.5; }); })[0]; if (c) c.push(m); else { if (out.length) { var a = out[0][0].t.name, k = a + '" and "' + m.t.name; if (a !== m.t.name) (side2[k] = side2[k] || []).push(m.el ? m.el.charAt(0).toUpperCase() + m.el.slice(1) : m.head); } out.push([m]); } });
      out.forEach(function (c) { c.sort(function (a, b) { return a.nth - b.nth; }); }); return out;
    }
    lists.forEach(function (t, nth) {
      t.values.concat(t.offer || []).forEach(function (c) {
        var head = t.headers[c], e = t.type === 'assay' || analyte(head) ? analyte(head) : '', u = unitOf(head), i, v, n = 0, p = 0, key, q;
        for (i = 0; i < t.rows.length && n < 60; i++) { v = num(t.rows[i].c[c], t.comma); if (v.n != null) { n++; if (v.q === '%') p++; } } p = p > n / 2; if (p && !u) u = '%'; v = e && mixed(head);
        key = (e || '#') + '|' + (e ? bare(head) + (v ? '|mixed' : '') : norm(head) + '|' + u); q = at[key]; if (!q) groups.push(q = at[key] = { key: key, el: e, mix: v, l: [] });
        q.l.push({ t: t, c: c, u: u, el: e, head: head, off: (t.offer || []).indexOf(c) >= 0, nth: nth, share: p, n: 0 });
      });
    });
    groups.forEach(function (g) { // the same metal in ppb here and in ppm there is one list; without a unit it stays alone
      var pair = g.l.some(function (m, i) { return g.l.some(function (q, j) { return j < i && q.t === m.t; }); }), lots = dict(), none, joined = [];
      g.l.forEach(function (m, i) { var key = pair ? m.u + '|' + g.l.filter(function (q, j) { return j < i && q.t === m.t && q.u === m.u; }).length : g.el && PPM[m.u] ? 'unit' : m.u || 'none'; (lots[key] = lots[key] || []).push(m); });
      none = !pair && g.el && lots.none && Object.keys(lots).length > 1; if (none) say('warn', some(lots.none.map(function (m) { return m.t.name + ': "' + m.head + '"'; })) + ' has no unit, so it was not joined with the same metal in ' + some(lots.unit.map(function (m) { return m.t.name + ' (' + m.u + ')'; })) + '. Write the unit into the heading');
      Object.keys(lots).forEach(function (key) {
        clusters(lots[key]).forEach(function (l, rank) {
          var n, main = l.slice().sort(function (a, b) { return b.t.rows.length - a.t.rows.length; })[0], c = { lot: g.key + '|' + key, key: (g.el || '#') + '|' + main.u + '|' + g.key + (pair ? '|' + key : '') + (none && key === 'none' ? '|none' : '') + (rank ? '|' + l[0].t.name : ''), rank: rank, el: g.el, mix: g.mix, head: main.head, unit: main.u, at: l, off: l.every(function (m) { return m.off; }) ? 1 : 0, n: 0 };
          l.forEach(function (m) { var i, r = m.t.rows, s = Math.max(1, Math.floor(r.length / 300)); for (i = 0; i < r.length; i += s) if (num(r[i].c[m.c], m.t.comma).n > 0) c.n++; m.f = m.u === c.unit || !PPM[m.u] || !PPM[c.unit] ? 1 : PPM[m.u] / PPM[c.unit]; if (m.u !== c.unit) joined.push(m.t.name + ' (' + m.u + ')'); });
          cols.push(c); n = l.map(function (m) { return m.t.name; }); if (joined.length) say('info', (g.el.charAt(0).toUpperCase() + g.el.slice(1)) + ' has different units in ' + some(n) + '. All of it was turned into ' + c.unit + ': ' + some(joined) + '. 1 ppm is 1 g/t, 1,000 ppb and 0.0001 %'); joined = [];
        });
      });
    });
    var lotN = dict(); cols.forEach(function (c) { lotN[c.lot] = Math.max(lotN[c.lot] || 0, c.n); });
    cols.forEach(function (c) { // "Au" when there is one gold column, the words of the heading when there are several
      var lots = {}, alone, words = c.head.replace(/_/g, ' '), m; cols.forEach(function (q) { if (q.el === c.el) lots[q.lot] = 1; }); alone = c.el && !c.mix && Object.keys(lots).length === 1; m = alone && new RegExp(c.el, 'i').exec(words);
      c.base = alone ? (/\d/.test(c.el) && m ? m[0] : c.el.charAt(0).toUpperCase() + c.el.slice(1)) : c.unit ? words.replace(/[ (\[]*(ppm|ppb|pct|%|m?g\/t(onne)?|gpt|g t|opt|oz ?\/ ?t\w*)[)\]]*$/i, '') || words : words;
    });
    cols.forEach(function (c) { c.name = cols.some(function (q) { return q !== c && q.base === c.base && q.at[0].t !== c.at[0].t; }) ? c.base + ', ' + title(c.at[0].t) + (c.at.length > 1 ? ' and ' + (c.at.length - 1) + ' more' : '') : c.base; });
    cols.sort(function (a, b) { var x = ORDER.indexOf(a.el), y = ORDER.indexOf(b.el); return a.off - b.off || !!a.mix - !!b.mix || (x < 0 ? 99 : x) - (y < 0 ? 99 : y) || (/final|best|main|comp/i.test(b.head) - /final|best|main|comp/i.test(a.head)) || lotN[b.lot] - lotN[a.lot] || (a.lot < b.lot ? -1 : a.lot > b.lot ? 1 : a.rank - b.rank); });
    wanted = o.use ? cols.filter(function (c) { return o.use.indexOf(c.key) >= 0; }) : cols.filter(function (c) { return !c.off; }).slice(0, 8);
    if (wanted.length < cols.length) say('info', wanted.length + ' of ' + many(cols.length, 'number column') + ' loaded, choose others in the list of number columns. Not loaded', cols.filter(function (c) { return wanted.indexOf(c) < 0; }).map(function (c) { return c.name; }));

    // the numbers of one column. Codes for "no result" are told from grades by what the rest of the column looks like.
    function quote(l, v) { v = String(v).trim().slice(0, 24); if (l.length < 4 && l.indexOf(v) < 0) l.push(v); }
    function fill(c) {
      c.fate = { drawn: 0, blank: 0, text: 0, error: 0, code: 0, twice: 0, hidden: 0 }; c.rows = 0; c.cut = 0; c.per = placed.map(function () { return []; }); c.src = placed.map(function () { return []; });
      c.at.forEach(function (m, mi) {
        var s = spans.get(m.t), rows = m.t.rows, n = rows.length, v = new Float64Array(n), q = new Uint8Array(n), i, x, top = 0, low = -1, few = [], nines = dict(), assay = m.t.type === 'assay', real; m.t.loaded.push(m.c);
        for (i = 0; i < n; i++) {
          if (s.at[i] < 0) continue; c.rows++; x = rows[i].c[m.c]; if (typeof x !== 'number') { real = x; x = num(x, m.t.comma); if (x.n == null) { if (!x.q) c.fate.blank++; else if (ERROR.test(String(real).trim())) { c.fate.error++; bad.error++; quote(bad.errs, real); } else { c.fate.text++; bad.text++; quote(bad.said, real); } continue; } q[i] = x.q === '<' ? 2 : x.q === '>' ? 3 : x.q === '%' ? 4 : 1; x = x.n; } else if (x !== x) { c.fate.blank++; continue; } else q[i] = 1;
          v[i] = x; if (q[i] !== 1) continue; if (x >= 999 && /^9{3,}(\.9+)?$/.test(String(x))) nines[x] = (nines[x] || 0) + 1; else if (x > top) top = x;
        }
        // "1.25%" among 3000 and 3100: the plain numbers are ppm. And 8000 among "0.5%" cannot be per cent.
        var mild = 0, turn = 0, loud = []; if (c.el && (!m.u || m.share)) for (i = 0; i < n; i++) if (q[i] === 4 && !m.u) mild++; else if (m.share && (q[i] === 1 || q[i] === 3) && v[i] > 100 && !nines[v[i]]) { v[i] /= 10000; loud.push(v[i]); }
        if (loud.length) say('warn', m.t.name + ': "' + m.head + '" holds per cent, but ' + many(loud.length, 'number') + ' above 100 without a per cent sign ' + (loud.length === 1 ? 'was' : 'were') + ' read as ppm and turned into per cent');
        if (mild && top > 100) { turn = 1; say('warn', m.t.name + ': "' + m.head + '" has no unit and holds ' + many(mild, 'value') + ' with a per cent sign beside numbers up to ' + H.fmt(top) + '. We took those numbers for ppm and turned the per cent into ppm, 1% into 10,000. Write the unit into the heading'); }
        else if (mild) say('warn', m.t.name + ': "' + m.head + '" has no unit and holds ' + many(mild, 'value') + ' with a per cent sign beside plain numbers. All were read as the same unit. Write the unit into the heading');
        for (i = 0; i < n; i++) {
          if (!q[i]) continue; x = v[i];
          if (q[i] === 2) { bad.less++; x = Math.abs(x) / 2; } else if (q[i] === 3) bad.more++;
          else if (x < 0) {
            if (low < 0 && assay) { few = []; rows.forEach(function (r, j) { if (q[j] === 1 && v[j] > 0) few.push(v[j]); }); few.sort(function (a, b) { return a - b; }); low = few.length ? few[Math.floor(few.length * 0.05)] : 0; }
            if (/^-(9+|8{2,}|7{2,})(\.\d+)?$/.test(String(x)) || (assay && low && -x > 20 * low)) { c.fate.code++; bad.code++; quote(bad.codes, x); continue; } if (assay) { bad.minus++; x = -x / 2; }
          } else if (nines[x] && x > 3 * top) { if (nines[x] > 1) { c.fate.code++; bad.code++; quote(bad.codes, x); continue; } bad.ask.push(placed[s.at[i]].id + ' ' + H.trim(s.a[i], 2) + ' to ' + H.trim(s.b[i], 2) + ' (' + c.name + ' ' + x + ')'); }
          if (q[i] === 4 && turn) x *= 10000; else if (q[i] === 4 && m.u !== '%' && PPM[m.u]) x = x * 10000 / PPM[m.u]; if (m.f !== 1) x *= m.f; if (q[i] === 4 || m.f !== 1) x = +x.toPrecision(12);
          c.per[s.at[i]].push(s.a[i], s.b[i], x); c.src[s.at[i]].push(mi); c.fate.drawn++;
        }
        if (m.share) say('info', m.t.name + ': the cells of "' + m.head + '" have the per cent format of Excel or a per cent sign, so they were read as per cent, 0.55% as 0.55 %');
      });
      c.per = c.per.map(function (l, i) {
        var n = l.length / 3, id = placed[i].id, q = settle(l, function (kind, j, first) {
          var w = id + ' (' + H.trim(l[j * 3], 2) + ' to ' + H.trim(l[j * 3 + 1], 2) + ')'; if (kind === 'under') { laps.assay[w] = 1; return; } c.fate.drawn--; n--;
          if (kind === 'hidden') { c.fate.hidden++; laps.assay[w] = 1; return; } c.fate.twice++; bad.same++; if (l[j * 3 + 2] !== l[first * 3 + 2]) { w += c.at.length > 1 ? ' in ' + c.at[c.src[i][j]].t.name : ''; if (bad.clash.indexOf(w) < 0) bad.clash.push(w); }
        }); c.cut += Math.max(0, q.length / 3 - n); return q;
      });
      c.src = null;
    }
    wanted.forEach(fill);
    lists.forEach(function (t) { var l = (t.left || []).filter(function (h, i) { return t.left.indexOf(h) === i && !(t.offer || []).concat(t.values).some(function (k) { return t.headers[k] === h; }); }); if (l.length) say('info', t.name + ': not read as grades, because of the words in the heading', l); });
    var grades = wanted.filter(function (c) { return c.per.some(function (l) { return l.length; }); }).map(function (c) { return { name: c.name, base: c.base, unit: c.unit, key: c.key, per: c.per }; });
    out.columns = cols.map(function (c) { return { key: c.key, name: c.name, unit: c.unit, n: c.n, off: c.off, fate: c.fate, rows: c.rows, cut: c.cut }; });

    // codes of the logs: one list for one heading, also when it stands in several tables
    var logs = [], lat = dict(), rocks, second = [];
    lists.forEach(function (t, nth) {
      (t.col.code == null ? [] : [t.col.code]).concat(t.codes || []).forEach(function (c, j) { var head = t.headers[c] || 'Code', key = t.type === 'log' && !j && LITH.test(norm(head)) ? '*' : norm(head); if (!lat[key]) logs.push(lat[key] = []); lat[key].push({ t: t, c: c, head: head, nth: nth }); });
      if (t.type === 'log' && t.col.code == null && !(t.codes || []).length) say('warn', t.name + ': no column with rock codes found' + (t.values.length ? ', only numbers' : ', so nothing of this log is drawn') + '. Choose the column for "Rock code" in the list of tables');
      else if (t.guess && !(t.hand && t.hand.code)) say('info', t.name + ': no usual name for the rock codes, so "' + t.headers[t.col.code] + '" was taken. If another column holds them, choose it in the list of tables');
    });
    rocks = [].concat.apply([], logs.map(function (l) { return clusters(l, true); })).map(function (l) {
      var c = { name: l[0].head.replace(/_/g, ' '), t: l[0].t, table: l.map(function (m) { return m.t.name; }).join(' and '), per: placed.map(function () { return []; }), seen: dict(), list: [], words: 0, n: 0 };
      l.forEach(function (m) {
        var s = spans.get(m.t), i, r = m.t.rows, code, key; for (i = 0; i < r.length; i++) {
          if (s.at[i] < 0 || !filled(r[i].c[m.c])) continue; code = String(r[i].c[m.c]).replace(/\s+/g, ' ').trim(); if (ERROR.test(code)) { bad.error++; quote(bad.errs, code); continue; }
          key = code.toLowerCase(); if (!c.seen[key]) { c.seen[key] = { spell: dict(), sum: 0, n: c.list.length }; c.list.push(c.seen[key]); }
          key = c.seen[key]; key.spell[code] = (key.spell[code] || 0) + 1; key.sum += s.b[i] - s.a[i]; c.words += code.length; c.n++; c.per[s.at[i]].push(s.a[i], s.b[i], key.n);
        }
      });
      c.per = c.per.map(function (l, i) { return settle(l, function (kind, j, first) { var w = placed[i].id + ' (' + H.trim(l[j * 3], 2) + ' to ' + H.trim(l[j * 3 + 1], 2) + ')'; if (kind !== 'twice') laps.log[w] = 1; else if (l[j * 3 + 2] !== l[first * 3 + 2]) second.push(w); }); });
      return c;
    });
    T.log.forEach(function (t) { var s = spans.get(t), c = (t.col.code == null ? [] : [t.col.code]).concat(t.codes || []), v = c.concat(t.values); t.rows.forEach(function (r, i) { if (s.at[i] >= 0 && !v.some(function (k) { return filled(r.c[k]); })) lose(t, r, c.length ? 'without a rock code' : 'without a column that can be drawn'); }); });
    rocks.forEach(function (l) {
      var codes = [], order = l.list.map(function (q, i) { return i; }).sort(function (x, y) { return l.list[y].sum - l.list[x].sum; }), to = [], mixed = [];
      if (l.n && l.words / l.n > 28) say('info', l.table + ': the column "' + l.name + '" holds long descriptions. If another column has short codes, choose it in the list of tables');
      order.forEach(function (i, rank) {
        var q = l.list[i], s = Object.keys(q.spell).sort(function (x, y) { return q.spell[y] - q.spell[x]; }); if (s.length > 1) mixed.push(s.join(' = '));
        if (rank < 40) { to[i] = codes.length; codes.push({ code: s[0].slice(0, 60) }); } else { if (rank === 40) codes.push({ code: 'Other codes', other: 1 }); to[i] = 40; }
      });
      if (mixed.length) say('info', l.table + ': codes that differ only in capitals were joined', mixed);
      if (order.length > 40) say('info', l.table + ': ' + order.length + ' different codes. The 40 longest have their own colour, the rest share one');
      l.codes = rockColours(codes, o.colours); l.per = l.per.map(function (p) { return p.map(function (v, j) { return j % 3 === 2 ? to[v] : v; }); });
    });
    rocks = rocks.filter(function (r) { return r.codes.length; });
    rocks = rocks.map(function (r) { return { name: rocks.some(function (q) { return q !== r && norm(q.name) === norm(r.name); }) ? r.name + ', ' + title(r.t) : r.name, base: r.name, table: r.table, codes: r.codes, per: r.per }; });

    function lap(l, what) { l = Object.keys(l); if (l.length) say('warn', many(l.length, what) + ' that lie' + (l.length === 1 ? 's' : '') + ' over shorter ones. Where that happens, the shorter one is drawn', l); }
    lap(laps.assay, 'sample interval'); lap(laps.log, 'rock interval');
    Object.keys(side2).forEach(function (q) { say('warn', 'The tables "' + q + '" cover the same metres, so they stay two lists. The first one is shown; choose the other one in the view', side2[q].filter(function (v, i, a) { return a.indexOf(v) === i; })); });
    if (second.length) say('warn', many(second.length, 'second rock code', 'second rock codes') + ' for the same From and To left out, the first was used', second);
    if (bad.less) say('info', many(bad.less, 'result') + ' below the detection limit (such as <0.01) drawn at half the limit');
    if (bad.minus) say('info', many(bad.minus, 'negative grade') + ' read as below the limit and drawn at half that number');
    if (bad.more) say('info', many(bad.more, 'result') + ' above the upper limit (such as >100) drawn at the limit');
    if (bad.text) say('warn', many(bad.text, 'grade') + ' that ' + (bad.text === 1 ? 'is' : 'are') + ' text left out, such as "' + bad.said.join('", "') + '"');
    if (bad.code) say('warn', many(bad.code, 'number') + ' that ' + (bad.code === 1 ? 'is a code' : 'are codes') + ' for "no result" left out, such as ' + bad.codes.join(', '));
    if (bad.ask.length) say('warn', many(bad.ask.length, 'result') + ' that may be a code for "no result", drawn as ' + (bad.ask.length === 1 ? 'it stands' : 'they stand'), bad.ask);
    if (bad.error) say('warn', many(bad.error, 'cell') + ' with an Excel error left out, such as ' + bad.errs.join(', '));
    if (bad.gone) say('warn', many(bad.gone, 'interval') + ' without From or To left out');
    if (bad.neg) say('warn', many(bad.neg, 'interval') + ' with a negative depth left out');
    if (bad.back) say('warn', many(bad.back, 'interval') + ' where To is not deeper than From left out');
    if (bad.same) say(bad.clash.length ? 'warn' : 'info', many(bad.same, 'result') + ' for an interval that already had one left out, the first was used', bad.clash);
    if (bySheet.length) say('info', many(bySheet.length, 'table') + ' without a column for the hole read as the hole that ' + (bySheet.length === 1 ? 'it is' : 'they are') + ' called after', bySheet);
    if (orphan.length) say('warn', many(orphan.length, 'table') + ' without a column for the hole ID, so ' + (orphan.length === 1 ? 'it is' : 'they are') + ' not drawn. Choose the column in the list of tables', orphan);
    var ids = Object.keys(spelled); if (ids.length) say('info', many(ids.length, 'hole name') + ' written differently in another table joined to the collar', ids.map(function (i) { return i + ' = ' + spelled[i]; }));
    ids = Object.keys(two); if (ids.length) say('warn', many(ids.length, 'hole name') + ' in other tables that could be two holes of the collar table, so the rows were left out', ids);
    ids = Object.keys(lost); if (ids.length) say('warn', many(ids.reduce(function (s, i) { return s + lost[i]; }, 0), 'row') + ' for ' + many(ids.length, 'hole') + ' that the collar table does not have left out', ids);

    // paths
    var origin = [0, 1].map(function (a) { return Math.floor(placed.reduce(function (m, h) { return Math.min(m, a ? h.y : h.x); }, 1e15) / 100) * 100; }).concat(0), none = [], straight = [], under = [], noTotal = [], feetLike = 0, metresDrilled = 0, below = [], up = [];
    var list = placed.map(function (h) {
      var sv = h.sv.map(function (s) { return [s.d, s.dip, s.az]; }), how = 0, end, p, last = sv.length ? sv[sv.length - 1][0] : 0, first;
      if (!sv.length) {
        if (h.dip != null && (h.az != null || Math.abs(h.dip) >= 89)) { sv = [[0, h.dip, h.az == null ? 0 : h.az + add]]; how = 1; if (Math.abs(h.dip) < 89) straight.push(h.id); }
        else { how = 2; none.push(h.id); }
      }
      if (h.total) { if (h.deep > h.total + 0.11) { under.push(h.id); if (h.deep / h.total > 3.05 && h.deep / h.total < 3.45) feetLike++; } end = Math.max(h.total, h.deep); } else { end = Math.max(h.deep, last); noTotal.push(h.id); }
      if (!(end > 0)) { end = 1; h.bare = 1; }
      if (last > end + 0.11) { below.push(h.id + ' (' + H.trim(last, 1) + ' in ' + H.trim(end, 1) + ')'); p = 0; h.sv.forEach(function (s) { if (s.d > end + 1e-6 && p++) lose(s.t, s.r, 'below the end of the hole'); }); }
      p = H.path(sv, end, k, [h.x - origin[0], h.y - origin[1], h.z]); if (!h.bare && p.path[p.path.length - 1][2] > h.z + 1e-6) up.push(h.id);
      first = sv.length ? sv[0] : [0, -90, 0]; metresDrilled += end;
      return { id: h.id, total: Math.round((h.total && !h.bare ? Math.max(h.total, 0) : end) * 1000) / 1000, path: p.path, depth: p.depth, dip: first[1], az: ((first[2] % 360) + 360) % 360, n: how ? 0 : p.n, how: how };
    });
    if (add) say('info', H.trim(Math.abs(add), 4) + ' degrees ' + (add > 0 ? 'added to' : 'taken from') + ' every azimuth, as you asked');
    if (up.length) say('warn', 'Check the sign of the dips under "How we read the angles": ' + many(up.length, 'hole') + (up.length === 1 ? ' is' : ' are') + ' drawn going up', up);
    if (none.length) say('warn', (none.length === list.length ? 'No dip or azimuth found for any hole, so all are' : many(none.length, 'hole') + ' without dip or azimuth ' + (none.length === 1 ? 'is' : 'are')) + ' drawn straight down', none.length === list.length ? null : none);
    if (straight.length) { // nothing was surveyed, or only some holes were not
      var never = !placed.some(function (h) { return h.sv.length; });
      say(never ? 'info' : 'warn', (never ? 'No downhole surveys: every hole is' : many(straight.length, 'hole') + ' without a downhole survey ' + (straight.length === 1 ? 'is' : 'are')) + ' drawn straight at the angle of the collar', never ? null : straight);
    }
    if (noTotal.length) say('info', many(noTotal.length, 'hole') + ' without a total depth drawn down to the deepest data', noTotal.length === list.length ? null : noTotal);
    if (below.length) say('warn', many(below.length, 'hole') + ' with surveys below the end of the hole. The hole ends where the collar table says', below);
    if (feetLike >= under.length * 0.6 && (feetLike > 1 || feetLike && list.length === 1)) say('warn', 'The deepest intervals are about 3.28 times deeper than the holes. One table may be in feet and another in metres. Bring them to the same unit first', under);
    else if (under.length) say('warn', many(under.length, 'hole') + ' with intervals below the end of the hole, drawn down to the deepest interval', under);
    notes = notes.map(function (q, i) { return [q, i]; }).sort(function (a, b) { return (b[0].kind === 'warn') - (a[0].kind === 'warn') || a[1] - b[1]; }).map(function (q) { return q[0]; }); out.notes = notes;
    out.data = { title: '', note: '', unit: unit, dunit: dunit, origin: origin, holes: list, grades: grades, rocks: rocks };
    out.stats = { holes: list.length, depth: metresDrilled, surveys: placed.reduce(function (s, h) { return s + h.sv.length; }, 0), samples: wanted.reduce(function (m, c) { return Math.max(m, c.fate.drawn); }, 0), logs: rocks.reduce(function (s, r) { return s + r.per.reduce(function (q, l) { return q + l.length / 3; }, 0); }, 0) };
    return out;
  }

  // ------------------------------------------------------------------ made-up example
  // Two gold lenses that dip south at about 60 degrees, one below the other. The holes, the shells and the blocks all come from the same invented ground.
  var MADE = (function () {
    // directions of the zones: along them (S), down them (D), and across them towards the footwall (N)
    var az = 171 * RAD, dip = 61 * RAD, D = [Math.sin(az) * Math.cos(dip), Math.cos(az) * Math.cos(dip), -Math.sin(dip)], S = [-Math.cos(az), Math.sin(az), 0], N = [-Math.sin(az) * Math.sin(dip), -Math.cos(az) * Math.sin(dip), -Math.cos(dip)], C = [245, 74, 168];
    function on(p) { var q = [p[0] - C[0], p[1] - C[1], p[2] - C[2]], g = function (a) { return q[0] * a[0] + q[1] * a[1] + q[2] * a[2]; }; return [g(S), g(D), g(N)]; }
    var LENS = [{ s: -45, v: -8, w: 0, a: 205, b: 150, t: 9, g: 7.5, lean: 0.3 }, { s: 75, v: 22, w: 78, a: 185, b: 140, t: 7.5, g: 11, lean: -0.25 }];
    function gold(p) {
      var q = on(p), best = 0, core = 0;
      LENS.forEach(function (l) {
        var s = q[0] - l.s + (q[1] - l.v) * l.lean, v = q[1] - l.v, w = q[2] - l.w + 6 * Math.sin(q[0] / 58) + 4 * Math.sin(q[1] / 41), e = s * s / l.a / l.a + v * v / l.b / l.b, t, x;
        if (e > 1.35) return;
        t = l.t * Math.sqrt(Math.max(0.12, 1.2 - e)); x = l.g * Math.pow(Math.max(0, 1.15 - e), 1.2) * Math.exp(-1.1 * w * w / t / t) * (0.62 + 0.38 * Math.cos(q[0] / 33 + q[1] / 45));
        x += 0.42 * Math.exp(-Math.pow(w / t / 2.1, 2)) * Math.max(0, 1.3 - e); if (x > best) best = x; if (e < 1 && Math.abs(w) < t * 0.36) core = 1;
      });
      return [best, core];
    }
    function rock(p, d, soil) {
      var q = on(p), w = q[2] + 9 * Math.sin(q[0] / 90) + 6 * Math.sin(q[1] / 65), dyke = p[0] - 305 - 0.5 * p[1] + 6 * Math.sin(p[2] / 70);
      if (d < soil) return 'Overburden'; if (Math.abs(dyke) < 7) return 'Diabase dyke'; if (gold(p)[1]) return 'Quartz vein';
      return w < -92 ? 'Sandstone' : w < -17 ? 'Mafic volcanic' : w < 94 ? 'Felsic volcanic' : 'Gabbro';
    }
    function land(x, y) { // the ground: exactly at the collars where the holes are, hillier further out
      var a = Math.max(0, -40 - x, x - 480, -190 - y, y - 110) / 60; return 306 + 7 * Math.sin(x / 95) + 5 * Math.cos(y / 60) + (a < 0 ? 0 : a * a / (1 + 0.35 * a)) * (5 + 3 * Math.sin(x / 70 + y / 50));
    }
    function wall(p) { return p[0] - 6 - 0.16 * (p[1] - 74) + 0.24 * (p[2] - 168) - 7 * Math.sin(p[2] / 62) - 5 * Math.sin(p[1] / 47); } // west of it is less than 0: the fault where the lenses end
    return { gold: gold, rock: rock, land: land, wall: wall, C: C, S: S, D: D, N: N };
  })();
  // The surface where f passes through zero, on a grid of n[0] x n[1] x n[2] cells (surface nets). at(i, j, k) gives the real place.
  function shell(f, n, at) {
    var X = n[0] + 1, Y = n[1] + 1, Z = n[2] + 1, g = new Float32Array(X * Y * Z), id = new Int32Array(n[0] * n[1] * n[2]).fill(-1), v = [], t = [], i, j, k, c, a, b, q, s, m, e, w, cell = function (i, j, k) { return id[i + n[0] * (j + n[1] * k)]; };
    for (k = 0; k < Z; k++) for (j = 0; j < Y; j++) for (i = 0; i < X; i++) g[i + X * (j + Y * k)] = f(at(i, j, k));
    for (k = 0; k < n[2]; k++) for (j = 0; j < n[1]; j++) for (i = 0; i < n[0]; i++) { // one corner in every cell that the surface crosses
      s = [0, 0, 0]; m = 0;
      for (c = 0; c < 8; c++) for (e = 0; e < 3; e++) { if (c >> e & 1) continue; a = g[i + (c & 1) + X * (j + (c >> 1 & 1) + Y * (k + (c >> 2)))]; w = c | 1 << e; b = g[i + (w & 1) + X * (j + (w >> 1 & 1) + Y * (k + (w >> 2)))]; if (a > 0 === b > 0) continue; q = a / (a - b); m++; s[0] += i + (c & 1) + (e === 0 ? q : 0); s[1] += j + (c >> 1 & 1) + (e === 1 ? q : 0); s[2] += k + (c >> 2) + (e === 2 ? q : 0); }
      if (m) { id[i + n[0] * (j + n[1] * k)] = v.length / 3; q = at(s[0] / m, s[1] / m, s[2] / m); v.push(q[0], q[1], q[2]); }
    }
    function quad(a, b, c, d, up) { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (up) t.push(a, b, c, a, c, d); else t.push(a, c, b, a, d, c); }
    for (k = 0; k < Z; k++) for (j = 0; j < Y; j++) for (i = 0; i < X; i++) { // and four corners around every edge that it crosses
      a = g[i + X * (j + Y * k)] > 0;
      if (i < n[0] && j && k && j < n[1] && k < n[2] && g[i + 1 + X * (j + Y * k)] > 0 !== a) quad(cell(i, j - 1, k - 1), cell(i, j, k - 1), cell(i, j, k), cell(i, j - 1, k), a);
      if (j < n[1] && i && k && i < n[0] && k < n[2] && g[i + X * (j + 1 + Y * k)] > 0 !== a) quad(cell(i - 1, j, k - 1), cell(i - 1, j, k), cell(i, j, k), cell(i, j, k - 1), a);
      if (k < n[2] && i && j && i < n[0] && j < n[1] && g[i + X * (j + Y * (k + 1))] > 0 !== a) quad(cell(i - 1, j - 1, k), cell(i, j - 1, k), cell(i, j, k), cell(i - 1, j, k), a);
    }
    for (c = 0; c < 4; c++) { // each corner a little towards the middle of its neighbours: takes the steps out of the rims
      s = new Float64Array(v.length); m = new Uint8Array(v.length / 3); for (i = 0; i < t.length; i += 3) for (j = 0; j < 3; j++) { a = t[i + j]; b = t[i + (j + 1) % 3]; for (k = 0; k < 3; k++) s[a * 3 + k] += v[b * 3 + k]; m[a]++; }
      for (i = 0; i < v.length; i++) v[i] += (s[i] / m[i / 3 | 0] - v[i]) * 0.5;
    }
    return { v: Float64Array.from(v), t: Uint32Array.from(t) };
  }
  function sheet(nx, ny, at) { // a grid of nodes joined to triangles
    var v = new Float64Array(nx * ny * 3), t = new Uint32Array((nx - 1) * (ny - 1) * 6), i, j, k = 0, q; for (j = 0; j < ny; j++) for (i = 0; i < nx; i++) { q = at(i, j); v[k++] = q[0]; v[k++] = q[1]; v[k++] = q[2]; }
    for (k = 0, j = 0; j < ny - 1; j++) for (i = 0; i < nx - 1; i++) { q = j * nx + i; t[k++] = q; t[k++] = q + 1; t[k++] = q + nx + 1; t[k++] = q; t[k++] = q + nx + 1; t[k++] = q + nx; } return { v: v, t: t };
  }
  // What a model file could hold: ground, fault, dyke, two ore shells with a richer core, a planned ramp. In the form in which model-files.js gives its parts.
  function exampleModel() {
    var M = MADE, E0 = 500000, N0 = 5400000, real = function (p) { return [p[0] + E0, p[1] + N0, p[2]]; }, plain2 = function (s, d, n) { return [0, 1, 2].map(function (k) { return M.C[k] + M.S[k] * s + M.D[k] * d + M.N[k] * n; }); }, out = [];
    function add(name, color, m, more) { var p = { name: name, kind: 'surface', color: color, v: m.v, t: m.t, data: [] }; Object.keys(more || {}).forEach(function (k) { p[k] = more[k]; }); out.push(p); return p; }
    function back(m) { for (var i = 0; i < m.v.length; i += 3) { m.v[i] += E0; m.v[i + 1] += N0; } return m; }
    function zone(cut, w0, w1) { var n = [88, 64, Math.round((w1 - w0) / 2)]; return back(shell(function (p) { var g = Math.log((M.gold(p)[0] + 1e-3) / cut); return Math.min(g, M.wall(p) / 12); }, n, function (i, j, k) { return plain2(-290 + i * 6.6, -190 + j * 6, w0 + k * 2); })); }
    add('Ground surface', '#8fa37c', back(sheet(76, 60, function (i, j) { var x = -130 + i * 10, y = -330 + j * 10; return [x, y, M.land(x, y)]; })));
    add('Fault', '#7f9fc4', back(sheet(46, 34, function (i, j) { var y = -250 + i * 10, z, d = j / 33, x; z = 330 - d * 350; for (x = 0; x < 8; x++) { q = M.land(-M.wall([0, y, z]), y); z = q - 6 - d * (q + 20); } var q; return [-M.wall([0, y, z]), y, z]; })));
    add('Diabase dyke', '#a5614a', back(shell(function (p) { return Math.min(7 - Math.abs(p[0] - 305 - 0.5 * p[1] + 6 * Math.sin(p[2] / 70)), (p[2] + 28) / 2, (M.land(p[0], p[1]) - 5 - p[2]) / 2, (p[1] + 236) / 2, (206 - p[1]) / 2); }, [24, 46, 38], function (i, j, k) { var y = -245 + j * 10; return [305 + 0.5 * y - 24 + i * 2, y, -40 + k * 10]; })));
    add('Upper zone, 0.5 g/t', '#e0b04c', zone(0.5, -26, 30)); add('Lower zone, 0.5 g/t', '#d98a4a', zone(0.5, 48, 108)); add('High grade, 4 g/t', '#d6453d', zone(4, -26, 108));
    var r = [], s = [], i, a; for (i = 0; i <= 150; i++) { a = i / 15 * Math.PI; r.push(E0 + 520 + 34 * Math.cos(a) - (i > 120 ? (i - 120) * 2.6 : 0), N0 - 60 + 46 * Math.sin(a) + (i > 120 ? (i - 120) * 1.6 : 0), 303 - i * 1.55); if (i) s.push(i - 1, i); }
    out.push({ name: 'Planned ramp', kind: 'lines', color: '#e8edf0', v: Float64Array.from(r), s: Uint32Array.from(s), data: [] });
    return { format: 'made-up', name: 'Made-up example', units: 'm', notes: [], parts: out };
  }
  function exampleBlocks() { // the same ground as blocks of 10 x 10 x 10 m
    var M = MADE, n = [46, 26, 30], a = 9 * RAD, u = [Math.cos(a), Math.sin(a), 0], v = [-Math.sin(a), Math.cos(a), 0], o = [48, -128, 8], au = new Float64Array(n[0] * n[1] * n[2]), rock = new Float64Array(au.length), names = ['Mafic volcanic', 'Felsic volcanic', 'Gabbro', 'Sandstone', 'Quartz vein', 'Diabase dyke', 'Overburden'], c = 0, i, j, k, q, p, g, z, ten = function (n) { return new Float64Array(n).fill(10); };
    function at(x, y, z) { return [o[0] + u[0] * x + v[0] * y, o[1] + u[1] * x + v[1] * y, o[2] + z]; }
    for (k = 0; k < n[2]; k++) for (j = 0; j < n[1]; j++) for (i = 0; i < n[0]; i++, c++) {
      p = at(i * 10 + 5, j * 10 + 5, k * 10 + 5); if (p[2] > M.land(p[0], p[1]) + 2) { au[c] = NaN; rock[c] = -1; continue; } g = 0;
      for (q = 0; q < 27; q++) { z = at(i * 10 + 1.7 + q % 3 * 3.3, j * 10 + 1.7 + Math.floor(q / 3) % 3 * 3.3, k * 10 + 1.7 + Math.floor(q / 9) * 3.3); if (M.wall(z) > 0) g += M.gold(z)[0]; } au[c] = Math.round((g / 27 + 0.004) * 1000) / 1000; rock[c] = names.indexOf(M.rock(p, M.land(p[0], p[1]) - p[2], 8));
    }
    return { format: 'made-up', name: 'Made-up block model', units: 'm', notes: [], parts: [{ name: 'Block model', kind: 'blocks', color: null, v: new Float64Array(0), grid: { size: n, steps: [ten(n[0]), ten(n[1]), ten(n[2])], axes: [u, v, [0, 0, 1]], origin: [o[0] + 500000, o[1] + 5400000, o[2]] }, data: [{ name: 'Au', on: 'cells', type: 'number', values: au }, { name: 'Rock', on: 'cells', type: 'class', values: rock, names: names, colors: ['#6db062', '#dcc88c', '#1f7189', '#93bbe8', '#f3f0e9', '#a5543c', '#8f8580'] }] }] };
  }
  // 26 holes drilled north through both lenses, as the four tables that a company would have
  function example() {
    var seed = 20261, rnd = function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }, gauss = function () { return Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(6.2831853 * rnd()); }, f = function (v, d) { return v.toFixed(d); };
    var collar = ['HoleID,East,North,Elevation,Depth,Dip,Azimuth'], survey = ['HoleID,Depth,Dip,Azimuth'], assay = ['HoleID,SampleID,From,To,Au_gpt,Ag_gpt'], lith = ['HoleID,From,To,Lithology'], no = 260001;
    var plan = []; [[45, 3], [122, 5], [199, 5], [276, 5], [353, 5], [430, 3]].forEach(function (l, k) { for (var i = 0; i < l[1]; i++) plan.push([l[0] + gauss() * 4, 78 - i * 47 - (l[1] < 5 ? 40 : k % 2 * 14) + gauss() * 4, i + (l[1] < 5 ? 0.8 : k % 2 * 0.3)]); });
    plan.forEach(function (p, i) {
      var id = 'EX-26-' + ('00' + (i + 1)).slice(-3), x = p[0], y = p[1], z = MADE.land(x, y), incl = -(50 + p[2] * 2.2 + rnd() * 3), turn = 349 + rnd() * 7, total = Math.round((178 + p[2] * 47 + rnd() * 22) / 3) * 3, sv = [], d, n = 0;
      for (d = 0; d <= total; d += 30) { sv.push([d, +f(incl, 1), +f((turn + 360) % 360, 1)]); incl += 0.35 + rnd() * 0.6; turn += rnd() * 1.4 - 0.25; }
      collar.push([id, f(500000 + x, 1), f(5400000 + y, 1), f(z, 1), total, f(sv[0][1], 1), f(sv[0][2], 1)].join(',')); sv.forEach(function (s) { survey.push([id, s[0], f(s[1], 1), f(s[2], 1)].join(',')); });
      var q = H.path(sv, total, 1, [x, y, z]), h = H.prepare({ holes: [{ id: id, path: q.path, depth: q.depth, total: total }] }).holes[0], at = function (s) { return H.locate(h, s, []); }, soil = 4 + rnd() * 9, from = Math.ceil(soil), to, g, gold = MADE.gold, rock = MADE.rock, last = null, start = 0;
      while (from < total - 0.5) {
        to = from + (Math.max(gold(at(from))[0], gold(at(from + 1.5))[0], gold(at(from + 3))[0]) > 0.12 ? 1.5 : 3); if (to > total) to = total;
        g = gold(at((from + to) / 2))[0]; g = g * Math.exp(0.42 * gauss()) + 0.004 * Math.exp(0.9 * gauss()); g = Math.round(g * 1000) / 1000;
        assay.push([id, 'S' + no++, from, to, g < 0.005 ? '<0.005' : g, f(g * (3 + 2 * rnd()) + 0.1, 1)].join(',')); from = to; n++;
      }
      for (d = 0; d < total; d += 0.5) { g = rock(at(d + 0.25), d, soil); if (g !== last) { if (last) lith.push([id, start, d, last].join(',')); last = g; start = d; } } lith.push([id, start, total, last].join(','));
    });
    return [['collars.csv', collar], ['surveys.csv', survey], ['assays.csv', assay], ['geology.csv', lith]].map(function (q) { var r = q[1].map(function (l) { return l.split(','); }); return makeTable(q[0], r); });
  }

  // ------------------------------------------------------------------ models: read, made ready for drawing and pressed for the saved file
  // This runs away from the page, in a worker, so that the page stays awake: this same file is that worker (see the end).
  // job: { name, buf, mtl } or { made: 'a' or 'b' }. tell() hears { say, done } on the way, { part } for every part, { end } at the end.
  var MANY = 3.2e6, MOST = 8e6;
  function size(n) { return n < 1e6 ? Math.max(1, Math.round(n / 1000)) + ' KB' : (n / 1e6).toFixed(n < 1e7 ? 1 : 0) + ' MB'; }
  function millions(n) { return n < 1e6 ? H.fmt(n) : H.trim(n / 1e6, 1) + ' million'; }
  function triangles(l) { return l.reduce(function (s, p) { return s + (p.kind === 'surface' ? p.n === undefined ? p.t.length / 3 : p.n : 0); }, 0); }
  async function work(job, tell, pause) {
    var m, i, r, p, order, all = 0, so = 0, last = 0, none = [], thin = 0, n, lost = [];
    function mass(p) { return p.kind === 'blocks' ? p.grid.size[0] * p.grid.size[1] * p.grid.size[2] / 4 : p.kind === 'surface' ? p.t.length / 3 : (p.s || p.v).length / 2; }
    if (job.made) m = job.made === 'b' ? exampleBlocks() : exampleModel();
    else { tell({ say: 'Reading ' + job.name + ', ' + size(job.buf.byteLength) + '...' }); await pause(); m = await (node ? require('./model-files.js') : root.ModelFiles).read(job.name, job.buf, job.mtl); job.buf = null; }
    order = m.parts.some(function (p) { return p.grid; }) && /^OMF/.test(m.format || '') ? m.parts.some(function (p) { return p.grid && p.data.some(function (d) { return d.turned; }); }) ? 'up' : 'east' : '';
    n = m.parts.reduce(function (s, p) { return Math.max(s, p.grid ? p.grid.size[0] * p.grid.size[1] * p.grid.size[2] : 0); }, 0); if (n > 2e7) throw new Error('its block model has ' + millions(n) + ' blocks, and this page draws up to 20 million. Export only the area or the zone that you need');
    n = triangles(m.parts); if (n > MOST) throw new Error('it holds ' + millions(n) + ' triangles, and this page draws up to ' + millions(MOST) + '. Make the largest surfaces coarser in the program that they come from, or export the model in pieces');
    m.parts.forEach(function (p) { all += mass(p); }); n = m.parts.length;
    for (i = 0; i < n; i++) {
      p = m.parts[i]; if (!i || Date.now() - last > 90) { tell({ say: 'Preparing ' + (n > 1 ? 'part ' + (i + 1) + ' of ' + n : p.name || 'the model') + '...', done: so / all }); await pause(); last = Date.now(); }
      so += mass(p); m.parts[i] = null; r = H.ready(p); if (!r) { none.push(p.name || 'without a name'); continue; }
      thin += r.out; if (r.far) lost.push(r); r.packed = await H.pressed(r); tell({ part: r });
    }
    if (none.length) m.notes.push(many(none.length, 'surface') + ' without any area left out: ' + some(none) + '.'); if (thin) m.notes.push(many(thin, 'triangle') + ' without an area left out.');
    if (lost.length) { p = lost[0].stray.map(function (c) { return H.fmt(c); }); m.notes.push('Left out in ' + some(lost.map(function (q) { return '"' + (q.name || 'a part without a name') + '"'; })) + ': ' + many(lost.reduce(function (s, q) { return s + q.far; }, 0), 'triangle, piece or point', 'triangles, pieces or points') + ' with a corner far away from all the others, for example at ' + p[0] + ' E, ' + p[1] + ' N, elevation ' + p[2] + '. That is usually an error in the export.'); }
    tell({ end: { format: m.format, name: m.name, units: m.units, notes: m.notes, order: order, took: order } });
  }
  // OMF does not say in which order the blocks are stored. The visitor can choose: 'east' = the first direction runs fastest, 'up' = the vertical one, '' = what we took.
  function reorder(f, want) {
    var to = want || f.took; f.chosen = want; if (!f.order || f.order === to) return f; f.order = to;
    f.parts = f.parts.map(function (p) {
      if (!p.grid) return p; var G = p.grid.size, all = G[0] * G[1] * G[2];
      return Object.assign({}, p, { packed: null, data: p.data.map(function (d) {
        var w = d.type === 'color' ? 3 : 1, v = d.values, out = Array.isArray(v) ? new Array(v.length) : new v.constructor(v.length), n = 0, i, j, k, m, c, x, y; if (v.length !== all * w) return d;
        for (k = 0; k < G[2]; k++) for (j = 0; j < G[1]; j++) for (i = 0; i < G[0]; i++, n++) { m = k + G[2] * (j + G[1] * i); x = (to === 'up' ? n : m) * w; y = (to === 'up' ? m : n) * w; for (c = 0; c < w; c++) out[x + c] = v[y + c]; }
        return Object.assign({}, d, { values: out });
      }) });
    }); return f;
  }
  // The parts of all model files put into what build() gave, or alone. models: [{ file, format, units, notes, parts }]
  function join(model, models, o) {
    var d = model.data, parts = [], ft = [], silent = [], other = [], n, u, b;
    function say(kind, text) { model.notes.push({ kind: kind, text: text + (/[.!?]$/.test(text) ? '' : '.'), names: [] }); }
    models.forEach(function (f) {
      parts = parts.concat(f.parts); f.notes.forEach(function (t) { if (f.chosen && /in the wrong blocks|vertical direction first/.test(t)) return; say('info', models.length > 1 ? f.file + ': ' + t : t); });
      u = String(f.units || '').trim(); if (/^(ft|feet|foot|us.?(survey )?f)/i.test(u)) ft.push(f.file); else if (!u) silent.push(f.file); else if (!/^(m|met(er|re)s?)$/i.test(u)) other.push(f.file + ' (' + u + ')');
    });
    if (!parts.length) return model;
    b = o && (o.unit === 'm' || o.unit === 'ft') ? o.unit : ''; u = b || (d ? d.unit : ft.length && ft.length === models.length ? 'ft' : 'm');
    if (!b) {
      if (d && ft.length && d.unit === 'm' || !d && ft.length && ft.length < models.length) say('warn', some(ft) + (ft.length === 1 ? ' says that it is' : ' say that they are') + ' in feet, and the rest is read as metres. All numbers are drawn as they stand, so bring them to one unit first');
      if (other.length) say('info', 'Unit given in the file: ' + some(other) + '. Many programs write a unit here that is not true, so the numbers are drawn as they stand and labelled as ' + (u === 'ft' ? 'feet' : 'metres'));
      if (silent.length && !d) say('info', (silent.length === models.length ? 'The file does' : some(silent) + (silent.length === 1 ? ' does' : ' do')) + ' not say which unit it uses. We took metres. Change it under "Your files" if that is wrong');
    }
    b = around(parts);
    if (!d) { d = model.data = { title: '', note: '', unit: u, dunit: u, origin: [0, 1].map(function (k) { return Math.floor(b.lo[k] / 100) * 100; }).concat(0), holes: [], grades: [], rocks: [] }; model.stats = { holes: 0, depth: 0, surveys: 0, samples: 0, logs: 0 }; }
    d.models = parts; n = triangles(parts); if (n > MANY) say('warn', 'The model has ' + millions(n) + ' triangles. It can turn slowly. To make it faster, make the largest surfaces coarser in the program that they come from, or take out files that you do not need');
    apart(d).forEach(function (t) { say('warn', t); model.apart = model.apart || t; });
    model.notes.sort(function (a, b) { return (b.kind === 'warn') - (a.kind === 'warn'); }); return model;
  }
  function around(parts) { var b = { lo: [1e300, 1e300, 1e300], hi: [-1e300, -1e300, -1e300] }; parts.forEach(function (p) { for (var k = 0; k < 3; k++) { b.lo[k] = Math.min(b.lo[k], p.o[k] + p.lo[k]); b.hi[k] = Math.max(b.hi[k], p.o[k] + p.hi[k]); } }); return b; }
  // Things that do not lie together, in one plain sentence each: the holes and the model, and parts that are far away from the rest.
  function apart(d) {
    var out = [], m = around(d.models), h, miss, O = d.origin || [0, 0, 0], u = d.unit === 'ft' ? ' ft' : ' m', near, id, groups = {}, main, rest, i, j, a, b;
    function words(b, tall) { var s = Math.max(b.hi[0] - b.lo[0], b.hi[1] - b.lo[1]), k = s < 5 ? 2 : s < 50 ? 1 : 0, r = function (j) { return H.fmt(b.lo[j], k) + ' to ' + H.fmt(b.hi[j], k); }; return r(0) + ' E, ' + r(1) + ' N' + (tall ? ', elevation ' + r(2) : ''); }
    function gap(a, b) { var x = Math.max(0, a.lo[0] - b.hi[0], b.lo[0] - a.hi[0]), y = Math.max(0, a.lo[1] - b.hi[1], b.lo[1] - a.hi[1]); return Math.sqrt(x * x + y * y); }
    function wide(b) { var s = 0, k; for (k = 0; k < 3; k++) s += Math.pow(b.hi[k] - b.lo[k], 2); return Math.sqrt(s); }
    function far(v) { return u === ' m' && v > 2000 ? H.fmt(v / 1000, v < 1e5 ? 1 : 0) + ' km' : H.fmt(v) + u; }
    if (d.holes.length) {
      h = { lo: [1e300, 1e300, 1e300], hi: [-1e300, -1e300, -1e300] }; d.holes.forEach(function (q) { q.path.forEach(function (p) { for (var k = 0; k < 3; k++) { h.lo[k] = Math.min(h.lo[k], p[k] + O[k]); h.hi[k] = Math.max(h.hi[k], p[k] + O[k]); } }); });
      miss = [0, 1, 2].filter(function (k) { return h.lo[k] > m.hi[k] || h.hi[k] < m.lo[k]; });
      if (miss.length) out.push('The holes (' + words(h, miss[0] === 2) + ') and the model (' + words(m, miss[0] === 2) + ') do not overlap, so ' + (miss[0] === 2 ? 'check the elevations of both' : 'they probably use different coordinate systems'));
    }
    if (d.models.length > 1 && d.models.length < 1200) {
      b = d.models.map(function (p) { return around([p]); }); id = b.map(function (q, i) { return i; }); near = b.map(wide).sort(function (x, y) { return x - y; }); near = near[near.length >> 1];
      for (i = 0; i < b.length; i++) for (j = i + 1; j < b.length; j++) if (id[i] !== id[j] && gap(b[i], b[j]) <= 12 * Math.max(near, wide(b[i]), wide(b[j]))) { a = id[j]; id = id.map(function (q) { return q === a ? id[i] : q; }); }
      id.forEach(function (q, i) { (groups[q] = groups[q] || []).push(i); }); groups = Object.keys(groups).map(function (k) { return groups[k]; }).sort(function (x, y) { return y.length - x.length || wide(b[y[0]]) - wide(b[x[0]]); });
      if (groups.length > 1) { main = groups[0]; rest = groups.slice(1).reduce(function (s, g) { return s.concat(g); }, []); j = Math.min.apply(null, rest.map(function (i) { return gap(b[i], around(main.map(function (k) { return d.models[k]; }))); })); out.push((rest.length === 1 ? 'The part "' + (d.models[rest[0]].name || 'without a name') + '" lies ' : many(rest.length, 'part') + ' (' + some(rest.map(function (i) { return d.models[i].name || 'without a name'; })) + ') lie ') + far(j) + (rest.length > 1 ? ' or more' : '') + ' from the rest, so everything looks small. Hide ' + (rest.length === 1 ? 'it' : 'them') + ' in the list of parts to see the rest well'); }
    }
    return out;
  }
  var KINDS = { surface: ['surface', 'surfaces'], lines: ['set of lines', 'sets of lines'], points: ['set of points', 'sets of points'], blocks: ['block model', 'block models'] };
  function tally(parts) { // "5 surfaces, 1 set of lines"
    return Object.keys(KINDS).map(function (k) { var n = parts.filter(function (p) { return p.kind === k; }).length; return n ? many(n, KINDS[k][0], KINDS[k][1]) : ''; }).filter(Boolean);
  }

  // ------------------------------------------------------------------ the file to share
  // o = { title, note, credit, coords, names, grades: [indexes], rocks: [indexes], and for models: values: [indexes, as Hole3D.groups() counts them], texts, hidden, twins }.
  // Gives the data and the look for the file, with only what was chosen. Parts that are hidden stay out unless o.hidden is set.
  function parcel(data, look, o) {
    var L = JSON.parse(JSON.stringify(look)), d = { title: o.title || '', note: o.note || '', unit: data.unit, dunit: data.dunit, credit: !!o.credit, origin: data.origin ? data.origin.slice() : null }, move = [0, 0, 0], holes = !L.nohole || o.hidden ? data.holes : [], g = !holes.length ? [] : o.grades || data.grades.map(function (x, i) { return i; }), r = !holes.length ? [] : o.rocks || data.rocks.map(function (x, i) { return i; }), s, n, O = data.origin || [0, 0, 0];
    var M = data.models || [], was = H.groups(M), now, kept = [], tw = o.twins || [], cuts = {}, hide = {};
    function number(list, i, j) { for (var k = 0; k < list.length; k++) if (list[k].parts[i] === j) return k; return -1; }
    M.forEach(function (m, i) {
      var q = L.parts[i], use, j, k, v, c, w; if (q.off && !o.hidden) return;
      use = m.data.map(function (x, j) { return j; }).filter(function (j) { return m.data[j].type === 'text' ? o.texts : !o.values || o.values.indexOf(number(was, i, j)) >= 0; });
      q.by = was[q.by] ? was[q.by].parts[i] : -1; q.ff = was[q.ff] ? was[q.ff].parts[i] : -1; w = m.data.slice(); c = m.packed && { shape: m.packed.shape, data: m.packed.data.slice() }; // from here on numbers of the data of this part
      if (m.kind === 'blocks' && q.ff >= 0 && typeof q.min === 'number' && use.indexOf(q.ff) < 0) { // the value behind the cut-off stays out: then the file only says which blocks are shown
        v = m.data[q.ff].values; j = q.by; use = use.filter(function (k) { return m.data[k].type === 'number' || m.data[k].type === 'class'; });
        if (use.indexOf(j) < 0) { j = w.length; use.push(j); w.push({ name: 'Blocks', on: 'cells', type: 'class', names: ['Shown'], colors: [q.c], values: new Int16Array(m.n) }); q.by = j; }
        use.forEach(function (j) { if (j < m.data.length) w[j] = Object.assign({}, w[j], { values: w[j].values.slice() }); for (k = 0; k < m.n; k++) if (!(v[k] >= q.min)) w[j].values[k] = w[j].type === 'class' ? -1 : NaN; if (c) c.data[j] = null; }); q.ff = -1; q.min = null;
      }
      kept.push({ q: q, i: i, use: use, m: Object.assign({}, m, { name: o.names === false ? '' : m.name, data: use.map(function (j) { return w[j]; }), packed: c && { shape: c.shape, data: use.map(function (j) { return c.data[j]; }) } }) });
    });
    d.models = kept.map(function (k) { return k.m; }); now = H.groups(d.models);
    d.holes = holes.map(function (h, i) { return { id: o.names === false ? 'Hole ' + (i + 1) : h.id, total: h.total, path: h.path, depth: h.depth, dip: h.dip, az: h.az, n: h.n, how: h.how }; });
    if (o.coords === false) { // only distances stay: west and south edge at 0, highest collar (or highest point of the model) at 0
      move = [Infinity, Infinity, -Infinity];
      d.holes.forEach(function (h) { h.path.forEach(function (p) { move[0] = Math.min(move[0], p[0]); move[1] = Math.min(move[1], p[1]); }); move[2] = Math.max(move[2], h.path[0][2]); });
      d.models.forEach(function (m) { move[0] = Math.min(move[0], m.o[0] + m.lo[0] - O[0]); move[1] = Math.min(move[1], m.o[1] + m.lo[1] - O[1]); if (!d.holes.length) move[2] = Math.max(move[2], m.o[2] + m.hi[2] - O[2]); });
      d.holes.forEach(function (h) { h.path = h.path.map(function (p) { return [p[0] - move[0], p[1] - move[1], p[2] - move[2]]; }); });
      d.models.forEach(function (m) { m.o = m.o.map(function (c, k) { return Math.round((c - O[k] - move[k]) * 1e6) / 1e6; }); });
      d.origin = null;
      if (L.cam) L.cam.t = L.cam.t.map(function (v, i) { return v - move[i]; });
      if (L.slice) { s = L.slice; n = s.kind === 'z' ? [0, 0, 1] : (function (a) { return [Math.sin(a), Math.cos(a), 0]; })((s.kind === 'n' ? 0 : s.kind === 'e' ? 90 : s.az) * RAD); s.pos = s.on ? s.pos - n[0] * move[0] - n[1] * move[1] - n[2] * move[2] : 0; }
    }
    function plainly(list, i) { // without hole names also without the names of the tables: a sheet can be called like a hole
      var q = list[i], n, k; if (o.names !== false || !q.base) return q.name; n = q.base; k = list.slice(0, i).filter(function (x) { return (x.base || x.name) === n && x.unit === q.unit; }).length; return k ? n + ' ' + (k + 1) : n;
    }
    d.grades = g.map(function (i) { return { name: plainly(data.grades, i), unit: data.grades[i].unit, per: data.grades[i].per, cuts: data.grades[i].cuts }; });
    d.rocks = r.map(function (i) { return { name: plainly(data.rocks, i), codes: data.rocks[i].codes, per: data.rocks[i].per }; });
    // the settings speak of columns, parts and values by number, so they move along
    function moved(map, list) { var q = {}; Object.keys(map || {}).forEach(function (k) { var i = list.indexOf(+k); if (i >= 0) q[i] = map[k]; }); return q; }
    n = {}; Object.keys(L.hide || {}).forEach(function (k) { if (k.charAt(0) === 'f') return; var l = k.charAt(0) === 'g' ? g : r, i = l.indexOf(+k.slice(1)); if (i >= 0) n[k.charAt(0) + i] = L.hide[k]; });
    kept.forEach(function (k, p) { // a value that shares its classes with a grade of the holes keeps them, also when that grade stays out
      k.use.forEach(function (j, a) { var o2 = number(was, k.i, j), n2 = number(now, p, a), t = tw[o2], k1 = t === undefined ? 'f' + o2 : t, k2 = t !== undefined && g.indexOf(t) >= 0 ? g.indexOf(t) : 'f' + n2; if (o2 < 0 || n2 < 0) return; if (L.cuts && L.cuts[k1]) cuts[k2] = L.cuts[k1]; k1 = t === undefined ? k1 : 'g' + k1; if (L.hide && L.hide[k1]) hide[typeof k2 === 'number' ? 'g' + k2 : k2] = L.hide[k1]; });
      var f = function (j) { var a = k.use.indexOf(j); return a < 0 ? -1 : number(now, p, a); }; k.q.by = f(k.q.by); k.q.ff = f(k.q.ff); if (k.q.ff < 0) { delete k.q.ff; k.q.min = null; }
    });
    L.parts = kept.map(function (k) { return k.q; });
    L.hide = Object.assign(hide, n); L.cuts = Object.assign(cuts, moved(L.cuts, g)); L.cut = moved(L.cut, g);
    if (L.by === 'g' && g.indexOf(L.g) < 0) L.by = r.length ? 'r' : g.length ? 'g' : 'n'; if (L.by === 'r' && r.indexOf(L.r) < 0) L.by = g.length ? 'g' : 'n';
    if (g.indexOf(L.sg) < 0) L.side = 'none';
    L.g = Math.max(0, g.indexOf(L.g)); L.sg = Math.max(0, g.indexOf(L.sg)); L.r = Math.max(0, r.indexOf(L.r));
    if (L.cam && L.cam.dip > 4 && L.cam.dip < 80) d.view = [L.cam.az, L.cam.dip];                  // "whole model" in the saved file looks the way the sender looked
    d.look = L; return d;
  }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  // packed: from Hole3D.pack; stills: [[words, data address of a picture], ...]
  function page(packed, stills) {
    var light = packed.look && packed.look.bg === 'light', title = packed.title || (packed.m ? 'Model in 3D' : 'Drill holes in 3D'), json = JSON.stringify(packed).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
    return '<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n' +
      '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data: blob:; base-uri \'none\'; form-action \'none\'">\n<meta name="robots" content="noindex">\n<meta name="referrer" content="no-referrer">\n' +
      '<title>' + esc(title) + '</title>\n<style>\nhtml,body{margin:0;height:100%;background:' + (light ? '#f3f6f7' : '#121b1f') + ';color:' + (light ? '#14211f' : '#e9eef0') + ';font-family:system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}\n#view{position:fixed;inset:0;display:none}.on #view{display:block}.on #still{display:none}\n' +
      '#still{max-width:66rem;margin:0 auto;padding:16px}#still .all{display:grid;gap:16px;grid-template-columns:repeat(auto-fit,minmax(min(100%,24rem),1fr))}#still h1{font-size:1.35rem;margin:0 0 .3rem}#still p{margin:.3rem 0 .9rem;line-height:1.5}#still .how{font-size:.92rem;opacity:.85}#still .none{display:none}#still figure{margin:0}#still img{display:block;width:100%;height:auto;border-radius:8px}#still figcaption{font-size:.85rem;opacity:.8;margin-top:.3rem}\n' +
      '@media print{.on #view{display:none}.on #still,#still{display:block}#still .how{display:none}#still .none{display:block}html,body{height:auto;background:#fff;color:#000}figure{break-inside:avoid}}\n</style>\n<script>document.documentElement.className="on"</script>\n</head>\n<body>\n<div id="still">\n<h1>' + esc(title) + '</h1>\n' + (packed.note ? '<p>' + esc(packed.note) + '</p>\n' : '') +
      '<p class="how">This file holds a 3D view that you can turn. You see ' + (stills.length ? 'still pictures' : 'only this text') + ' because the app you are using does not run it. Save the file, then open it in a web browser such as Chrome, Edge, Firefox or Safari. The previews of an iPhone or iPad always show this still version: open the file on a computer, or ask the sender for a web link.</p>\n' + (stills.length ? '' : '<p class="none">This file has no still pictures to print. To get a picture on paper, open the file, turn the view as you like and take a screenshot, or ask the sender for a file with still pictures.</p>\n') + '<div class="all">\n' +
      stills.map(function (s) { return '<figure><img src="' + s[1] + '" alt="' + esc(s[0]) + '"><figcaption>' + esc(s[0]) + '</figcaption></figure>'; }).join('\n') + '\n</div>\n</div>\n<div id="view"></div>\n<script>' + (packed.credit ? H.source() : H.source().replace(/https:\/\/geomindai\.com[\w\/-]*/g, '').replace(/ at geomindai\.com/g, '')) + ';</script>\n' +
      '<script>(function(){var v=null;function no(){document.documentElement.className="";if(v&&v.destroy)v.destroy()}try{v=Hole3D.open(document.getElementById("view"),' + json + ',{ready:function(w){v=w;if(!w||w.failed)no()}});if(v&&v.failed)no()}catch(e){no()}})();</script>\n</body>\n</html>\n';
  }
  function slug(t) { return plain(t).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'drill-holes-3d'; }

  // ------------------------------------------------------------------ as a worker: the addresses of the engine and of the reader come in HV, or stand behind the # of its own address
  if (!node && !root.document && root.importScripts) {
    root.importScripts.apply(root, root.HV || JSON.parse(decodeURIComponent(root.location.hash.slice(1))).filter(function (u) { return new URL(u).origin === root.location.origin; })); H = root.Hole3D;
    root.onmessage = function (e) { work(e.data, function (m) { root.postMessage(m, m.part ? H.buffers(m.part) : []); }, function () { return Promise.resolve(); }).catch(function (x) { root.postMessage({ bad: String(x && x.message || x) }); }); };
    root.postMessage({ hello: 1 }); return;
  }

  if (node) { module.exports = { work: work, reorder: reorder, join: join, apart: apart, tally: tally, exampleModel: exampleModel, exampleBlocks: exampleBlocks, makeTable: makeTable, regrade: regrade, open: open, account: account, degrees: degrees, build: build, example: example, utm: utm, parcel: parcel, page: page, num: num, idKey: idKey, slug: slug, rockColours: rockColours }; return; }
  // ------------------------------------------------------------------ page
  var DOC = root.document, box = DOC.getElementById('hv'), F = root.GeoFiles; if (!box) return;
  var $ = function (id) { return DOC.getElementById('hv-' + id); };
  function blank() { return { dip: dict(), add: 0, far: false, colours: dict() }; }
  // trouble: files that were not read; grey: sheets without rows; news: what the last drop replaced; seen: the data that the view shows
  var tables = [], models = [], isExample = '', opt = blank(), trouble = [], grey = [], news = [], brief = '', badAdd = '', model = null, view = null, seen = null, picks = {}, timer = 0;
  var ME = (DOC.currentScript || {}).src || '', at = function (q) { var e = DOC.querySelector('script[src*="' + q + '"]'); return e ? e.src : ''; }, READER = new URL(box.dataset.models || '/js/model-files.js', root.location.href).href, FORM = box.dataset.kind === 'model';
  var TYPES = { collar: 'Collars', survey: 'Downhole surveys', assay: 'Assays', log: 'Geology log', skip: 'Leave out' };
  var NEED = { collar: ['hole', 'east', 'north', 'rl', 'total', 'dip', 'az'], survey: ['hole', 'depth', 'dip', 'az'], assay: ['hole', 'from', 'to', 'code'], log: ['hole', 'from', 'to', 'code'], skip: [] };
  var MUST = { collar: ['hole', 'east', 'north'], survey: ['hole', 'depth', 'dip', 'az'], assay: ['hole', 'from', 'to'], log: ['hole', 'from', 'to'], skip: [] };
  var LABEL = { hole: 'Hole ID', east: 'East', north: 'North', rl: 'Elevation', total: 'Total depth', depth: 'Depth', dip: 'Dip', az: 'Azimuth', from: 'From', to: 'To', code: 'Rock code' };
  var HABIT = [['auto', 'Automatic'], ['up', 'Negative is down (-60)'], ['down', 'Positive is down (60)'], ['vertical', 'Angle from vertical (0 is straight down)'], ['every', 'Every hole goes down, whatever the sign']];
  var SAMPLES = {
    holes: { title: 'Made-up example', note: 'Invented numbers: 26 holes through two gold lenses' },
    a: { title: 'Made-up example', note: 'Invented ground: a fault, a dyke, ore shells and 26 drill holes', said: 'the ground, a fault, a dyke, three ore shells, a ramp and 26 drill holes', view: [19, 13] },
    b: { title: 'Made-up block model', note: 'Invented numbers: gold and rock in blocks of 10 m', said: 'a block model with gold grades and rock types', view: [-32, 24] }
  };
  function el(tag, text, cls) { var e = DOC.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e; }

  function drawTables() { // every table with what was taken from it and what was not
    $('files').innerHTML = trouble.map(function (n) { return '<p class="calc__msg">' + esc(n) + '</p>'; }).join('') + grey.map(function (n) { return '<p class="hv__fate">' + esc(n) + '.</p>'; }).join('') + models.map(function (m, i) {
      return '<div class="dc__file"><div class="dc__row"><span class="dc__name">' + esc(m.file) + '<small>' + esc(m.format + ': ' + tally(m.parts).join(', ')) + '</small></span><button type="button" class="btn btn--ghost btn--sm" data-out="' + i + '" aria-label="Take out ' + esc(m.file) + '">Take out</button></div></div>';
    }).join('') + tables.map(function (t, i) {
      var opts = function (sel) { return '<option value="">none</option>' + t.headers.map(function (h, k) { return '<option value="' + k + '"' + (k === sel ? ' selected' : '') + '>' + esc(h || 'Column ' + (k + 1)) + '</option>'; }).join(''); };
      var names = function (l) { return l.map(function (k) { return esc(t.headers[k] || 'column ' + (k + 1)); }).join(', '); }, data = t.type === 'assay' || t.type === 'log', words = (data && t.col.code != null ? [t.col.code] : []).concat(t.codes || []);
      var miss = MUST[t.type].filter(function (r) { return t.col[r] == null && !(r === 'hole' && t.only); }), said = t.type === 'skip' ? many(t.rows.length, 'row') + ', none used: this table is left out.' : account(t); if (t.type === 'log' && !words.length && !t.values.length) miss.push('code');
      return '<div class="dc__file"><div class="dc__row"><span class="dc__name">' + esc(t.name) + '<small>' + t.rows.length.toLocaleString('en') + ' rows</small></span>' +
        '<select data-type="' + i + '" aria-label="What ' + esc(t.name) + ' holds">' + Object.keys(TYPES).map(function (k) { return '<option value="' + k + '"' + (k === t.type ? ' selected' : '') + '>' + TYPES[k] + '</option>'; }).join('') + '</select></div>' +
        (t.note ? '<p class="calc__msg">' + links(esc(t.note)) + '</p>' : '') +
        (miss.length ? '<p class="calc__msg">Not found: ' + miss.map(function (r) { return LABEL[r]; }).join(', ') + '. Choose the columns below.</p>' : '') +
        (said ? '<p class="hv__fate">' + esc(said) + '</p>' : '') + (t.only ? '<p class="hv__fate">Every row was read as hole ' + esc(t.only) + ', because the table is called after it.</p>' : '') +
        (NEED[t.type].length ? '<details' + (miss.length || t.open ? ' open' : '') + '><summary>Columns</summary><div class="dc__cols">' + NEED[t.type].map(function (r) { return '<label>' + LABEL[r] + '<select data-col="' + i + '|' + r + '">' + opts(t.col[r]) + '</select></label>'; }).join('') + '</div>' +
          (data && (t.type === 'assay' || (t.loaded || []).length) ? '<p>Numbers loaded: ' + (names(t.loaded || []) || 'none') + '</p>' : '') + (words.length ? '<p>Words loaded: ' + names(words) + '</p>' : '') + '</details>' : '') + '</div>';
    }).join('');
  }
  function drawAngles() { // how dips, azimuths and units were read, each with a way to change it
    var r = model.read, h = '', DIPS = { up: 'negative is down', down: 'positive is down', vertical: 'angle from vertical', every: 'every hole goes down' }, UNITS = { m: 'metres', ft: 'feet', deg: 'degrees' }, cols = model.columns || [], loaded = function (c) { return !!model.data && model.data.grades.some(function (g) { return g.key === c.key; }); };
    function pick(list, v) { return list.map(function (q) { return '<option value="' + q[0] + '"' + (q[0] === v ? ' selected' : '') + '>' + q[1] + '</option>'; }).join(''); }
    function units(id, took, deg) { return '<select id="hv-' + id + '">' + pick([['', 'Automatic' + (!opt[id] && UNITS[took] ? ': ' + UNITS[took] : '')], ['m', 'Metres'], ['ft', 'Feet']].concat(deg ? [['deg', 'Degrees, longitude and latitude']] : []), opt[id] || '') + '</select>'; }
    $('angles').previousElementSibling.textContent = tables.length ? 'How we read the angles' : models.some(function (f) { return f.order; }) ? 'Units and the order of the blocks' : 'Units';
    r.dip.forEach(function (q, i) { h += '<label>Dips in ' + esc(q.table) + '<select data-dip="' + i + '">' + pick(HABIT.map(function (x) { return [x[0], x[1] + (x[0] === 'auto' && q.asked === 'auto' ? ': ' + DIPS[q.use] : '')]; }), q.asked) + '</select></label>'; });
    h += (tables.length ? '<label>Add to every azimuth, degrees<input type="text" inputmode="text" id="hv-add" value="' + (opt.add || 0) + '"></label>' : '') + '<label>Coordinates are in' + units('unit', r.unit, tables.length) + '</label>' + (tables.length ? '<label>Depths are in' + units('dunit', r.dunit) + '</label>' : '');
    models.forEach(function (f, i) { if (f.order) h += '<label>Blocks in ' + esc(f.file) + '<select id="hv-order' + i + '" data-order="' + i + '">' + pick([['', 'Automatic: ' + (f.took === 'up' ? 'vertical' : 'first direction') + ' first'], ['east', 'First direction first'], ['up', 'Vertical direction first']], f.chosen || '') + '</select></label>'; });
    $('angles').innerHTML = '<div class="dc__cols hv__cols">' + h + '</div>' + (badAdd ? '<p class="calc__msg" role="alert">"' + esc(badAdd) + '" is not a number of degrees, so the azimuths stay as they were. Write for example 12, -12 or 12 W.</p>' : '') +
      (model.far ? '<label class="hv__tick"><input type="checkbox" id="hv-far"' + (opt.far ? ' checked' : '') + '> Draw the holes that lie far from the others too</label>' : '') +
      (cols.length && (opt.use || cols.some(function (c) { return !loaded(c); })) ? '<fieldset class="hv__pick" id="hv-use"><legend>Number columns to load, up to 12 at a time</legend><div class="hv__many">' + cols.map(function (c, i) { var on = opt.use ? opt.use.indexOf(c.key) >= 0 : loaded(c); return '<label class="hv__tick"><input type="checkbox" data-use="' + i + '"' + (on ? ' checked' : '') + '> ' + esc(c.name + (c.unit ? ' (' + c.unit + ')' : '') + (on && !loaded(c) ? ': nothing in it can be drawn' : '')) + '</label>'; }).join('') + '</div><p class="calc__msg" id="hv-most" role="alert" hidden>12 columns are the most at a time. Untick another one first.</p></fieldset>' : '');
  }
  // the notes name places further down that may be folded away: the names become links that open the fold
  function links(h) {
    return h.replace(/(&quot;|"|&#34;)How we read the angles\1/g, '<a href="#hv-angles">How we read the angles</a>').replace(/the list of tables/g, '<a href="#hv-files">the list of tables</a>').replace(/the list of number columns/g, '<a href="#hv-use">the list of number columns</a>').replace(/(&quot;|"|&#34;)Your files\1/g, '<a href="#hv-angles">Your files</a>');
  }
  function drawNotes() {
    var n = model.notes;
    $('notes').hidden = !n.length || !!isExample; $('notes').innerHTML = '<h3>What we noticed in your ' + (models.length ? 'files' : 'tables') + '</h3><ul class="hv__list">' + n.map(function (q) { return '<li class="is-' + q.kind + '">' + links(esc(q.text)) + (q.names.length > 5 ? ' <details><summary>Show all ' + q.names.length.toLocaleString('en') + '</summary>' + q.names.slice(0, 400).map(esc).join(', ') + (q.names.length > 400 ? ' and more' : '') + '</details>' : '') + '</li>'; }).join('') + '</ul>' +
      (model.errors ? '<p class="caption">Nothing in your files was changed. To find and list the errors behind these notes, use the <a href="/blog/drill-hole-database-checker/">drill hole database checker</a>.</p>' : '');
  }
  function drawRocks() {
    var r = model.data.rocks; $('rocks').hidden = !r.length;
    $('rocklist').innerHTML = r.map(function (q, i) { return (r.length > 1 ? '<p>' + esc(q.name) + '</p>' : '') + '<div class="hv__swatches">' + q.codes.map(function (c, k) { return '<label><input type="color" data-rock="' + i + '|' + k + '" value="' + c.colour + '"><span>' + esc(c.code) + '</span></label>'; }).join('') + '</div>'; }).join('');
  }
  function status(text, bad) { var s = $('now'); s.textContent = text; s.classList.toggle('is-bad', !!bad); s.classList.remove('is-busy'); }
  function see(text, share) { var s = $('now'); status(text); s.classList.add('is-busy'); s.style.setProperty('--p', share > 0 ? Math.max(3, Math.round(share * 100)) + '%' : '100%'); s.classList.toggle('is-open', !(share > 0)); }
  function parted() { return models.reduce(function (l, m) { return l.concat(m.parts); }, []); }
  function dressed() { return SAMPLES[isExample] || {}; }

  function run(look) { // look: the settings to start with, or a function that works them out from the new data
    var warns = function () { return model.notes.filter(function (q) { return q.kind === 'warn'; }).length; };
    model = tables.length ? build(tables, opt) : { notes: [], read: { dip: [] }, data: null, why: 'Nothing to draw yet.', columns: [] };
    if (opt.use && model.columns.length && !model.columns.some(function (c) { return opt.use.indexOf(c.key) >= 0; })) { opt.use = undefined; model = build(tables, opt); } // the columns that were ticked went away with their file
    if (tables.length && !model.data && models.length) model.notes.push({ kind: 'warn', text: 'The tables are not drawn. ' + model.why, names: [] });
    var own = dressed(), before = warns(), said = brief; brief = ''; news.forEach(function (q) { model.notes.push({ kind: q[0], text: q[1], names: [] }); }); model.notes.sort(function (a, b) { return (b.kind === 'warn') - (a.kind === 'warn'); }); join(model, models, opt); model.errors = before;
    var ok = !!model.data; ['out', 'share', 'rocks'].forEach(function (id) { if ($(id)) $(id).hidden = !ok; }); drawTables(); $('angles').innerHTML = ''; drawNotes();
    if (!ok) { status(model.why + said, true); $('read').open = true; $('read').hidden = false; return; }
    var s = model.stats, w = warns(), d = model.data, P = d.models || [], t = [], n = triangles(P), c = P.reduce(function (s, p) { return s + (p.kind === 'blocks' ? p.n : 0); }, 0);
    if (P.length) { t = tally(P); if (n) t.push(H.fmt(n) + (n === 1 ? ' triangle' : ' triangles')); if (c) t.push(H.fmt(c) + ' blocks'); if (s.holes) t.push(many(s.holes, 'drill hole')); }
    else { t.push(H.fmt(s.holes) + (s.holes === 1 ? ' hole, ' : ' holes, ') + H.fmt(s.depth) + (d.dunit === 'ft' ? ' ft' : ' m') + ' in all'); if (s.surveys) t.push(H.fmt(s.surveys) + ' surveys'); if (s.samples) t.push(H.fmt(s.samples) + ' samples'); if (s.logs) t.push(H.fmt(s.logs) + ' logged intervals'); }
    if (isExample) status('You are looking at a made-up example: ' + (own.said || t.join(', ')) + '. Choose your own files to replace it.');
    else status(model.apart && d.holes.length ? model.apart + '.' : t.join(', ') + '.' + said + (w ? ' ' + w + (w === 1 ? ' thing' : ' things') + ' to check, listed under the view.' : ''), !!model.apart && d.holes.length > 0);
    drawAngles(); drawRocks(); $('read').hidden = !!isExample; if (typeof look === 'function') look = look(d);
    d.title = $('title').value.trim() || own.title || ''; d.note = $('note').value.trim() || own.note || ''; if (own.view) d.view = own.view;
    if (!view) { $('view').textContent = ''; view = H.create($('view'), d, { panel: $('side'), look: look }); view.onlook = later; }
    else if (!view.failed) view.replace(d, look);
    if (view.failed) { status($('view').textContent || 'This browser cannot draw the 3D view.', true); ['out', 'rocks', 'read', 'notes', 'share', 'again', 'made'].forEach(function (id) { if ($(id)) $(id).hidden = true; }); return; }
    seen = d; [].forEach.call(box.querySelectorAll('[data-made]'), function (e) { e.setAttribute('aria-pressed', String(e.dataset.made === isExample)); });
    parts(); later();
  }
  // The settings of each part go with it when files are added or taken out: the values by their names, because their numbers change.
  function remember() {
    if (!view || view.failed || !seen || !seen.models) return; var l = view.look().parts, f = view.fields(), n = function (i) { return f[i] ? f[i].type + ' ' + f[i].name.toLowerCase() : ''; };
    seen.models.forEach(function (m, i) { if (l[i]) m.kept = { s: l[i], by: n(l[i].by), ff: n(l[i].ff) }; });
  }
  function recalled() {
    var P = parted(), g = H.groups(P).map(function (f) { return f.type + ' ' + f.name.toLowerCase(); });
    return P.map(function (p) { var k = p.kept, s; if (!k) return null; s = Object.assign({}, k.s, { by: g.indexOf(k.by) }); if (k.ff) s.ff = g.indexOf(k.ff); else delete s.ff; return s; });
  }
  // All settings stay when an angle or a column is changed, and when a file is added or replaced: cut-offs, hidden classes, the slice, the camera. In the
  // new data the grades, rocks and values can have other numbers, so they are found again by their columns, codes and names.
  function settings() {
    if (!view || view.failed || !seen) return undefined;
    var l = view.look(), D = view.data(), old = seen, f0 = view.fields(), words = D.fields.map(function (f) { return (f.codes || []).map(function (c) { return c.code; }); }), auto = { g: D.grades.map(function (g) { return g.auto; }), f: D.fields.map(function (f) { return f.auto; }) }; remember();
    return function (d) {
      var k = { cuts: {}, cut: {}, hide: {}, turn: 0 }, P = d.models || [], G = H.groups(P), O = [0, 1, 2].map(function (i) { return ((old.origin || [])[i] || 0) - ((d.origin || [])[i] || 0); }), lo = [1e15, 1e15, 1e15], hi = [-1e15, -1e15, -1e15], s = l.slice, c = l.cam, own = l.own || {}, n, r, v, any = old.grades.length + old.rocks.length > 0;
      function find(list, tests) { var at = -1; tests.some(function (t) { return list.some(function (q, i) { if (t(q)) at = i; return at >= 0; }); }); return at; }
      function grade(i) { var q = old.grades[i]; return !q ? -1 : find(d.grades, [function (x) { return x.key === q.key; }, function (x) { return x.name === q.name && x.unit === q.unit; }]); }
      function rock(i) { var q = old.rocks[i]; return !q ? -1 : find(d.rocks, [function (x) { return x.name === q.name && x.table === q.table; }, function (x) { return x.base === q.base; }]); }
      function value(i) { var q = f0[i]; return !q ? -1 : find(G, [function (x) { return x.type === q.type && x.name.toLowerCase() === q.name.toLowerCase(); }]); }
      function place(id) { var f = String(id).charAt(0) === 'f', i = f ? value(+id.slice(1)) : grade(+id); return i < 0 ? '' : (f ? 'f' : '') + i; } // the name under which cut-offs are kept
      function moved(was, now, x) { var y = {}; Object.keys(x).forEach(function (i) { var j = +i < 0 ? -1 : now.indexOf(was[i]); if (+i < 0 || j >= 0) y[j] = 1; }); return y; } // hidden codes
      ['sz', 'pal', 'px', 'wpx', 'fat', 'vex', 'bg', 'names', 'grid', 'flat', 'waste', 'mesh', 'psz', 'nohole', 'own'].forEach(function (q) { k[q] = l[q]; }); if (!d.holes.length) k.nohole = 0; if (own.wide) k.wide = l.wide;
      if (any) { if ((n = grade(l.g)) >= 0) k.g = n; if ((r = rock(l.r)) >= 0) k.r = r; if (l.by === 'n' || (l.by === 'g' ? n : r) >= 0) k.by = l.by; if ((n = grade(l.sg)) >= 0) { k.sg = n; k.side = l.side; } }
      Object.keys(l.cuts || {}).forEach(function (i) { var q = place(i); if (q) k.cuts[q] = l.cuts[i]; }); Object.keys(l.cut || {}).forEach(function (i) { var q = place(i); if (q) k.cut[q] = l.cut[i]; });
      Object.keys(l.hide || {}).forEach(function (id) {
        var t = id.charAt(0), i = +id.slice(1), x = l.hide[id], q; if (!Object.keys(x).length) return;
        if (t === 'r') { q = rock(i); if (q >= 0) k.hide['r' + q] = moved(old.rocks[i].codes.map(function (c) { return c.code; }), d.rocks[q].codes.map(function (c) { return c.code; }), x); return; }
        if (t === 'f' && f0[i] && f0[i].type === 'class') { q = value(i); if (q < 0) return; v = []; P.forEach(function (p, a) { var j = G[q].parts[a]; if (j !== undefined) p.data[j].names.forEach(function (w) { if (v.indexOf(String(w)) < 0) v.push(String(w)); }); }); k.hide['f' + q] = moved(words[i], v, x); return; }
        q = place(t === 'g' ? i : id); if (!q) return; if (!k.cuts[q]) k.cuts[q] = auto[t][i]; k.hide[(t === 'g' ? 'g' : '') + q] = x; // a hidden class only means something together with the cut-offs of that moment
      });
      d.holes.forEach(function (h) { h.path.forEach(function (p) { for (var j = 0; j < 3; j++) { lo[j] = Math.min(lo[j], p[j]); hi[j] = Math.max(hi[j], p[j]); } }); }); P.forEach(function (p) { for (var j = 0; j < 3; j++) { v = p.o[j] - ((d.origin || [])[j] || 0); lo[j] = Math.min(lo[j], v + p.lo[j]); hi[j] = Math.max(hi[j], v + p.hi[j]); } });
      if (s.on || own.half) { // the slice stays at its place in the ground, unless nothing is there any more
        n = s.kind === 'z' ? [0, 0, 1] : [Math.sin((s.kind === 'n' ? 0 : s.kind === 'e' ? 90 : s.az) * RAD), Math.cos((s.kind === 'n' ? 0 : s.kind === 'e' ? 90 : s.az) * RAD), 0]; k.slice = { on: s.on, kind: s.kind, az: s.az, half: s.half, pos: s.pos + n[0] * O[0] + n[1] * O[1] + n[2] * O[2] };
        r = [0, 0]; n.forEach(function (c, j) { r[0] += Math.min(c * lo[j], c * hi[j]); r[1] += Math.max(c * lo[j], c * hi[j]); }); if (k.slice.pos < r[0] - s.half || k.slice.pos > r[1] + s.half) { k.slice.on = 0; k.slice.pos = (r[0] + r[1]) / 2; }
      }
      c.t = c.t.map(function (v, j) { return v + O[j]; }); if (c.t.some(function (v, j) { var q = (hi[j] - lo[j]) / 2 + 1; return v < lo[j] - q || v > hi[j] + q; }) || (s.on && !k.slice.on)) c.all = 1; k.cam = c; // looking at nothing: then at everything, from the same side
      if (P.length) k.parts = recalled(); return k;
    };
  }
  function rerun() { run(settings()); }

  // ------------------------------------------------------------------ the file to share
  function chosen() {
    var l = view.look(), d = model.data, P = d.models || [], f = view.fields(), own = dressed(), on = function (k, yes) { return picks[k] === undefined ? yes : picks[k]; }, pick = function (list, kind, yes) { return list.map(function (q, i) { return i; }).filter(function (i) { return on(kind + (list[i].key || list[i].name + '|' + list[i].table), yes(i)); }); };
    return { look: l, title: $('title').value.trim() || own.title || '', note: $('note').value.trim() || own.note || '', credit: $('credit').checked, coords: !$('nocoord').checked, names: !$('noname').checked, stills: $('stills').checked,
      grades: pick(d.grades, 'g', function (i) { return (l.by === 'g' && l.g === i) || (l.side !== 'none' && l.sg === i) || (l.by !== 'g' && l.side === 'none' && i === 0 && l.by !== 'r'); }), rocks: pick(d.rocks, 'r', function (i) { return l.by === 'r' ? l.r === i : i === 0; }),
      fields: f, twins: f.map(function (q) { return q.twin; }), hidden: on('hidden', false), texts: on('texts', false), away: P.filter(function (p, i) { return l.parts[i].off; }).length + (d.holes.length && l.nohole ? 1 : 0),
      values: f.map(function (q, i) { return i; }).filter(function (i) { return on('v' + f[i].type + '|' + f[i].name, P.some(function (p, k) { var s = l.parts[k]; return !s.off && (s.by === i || s.ff === i && typeof s.min === 'number'); })); }) };
  }
  function parts() { // tick boxes for what goes in, and the list of what the file will hold
    var c = chosen(), d = model.data, u = d.unit, l = c.look, holes = d.holes.length && (!l.nohole || c.hidden) ? d.holes.length : 0, P = (d.models || []).filter(function (p, i) { return !l.parts[i].off || c.hidden; }), words = (d.models || []).some(function (p) { return p.data.some(function (q) { return q.type === 'text'; }); }), row = function (key, on, words) { return '<label class="hv__tick"><input type="checkbox" data-part="' + esc(key) + '"' + (on ? ' checked' : '') + '> ' + esc(words) + '</label>'; }, has = [], fine, lost, rows;
    rows = (d.holes.length && (!l.nohole || c.hidden) ? d.grades.map(function (g, i) { return row('g' + g.key, c.grades.indexOf(i) >= 0, g.name + (g.unit ? ' (' + g.unit + ')' : '')); }).concat(d.rocks.map(function (r, i) { return row('r' + (r.key || r.name + '|' + r.table), c.rocks.indexOf(i) >= 0, 'Rock codes: ' + r.name); })) : [])
      .concat(c.fields.map(function (f, i) { return row('v' + f.type + '|' + f.name, c.values.indexOf(i) >= 0, 'Values in the model: ' + f.name); })).concat(words ? [row('texts', c.texts, 'Words that belong to the parts')] : []).concat(c.away ? [row('hidden', c.hidden, c.away === 1 ? 'The part that is hidden now' : 'The ' + c.away + ' parts that are hidden now')] : []);
    fine = document.activeElement; fine = fine && fine.getAttribute && fine.getAttribute('data-part'); $('parts').innerHTML = rows.join(''); if (fine) [].some.call($('parts').querySelectorAll('input'), function (q) { return q.getAttribute('data-part') === fine && (q.focus(), true); }); $('partsbox').hidden = !rows.length;
    $('noname').parentNode.lastChild.textContent = ' The names of ' + (!P.length ? 'the holes' : holes ? 'holes and parts' : 'the parts');
    if (holes) has.push(H.fmt(holes) + (holes === 1 ? ' hole path' : ' hole paths') + ', to the nearest 5 cm' + (u === 'ft' ? ' or so' : ''));
    if (P.length) { fine = P.reduce(function (m, p) { return Math.max(m, p.q); }, 0); has.push(tally(P).join(', ') + (triangles(P) ? ', ' + H.fmt(triangles(P)) + (triangles(P) === 1 ? ' triangle' : ' triangles') : '') + (fine ? ', to the nearest ' + (fine < 0.0099 ? H.trim(fine * 1000, 3) + ' thousandth' : 'hundredth') + (u === 'ft' ? ' of a foot' : ' of a metre') : '')); }
    if (!holes && !P.length) has.push('nothing, because everything is hidden'); else {
      if (holes || !P.length) has.push(c.names ? 'the real hole names' : 'no hole names: they become Hole 1, Hole 2 and so on'); if (P.length) has.push(c.names ? 'the names of the parts' : 'no names of parts: they become Surface 1, Lines 2 and so on');
      has.push(c.coords ? 'the real coordinates and elevations' : 'no real coordinates: only distances from the south-west corner and depths below the highest ' + (holes ? 'collar' : 'point'));
      if (holes) { c.grades.forEach(function (i) { has.push('every ' + d.grades[i].name + ' result you loaded (' + H.fmt(d.grades[i].per.reduce(function (s, l) { return s + l.length / 3; }, 0)) + '), with its From and To'); });
        c.rocks.forEach(function (i) { has.push('the rock codes from ' + d.rocks[i].table); }); if (!c.grades.length && !c.rocks.length) has.push('no grades and no rock codes'); }
      if (P.length) { rows = c.values.filter(function (i) { return Object.keys(c.fields[i].parts).some(function (k) { return P.indexOf(d.models[k]) >= 0; }); }); if (rows.length) has.push('these values of the model: ' + some(rows.map(function (i) { return c.fields[i].name; }))); else if (c.fields.length) has.push('no values of the model');
        if (!c.names && rows.some(function (i) { return c.fields[i].type === 'class'; })) has.push('the names of the classes in these values, such as rock types');
        lost = {}; P.forEach(function (p) { var s = l.parts[d.models.indexOf(p)]; if (p.kind === 'blocks' && s.ff >= 0 && typeof s.min === 'number' && c.values.indexOf(s.ff) < 0) lost[c.fields[s.ff].name] = 1; }); lost = Object.keys(lost); if (lost.length) has.push('which blocks are above the cut-off, but not the values of ' + some(lost)); }
      if (c.away) has.push(c.hidden ? 'also what is hidden now: the other person can switch it on' : 'nothing of what is hidden now');
    }
    if (c.title || c.note) has.push('your title and note'); if (c.stills) has.push('four still pictures, for phones and mail programs that do not run the 3D view');
    $('has').innerHTML = has.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join(''); ['save', 'try'].forEach(function (id) { if (!$(id).dataset.busy) $(id).disabled = !holes && !P.length; });
    return c;
  }
  // The size is worked out when the visitor looks at that part of the page: one still picture is made and weighed for the four.
  var near = !root.IntersectionObserver; if (!near) new root.IntersectionObserver(function (l) { near = l[l.length - 1].isIntersecting; if (near) later(); }, { rootMargin: '200px' }).observe($('size'));
  function later() {
    root.clearTimeout(timer);
    timer = root.setTimeout(function () {
      if (!model || !model.data || !view || view.failed) return;
      var c = parts(), n; if (!near) return;
      var d = parcel(model.data, c.look, c), M = d.models; d.models = []; n = JSON.stringify(H.pack(d)).length + M.reduce(function (s, m) { return s + H.partSize(m); }, 0) + H.source().length + 3500 + (c.stills ? 3.8 * view.picture(STILL).toDataURL('image/jpeg', FINE).length : 0);
      $('size').textContent = 'About ' + size(n) + (n > 18e6 ? '. Many mail programs refuse attachments of this size: send a link instead' : '');
    }, 400);
  }
  var STILL = { w: 560, h: 500, scale: 1.9 }, FINE = 0.75;                                                // large words, because phones show them small
  function stills(d) { // drawn from the data that goes into the file, so nothing else can show in them
    var e = el('div'), out = [], v; e.style.cssText = 'position:fixed;left:-4000px;top:0;width:' + STILL.w + 'px;height:' + STILL.h + 'px;visibility:hidden'; DOC.body.appendChild(e);
    v = H.create(e, d, { look: d.look });
    if (!v.failed) [['The view as it was saved'], ['From above, north is up', 'above'], ['From the south, looking north', 'south'], ['From the west, looking east', 'west']].forEach(function (q) { out.push([q[0], v.picture({ w: STILL.w, h: STILL.h, scale: STILL.scale, view: q[1] }).toDataURL('image/jpeg', FINE)]); });
    if (v.destroy) v.destroy(); e.remove(); return out;
  }
  // The picture holds what the file holds: the view itself when everything in it goes into the file, else drawn again from those data only.
  function picture() {
    var c = chosen(), l = c.look, s = view.info().size, has = function (list, i) { return list.indexOf(i) >= 0; }, holes = model.data.holes.length && !l.nohole, d, e, v, out;
    if (c.names && c.coords && (!holes || ((l.by !== 'g' || has(c.grades, l.g)) && (l.by !== 'r' || has(c.rocks, l.r)) && (l.side === 'none' || has(c.grades, l.sg)))) && l.parts.every(function (q) { return q.off || ((!(q.by >= 0) || has(c.values, q.by)) && (!(q.ff >= 0 && typeof q.min === 'number') || has(c.values, q.ff))); })) return view.picture({ scale: 2 });
    d = parcel(model.data, l, c); e = el('div'); e.style.cssText = 'position:fixed;left:-9000px;top:0;width:' + s[0] + 'px;height:' + s[1] + 'px;visibility:hidden'; DOC.body.appendChild(e);
    v = H.create(e, d, { look: d.look }); if (!v.failed) out = v.picture({ scale: 2 }); if (v.destroy) v.destroy(); e.remove(); if (!out) throw new Error('the browser gave no second 3D view. Load the page again'); return out;
  }
  async function make() {
    var c = parts(), d = parcel(model.data, c.look, c), text, i; d.look.turn = $('spin').checked ? 1 : 0;
    for (i = 0; i < d.models.length; i++) d.models[i].packed = await H.pressed(d.models[i]);
    text = page(H.pack(d), c.stills ? stills(d) : []);
    return { blob: new Blob([text], { type: 'text/html' }), name: slug(c.title || (d.models.length ? 'model 3d' : '')) + '.html', bytes: text.length };
  }
  function busy(b, words, fn) { // fn may take its time and give a promise
    var t = b.textContent; b.disabled = true; b.dataset.busy = 1; b.textContent = words;
    root.setTimeout(function () { new Promise(function (r) { r(fn()); }).catch(function (e) { $('done').hidden = false; $('said').textContent = 'That did not work: ' + e.message; }).then(function () { delete b.dataset.busy; b.disabled = false; b.textContent = t; }); }, 40);
  }
  function snippet(name) { return '<iframe src="' + name + '" title="' + (model.data.models && model.data.models.length ? 'Model in 3D' : 'Drill holes in 3D') + '" style="width:100%;height:600px;border:0" loading="lazy" allowfullscreen></iframe>\n<p><a href="' + name + '">Open the 3D view on its own page</a></p>'; }

  $('save').addEventListener('click', function () { busy(this, 'Making the file...', async function () { var f = await make(); F.save(f.blob, f.name); $('done').hidden = false; $('said').textContent = 'Saved as ' + f.name + ', ' + size(f.blob.size) + '. Open it once yourself before you send it.'; $('code').value = snippet(f.name); }); });
  $('try').addEventListener('click', function () { var w = root.open('', '_blank'); busy(this, 'Making the file...', async function () { var f, u; try { f = await make(); } catch (e) { if (w) w.close(); throw e; } u = URL.createObjectURL(f.blob); if (w) w.location.href = u; else F.save(f.blob, f.name); root.setTimeout(function () { URL.revokeObjectURL(u); }, 60000); }); });
  $('png').addEventListener('click', function () { busy(this, 'Drawing...', function () { picture().toBlob(function (b) { F.save(b, slug($('title').value || (model.data.holes.length ? '' : 'model 3d')) + '.png'); }, 'image/png'); }); });
  $('copy').addEventListener('click', function () { var b = this, t = $('code'); t.select(); if (root.navigator.clipboard) root.navigator.clipboard.writeText(t.value).then(function () { b.textContent = 'Copied'; root.setTimeout(function () { b.textContent = 'Copy the two lines'; }, 1800); }, function () { }); });
  ['title', 'note'].forEach(function (id) { $(id).addEventListener('input', function () { if (view && !view.failed) view.words($('title').value.trim() || dressed().title || '', $('note').value.trim() || dressed().note || '', $('credit').checked); later(); }); });
  ['credit', 'nocoord', 'noname', 'stills', 'spin'].forEach(function (id) { $(id).addEventListener('change', function () { if (view && !view.failed && id === 'credit') view.words(model.data.title, model.data.note, this.checked); later(); }); });
  $('parts').addEventListener('change', function (e) { if (e.target.dataset.part) { picks[e.target.dataset.part] = e.target.checked; later(); } });

  // ------------------------------------------------------------------ files in
  function newName(n) { var out = n, k = 2; while (this[out]) out = n + ' (' + k++ + ')'; this[out] = 1; return out; }
  var MODEL = /\.(omf|dxf|obj|stl|ply|ts|pl|vs|gp|so|sg|vo|wl|gocad)$/i, TABLE = /\.(csv|txt|tsv|dat|asc)$/i, EXCEL = /\.(xls[xmb]?|xlt[xm])$/i, line = Promise.resolve();
  function script(src) { return new Promise(function (yes, no) { if (root.ModelFiles) { yes(); return; } var s = DOC.createElement('script'); s.src = src; s.onload = yes; s.onerror = function () { no(new Error('the part of this page that reads models did not load. Load the page again')); }; DOC.head.appendChild(s); }); }
  // The worker is made of three files of this site. The page keeps them once it is at rest, so that a model opens also when the internet is gone by then.
  var kept = null;
  function keep() {
    if (!kept) kept = Promise.all([ME, at('hole-3d.js'), READER].map(function (u) { return root.fetch(u).then(function (r) { if (!r.ok) throw new Error(r.status); return r.blob(); }).then(function (b) { return root.URL.createObjectURL(new root.Blob([b], { type: 'text/javascript' })); }); })).catch(function () { kept = null; return null; });
    return kept;
  }
  function away(job) { return keep().then(function (own) { // the work in a worker. Gives { format, name, units, notes, parts }
    return new Promise(function (yes, no) {
      var w = null, list = [], alive = false, start = own && root.URL.createObjectURL(new root.Blob(['self.HV=' + JSON.stringify(own.slice(1)) + ';importScripts(' + JSON.stringify(own[0]) + ')'], { type: 'text/javascript' }));
      function hear(m) { if (m.say) see(m.say, m.done); if (m.part) list.push(m.part); if (m.end) { m.end.parts = list; yes(m.end); } if (m.bad) no(new Error(m.bad)); if (w && (m.end || m.bad)) w.terminate(); }
      function here() { script(own ? own[2] : READER).then(function () { return work(job, hear, function () { return new Promise(function (r) { root.setTimeout(r, 15); }); }); }).catch(function (e) { hear({ bad: String(e.message || e) }); }); } // no worker to be had: in the page itself, with pauses
      try { w = new root.Worker(start || ME + '#' + encodeURIComponent(JSON.stringify([at('hole-3d.js'), READER]))); } catch (e) { here(); return; }
      w.onmessage = function (e) { if (e.data.hello) { alive = true; if (start) root.URL.revokeObjectURL(start); w.postMessage(job, job.buf ? [job.buf] : []); } else hear(e.data); };
      w.onerror = function (e) { if (e.preventDefault) e.preventDefault(); if (alive) hear({ bad: 'the browser stopped while reading it. It may be too large for the memory of this computer' }); else { w.terminate(); w = null; here(); } };
    });
  }); }
  function load(files) { line = line.then(function () { return take(files); }).catch(function (e) { status('That did not work: ' + e.message, true); }); return line; } // one drop after the other
  async function take(files) {
    var T = isExample ? [] : tables.slice(), M = isExample ? [] : models.slice(), bad = [], none = [], again = [], told = [], here = dict(), taken = dict(), mtl = '', count = 0, i, f, n, key, start, buf, was, got, m, look;
    if (!files.length) return;
    see('Reading ' + (files.length === 1 ? files[0].name : files.length + ' files') + '...'); await new Promise(function (r) { root.setTimeout(r, 30); });
    T.forEach(function (t) { taken[t.name] = 1; }); M.forEach(function (t) { taken[t.file] = 1; });
    // A file with the name of an earlier one is its new version: it takes the place of the old one. Two files of one name in the same drop stay two.
    function enter(list, old, now, name) { // name: where the name stands. Old names become free again
      var at = old.length ? list.indexOf(old[0]) : list.length; old.forEach(function (q) { delete taken[q[name]]; list.splice(list.indexOf(q), 1); });
      now.forEach(function (q) { q[name] = newName.call(taken, q[name]); }); list.splice.apply(list, [at, 0].concat(now)); count += now.length;
    }
    function inherit(now, old) { // what the visitor chose by hand for a table also counts for its new version
      now.forEach(function (x) {
        var o = old.filter(function (q) { return q.own === x.own; })[0] || (old.length === 1 && now.length === 1 ? old[0] : null); if (!o) return; x.open = o.open; if (!o.hand && !o.chosen) return;
        if (o.headers.join('\n') !== x.headers.join('\n')) { told.push(x.name); return; }
        x.type = o.type; x.col = Object.assign({}, o.col); x.hand = o.hand; x.chosen = o.chosen; if (o.chosen) x.note = ''; regrade(x);
      });
    }
    for (i = 0; i < files.length; i++) if (/\.mtl$/i.test(files[i].name)) mtl += await files[i].text() + '\n'; // the colours of an OBJ stand in a file of their own
    for (i = 0; i < files.length; i++) {
      f = files[i]; n = f.name; if (/\.mtl$/i.test(n) && files.length > 1) continue; key = n.toLowerCase(); got = null;
      was = here[key] ? [[], []] : [T.filter(function (t) { return String(t.file).toLowerCase() === key; }), M.filter(function (q) { return String(q.source).toLowerCase() === key; })];
      try {
        if (/\.mtl$/i.test(n)) throw new Error('it only holds the colours of an OBJ file. Choose both files together');
        if (/\.dwg$/i.test(n)) throw new Error('this is a DWG drawing. Save it as DXF first');
        if (/\.(ods|numbers|gsheet)$/i.test(n)) throw new Error('it belongs to another spreadsheet program. Save it there as .xlsx or CSV');
        if (/\.(lfview|lfproj|scene|dm|str|dtm|00t|aproj|mdb|accdb|gdb|shp|zip|rar|7z|bmf|tridb|arch_d)$/i.test(n)) throw new Error(/zip|rar|7z/i.test(n.slice(-4)) ? 'it is an archive. Unpack it first and choose the files inside' : 'it belongs to another program. Export surfaces and lines from there as OMF or DXF, and drill holes as CSV or Excel');
        try { buf = await f.arrayBuffer(); } catch (e) { throw new Error('the browser cannot open it. If it is a folder, choose the files inside it. If it was changed or moved just now, choose it again'); }
        start = String.fromCharCode.apply(null, new Uint8Array(buf, 0, Math.min(600, buf.byteLength)));
        if (EXCEL.test(n) || start.slice(0, 4) === '%PDF' || (TABLE.test(n) && !/^\s*GOCAD\s/m.test(start))) got = await open(n, buf, F);
        else {
          if (!MODEL.test(n) && !TABLE.test(n) && !/^(\x84\x83\x82\x81|ply\s|\s*GOCAD\s|\s*solid\s|\s*0\s*\r?\n\s*SECTION)/.test(start)) throw new Error('it is not a table (Excel, CSV) and not a model that this page knows (OMF, DXF, OBJ, STL, PLY, GOCAD)');
          m = await away({ name: n, buf: buf, mtl: mtl }); if (!m.parts.length) throw new Error('it holds nothing that can be drawn');
        }
        buf = null;
        if (got) { none = none.concat(got.empty); got.forEach(function (t) { t.own = t.name; }); inherit(got, was[0]); enter(T, was[0], got, 'name'); enter(M, was[1], [], 'file'); }
        else {
          m.source = m.file = n; if (was[1].length) { remember(); start = was[1].reduce(function (l, q) { return l.concat(q.parts); }, []); m.parts.forEach(function (p) { var o = start.filter(function (q) { return q.kept && q.name === p.name && q.kind === p.kind; })[0]; if (o) { p.kept = o.kept; start.splice(start.indexOf(o), 1); } }); }
          enter(M, was[1], [m], 'file'); enter(T, was[0], [], 'name');
        }
        here[key] = 1; if (was[0].length + was[1].length) again.push(n);
      } catch (e) { bad.push(n + ' was not read: ' + String(e.message || e).replace(/[.\s]+$/, '') + '.' + (was[0].length + was[1].length ? ' The version that was loaded before is still shown.' : '')); }
    }
    trouble = bad; grey = none;
    if (!count) { drawTables(); $('read').hidden = false; $('read').open = true; status(bad[0] || none[0] || 'Nothing to read in that file.', true); return; }
    news = again.length ? [['info', some(again) + (again.length === 1 ? ' replaces the file of the same name' : ' replace the files of the same names') + ' that ' + (again.length === 1 ? 'was' : 'were') + ' loaded before. To keep both versions, give one of them another name.']] : [];
    if (told.length) news.push(['warn', 'The headings in ' + some(told) + ' are not the same as in the version before, so the columns that you had chosen by hand were not taken over. Check them in the list of tables.']);
    brief = (again.length ? ' ' + (again.length === 1 ? again[0] + ' was' : again.length + ' files were') + ' replaced.' : '') + (bad.length ? ' ' + many(bad.length, 'file') + (bad.length === 1 ? ' was' : ' were') + ' not read, see "' + $('read').querySelector('summary').textContent + '".' : '');
    if (isExample) { opt = blank(); picks = {}; isExample = ''; badAdd = ''; } else look = settings();
    tables = T; models = M; $('read').hidden = false; $('read').open = bad.length + none.length > 0 || tables.some(function (t) { return t.note || MUST[t.type].some(function (r) { return t.col[r] == null; }); }); if ($('again')) $('again').hidden = false; run(look);
  }
  $('input').addEventListener('change', function () { load([].slice.call(this.files)); this.value = ''; });
  // Files can be dropped anywhere on the page. Beside the box the browser would open them and leave the page.
  var drop = $('drop'), over = 0, holds = function (e) { return !!e.dataTransfer && [].indexOf.call(e.dataTransfer.types || [], 'Files') >= 0; };
  ['dragover', 'dragenter'].forEach(function (k) { DOC.addEventListener(k, function (e) { if (!holds(e)) return; e.preventDefault(); root.clearTimeout(over); drop.classList.add('is-over'); }); });
  ['dragleave', 'drop'].forEach(function (k) { DOC.addEventListener(k, function (e) { if (!holds(e)) return; e.preventDefault(); over = root.setTimeout(function () { drop.classList.remove('is-over'); }, 80); }); });
  DOC.addEventListener('drop', function (e) { if (!holds(e)) return; if (!box.contains(e.target)) box.scrollIntoView({ block: 'start' }); load([].slice.call(e.dataTransfer.files)); });
  $('files').addEventListener('click', function (e) { // a model file taken out again
    var i = e.target.dataset && e.target.dataset.out, l; if (i == null) return; l = settings(); models.splice(+i, 1); trouble = []; grey = []; news = []; if (!models.length && !tables.length) { show(FORM ? 'a' : 'holes'); return; } run(l); $('read').querySelector('summary').focus();
  });
  $('files').addEventListener('change', function (e) {
    var d = e.target.dataset, t, q;
    if (d.type != null) { t = tables[+d.type]; t.type = e.target.value; t.chosen = 1; t.note = ''; if (t.type === 'survey' && t.col.depth == null && t.col.total != null) t.col.depth = t.col.total; if (t.type === 'collar' && t.col.total == null && t.col.depth != null) t.col.total = t.col.depth; regrade(t); }
    else if (d.col) { q = d.col.split('|'); t = tables[+q[0]]; if (e.target.value === '') delete t.col[q[1]]; else t.col[q[1]] = +e.target.value; t.hand = t.hand || {}; t.hand[q[1]] = 1; t.open = true; regrade(t); }
    else return;
    rerun(); var again = DOC.querySelector(d.col ? '#hv [data-col="' + d.col + '"]' : '#hv [data-type="' + d.type + '"]'); if (again) again.focus();
  });
  $('angles').addEventListener('change', function (e) {
    var t = e.target, id = t.id, v, list;
    if (t.dataset.order != null) reorder(models[+t.dataset.order], t.value);
    else if (t.dataset.dip != null) opt.dip[model.read.dip[+t.dataset.dip].table] = t.value;
    else if (id === 'hv-add') { v = t.value.trim() ? degrees(t.value) : 0; badAdd = v === v && Math.abs(v) <= 360 ? '' : t.value.trim().slice(0, 40); if (badAdd) { drawAngles(); $('add').focus(); return; } opt.add = v; } else if (id === 'hv-unit') opt.unit = t.value || undefined; else if (id === 'hv-dunit') opt.dunit = t.value || undefined; else if (id === 'hv-far') opt.far = t.checked;
    else if (t.dataset.use != null) { list = [].slice.call($('angles').querySelectorAll('[data-use]:checked')); if (list.length > 12) { t.checked = false; $('most').hidden = false; return; } opt.use = list.map(function (q) { return model.columns[+q.dataset.use].key; }); }
    else return;
    rerun(); if (id && DOC.getElementById(id)) DOC.getElementById(id).focus();
  });
  $('rocklist').addEventListener('input', function (e) { var d = e.target.dataset.rock, q, c; if (!d) return; q = d.split('|'); c = model.data.rocks[q[0]].codes[q[1]]; c.colour = e.target.value; opt.colours[c.code] = e.target.value; view.set({}); });
  box.addEventListener('click', function (e) {
    var a = e.target.closest('a[href^="#hv-"]'), t = a && DOC.getElementById(a.getAttribute('href').slice(1)), f; if (!t) return;
    e.preventDefault(); $('read').open = true; t.scrollIntoView({ block: 'center' }); f = t.querySelector('select,input'); if (f) f.focus({ preventScroll: true });
  });
  if ($('again')) $('again').addEventListener('click', function () { show(FORM ? 'a' : 'holes'); });
  [].forEach.call(box.querySelectorAll('[data-made]'), function (b) { b.addEventListener('click', function () { show(b.dataset.made); }); });
  if ($('sheets')) $('sheets').addEventListener('click', function () {
    var t = example(); busy(this, 'Making the file...', function () { F.workbook(t.map(function (q) { return { name: q.name.replace('.csv', ''), head: q.headers, rows: q.rows.map(function (r) { return r.c.map(function (v) { return v !== '' && isFinite(v) ? +v : v; }); }) }; })).then(function (w) { F.save(w.blob, 'example-drill-tables.xlsx'); }); });
  });

  // The examples. The one with only holes opens with rock on the holes and gold beside them; on a small screen the legend of both would hide the holes.
  var STARTS = { holes: { cuts: { 0: [0.1, 0.5, 1, 3, 10] }, turn: 1, by: 'r', side: 'discs' }, a: { cuts: { 0: [0.1, 0.5, 1, 3, 10] }, turn: 1, parts: [{ a: 0.7 }, { a: 0.5 }, { a: 0.5 }, { a: 0.5 }, { a: 0.5 }, { a: 0 }] }, b: { turn: 1, cuts: { f0: [0.2, 0.5, 1, 2, 4, 8] }, parts: [{ min: 0.5 }] } };
  function show(which) {
    function set(t, m) { tables = t; models = m; isExample = which; opt = blank(); trouble = []; grey = []; news = []; brief = badAdd = ''; picks = {}; if ($('again')) $('again').hidden = true; $('title').value = $('note').value = ''; run(STARTS[which]); }
    if (which === 'holes') { set(example(), []); return; }
    line = line.then(function () { see('Drawing the example...'); return away({ made: which }); }).then(function (m) { m.file = 'made-up example'; set(which === 'a' ? example() : [], [m]); }).catch(function (e) { status('The example cannot be drawn: ' + e.message, true); });
  }
  if (root.innerWidth < 1000) $('set').open = false;
  show(FORM ? 'a' : 'holes'); (root.requestIdleCallback || root.setTimeout)(keep, root.requestIdleCallback ? { timeout: 4000 } : 1500);
  root.HoleViewer = { view: function () { return view; }, model: function () { return model; }, make: make, load: load, busy: function () { return line; }, example: function () { return isExample; } };  // for tests
})(typeof window !== 'undefined' ? window : this);
