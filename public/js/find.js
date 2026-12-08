'use strict';
// Listerne /pynt og /opsaetninger (designbeskrivelsens afsnit 6.1). Siderne virker uden JavaScript: filtrene er links,
// og »Sammenlign valgte« er en almindelig GET-formular. Her gøres tre ting lidt nemmere:
//   1. På små skærme ruller filterrækkerne vandret – den valgte chip rulles frem, så valget kan ses, en chip med fokus
//      rulles fri af kanten, og rækken toner ud i den side, hvor der er mere at se.
//   2. »Sammenlign«: linjen med knappen vises først, når der er sat et flueben, knappen tæller de valgte pakker,
//      og der kan højst vælges tre.
//   3. Antallet af resultater læses op efter et filtervalg eller en søgning (også på søgesiden /soeg).
// Hver del står for sig selv, så en fejl ét sted ikke stopper resten. Tekst sættes altid med textContent.
(function () {
  function del(navn, fn) {
    try { fn(); } catch (err) { if (window.console) console.error('[find.js] ' + navn + ':', err); }
  }

  // ---------- Filterrækker: rul den valgte chip frem, og hold chippen med fokus fri af kanterne ----------
  del('filterrækker', function () {
    var KANT = 48; // bredden af toningen i rækkens sider
    document.querySelectorAll('[data-chip-row]').forEach(function (row) {
      // Rækken toner ud i venstre side, når den er rullet, og i højre side, så længe der er mere at se (find.css).
      function kanter() {
        var max = row.scrollWidth - row.clientWidth;
        row.classList.toggle('is-scrolled', max > 1 && row.scrollLeft > 1);
        row.classList.toggle('is-end', max > 1 && row.scrollLeft >= max - 1);
      }
      row.addEventListener('scroll', kanter, { passive: true });
      window.addEventListener('resize', kanter);

      // En chip, der får fokus fra tastaturet, rulles helt fri af toningen i begge sider.
      row.addEventListener('focusin', function (e) {
        if (row.scrollWidth <= row.clientWidth + 1) return;
        var chip = e.target.closest ? e.target.closest('.chip') : null;
        if (!chip) return;
        var r = row.getBoundingClientRect();
        var c = chip.getBoundingClientRect();
        if (c.right > r.right - KANT) row.scrollLeft += c.right - (r.right - KANT);
        else if (c.left < r.left + KANT && row.scrollLeft > 0) row.scrollLeft -= (r.left + KANT) - c.left;
        kanter();
      });

      if (row.scrollWidth > row.clientWidth + 1) {
        var valgt = row.querySelector('.chip[aria-current="true"]');
        if (valgt) {
          var r = row.getBoundingClientRect();
          var c = valgt.getBoundingClientRect();
          if (!(c.left >= r.left && c.right <= r.right - KANT)) row.scrollLeft += (c.left + c.width / 2) - (r.left + r.width / 2);
        }
      }
      kanter();
    });
  });

  // ---------- Antallet læses op efter et filtervalg eller en søgning ----------
  // Siden hentes forfra, og en statuslinje, der allerede har sin tekst, når siden indlæses, bliver ikke læst op. Linjen med
  // data-announce (sat af serveren, når der er valgt filtre eller søgt) kopieres derfor ind i en tom, skjult statuslinje lidt
  // efter indlæsningen – så hører en skærmlæser »4 pakker passer til: …« uden at skulle finde linjen selv.
  del('antal', function () {
    var kilde = document.querySelector('[data-announce]');
    if (!kilde || !kilde.parentNode) return;
    var tekst = kilde.textContent.replace(/\s+/g, ' ').trim();
    if (!tekst) return;
    var linje = document.createElement('p');
    linje.className = 'visually-hidden';
    linje.setAttribute('role', 'status');
    linje.setAttribute('data-announced', '');
    kilde.parentNode.insertBefore(linje, kilde.nextSibling);
    setTimeout(function () { linje.textContent = tekst; }, 700);
  });

  // ---------- Sammenlign pakker ----------
  del('sammenlign', function () {
    var form = document.querySelector('[data-compare]');
    if (!form || !form.id) return;
    var MAX = 3;
    var bokse = Array.prototype.slice.call(document.querySelectorAll('input[type="checkbox"][name="p"]')).filter(function (b) {
      return b.getAttribute('form') === form.id;
    });
    var tekst = form.querySelector('[data-compare-text]');
    var knap = form.querySelector('[data-compare-submit]');
    var ryd = form.querySelector('[data-compare-clear]');
    var oplaes = document.querySelector('[data-compare-live]');
    if (!bokse.length || !tekst || !knap) return;
    var knaptekst = knap.textContent.replace(/\s+/g, ' ').trim(); // »Sammenlign valgte«

    function antal() {
      return bokse.filter(function (b) { return b.checked; }).length;
    }
    // Viser, hvor mange der er valgt. Med en besked vises den i stedet (fx når en fjerde pakke blev afvist).
    function vis(besked) {
      var n = antal();
      var linje = n === 0 ? '' : n === 1 ? '1 pakke valgt – vælg mindst én til.' : n + ' pakker valgt.' + (n === MAX ? ' Det er det højeste antal.' : '');
      form.classList.toggle('is-active', n > 0);
      knap.textContent = n ? knaptekst + ' (' + n + ')' : knaptekst;
      // Knappen kan altid trykkes – med færre end to valgt forklarer den, hvad der mangler.
      knap.setAttribute('aria-disabled', n < 2 ? 'true' : 'false');
      if (ryd) ryd.hidden = n === 0;
      tekst.textContent = besked || linje;
      if (oplaes) oplaes.textContent = besked || linje;
    }

    bokse.forEach(function (boks) {
      boks.addEventListener('change', function () {
        if (boks.checked && antal() > MAX) {
          boks.checked = false;
          vis('Du kan sammenligne op til tre pakker ad gangen. Fjern et flueben for at vælge en anden.');
          return;
        }
        vis();
      });
    });
    form.addEventListener('submit', function (e) {
      if (antal() < 2) {
        e.preventDefault();
        vis('Vælg mindst to pakker for at sammenligne.');
      }
    });
    if (ryd) {
      ryd.addEventListener('click', function () {
        // Knappen forsvinder sammen med linjen: fokus flyttes til den første pakke, der var valgt, så det ikke falder til
        // <body>, og man står, hvor man var i listen.
        var foerste = bokse.filter(function (b) { return b.checked; })[0] || bokse[0];
        bokse.forEach(function (b) { b.checked = false; });
        vis();
        if (foerste) foerste.focus();
        if (oplaes) oplaes.textContent = 'Ingen pakker er valgt.';
      });
    }
    // Browseren kan huske fluebenene, når man går tilbage til siden: tæl dem igen, når siden vises.
    window.addEventListener('pageshow', function () { vis(); });
    vis();
  });
})();
