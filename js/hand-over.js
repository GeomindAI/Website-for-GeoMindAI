/* Hands a file from one tool page of this site to another, inside the visitor's own browser. It is kept only until the next page has taken it. GeoMind AI, 2026. */
(function (root) {
  'use strict';
  function box(work) {
    return new Promise(function (ok, no) {
      var r = root.indexedDB.open('geomind-hand-over', 1); r.onupgradeneeded = function () { r.result.createObjectStore('files'); }; r.onerror = no;
      r.onsuccess = function () { var t = r.result.transaction('files', 'readwrite'), q = work(t.objectStore('files')); t.oncomplete = function () { r.result.close(); ok(q.result); }; t.onerror = t.onabort = no; };
    });
  }
  // give(files, address): keeps the files and goes to the tool. Without that storage the tool simply opens empty.
  function give(files, to) { var go = function (mark) { root.location.href = to + mark; }; try { return box(function (s) { return s.put({ files: files, at: Date.now() }, 'now'); }).then(function () { go('#given'); }, function () { go(''); }); } catch (e) { go(''); } }
  function taken() {
    if (root.location.hash !== '#given') return; root.history.replaceState(null, '', root.location.pathname + root.location.search);
    box(function (s) { var q = s.get('now'); q.onsuccess = function () { s.clear(); }; return q; }).then(function (v) {
      var i = document.querySelector('main input[type=file]:not([webkitdirectory]):not([accept^=image])'); if (!v || !i || Date.now() - v.at > 6e5) return;
      var d = new DataTransfer(); v.files.forEach(function (f) { d.items.add(f); }); i.files = d.files; i.dispatchEvent(new Event('change', { bubbles: true })); (i.closest('.calc') || i).scrollIntoView({ block: 'start' });
    }).catch(function () { });
  }
  root.HandOver = { give: give }; if (document.readyState === 'complete') taken(); else root.addEventListener('load', taken);
})(window);
