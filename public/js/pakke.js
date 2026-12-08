'use strict';
// Pakkesiden (/opsaetninger/<adresse>) og produktsiden (/pynt/<adresse>): små forbedringer oven på sider, der virker uden.
//   – Datoerne skrives ud ved felterne (»lørdag den 8. maj 2027«), og »Sidste dag« kan ikke vælges før »Første dag«.
//   – Pakkesiden: summen, depositum, »Du har pynt til 10 borde« og listen »Det kræver et tilbud« følger kundens valg.
//     Den nye sum (og antallet af borde) læses op i en høflig live-region, når kunden holder op med at vælge.
//   – Pakkesiden: de låste valg af opsætning og nedtagning kan nås med tastaturet, men fluebenet kan ikke fjernes.
//   – Valg, der er truffet længere nede på siden, overlever, når »Se pris og ledighed« henter siden igen.
// Tallene, serveren har skrevet i siden, er rigtige fra start – scriptet regner kun om, når kunden vælger om.
(function () {
  var all = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var one = function (sel, root) { return (root || document).querySelector(sel); };
  // Samme skrivemåde som kr() og plural() i src/format.js.
  var kr = function (n) { return Math.round(n).toLocaleString('da-DK', { maximumFractionDigits: 0 }) + ' kr.'; };
  var tables = function (n) { return n + ' ' + (n === 1 ? 'bord' : 'borde'); };
  var isDate = function (v) { return /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(new Date(v + 'T00:00:00Z').getTime()); };
  var dateFormat = new Intl.DateTimeFormat('da-DK', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

  var dateForm = one('[data-pk-dates]');
  var fra = dateForm && one('#fra', dateForm);
  var til = dateForm && one('#til', dateForm);
  var orderForm = one('[data-pk-form]');
  var qty = one('[data-pv-qty]');

  // ---------- Valg, der overlever datotjekket ----------
  // »Se pris og ledighed« henter siden igen. Det, kunden har valgt i den anden formular (tilvalg, levering, opsætning),
  // gemmes i fanebladet lige inden og sættes tilbage bagefter. Det bruges kun én gang og kun på den samme side.
  var KEEP_KEY = 'pakke-valg';
  var KEEP_MS = 2 * 60 * 1000;
  var fields = function () { return orderForm ? all('select, input[type="checkbox"], input[type="radio"]', orderForm) : []; };
  function keepChoices() {
    if (!orderForm) return;
    var values = {};
    fields().forEach(function (el) {
      if (!el.id || el.disabled || el.getAttribute('aria-disabled') === 'true') return;
      values[el.id] = el.tagName === 'SELECT' ? el.value : el.checked;
    });
    try {
      window.sessionStorage.setItem(KEEP_KEY, JSON.stringify({ path: window.location.pathname, at: Date.now(), values: values }));
    } catch (e) { /* uden lager i fanebladet begynder valgene bare forfra */ }
  }
  function restoreChoices() {
    var kept = null;
    try {
      kept = JSON.parse(window.sessionStorage.getItem(KEEP_KEY) || 'null');
      window.sessionStorage.removeItem(KEEP_KEY);
    } catch (e) { return; }
    if (!orderForm || !kept || kept.path !== window.location.pathname || !(Date.now() - kept.at < KEEP_MS) || !kept.values) return;
    fields().forEach(function (el) {
      if (!el.id || el.disabled || el.getAttribute('aria-disabled') === 'true' || !Object.prototype.hasOwnProperty.call(kept.values, el.id)) return;
      var value = kept.values[el.id];
      if (el.tagName === 'SELECT') {
        if (all('option', el).some(function (o) { return o.value === String(value); })) el.value = String(value);
      } else {
        el.checked = value === true;
      }
    });
  }

  // ---------- Datoer ----------
  // Formularen sendes med knappen – aldrig af sig selv, så den ikke sendes, mens man blader i datoen med tastaturet.
  if (dateForm && fra && til) {
    var result = one('[data-pk-date-result]');
    var stale = one('[data-pk-stale]');
    var qtyAtLoad = qty ? qty.value : '';

    var writeDates = function () {
      all('[data-pk-date-text]', dateForm).forEach(function (el) {
        var input = one('#' + el.getAttribute('data-pk-date-text'), dateForm);
        el.textContent = input && isDate(input.value) ? dateFormat.format(new Date(input.value + 'T00:00:00Z')) : '';
      });
    };
    // Prisen og ledigheden på siden gælder de datoer (og det antal), siden blev hentet med. Vælger kunden om, skjules svaret,
    // og en linje beder om et nyt tjek – så der aldrig står en pris for en anden periode end den, felterne viser.
    var markStale = function () {
      if (!result || !stale) return;
      var changed = fra.value !== fra.defaultValue || til.value !== til.defaultValue || (qty ? qty.value !== qtyAtLoad : false);
      result.hidden = changed;
      stale.hidden = !changed;
    };
    fra.addEventListener('change', function () {
      if (isDate(fra.value)) til.min = fra.value;
      writeDates();
      markStale();
    });
    til.addEventListener('change', function () { writeDates(); markStale(); });
    if (qty) qty.addEventListener('change', markStale);
    writeDates();

    dateForm.addEventListener('submit', function () {
      keepChoices();
      // Produktsiden: antallet følger med, så prisen og ledigheden gælder det valgte antal.
      if (qty) {
        var field = one('input[name="antal"]', dateForm);
        if (!field) {
          field = document.createElement('input');
          field.type = 'hidden';
          field.name = 'antal';
          dateForm.insertBefore(field, dateForm.firstChild);
        }
        field.value = qty.value;
      }
    });

    // Efter datotjekket hopper siden til #dato. Svaret – eller det første felt med fejl – får fokus, så det bliver læst op.
    // Det sker først, når siden er helt hentet: browseren flytter selv fokus, når den hopper til #dato.
    if (window.location.hash === '#dato') {
      var focusAnswer = function () {
        var invalid = one('[aria-invalid="true"]', dateForm);
        var target = invalid || result;
        if (target) target.focus({ preventScroll: !invalid });
      };
      if (document.readyState === 'complete') window.setTimeout(focusAnswer, 0);
      else window.addEventListener('load', function () { window.setTimeout(focusAnswer, 0); });
    }

    // Datoerne i felterne følger med, når noget føjes til forespørgslen – også hvis kunden ikke har trykket »Se pris og ledighed«.
    // Serveren tjekker dem igen; er de ikke gyldige, vælges perioden i »Min forespørgsel«.
    all('form[action="/forespoergsel/opsaetning"], form[action="/forespoergsel/tilfoej"]').forEach(function (form) {
      form.addEventListener('submit', function () {
        var ok = isDate(fra.value) && isDate(til.value);
        [['start', fra.value], ['end', til.value]].forEach(function (pair) {
          var field = one('input[type="hidden"][name="' + pair[0] + '"]', form);
          if (!ok) {
            if (field) field.parentNode.removeChild(field);
            return;
          }
          if (!field) {
            field = document.createElement('input');
            field.type = 'hidden';
            field.name = pair[0];
            form.appendChild(field);
          }
          field.value = pair[1];
        });
      });
    });
  }

  // ---------- Pakkesiden: tilvalg, service og samlet pris ----------
  if (!orderForm) return;

  var num = function (v) { return v === '' || v == null || isNaN(Number(v)) ? null : Number(v); };
  var base = num(orderForm.getAttribute('data-base')); // null = pakken har »Pris efter aftale«
  var baseFrom = orderForm.getAttribute('data-base-from') === '1';
  var baseDeposit = num(orderForm.getAttribute('data-base-deposit')) || 0;
  var baseTables = num(orderForm.getAttribute('data-tables')) || 0;
  var headSum = one('[data-pk-head-sum]');
  var announcer = one('[data-pk-announce]', orderForm);

  var addons = all('[data-pk-addon]', orderForm).map(function (el) {
    return {
      id: el.getAttribute('data-pk-addon'),
      select: one('[data-pk-count]', el),
      check: one('[data-pk-check]', el),
      step: num(el.getAttribute('data-step')), // merprisen for ét valg; null = »Pris efter aftale«
      from: el.getAttribute('data-from') === '1',
      adds: num(el.getAttribute('data-adds')) || 0,
      deposit: num(el.getAttribute('data-deposit')) || 0,
      unit: num(el.getAttribute('data-unit')) || 1,
      days: el.getAttribute('data-days') || '',
      label: el.getAttribute('data-label') || '',
      amount: one('[data-pk-addon-amount]', el),
      per: one('[data-pk-addon-per]', el),
    };
  });
  var countOf = function (a) {
    if (a.select) return Math.max(0, parseInt(a.select.value, 10) || 0);
    return a.check && a.check.checked ? 1 : 0;
  };
  var show = function (el, on) { if (el) el.hidden = !on; };

  function recalc() {
    var sum = base || 0;
    var anyPriced = base !== null;
    var from = baseFrom;
    var deposit = baseDeposit;
    var covered = baseTables;
    var picked = 0;

    addons.forEach(function (a) {
      var count = countOf(a);
      var row = one('[data-pk-row="' + a.id + '"]', orderForm);
      // Antal-vælgeren: merprisen under den gælder det valgte antal – eller ét valg, når der ikke er valgt noget.
      if (a.select && a.step !== null) {
        var n = count || 1;
        if (a.amount) a.amount.textContent = '+' + kr(n * a.step);
        if (a.per) a.per.textContent = 'for ' + n * a.unit + ' stk.' + (a.days ? ' · op til ' + a.days : '');
      }
      show(row, count > 0);
      show(one('[data-pk-quote="tilvalg-' + a.id + '"]', orderForm), count > 0 && a.step === null);
      if (!count) return;
      picked += 1;
      covered += count * a.adds;
      deposit += count * a.deposit;
      if (a.step !== null) {
        sum += count * a.step;
        anyPriced = true;
        from = from || a.from;
      }
      if (row) {
        var label = one('[data-pk-row-label]', row);
        var price = one('[data-pk-row-price]', row);
        if (label) label.textContent = (a.select ? count + ' × ' : '') + a.label;
        if (price) price.textContent = a.step === null ? 'Pris efter aftale' : kr(count * a.step);
      }
    });

    var total = anyPriced ? (from ? 'fra ' : '') + kr(sum) : 'Pris efter aftale';
    all('[data-pk-total]').forEach(function (el) { el.textContent = total; });
    // »kr.« slutter allerede sætningen; »Pris efter aftale« får sit punktum.
    announce('Leje i alt med dine valg: ' + total + (/\.$/.test(total) ? '' : '.') + (one('[data-pk-covered]', orderForm) ? ' Du har pynt til ' + tables(covered) + '.' : ''));
    all('[data-pk-covered]', orderForm).forEach(function (el) { el.textContent = tables(covered); });
    all('[data-pk-deposit]', orderForm).forEach(function (el) { el.textContent = kr(deposit); });
    show(one('[data-pk-deposit-row]', orderForm), deposit > 0);
    if (headSum) show(headSum, headSum.getAttribute('data-always') === '1' || picked > 0);

    // Afhentning, levering, opsætning og nedtagning.
    var chosen = one('[data-pk-fulfilment]:checked', orderForm);
    var how = chosen ? chosen.value : '';
    show(one('[data-pk-pickup]', orderForm), how === 'afhentning');
    show(one('[data-pk-quote="levering"]', orderForm), how === 'levering');
    all('[data-pk-service]', orderForm).forEach(function (box) {
      show(one('[data-pk-quote="' + box.getAttribute('data-pk-service') + '"]', orderForm), box.checked);
    });
    var list = one('[data-pk-quote-list]', orderForm);
    var any = list ? all('li', list).some(function (li) { return !li.hidden; }) : false;
    show(list, any);
    show(one('[data-pk-quote-empty]', orderForm), !any);
  }

  // Live-regionen: skrives først, når kunden har holdt op med at vælge i et halvt sekund – så der ikke læses op ved hvert tryk
  // på piletasten – og kun når teksten er en anden end sidst. Ved sidens første udregning (og efter Tilbage) siges intet.
  var said = null;
  var timer = 0;
  function announce(text) {
    if (!announcer) return;
    if (said === null) { said = text; return; }
    window.clearTimeout(timer);
    timer = window.setTimeout(function () {
      if (text === said) return;
      said = text;
      announcer.textContent = text;
    }, 500);
  }

  // Låste valg (aria-disabled): fluebenet bliver siddende, uanset om der trykkes med mus, finger eller mellemrumstasten.
  all('input[type="checkbox"][aria-disabled="true"]', orderForm).forEach(function (box) {
    box.checked = true;
    box.addEventListener('click', function (e) { e.preventDefault(); });
  });

  restoreChoices();
  orderForm.addEventListener('change', recalc);
  recalc();
  // Kommer kunden tilbage med browserens Tilbage-knap, kan felterne stå anderledes, end da siden blev skrevet.
  window.addEventListener('pageshow', function () { said = null; recalc(); });
})();
