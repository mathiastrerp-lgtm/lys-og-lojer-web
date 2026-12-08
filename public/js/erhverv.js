'use strict';
// Erhvervssiden: galleriet »Samme sted – fire sæsoner«.
// Uden dette script står alle billederne i rækker pr. sted (det er html'en fra serveren). Scriptet læser rækkerne og bygger
// en vælger af dem: knapper til sted og sæson (aria-pressed), ét stort billede og billedteksten, som skifter med valget.
// Alt indhold kommer fra html'en – et sted eller en sæson uden billede findes ikke dér og får derfor heller ingen knap.
// Går noget galt undervejs, bliver rækkerne stående, som de var.
(function () {
  var rod = document.querySelector('[data-erh-galleri]');
  if (!rod) return;

  // Et nyt element med klasse og evt. tekst. Tekst sættes altid med textContent – aldrig som html.
  function el(tag, klasse, tekst) {
    var node = document.createElement(tag);
    if (klasse) node.className = klasse;
    if (tekst) node.textContent = tekst;
    return node;
  }

  // ---------- Læs stederne og deres billeder ud af rækkerne ----------
  var steder = [];
  rod.querySelectorAll('[data-area]').forEach(function (afsnit) {
    var billeder = [];
    afsnit.querySelectorAll('figure[data-season]').forEach(function (figur) {
      var img = figur.querySelector('img');
      if (!img || !img.getAttribute('src')) return;
      var tekst = figur.querySelector('.erh-billedtekst');
      billeder.push({
        saeson: figur.getAttribute('data-season'),
        navn: figur.getAttribute('data-name') || '',
        titel: figur.getAttribute('data-title') || '',
        src: img.getAttribute('src'),
        // Beskrivelsen står i data-alt: billedet i rækken kan have alt="", fordi det samme billede står øverst på siden.
        alt: figur.getAttribute('data-alt') || img.getAttribute('alt') || '',
        maerke: figur.querySelector('.mark-inspiration'), // mærket »Inspiration« – kun på de billeder, det gælder
        tekst: tekst ? tekst.textContent : '',
        link: figur.querySelector('figcaption a'),
      });
    });
    var overskrift = afsnit.querySelector('h3');
    if (billeder.length) steder.push({ afsnit: afsnit, navn: overskrift ? overskrift.textContent : '', billeder: billeder });
  });
  if (!steder.length) return;

  var vaelger = el('div', 'erh-vaelger');
  try {
    // ---------- Byg vælgeren ----------
    var nr = 0;
    // En gruppe knapper med en synlig ledetekst.
    function gruppe(klasse, ledetekst, knapper) {
      var ydre = el('div', 'erh-valg ' + klasse);
      var label = el('p', 'erh-label', ledetekst);
      label.id = 'erh-label-' + (++nr);
      knapper.setAttribute('role', 'group');
      knapper.setAttribute('aria-labelledby', label.id);
      ydre.appendChild(label);
      ydre.appendChild(knapper);
      return ydre;
    }

    var stedKnapper = el('div', 'erh-steder');
    var stedGruppe = gruppe('erh-valg-sted', 'Vælg sted', stedKnapper);
    steder.forEach(function (sted, i) {
      var knap = el('button', '', sted.navn);
      knap.type = 'button';
      knap.addEventListener('click', function () { vis(i, valgt.saeson); });
      stedKnapper.appendChild(knap);
      sted.knap = knap;
    });
    stedGruppe.hidden = steder.length < 2; // ét sted: intet at vælge imellem

    var scene = el('div', 'erh-scene media media-4x3');
    var stort = document.createElement('img');
    stort.width = 1200;
    stort.height = 900;
    scene.appendChild(stort);

    var saesonKnapper = el('div', 'erh-saesoner');
    var saesonGruppe = gruppe('erh-valg-saeson', 'Vælg sæson', saesonKnapper);

    var om = el('div', 'erh-om');
    om.setAttribute('aria-live', 'polite');
    om.setAttribute('aria-atomic', 'true');

    vaelger.appendChild(stedGruppe);
    vaelger.appendChild(scene);
    vaelger.appendChild(saesonGruppe);
    vaelger.appendChild(om);

    // ---------- Vis et sted i en sæson ----------
    var valgt = { sted: -1, saeson: '' };

    // De små billeder af stedet – ét pr. sæson, stedet har et billede til.
    function bygSaesoner(sted) {
      saesonKnapper.textContent = '';
      sted.billeder.forEach(function (b) {
        var knap = el('button', 'erh-thumb');
        knap.type = 'button';
        var ramme = el('span', 'erh-thumb-billede');
        var lille = document.createElement('img');
        lille.src = b.src;
        lille.alt = ''; // samme billede som det store – knappens tekst er sæsonens navn
        lille.width = 240;
        lille.height = 180;
        ramme.appendChild(lille);
        // Er billedet en illustration, får det lille billede også mærket »Inspiration« – i en lille udgave uden forklaringen,
        // som skærmlæseren allerede får ved det store billede (derfor aria-hidden).
        if (b.maerke) {
          var maerke = b.maerke.cloneNode(true);
          maerke.querySelectorAll('.visually-hidden').forEach(function (skjult) { maerke.removeChild(skjult); });
          maerke.setAttribute('aria-hidden', 'true');
          ramme.appendChild(maerke);
        }
        knap.appendChild(ramme);
        knap.appendChild(el('span', 'erh-thumb-navn', b.navn));
        knap.addEventListener('click', function () { vis(valgt.sted, b.saeson); });
        saesonKnapper.appendChild(knap);
        b.knap = knap;
      });
      saesonGruppe.hidden = sted.billeder.length < 2;
    }

    function vis(stedNr, saeson) {
      var sted = steder[stedNr];
      // Har stedet ikke et billede til sæsonen, vises dets første.
      var billede = sted.billeder.filter(function (b) { return b.saeson === saeson; })[0] || sted.billeder[0];
      if (stedNr !== valgt.sted) bygSaesoner(sted);
      var skift = stedNr !== valgt.sted || billede.saeson !== valgt.saeson;
      valgt = { sted: stedNr, saeson: billede.saeson };

      steder.forEach(function (s, i) { s.knap.setAttribute('aria-pressed', i === stedNr ? 'true' : 'false'); });
      sted.billeder.forEach(function (b) { b.knap.setAttribute('aria-pressed', b === billede ? 'true' : 'false'); });

      // Det store billede. Det nye billede toner frem, når det er hentet (de små billeder har som regel hentet det allerede).
      if (stort.getAttribute('src') !== billede.src) {
        var faerdig = function () { scene.classList.remove('erh-skifter'); };
        if (stort.getAttribute('src')) {
          scene.classList.add('erh-skifter');
          stort.addEventListener('load', faerdig, { once: true });
          stort.addEventListener('error', faerdig, { once: true });
          setTimeout(faerdig, 600);
        }
        stort.src = billede.src;
      }
      stort.alt = billede.alt;
      var gammelt = scene.querySelector('.mark-inspiration');
      if (gammelt) scene.removeChild(gammelt);
      if (billede.maerke) scene.appendChild(billede.maerke.cloneNode(true));

      // Billedteksten og linket videre. Området læses op, når det skifter.
      if (skift) {
        om.textContent = '';
        om.appendChild(el('p', 'erh-om-titel', billede.titel));
        if (billede.tekst) om.appendChild(el('p', 'erh-om-tekst', billede.tekst));
        if (billede.link) {
          var link = billede.link.cloneNode(true);
          link.className = 'btn btn-ghost btn-small';
          var afsnit = el('p', 'erh-om-link');
          afsnit.appendChild(link);
          om.appendChild(afsnit);
        }
      }
      rod.setAttribute('data-valgt', sted.afsnit.getAttribute('data-area') + '-' + billede.saeson);
    }

    // Start på det første sted i den aktuelle sæson (data-season fra serveren).
    vis(0, rod.getAttribute('data-season') || '');
  } catch (fejl) {
    if (window.console) console.error('[erhverv.js] galleriet:', fejl);
    return; // rækkerne fra serveren står der stadig
  }

  // Vælgeren er bygget: sæt den ind, og skjul rækkerne.
  steder.forEach(function (sted) { sted.afsnit.hidden = true; });
  rod.insertBefore(vaelger, rod.firstChild);
  rod.classList.add('erh-galleri-klar');
})();
