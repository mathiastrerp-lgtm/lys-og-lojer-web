'use strict';
(function () {
  // Mobilmenu
  var toggle = document.querySelector('.menu-toggle');
  var nav = document.getElementById('hovedmenu');
  if (toggle && nav) {
    toggle.addEventListener('click', function () {
      var open = nav.classList.toggle('open');
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && nav.classList.contains('open')) { nav.classList.remove('open'); toggle.setAttribute('aria-expanded', 'false'); toggle.focus(); }
    });
  }

  // Billedgalleri: swipe på mobil, miniaturer på større skærme
  document.querySelectorAll('[data-gallery]').forEach(function (g) {
    var track = g.querySelector('.gallery-track');
    var thumbs = g.querySelectorAll('.gallery-thumbs button');
    var dots = g.querySelectorAll('.gallery-dots span');
    function mark(i) {
      thumbs.forEach(function (t, k) { t.setAttribute('aria-current', k === i ? 'true' : 'false'); });
      dots.forEach(function (d, k) { d.classList.toggle('on', k === i); });
    }
    thumbs.forEach(function (t, i) {
      t.addEventListener('click', function () { track.scrollTo({ left: i * track.clientWidth, behavior: 'smooth' }); mark(i); });
    });
    var timer;
    track.addEventListener('scroll', function () {
      clearTimeout(timer);
      timer = setTimeout(function () { mark(Math.round(track.scrollLeft / track.clientWidth)); }, 60);
    }, { passive: true });
  });

  // Lejeperiode og levering
  var form = document.querySelector('[data-period-form]');
  if (form) {
    var start = form.querySelector('#start');
    var end = form.querySelector('#end');
    var days = form.querySelector('[data-days]');
    var address = form.querySelector('[data-address]');
    function update() {
      if (start.value) {
        end.min = start.value;
        if (end.value && end.value < start.value) end.value = start.value;
      }
      if (days) {
        if (start.value && end.value && end.value >= start.value) {
          var n = Math.round((new Date(end.value) - new Date(start.value)) / 86400000) + 1;
          days.textContent = n === 1 ? '1 dag' : n + ' dage';
        } else days.textContent = '';
      }
      // Live pris for lejeperioden
      var n = start.value && end.value && end.value >= start.value ? Math.round((new Date(end.value) - new Date(start.value)) / 86400000) + 1 : 0;
      var fmt = function (v) { return v.toLocaleString('da-DK') + ' kr.'; };
      var total = 0;
      form.querySelectorAll('[data-line]').forEach(function (li) {
        var unit = +li.dataset.price + (n ? Math.max(0, n - li.dataset.incl) * li.dataset.extra : 0);
        var line = unit * li.dataset.qty; total += line;
        var el = li.querySelector('[data-line-price]'); if (el) el.textContent = fmt(line);
      });
      form.querySelectorAll('[data-subtotal]').forEach(function (el) { el.textContent = fmt(total); });
      var note = form.querySelector('[data-days-note]');
      if (note) note.textContent = n ? (n === 1 ? '1 dag' : n + ' dage') : 'Prisen afhænger af lejeperioden';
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
  }

  // Opsætningsside: samlet pris med tilvalg, og datovalg der opdaterer pris og ledighed
  var setup = document.querySelector('[data-setup-form]');
  if (setup) {
    var base = +setup.dataset.base;
    var fmt2 = function (v) { return v.toLocaleString('da-DK') + ' kr.'; };
    var recalc = function () {
      var extra = 0;
      setup.querySelectorAll('input[name="addons"]:checked').forEach(function (c) { extra += +c.dataset.price; });
      setup.querySelector('[data-addon-row]').hidden = extra === 0;
      setup.querySelector('[data-addon-total]').textContent = fmt2(extra);
      setup.querySelector('[data-total]').textContent = fmt2(base + extra);
    };
    setup.addEventListener('change', recalc);
    recalc();
  }
  var check = document.querySelector('[data-date-check]');
  if (check) {
    var fra = check.querySelector('#fra');
    var til = check.querySelector('#til');
    fra.addEventListener('change', function () { if (fra.value) til.min = fra.value; if (til.value && til.value < fra.value) til.value = ''; });
    til.addEventListener('change', function () { if (fra.value && til.value) check.submit(); });
  }
})();
