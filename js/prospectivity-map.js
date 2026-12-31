/*!
 * GeoMind AI - Quebec prospectivity demo: the map and the click analysis.
 *
 * Needs Leaflet 1.9 (window.L) and js/prospectivity-data.js (window.GeoMindGrid).
 * Everything shown comes from static files under /assets/MPM/: there is no
 * database and nothing about the visitor is sent anywhere.
 *
 *   overlays/{au,ag,cu,co,ni}.webp   the rank of every cell, one picture per metal
 *   overlays/{metal}-{512,1024}.webp smaller copies for the zoomed-out map
 *   overlays/geology.webp            bedrock geology, fetched only when ticked
 *   overlays/faults.txt              fault traces as lines, fetched only when ticked
 *   grid/b{bx}_{by}.bin              the numbers behind a click (see prospectivity-data.js)
 */
(function () {
  'use strict';

  var mapEl = document.getElementById('prospectivity-map');
  if (!mapEl) { return; }

  var hintEl = document.getElementById('demo-hint');
  var busyEl = document.getElementById('demo-busy');
  var resultEl = document.getElementById('result');
  var placesEl = document.getElementById('demo-places');

  function showMapError(text) {
    while (mapEl.firstChild) { mapEl.removeChild(mapEl.firstChild); }
    var p = document.createElement('p');
    p.className = 'demo__error';
    p.textContent = text;
    mapEl.appendChild(p);
    if (hintEl) { hintEl.hidden = true; }
  }

  var L = window.L;
  var grid = window.GeoMindGrid;
  if (!L || !grid) {
    showMapError('The map could not be loaded. Check your connection and reload the page.');
    return;
  }

  var OVERLAYS = '/assets/MPM/overlays/';
  var SIZE_KM = 10;                       // side of the square a click analyses
  var CLOSE_ZOOM = 10;                    // where a click or a shortcut zooms to: a cell is about 10 px
  var METALS = {
    AU: { name: 'Gold', file: 'au' },
    AG: { name: 'Silver', file: 'ag' },
    CU: { name: 'Copper', file: 'cu' },
    CO: { name: 'Cobalt', file: 'co' },
    NI: { name: 'Nickel', file: 'ni' }
  };
  // Well-known mining camps, as shortcuts. The numbers shown are whatever the model says there.
  var PLACES = [
    { name: 'Val-d\u2019Or', lat: 48.0975, lng: -77.7828 },
    { name: 'Malartic', lat: 48.1330, lng: -78.1330 },
    { name: 'Rouyn-Noranda', lat: 48.2366, lng: -79.0231 },
    { name: 'Chibougamau', lat: 49.9167, lng: -74.3667 },
    { name: 'Raglan', lat: 61.6875, lng: -73.6781 }
  ];

  var meta = grid.meta;
  var order = meta.metals;
  var bounds = L.latLngBounds(meta.overlay.bounds[0], meta.overlay.bounds[1]);
  var reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  var state = { metal: 'AU', last: null, request: 0 };

  // ---------- small helpers ----------
  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) { node.className = className; }
    if (text !== undefined && text !== null) { node.textContent = text; }
    return node;
  }
  function clear(node) { while (node.firstChild) { node.removeChild(node.firstChild); } }
  function each(list, fn) { Array.prototype.forEach.call(list, fn); }
  // The rank of a cell: how many in a hundred cells of the province score lower. Never 100.
  function rank(p) { return String(Math.min(99, Math.floor(p * 100))); }
  function coordinates(lat, lng) {
    return Math.abs(lat).toFixed(3) + '\u00b0 ' + (lat >= 0 ? 'N' : 'S') + ', ' +
      Math.abs(lng).toFixed(3) + '\u00b0 ' + (lng >= 0 ? 'E' : 'W');
  }
  function setBusy(on) { if (busyEl) { busyEl.hidden = !on; } }

  // On a phone or tablet, one finger scrolls the page and two fingers move the map.
  var touch = window.matchMedia('(hover: none) and (pointer: coarse)').matches;

  // ---------- the map ----------
  var map = L.map(mapEl, {
    dragging: !touch,
    zoomSnap: 0.5,
    minZoom: 4,
    maxZoom: 11,
    maxBounds: bounds.pad(0.45),
    maxBoundsViscosity: 0.9,
    scrollWheelZoom: false               // switched on by a click, so the page still scrolls past the map
  });
  map.attributionControl.setPrefix('<a href="https://leafletjs.com" rel="noopener">Leaflet</a>');

  // Order from the bottom: base map, geology, the prediction, faults, then the selected square.
  map.createPane('context').style.zIndex = 320;
  map.createPane('prediction').style.zIndex = 340;
  var faultPane = map.createPane('faults');
  faultPane.style.zIndex = 350;
  faultPane.style.pointerEvents = 'none';

  // Satellite imagery is switched off until SATELLITE_URL is set. Esri's terms ask a public
  // site to register for an ArcGIS plan (the free one covers a demo like this), use the
  // keyed tile address from Esri's documentation, and show "Powered by Esri". When you set
  // it, also add Esri to the outside services listed in _src/pages/privacy.html.
  var SATELLITE_URL = '';

  var baseLayers = {
    map: L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      className: 'tiles-muted',
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" rel="noopener">OpenStreetMap</a> contributors'
    })
  };
  if (SATELLITE_URL) {
    baseLayers.satellite = L.tileLayer(SATELLITE_URL, {
      maxZoom: 19,
      attribution: 'Powered by <a href="https://www.esri.com" rel="noopener">Esri</a>. Imagery: Esri, Maxar, Earthstar Geographics'
    });
    var baseBox = document.getElementById('base-buttons');
    if (baseBox) { baseBox.hidden = false; }
  }
  var base = baseLayers.map.addTo(map);

  map.fitBounds(bounds, { padding: [8, 8] });

  // The full picture has about one pixel per grid cell. Zoomed out, the browser would
  // average cells away, so smaller copies are used there: each of their pixels holds the
  // highest rank inside it. Pick the smallest copy that is stretched by 20% at most.
  var fullWidth = meta.overlay.width;
  var widths = (meta.overlay.overviews || []).map(function (o) { return o[0]; }).concat([fullWidth])
    .sort(function (a, b) { return a - b; });
  var lngSpan = meta.overlay.bounds[1][1] - meta.overlay.bounds[0][1];
  function shownWidth(zoom) { return lngSpan / 360 * 256 * Math.pow(2, zoom); }    // on screen, CSS px
  function widthFor(zoom) {
    var shown = shownWidth(zoom);
    for (var i = 0; i < widths.length; i++) {
      if (widths[i] * 1.2 >= shown) { return widths[i]; }
    }
    return fullWidth;
  }
  function overlayUrl(code, width) {
    return OVERLAYS + METALS[code].file + (width === fullWidth ? '' : '-' + width) + '.webp';
  }

  var opacityInput = document.getElementById('layer-opacity');
  var shownUrl = overlayUrl(state.metal, widthFor(map.getZoom()));
  var prediction = L.imageOverlay(shownUrl, bounds, {
    pane: 'prediction',
    opacity: opacityInput ? Number(opacityInput.value) / 100 : 0.85,
    className: 'prediction-layer',
    attribution: 'Predictions: GeoMind AI. Geoscience data: SIG\u00c9OM, &copy; Gouvernement du Qu\u00e9bec'
  });
  prediction.on('load', function () { setBusy(false); });
  prediction.on('error', function () {
    setBusy(false);
    if (hintEl) { hintEl.hidden = false; hintEl.textContent = 'The map layer did not load. Check your connection and try again.'; }
  });
  setBusy(true);
  prediction.addTo(map);

  function refreshPrediction() {
    var zoom = map.getZoom();
    var width = widthFor(zoom);
    var url = overlayUrl(state.metal, width);
    if (url !== shownUrl) {
      shownUrl = url;
      setBusy(true);
      prediction.setUrl(url);
    }
    // Zoomed in on the full picture, show the 1 km cells as crisp squares.
    var img = prediction.getElement();
    if (img) {
      L.DomUtil[width === fullWidth && shownWidth(zoom) >= 1.9 * fullWidth ? 'addClass' : 'removeClass'](img, 'is-crisp');
    }
  }
  map.on('zoomend', refreshPrediction);
  refreshPrediction();

  // "Whole province" button under the zoom buttons
  var HomeControl = L.Control.extend({
    options: { position: 'topleft' },
    onAdd: function () {
      var bar = L.DomUtil.create('div', 'leaflet-bar');
      var link = L.DomUtil.create('a', 'demo__home', bar);
      link.href = '#demo';
      link.title = 'Show the whole province';
      link.setAttribute('role', 'button');
      link.setAttribute('aria-label', 'Show the whole province');
      link.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>';
      L.DomEvent.disableClickPropagation(bar);
      L.DomEvent.on(link, 'click', function (event) {
        L.DomEvent.preventDefault(event);
        map.fitBounds(bounds, { padding: [8, 8], animate: !reduceMotion });
      });
      return bar;
    }
  });
  map.addControl(new HomeControl());

  // ---------- the selected square ----------
  var selection = L.layerGroup().addTo(map);

  function drawSelection(corners) {
    selection.clearLayers();
    // A dark casing under a light line, so the square reads on the map and on satellite.
    L.polygon(corners, { color: '#0b1012', weight: 5, opacity: 0.8, fill: false, interactive: false }).addTo(selection);
    L.polygon(corners, { color: '#f4dea5', weight: 2, opacity: 1, fillColor: '#f4dea5', fillOpacity: 0.06, interactive: false }).addTo(selection);
  }

  // ---------- the result panel ----------
  function showMessage(text) {
    clear(resultEl);
    resultEl.appendChild(el('h3', '', 'This area'));
    if (touch) { text = text.replace('Click', 'Tap').replace('click', 'tap'); }
    resultEl.appendChild(el('p', 'result__empty', text));
  }

  function leadSentence(result) {
    var m = result.metals[state.metal];
    var name = METALS[state.metal].name;
    var text;
    if (m.flagged === 0) {
      text = name + ': none of the ' + result.cells + ' cells here is in the best 10% of Quebec.';
    } else {
      text = name + ': ' + m.flagged + ' of ' + result.cells + ' cells are in the best 10% of Quebec';
      text += m.both > 0 ? ', ' + m.both + ' of them in the best 2%.' : '.';
    }
    return text + ' The best cell scores ' + rank(m.maxProb) + ' out of 100.';
  }

  function renderResult() {
    var last = state.last;
    if (!last || !resultEl) { return; }
    var result = last.result;

    clear(resultEl);
    resultEl.appendChild(el('h3', '', 'This area'));
    var head = el('div', 'result__head');
    head.appendChild(el('b', '', result.sizeKm + ' \u00d7 ' + result.sizeKm + ' km'));
    head.appendChild(el('span', '', coordinates(last.lat, last.lng)));
    resultEl.appendChild(head);

    if (result.cells === 0) {
      resultEl.appendChild(el('p', 'result__empty',
        'The model has no predictions here. Blank areas are outside its coverage; they are not areas of low potential.'));
      return;
    }

    resultEl.appendChild(el('p', 'result__lead', leadSentence(result)));

    // If another metal ranks higher here, offer to show it.
    var strongest = order.reduce(function (best, code) {
      var a = result.metals[code], b = result.metals[best];
      return (a.flagged - b.flagged || a.both - b.both || a.meanProb - b.meanProb) > 0 ? code : best;
    }, state.metal);
    if (strongest !== state.metal && result.metals[strongest].flagged >= 10) {
      var more = el('p', 'result__more', 'Strongest here: ' + METALS[strongest].name.toLowerCase() +
        ', ' + result.metals[strongest].flagged + ' cells in the best 10%. ');
      var show = el('button', '', 'Show ' + METALS[strongest].name.toLowerCase());
      show.type = 'button';
      show.addEventListener('click', function () { setMetal(strongest); });
      more.appendChild(show);
      resultEl.appendChild(more);
    }

    var table = el('table');
    var headRow = el('tr');
    ['Metal', 'Best 10%', 'Best 2%', 'Top score', 'Average'].forEach(function (label) {
      var th = el('th', '', label);
      th.scope = 'col';
      headRow.appendChild(th);
    });
    var thead = el('thead');
    thead.appendChild(headRow);
    table.appendChild(thead);

    var tbody = el('tbody');
    order.forEach(function (code) {
      var m = result.metals[code];
      var row = el('tr', code === state.metal ? 'is-current' : '');
      var name = el('th', '', METALS[code].name);
      name.scope = 'row';
      row.appendChild(name);
      row.appendChild(el('td', m.flagged ? 'is-hot' : 'is-zero', String(m.flagged)));
      row.appendChild(el('td', m.both ? 'is-hot' : 'is-zero', String(m.both)));
      row.appendChild(el('td', '', rank(m.maxProb)));
      row.appendChild(el('td', '', rank(m.meanProb)));
      tbody.appendChild(row);
    });
    table.appendChild(tbody);
    resultEl.appendChild(table);

    var note = result.cells < result.totalCells
      ? 'Only ' + result.cells + ' of the ' + result.totalCells + ' cells here have predictions; the rest are outside the model\u2019s coverage.'
      : 'Counts are 1 km cells out of the ' + result.cells + ' in this square.';
    resultEl.appendChild(el('p', 'result__note', note + ' A score of 90 means the cell ranks above 90% of Quebec for that metal.'));
  }

  function analyse(lat, lng) {
    var request = ++state.request;
    if (hintEl) { hintEl.hidden = true; }

    if (!bounds.contains([lat, lng])) {
      selection.clearLayers();
      state.last = null;
      showMessage('That point is outside the area the model covers. Click a coloured part of the map.');
      return;
    }

    grid.query(lat, lng, SIZE_KM).then(function (result) {
      if (request !== state.request) { return; }        // a newer click has taken over
      state.last = { result: result, lat: lat, lng: lng };
      drawSelection(result.corners);
      renderResult();
      if (map.getZoom() < 8) {
        var centre = L.latLngBounds(result.corners).getCenter();
        if (reduceMotion) { map.setView(centre, CLOSE_ZOOM); } else { map.flyTo(centre, CLOSE_ZOOM, { duration: 0.9 }); }
      }
    }).catch(function () {
      if (request !== state.request) { return; }
      showMessage('The numbers for this area did not load. Check your connection and click again.');
    });
  }

  map.on('click', function (event) {
    map.scrollWheelZoom.enable();
    analyse(event.latlng.lat, event.latlng.lng);
  });
  mapEl.addEventListener('mouseleave', function () { map.scrollWheelZoom.disable(); });
  // Keyboard: move the map with the arrow keys, then press Enter to analyse its centre.
  mapEl.addEventListener('keydown', function (event) {
    if (event.key === 'Enter' && event.target === mapEl) {
      var centre = map.getCenter();
      analyse(centre.lat, centre.lng);
    }
  });

  // ---------- controls ----------
  var metalButtons = document.querySelectorAll('#metal-buttons button[data-metal]');
  function setMetal(code) {
    if (!METALS[code] || code === state.metal) { return; }
    state.metal = code;
    each(metalButtons, function (button) {
      button.setAttribute('aria-pressed', String(button.getAttribute('data-metal') === code));
    });
    refreshPrediction();
    mapEl.setAttribute('aria-label', 'Map of Quebec showing how the model ranks the ground for ' + METALS[code].name.toLowerCase());
    renderResult();
  }
  each(metalButtons, function (button) {
    button.addEventListener('click', function () { setMetal(button.getAttribute('data-metal')); });
  });

  var baseButtons = document.querySelectorAll('#base-buttons button[data-base]');
  each(baseButtons, function (button) {
    button.addEventListener('click', function () {
      var next = baseLayers[button.getAttribute('data-base')];
      if (!next || next === base) { return; }
      map.removeLayer(base);
      base = next.addTo(map);
      each(baseButtons, function (other) { other.setAttribute('aria-pressed', String(other === button)); });
      styleFaults();
    });
  });

  var contextLayers = {};
  function bindContext(inputId, file, options) {
    var input = document.getElementById(inputId);
    if (!input) { return; }
    function apply() {
      if (input.checked) {
        if (!contextLayers[file]) {
          options.pane = 'context';
          contextLayers[file] = L.imageOverlay(OVERLAYS + file + '.webp', bounds, options);
          contextLayers[file].on('load', function () { setBusy(false); });
          contextLayers[file].on('error', function () { setBusy(false); });
          setBusy(true);
        }
        contextLayers[file].addTo(map);
      } else if (contextLayers[file]) {
        map.removeLayer(contextLayers[file]);
      }
    }
    input.addEventListener('change', apply);
    apply();                               // a reloaded page can come back with the box ticked
  }
  bindContext('layer-geology', 'geology', { opacity: 0.7 });

  // Faults are drawn as lines, so they stay sharp at every zoom. One text file,
  // a fault per row: "lng,lat lng,lat ...". All of them go into a single layer.
  var faults = null;
  var faultsLoading = null;
  var faultsInput = document.getElementById('layer-faults');

  function styleFaults() {
    if (!faults) { return; }
    var zoom = map.getZoom();
    faults.setStyle({
      color: base === baseLayers.satellite ? '#f8fafc' : '#14181c',     // light on imagery, dark on the map
      weight: zoom >= 8 ? 1.3 : zoom >= 6 ? 0.9 : 0.6,
      opacity: zoom >= 8 ? 0.85 : 0.7
    });
  }

  function loadFaults() {
    if (!faultsLoading) {
      faultsLoading = fetch(OVERLAYS + 'faults.txt').then(function (response) {
        if (!response.ok) { throw new Error('HTTP ' + response.status); }
        return response.text();
      }).then(function (text) {
        var lines = [];
        text.split('\n').forEach(function (row) {
          if (!row) { return; }
          var points = row.split(' ').map(function (pair) {
            var comma = pair.indexOf(',');
            return [Number(pair.slice(comma + 1)), Number(pair.slice(0, comma))];      // [lat, lng]
          });
          if (points.length > 1) { lines.push(points); }
        });
        faults = L.polyline(lines, {
          renderer: L.canvas({ pane: 'faults', padding: 0.3 }),
          interactive: false,
          smoothFactor: 1.2
        });
        styleFaults();
        return faults;
      });
      faultsLoading.catch(function () { faultsLoading = null; });                      // allow a retry
    }
    return faultsLoading;
  }

  function applyFaults() {
    if (!faultsInput.checked) {
      if (faults) { map.removeLayer(faults); }
      return;
    }
    setBusy(true);
    loadFaults().then(function (layer) {
      setBusy(false);
      if (faultsInput.checked) { layer.addTo(map); }
    }).catch(function () {
      setBusy(false);
      faultsInput.checked = false;
    });
  }
  if (faultsInput) {
    faultsInput.addEventListener('change', applyFaults);
    map.on('zoomend', styleFaults);
    applyFaults();                         // a reloaded page can come back with the box ticked
  }

  if (opacityInput) {
    opacityInput.addEventListener('input', function () {
      prediction.setOpacity(Number(opacityInput.value) / 100);
    });
  }

  // ---------- legend, built from the ramp the overlays were painted with ----------
  (function buildLegend() {
    var bar = document.getElementById('legend-bar');
    var ticks = document.getElementById('legend-ticks');
    var stops = meta.overlay.stops;
    if (!bar || !ticks || !stops || !stops.length) { return; }
    // The best 10% carries the colour, so the stops are spaced evenly and labelled with their rank.
    var parts = stops.map(function (s, i) {
      return 'rgba(' + s[1] + ',' + s[2] + ',' + s[3] + ',' + (s[4] / 255).toFixed(3) + ') ' + (100 * i / (stops.length - 1)).toFixed(1) + '%';
    });
    // The light colour underneath stands in for the base map the layer sits on.
    bar.style.background = 'linear-gradient(90deg, ' + parts.join(', ') + '), #e4e9ea';
    clear(ticks);
    stops.forEach(function (s) { ticks.appendChild(el('span', '', String(Math.round(100 * s[0])))); });
  })();

  // ---------- shortcuts to well-known camps ----------
  if (placesEl) {
    PLACES.forEach(function (place) {
      var button = el('button', '', place.name);
      button.type = 'button';
      button.addEventListener('click', function () {
        if (reduceMotion) { map.setView([place.lat, place.lng], CLOSE_ZOOM); } else { map.flyTo([place.lat, place.lng], CLOSE_ZOOM, { duration: 1.1 }); }
        analyse(place.lat, place.lng);
      });
      placesEl.appendChild(button);
    });
    placesEl.hidden = false;
  }
})();
