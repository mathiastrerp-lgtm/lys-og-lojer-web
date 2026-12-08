'use strict';
// Søgeforslag under søgefelterne – sidehovedets, forsidens og søgesidens (designbeskrivelsens afsnit 6.4).
// Mønsteret er en combobox med en listbox: feltet beholder fokus, piletasterne flytter markeringen (aria-activedescendant),
// Enter går til det markerede forslag, og Escape eller et klik uden for lukker listen.
// Al tekst sættes som ren tekst, aldrig som html – navne og priser kommer fra kataloget og må ikke kunne blive til kode.
// Uden JavaScript – eller hvis opslaget fejler – virker formularen som altid: Enter sender søgningen til /soeg.
(function () {
  if (!window.fetch || !document.querySelectorAll) return;

  var MIN_TEGN = 2; // der foreslås først noget fra to tegn
  var VENT_MS = 150; // pausen efter sidste tast, før der spørges
  var ADRESSE = '/soeg/forslag?q=';

  // Kun adresser på vores egen side (»/pynt/…«) bruges som link og billede. Browseren fjerner tabulator og linjeskift fra en
  // adresse (»/\t/ond.example« bliver til »//ond.example«), så tegn til og med mellemrum og skråstreg bagud afvises helt,
  // og til sidst skal den færdige adresse have vores egen oprindelse.
  var EGEN = /^\/(?![\/\\])[^\u0000-\u0020\u007f\\]*$/;
  function egenAdresse(url) {
    if (typeof url !== 'string' || !EGEN.test(url)) return false;
    try {
      return new URL(url, window.location.href).origin === window.location.origin;
    } catch (err) {
      return false;
    }
  }

  // Tegnet for en fast side uden billede – det samme som på søgesiden (views/partials/search-page-icon.ejs). Ren pynt.
  var SVG = 'http://www.w3.org/2000/svg';
  var TEGN = ['M14 6h14l8 8v26a2 2 0 0 1-2 2H14a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z', 'M28 6v8h8', 'M18 23h12M18 29h12M18 35h7'];
  function sideTegn() {
    var svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('class', 'search-option-icon');
    svg.setAttribute('viewBox', '0 0 48 48');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2.4');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    TEGN.forEach(function (d) {
      var sti = document.createElementNS(SVG, 'path');
      sti.setAttribute('d', d);
      svg.appendChild(sti);
    });
    return svg;
  }

  function element(navn, klasse, tekst) {
    var el = document.createElement(navn);
    if (klasse) el.className = klasse;
    if (tekst) el.textContent = tekst;
    return el;
  }

  function opsaet(form, nummer) {
    var input = form.querySelector('input[name="q"]');
    if (!input) return;

    // Listen står lige under feltet: i feltets egen ramme, hvor der er en (.search-field), ellers i formularen.
    var vaert = form.querySelector('.search-field') || form;
    vaert.classList.add('search-host');

    var listeId = 'soegeforslag-' + nummer;
    var liste = element('ul', 'search-suggest');
    liste.id = listeId;
    liste.setAttribute('role', 'listbox');
    liste.setAttribute('aria-label', 'Søgeforslag');
    liste.hidden = true;
    // Antallet af forslag læses op, når listen skifter.
    var besked = element('p', 'visually-hidden');
    besked.setAttribute('role', 'status');
    vaert.appendChild(liste);
    vaert.appendChild(besked);

    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-haspopup', 'listbox');
    input.setAttribute('aria-expanded', 'false');
    input.setAttribute('aria-controls', listeId);

    var valg = []; // rækkerne i listen (links med role="option")
    var aktiv = -1; // den markerede række, -1 = ingen
    var vistFor = null; // den tekst, listen passer til
    var runde = 0; // tæller opslagene, så et svar på en ældre tekst ikke bruges
    var ur = null;
    var afbryder = null;

    var erAaben = function () { return !liste.hidden; };
    var tekstNu = function () { return input.value.replace(/\s+/g, ' ').trim(); };

    function marker(nr, rul) {
      if (valg[aktiv]) valg[aktiv].setAttribute('aria-selected', 'false');
      aktiv = nr;
      if (valg[aktiv]) {
        valg[aktiv].setAttribute('aria-selected', 'true');
        input.setAttribute('aria-activedescendant', valg[aktiv].id);
        if (rul && valg[aktiv].scrollIntoView) valg[aktiv].scrollIntoView({ block: 'nearest' });
      } else {
        input.removeAttribute('aria-activedescendant');
      }
    }

    // Toppen af det, der kan ses: under sidehovedet, når det bliver stående øverst (fra 820 px), ellers vinduets top.
    function synligTop() {
      var hoved = document.querySelector('.site-header');
      if (!hoved || hoved.contains(input)) return 0;
      var stil = window.getComputedStyle(hoved);
      if (stil.position !== 'sticky' && stil.position !== 'fixed') return 0;
      return Math.max(0, hoved.getBoundingClientRect().bottom);
    }

    // Listen skal kunne ses hel – også når feltet står langt nede (forsidens felt på en telefon, »Søg igen«) eller
    // tastaturet tager det meste af skærmen. Står listen under kanten, rulles siden op, men kun så langt, at feltet stadig
    // kan ses. Er der stadig ikke plads, ruller listen selv. visualViewport er den del, der kan ses, når tastaturet er oppe.
    var LUFT = 12;
    function tilpas() {
      if (liste.hidden) return;
      liste.style.maxHeight = '';
      liste.style.overflowY = '';
      var vv = window.visualViewport;
      var top = Math.max(synligTop(), vv ? vv.offsetTop : 0);
      var bund = vv ? vv.offsetTop + vv.height : window.innerHeight;
      var r = liste.getBoundingClientRect();
      if (r.bottom <= bund - LUFT) return;
      var rul = Math.min(r.bottom - (bund - LUFT), input.getBoundingClientRect().top - top - LUFT);
      if (rul > 1) {
        window.scrollBy({ top: rul, left: 0, behavior: 'instant' });
        r = liste.getBoundingClientRect();
      }
      if (r.bottom > bund - LUFT) {
        liste.style.maxHeight = Math.max(120, Math.floor(bund - LUFT - r.top)) + 'px';
        liste.style.overflowY = 'auto';
      }
    }

    function aabn() {
      if (!valg.length) return;
      liste.hidden = false;
      input.setAttribute('aria-expanded', 'true');
      tilpas();
    }

    function luk() {
      marker(-1);
      liste.hidden = true;
      input.setAttribute('aria-expanded', 'false');
    }

    // Stopper et ventende eller igangværende opslag.
    function stop() {
      runde += 1;
      if (ur) { clearTimeout(ur); ur = null; }
      if (afbryder) { afbryder.abort(); afbryder = null; }
    }

    function toem() {
      while (liste.firstChild) liste.removeChild(liste.firstChild);
      valg = [];
      aktiv = -1;
      vistFor = null;
      input.removeAttribute('aria-activedescendant');
    }

    // Én række: et link, så klik, langt tryk og »åbn i ny fane« virker som på et almindeligt link.
    // Linket er selve valget i listen (role="option"); listepunktet omkring det er kun til opstillingen.
    function raekke(href, klasse) {
      var li = element('li', 'search-option' + (klasse ? ' ' + klasse : ''));
      li.setAttribute('role', 'presentation');
      var link = element('a');
      link.id = listeId + '-' + valg.length;
      link.href = href;
      link.tabIndex = -1; // fokus bliver i feltet
      link.setAttribute('role', 'option');
      link.setAttribute('aria-selected', 'false');
      li.appendChild(link);
      liste.appendChild(li);
      valg.push(link);
      return link;
    }

    function forslag(r) {
      var link = raekke(r.url);
      var ramme = element('span', 'search-option-img');
      if (egenAdresse(r.image)) {
        var img = document.createElement('img');
        img.alt = ''; // navnet står lige ved siden af
        img.width = 64;
        img.height = 48;
        img.src = r.image;
        ramme.appendChild(img);
        // En tegning eller et lånt billede har mærket »Inspiration« – som overalt på siden. Det er synligt for øjet;
        // billedet er ren pynt (alt=""), så mærket læses ikke op i hver række.
        if (r.inspiration === true) {
          var maerkat = element('span', 'mark mark-inspiration', 'Inspiration');
          maerkat.setAttribute('aria-hidden', 'true');
          ramme.appendChild(maerkat);
        }
      } else {
        // Uden billede (en fast side): samme tegn som på søgesiden i stedet for en tom ramme.
        ramme.className += ' search-option-plain';
        ramme.appendChild(sideTegn());
      }
      link.appendChild(ramme);

      var tekst = element('span', 'search-option-text');
      tekst.appendChild(element('span', 'search-option-name', r.name));
      var meta = element('span', 'search-option-meta');
      if (r.typeLabel) meta.appendChild(element('span', 'search-option-type', String(r.typeLabel)));
      if (r.price) meta.appendChild(element('span', 'search-option-price', String(r.price)));
      if (r.price && r.period) meta.appendChild(element('span', 'search-option-period', String(r.period)));
      if (r.priceNote) {
        var maerke = String(r.priceNote);
        meta.appendChild(element('span', 'price-note' + (maerke.indexOf('Eksempelpris') === 0 ? ' price-note-example' : ''), maerke));
      }
      tekst.appendChild(meta);
      link.appendChild(tekst);
    }

    function vis(q, resultater) {
      toem();
      resultater.forEach(function (r) {
        if (r && typeof r.name === 'string' && r.name && egenAdresse(r.url)) forslag(r);
      });
      var antal = valg.length;
      if (!antal) {
        luk();
        besked.textContent = 'Ingen forslag til »' + q + '«. Tryk Enter for at søge alligevel.';
        return;
      }
      // Sidste række fører til søgesiden med det hele.
      raekke('/soeg?q=' + encodeURIComponent(q), 'search-option-all').textContent = 'Se alle resultater';
      vistFor = q;
      aabn();
      besked.textContent = antal + ' forslag. Brug pil ned og pil op for at vælge.';
    }

    function hent(q) {
      stop();
      var min = runde;
      afbryder = window.AbortController ? new AbortController() : null;
      fetch(ADRESSE + encodeURIComponent(q), {
        headers: { Accept: 'application/json' },
        credentials: 'same-origin',
        signal: afbryder ? afbryder.signal : undefined,
      })
        .then(function (svar) { return svar.ok ? svar.json() : { results: [] }; })
        .then(function (data) {
          // Er der skrevet videre imens, hører svaret til en ældre tekst og bruges ikke.
          if (min !== runde || tekstNu() !== q) return;
          vis(q, data && Array.isArray(data.results) ? data.results : []);
        })
        .catch(function () { /* afbrudt eller ingen forbindelse: formularen virker stadig */ });
    }

    // Spørger efter en kort pause, så der ikke sendes et opslag for hvert tastetryk.
    function planlaeg(straks) {
      var q = tekstNu();
      stop();
      if (q.length < MIN_TEGN) {
        toem();
        luk();
        besked.textContent = '';
        return;
      }
      if (q === vistFor) { aabn(); return; }
      ur = setTimeout(function () { ur = null; hent(q); }, straks ? 0 : VENT_MS);
    }

    function flyt(skridt) {
      if (!valg.length) return;
      var nr = aktiv + skridt;
      if (aktiv === -1) nr = skridt > 0 ? 0 : valg.length - 1;
      else if (nr < 0 || nr >= valg.length) nr = -1; // forbi enden: tilbage til feltet, hvor ens egen tekst står
      marker(nr, true);
    }

    input.addEventListener('input', function () { planlaeg(false); });

    input.addEventListener('keydown', function (e) {
      if (e.isComposing) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (e.altKey || e.ctrlKey || e.metaKey) return;
        if (erAaben()) {
          e.preventDefault();
          flyt(e.key === 'ArrowDown' ? 1 : -1);
        } else if (tekstNu().length >= MIN_TEGN) {
          e.preventDefault();
          if (tekstNu() === vistFor) { aabn(); flyt(e.key === 'ArrowDown' ? 1 : -1); } else planlaeg(true);
        }
      } else if (e.key === 'Enter') {
        // Uden en markeret række sender Enter formularen som altid.
        var link = erAaben() ? valg[aktiv] : null;
        if (link) {
          e.preventDefault();
          stop();
          window.location.assign(link.href);
        }
      } else if (e.key === 'Escape') {
        if (erAaben()) {
          e.preventDefault(); // teksten i feltet bliver stående – kun listen lukker
          stop();
          luk();
        }
      } else if (e.key === 'Tab') {
        stop();
        luk();
      }
    });

    // Fokus skal blive i feltet, når der trykkes på en række – ellers lukker listen, før klikket når frem.
    liste.addEventListener('mousedown', function (e) { e.preventDefault(); });
    liste.addEventListener('mouseover', function (e) {
      var link = e.target.closest ? e.target.closest('[role="option"]') : null;
      var nr = link ? valg.indexOf(link) : -1;
      if (nr !== -1 && nr !== aktiv) marker(nr, false);
    });
    liste.addEventListener('mouseleave', function () { marker(-1, false); });

    input.addEventListener('focus', function () { if (tekstNu() === vistFor) aabn(); });
    // Tastaturet på en telefon kommer og går og ændrer, hvor meget der kan ses.
    if (window.visualViewport) window.visualViewport.addEventListener('resize', tilpas);
    window.addEventListener('resize', tilpas);
    input.addEventListener('blur', function () {
      // Lidt senere, så et tryk på en række når at blive til et klik.
      setTimeout(function () { if (document.activeElement !== input) luk(); }, 120);
    });
    document.addEventListener('click', function (e) {
      if (erAaben() && !vaert.contains(e.target)) luk();
    });
    form.addEventListener('submit', function () { stop(); luk(); });
    // Kommer man tilbage til siden med browserens tilbage-knap, skal listen ikke stå åben.
    window.addEventListener('pageshow', function () { stop(); luk(); });
  }

  try {
    Array.prototype.forEach.call(document.querySelectorAll('form[role="search"]'), opsaet);
  } catch (err) {
    if (window.console) console.error('[search.js]', err);
  }
})();
