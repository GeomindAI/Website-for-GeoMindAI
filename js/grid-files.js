/* Grid files for the browser: reads the formats that share the ending .grd (Geosoft, Surfer 6 text and binary, Surfer 7, netCDF classic
   as GMT writes it) and ESRI ASCII grids. Writes GeoTIFF, ESRI ASCII and XYZ. No page code here, so all of it can be tested in Node.

   Every grid comes out the same way:
     nx, ny   columns and rows        dx, dy   spacing        rot   rotation in degrees, counter-clockwise about the first node
     x0, y0   the first node: the centre of the south-west cell
     z        the values, south row first, west to east, NaN where a cell is empty. A Float64Array when the file holds more digits than 32 bits can
     agrees   Geosoft only: does our reading fit the statistics in the header? 'yes', 'no', or '' when the header holds none. checked = what was compared
     length   netCDF only: the unit of the coordinates when it is not metres or degrees
     rgba     instead of z in a colour grid: four bytes a cell, alpha 0 where it is empty */
(function (root) {
  'use strict';
  function fail(code, message) { var e = new Error(message); e.code = code; return e; }
  function many(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, ','); }
  function pause() { return new Promise(function (r) { setTimeout(r, 0); }); }
  var LITTLE = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1, MOST = 2e8;
  var TYPES = { i1: Int8Array, u1: Uint8Array, i2: Int16Array, u2: Uint16Array, i4: Int32Array, u4: Uint32Array, f4: Float32Array, f8: Float64Array };

  /* ---------- small helpers for bytes ---------- */
  function text(b, at, n) { var s = '', end = Math.min(b.length, at + n); for (var i = at; i < end; i++) s += String.fromCharCode(b[i]); return s; }
  function clean(s) { return s.split('\0')[0].replace(/[\x00-\x1f\x7f-\x9f]/g, ' ').trim(); }
  // A header can claim anything. Nothing is allocated before the claim has been compared with the length of the file.
  function claim(nx, ny) {
    if (!(nx > 0 && ny > 0)) throw fail('damaged', 'The header says ' + nx + ' columns and ' + ny + ' rows. That cannot be right, so the file is damaged.');
    if (nx * ny > MOST) throw fail('big', 'The header says ' + many(nx) + ' columns and ' + many(ny) + ' rows. This page stops at ' + many(MOST) + ' cells, because a browser runs out of memory.');
  }
  function room(buf, at, bytes) {
    if (at + bytes > buf.byteLength) throw fail('cut', 'This file is cut short. By its own header it needs at least ' + many(at + bytes) + ' bytes, and it has ' + many(buf.byteLength) + '. Copy it again from where it came from.');
  }
  function swap(b, size) {
    for (var i = 0; i + size <= b.length; i += size) for (var a = i, z = i + size - 1; a < z; a++, z--) { var t = b[a]; b[a] = b[z]; b[z] = t; }
  }
  // n values of one type. The slice makes any position legal for a typed array. The swap is for files written in the other byte order.
  function pull(buf, at, n, type, little) {
    var T = TYPES[type], size = T.BYTES_PER_ELEMENT, part = buf.slice(at, at + n * size);
    if (size > 1 && little !== LITTLE) swap(new Uint8Array(part), size);
    return new T(part);
  }
  function flip(z, nx, ny) {                                                       // turns the rows upside down, in place
    for (var a = 0, b = (ny - 1) * nx; a < b; a += nx, b -= nx) { var t = z.slice(a, a + nx); z.copyWithin(a, b, b + nx); z.set(t, b); }
    return z;
  }
  function good(d) { return isFinite(d) && Math.abs(d) < 1e30; }
  // The last check on every grid: a place and a spacing that make sense.
  function done(g) {
    g.notes = g.notes || []; var lone = '';
    if (!(g.dx > 0) || !good(g.dx)) { g.dx = g.nx === 1 && g.dy > 0 && good(g.dy) ? g.dy : NaN; lone = 'column'; }
    if (!(g.dy > 0) || !good(g.dy)) { g.dy = g.ny === 1 && g.dx > 0 ? g.dx : NaN; lone = 'row'; }
    if (lone && g.dx > 0 && g.dy > 0) g.notes.push('This grid has one ' + lone + ' only, and its header does not say how ' + (lone === 'row' ? 'high' : 'wide') + ' the cells are. We made them square.');
    if (!(g.dx > 0 && g.dy > 0)) throw fail('damaged', 'The header gives no usable spacing between the ' + (g.dy > 0 ? 'columns' : g.dx > 0 ? 'rows' : 'rows and columns') + ', so the file is damaged.');
    if (!good(g.x0) || !good(g.y0)) throw fail('damaged', 'The header gives no usable position for this grid, so the file is damaged.');
    // cells so small that neighbours come out at the same place: such a header is wrong, and a picture of it cannot be drawn
    if (Math.max(Math.abs(g.x0), Math.abs(g.y0)) * 1e-12 > Math.min(g.dx, g.dy)) throw fail('damaged', 'The header gives a spacing of ' + Math.min(g.dx, g.dy) + ' between the cells. That is too small to be true at this position, so the file is damaged.');
    g.rot = g.rot || 0; g.title = g.title || '';
    return g;
  }

  /* ---------- what kind of file is it? ---------- */
  var GMT = 'gmt grdconvert in.grd -Gout.grd --IO_NC4_CHUNK_SIZE=classic';
  // say completes the sentence "This is ...". fix says what to do when this page cannot read it. code holds commands to run.
  function identify(buf, name) {
    var n = buf.byteLength, v = new DataView(buf), b = new Uint8Array(buf, 0, Math.min(n, 4096)), t = text(b, 0, 4096), low = String(name || '').toLowerCase();
    var I = function (at, big) { return n >= at + 4 ? v.getInt32(at, !big) : NaN; };
    var is = function (id, say, fix, code) { return { id: id, say: say, fix: fix || '', code: code || [], read: fix === undefined }; };
    var starts = function (s) { return t.slice(0, s.length) === s; };
    if (!n) return is('empty', 'an empty file', 'It has 0 bytes, so the copy or the download failed. Get the file again.');
    if (/^(\xEF\xBB\xBF)?DSAA\s/i.test(t)) return is('surfer6a', 'a Surfer 6 text grid');
    if (starts('DSBB')) return is('surfer6b', 'a Surfer 6 binary grid');
    if (starts('DSRB')) return is('surfer7', 'a Surfer 7 binary grid');
    if (starts('CDF\x01') || starts('CDF\x02') || starts('CDF\x05')) return is('netcdf', 'a netCDF classic file, the older kind that GMT writes');
    if (starts('\x89HDF\r\n\x1a\n')) return is('hdf5', 'a netCDF-4 file, which is HDF5 inside', 'GMT writes this kind for every grid above 16,384 cells, unless it is told not to. This page reads the classic kind only. QGIS opens the file as it is. The first command goes straight to a GeoTIFF with GDAL. The second makes a classic file for this page with GMT:', ['gdal_translate in.grd out.tif', GMT]);
    if (starts('8BGR')) return is('photoshop', 'a Photoshop gradient file', 'It holds colours for drawing, not a map. If you expected a grid, ask the sender for the right file.');
    if (starts('HGPC1')) return is('vmapper', 'a Vertical Mapper grid, from MapInfo', 'This page does not read it. QGIS and GDAL do. They show four bands: the values are in band 4, and bands 1 to 3 are only the colours. Take band 4, or the values are lost:', ['gdal_translate -b 4 in.grd out.tif']);
    if (starts('HGPC8')) return is('vmapper', 'a Vertical Mapper classified grid, from MapInfo', 'Its cells are classes, not measurements. QGIS and GDAL read it when its name ends in .grc.');
    if (starts('II*\0') || starts('MM\0*') || starts('II+\0') || starts('MM\0+')) return is('tiff', 'a TIFF picture, and perhaps already a GeoTIFF', 'There is nothing to convert. Give it the ending .tif and drop it on QGIS.');
    if (starts('\x89PNG') || starts('\xFF\xD8\xFF')) return is('picture', 'an ordinary picture', 'It holds colours, not the values of a grid.');
    if (starts('PK\x03\x04')) return is('zip', 'a zip archive', 'Unpack it first, then drop in the files from inside.');
    if (starts('%PDF')) return is('pdf', 'a PDF document', 'It is not a grid.');
    if (starts('GRIB')) return is('grib', 'a GRIB file, the format of weather forecasts', 'This page does not read it. QGIS and GDAL do.');
    if (starts('\xD0\xCF\x11\xE0\xA1\xB1\x1A\xE1')) return /\.gi$/.test(low) ? is('gi', 'a Geosoft .gi file, which holds the coordinate system of a grid', 'Drop it in together with the .grd of the same name.') : is('ole', 'a Microsoft compound file, not a grid', 'Geosoft uses this kind for its .gi files. If that is what it is, give it back its name, such as mygrid.grd.gi, and drop it in with the grid.');
    var es = I(0), sf = I(4);
    if ([1, 2, 4, 8, 1025, 1026, 1028, 1032].indexOf(es) >= 0 && sf >= 0 && sf <= 3 && !(I(8) <= 0 && I(12) <= 0)) return is('geosoft', 'a Geosoft grid, the format of Oasis montaj');
    es = I(0, true); sf = I(4, true);
    if ([1, 2, 4, 8, 1025, 1026, 1028, 1032].indexOf(es) >= 0 && sf >= 0 && sf <= 3 && I(8, true) > 0 && I(12, true) > 0 && Math.abs(I(16, true)) === 1) return is('geosoft-unix', 'a Geosoft grid from a computer with the opposite byte order (an old Unix system)', 'We have never seen one, so this page does not read it. Send it to us, or save it again on a PC.');
    if (I(0) === 2 && /^[\x20-\x7e]{2,}/.test(t.slice(4, 85)) && n > 4508) return is('petra', 'a Petra grid', 'This page does not read it. Export it from Petra in another grid format, for example a Surfer or ZMap grid.');
    if (gmtOld(v, n)) return is('gmt', 'a native GMT binary grid, the old kind without netCDF', 'The file does not say which type of number it holds, so this page does not guess. Convert it with GMT. The two letters after = are the type: bf for 32-bit floats, bs for 16-bit and bi for 32-bit whole numbers.', ['gmt grdconvert in.grd=bf -Gout.grd --IO_NC4_CHUNK_SIZE=classic']);
    if (!/[\x00-\x08\x0e-\x19]/.test(t)) {
      var s = t.replace(/^\xEF\xBB\xBF/, '');
      if (/^\s*(ncols|nrows|[xy]ll(corner|center|centre)|cellsize|nodata_value|dx|dy)[ \t]+[-+.\d]/i.test(s)) return is('esri', 'an ESRI ASCII grid');
      if (/^\s*(#[^\n]*\n\s*)?\[(general|georeference|data|description)\]/i.test(s)) return is('rraster', 'the header of an R raster, in text', 'The values are in a second file, with the same name and the ending .gri. QGIS and GDAL open the pair: keep both files in one folder and drop the .grd on QGIS.', ['gdal_translate in.grd out.tif']);
      if (/(^|\n)#(POINTS|ROWS|GRID|PTSEPARATION|RWSEPARATION|XORIGIN|SENSE|GTYPE)\b/i.test(s)) return is('gxf', 'a GXF grid, the text exchange format of Geosoft', 'This page does not read it. QGIS and GDAL do.', ['gdal_translate in.gxf out.tif']);
      if (/(^|\n)@[^\n]*,\s*GRID\s*,/i.test(s)) return is('zmap', 'a ZMap+ text grid', 'This page does not read it. QGIS and GDAL do.', ['gdal_translate in.grd out.tif']);
      if (/^\s*(PROJCS|PROJCRS|GEOGCS|GEOGCRS|COMPD_CS|COMPOUNDCRS)\s*[[(]/i.test(s)) return is('prj', 'a coordinate system in text (a .prj file)', 'Drop it in together with the grid of the same name.');
      if (/^\s*<(\?xml|!--|\w+)/i.test(s)) return is('xml', 'an XML file', 'If it is the .xml of a Geosoft grid, drop it in together with that grid. It must have the same name, such as mygrid.grd.xml.');
      if (/^\s*([^\n]*[A-Za-z][^\n]*\n\s*)?[-+.\deE]+([ \t]*[,;][ \t]*|[ \t]+)[-+.\deE]+([ \t]*[,;][ \t]*|[ \t]+)[-+.\deE]+[ \t]*\r?\n/.test(s)) return is('xyz', 'a list of points in text, not a grid', 'If the points are on a regular grid, QGIS and GDAL open the file as an XYZ raster. If they are not, they must be gridded (interpolated) first.');
      return is('unknown', 'a text file that we do not recognise', 'Its first characters are: ' + clean(s.slice(0, 60).replace(/\s+/g, ' ')));
    }
    return is('unknown', 'a binary file that we do not recognise', 'Its first bytes are: ' + Array.prototype.slice.call(b, 0, 16).map(function (q) { return ('0' + q.toString(16)).slice(-2).toUpperCase(); }).join(' '));
  }
  function gmtOld(v, n) {
    if (n < 893) return false;
    return [true, false].some(function (le) {
      var nx = v.getInt32(0, le), ny = v.getInt32(4, le), reg = v.getInt32(8, le), D = function (k) { return v.getFloat64(12 + k * 8, le); }, size = (n - 892) / (nx * ny);
      return nx > 0 && ny > 0 && (reg === 0 || reg === 1) && D(0) < D(1) && D(2) < D(3) && [1, 2, 4, 8].indexOf(size) >= 0 && D(6) > 0 && D(7) > 0;
    });
  }

  /* ---------- Geosoft ---------- */
  // The valid numbers of each type, as the format gives them. The number just below (for the unsigned types just above) marks an empty cell. What lies further out does
  // not exist by the description of the format: those cells are left empty too, and the page says so
  var VALID = { i1: [-126, 127], u1: [0, 254], i2: [-32766, 32767], u2: [0, 65534], i4: [-2147483646, 2147483647], u4: [0, 4294967294], f4: [-0.9e32, 1e30], f8: [-0.9e32, 1e30] };
  async function geosoft(buf) {
    room(buf, 0, 512);
    var v = new DataView(buf), I = function (at) { return v.getInt32(at, true); }, D = function (at) { return v.getFloat64(at, true); };
    var packed = I(0) > 1024, size = packed ? I(0) - 1024 : I(0), sf = I(4), ne = I(8), nv = I(12), kx = I(16), notes = [];
    claim(ne, nv);
    if (kx !== 1 && kx !== -1) throw fail('order', 'This Geosoft grid says its storage order is ' + kx + ', which starts from another corner. This page reads orders 1 and -1 only. Open the grid in its own program and save it again.');
    if (sf === 3 ? size !== 4 : sf === 2 && size < 4) throw fail('damaged', 'The header says ' + (sf === 3 ? 'colours' : 'floating point numbers') + ' of ' + size + ' byte' + (size > 1 ? 's' : '') + ' each. That does not exist in this format, so the file is damaged.');
    if (size === 8 && sf !== 2) notes.push('The header says that the 8-byte values are not floating point. The format has no such type, so we read them as 64-bit floating point. Check the values.');
    var type = size === 8 ? 'f8' : sf === 2 ? 'f4' : (sf === 1 ? 'i' : 'u') + size, n = ne * nv, raw;
    if (packed) raw = await unpack(buf, ne, nv, size); else { room(buf, 512, n * size); raw = buf.slice(512, 512 + n * size); }
    if (!LITTLE && sf !== 3) swap(new Uint8Array(raw), size);
    var rows = kx === 1, nx = rows ? ne : nv, ny = rows ? nv : ne, base = D(60), mult = D(68), rot = D(52);
    if (!isFinite(base)) base = 0;
    if (!mult || !isFinite(mult)) { if (mult === 0 && sf !== 3) notes.push('The header multiplies the values by 0, which cannot be meant. We read them as they are stored. Compare one value that you know.'); mult = 1; }
    var g = { kind: 'geosoft', nx: nx, ny: ny, x0: D(36), y0: D(44), dx: D(rows ? 20 : 28), dy: D(rows ? 28 : 20), rot: good(rot) && Math.abs(rot) > 1e-9 ? rot % 360 : 0, title: clean(text(new Uint8Array(buf, 76, 48), 0, 48)), notes: notes, agrees: '', packed: packed };
    var plain = base === 0 && mult === 1, k = 0, c, r; g.scaled = !plain;
    g.numbers = sf === 3 ? 'colours' : type === 'f8' ? '8-byte floating point' : type === 'f4' ? '4-byte floating point' : size + '-byte ' + (sf ? 'signed' : 'unsigned') + ' whole numbers';
    g.numbers += (plain || sf === 3 ? '' : ', scaled') + (packed ? ', compressed' : '');
    if (sf === 3) {
      var from = new Uint8Array(raw), rgba = g.rgba = new Uint8Array(n * 4), mute = true; for (c = 3; c < n * 4 && mute; c += 4) if (from[c]) mute = false;      // the fourth byte is 0 in every cell: then it does not mark the empty ones
      for (c = 0; c < nv; c++) for (r = 0; r < ne; r++, k += 4) {
        var q = (rows ? c * nx + r : r * nx + c) * 4;
        if (mute || from[k + 3]) { rgba[q] = from[k]; rgba[q + 1] = from[k + 1]; rgba[q + 2] = from[k + 2]; rgba[q + 3] = 255; }
      }
      return done(g);
    }
    var a = new TYPES[type](raw), float = type[0] === 'f', least = VALID[type][0], most = VALID[type][1], filled = 0, low = Infinity, high = -Infinity, sum = 0, squares = 0, from0 = 0, off, odd = 0, odd1 = 0;
    var z = plain && rows && float ? a : new (plain && size < 8 && type !== 'i4' && type !== 'u4' ? Float32Array : Float64Array)(n);
    for (c = 0; c < nv; c++) for (r = 0; r < ne; r++, k++) {
      var s = a[k], to = rows ? k : r * nx + c;                                    // empty cells are found by the stored number, before the scale
      if (s >= least && s <= most) { z[to] = plain ? s : s / mult + base; if (!filled++) from0 = s; if (s < low) low = s; if (s > high) high = s; off = s - from0; sum += off; squares += off * off; } else { z[to] = NaN; if (float ? s > most : s < least - 1) { odd++; odd1 = s; } }
    }
    g.z = z;
    if (odd) notes.push((odd === 1 ? 'One cell holds the number ' : many(odd) + ' cells hold a number such as ') + (float ? +odd1.toPrecision(7) : odd1) + ', which is outside the range of this format. We left ' + (odd === 1 ? 'it' : 'them') + ' empty.');
    // The program that wrote the file may have left its own statistics in the header. They show whether we read the values right.
    var told = I(156), F = function (at) { return v.getFloat32(at, true); }, a1 = F(160), a2 = F(164), a3 = F(172), a4 = D(176), mean = from0 + sum / filled, vary = (squares - sum * sum / filled) / (filled - 1), fine = 1e-6 * Math.max(Math.abs(low), Math.abs(high)), why = '', p7 = function (q) { return +q.toPrecision(7); };
    if (told > 0 && told <= n) {
      g.checked = ['the number of filled cells'];
      if (told !== filled) why = 'counts ' + many(told) + ' filled cells, and we find ' + many(filled);
      if (!why && float && plain && good(a1) && good(a2) && a1 <= a2 && (a1 || a2)) {
        g.checked.push('the lowest value', 'the highest value');
        if (Math.abs(a1 - low) > fine || Math.abs(a2 - high) > fine) why = 'says that the values run from ' + p7(a1) + ' to ' + p7(a2) + ', and we find ' + p7(low) + ' to ' + p7(high);
        else if (a3 && a3 >= a1 && a3 <= a2) { g.checked.push('the mean'); if (Math.abs(a3 - mean) > fine + 1e-5 * (high - low)) why = 'says that the mean is ' + p7(a3) + ', and we find ' + p7(mean); }
      }
      if (!why && filled > 1 && a4 > 0 && good(a4)) { g.checked.push('the variance'); if (Math.abs(a4 - vary) > (1e-4 + 2 / filled) * vary) why = 'says that the variance is ' + p7(a4 / mult / mult) + ', and we find ' + p7(vary / mult / mult); }
      g.agrees = why ? 'no' : 'yes'; if (why) notes.push('The header of this file ' + why + '. Either the header is out of date, or we read something wrong. Compare a few values with the original program before you use this grid.');
    }
    return done(g);
  }
  // Compressed grids: a list of blocks, each with a 16-byte head. The type in the header is not reliable, so the content of the block decides.
  async function unpack(buf, ne, nv, size) {
    room(buf, 512, 16);
    var v = new DataView(buf), n = buf.byteLength, nb = v.getInt32(520, true), vpb = v.getInt32(524, true), row = ne * size;
    if (v.getUint32(512, true) !== 0xF8E7D8C7) throw fail('damaged', 'The header says that this grid is compressed, but the mark of a compressed grid is missing at byte 512. The file is damaged.');
    if (nb < 1 || vpb < 1 || nb * vpb < nv || (nb - 1) * vpb >= nv) throw fail('damaged', 'The list of compressed blocks does not fit the number of rows in the header, so the file is damaged.');
    room(buf, 528, nb * 12);
    if (ne * nv * size > n * 1100) throw fail('damaged', 'The header says ' + many(ne * nv) + ' cells. A file of ' + many(n) + ' bytes cannot hold that many, even compressed, so it is damaged or cut short.');
    var out = new Uint8Array(ne * nv * size);
    for (var i = 0; i < nb; i++) {
      var at = v.getUint32(528 + i * 8, true) + v.getInt32(532 + i * 8, true) * 4294967296, len = v.getInt32(528 + nb * 8 + i * 4, true), want = Math.min(vpb, nv - i * vpb) * row;
      if (at < 528 || len < 17 || at + len > n) throw fail('cut', 'Compressed block ' + (i + 1) + ' of ' + nb + ' lies outside the file, so the file is cut short or damaged. Copy it again from where it came from.');
      var body = new Uint8Array(buf, at + 16, len - 16), mark = len >= 28 ? v.getUint32(at + 24, true) : 0, got;
      try { got = mark === 0xF4E5D6C7 || mark === 0xF0E1D2C3 ? lzrw(body, vpb * row) : await inflate(body, vpb * row); } catch (e) { got = []; }
      if (got.length < want) throw fail('damaged', 'Compressed block ' + (i + 1) + ' of ' + nb + ' is damaged, so this grid cannot be read.');
      out.set(got.subarray(0, want), i * vpb * row);
      if (i % 200 === 199) await pause();
    }
    return out.buffer;
  }
  function damaged() { return fail('damaged', 'A compressed block is damaged.'); }
  async function inflate(b, most) {
    if (typeof DecompressionStream === 'function') try {
      var r = new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate')).getReader(), out = new Uint8Array(most), n = 0;
      for (;;) {
        var c = await r.read();
        if (c.done) return out.subarray(0, n);
        if (n + c.value.length > most) { r.cancel().catch(function () {}); out.set(c.value.subarray(0, most - n), n); return out; }    // blocks may be filled up at the end: take only the rows
        out.set(c.value, n); n += c.value.length;
      }
    } catch (e) { /* loose bytes after the end of the stream, or a real fault: our own reader below tells which */ }
    return puff(b, most);
  }
  // A small inflate (RFC 1950 and 1951), for browsers without DecompressionStream and for streams followed by loose bytes.
  var LEN = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258], LEX = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  var DIS = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577], ORD = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
  function puff(b, most) {
    if (b.length < 6 || (b[0] & 15) !== 8 || (b[0] << 8 | b[1]) % 31 || b[1] & 32) throw damaged();
    var out = new Uint8Array(most), n = 0, at = 2, hold = 0, have = 0, last, i, full = false;
    function bits(k) { while (have < k) { if (at >= b.length) throw damaged(); hold |= b[at++] << have; have += 8; } var r = hold & (1 << k) - 1; hold >>>= k; have -= k; return r; }
    function tree(len) { var c = new Uint16Array(17), at2 = [0, 0], s = []; len.forEach(function (l) { c[l]++; }); c[0] = 0; for (var l = 1; l < 16; l++) at2[l + 1] = at2[l] + c[l]; len.forEach(function (l, i) { if (l) s[at2[l]++] = i; }); return { c: c, s: s }; }
    function next(t) { for (var l = 1, code = 0, first = 0, from = 0; l < 16; l++) { code |= bits(1); var c = t.c[l]; if (code - c < first) return t.s[from + code - first]; from += c; first = first + c << 1; code <<= 1; } throw damaged(); }
    function put(x) { if (n < most) out[n++] = x; else full = true; }
    var fixed = [[], []]; for (i = 0; i < 288; i++) fixed[0].push(i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8); for (i = 0; i < 30; i++) fixed[1].push(5);
    do {
      last = bits(1); var kind = bits(2), lit, dist;
      if (kind === 0) { hold = have = 0; if (at + 4 > b.length) throw damaged(); var k = b[at] | b[at + 1] << 8; if ((k ^ 0xffff) !== (b[at + 2] | b[at + 3] << 8) || at + 4 + k > b.length) throw damaged(); at += 4; while (k--) put(b[at++]); continue; }
      if (kind === 3) throw damaged();
      if (kind === 1) { lit = tree(fixed[0]); dist = tree(fixed[1]); } else {
        var nl = bits(5) + 257, nd = bits(5) + 1, nc = bits(4) + 4, cl = [], all = []; for (i = 0; i < 19; i++) cl.push(0); for (i = 0; i < nc; i++) cl[ORD[i]] = bits(3);
        var ct = tree(cl);
        while (all.length < nl + nd) { var y = next(ct), rep = y < 16 ? 1 : y === 16 ? 3 + bits(2) : y === 17 ? 3 + bits(3) : 11 + bits(7), w = y < 16 ? y : y === 16 ? all[all.length - 1] : 0; if (w === undefined) throw damaged(); while (rep--) all.push(w); }
        lit = tree(all.slice(0, nl)); dist = tree(all.slice(nl, nl + nd));
      }
      for (;;) {
        var x = next(lit); if (x === 256) break; if (x === undefined || x > 285) throw damaged();
        if (x < 256) { put(x); continue; }
        var len = LEN[x - 257] + bits(LEX[x - 257]), dc = next(dist); if (!(dc < 30)) throw damaged();
        var back = DIS[dc] + bits(dc < 2 ? 0 : (dc >> 1) - 1); if (back > n) throw damaged();
        while (len--) { if (n >= most) { full = true; break; } out[n] = out[n - back]; n++; }
        if (full) return out;
      }
    } while (!last && !full);
    if (full) return out;
    for (var s1 = 1, s2 = 0, j = 0; j < n; j++) { s1 = (s1 + out[j]) % 65521; s2 = (s2 + s1) % 65521; }
    if (at + 4 > b.length || (b[at] << 8 | b[at + 1]) !== s2 || (b[at + 2] << 8 | b[at + 3]) !== s1) throw damaged();
    return out.subarray(0, n);
  }
  // LZRW1, the fast method: a chain of chunks, each with 12 bytes in front (length unpacked, length here, mark).
  function lzrw(b, most) {
    var v = new DataView(b.buffer, b.byteOffset, b.length), out = new Uint8Array(most), n = 0, at = 0;
    while (at + 12 <= b.length && n < most) {
      var full = v.getUint32(at, true), len = v.getUint32(at + 4, true), mark = v.getUint32(at + 8, true), p = at + 12, end = at + len, stop = Math.min(most, n + full);
      if (len < 12 || end > b.length || !full) throw damaged();
      if (mark === 0xF0E1D2C3) { if (len - 12 < stop - n) throw damaged(); out.set(b.subarray(p, p + stop - n), n); n = stop; }
      else if (mark === 0xF4E5D6C7) {
        var word = 1;
        while (n < stop) {
          if (word === 1) { if (p + 2 > end) throw damaged(); word = 65536 | b[p] | b[p + 1] << 8; p += 2; }
          if (word & 1) {
            if (p + 2 > end) throw damaged();
            var back = (b[p] & 240) << 4 | b[p + 1], k = (b[p] & 15) + 1; p += 2;
            if (!back || back > n) throw damaged();
            while (k-- && n < stop) { out[n] = out[n - back]; n++; }
          } else { if (p >= end) throw damaged(); out[n++] = b[p++]; }
          word >>>= 1;
        }
      } else throw damaged();
      at = end;
    }
    return out.subarray(0, n);
  }

  /* ---------- Surfer ---------- */
  var BLANK = 1.7e38;                                                              // Surfer marks an empty cell with 1.70141E+38, written in several ways
  function surfer7(buf) {
    var v = new DataView(buf), n = buf.byteLength, at = 0, last = 0, version = 1, g = null, data = 0, size = 0, blank = BLANK, faults = 0;
    while (at + 8 <= n) {
      var id = v.getUint32(at, true), len = v.getInt32(at + 4, true), p = at + 8;
      if (len < 0) throw fail('damaged', 'One of the sections in this Surfer 7 grid has an impossible length, so the file is damaged.');
      if (id === 0x42525344 && len >= 4) { room(buf, p, 4); version = v.getInt32(p, true); }
      else if (id === 0x44495247 && !g) {
        if (len < 72) throw fail('damaged', 'The grid section of this Surfer 7 file is too short, so the file is damaged.');
        room(buf, p, 72);
        var D = function (k) { return v.getFloat64(p + 8 + k * 8, true); };
        g = { kind: 'surfer7', ny: v.getInt32(p, true), nx: v.getInt32(p + 4, true), x0: D(0), y0: D(1), dx: D(2), dy: D(3), rot: 0, numbers: '8-byte floating point', notes: [] };
        blank = D(7);
        if (D(6) && good(D(6))) g.notes.push('The header holds a rotation of ' + D(6) + ' degrees. The description of the format says that this field is not used, and GDAL ignores it too, so the grid is not turned.');
      } else if (id === 0x41544144 && last === 0x44495247 && !data) { data = p; size = len; }
      else if (id === 0x49544C46 && p + 4 <= n) faults = v.getInt32(p, true);
      last = id; at = p + len;
    }
    if (!g) throw fail(n < 100 ? 'cut' : 'damaged', 'This Surfer 7 file has no grid section, so it is cut short or damaged.');
    claim(g.nx, g.ny);
    if (!data) throw fail('cut', 'This Surfer 7 file has a header and no values, so it is cut short.');
    var m = g.nx * g.ny;
    if (size < m * 8) throw fail('damaged', 'The header says ' + many(m) + ' cells, but the section with the values has room for ' + many(Math.floor(size / 8)) + '. The file is damaged.');
    room(buf, data, m * 8);
    var z = pull(buf, data, m, 'f8', true);
    for (var i = 0; i < m; i++) { var s = z[i]; if (!(s < BLANK && s > -Infinity) || s === blank || version === 1 && s >= blank) z[i] = NaN; }
    if (faults > 0) g.notes.push('The file also holds ' + many(faults) + ' fault line' + (faults === 1 ? '' : 's') + '. They are not converted.');
    g.z = z;
    return done(g);
  }
  // Surfer 6 gives the limits of the outer nodes, not the spacing.
  function limits(kind, nx, ny, L, numbers) { return { kind: kind, nx: nx, ny: ny, x0: Math.min(L[0], L[1]), y0: Math.min(L[2], L[3]), dx: Math.abs(L[1] - L[0]) / (nx - 1), dy: Math.abs(L[3] - L[2]) / (ny - 1), rot: 0, numbers: numbers, notes: [] }; }
  function turned(g, L) {                                                          // limits given from high to low: the first value is then not in the south-west
    if (L[0] <= L[1] && L[2] <= L[3]) return g;
    throw fail('damaged', 'The limits in the header run from high to low. The format does not allow that, and the picture could come out mirrored, so this page stops here.');
  }
  function surfer6b(buf) {
    room(buf, 0, 56);
    var v = new DataView(buf), nx = v.getUint16(4, true), ny = v.getUint16(6, true), L = [0, 1, 2, 3].map(function (k) { return v.getFloat64(8 + k * 8, true); });
    claim(nx, ny); room(buf, 56, nx * ny * 4);
    var g = turned(limits('surfer6b', nx, ny, L, '4-byte floating point'), L), z = g.z = pull(buf, 56, nx * ny, 'f4', true);
    for (var i = 0; i < z.length; i++) if (!(z[i] < BLANK && z[i] > -Infinity)) z[i] = NaN;
    return done(g);
  }
  async function surfer6a(buf) {
    var b = new Uint8Array(buf), s = numbers(b, text(b, 0, 12).search(/DSAA/i) + 4, 8);
    scan(s, 8);
    if (s.k < 8) throw fail('cut', 'This Surfer text grid stops inside its header, so it is cut short.');
    var h = s.z, nx = h[0], ny = h[1];
    if (nx % 1 || ny % 1) throw fail('damaged', 'The number of columns or rows in the header is not a whole number, so the file is damaged.');
    claim(nx, ny);
    var L = [h[2], h[3], h[4], h[5]], g = turned(limits('surfer6a', nx, ny, L, 'text'), L);
    g.z = await values(b, s.at, nx * ny, g, function (v) { return v < BLANK; });
    return done(g);
  }

  /* ---------- numbers in text ---------- */
  var P10 = []; for (var p10 = 0; p10 <= 22; p10++) P10.push(+('1e' + p10));
  // 12,5 is a number in many countries. A comma is a decimal comma when the text has commas inside numbers, never two in one, and no dots at all.
  // The search goes on until the first comma or dot, because a grid can begin with many rows of -9999.
  function decimal(b, at) {
    for (var i = at, end = b.length, seen = false; i < end;) {
      while (i < end && b[i] <= 32) i++;
      for (var commas = 0, dots = 0, inside = true; i < end && b[i] > 32; i++) { if (b[i] === 46) dots++; else if (b[i] === 44) { commas++; if (!(b[i - 1] >= 48 && b[i - 1] <= 57 && b[i + 1] >= 48 && b[i + 1] <= 57)) inside = false; } }
      if (commas && (commas > 1 || dots || !inside)) return false;
      if (commas && !seen) { seen = true; end = Math.min(end, i + 262144); }
    }
    return seen;
  }
  function numbers(b, at, n) { return { b: b, at: at, k: 0, n: n, z: new Float64Array(n), comma: decimal(b, at) ? 44 : 46, digits: 0, words: 0 }; }
  // Reads on until s.k reaches upto. White space and line ends only separate: a row may run over many lines. Up to 15 digits are exact by construction,
  // anything longer goes through Number().
  function scan(s, upto) {
    var b = s.b, end = b.length, at = s.at, k = s.k, comma = s.comma;
    while (k < upto) {
      while (at < end && (b[at] <= 32 || comma === 46 && (b[at] === 44 || b[at] === 59))) at++;
      if (at >= end) break;
      var from = at, c = b[at], minus = c === 45, m = 0, digits = 0, zeros = 0, frac = 0, dot = false, any = false, ex = 0;
      if (minus || c === 43) c = b[++at];
      for (;; c = b[++at]) {
        if (c >= 48 && c <= 57) { any = true; if (dot) frac++; if (c > 48) { digits += zeros + 1; zeros = 0; } else if (digits) zeros++; if (digits + zeros < 16) m = m * 10 + c - 48; }
        else if (c === comma && !dot) dot = true;
        else break;
      }
      if (any && (c === 101 || c === 69 || c === 100 || c === 68)) { c = b[++at]; var less = c === 45, e = 0; if (less || c === 43) c = b[++at]; while (c >= 48 && c <= 57 && at < end) { e = Math.min(9999, e * 10 + c - 48); c = b[++at]; } ex = less ? -e : e; }
      var sep = at >= end || b[at] <= 32 || comma === 46 && (b[at] === 44 || b[at] === 59), v, p = ex - frac;
      if (any && sep && digits + zeros < 16 && p >= -22 && p <= 22) v = p < 0 ? m / P10[-p] : m * P10[p];
      else {
        while (at < end && b[at] > 32 && !(comma === 46 && (b[at] === 44 || b[at] === 59))) at++;
        var t = text(b, from, Math.min(at - from, 80)), u = t.replace(',', '.').replace(/[dD]/, 'e');
        if (any && sep || /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(u)) v = Number(u);
        else if (/^[-+]?\d*[.,]?\d*(#(IND|INF|QNAN|SNAN)\w*|nan\S*|inf(inity)?|1\.#\w+)$/i.test(u) && !/^[-+.,\d]*$/.test(u)) { v = NaN; s.words++; }
        else throw fail('text', 'Where value number ' + many(k + 1) + ' should be, the file says "' + clean(t).slice(0, 30) + '". That is not a number, so we stopped.');
        minus = false; if (Math.abs(v) === Infinity) v = NaN;
      }
      if (digits > s.digits) s.digits = digits;
      s.z[k++] = minus ? -v : v;
    }
    s.at = at; s.k = k;
  }
  // The body of a text grid, in slices, so that the page stays alive. keep(v) says whether a value counts.
  async function values(b, at, n, g, keep) {
    if (n * 2 - 1 > b.length - at) throw fail('cut', 'The header says ' + many(n) + ' values, and the file is too short to hold them. It is cut short, or its header is wrong.');
    var s = numbers(b, at, n), z = s.z;
    while (s.k < n) { var was = s.k; scan(s, Math.min(n, was + 1000000)); if (s.k === was) break; if (s.k < n) await pause(); }
    if (s.k < n) throw fail('cut', 'The header says ' + many(n) + ' values, and we counted ' + many(s.k) + '. The file is cut short, or its header is wrong.');
    for (var i = 0; i < n; i++) if (!keep(z[i])) z[i] = NaN;
    if (s.comma === 44) g.notes.push('The numbers use a decimal comma. The files you save here use a decimal point.');
    if (/^[\s,;]*[-+.,]?\d/.test(text(b, s.at, 400))) throw fail('text', 'The header promises ' + many(n) + ' values, and the file holds more numbers than that. The header is wrong, or the numbers are written in a way that we would misread, so this page stops here.');
    if (/[^\s\x1a\0]/.test(text(b, s.at, 400))) g.notes.push('There is more in the file after the last value that the header promises. We left it out.');
    return s.digits > 6 ? z : new Float32Array(z);                                 // six digits always survive in 32 bits
  }

  /* ---------- ESRI ASCII ---------- */
  async function esri(buf) {
    var b = new Uint8Array(buf), at = b[0] === 0xEF ? 3 : 0, h = {}, m, num = function (k) { return h[k] === undefined ? NaN : Number(h[k].replace(',', '.').replace(/[dD]/, 'e')); };
    while ((m = /^\s*([A-Za-z_]+)[ \t=:]+([-+]?(?:[\d.,]+(?:[eEdD][-+]?\d+)?|nan|inf\w*|1\.#\w+))[ \t]*(?:\r\n|\r|\n|$)/i.exec(text(b, at, 400)))) { h[m[1].toLowerCase().replace('centre', 'center')] = m[2]; at += m[0].length; }
    var nx = num('ncols'), ny = num('nrows'), dx = num(h.dx ? 'dx' : 'cellsize'), dy = num(h.dy ? 'dy' : 'cellsize'), empty = h.nodata_value === undefined ? -9999 : num('nodata_value');
    if (!(nx % 1 === 0 && ny % 1 === 0)) throw fail('damaged', 'The header of this ESRI ASCII grid has no usable ' + (nx % 1 === 0 ? 'nrows' : 'ncols') + ' line.');
    ['x', 'y'].forEach(function (a) { if (h[a + 'llcorner'] === undefined && h[a + 'llcenter'] === undefined) throw fail('damaged', 'The header of this ESRI ASCII grid has no ' + a + 'llcorner or ' + a + 'llcenter line, so its position is not known.'); });
    claim(nx, ny);
    var g = { kind: 'esri', nx: nx, ny: ny, dx: dx, dy: dy, rot: 0, numbers: 'text', notes: [] };
    g.x0 = h.xllcenter === undefined ? num('xllcorner') + dx / 2 : num('xllcenter');                                  // the corner is half a cell away from the first node
    g.y0 = h.yllcenter === undefined ? num('yllcorner') + dy / 2 : num('yllcenter');
    var f = Math.fround(empty), far = Math.abs(empty) > 1e30 ? Math.abs(empty) * 1e-5 : 0, gone = 0;
    g.z = flip(await values(b, at, nx * ny, g, function (v) { if (v !== empty && Math.fround(v) !== f && !(far && Math.abs(v - empty) <= far)) return true; gone++; return false; }), nx, ny);
    if (gone && h.nodata_value === undefined) g.notes.push('The header names no value for empty cells. We took -9999, as ESRI does.');
    return done(g);
  }

  /* ---------- netCDF classic (CDF-1, CDF-2, CDF-5). Everything in it is big-endian ---------- */
  var NC = { 1: 'i1', 3: 'i2', 4: 'i4', 5: 'f4', 6: 'f8', 7: 'u1', 8: 'u2', 9: 'u4', 10: 'i8', 11: 'u8' }, NCSIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 4, 6: 8, 7: 1, 8: 2, 9: 4, 10: 8, 11: 8 }, FILL = { 3: -32767, 4: -2147483647, 8: 65535, 9: 4294967295 };
  function pullBig(buf, at, n, type) {
    var t = NC[type]; if (TYPES[t]) return pull(buf, at, n, t, false);
    for (var v = new DataView(buf), out = new Float64Array(n), i = 0; i < n; i++) out[i] = (t === 'i8' ? v.getInt32(at + i * 8) : v.getUint32(at + i * 8)) * 4294967296 + v.getUint32(at + i * 8 + 4);
    return out;
  }
  function openNetcdf(buf) {
    var v = new DataView(buf), n = buf.byteLength, wide = n > 3 && v.getUint8(3) === 5, long = wide || n > 3 && v.getUint8(3) === 2, at = 4;
    var need = function (k) { if (!(k >= 0) || at + k > n) throw fail('cut', 'This netCDF file stops inside its header, so it is cut short or damaged.'); };
    var i4 = function () { need(4); at += 4; return v.getInt32(at - 4); }, i8 = function () { need(8); at += 8; return v.getInt32(at - 8) * 4294967296 + v.getUint32(at - 4); };
    var count = function () { var k = wide ? i8() : i4(); if (k < 0) throw fail('damaged', 'The header of this netCDF file holds an impossible number, so the file is damaged.'); return k; };
    var name = function () { var k = count(); need(k); var s = new TextDecoder().decode(new Uint8Array(buf, at, k)); at += k + 3 & ~3; return s; };
    var list = function (tag, one) { var t = i4(), k = count(), out = []; if (t !== tag && (t || k)) throw fail('damaged', 'The header of this netCDF file is not in order, so the file is damaged.'); while (k--) out.push(one()); return out; };
    var attrs = function () {
      var out = Object.create(null);
      list(12, function () {
        var key = name(), type = i4(), k = count(), size = NCSIZE[type]; if (!size) throw fail('damaged', 'The header of this netCDF file names a type of number that does not exist, so the file is damaged.');
        need(k * size); out[key] = type === 2 ? new TextDecoder().decode(new Uint8Array(buf, at, k)).replace(/\0+$/, '') : Array.prototype.slice.call(pullBig(buf, at, Math.min(k, 1000), type)); at += k * size + 3 & ~3;
      });
      return out;
    };
    var recs = wide ? i8() : i4(), dims = list(10, function () { return { name: name(), n: count() }; }), global = attrs();
    var vars = list(11, function () {
      var q = { name: name(), dims: [] }, k = count(); while (k--) { var d = count(); if (d >= dims.length) throw fail('damaged', 'The header of this netCDF file points to a dimension that does not exist, so the file is damaged.'); q.dims.push(dims[d]); }
      q.attrs = attrs(); q.type = i4(); if (!NCSIZE[q.type]) throw fail('damaged', 'The header of this netCDF file names a type of number that does not exist, so the file is damaged.');
      if (wide) i8(); else i4();                                                   // the stored size is not reliable for large variables, so it is worked out below
      q.begin = long ? i8() : i4(); if (q.begin < 0) throw fail('damaged', 'The header of this netCDF file points outside the file, so the file is damaged.'); q.rec = q.dims.length > 0 && q.dims[0].n === 0;
      return q;
    });
    // Variables on the record dimension are cut into slabs, one per record, and lie interleaved at the end of the file.
    var slab = function (q) { return q.dims.reduce(function (s, d, i) { return s * (i || !q.rec ? d.n : 1); }, NCSIZE[q.type]); };
    var rec = vars.filter(function (q) { return q.rec; }), step = rec.length === 1 ? slab(rec[0]) : rec.reduce(function (s, q) { return s + Math.ceil(slab(q) / 4) * 4; }, 0);
    if (recs < 0) recs = step ? Math.max(0, Math.floor((n - Math.min.apply(null, rec.map(function (q) { return q.begin; }))) / step)) : 0;
    dims.forEach(function (d) { if (d.n === 0) d.n = recs; });
    // The first n values of a variable: whole for a coordinate, the first layer for a grid.
    var get = function (q, k) {
      var size = NCSIZE[q.type];
      if (!q.rec) { room(buf, q.begin, k * size); return pullBig(buf, q.begin, k, q.type); }
      var one = slab(q), whole = Math.ceil(k * size / one);
      if (!(one > 0)) throw fail('damaged', 'A variable in this netCDF file has no size, so the file is damaged.');
      room(buf, q.begin, (whole - 1) * step + one);
      var part = new Uint8Array(whole * one); for (var r = 0; r < whole; r++) part.set(new Uint8Array(buf, q.begin + r * step, one), r * one);
      return pullBig(part.buffer, 0, k, q.type);
    };
    return { dims: dims, vars: vars, global: global, get: get };
  }
  function netcdf(buf, opt) {
    var nc = openNetcdf(buf), by = Object.create(null); nc.vars.forEach(function (q) { by[q.name] = q; });
    var one = function (q, key) { var a = q.attrs[key]; return a === undefined ? undefined : Array.isArray(a) ? a[0] : a; };
    var str = function (q, key) { var a = one(q, key); return a === undefined ? '' : String(a); };
    var size = function (q) { return q.dims.reduce(function (s, d) { return s * d.n; }, 1); };
    // stored numbers to values: empty cells first, then the scale and the offset
    var real = function (q, a) {
      var fill = [q.attrs._FillValue, q.attrs.missing_value].reduce(function (x, y) { return x.concat(Array.isArray(y) ? y : typeof y === 'string' && y.trim() && isFinite(y) ? [+y] : []); }, []), scale = Number(one(q, 'scale_factor')), off = Number(one(q, 'add_offset')), float = q.type === 5 || q.type === 6;   // some programs write the number as text
      if (one(q, 'scale_factor') === undefined || !isFinite(scale)) scale = 1; if (one(q, 'add_offset') === undefined || !isFinite(off)) off = 0;
      var free = /^true$/i.test(str(q, '_Unsigned')), turn = function (f) { return free && f < 0 ? f + Math.pow(2, 8 * NCSIZE[q.type]) : f; };
      if (free) { if (q.type === 1) a = new Uint8Array(a.buffer); if (q.type === 3) a = new Uint16Array(a.buffer); if (q.type === 4) a = new Uint32Array(a.buffer); fill = fill.map(turn); }
      if (q.type === 5) fill = fill.map(Math.fround);
      if (q.attrs._FillValue === undefined && FILL[q.type] !== undefined) fill.push(FILL[q.type]);
      var vr = Array.isArray(q.attrs.valid_range) && q.attrs.valid_range.length === 2 ? q.attrs.valid_range : [one(q, 'valid_min'), one(q, 'valid_max')], fit = function (v, none) { v = v === undefined ? NaN : Number(v); return v !== v ? none : q.type === 5 ? Math.fround(v) : turn(v); }, from = fit(vr[0], -Infinity), upto = fit(vr[1], Infinity);
      var plain = scale === 1 && off === 0, high = q.attrs._FillValue === undefined && float ? 9.9e36 : Infinity, f0 = fill[0], f1 = fill[1], f2 = fill[2], rest = fill.slice(3), z = plain && (q.type === 5 || q.type === 6) ? a : new (plain && NCSIZE[q.type] < 4 ? Float32Array : Float64Array)(a.length);
      for (var i = 0, beyond = 0; i < a.length; i++) { var s = a[i]; if (s === f0 || s === f1 || s === f2 || !(s < high && s > -Infinity) || rest.length && rest.indexOf(s) >= 0) z[i] = NaN; else if (s < from || s > upto) { z[i] = NaN; beyond++; } else z[i] = plain ? s : s * scale + off; }
      if (beyond && q.dims.length > 1) note.push('The file says that values ' + (from > -Infinity && upto < Infinity ? 'below ' + value(from) + ' or above ' + value(upto) : from > -Infinity ? 'below ' + value(from) : 'above ' + value(upto)) + ' are not valid. We left ' + many(beyond) + ' such cell' + (beyond === 1 ? '' : 's') + ' empty.');
      return z; function value(v) { return String(+(plain ? v : v * scale + off).toPrecision(7)); }
    };
    var note = [], names = { 1: '1-byte whole numbers', 3: '2-byte whole numbers', 4: '4-byte whole numbers', 5: '4-byte floating point', 6: '8-byte floating point', 7: '1-byte unsigned whole numbers', 8: '2-byte unsigned whole numbers', 9: '4-byte unsigned whole numbers', 10: '8-byte whole numbers', 11: '8-byte unsigned whole numbers' };
    var made = function (q) { return names[q.type] + (one(q, 'scale_factor') === undefined && one(q, 'add_offset') === undefined ? '' : ', scaled'); };
    // Kilometres are turned into metres, because the systems of a map count in metres. Any other unit stays as it is, is said, and comes back as text
    var units = function (ax, ay) {
      var kilo = /^(km|kilomet(re|er)s?)$/i, usual = /^(|1|m|met(re|er)s?|deg|degrees?(_?(e|n|east|north))?|user_[xy]_unit|unknown|none)$/i, a = [ax.unit || '', ay.unit || ''];
      if (kilo.test(a[0]) && kilo.test(a[1])) { [ax, ay].forEach(function (p) { p.first *= 1000; p.step *= 1000; }); note.push('The file gives its coordinates in kilometres. We turned them into metres.'); return ''; }
      a = a.filter(function (u, i) { return !usual.test(u) && a.indexOf(u) === i; }).map(function (u) { return clean(u).slice(0, 40); }).join(' and ');
      if (a) note.push('The file says that its coordinates are in "' + a + '", so a coordinate system in metres does not fit them.'); return a;
    };
    // the old layout of GMT: one long row of values, with the size and the limits in small variables beside it. The north row is first
    if (by.x_range && by.y_range && by.dimension && by.z && by.z.dims.length === 1) {
      var d = nc.get(by.dimension, Math.min(2, size(by.dimension))), xr = nc.get(by.x_range, Math.min(2, size(by.x_range))), yr = nc.get(by.y_range, Math.min(2, size(by.y_range))), pixel = one(by.z, 'node_offset') === 1 ? 1 : 0;
      claim(d[0], d[1]);
      if (size(by.z) < d[0] * d[1]) throw fail('damaged', 'The header of this GMT grid says ' + many(d[0] * d[1]) + ' cells and the file holds ' + many(size(by.z)) + ', so it is damaged.');
      var side = function (r, n, name) { var s = (r[1] - r[0]) / (n - 1 + pixel); return { first: r[0] + pixel * s / 2, step: s, unit: str(by[name], 'units') }; }, ox = side(xr, d[0], 'x_range'), oy = side(yr, d[1], 'y_range'), far = units(ox, oy), z = flip(real(by.z, nc.get(by.z, d[0] * d[1])), d[0], d[1]);
      return done({ kind: 'netcdf', old: true, nx: d[0], ny: d[1], x0: ox.first, y0: oy.first, dx: ox.step, dy: oy.step, rot: 0, z: z, numbers: made(by.z), notes: note, title: clean(String(nc.global.title || '')), length: far });
    }
    // the current layout: the first variable with rows and columns. Tables that only serve another variable (lat_bnds, a longitude for every cell) are not grids
    var aside = []; nc.vars.forEach(function (q) { aside = aside.concat(str(q, 'bounds').split(/\s+/), str(q, 'coordinates').split(/\s+/)); });
    var own = function (e) { var c = by[e.name]; return c && c.dims.length === 1 && c.dims[0] === e && c.type !== 2 ? c : null; };
    var looks = function (e, name, unit, ax, std) { var c = own(e); return name.test(e.name) || !!c && (unit.test(str(c, 'units')) || str(c, 'axis').toUpperCase() === ax || std.test(str(c, 'standard_name'))); };
    var isX = function (e) { return looks(e, /^(xc?|lons?|longitudes?|eastings?|east)$/i, /^degrees?_?e(ast)?$/i, 'X', /^(longitude|projection_x_coordinate)$/); }, isY = function (e) { return looks(e, /^(yc?|lats?|latitudes?|northings?|north)$/i, /^degrees?_?n(orth)?$/i, 'Y', /^(latitude|projection_y_coordinate)$/); };
    // Which two of its dimensions run east and north? Names, units and attributes say so, wherever they stand. What nobody says is taken from the end, the columns last, as GMT writes them
    var ways = function (q) {
      var x = -1, y = -1, i, m = q.dims.length, sure;
      for (i = m - 1; i >= 0; i--) if (x < 0 && isX(q.dims[i])) x = i; else if (y < 0 && isY(q.dims[i])) y = i;
      sure = [x >= 0, y >= 0]; for (i = m - 1; x < 0; i--) if (i !== y) x = i; for (i = m - 1; y < 0; i--) if (i !== x) y = i;
      return { x: x, y: y, sure: sure };
    };
    var grids = nc.vars.filter(function (q) { return q.type !== 2 && q.dims.length > 1 && aside.indexOf(q.name) < 0 && q.dims.every(function (e) { return e.n > 0; }); }), big = grids.filter(function (q) { var w = ways(q); return q.dims[w.x].n > 1 && q.dims[w.y].n > 1; });
    if (big.length) grids = big;
    // the first one that says which way is east and north, or else simply the first
    var q = opt && opt.layer ? grids.filter(function (x) { return x.name === opt.layer; })[0] : grids.filter(function (x) { var s = ways(x).sure; return s[0] && s[1]; })[0] || grids[0];
    if (!q) throw fail('notgrid', 'This netCDF file holds no grid with rows and columns. ' + (nc.vars.length ? 'It holds: ' + nc.vars.slice(0, 8).map(function (x) { return clean(x.name); }).join(', ') + '.' : 'It holds nothing.'));
    var way = ways(q), X = q.dims[way.x], Y = q.dims[way.y], stride = function (i) { return q.dims.slice(i + 1).reduce(function (s, e) { return s * e.n; }, 1); }, sx = stride(way.x), sy = stride(way.y);
    var axis = function (e, what) {
      var c = own(e); if (!c) return { first: 0, step: 1, none: true };
      var a = real(c, nc.get(c, e.n)), m = e.n, step = m > 1 ? (a[m - 1] - a[0]) / (m - 1) : 0, worst = 0;
      if (m === 1) { var ar = c.attrs.actual_range; return { first: a[0], step: Array.isArray(ar) && ar[1] > ar[0] ? ar[1] - ar[0] : 0, unit: str(c, 'units') }; }
      for (var i = 0; i < m; i++) worst = Math.max(worst, Math.abs(a[i] - a[0] - i * step));
      if (!isFinite(worst) || !step) throw fail('damaged', 'The coordinates of the ' + what + ' in this file cannot be used, so the grid has no position.');
      if (worst > Math.abs(step) * 0.05) throw fail('uneven', 'The ' + what + ' of this grid are not evenly spaced: one is ' + (worst / Math.abs(step)).toPrecision(2) + ' of a cell away from its place. A GeoTIFF or an ASCII grid cannot hold that, so the grid must be resampled first.');
      return { first: step > 0 ? a[0] : a[m - 1], step: Math.abs(step), down: step < 0, unit: str(c, 'units') };
    };
    var nx = X.n, ny = Y.n, reach = (nx - 1) * sx + (ny - 1) * sy + 1; claim(nx, ny);          // the values of one layer may lie scattered: reach = how far
    if (reach > MOST) throw fail('big', 'The values of this grid lie scattered among ' + many(reach) + ' others. This page stops at ' + many(MOST) + ', because a browser runs out of memory.');
    if (!own(X) && !own(Y) && by[(str(q, 'coordinates').split(/\s+/)[0]) || ' ']) throw fail('uneven', 'This file gives every cell its own longitude and latitude, so the grid is not regular. A GeoTIFF or an ASCII grid cannot hold that. It must be resampled first.');
    var ax = axis(X, 'columns'), ay = axis(Y, 'rows'), a = real(q, nc.get(q, reach)), out = a;
    if (ax.none || ay.none) note.push('The file gives no coordinates for its ' + (ax.none && ay.none ? 'columns and rows' : ax.none ? 'columns' : 'rows') + ', so we count them 0, 1, 2. The grid has no true position.');
    var open = [[way.sure[0], X, 'east'], [way.sure[1], Y, 'north']].filter(function (p) { return !p[0] && own(p[1]); }), said = function (p) { return '"' + clean(p[1].name).slice(0, 40) + '"'; };
    if (open.length) note.push('The file does not say which way ' + open.map(said).join(' and ') + (open.length > 1 ? ' run' : ' runs') + ', so this may not be a map. We took ' + open.map(function (p) { return (open.length > 1 ? said(p) : 'it') + ' as ' + p[2]; }).join(' and ') + '.');
    var length = units(ax, ay);
    if (sx === 1 && sy === nx && !ax.down) { if (ay.down) flip(a, nx, ny); }
    else { out = new a.constructor(nx * ny); for (var i = 0; i < ny; i++) for (var j = 0; j < nx; j++) out[i * nx + j] = a[(ay.down ? ny - 1 - i : i) * sy + (ax.down ? nx - 1 - j : j) * sx]; }
    var layers = size(q) / (nx * ny); if (layers > 1) note.push('This grid has ' + many(layers) + ' layers, for example one for each date. This page opens the first one only.');
    var g = { kind: 'netcdf', nx: nx, ny: ny, x0: ax.first, y0: ay.first, dx: ax.step, dy: ay.step, rot: 0, z: out, numbers: made(q), scaled: / scaled$/.test(made(q)), notes: note, title: clean(String(nc.global.title || '')), layer: q.name, layers: grids.map(function (x) { return x.name; }), wides: grids.some(function (x) { return x.type === 4 || x.type === 6 || x.type > 8 || / scaled$/.test(made(x)); }), unit: clean(str(q, 'units')).slice(0, 40), degrees: /^degrees?_?e/i.test(ax.unit || ''), length: length };
    var map = by[str(q, 'grid_mapping').split(/[\s:]/)[0]], w = map && (str(map, 'crs_wkt') || str(map, 'spatial_ref') || str(map, 'esri_pe_string'));
    if (w) g.wkt = w;
    return done(g);
  }

  /* ---------- the one door in ---------- */
  var READ = { geosoft: geosoft, surfer7: surfer7, surfer6a: surfer6a, surfer6b: surfer6b, esri: esri, netcdf: netcdf };
  async function read(buf, name, opt) {
    var what = identify(buf, name);
    if (!what.read) { var no = fail(what.id === 'empty' ? 'empty' : 'kind', 'This is ' + what.say + '. ' + what.fix); no.what = what; throw no; }
    try { var g = await READ[what.id](buf, opt); g.what = what; return g; } catch (e) {
      if (!e.code || typeof e.code !== 'string') { var cause = e; e = /alloc|memory|array length/i.test(e.message) ? fail('big', 'The browser did not have enough memory for this grid.') : fail('odd', 'Something in this file is not as the format describes, so we could not read it.'); e.cause = cause; }
      e.what = what; throw e;
    }
  }

  /* ---------- places, statistics, a smaller copy for the picture ---------- */
  function place(g, col, row) {                                                    // map position of a node; col and row may be fractions
    var x = col * g.dx, y = row * g.dy, a = g.rot * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    return g.rot ? [g.x0 + x * c - y * s, g.y0 + x * s + y * c] : [g.x0 + x, g.y0 + y];
  }
  function locate(g, e, n) {                                                       // the reverse: column and row, as fractions
    var x = e - g.x0, y = n - g.y0, a = g.rot * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    return g.rot ? [(x * c + y * s) / g.dx, (y * c - x * s) / g.dy] : [x / g.dx, y / g.dy];
  }
  function extent(g) {                                                             // the outer edges of the cells, half a cell beyond the nodes
    var p = [place(g, -0.5, -0.5), place(g, g.nx - 0.5, -0.5), place(g, -0.5, g.ny - 0.5), place(g, g.nx - 0.5, g.ny - 0.5)], x = p.map(function (q) { return q[0]; }), y = p.map(function (q) { return q[1]; });
    return { west: Math.min.apply(null, x), east: Math.max.apply(null, x), south: Math.min.apply(null, y), north: Math.max.apply(null, y) };
  }
  function stats(g) {
    if (g.rgba) { for (var c = 0, k = 3; k < g.rgba.length; k += 4) if (g.rgba[k]) c++; return { n: c, empty: g.nx * g.ny - c, colour: true, loss: 0 }; }
    var z = g.z, N = z.length, n = 0, min = Infinity, max = -Infinity, sum = 0, loss = 0, wide = z instanceof Float64Array, i, v;
    for (i = 0; i < N; i++) { v = z[i]; if (v === v) { n++; if (v < min) min = v; if (v > max) max = v; sum += v; if (wide) { var d = v - Math.fround(v); if (d > loss) loss = d; else if (-d > loss) loss = -d; } } }
    var mean = n ? sum / n : NaN, sq = 0; for (i = 0; i < N; i++) { v = z[i]; if (v === v) sq += (v - mean) * (v - mean); }
    var take = Math.min(N, 200000), s = new Float64Array(take), m = 0;             // a sample in order, for the equal-area colours. All values when there are 200,000 or fewer
    for (i = 0; i < take; i++) { v = z[take === N ? i : Math.floor((i * 0.6180339887498949 % 1) * N)]; if (v === v) s[m++] = v; }
    return { n: n, empty: N - n, min: n ? min : NaN, max: n ? max : NaN, mean: mean, sd: n ? Math.sqrt(sq / n) : NaN, loss: loss, sorted: s.subarray(0, m).sort() };
  }
  // Averages blocks of f by f cells, so that a large grid fits the screen. A block without any value stays empty.
  function thin(g, f) {
    if (!(f > 1)) return { nx: g.nx, ny: g.ny, f: 1, z: g.z, rgba: g.rgba };
    var nx = Math.ceil(g.nx / f), ny = Math.ceil(g.ny / f), i, j;
    if (g.rgba) { var p = new Uint8Array(nx * ny * 4); for (j = 0; j < ny; j++) for (i = 0; i < nx; i++) { var from = (Math.min(g.ny - 1, j * f + (f >> 1)) * g.nx + Math.min(g.nx - 1, i * f + (f >> 1))) * 4; p.set(g.rgba.subarray(from, from + 4), (j * nx + i) * 4); } return { nx: nx, ny: ny, f: f, rgba: p }; }
    var sum = new Float64Array(nx * ny), cnt = new Uint32Array(nx * ny), k = 0;
    for (j = 0; j < g.ny; j++) { var to = Math.floor(j / f) * nx; for (i = 0; i < g.nx; to++) for (var end = Math.min(g.nx, i + f); i < end; i++, k++) { var v = g.z[k]; if (v === v) { sum[to] += v; cnt[to]++; } } }
    for (k = 0; k < sum.length; k++) sum[k] = cnt[k] ? sum[k] / cnt[k] : NaN;
    return { nx: nx, ny: ny, f: f, z: sum };
  }

  /* ---------- writing ---------- */
  // A number that marks the empty cells and is lower than every value in the grid.
  function emptyValue(st) { for (var i = 0, c = [-99999, -9999999, Math.fround(-1e32)]; i < 3; i++) if (!(Math.fround(st.min) <= c[i])) return c[i]; return -3.4028234663852886e38; }
  // The shortest decimal that gives back exactly the same 32-bit number.
  function short(v) {
    if (v === Math.floor(v) && v < 1e15 && v > -1e15) return String(v);
    var a = Math.abs(v), e = Math.floor(Math.log10(a));
    for (var d = 6; d < 9; d++) { var p = d - e; if (p < 0 || p > 22) break; var q = Math.round(a * P10[p]) / P10[p]; if (Math.fround(q) === a) return v < 0 ? '-' + q : String(q); }
    for (d = 7; d < 10; d++) { var s = v.toPrecision(d); if (Math.fround(+s) === v) return String(+s); }
    return String(v);
  }
  // The bytes go into the compressor piece by piece. Through a Blob, Chrome now and then loses a very large one.
  function feed(list) { var i = 0, at = 0; return new ReadableStream({ pull: function (c) { while (i < list.length && at >= list[i].length) { i++; at = 0; } if (i >= list.length) return c.close(); c.enqueue(list[i].subarray(at, at + 1048576)); at += 1048576; } }); }
  async function squeeze(b) { return new Uint8Array(await new Response(feed([b]).pipeThrough(new CompressionStream('deflate'))).arrayBuffer()); }
  // GeoTIFF, north up, one band. The nodes become the centres of the cells ("pixel is area"), so the corner of the picture lies half a cell outside the first node.
  // opt: epsg (0 = none), wide (64-bit numbers), deflate, stats
  async function tiff(g, opt) {
    opt = opt || {};
    var colour = !!g.rgba, wide = !colour && !!opt.wide && g.z instanceof Float64Array, T = colour ? Uint8Array : wide ? Float64Array : Float32Array, many4 = colour ? 4 : 1, nx = g.nx, ny = g.ny, row = nx * (wide ? 8 : 4);
    var per = Math.max(1, Math.min(ny, Math.floor(1048576 / row))), strips = Math.ceil(ny / per), body = [], counts = [], none = colour ? 0 : emptyValue(opt.stats || stats(g)), kind = opt.epsg ? check(opt.epsg) : '';
    if (opt.epsg && !kind) throw fail('crs', 'EPSG ' + opt.epsg + ' is not a map projection or a longitude and latitude system in our list.');
    for (var s = 0; s < strips; s++) {
      var rows = Math.min(per, ny - s * per), a = new T(nx * rows * many4), k = 0;
      for (var r = 0; r < rows; r++) {
        var from = (ny - 1 - s * per - r) * nx;
        if (colour) { a.set(g.rgba.subarray(from * 4, (from + nx) * 4), k); k += nx * 4; } else for (var c = 0; c < nx; c++) { var v = g.z[from + c]; a[k++] = v === v ? v : none; }
      }
      var bytes = new Uint8Array(a.buffer); if (opt.deflate) bytes = await squeeze(bytes);
      body.push(bytes); counts.push(bytes.length); if (s % 32 === 31) await pause();
    }
    var x = g.dx, y = g.dy, t = g.rot * Math.PI / 180, cos = Math.cos(t), sin = Math.sin(t), top = ny - 0.5, corner = place(g, -0.5, top), ascii = String(g.title).normalize('NFD').replace(/[^\x20-\x7e]/g, '').trim();
    var keys = [[1024, kind === 'projected' ? 1 : 2], [1025, 1], [kind === 'projected' ? 3072 : 2048, opt.epsg]];
    var tags = [[256, 4, [nx]], [257, 4, [ny]], [258, 3, colour ? [8, 8, 8, 8] : [wide ? 64 : 32]], [259, 3, [opt.deflate ? 8 : 1]], [262, 3, [colour ? 2 : 1]]];
    if (ascii) tags.push([270, 2, ascii]);
    tags.push([273, 4, counts], [277, 3, [many4]], [278, 4, [per]], [279, 4, counts], [284, 3, [1]], [305, 2, 'geomindai.com']);
    if (colour) tags.push([338, 3, [2]]);
    tags.push([339, 3, colour ? [1, 1, 1, 1] : [3]]);
    if (g.rot) tags.push([34264, 12, [x * cos, y * sin, 0, corner[0], x * sin, -y * cos, 0, corner[1], 0, 0, 0, 0, 0, 0, 0, 1]]);
    else tags.push([33550, 12, [x, y, 0]], [33922, 12, [0, 0, 0, corner[0], corner[1], 0]]);
    // Without a coordinate system there are no keys at all. Even one key makes QGIS believe that there is a system, "unnamed", and then it shows no warning sign
    if (kind) tags.push([34735, 3, [1, 1, 0, keys.length].concat(keys.reduce(function (q, w) { return q.concat([w[0], 0, 1, w[1]]); }, []))]);
    if (!colour) tags.push([42113, 2, String(none)]);
    // the directory: 12 bytes a tag, longer values behind it, then the picture
    var width = { 2: 1, 3: 2, 4: 4, 12: 8 }, at = 8 + 2 + tags.length * 12 + 4, end = at;
    tags.forEach(function (q) { q[3] = q[1] === 2 ? q[2].length + 1 : q[2].length; var size = q[3] * width[q[1]]; if (size > 4) { end = end + 7 & ~7; q[4] = end; end += size; } });
    end = end + 15 & ~15;
    var head = new Uint8Array(end), h = new DataView(head.buffer), L = LITTLE, p = 10, off = end;
    h.setUint16(0, L ? 0x4949 : 0x4D4D, L); h.setUint16(2, 42, L); h.setUint32(4, 8, L); h.setUint16(8, tags.length, L);
    var offsets = counts.map(function (q) { off += q; return off - q; });
    tags.forEach(function (q) {
      var w = q[0] === 273 ? offsets : q[2], to = q[4] || p + 8; h.setUint16(p, q[0], L); h.setUint16(p + 2, q[1], L); h.setUint32(p + 4, q[3], L); if (q[4]) h.setUint32(p + 8, q[4], L);
      if (q[1] === 2) for (var i = 0; i < w.length; i++) head[to + i] = w.charCodeAt(i); else for (i = 0; i < w.length; i++, to += width[q[1]]) { if (q[1] === 3) h.setUint16(to, w[i], L); else if (q[1] === 4) h.setUint32(to, w[i], L); else h.setFloat64(to, w[i], L); }
      p += 12;
    });
    return new Blob([head].concat(body), { type: 'image/tiff' });
  }
  function square(g) { return Math.abs(g.dx - g.dy) * Math.max(g.nx, g.ny) <= 0.01 * Math.max(g.dx, g.dy); }
  // Coordinates without the noise of floating point, such as 500000.30000000005.
  function tidy(g) { var p = Math.max(3, Math.min(12, 6 - Math.floor(Math.log10(Math.min(g.dx, g.dy)))) ), big = Math.max(Math.abs(g.x0), Math.abs(g.y0), 1); while (p > 0 && big * P10[p] > 1e15) p--; return function (v) { return Math.round(v * P10[p]) / P10[p]; }; }
  // How a value is written in a text file: with all its digits. Values that were stored as whole numbers and scaled carry noise behind the 15th digit, such as 12.340000000000002.
  function written(g) { return !(g.z instanceof Float64Array) ? short : g.scaled ? function (v) { return String(+v.toPrecision(15)); } : String; }
  async function asc(g, opt) {
    opt = opt || {};
    if (g.rgba) throw fail('colour', 'A colour grid holds colours and no values, so it cannot become an ASCII grid. Use the GeoTIFF.');
    if (g.rot) throw fail('rotated', 'An ASCII grid cannot be rotated, and this grid is rotated by ' + +g.rot.toFixed(4) + ' degrees. Use the GeoTIFF or the XYZ file.');
    if (!square(g)) throw fail('square', 'An ESRI ASCII grid needs square cells. These are ' + g.dx + ' by ' + g.dy + '. Use the GeoTIFF or the XYZ file.');
    var none = String(emptyValue(opt.stats || stats(g))), digits = written(g), e = extent(g), t = function (v) { return Math.abs(v) < 1e-300 ? 0 : +v.toPrecision(15); }, parts = ['ncols ' + g.nx + '\nnrows ' + g.ny + '\nxllcorner ' + t(e.west) + '\nyllcorner ' + t(e.south) + '\ncellsize ' + (g.dx === g.dy ? g.dx : t((g.dx + g.dy) / 2)) + '\nNODATA_value ' + none + '\n'], line = new Array(g.nx), some = [], held = 0;
    for (var r = g.ny - 1; r >= 0; r--) {
      for (var c = 0, k = r * g.nx; c < g.nx; c++, k++) { var v = g.z[k]; line[c] = v !== v ? none : digits(v); }
      some.push(line.join(' ') + '\n'); held += g.nx;
      if (held > 400000 || !r) { parts.push(new TextEncoder().encode(some.join(''))); some = []; held = 0; await pause(); }
    }
    return new Blob(parts, { type: 'text/plain' });
  }
  async function xyz(g, opt) {
    opt = opt || {};
    var t = tidy(g), digits = written(g), colour = !!g.rgba, parts = [colour ? 'x,y,red,green,blue\n' : 'x,y,z\n'], some = [], xs = [], keep = !!opt.empty;
    if (!g.rot) for (var i = 0; i < g.nx; i++) xs.push(t(g.x0 + i * g.dx) + ',');
    for (var r = g.ny - 1; r >= 0; r--) {
      var y = g.rot ? '' : t(g.y0 + r * g.dy) + ',';
      for (var c = 0, k = r * g.nx; c < g.nx; c++, k++) {
        var v = colour ? (g.rgba[k * 4 + 3] ? 1 : NaN) : g.z[k]; if (v !== v && !keep) continue;
        var at = g.rot ? place(g, c, r) : null;
        some.push((at ? t(at[0]) + ',' + t(at[1]) + ',' : xs[c] + y) + (v !== v ? (colour ? ',,' : '') : colour ? g.rgba[k * 4] + ',' + g.rgba[k * 4 + 1] + ',' + g.rgba[k * 4 + 2] : digits(v)) + '\n');
      }
      if (some.length > 300000 || !r) { parts.push(new TextEncoder().encode(some.join(''))); some = []; await pause(); }
    }
    return new Blob(parts, { type: 'text/csv' });
  }

  /* ---------- coordinate systems ---------- */
  // From the EPSG list v12.029 (October 2025). The first two hold every valid code of a projected and of a longitude and latitude system, as gaps and runs in base 36.
  var PROJECTED = '1jk.50 8.2w 2.2r 0.g4 2.1a 0.6 0.14 0.13 0.j1 2.9 a 2.2 9.4 3.k 2 3 g.c 5.3 e.5 8 m.8 i.2 3.3 2.1 6.4 2.6 t b.1 a.3 5.7 8 b.1 4.1 5.3 3d 4t.p 2.h 3.2 g.2 5 5 4 3 a.5 2.1r 5 9.l 1m 5.4 32.y c a 4 d g.p 3q.4 n.1 6 l.3 x.p 11.l x 2.2 9.1 8 4 6.6 7 3.6 h.j 5 4.1 4 4.2 6 6.6 6.2 4.1 5 f.1 4.2 7 1o.7 3 3 3 7.3 8 n.3 2.2 3 7.9 b.2 7 3.l 5.1 7 r.2 2 2 2.8 2 2.1 2 3.6 4 4.h 2.3 f 3h b.1 2 3 2 e h.2 2.1 7 3 6.1 0.1 0.1 m.j 32.23 3.1 c 1n.2 2 6.1 x.v w 5 4 0 c.k 2.6 6 4.6 9.6 4 2.6s 9 n.n b 4.2 b.3 9.6 1a.27 4.1 2 5.1 3.1 4.3 s 7.3 6.2 n.3 3 4 i 7 5.1 8.2 1e.d 4.8 r.j 3.1 a 37.35 4.2 48.39 1b.4 1n.w 4.4 4.2 2.2 k.6 e.e i.1 4.1 4 c 2k.1 l.j 3.1 8.1 d.1 6.3 e.1 5 2.3 2.26 4 2.3 2.1 2 2 2 2 3.2 2.a 2.2 2 2 2 2 2.2 2d.11 4.1 q.6 2 4 4 12 8 e.1 1q.b 2 2.3 2.2 3t.2 3 4.1 5.1 3p a.4 h.2 18 5.2 14.1 2g.1 2t 8.1 4.5 w e.d 3.1 r.1 2 2 b 6.2 b.1 a.2 3 b 17 2.4 7 6 4 a 4 d.3 1d h 3.6 5.7 4 1f 3h 4 2 h.2 a 3.1 3 p 7.1 c 5 r.1 r.18 4 5.1 5 f 1c 2 2 k 5 5 53 n 5 6 5 8 5 5 5 5 8 5 a 4 4 4 4 4 5 5 5.6 f 8.3 c 3b.h 6 6 3.1 z 24 2 2 2 3 2 j 4 6 9 o 9 p 3 o.3 2.2 b.1 e e f 4.3 6.1 i d 3.1 e 6 6 10 c.6 4.5 g.7 u.8 p.f 2f.4 6us 2.s a 5.3 e.s 17.3 32.a 2i.a 26.4 1n 13.1 6z.1 v.2 28.s 2.2 1w.s 3.2 1m.2 3 1c.2 1l.1l r.1 f.1l 1d.a u.a a.a h 7s.2 z.1 21.3 2.3 3p.1 1m.1 27.6 4.6 4.6 a.6 0.9 7.3 2.2 3.1 3.7 c.3 a 2 2 2 2 2 2 2 2 2 7 7.f a 5.1 a.9 y.1 f.f 14.3 1k.4 2a.f h 2.5 2.9 17 7.f h n.3 5 a r.f a 4f.3 y.a 1g 5 40.1 1p.w 2s 7f 3m.n d.6 5.7 2.8 1g.2 2r.1 1g 2s 2x.1 5.2 t.5 n.d 39 1b.1 n t 3a.2 2p.4 1k.5 9.2 2z 6f 4g.4 8h 3k.1 0.1 0.1 0.1 0.1 0.1 0.1 0.1 0.2 1a 1c 77.4 16 2m.1 1n.2 13 4f.1 14 1o 9.l 7.v 6.l 4.8 2.2 8.4 4.7 4.7 4.t l.8 2.m 6.h 2.1e 13.3 28 28 5.r q.2 v.1 2r.7 v 1r.1 7 1p.3 7.3 7.3 7.3 2y.7 dg.2 13 38.a 18.u u.u 30 av.1 30.1 h.4 1a.4 5.8 2.8 p.1 34 12 2 2 2 2 2 2 2 6y.1 1s.2 10.1 32.1 l.3 q.3 76.i l 3v.1 47.3 6j.3 1n.1 8 6c 2l x g.1 28.8 6.3 7.4 2.g 3 1y 2j.8 1n.1 1z 2s 3u.1 1p.1 1s.12 2.q 2.p 3.1 2.3 7.3 4.5 c.2 4 3.n 3.q 2 3.3 d.j 2.1n 15.1n 15.1n 15.1n 14.1v x.1p 5';
  var GEOGRAPHIC = '2y3 2 3 1t h 2n.f 2.7 2.9 5.6 5.3 k 6 13.1k 2.7 3.s 2.1z 2.d 2.d 3 2 2 3t 7 5 8 7 1t 3 16.1a b.30 10.a 2.8 2.1 25.3 31 3b 2o.1 4 d 6 c 1o g e 6 5 6 2 8 c 1m d 3 m z 3 j f w 2g 5p 6x 20 2w 7 4 3 14 8f 12 25 2q.2 9 2 2e 3 4 3 19 2 2 2 w b 2 2 19 3 3 6i 8m 3 34 1a 11 5 4c.1 17 42 5 3 6 3 3 3 2o 24.1 3 i 2o 3w 9 5 3b 16 s c 2 5 16 n.s 3 3 3 3 2 3 2 y.4 2.a 3 3 1t 8 5 v 1s 3 2 15 5 a o v 8 8 4 j 1e h 4.1 20 45 6 11 g 3 5 e 2 3 2 2a 5 1w p 5 5 g 4o h 3 7 6 5 8 5 5 5 5 5 8 c 3 4 4 5 3 4 5 7 f 6 2 3 2 g h.1 1w 1i 7 2o z h 5 8 3 w 2 h z b 3 j 4 j 4 6 9 7 o i b f h 6 c v b 4 3 9 23 6xq 8 5';
  // Datum | its longitude and latitude code | U = UTM, M = MGA, A = AMG, T = MTM, with N or S | zones:first code. Made by a script from the same list.
  var ZONES = "NAD27(76)|4608|T|8-17:2017;NAD27(76)|4608|UN|15-18:2027;NAD27(CGQ77)|4609|UN|17-21:2031;Locodjo 1965|4142|UN|29:2042,30:2040;Abidjan 1987|4143|UN|29:2043,30:2041;ED50(ED77)|4154|UN|38-41:2058;Naparima 1955|4158|UN|20:2067;ELD79|4159|UN|32-35:2077;Hito XVIII 1963|4254|US|19:2084;Yemen NGN96|4163|UN|37:5836,38-39:2089,40:5837;Bissau|4165|UN|28:2095;NZGD2000|4167|US|1:5700,58-60:2133;IRENET95|4173|UN|29:2158;Sierra Leone 1968|4175|UN|28-29:2161;Azores Occidental 1939|4182|UN|25:2188;Azores Central 1948|4183|UN|26:2189;Azores Oriental 1940|4184|UN|26:2190;NAD83(HARN)|4152|US|2:2195;REGVEN|4189|UN|18-20:2201;Manoca 1962|4193|UN|32:2215;Qoornoq 1927|4194|UN|22-23:2216;ATS77|4122|UN|19-20:2219;Garoua|4197|UN|33:2312;Kousseri|4198|UN|33:2313;Campo Inchauspe|4221|US|19-20:2315;Tete|4127|US|36-37:2736;Segara|4613|US|50:2933;Porto Santo|4615|UN|28:2942;Selvagem Grande|4616|UN|28:2943;NAD83(CSRS)|4617|T|1-2:26898,3-10:2945,11-17:26891;NAD83(CSRS)|4617|UN|7-10:3154,11-13:2955,14-16:3158,17-21:2958,22:3761,23:9709,24:9713;Fort Marigot|4621|UN|20:2969;Guadeloupe 1948|4622|UN|20:2970;CSG67|4623|UN|21:3312,22:2971;RGFG95|4624|UN|21:3313,22:2972;Martinique 1938|4625|UN|20:2973;RGR92|4627|US|39:5644,40:2975;Tahiti 52|4628|US|6:2976;Tahaa 54|4629|US|5:2977;IGN72 Nuku Hiva|4630|US|7:2978;Combani 1950|4632|US|38:2980;IGN56 Lifou|4633|US|58:2981;Saint Pierre et Miquelon 1950|4638|UN|21:2987;MOP78|4639|US|1:2988;IGN53 Mare|4641|US|58:2995,59:3172;ST84 Ile des Pins|4642|US|58:2996;ST71 Belep|4643|US|58:2997;NEA74 Noumea|4644|US|58:2998;Grand Comoros|4646|US|38:2999;Moznet|4130|US|36-37:3036,38:5629;Hjorsey 1955|4658|UN|26-28:3054;IGN72 Grande Terre|4662|US|58:3060;Porto Santo 1995|4663|UN|28:3061;Azores Oriental 1995|4664|UN|26:3062;Azores Central 1995|4665|UN|26:3063;IGM95|4670|UN|32-33:3064,34:9716;Tokyo|4301|UN|51-55:3092;JGD2000|4612|UN|51-55:3097;Fiji 1956|4721|US|1:3142,60:3141;Indian 1960|4131|UN|48-49:3148;ST87 Ouvea|4750|US|58:3164;RGNC91-93|4749|US|57-59:3169;GR96|4747|UN|18-29:3178;LGD2006|4754|UN|32:3199,33-35:3201;RGPF|4687|US|5-8:3296;IGN63 Hiva Oa|4689|US|7:3302;Fatu Iva 72|4688|US|7:3303;Tahiti 79|4690|US|6:3304;Moorea 87|4691|US|6:3305;Maupiti 83|4692|US|5:3306;Nakhl-e Ghanem|4693|UN|39:3307;IGN 1962 Kerguelen|4698|US|42:3336;IGCB 1955|4701|US|33:3342;Mauritania 1999|4702|UN|28-30:3343;Mhast (onshore)|4704|US|32:3353;Mhast (offshore)|4705|US|32:3354;IGN Astro 1960|4700|UN|28-30:3367;NAD27|4267|UN|1-22:26701,59-60:3370;NAD83|4269|UN|1-23:26901,24:9712,59-60:3372;FD54|4741|UN|29:3374;Karbala 1979|4743|UN|37-39:3391;VN-2000|4756|UN|48-49:3405;PSD93|4134|UN|39-40:3439;JAD2001|4758|UN|17-18:3449;Dabola 1981|4155|UN|28-29:3461;NAD83(NSRS2007)|4759|UN|1-19:3708,59-60:3706;NAD83(HARN)|4152|UN|4-5:3750,10-19:3740;HTRS96|4761|UN|33-34:3767;Bermuda 1957|4216|UN|20:3769;Pitcairn 1967|4729|US|9:3784;Hu Tzu Shan 1950|4236|UN|51:3829;IGRS|3889|UN|37-39:3890;Puerto Rico|4139|UN|20:3920;RGRDC 2005|4046|US|33-35:4061;Chua|4224|US|23:4071;REGCAN95|4081|UN|27-28:4082;RGSPM06|4463|UN|21:4467;RGM04|4470|US|38:4471;Mexico ITRF92|4483|UN|11-16:4484;RRAF 1991|4558|UN|20:4559;PTRA08|5013|UN|25-26:5014,28:5016;Aratu|4208|US|22-24:20822,25:5337;MARGEN|5354|US|19:5356,20:5355,21:5357;SIRGAS-Chile 2002|5360|US|18:5362,19:5361;SIRGAS-ROU98|5381|US|21-22:5382;Peru96|5373|US|17:5839,18:5387,19:5389;SIRGAS 2000|4674|US|17-25:31977,26:5396;SAD69|4618|UN|17:5463,18-22:29168;RGAF09|5489|UN|20:5490;SAD69(96)|5527|US|18-20:5875,21:5531,22:5858,23-25:5533;Corrego Alegre 1961|5524|US|21-24:5536;Cadastre 1997|4475|US|38:5879;SIRGAS 2000|4674|UN|11-22:31965,23-24:6210;NAD83(2011)|6318|UN|1-19:6330,59-60:6328;Mexico ITRF2008|6365|UN|11-16:6366;NAD83(PA11)|6322|UN|4-5:6634;NAD83(PA11)|6322|US|2:6636;JGD2011|6668|UN|51-55:6688;GDA94|4283|M|46-47:6736,48-58:28348,59:6738;South East Island 1943|6892|UN|40:6915;Nahrwan 1934|4744|UN|37-39:7005;RGTAAF07|7073|US|37-44:7074,53-54:8455;ONGD14|7373|UN|39-41:7374;RDN2008|6706|UN|32-34:7791;BGS2005|7798|UN|34:7803,35:9391,36:7805;GDA2020|7844|M|46-59:7846;Astro DOS 71|4710|US|30:7878;St. Helena Tritan|7881|US|30:7883;NAD27|4267|T|1-6:32081,10:7991;Malongo 1987|4259|US|32:25932,33:7992;SRB_ETRS89|8685|UN|34:8682;Slovenia 1996|4765|UN|33:8687;NAD83(MA11)|6325|UN|54-55:8692;MTRF-2000|8818|UN|36-40:8836;RGWF96|8900|US|1:8903;CR-SIRGAS epoch 2014.59|8907|UN|16-17:8909;SIRGAS-Chile 2010|8949|US|18-19:8950;SIRGAS-Chile 2013|9148|US|18-19:9149;SIRGAS-Chile 2016|9153|US|18-19:9154;RSAO13|8699|US|32-34:9156;POSGAR 2007|5340|US|19:9265;ONGD17|9294|UN|39-41:9295;KSA-GRF17|9333|UN|36-40:9356;PN68|9403|UN|27-28:9404;PN84|4728|UN|27-28:9406;SRGI2013|9470|UN|46-52:9476;SRGI2013|9470|US|47-54:9487;REDGEOMIN|9696|US|12:9697,18-19:9698;RGNC15|10310|US|57-59:10315;RGM23|10671|US|38:10674;EUREF-FIN|10690|UN|34:10699,36:10702;ETRS89/DREF91/2016|10284|UN|31-33:10731;UGRF|10791|UN|35-36:10792;UGRF|10791|US|35:10795,36:10794;LibRef21|10800|UN|28-29:10801;ETRS89-NOR [EUREF89]|10875|UN|30-37:11020;SIRGAS-Chile 2021|20041|US|12:20042,18-19:20048;Adindan|4201|UN|35-38:20135;AGD66|4202|A|49-58:20249;AGD84|4203|A|49-56:20349;Ain el Abd|4204|UN|36-40:20436;Afgooye|4205|UN|38-39:20538;Arc 1950|4209|US|34-36:20934;Arc 1960|4210|US|35-37:21035;Arc 1960|4210|UN|35-37:21095;Batavia|4211|US|48-50:21148;Bogota 1975|4218|UN|18:21818;Camacupa 1948|4220|US|32-33:22032;NAD83(CSRS)v2|8237|UN|7-22:22207;RGSH2020|10299|UN|29-32:22229;Cape|4222|US|34-35:22234;NAD83(CSRS)v3|8240|UN|7-22:22307;Carthage|4223|UN|32:22332;NAD83(CSRS)v3|8240|T|8-17:22348;NAD83(CSRS)v4|8246|UN|7-22:22407;Corrego Alegre 1970-72|4225|US|21-25:22521;NAD83(CSRS)v6|8252|UN|7-22:22607;NAD83(CSRS)v6|8252|T|1-6:22641,8-17:22648;NAD83(CSRS)v7|8255|UN|7-22:22707;NAD83(CSRS)v8|10414|UN|7-22:22807;ED50|4230|UN|28-38:23028;Fahud|4232|UN|39-40:23239;ID74|4238|UN|46-52:23846;DGN95|4755|UN|46-52:23866;DGN95|4755|US|47-54:23877;ID74|4238|US|47-54:23887;Indian 1954|4239|UN|46-48:23946;Indian 1975|4240|UN|47-48:24047;Kalianpur 1937|4144|UN|45-46:24305;Kalianpur 1962|4145|UN|41-43:24311;Kalianpur 1975|4146|UN|42-47:24342;Kertau 1968|4245|UN|47-48:24547;La Canoa|4247|UN|18-20:24718;PSAD56|4248|UN|17-21:24817;PSAD56|4248|US|17-22:24877;Lome|4252|UN|31:25231;ETRS89|4258|UN|28-37:25828;Massawa|4262|UN|37:26237;Minna|4263|UN|31-32:26331;M'poraloko|4266|UN|32:26632;M'poraloko|4266|US|32:26692;Nahrwan 1967|4270|UN|39-40:27039;Naparima 1972|4271|UN|20:27120;NZGD49|4272|US|58-60:27258;Datum 73|4274|UN|29:27429;Pointe Noire|4282|US|32:28232;SAD69|4618|US|17-25:29187;Sapper Hill 1943|4292|US|20-21:29220;Schwarzeck|4293|US|33:29333;Tananarive|4297|US|38-39:29738;Timbalai 1948|4298|UN|49-50:29849;TC(1948)|4303|UN|39-40:30339;Nord Sahara 1959|4307|UN|29-32:30729;Yoff|4310|UN|28:31028;Zanderij|4311|UN|21:31121;Conakry 1905|4315|UN|28-29:31528;NGN|4318|UN|38-39:31838;SIRGAS 1995|4170|UN|17-22:31986;SIRGAS 1995|4170|US|17-25:31992;NAD83|4269|T|1-17:32181;WGS 72|4322|UN|1-60:32201;WGS 72|4322|US|1-60:32301;WGS 72BE|4324|UN|1-60:32401;WGS 72BE|4324|US|1-60:32501;WGS 84|4326|UN|1-60:32601;WGS 84|4326|US|1-60:32701";
  var OTHER = 'NAD83 / BC Albers|3005;NAD83(CSRS) / BC Albers|3153;NAD83 / Statistics Canada Lambert|3347;NAD83(CSRS) / Statistics Canada Lambert|3348;NAD83 / Canada Atlas Lambert|3978;NAD83(CSRS) / Canada Atlas Lambert|3979;NAD83 / Quebec Lambert|32198;NAD83(CSRS)v2 / Quebec Lambert|6622;NAD83 / Ontario MNR Lambert|3161;NAD83(CSRS) / Ontario MNR Lambert|3162;NAD83 / Alberta 10-TM (Forest)|3400;NAD83 / Alberta 10-TM (Resource)|3401;NAD83(CSRS) / Alberta 10-TM (Forest)|3402;NAD83(CSRS) / Alberta 10-TM (Resource)|3403;NAD83 / Yukon Albers|3578;NAD83(CSRS) / Yukon Albers|3579;NAD83 / NWT Lambert|3580;NAD83(CSRS) / NWT Lambert|3581;NAD83 / Alaska Albers|3338;NAD27 / Alaska Albers|2964;NAD83 / Conus Albers|5070;GDA94 / Geoscience Australia Lambert|3112;GDA94 / Australian Albers|3577;WGS 84 / World Mercator|3395;WGS 84 / Pseudo-Mercator|3857;WGS 84 / Antarctic Polar Stereographic|3031;WGS 84 / NSIDC Sea Ice Polar Stereographic North|3413;WGS 84 / Arctic Polar Stereographic|3995;NZGD2000 / New Zealand Transverse Mercator 2000|2193;OSGB36 / British National Grid|27700;RGF93 v1 / Lambert-93|2154;ETRS89-extended / LAEA Europe|3035;ETRS89-extended / LCC Europe|3034';
  function runs(s) { var last = 0; return s.split(' ').map(function (q) { var p = q.split('.'), a = last + parseInt(p[0], 36); last = a + (p[1] ? parseInt(p[1], 36) : 0); return [a, last]; }); }
  var PRO = runs(PROJECTED), GEO = runs(GEOGRAPHIC), WORD = { U: 'UTM', M: 'MGA', A: 'AMG', T: 'MTM' };
  var SYSTEMS = ZONES.split(';').map(function (q) { var p = q.split('|'); return { datum: p[0], geo: +p[1], grid: p[2][0], half: p[2].slice(1), runs: p[3].split(',').map(function (w) { var m = /^(\d+)(?:-(\d+))?:(\d+)$/.exec(w); return [+m[1], +(m[2] || m[1]), +m[3]]; }) }; });
  var NAMES = {}; OTHER.split(';').forEach(function (q) { var p = q.split('|'); NAMES[p[0]] = +p[1]; });
  function check(code) { var has = function (L) { return L.some(function (r) { return code >= r[0] && code <= r[1]; }); }; return code % 1 ? '' : has(PRO) ? 'projected' : has(GEO) ? 'geographic' : ''; }
  function zone(sys, z) { for (var i = 0; i < sys.runs.length; i++) if (z >= sys.runs[i][0] && z <= sys.runs[i][1]) return sys.runs[i][2] + z - sys.runs[i][0]; return 0; }
  function find(code) { for (var i = 0; i < SYSTEMS.length; i++) for (var j = 0, r = SYSTEMS[i].runs; j < r.length; j++) if (code >= r[j][2] && code <= r[j][2] + r[j][1] - r[j][0]) return { sys: SYSTEMS[i], zone: r[j][0] + code - r[j][2] }; return null; }
  function nameOf(code) {
    var f = find(code), k; if (f) return f.sys.datum + ' / ' + WORD[f.sys.grid] + ' zone ' + f.zone + f.sys.half;
    for (k in NAMES) if (NAMES[k] === code) return k;
    for (k = 0; k < SYSTEMS.length; k++) if (SYSTEMS[k].geo === code) return SYSTEMS[k].datum;
    return '';
  }
  // Exact names only, as the EPSG list spells them. Anything else gives 0, and the visitor decides.
  function codeOf(name) {
    name = String(name || '').replace(/\s+/g, ' ').trim();
    var m = /^(.+?) \/ (UTM|MGA|AMG|MTM) zone (\d+)([NS]?)$/.exec(name), i, s;
    if (m) { for (i = 0; i < SYSTEMS.length; i++) { s = SYSTEMS[i]; if (s.datum === m[1] && WORD[s.grid] === m[2] && s.half === m[4]) return zone(s, +m[3]); } return 0; }
    if (Object.prototype.hasOwnProperty.call(NAMES, name)) return NAMES[name];
    for (i = 0; i < SYSTEMS.length; i++) if (SYSTEMS[i].datum === name) return SYSTEMS[i].geo;
    return 0;
  }
  // Longitude and latitude of a point, for the UTM family and for degrees. Good to about a kilometre whatever the datum: enough to notice a wrong zone.
  function where(code, x, y) {
    if (check(code) === 'geographic') return /^(48[01]\d|482[01]|490[1-4]|5229|804[23])$/.test(code) ? null : { lon: x, lat: y };
    var f = find(code); if (!f || f.sys.grid === 'T') return null;
    var a = 6378137, e2 = 0.00669438, ep = e2 / (1 - e2), k0 = 0.9996, south = f.sys.half !== 'N', mu = (y - (south ? 1e7 : 0)) / k0 / (a * (1 - e2 / 4 - 3 * e2 * e2 / 64 - 5 * e2 * e2 * e2 / 256)), e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
    var p = mu + (1.5 * e1 - 27 * e1 * e1 * e1 / 32) * Math.sin(2 * mu) + (21 * e1 * e1 / 16) * Math.sin(4 * mu) + 151 * e1 * e1 * e1 / 96 * Math.sin(6 * mu), s = Math.sin(p), c = Math.cos(p), t = Math.tan(p);
    var C = ep * c * c, T = t * t, N = a / Math.sqrt(1 - e2 * s * s), R = a * (1 - e2) / Math.pow(1 - e2 * s * s, 1.5), D = (x - 5e5) / (N * k0);
    var lat = p - N * t / R * (D * D / 2 - (5 + 3 * T + 10 * C - 4 * C * C - 9 * ep) * Math.pow(D, 4) / 24 + (61 + 90 * T + 298 * C + 45 * T * T - 252 * ep - 3 * C * C) * Math.pow(D, 6) / 720);
    var lon = (D - (1 + 2 * T + C) * Math.pow(D, 3) / 6 + (5 - 2 * C + 28 * T - 3 * C * C + 8 * ep + 24 * T * T) * Math.pow(D, 5) / 120) / c;
    return { lat: lat * 180 / Math.PI, lon: ((f.zone * 6 - 183 + lon * 180 / Math.PI) + 540) % 360 - 180 };
  }
  // Does this choice make sense for the numbers in the grid? Returns a warning, or ''.
  function doubt(g, code) {
    var e = extent(g), kind = check(code), f = find(code), far = Math.max(Math.abs(e.west), Math.abs(e.east)), high = Math.max(Math.abs(e.south), Math.abs(e.north));
    if (kind === 'geographic' && (high > 90.01 + g.dy || far > 360.01 + g.dx)) return 'This system counts in degrees, but the coordinates of this grid are too large for that. They look like metres.';
    if (kind === 'projected' && far <= 360 + g.dx && high <= 90 + g.dy) return 'This system is a map projection, but the coordinates of this grid look like longitude and latitude in degrees.';
    if (f && f.sys.grid !== 'T' && (e.west < 0 || e.east > 1e6 || e.south < 0 || e.north > 1e7)) return 'These coordinates are outside the range of a ' + WORD[f.sys.grid] + ' zone. The grid may be on a local mine grid, or in other units.';
    return '';
  }
  // Which systems surely count in metres: the zones and the named ones. For the other codes we do not know the unit
  function metric(code) { if (find(code)) return true; for (var k in NAMES) if (NAMES[k] === code) return true; return false; }
  // A file beside the grid can name a system and then say something that does not fit it. Then no code is taken from it, and no other file may decide instead (no: true).
  // That is for the visitor.
  function refuse(out, why) { out.notes.push(why); out.epsg = 0; out.no = true; return out; }
  var NONAME = /^\*?(unknown|unnamed|undefined|none)$/i;                           // fillers that programs write when they have no name
  function oddUnit(name, factor) { return 'says that the units are "' + name + '"' + (/^(m|met(re|er)s?)$/i.test(name) || !name ? ' of ' + factor + ' metres' : '') + '.'; }
  // The datum has a field of its own. Another datum speaks against the name. A spelling that we do not know is only mentioned.
  function sameDatum(out, datum, says) {
    var f = find(out.epsg), own = f ? f.sys.datum : check(out.epsg) === 'geographic' ? nameOf(out.epsg) : ''; if (!own || !datum || datum === own) return;
    if (codeOf(datum)) refuse(out, says + 'gives "' + datum + '" as its datum.'); else out.notes.push(says + 'writes its datum as "' + datum + '". Check that this is the same.');
  }
  // The .gi file beside a Geosoft grid. It is a Microsoft compound file, and its stream "ipj" holds the projection. The layout is not published: these places
  // were worked out from real files. The name is used only when it is an exact EPSG name and the stored parameters agree with it.
  function fromGi(buf) {
    var b = new Uint8Array(buf), v = new DataView(buf), n = b.length, bad = function () { return fail('damaged', 'This .gi file could not be read. Choose the coordinate system by hand.'); };
    if (n < 512 || text(b, 0, 8) !== '\xD0\xCF\x11\xE0\xA1\xB1\x1A\xE1') throw bad();
    var U = function (at) { if (at < 0 || at + 4 > n) throw bad(); return v.getUint32(at, true); }, big = v.getUint16(30, true), tiny = v.getUint16(32, true), END = 0xFFFFFFFA, fat = [], i;
    if (big < 7 || big > 16 || tiny < 2 || tiny > big) throw bad();
    var S = 1 << big, M = 1 << tiny, sector = function (k) { return (k + 1) * S; };
    var table = []; for (i = 0; i < 109; i++) if (U(76 + i * 4) < END) table.push(U(76 + i * 4));
    for (var x = U(68), guard = 0; x < END && guard < 1000; guard++) { for (i = 0; i < S / 4 - 1; i++) { var q = U(sector(x) + i * 4); if (q < END) table.push(q); } x = U(sector(x) + S - 4); }
    if (table.length > n / S) throw bad();
    table.forEach(function (k) { for (var i = 0; i < S / 4; i++) fat.push(U(sector(k) + i * 4)); });
    var chain = function (k) { var out = [], seen = 0; while (k < END) { if (sector(k) + S > n && sector(k) >= n || ++seen > n / S + 1) throw bad(); out.push(b.subarray(sector(k), Math.min(n, sector(k) + S))); k = fat[k]; if (k === undefined) throw bad(); } var all = new Uint8Array(out.length * S); out.forEach(function (p, i) { all.set(p, i * S); }); return all; };
    var dir = chain(U(48)), dv = new DataView(dir.buffer), root0 = null, hit = null;
    for (i = 0; i + 128 <= dir.length; i += 128) { var len = dv.getUint16(i + 64, true), nm = ''; for (var j = 0; j < Math.min(64, len) - 2; j += 2) nm += String.fromCharCode(dv.getUint16(i + j, true)); var ent = { start: dv.getUint32(i + 116, true), size: dv.getUint32(i + 120, true) }; if (dir[i + 66] === 5) root0 = ent; else if (dir[i + 66] === 2 && nm.toLowerCase() === 'ipj' && !hit) hit = ent; }
    if (!hit || hit.size < 304) throw fail('nocrs', 'This .gi file holds no coordinate system. Choose it by hand.');
    var d;
    if (hit.size >= U(56)) d = chain(hit.start); else {
      if (!root0) throw bad();
      var mini = chain(root0.start), mf = chain(U(60)), mv = new DataView(mf.buffer), k = hit.start, w = 0; d = new Uint8Array(Math.min(n, Math.ceil(hit.size / M) * M));
      while (k < END && w < d.length) { if ((k + 1) * M > mini.length || k * 4 + 4 > mf.length) throw bad(); d.set(mini.subarray(k * M, (k + 1) * M), w); w += M; k = mv.getUint32(k * 4, true); }
    }
    d = d.slice(0, Math.min(hit.size, d.length));
    var z = new DataView(d.buffer), D = function (at) { return at + 8 <= d.length ? z.getFloat64(at, true) : NaN; }, str = function (at) { return clean(text(d, at, 64)); };
    var out = { from: '.gi', name: str(76), method: z.getInt32(140, true), datum: str(152), ellipsoid: str(216), units: str(424), factor: D(488), notes: [] }, par = [0, 1, 2, 3, 4, 5, 6, 7].map(function (i) { return D(560 + i * 8); });
    // After the projection (624 bytes) other records can follow, and byte 16 of each head is its number. The fifth holds names, the fourth can hold the EPSG number.
    // An unused one holds only zeros and the dummy -1E32. Anything else is an orientation.
    for (var at = 624, plain = 0; at + 32 <= d.length;) {
      var size = z.getInt32(at + 4, true), p = at + 32, kindOf = d[at + 16]; if (z.getUint32(at, true) !== 0x1EE100FF || size <= 0) break; at = p + size;
      if (kindOf === 5) continue; if (kindOf === 4 && size >= 72 && p + 68 <= d.length && str(p) === 'EPSG') { plain = z.getInt32(p + 64, true); continue; }
      for (var y = p, stop = Math.min(d.length, p + size); y < stop && !out.oriented;) { if (!d[y]) y++; else if (y + 8 <= stop && D(y) <= -9.9e31 && D(y) >= -1.1e32) y += 8; else out.oriented = true; }
    }
    var named = out.name && !NONAME.test(out.name), byNumber = false; if (!named && !check(plain)) throw fail('nocrs', 'This .gi file does not name a coordinate system. Choose it by hand.');
    out.epsg = named ? codeOf(out.name) : 0; if (!out.epsg && check(plain)) { out.epsg = plain; byNumber = true; if (named) out.alias = out.name; }
    var f = find(out.epsg), kind = check(out.epsg), says = byNumber ? 'The .gi file gives the number EPSG ' + plain + (named ? ' and the name "' + out.name + '"' : '') + ', but ' : 'The .gi file calls it "' + out.name + '", but ';
    if (kind && (kind === 'geographic') !== (out.method === 1)) refuse(out, says + 'its type does not agree with that name.');
    else if (f && !(out.method === 11 && near(par[0], 0) && [par[1], par[4], par[5], par[6]].every(function (v, i) { return near(v, belongs(f)[i]); }))) refuse(out, says + 'the numbers stored with that name do not belong to it.');
    else if (kind === 'projected' && !(out.units === 'm' && near(out.factor, 1))) refuse(out, says + oddUnit(out.units, out.factor));
    else sameDatum(out, out.datum, says);
    if (out.oriented) refuse(out, 'The .gi file ' + (named ? 'names the system "' + out.name + '"' : 'gives the number EPSG ' + plain) + ', but it also holds an orientation for this grid, such as a shifted, rotated or vertical plane. We cannot read that part, so the numbers here may not be map coordinates. If you know that the grid lies flat in that system, choose it by hand.');
    if (plain && out.epsg && plain !== out.epsg) refuse(out, says + 'the EPSG number stored beside it is ' + plain + '.');
    return out;
  }
  // Central meridian, scale, false easting and false northing of a zone. The MTM meridians are those of the EPSG list.
  var MTM = [0, -53, -56, -58.5, -61.5, -64.5, -67.5, -70.5, -73.5, -76.5, -79.5, -82.5, -81, -84, -87, -90, -93, -96];
  function belongs(f) { return f.sys.grid === 'T' ? [MTM[f.zone], 0.9999, 304800, 0] : [f.zone * 6 - 183, 0.9996, 5e5, f.sys.half === 'N' ? 0 : 1e7]; }
  function near(a, b) { return Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(b)); }
  function plainXml(s) { return String(s).replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'); }
  // The .grd.xml beside a Geosoft grid, or the .aux.xml that GDAL and QGIS write.
  function fromXml(s) {
    var out = { from: '.xml', name: '', epsg: 0, notes: [] }, tag = /<(?:\w+:)?projection\b([^>]*)>/i.exec(s), m;
    if (tag) {
      var attr = function (text, k) { var q = new RegExp('(?:^|\\s)' + k + '\\s*=\\s*("([^"]*)"|\'([^\']*)\')', 'i').exec(text); return q ? clean(plainXml(q[2] === undefined ? q[3] : q[2]).replace(/^["\s]+|["\s]+$/g, '')) : ''; }, A = function (k) { return attr(tag[1], k); };
      // what stands inside the element, up to its end: <parameters scale= false_east= .../> and <units name= unit_scale= />
      var inner = /\/\s*$/.test(tag[1]) ? '' : s.substr(tag.index + tag[0].length, 20000).split(/<\/(?:\w+:)?projection\s*>/i)[0], sub = function (name) { var q = new RegExp('<(?:\\w+:)?' + name + '\\b([^>]*)>', 'i').exec(inner); return function (k) { return q ? attr(q[1], k) : ''; }; }, P = sub('parameters'), U = sub('units'), off = function (v, want) { return v !== '' && !near(+v, want); };
      out.name = A('name'); var code = Math.max(0, +A('wellknown_epsg') || 0), own = codeOf(out.name);
      if (code && !check(code)) return refuse(out, 'The .xml file gives EPSG ' + code + ', which is not a map projection or a longitude and latitude system in our list.');
      if (code && own && own !== code) return refuse(out, 'The .xml file contradicts itself: it names "' + out.name + '", which is EPSG ' + own + ', and gives the code EPSG ' + code + '.');
      out.epsg = code || own;
      if (out.epsg) {
        var f = find(out.epsg), says = 'The .xml file calls it "' + (out.name || 'EPSG ' + code) + '", but ';
        if (/<(?:\w+:)?(orientation|warp|section)\b/i.test(inner)) refuse(out, says + 'also holds an orientation for this grid, which we cannot read. The numbers here may not be map coordinates.');
        else if (f && (off(P('lat_origin'), 0) || ['lon_origin', 'scale', 'false_east', 'false_north'].some(function (k, i) { return off(P(k), belongs(f)[i]); }))) refuse(out, says + 'the numbers stored with that name do not belong to it.');
        else if (metric(out.epsg) && (U('name') && !/^(m|met(re|er)s?)$/i.test(U('name')) || off(U('unit_scale'), 1))) refuse(out, says + oddUnit(U('name'), U('unit_scale')));
        else sameDatum(out, A('datum'), says);
        return out;
      }
      if (out.name && !NONAME.test(out.name)) return out;
    }
    // GDAL and QGIS can keep a corrected position in the .aux.xml, and for Surfer grids they prefer it to the one in the grid. This page does not, so it says so.
    var w = /<SRS\b[^>]*>([\s\S]*?)<\/SRS>/i.exec(s) || /<(?:\w+:)?CharacterString\b[^>]*>\s*((?:PROJCS|GEOGCS|PROJCRS|GEOGCRS)[\s\S]*?)<\/(?:\w+:)?CharacterString>/i.exec(s), moved = /<GeoTransform>/i.test(s) ? ['The .xml file also gives this grid another position, and QGIS may use that one. This page keeps the position in the grid itself. Compare a corner before you use it.'] : [];
    if (w) { m = fromWkt(plainXml(w[1]), '', '.xml file'); m.from = '.xml'; m.notes = m.notes.concat(moved); return m; }
    if (moved.length) { out.notes = moved; return out; }
    throw fail('nocrs', 'This .xml file names no coordinate system. Choose it by hand.');
  }
  var ESRI = { NAD_1927: 'NAD27', NAD_1983: 'NAD83', NAD_1983_CSRS: 'NAD83(CSRS)', NAD_1983_2011: 'NAD83(2011)', WGS_1984: 'WGS 84', WGS_1972: 'WGS 72', ETRS_1989: 'ETRS89', ED_1950: 'ED50', GDA_1994: 'GDA94', GDA2020: 'GDA2020', AGD_1966: 'AGD66', AGD_1984: 'AGD84', SIRGAS_2000: 'SIRGAS 2000', GCS_North_American_1927: 'NAD27', GCS_North_American_1983: 'NAD83', GCS_WGS_1984: 'WGS 84', GCS_GDA_1994: 'GDA94', GCS_ETRS_1989: 'ETRS89', GCS_North_American_1983_CSRS: 'NAD83(CSRS)', GCS_European_1950: 'ED50', GCS_Australian_1966: 'AGD66', GCS_Australian_1984: 'AGD84', GCS_South_American_1969: 'SAD69', GCS_Provisional_S_American_1956: 'PSAD56', GCS_SIRGAS_2000: 'SIRGAS 2000', GCS_WGS_1972: 'WGS 72', GCS_GDA_2020: 'GDA2020', PSAD_1956: 'PSAD56', SAD_1969: 'SAD69' };
  // Well-known text, as in a .prj file. The EPSG code of the whole system counts, not the codes of its parts. unit: the unit of the coordinates in the grid, when
  // it is known and is not the metre. what: how the remarks call the file.
  function fromWkt(s, unit, what) {
    s = String(s); what = 'The ' + (what || '.prj file'); var m = /\b(PROJCS|PROJCRS|PROJECTEDCRS)\s*[[(]\s*"((?:[^"]|"")*)"/i.exec(s) || /\b(GEOGCS|GEOGCRS|GEOGRAPHICCRS|GEODCRS)\s*[[(]\s*"((?:[^"]|"")*)"/i.exec(s), out = { from: '.prj', name: '', epsg: 0, notes: [] };
    if (!m) {
      // The old style of ArcInfo, one word and its value on a line. It is shown and not translated, because it leaves things open, such as north or south.
      var old = /(^|\n)\s*Projection[ \t]+\w/i.test(s) ? s.split(/\r\n|\r|\n/).map(function (l) { return clean(l).replace(/\s+/g, ' '); }).filter(function (l) { return /^(projection|zone|fipszone|datum|spheroid|units|xshift|yshift) \S/i.test(l); }).slice(0, 8) : [];
      if (!old.length) throw fail('nocrs', 'This file names no coordinate system. Choose it by hand.');
      return refuse(out, what + ' is in the old style of ArcInfo. It says: ' + old.join(', ').slice(0, 200) + '. Choose that system by hand.');
    }
    out.name = clean(m[2]);
    for (var i = m.index + m[0].length, deep = 1, quoted = false; i < s.length && deep > 0; i++) {
      var c = s[i]; if (c === '"') quoted = !quoted; if (quoted) continue;
      if (c === ']' || c === ')') deep--;
      if (c === '[' || c === '(') { var a = deep === 1 && /\b(AUTHORITY|ID)\s*$/i.test(s.slice(Math.max(0, i - 12), i)) && /^[[(]\s*"EPSG"\s*,\s*"?(\d+)"?/i.exec(s.slice(i, i + 40)); if (a) out.epsg = +a[1]; deep++; }
    }
    if (out.epsg && !check(out.epsg)) return refuse(out, what + ' gives EPSG ' + out.epsg + ', which is not in our list.');
    // ESRI writes the same names with underscores and without a code
    var e = /^(.+?)_(?:(UTM|MGA|AMG)_Zone|(MTM))_(\d+)([NS]?)$/i.exec(out.name);
    if (!out.epsg) out.epsg = codeOf(out.name) || (e ? codeOf((ESRI[e[1]] || e[1].replace(/_/g, ' ')) + ' / ' + (e[2] || e[3]).toUpperCase() + ' zone ' + e[4] + e[5].toUpperCase()) : ESRI[out.name] ? codeOf(ESRI[out.name]) : 0);
    if (!out.epsg && !out.name) return refuse(out, what + ' describes a coordinate system without naming it. If you know its EPSG code, type it in.');
    var f = find(out.epsg), val = function (k) { var q = new RegExp('PARAMETER\\s*[[(]\\s*"(' + k + ')"\\s*,\\s*([-+\\d.eE]+)', 'i').exec(s); return q ? +q[2] : NaN; }, geo = /\b(GEOGCS|BASEGEOGCRS|BASEGEODCRS)\s*[[(]\s*"([^"]*)"/i.exec(s), da = /\bDATUM\s*[[(]\s*"D_North_American_(1927|1983)"/i.exec(s);
    // The last unit inside this system is the one of its coordinates. A height system beside it has its own
    var units = s.slice(m.index, i).match(/\b(LENGTH)?UNIT\s*[[(]\s*"[^"]*"\s*,\s*[-+\d.eE]+/gi), last = units && /"([^"]*)"\s*,\s*(.+)$/.exec(units[units.length - 1]);
    if (metric(out.epsg) && check(out.epsg) === 'projected' && last && Math.abs(last[2] - 1) > 1e-9) return refuse(out, what + ' calls it "' + (out.name || 'EPSG ' + out.epsg) + '", but its unit is "' + clean(last[1]) + '".');
    if (f && ['central_meridian|longitude of natural origin', 'scale_factor|scale factor at natural origin', 'false[_ ]easting', 'false[_ ]northing'].some(function (k, i) { var v = val(k); return v === v && !near(v, belongs(f)[i]); })) return refuse(out, what + ' calls it "' + out.name + '", but the numbers stored with that name do not belong to it.');
    var part = geo ? ESRI[geo[2]] || (codeOf(geo[2]) ? geo[2] : '') : '';
    if (f && (part && part !== f.sys.datum || da && f.sys.datum !== (da[1] === '1927' ? 'NAD27' : 'NAD83') && /^NAD(27|83)$/.test(f.sys.datum))) return refuse(out, what + ' calls it "' + out.name + '", but names another datum.');
    if (unit && metric(out.epsg)) refuse(out, what + ' names "' + (out.name || 'EPSG ' + out.epsg) + '", which counts in metres, but its coordinates are in "' + unit + '".');
    return out;
  }

  /* ---------- a made-up grid, so that the page has something to show ---------- */
  // Buried magnetic bodies (dipoles in a steep field), a thin dyke and a gentle slope. No survey, no real place.
  function example() {
    var nx = 180, ny = 130, d = 25, z = new Float32Array(nx * ny), inc = 74 * Math.PI / 180, dec = -12 * Math.PI / 180, f = [Math.cos(inc) * Math.sin(dec), Math.cos(inc) * Math.cos(dec), Math.sin(inc)];
    var bodies = [[900, 2250, 210, 620], [1450, 1050, 150, 340], [2050, 1900, 320, 900], [2900, 850, 260, -380], [3350, 2350, 180, 300], [3700, 1500, 420, 520]];
    for (var r = 0, k = 0; r < ny; r++) for (var c = 0; c < nx; c++, k++) {
      var x = c * d, y = r * d, v = 56420 + x * 0.045 - y * 0.03 + 18 * Math.sin(x / 640 + y / 910);
      bodies.forEach(function (b) { var X = x - b[0], Y = y - b[1], h = b[2], R = Math.sqrt(X * X + Y * Y + h * h), dot = f[0] * X + f[1] * Y - f[2] * h; v += b[3] * h * h * h / 2 * (3 * dot * dot / Math.pow(R, 5) - 1 / Math.pow(R, 3)); });
      var off = (x - 2350) * 0.94 - (y - 600) * 0.34; v += 170 / (1 + Math.pow(off / 70, 2)) * (0.75 + 0.25 * Math.sin(y / 300));
      z[k] = x + 1.15 * y > 6450 + 60 * Math.sin(y / 120) ? NaN : Math.round(v * 100) / 100;
    }
    return done({ kind: 'example', nx: nx, ny: ny, x0: 10000, y0: 20000, dx: d, dy: d, rot: 0, z: z, title: 'Made-up example', numbers: '4-byte floating point', notes: [], unit: 'nT' });
  }

  var api = { identify: identify, read: read, stats: stats, thin: thin, place: place, locate: locate, extent: extent, square: square, tiff: tiff, asc: asc, xyz: xyz, short: short, emptyValue: emptyValue, example: example, puff: puff, lzrw: lzrw,
    crs: { check: check, nameOf: nameOf, codeOf: codeOf, zone: zone, find: find, where: where, doubt: doubt, systems: SYSTEMS, words: WORD, fromGi: fromGi, fromXml: fromXml, fromWkt: fromWkt } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.GridFiles = api;
})(typeof window !== 'undefined' ? window : globalThis);
