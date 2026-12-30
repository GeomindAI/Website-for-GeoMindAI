/* What is this file? Recognises geology, geophysics, borehole, mine and GIS files by their content first and by their name second.
   Everything runs in the browser. GeoMind AI, 2026. */
(function (root) {
  'use strict';
  var node = typeof module !== 'undefined' && module.exports;
  function text(b, a, n) { var s = '', i, e = Math.min(b.length, a + n); for (i = a; i < e; i++) s += String.fromCharCode(b[i]); return s; }
  function has(s, w) { return s.slice(0, w.length) === w; }
  function many(n, w) { return n.toLocaleString('en-US') + ' ' + w + (n === 1 ? '' : 's'); }
  function round(v) { return String(+(+v).toPrecision(9)); }
  function ending(name) { var m = /\.([A-Za-z0-9_]{1,15})$/.exec(String(name || '').replace(/[\\/]+$/, '')); return m ? m[1].toLowerCase() : ''; }

  // The names inside a zip, from the list at its end.
  function zipNames(b) {
    var v = new DataView(b.buffer, b.byteOffset, b.byteLength), i = b.length - 22, stop = Math.max(0, b.length - 66000), out = [];
    while (i >= stop && v.getUint32(i, true) !== 0x06054b50) i--; if (i < stop) return out;
    var n = v.getUint16(i + 10, true), at = v.getUint32(i + 16, true);
    while (n-- > 0 && at + 46 <= b.length && v.getUint32(at, true) === 0x02014b50) { var l = v.getUint16(at + 28, true); out.push(text(b, at + 46, l)); at += 46 + l + v.getUint16(at + 30, true) + v.getUint16(at + 32, true); }
    return out;
  }
  var SHAPE = { 1: 'points', 3: 'lines', 5: 'polygons', 8: 'points', 11: 'points with heights', 13: 'lines with heights', 15: 'polygons with heights', 18: 'points with heights', 21: 'points with measures', 23: 'lines with measures', 25: 'polygons with measures', 31: 'surfaces' };
  function shape(v) { return ['Holds ' + (SHAPE[v.getInt32(32, true)] || 'an unusual kind of shape') + '.'].concat([36, 44, 52, 60].every(function (k) { return isFinite(v.getFloat64(k, true)); }) && v.getInt32(24) > 50 ? ['East from ' + round(v.getFloat64(36, true)) + ' to ' + round(v.getFloat64(52, true)) + ', north from ' + round(v.getFloat64(44, true)) + ' to ' + round(v.getFloat64(60, true)) + '.'] : []); }
  function lidar(v, b) { var minor = b[25], old = v.getUint32(107, true), n = minor >= 4 && v.byteLength > 255 ? Number(v.getBigUint64(247, true)) : old; return ['Version 1.' + minor + ', ' + many(n || old, 'point') + '.', 'East from ' + round(v.getFloat64(187, true)) + ' to ' + round(v.getFloat64(179, true)) + ', north from ' + round(v.getFloat64(203, true)) + ' to ' + round(v.getFloat64(195, true)) + '.']; }
  function tiff(v) {
    var le = v.getUint8(0) === 0x49, big = v.getUint16(2, le) === 43, out = {}, long = function (p) { return Number(v.getBigUint64(p, le)); };
    var at = big ? long(8) : v.getUint32(4, le), step = big ? 20 : 12, head = big ? 8 : 2; if (at + head > v.byteLength) return { far: true }; var n = big ? long(at) : v.getUint16(at, le);
    for (var i = 0; i < n && at + head + step + i * step <= v.byteLength; i++) {
      var p = at + head + i * step, val0 = p + (big ? 12 : 8), tag = v.getUint16(p, le), type = v.getUint16(p + 2, le), c = big ? long(p + 4) : v.getUint32(p + 4, le), one = type === 3 ? v.getUint16(val0, le) : v.getUint32(val0, le);
      if (tag === 256) out.w = one; else if (tag === 257) out.h = one; else if (tag === 258) out.bits = c > 2 ? 0 : one; else if (tag === 277) out.bands = one; else if (tag === 33550 || tag === 34264) out.placed = true;
      else if (tag === 34735) { out.geo = true; var g = big ? long(val0) : v.getUint32(val0, le); for (var k = 1; k < c / 4 && g + k * 8 + 8 <= v.byteLength; k++) { var id = v.getUint16(g + k * 8, le), val = v.getUint16(g + k * 8 + 6, le); if (id === 3072 && val < 32767 || id === 2048 && !out.epsg && val < 32767) out.epsg = val; } }
    }
    return out;
  }
  // A SEG-Y file has 3,200 bytes of text and 400 bytes of numbers before the first trace.
  function segy(v) {
    if (v.byteLength < 3840) return null; var dt = v.getUint16(3216), ns = v.getUint16(3220), f = v.getUint16(3224), size = { 1: 4, 2: 4, 3: 2, 4: 4, 5: 4, 6: 8, 8: 1, 10: 4, 11: 2, 16: 1 }[f]; if (!size || !ns || dt > 60000) return null;
    var c = v.getUint8(0), c2 = v.getUint8(1); if (!(c === 0xC3 || c === 0x43 || c === 0x40 || c === 0x20) || !(c2 === 0x40 || c2 === 0x20 || c === 0x43 && c2 >= 0x30 && c2 <= 0x34 || c2 >= 0x81)) return null;
    return ['Up to ' + many(Math.floor((v.byteLength - 3600) / (240 + ns * size)), 'trace') + ' of ' + many(ns, 'sample') + ', one every ' + dt / 1000 + ' milliseconds.'];
  }
  function omf(b, v) {
    var out = [text(b, 4, 32).replace(/\0.*$/, '') + '.']; try { var at = Number(v.getBigUint64(52, true)), j = JSON.parse(new TextDecoder('utf-8').decode(b.subarray(at))), n = {}; Object.keys(j).forEach(function (k) { var c = j[k].__class__; if (/Element$/.test(c)) n[c] = (n[c] || 0) + 1; if (c === 'Project' && j[k].name) out.push('Project: ' + j[k].name + '.'); });
      var W = { PointSetElement: 'set of points', LineSetElement: 'set of lines', SurfaceElement: 'surface', VolumeElement: 'block model' }, l = Object.keys(n).map(function (k) { return n[k] + ' ' + (W[k] || k) + (n[k] === 1 ? '' : k === 'PointSetElement' || k === 'LineSetElement' ? '' : 's'); }); if (l.length) out.push('Inside: ' + l.join(', ') + '.'); } catch (e) { out.push('The list of contents could not be read, so the file may be cut short.'); } return out;
  }

  // One line of a table, cut at the separator. A separator between quotes is part of the text.
  function cut(line, sep) { var out = [], c = '', q = false; for (var i = 0; i < line.length; i++) { var ch = line[i]; if (ch === '"') q = !q; else if (ch === sep && !q) { out.push(c.trim()); c = ''; } else c += ch; } out.push(c.trim()); return out; }
  // The name of the well. Version 1.2 writes it after the colon, version 2 before it.
  function wellName(s, ver) { var m = /^[ \t]*WELL[ \t]*\.([^\n]*)/mi.exec(s); if (!m) return ''; var k = m[1].lastIndexOf(':'), a = (k < 0 ? m[1] : m[1].slice(0, k)).trim(), z = k < 0 ? '' : m[1].slice(k + 1).trim(), word = /^well(\s+name)?$/i; return ver && +ver < 2 && z && !word.test(z) || !a ? (word.test(z) ? '' : z) : a; }
  function json(s, all) {
    if (!/^\s*(\{\s*["}]|\[\s*([{\["\]]|-?\d+(\.\d+)?([eE][-+]?\d+)?\s*[,\]]))/.test(s)) return null; var o = null, m; if (all.length < 2e7) try { o = JSON.parse(all); } catch (e) { if (/^\s*\[/.test(s)) return null; }
    var type = o ? String(o.type || '') : (/"type"\s*:\s*"(FeatureCollection|Topology)"/.exec(s) || [])[1] || '';
    if (/^(FeatureCollection|Feature|Point|LineString|Polygon|Multi(Point|LineString|Polygon)|GeometryCollection)$/.test(type)) return ['geojson', (m = all.match(/"type"\s*:\s*"Feature"/g)) ? [many(m.length, 'object') + '.'] : []];
    if (type === 'Topology') return ['json', ['It is TopoJSON: map shapes that share their borders. QGIS or GDAL (driver TopoJSON) reads it.']]; if (type === 'CIMLayerDocument') return ['lyrx']; if (o && o.asset && o.asset.version && (o.meshes || o.scenes || o.nodes || o.asset.generator)) return ['gltf', ['glTF version ' + o.asset.version + '.']]; return ['json'];
  }

  // What the first lines of a text file say. Returns [key, facts].
  function lines(t, ext, all) {
    var s = t.replace(/^\s+/, ''), j, x = /^\s*<(\?xml|!--|!DOCTYPE|[\w:]+)/i.test(s), m;
    var s8 = s.slice(0, 8000); if (/^[ \t]*"?GROUP"?[ \t]*,[ \t]*"?[A-Z][A-Z0-9]{3}"?[ \t,]*\r?$/m.test(s8) && /^[ \t]*"?HEADING"?[ \t]*,/m.test(s8) || /^[ \t]*"?\*\*\??[A-Z][A-Z0-9]{2,4}"?[ \t,]*\r?$/m.test(s8) && /^[ \t]*"?\*\??[A-Z][A-Z0-9]{2,4}_[A-Z0-9]+"?/m.test(s8)) return ['ags'];
    if (/^#GEFID/m.test(s)) return ['gef'];
    if (x) {
      if (/<([\w-]+:)?diggs[\s>]/i.test(s)) return ['diggs']; if (/<kml[\s>]/i.test(s)) return ['kml']; if (/<gpx[\s>]/i.test(s)) return ['gpx']; if (/<LandXML[\s>]/i.test(s)) return ['landxml']; if (/<qgis[\s>]/i.test(s)) return ['qgs'];
      if (/broservices|brocommon|<([\w-]+:)?(CPT_O|BHR_|GMW_|registrationRequest)/i.test(s)) return ['broxml']; if (/<geosoft/i.test(s) || /\.(grd|gdb|map)\.xml$/i.test(ext.full)) return ['geosoftxml']; if (/<VTKFile/i.test(s)) return ['vtk']; if (/opengis\.net\/gml|<gml:/i.test(s)) return ['gml']; if (/<!DOCTYPE html|<html[\s>]/i.test(s)) return ['html']; return ['xml'];
    }
    if ((j = json(s, all))) return j;
    if (/^!Workspace/i.test(s)) return ['wor']; if (/^OziExplorer Map Data File/i.test(s)) return ['map-ozi']; if (/^%%ARANZ/.test(s)) return ['msh-leapfrog']; if (ext.end === 'hdr' && /^[ \t]*NROWS[ \t]+\d/im.test(s) && /^[ \t]*NCOLS[ \t]+\d/im.test(s)) return ['hdr-esri'];
    if (ext.end === 'msh' && /^\d+[ \t]+\d+[ \t]+\d+[ \t]*\r?\n[ \t]*-?[\d.eE+-]+[ \t]+-?[\d.eE+-]+[ \t]+-?[\d.eE+-]+[ \t]*\r?\n/.test(s)) return ['msh-ubc', [(m = /^(\d+)[ \t]+(\d+)[ \t]+(\d+)/.exec(s))[1] + ' by ' + m[2] + ' by ' + m[3] + ' cells.']];
    if (/^\s*(\d+\s*\r?\n[^\n]*\r?\n)*?\s*0\s*\r?\nSECTION/.test(s) && /SECTION/.test(s)) { m = /\$ACADVER\s*\r?\n\s*1\s*\r?\n\s*(AC\d+)/.exec(s); var k = {}, e = all.slice(all.search(/\n\s*2\s*\r?\nENTITIES/)), q; var re = /\n[ ]*0\r?\n(LINE|LWPOLYLINE|POLYLINE|POINT|3DFACE|TEXT|MTEXT|INSERT|CIRCLE|ARC|HATCH|MESH|POLYFACE|SPLINE)\r?\n/g; if (all.search(/\n\s*2\s*\r?\nENTITIES/) >= 0) while ((q = re.exec(e))) { k[q[1]] = (k[q[1]] || 0) + 1; re.lastIndex -= 1; }
      return ['dxf', [m ? 'Version ' + m[1] + (m[1] === 'AC1009' ? ' (AutoCAD R12, which nearly every program reads)' : '') + '.' : ''].concat(Object.keys(k).length ? ['Holds ' + Object.keys(k).map(function (n) { return k[n].toLocaleString('en-US') + ' ' + n; }).join(', ') + '.'] : []).filter(Boolean)]; }
    if (/^\s*(#[^\n]*\r?\n\s*)*~V/i.test(s)) { var c = /~C[^\n]*\n([\s\S]*?)(\n\s*~|$)/i.exec(s), cs = c ? c[1].split('\n').filter(function (l) { return /^\s*[^#~\s]/.test(l); }).map(function (l) { return l.trim().split(/[\s.]/)[0]; }) : [], ver = /^[ \t]*VERS[ \t]*\.[ \t]*([\d.]+)/mi.exec(s), w = wellName(s, ver && ver[1]); return ['las-log', [(ver ? 'Version ' + ver[1] + '. ' : '') + (w ? 'Well: ' + w + '.' : ''), cs.length ? many(cs.length, 'curve') + ': ' + cs.slice(0, 10).join(', ') + (cs.length > 10 ? ' and more' : '') + '.' : ''].filter(Boolean)]; }
    if (/^\s*(!GROUND|GOCAD\s)/.test(s)) return ['gocad', [(m = /^GOCAD\s+(\S+)/m.exec(s)) ? 'Object: ' + m[1] + '.' : ''].filter(Boolean)];
    if (/^# vtk DataFile/i.test(s)) return ['vtk']; if (/^\s*\$MeshFormat/.test(s)) return ['msh']; if (/^ply\r?\n/.test(s)) return ['ply']; if (/^\s*DatasetHeader\s+Begin/i.test(s)) return ['ers']; if (/^EXP\s+[01]\s/.test(s)) return ['e00']; if (/^\s*!table/i.test(s)) return ['tab']; if (/^\s*ENVI\s/.test(s)) return ['envi'];
    if (/(^|\n)#(POINTS|ROWS|GRID|PTSEPARATION|RWSEPARATION|XORIGIN|SENSE|GTYPE)\b/i.test(s)) return ['gxf']; if (/(^|\n)@[^\n]*,\s*GRID\s*,/i.test(s)) return ['zmap'];
    if (/^\s*version\s+\d+[\s\S]{0,400}?(\bdelimiter\b|\bcolumns\b|\bcoordsys\b)/i.test(s)) return ['mif']; if (/^[ \t]*>[ \t]*HEAD/im.test(s.slice(0, 2000))) return ['edi']; if (/^\s*(PROJCS|PROJCRS|GEOGCS|GEOGCRS|COMPD_CS|COMPOUNDCRS)\s*[[(]/i.test(s)) return ['prj', [(m = /[[(]"([^"]+)"/.exec(s)) ? 'It names: ' + m[1] + '.' : ''].filter(Boolean)];
    if (/^solid\b[\s\S]*?\bfacet\b/i.test(s)) return ['stl']; if (ext.end === 'obj' && /^[ \t]*v[ \t]+[-\d]/m.test(s)) return ['obj'];
    if (/^\s*(-?[\d.eE+-]+\s*\r?\n){5}\s*-?[\d.eE+-]+\s*$/.test(s.trim() + '\n'.slice(1)) && s.length < 400 && (m = s.trim().split(/\s+/).map(Number)) && m[0] && m[3] && (/^(wld|[a-z0-9]{2,4}w|[a-z]{3,4}wx?)$/.test(ext.end) || Math.abs(m[4]) > 1000 && Math.abs(m[5]) > 1000)) return ['worldfile'];
    if (/^\/[\s\S]{0,4000}?^[ \t]*(Line|Tie|Base|Test|Trend|Special|Random)[ \t]+[-\w.:]+[ \t]*\r?\n[ \t]*[-\d.*]/im.test(s) || /^[ \t]*(Line|Tie)[ \t]+L?\d[\w.:]*[ \t]*\r?\n[ \t]*[-\d.*eE+/:]+(?:[ \t,]+[-\d.*eE+/:]+)+[ \t]*(\r?\n|$)/im.test(s)) return ['xyz-lines', [(m = all.match(/^[ \t]*(Line|Tie|Base|Test|Trend|Special|Random)[ \t]+\S+/gim)) ? many(m.length, 'survey line') + '.' : ''].filter(Boolean)];
    return null;
  }

  /* detect(buffer, name): { key, sure, facts, first }. sure is 'content' when the bytes prove it and 'name' when only the ending says so. */
  async function detect(buf, name, tools) {
    var n = buf.byteLength, b = new Uint8Array(buf), v = new DataView(buf), t = text(b, 0, 65536), end = ending(name), G = tools && tools.GeoFiles, R = tools && tools.GridFiles, low = String(name || '').toLowerCase();
    var is = function (key, facts) { return { key: key, sure: 'content', facts: (facts || []).filter(Boolean) }; };
    if (!n) return is('empty');
    if (/^\x00\x01\x00\x00Standard (Jet|ACE) DB/.test(t)) {
      var acc = [], names = []; try { var db = G.openAccess(buf); names = db.tables.map(function (q) { return q.name; }); acc = [(b[0x14] === 0 ? 'A Microsoft Access 97 database' : b[0x14] === 1 ? 'A Microsoft Access 2000 to 2003 database' : 'A Microsoft Access database') + ' with ' + many(names.length, 'table') + (names.length ? ': ' + names.slice(0, 8).join(', ') + (names.length > 8 ? ' and more' : '') : '') + '.']; } catch (e) { acc = ['A Microsoft Access database. ' + (e.code === 'encrypted' ? 'It is encrypted, so it needs its password.' : 'It could not be opened: ' + e.message + '.')]; }
      if (names.some(function (q) { return /^GDB_/i.test(q); })) return is('mdb-esri', acc);
      if (end === 'gpj' || end === 'gdt' || end === 'glb') return is(end === 'glb' ? 'glb-gint' : end, acc);
      if (names.indexOf('POINT') >= 0) return is('gpj', acc); return is('mdb', acc);
    }
    if (has(t, 'PK\x03\x04') || has(t, 'PK\x05\x06')) {
      var z = zipNames(b), files = z.filter(function (q) { return !/[\/\\]$/.test(q); }), only = function (re) { return files.length > 0 && files.every(function (q) { return re.test(q); }); }, any = function (re) { return z.some(function (q) { return re.test(q); }); }, some = z.length ? ['Holds ' + many(z.length, 'file') + ': ' + z.slice(0, 6).join(', ') + (z.length > 6 ? ' and more' : '') + '.'] : ['Its list of contents could not be read, so the file may be cut short.'];
      if (any(/^xl\/workbook\.xml$/i)) { var sh = []; try { var wb = await G.unzip(buf, function (q) { return q === 'xl/workbook.xml'; }); sh = (G.decode(wb['xl/workbook.xml']).match(/<sheet\b[^>]*\bname="[^"]*"/g) || []).map(function (q) { return /name="([^"]*)"/.exec(q)[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&'); }); } catch (e2) { } return is('xlsx', sh.length ? [many(sh.length, 'sheet') + ': ' + sh.slice(0, 8).join(', ') + (sh.length > 8 ? ' and more' : '') + '.'] : []); }
      if (any(/^word\/document\.xml$/i)) return is('docx'); if (any(/^ppt\/presentation\.xml$/i)) return is('pptx'); if (any(/^xl\/workbook\.bin$/i)) return is('xlsx'); if (/^mimetypeapplication\/vnd\.oasis\.opendocument\.spreadsheet/.test(t.slice(30, 90))) return is('ods');
      if (any(/\.kml$/i) && (end === 'kmz' || only(/\.(kml|png|jpe?g|gif|bmp|dae|tiff?|ico)$/i))) return is('kmz', some); if (any(/\.qgs$/i) && (end === 'qgz' || only(/\.(qgs|qgd|qgm|qml)$|_styles\.db$/i))) return is('qgz', some); if (any(/\.gdb[\/\\](gdb|timestamps|a[0-9a-f]{8}\.)/i) && files.every(function (q) { return /\.gdb[\/\\]/i.test(q); })) return is('gdb-esri', ['It is packed as a zip. QGIS opens it as it is when the name ends in .gdb.zip.']);
      if (end === 'gsz') return is('gsz', some); if (end === 'omf') return is('omf2', some); if (end === 'gi') return is('gi', some); if (any(/\.shp$/i) && only(/\.(shp|shx|dbf|prj|cpg|sbn|sbx|qix|qmd|qpj|xml|lyrx?|qml|sld|txt|pdf|html?)$/i)) return is('zip-shp', some); return is('zip', some);
    }
    if (has(t, '\xD0\xCF\x11\xE0\xA1\xB1\x1A\xE1')) return end === 'xls' ? is('xls') : end === 'doc' ? is('doc') : end === 'dgn' ? is('dgn-v8') : end === 'gi' ? is('gi') : end === 'mxd' ? is('mxd') : end === 'srf' ? is('srf') : { key: end || 'ole', sure: 'name', facts: ['Inside it is a Microsoft compound file, a container that many Windows programs use.'] };
    if (has(t, 'SQLite format 3\0')) { var gp = text(b, 68, 4) === 'GPKG' || text(b, 68, 3) === 'GP1'; return is(gp || end === 'gpkg' ? 'gpkg' : 'sqlite'); }
    if (has(t, '\x84\x83\x82\x81')) return is('omf', omf(b, v)); if (has(t, 'glTF')) return is('glb-gltf', ['glTF version ' + v.getUint32(4, true) + '.']); if (has(t, 'LASF')) return is(/\.laz$/.test(low) || n > 104 && b[104] & 0x80 ? 'laz' : 'las-lidar', n > 227 ? lidar(v, b) : []);
    if (/^sb[nx]$/.test(end) && n >= 4 && v.getInt32(0) === 9994) return is('sbn'); if (has(t, 'ASTM-E57')) return is('e57'); if (has(t, '\x1F\x8B') || has(t, '7z\xBC\xAF\x27\x1C') || has(t, 'Rar!\x1A\x07')) return is('packed');
    if (n >= 100 && v.getInt32(0) === 9994 && v.getInt32(28, true) === 1000) return is(end === 'shx' ? 'shx' : 'shp', shape(v)); if (has(t, 'NUM_OREC')) return is('gsb');
    if (/^(II\*\0|MM\0\*|II\+\0|MM\0\+)/.test(t)) { var f = {}; try { f = tiff(v); } catch (e3) { } var tf = [f.w && f.h ? f.w.toLocaleString('en-US') + ' by ' + f.h.toLocaleString('en-US') + ' cells' + (f.bands > 1 ? ', ' + f.bands + ' bands' : '') + '.' : f.far ? 'It is large, and its description stands at the end. So this page did not see if it holds its place on the map. QGIS shows that.' : '', f.epsg ? 'Coordinate system: EPSG:' + f.epsg + '.' : '']; return f.geo || f.placed ? is('geotiff', tf) : is('tif', tf); }
    if (has(t, '%PDF')) return is('pdf'); if (has(t, '\x89PNG') || has(t, '\xFF\xD8\xFF') || has(t, 'GIF8') || has(t, 'BM') && v.getUint32(2, true) === n) return is('picture'); if (/^\x00\x00\x00\x0CjP  /.test(t) || has(t, '\xFF\x4F\xFF\x51')) return is('jp2'); if (has(t, 'msid')) return is('sid');
    if (/^AC(10|14|15|18|21|24|27|32)/.test(t) || /^AC10\d\d/.test(t)) return is('dwg', ['Version ' + t.slice(0, 6) + '.']); if (has(t, 'AutoCAD Binary DXF')) return is('dxf', ['The binary kind.']); if (/^[\x08\xC8]\x09\xFE\x02/.test(t)) return is('dgn', ['The older kind, version 7.']);
    if (b[0] === 0x55 && b[1] === 0x3A || b[0] === 0x3A && b[1] === 0x55) return is('sg2'); if (/^[ 0]{0,3}\d{1,4}V\d\.\d\dRECORD/.test(t.slice(0, 20)) || /^.{4}V1\.00RECORD/.test(t.slice(0, 20))) return is('dlis');
    if (R && (end === 'grd' || end === 'gi' || end === 'nc' || /^(DS[ABR][AB]|CDF|HGPC|8BGR|\x89HDF)/.test(t) || /^\s*ncols/i.test(t))) {
      var g = R.identify(buf, name); if (g.id === 'hdf5') return /GEOSCIENCE/.test(t) || end === 'geoh5' ? is('geoh5') : end === 'grd' || end === 'nc' ? is('grd-hdf5') : is('hdf5');
      var K = { surfer6a: 'grd-surfer', surfer6b: 'grd-surfer', surfer7: 'grd-surfer', netcdf: end === 'nc' ? 'nc' : 'grd-gmt', gmt: 'grd-gmt', geosoft: 'grd-geosoft', 'geosoft-unix': 'grd-geosoft', vmapper: 'grd-vmapper', photoshop: 'grd-photoshop', esri: 'asc', rraster: 'grd-r', gxf: 'gxf', zmap: 'zmap', petra: 'petra', gi: 'gi' }[g.id];
      if (K) { var size = ''; if (g.read) try { var q = await R.read(buf, name); size = q && q.nx ? q.nx.toLocaleString('en-US') + ' columns by ' + q.ny.toLocaleString('en-US') + ' rows, one cell every ' + round(q.dx) + '.' : ''; } catch (e4) { } return is(K, [g.say.charAt(0).toUpperCase() + g.say.slice(1) + '.', size]); }
      if (end === 'grd' && g.id === 'unknown') return { key: 'grd', sure: 'name', facts: [g.fix] };
    }
    if (has(t, '\x89HDF\r\n\x1a\n')) return is(end === 'geoh5' || /GEOSCIENCE/.test(t) ? 'geoh5' : 'hdf5');
    var sy = (end === 'segy' || end === 'sgy' || end === 'seg') ? segy(v) : null; if (sy) return is('segy', sy);
    var wide = has(t, '\xFF\xFE') || has(t, '\xFE\xFF'); if (wide || !/[\x00-\x08\x0e-\x1a]/.test(t.slice(0, 8192))) {
      var stop = n < 6e7 ? n : 65536; if (n >= 1e6 && !wide) while (stop > 60000 && b[stop - 1] !== 10) stop--; if (stop <= 60000) stop = Math.min(n, 65536);
      var all = G ? G.decode(stop === n ? buf : buf.slice(0, stop)).replace(/^\uFEFF/, '') : t; t = all.slice(0, 65536); var l = lines(t, { end: end, full: low }, all);
      if (l) { if (l[0] === 'ags' && G) try { var a = G.readAGS(G.decode(buf)), loca = a.groups.filter(function (q) { return /^(LOCA|HOLE)$/.test(q.name); })[0]; l[1] = ['Version ' + (a.edition || a.version) + ', ' + many(a.groups.length, 'group') + (loca ? ', ' + many(loca.rows.length, 'hole') : '') + '.']; } catch (e5) { } return is(l[0], l[1]); }
      var rows = t.split(/\r\n|\r|\n/).filter(function (r) { return r.trim(); }).slice(0, 40), sep = [',', '\t', ';'].filter(function (c) { return rows.length > 1 && rows.slice(0, 5).every(function (r) { var k = cut(r, c).length; return k > 1 && (k === cut(rows[0], c).length || k > 2 && /^(csv|txt|tsv|)$/.test(end)); }); })[0], top = sep ? cut(rows[0], sep) : [];
      var bare = sep && top.every(function (c) { return !c || isFinite(c); }); if (bare && !/^(csv|txt|tsv|)$/.test(end)) return { key: end, sure: 'name', facts: [many(top.length, 'column') + ' of numbers, and no line with headings.'], first: 'Its first line is: ' + rows[0].trim().slice(0, 90) };
      if (sep && /^(csv|txt|tsv|dat|asc|xyz|)$/.test(end)) return is('csv', [bare ? many(top.length, 'column') + ' of numbers, and no line with headings.' : 'Columns: ' + top.slice(0, 10).join(', ') + (top.length > 10 ? ' and more' : '') + '.']);
      return { key: end, sure: 'name', facts: [], first: 'Its first line is: ' + rows.slice(0, 1).join('').trim().slice(0, 90) };
    }
    if (end === 'dbf' && n > 32 && (b[0] & 7) >= 2) { var hl = v.getUint16(8, true), cols = []; for (var o = 32; o + 32 < Math.min(hl, n) && b[o] !== 13; o += 32) cols.push(text(b, o, 11).replace(/\0.*$/, '')); return is('dbf', [many(v.getUint32(4, true), 'row') + ', ' + many(cols.length, 'column') + ': ' + cols.slice(0, 10).join(', ') + (cols.length > 10 ? ' and more' : '') + '.']); }
    if (end === 'stl' && n >= 84 && n === 84 + v.getUint32(80, true) * 50) return is('stl', [many(v.getUint32(80, true), 'triangle') + '.']);
    return { key: end, sure: 'name', facts: [], first: 'Its first bytes are: ' + Array.prototype.slice.call(b, 0, 12).map(function (c) { return ('0' + c.toString(16)).slice(-2).toUpperCase(); }).join(' ') };
  }

  /* A zip, a JSON or an XML file is only a container. When the ending belongs to a kind that the page cannot prove, that kind is the better answer.
     keys: the kinds with this ending. Returns r, or the same as a guess by name with the container as a fact. */
  var BOX = { zip: 'a zip archive', json: 'a JSON file', xml: 'an XML file', sqlite: 'a SQLite database', vtk: 'a VTK file' }, PROVEN = ' pdf picture tif geotiff doc xls csv dwg dxf shp shx dbf sbn cpg mdb gpj gdt glb-gint glb-gltf gltf las-log las-lidar laz dlis segy sg2 stl obj ply ags gef kml gpx gml landxml html omf jp2 tfw worldfile packed ';
  function settle(r, keys) { if (r.sure !== 'content' || !BOX[r.key] || keys.indexOf(r.key) >= 0) return r; var l = keys.filter(function (k) { return PROVEN.indexOf(' ' + k + ' ') < 0 && !/^grd|^las-/.test(k); }); return l.length ? { key: l[0], keys: l, sure: 'name', facts: r.facts, first: 'The content is ' + BOX[r.key] + '.' } : r; }

  var api = { detect: detect, ending: ending, zipNames: zipNames, settle: settle };
  root.WhatFile = api; if (node) { module.exports = api; return; }

  /* ---------- the page ---------- */
  // Every kind of file is a row of a table on the page: id="t-<key>", data-end="gpj gdt", and in it: th = ending, then what it is, how to open it, and the rest.
  var D = root.document, box = D.getElementById('wf'); if (!box) return;
  var $ = function (i) { return D.getElementById('wf-' + i); }, esc = function (t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }, rows = [].slice.call(D.querySelectorAll('tr[id^="t-"]'));
  function row(key) { return D.getElementById('t-' + key); }
  function byEnd(end) { end = /^\d\d[tg]$/.test(end) ? '00' + end.slice(2) : end; return rows.filter(function (r) { return (' ' + (r.dataset.end || '') + ' ').indexOf(' ' + end + ' ') >= 0; }); }
  function size(n) { return n < 1024 ? n + ' bytes' : n < 1048576 ? Math.round(n / 1024) + ' KB' : (n / 1048576).toFixed(n < 1e7 ? 1 : 0) + ' MB'; }
  function button(r, n) { return r.dataset.tool ? '<p><a class="btn btn--primary" href="' + r.dataset.tool + '"' + (n == null ? '' : ' data-give="' + n + '"') + '>Open it here, free</a></p>' : ''; }
  function part(r, i) { return r.cells[i] ? r.cells[i].innerHTML : ''; }
  // one kind of file as a card
  function card(r, head, facts, how, n) { return '<div class="note wf__card"><h3>' + head + '</h3><p>' + part(r, 1) + '</p>' + (facts && facts.length ? '<ul>' + facts.map(function (f) { return '<li>' + esc(f) + '</li>'; }).join('') + '</ul>' : '') + '<h4>How to open it</h4><p>' + part(r, 2) + '</p>' + button(r, n) + (part(r, 3) ? '<h4>Or ask the sender for</h4><p>' + part(r, 3) + '</p>' : '') + (how ? '<p class="caption">' + how + '</p>' : '') + '</div>'; }
  var ASK = '<p><a class="link-arrow" href="/contact/?service=boreholes">Ask us about this file</a></p>', EMPTY = 'It has 0 bytes, so the copy or the download failed. If it is kept in OneDrive or SharePoint, download it fully first.';
  function one(name, r, n) {
    var end = ending(name), same = r.key ? row(r.key) : null, title = '<b>' + esc(name) + '</b>';
    if (r.key === 'empty') return '<div class="note wf__card"><h3>' + title + ' is empty</h3><p>' + EMPTY + '</p></div>';
    if (same && r.sure === 'content') return card(same, title + ' is ' + same.dataset.name, r.facts, 'Recognised by its content.' + (end && (' ' + same.dataset.end + ' ').indexOf(' ' + end + ' ') < 0 ? ' Its name ends in .' + esc(end) + ', which is not usual for this kind of file.' : ''), n);
    var l = r.keys ? r.keys.map(row) : byEnd(end); if (same && l.indexOf(same) < 0) l.unshift(same);
    if (l.length) return (l.length > 1 ? '<p>' + title + ': the content does not say what it is. By its name it could be one of these ' + l.length + '.</p>' : '') + l.map(function (q) { return card(q, l.length > 1 ? q.dataset.name.charAt(0).toUpperCase() + q.dataset.name.slice(1) : title + ' is probably ' + q.dataset.name, r.facts, 'Recognised by its name only. ' + esc(r.first || ''), n); }).join('');
    return '<div class="note wf__card"><h3>' + title + ': we do not know this one</h3><p>The ending' + (end ? ' .' + esc(end) : '') + ' is not in our list, and the content does not give it away. ' + esc(r.first || '') + '</p><p>Ask the sender which program made it, and whether that program can export CSV, DXF, GeoTIFF or PDF.</p>' + ASK + '</div>';
  }
  // "Open it here" takes the file along to the tool. A shapefile or a grid takes the files with the same name along too.
  var given = []; box.addEventListener('click', function (ev) { var a = ev.target.closest && ev.target.closest('a[data-give]'), f = a && given[+a.dataset.give]; if (!f || !root.HandOver || ev.ctrlKey || ev.metaKey || ev.shiftKey) return; ev.preventDefault(); var base = f.name.toLowerCase().split('.')[0]; root.HandOver.give(given.filter(function (q) { return q === f || q.name.toLowerCase().split('.')[0] === base; }).slice(0, 12), a.getAttribute('href')); });
  async function take(list) {
    var fs = [].slice.call(list || []); if (!fs.length) return; given = fs; $('out').innerHTML = '<p>Reading\u2026</p>'; $('name').value = ''; var html = [], names = fs.map(function (f) { return f.name.toLowerCase(); }), short = [];
    for (var i = 0; i < Math.min(fs.length, 60); i++) {
      var f = fs[i], r; try { r = await detect(await (f.size > 3e8 ? f.slice(0, 1e6) : f).arrayBuffer(), f.name, root); } catch (e) { r = { key: ending(f.name), sure: 'name', facts: [], first: 'It could not be read to the end: ' + e.message }; }
      r = settle(r, byEnd(ending(f.name)).map(function (q) { return q.id.slice(2); }));
      if (f.size > 3e8) r.facts = []; r.facts = [size(f.size) + '.'].concat(r.facts || []);
      if (r.key === 'shp') { var base = f.name.toLowerCase().replace(/\.shp$/, ''), gone = ['.shx', '.dbf', '.prj'].filter(function (e) { return names.indexOf(base + e) < 0; }); if (gone.length) r.facts.push((fs.length > 1 ? 'Missing beside it: ' : 'A shapefile is a set of files. You dropped only one: ask for ') + gone.map(function (e) { return base + e; }).join(', ') + '.'); }
      if (fs.length > 3) { var q = r.key && row(r.key); short.push('<tr><th>' + esc(f.name) + '</th><td>' + (r.key === 'empty' ? 'an empty file' : q ? (r.sure === 'content' ? '' : 'probably ') + q.dataset.name : 'not in our list') + '</td><td>' + (q && q.dataset.tool ? '<a href="' + q.dataset.tool + '" data-give="' + i + '">Open it here</a>' : q ? '<a href="#' + q.id + '">How to open it</a>' : '') + '</td></tr>'); } else html.push(one(f.name, r, i));
    }
    $('out').innerHTML = short.length ? '<div class="table-wrap"><table class="table table--fit table--article"><thead><tr><th>File</th><th>What it is</th><th>Open it</th></tr></thead><tbody>' + short.join('') + '</tbody></table></div>' + (fs.length > 60 ? '<p>Only the first 60 of ' + fs.length + ' files are shown.</p>' : '') : html.join('');
  }
  function typed() { var w = $('name').value.trim().toLowerCase(), e = (/\.([a-z0-9_]+)$/.exec(w) || /\.([a-z0-9_]+)/.exec(w) || /([a-z0-9_]+)/.exec(w) || ['', ''])[1], l = e ? byEnd(e) : []; $('out').innerHTML = !e ? '' : l.length ? (l.length > 1 ? '<p>The ending .' + esc(e) + ' is used for ' + l.length + ' different kinds of file. Drop the file above: what is inside often tells them apart.</p>' : '') + l.map(function (q) { return card(q, q.dataset.name.charAt(0).toUpperCase() + q.dataset.name.slice(1)); }).join('') : e.length > 1 ? '<p>The ending .' + esc(e) + ' is not in our list. Drop the file itself: the content may give it away.</p>' : ''; }
  var drop = $('drop'); $('input').addEventListener('change', function () { take(this.files); this.value = ''; }); $('name').addEventListener('input', typed);
  ['dragover', 'dragenter'].forEach(function (e) { box.addEventListener(e, function (ev) { ev.preventDefault(); drop.classList.add('is-over'); }); });
  ['dragleave', 'drop'].forEach(function (e) { box.addEventListener(e, function (ev) { ev.preventDefault(); drop.classList.remove('is-over'); }); });
  box.addEventListener('drop', function (ev) { take(ev.dataTransfer && ev.dataTransfer.files); }); ['dragover', 'drop'].forEach(function (e) { root.addEventListener(e, function (ev) { ev.preventDefault(); }); });
  var asked = /[?&]type=([\w.]+)/.exec(root.location.search); if (asked) { $('name').value = '.' + asked[1].replace(/^\./, ''); typed(); }
  api.take = take;
})(typeof window !== 'undefined' ? window : globalThis);
