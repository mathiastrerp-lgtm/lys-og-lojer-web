'use strict';
// »Min forespørgsel«: små forbedringer i trin 1 og 2. Siderne virker også uden dette script –
// så vises alle felter, og priserne opdateres, når formularen sendes.
(function () {
  // Fejloversigten får fokus, så den bliver læst op, og tastaturet starter dér.
  var errorBox = document.querySelector('[data-fq-errors]');
  if (errorBox) errorBox.focus();

  var form = document.querySelector('[data-fq-form]');
  if (!form) return;

  var q = function (sel) { return form.querySelector(sel); };
  var all = function (sel) { return Array.prototype.slice.call(form.querySelectorAll(sel)); };
  var kr = function (n) { return n.toLocaleString('da-DK') + ' kr.'; };
  var isDate = function (v) { return /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(new Date(v + 'T00:00:00Z').getTime()); };
  var dateFormat = new Intl.DateTimeFormat('da-DK', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

  var start = q('#start');
  var end = q('#end');

  // Det, der kun giver mening uden script (fx knappen »Opdater antal og priser«), skjules.
  all('[data-fq-nojs]').forEach(function (el) { el.hidden = true; });

  // Antal ændret: opdater med det samme.
  all('[data-fq-qty]').forEach(function (select) {
    select.addEventListener('change', function () {
      var action = document.createElement('input');
      action.type = 'hidden';
      action.name = 'action';
      action.value = 'update';
      form.appendChild(action);
      form.submit();
    });
  });

  function checked(name) {
    var el = q('input[name="' + name + '"]:checked');
    return el ? el.value : '';
  }

  // Antal dage i perioden – 0, når kunden ikke kender datoen, eller datoerne ikke hænger sammen.
  function days() {
    if (!start || !end || checked('date_mode') === 'senere') return 0;
    if (!isDate(start.value) || !isDate(end.value) || end.value < start.value) return 0;
    return Math.round((new Date(end.value + 'T00:00:00Z') - new Date(start.value + 'T00:00:00Z')) / 86400000) + 1;
  }

  // Datoen skrevet ud ved feltet, fx »lørdag den 8. maj 2027«.
  function writeDates() {
    all('[data-fq-date-text]').forEach(function (el) {
      var input = q('#' + el.getAttribute('data-fq-date-text'));
      el.textContent = input && isDate(input.value) ? dateFormat.format(new Date(input.value + 'T00:00:00Z')) : '';
    });
  }

  // Kun felterne til det valgte svar på »Kender du datoen?« vises.
  function showMode() {
    var mode = checked('date_mode') || 'dato';
    all('[data-fq-mode]').forEach(function (el) { el.hidden = el.getAttribute('data-fq-mode') !== mode; });
  }

  // Adressen vises kun ved levering.
  function showAddress() {
    var address = q('[data-fq-address]');
    if (address) address.hidden = checked('fulfilment') !== 'levering';
  }

  // Priserne for den valgte periode – samme regel som på serveren: ekstra dage koster kun, når varen har en pris og et antal inkluderede dage.
  function showPrices() {
    var n = days();
    var total = 0;
    var open = false; // er der en pris, der afhænger af en periode, vi ikke kender endnu?
    all('[data-fq-line]').forEach(function (li) {
      var price = +li.getAttribute('data-price');
      var incl = +li.getAttribute('data-incl');
      var extra = +li.getAttribute('data-extra');
      var qty = +li.getAttribute('data-qty');
      if (!(price > 0)) return; // »Pris efter aftale«
      var unit = price + (incl > 0 ? Math.max(0, n - incl) * extra : 0);
      var from = !n && incl > 0 && extra > 0;
      if (from) open = true;
      total += unit * qty;
      var unitEl = li.querySelector('[data-fq-unit]');
      var lineEl = li.querySelector('[data-fq-line-price]');
      if (unitEl) unitEl.textContent = (from ? 'fra ' : '') + kr(unit) + ' pr. stk.';
      if (lineEl) lineEl.textContent = (from ? 'fra ' : '') + kr(unit * qty);
    });
    var subtotal = q('[data-fq-subtotal]');
    if (subtotal) subtotal.textContent = (open ? 'fra ' : '') + kr(total);
    var note = q('[data-fq-days-note]');
    if (note) note.textContent = n ? 'for ' + (n === 1 ? '1 dag' : n + ' dage') : open ? note.getAttribute('data-open') : '';
    var count = q('[data-fq-days]');
    if (count) count.textContent = n ? (n === 1 ? '1 dag' : n + ' dage') + ' i alt' : '';
  }

  // Listen »Det kræver et tilbud« følger valgene af levering, opsætning og nedtagning.
  function showQuote() {
    var on = {
      levering: checked('fulfilment') === 'levering',
      opsaetning: !!q('#wants_setup:checked'),
      nedtagning: !!q('#wants_takedown:checked')
    };
    all('[data-fq-quote]').forEach(function (li) { li.hidden = !on[li.getAttribute('data-fq-quote')]; });
    var pickup = q('[data-fq-row="afhentning"]');
    if (pickup) pickup.hidden = checked('fulfilment') !== 'afhentning';
    var list = q('[data-fq-quote-list]');
    var none = q('[data-fq-quote-empty]');
    if (list && none) {
      var any = all('[data-fq-quote-list] > li').some(function (li) { return !li.hidden; });
      list.hidden = !any;
      none.hidden = any;
    }
  }

  function update() {
    if (start && end && isDate(start.value)) end.min = start.value;
    writeDates();
    showMode();
    showAddress();
    showPrices();
    showQuote();
  }

  form.addEventListener('change', function (event) {
    // »Ser optaget ud« gjaldt den gamle periode. Beskeden kommer igen, når siden har tjekket den nye.
    if (event.target === start || event.target === end || event.target.name === 'date_mode') {
      all('[data-fq-busy]').forEach(function (el) { el.hidden = true; });
    }
    update();
  });
  form.addEventListener('input', function (event) {
    if (event.target === start || event.target === end) update();
  });
  update();
})();
