/* GeoMind AI: small site behaviours. No dependencies. */
(function () {
  'use strict';

  // Mobile menu
  var toggle = document.querySelector('.nav-toggle');
  var nav = document.getElementById('site-nav');
  if (toggle && nav) {
    var setOpen = function (open) {
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      nav.classList.toggle('is-open', open);
      document.body.classList.toggle('nav-open', open);
    };
    toggle.addEventListener('click', function () {
      setOpen(toggle.getAttribute('aria-expanded') !== 'true');
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') setOpen(false);
    });
    window.addEventListener('resize', function () {
      if (window.innerWidth > 980) setOpen(false);
    });
  }

  // On a touch screen, say "tap" where the page says "click".
  if (window.matchMedia('(hover: none) and (pointer: coarse)').matches) {
    document.querySelectorAll('[data-tap]').forEach(function (el) {
      el.innerHTML = el.innerHTML.replace(/\bClick\b/g, 'Tap').replace(/\bclick\b/g, 'tap');
    });
  }

  // Hero video: only on wide screens, when motion is welcome and data saving is off.
  var video = document.querySelector('video[data-src]');
  if (video) {
    var conn = navigator.connection || {};
    var ok = window.matchMedia('(min-width: 760px)').matches &&
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches &&
      !conn.saveData;
    if (ok) {
      video.addEventListener('canplay', function () { video.classList.add('is-ready'); }, { once: true });
      video.src = video.getAttribute('data-src');
      var p = video.play();
      if (p && p.catch) p.catch(function () { /* autoplay refused: the still background stays */ });
    }
  }

  // Reveal on scroll
  var items = document.querySelectorAll('.reveal');
  var showAll = function () { items.forEach(function (el) { el.classList.add('is-in'); }); };
  if (!('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    showAll();
  } else {
    var heard = false;
    var io = new IntersectionObserver(function (entries) {
      heard = true;
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-in');
          io.unobserve(entry.target);
        }
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    items.forEach(function (el) { io.observe(el); });
    // Safety net. An observer always reports once, straight after it starts. If it has said
    // nothing after two seconds (a page opened in a background tab, a tool that never paints),
    // show everything; a page must never stay blank because an effect did not run.
    setTimeout(function () { if (!heard) showAll(); }, 2000);
  }
  window.addEventListener('beforeprint', showAll);

  // Contact form: pre-select the service named in the link (?service=health-check)
  var select = document.getElementById('service');
  if (select) {
    var wanted = new URLSearchParams(window.location.search).get('service');
    if (wanted) {
      Array.prototype.forEach.call(select.options, function (opt) {
        if (opt.getAttribute('data-key') === wanted) select.value = opt.value;
      });
    }
  }
})();
