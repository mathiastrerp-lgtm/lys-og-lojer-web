'use strict';
// Fælles opførsel på alle sider. Hver del står for sig selv, så en fejl ét sted ikke stopper resten.
// Siden virker også uden JavaScript: menuen står fremme, galleriet kan rulles, og formularerne sendes som de er.
(function () {
  function del(navn, fn) {
    try { fn(); } catch (err) { if (window.console) console.error('[site.js] ' + navn + ':', err); }
  }
  var roligt = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var kr = function (v) { return v.toLocaleString('da-DK') + ' kr.'; };

  // ---------- Menuen på mobil ----------
  // Knappen »Menu« folder menuen ud og ind (aria-expanded). Escape lukker og sætter fokus tilbage på knappen.
  // Menuen lukker også, når man trykker uden for den eller tabulerer videre ud af den.
  del('menu', function () {
    var toggle = document.querySelector('.menu-toggle');
    var nav = document.getElementById('hovedmenu');
    if (!toggle || !nav) return;
    var erAaben = function () { return toggle.getAttribute('aria-expanded') === 'true'; };
    function saet(aaben) {
      nav.classList.toggle('open', aaben);
      toggle.setAttribute('aria-expanded', aaben ? 'true' : 'false');
    }
    toggle.addEventListener('click', function () { saet(!erAaben()); });
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape' || !erAaben()) return;
      var fokusIMenuen = nav.contains(document.activeElement) || document.activeElement === toggle;
      saet(false);
      if (fokusIMenuen) toggle.focus();
    });
    document.addEventListener('click', function (e) {
      if (erAaben() && !nav.contains(e.target) && !toggle.contains(e.target)) saet(false);
    });
    nav.addEventListener('focusout', function (e) {
      var naeste = e.relatedTarget;
      if (erAaben() && naeste && !nav.contains(naeste) && naeste !== toggle) saet(false);
    });
    // På brede skærme står menuen altid fremme – nulstil, når vinduet bliver bredt.
    if (window.matchMedia) {
      var bred = window.matchMedia('(min-width: 1180px)');
      var nulstil = function () { if (bred.matches) saet(false); };
      if (bred.addEventListener) bred.addEventListener('change', nulstil);
      else if (bred.addListener) bred.addListener(nulstil);
    }
  });

  // ---------- Fejloversigt øverst i en formular ----------
  // Kommer en formular tilbage med fejl, får oversigten fokus: så bliver den læst op, og tastaturet starter ved fejlene.
  // Oversigten har tabindex="-1" og kommer derfor ikke selv med i tabulatorrækkefølgen.
  // Står der et anker i adressen, skal det pege på oversigten selv (kontaktsiden: #fejl) – et anker på noget, der ikke
  // kan få fokus, får browseren til at fjerne fokus igen, når den ruller derhen.
  del('fejloversigt', function () {
    var oversigt = document.querySelector('[data-error-summary]');
    if (oversigt) oversigt.focus();
  });

  // ---------- Billedgalleri: stryg på mobil, miniaturer på større skærme ----------
  del('galleri', function () {
    document.querySelectorAll('[data-gallery]').forEach(function (g) {
      var track = g.querySelector('.gallery-track');
      if (!track) return;
      var thumbs = g.querySelectorAll('.gallery-thumbs button');
      var dots = g.querySelectorAll('.gallery-dots span');
      function mark(i) {
        thumbs.forEach(function (t, k) { t.setAttribute('aria-current', k === i ? 'true' : 'false'); });
        dots.forEach(function (d, k) { d.classList.toggle('on', k === i); });
      }
      thumbs.forEach(function (t, i) {
        t.addEventListener('click', function () {
          track.scrollTo({ left: i * track.clientWidth, behavior: roligt ? 'auto' : 'smooth' });
          mark(i);
        });
      });
      var timer;
      track.addEventListener('scroll', function () {
        clearTimeout(timer);
        timer = setTimeout(function () { mark(Math.round(track.scrollLeft / track.clientWidth)); }, 60);
      }, { passive: true });
    });
  });

  // ---------- Min forespørgsel, trin 1: dage, pris for perioden og adressefelter ----------
  // Hører til formularen med data-period-form, som den ser ud i dag. Mangler felterne, gør delen ingenting.
  del('periode', function () {
    var form = document.querySelector('[data-period-form]');
    if (!form) return;
    var start = form.querySelector('#start');
    var end = form.querySelector('#end');
    if (!start || !end) return;
    var days = form.querySelector('[data-days]');
    var address = form.querySelector('[data-address]');
    function update() {
      if (start.value) {
        end.min = start.value;
        if (end.value && end.value < start.value) end.value = start.value;
      }
      var n = start.value && end.value && end.value >= start.value ? Math.round((new Date(end.value) - new Date(start.value)) / 86400000) + 1 : 0;
      var tekst = n ? (n === 1 ? '1 dag' : n + ' dage') : '';
      if (days) days.textContent = tekst;
      var total = 0;
      form.querySelectorAll('[data-line]').forEach(function (li) {
        var unit = +li.dataset.price + (n ? Math.max(0, n - li.dataset.incl) * li.dataset.extra : 0);
        var line = unit * li.dataset.qty; total += line;
        var el = li.querySelector('[data-line-price]'); if (el) el.textContent = kr(line);
      });
      form.querySelectorAll('[data-subtotal]').forEach(function (el) { el.textContent = kr(total); });
      var note = form.querySelector('[data-days-note]');
      if (note) note.textContent = tekst || 'Prisen afhænger af lejeperioden';
      var lev = form.querySelector('input[name="fulfilment"]:checked');
      if (address) address.hidden = !(lev && lev.value === 'levering');
    }
    form.addEventListener('change', update);
    form.addEventListener('input', update);
    update();
    // Antal ændret: opdater med det samme
    form.querySelectorAll('select[data-qty]').forEach(function (s) {
      s.addEventListener('change', function () {
        var b = document.createElement('input'); b.type = 'hidden'; b.name = 'action'; b.value = 'update'; form.appendChild(b); form.submit();
      });
    });
    form.querySelectorAll('[data-js-hide]').forEach(function (el) { el.hidden = true; });
  });

  // ---------- Pakkeside: samlet pris med tilvalg ----------
  del('tilvalg', function () {
    var setup = document.querySelector('[data-setup-form]');
    if (!setup) return;
    var row = setup.querySelector('[data-addon-row]');
    var addonTotal = setup.querySelector('[data-addon-total]');
    var totalEl = setup.querySelector('[data-total]');
    if (!row || !addonTotal || !totalEl) return;
    var base = +setup.dataset.base;
    var recalc = function () {
      var extra = 0;
      setup.querySelectorAll('input[name="addons"]:checked').forEach(function (c) { extra += +c.dataset.price; });
      row.hidden = extra === 0;
      addonTotal.textContent = kr(extra);
      totalEl.textContent = kr(base + extra);
    };
    setup.addEventListener('change', recalc);
    recalc();
  });

  // ---------- Pakkeside: datovalg ----------
  // Sidste dag kan ikke ligge før første dag. Formularen sendes med knappen – aldrig af sig selv,
  // så den ikke sendes, mens man blader i datoen med tastaturet.
  del('dato', function () {
    var check = document.querySelector('[data-date-check]');
    if (!check) return;
    var fra = check.querySelector('#fra');
    var til = check.querySelector('#til');
    if (!fra || !til) return;
    fra.addEventListener('change', function () { if (fra.value) til.min = fra.value; if (til.value && til.value < fra.value) til.value = ''; });
  });
})();
