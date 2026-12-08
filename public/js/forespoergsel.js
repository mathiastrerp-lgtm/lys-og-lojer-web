'use strict';
// »Min forespørgsel«: små forbedringer i trin 1 og 2. Siderne virker også uden dette script –
// så vises alle felter, og priserne opdateres, når formularen sendes.
(function () {
  // Fejloversigten får fokus, så den bliver læst op, og tastaturet starter dér.
  var errorBox = document.querySelector('[data-fq-errors]');
  if (errorBox) errorBox.focus();

  // »Send forespørgsel« kan kun trykkes én gang ad gangen: et ekstra tryk, mens forespørgslen er på vej, gør ingenting.
  // (Serveren genkender også et ekstra tryk på engangsnøglen i formularen – dette er kun for, at knappen viser, at der sker noget.)
  var sendForm = document.querySelector('form[action="/forespoergsel/send"]');
  if (sendForm) {
    var sendButton = sendForm.querySelector('button[type="submit"]');
    var sendText = sendButton ? sendButton.textContent : '';
    var sending = false;
    sendForm.addEventListener('submit', function (event) {
      if (sending) {
        event.preventDefault();
        return;
      }
      sending = true;
      if (sendButton) {
        sendButton.setAttribute('aria-disabled', 'true');
        sendButton.textContent = 'Sender …';
      }
    });
    // Kommer kunden tilbage til siden med browserens Tilbage-knap, skal knappen virke igen.
    window.addEventListener('pageshow', function () {
      sending = false;
      if (sendButton) {
        sendButton.removeAttribute('aria-disabled');
        sendButton.textContent = sendText;
      }
    });
  }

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

  // Antal ændret: priserne på siden regnes om med det samme, og det nye antal gemmes i baggrunden. Siden hentes ikke igen,
  // så fokus bliver i feltet – også når antallet ændres med piletasterne. Kan det ikke gemmes nu, gemmes det ved »Fortsæt«.
  var savedNote = q('[data-fq-saved]');
  var saveTimer = null;
  var saveNo = 0;
  function say(key) {
    if (savedNote) savedNote.textContent = savedNote.getAttribute(key) || '';
  }
  function showCount(count) {
    var link = document.querySelector('.cart-link');
    var badge = link && link.querySelector('.badge');
    if (badge && typeof count === 'number' && count > 0) badge.textContent = String(count);
  }
  // »Ser optaget ud …« ved de linjer, serveren peger på (nøglen er linjens data-key).
  function showBusy(busy) {
    all('[data-fq-line]').forEach(function (li) {
      var el = li.querySelector('[data-fq-busy]');
      var text = busy[li.getAttribute('data-key')] || '';
      if (!el) return;
      el.textContent = text;
      el.hidden = !text;
    });
  }
  function saveQuantities() {
    if (!window.fetch || !window.URLSearchParams || !window.FormData) return;
    var no = ++saveNo;
    var body = new URLSearchParams(new FormData(form));
    body.set('action', 'update');
    // Adressen læses fra attributten: formularens egenskab »action« er her knapperne med name="action", ikke adressen.
    fetch(form.getAttribute('action'), {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Requested-With': 'fetch', Accept: 'application/json' },
      body: body.toString()
    }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    }).then(function (data) {
      if (no !== saveNo) return; // et nyere antal er på vej
      showCount(data && data.count);
      showBusy((data && data.busy) || {});
      say('data-ok');
    }).catch(function () {
      if (no === saveNo) say('data-fail');
    });
  }
  all('[data-fq-qty]').forEach(function (select) {
    select.addEventListener('change', function () {
      var line = select.closest ? select.closest('[data-fq-line]') : null;
      if (line) line.setAttribute('data-qty', select.value);
      say('');
      // Piletasterne giver en ændring pr. tryk: vent et øjeblik, og gem det sidste.
      clearTimeout(saveTimer);
      saveTimer = setTimeout(saveQuantities, 400);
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
    // Uden en periode står der altid, at lejeperioden ikke er fastlagt – som på oversigten og kvitteringen.
    var note = q('[data-fq-days-note]');
    if (note) note.textContent = n ? 'for ' + (n === 1 ? '1 dag' : n + ' dage') : note.getAttribute('data-open');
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
