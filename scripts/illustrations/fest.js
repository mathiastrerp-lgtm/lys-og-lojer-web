'use strict';
// Motiver til fest, konfirmation og bryllup. Indlæses af scripts/illustrations.js.
//
// Opbygning:
//   1. Små værktøjer: afrunding, tilfældighed med eget frø og egne <defs> (alle id'er hedder "fest-…")
//   2. Genstandene – tegnet i centimeter med nulpunkt midt på foden og sat ind med (x, y, px pr. cm),
//      så den samme genstand ser ens ud i alle billeder:
//      lanterne(), bordpynt() (lanterne + vase; bordløberen hører til bordet), skilt(), fotobaggrund(), bue()
//   3. Borde og stole: roundTable() med hørløber, kuverter, borddekoration og stole
//   4. Omgivelser: hall() (festlokalet), døre, træer, hæk og lyskæder
//   5. De ni billeder – én funktion pr. billede og til sidst listen med billedtekster
//
// Modulet bruger ikke h.rnd/h.stars/h.flowers/h.reindeer – de deler én talrække med de andre motiver.

module.exports = (h) => {
  const { W, H, along, bulbs, grass, person, house } = h;

  // ---------- 1. Små værktøjer ----------
  const n1 = (v) => +v.toFixed(1);
  const n2 = (v) => +v.toFixed(2);
  // Egen talrække med fast frø: rng(7) giver altid de samme tal.
  const rng = (seed) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  // Sætter en genstand tegnet i cm ind på (x, y) med s pixel pr. cm.
  const at = (x, y, s, body) => `<g transform="translate(${n1(x)} ${n1(y)}) scale(${+s.toFixed(3)})">${body}</g>`;

  const C = {
    cloth: '#faf5ea', clothSide: '#eee5d4', clothFold: '#dcd0ba',
    linen: '#d8c7a6', linenSide: '#cbb894', linenEdge: '#b7a37e',
    iron: '#2b2b2b', brass: '#b8924a', brassLight: '#dcc388',
    wood: '#b08355', woodDark: '#8d6542', shade: '#3a2a1a',
    greens: ['#5f8f66', '#86ab7c', '#3f6f52'],
    blooms: ['#f3c1bd', '#e79aa0', '#fbf0de', '#f6cfa4', '#fbf0de', '#d9828c', '#f3c1bd'],
  };

  const brickPattern = (s) => {
    // Mursten 23 × 5,5 cm med fuge; s er px pr. cm. Feltet er 4 × 4 sten med tilfældige nuancer, så det ikke danner striber.
    const bw = 24 * s; const bh = 6.7 * s; const j = 1.1 * s;
    const cols = ['#b06c55', '#b06c55', '#a5634f', '#b9785f', '#ad6850', '#a9674f'];
    const rnd = rng(19);
    let r = `<pattern id="fest-brick" width="${n1(bw * 4)}" height="${n1(bh * 4)}" patternUnits="userSpaceOnUse"><rect width="${n1(bw * 4)}" height="${n1(bh * 4)}" fill="#d6c4ad"/>`;
    for (let row = 0; row < 4; row++) {
      for (let c = 0; c < 4; c++) {
        const col = cols[Math.floor(rnd() * cols.length)];
        const x = c * bw + (row % 2 ? bw / 2 : 0);
        r += `<rect x="${n1(x + j / 2)}" y="${n1(row * bh + j / 2)}" width="${n1(bw - j)}" height="${n1(bh - j)}" fill="${col}"/>`;
        // stenen, der rager ud over feltets højre kant, fortsætter i venstre side
        if (x + bw > bw * 4) r += `<rect x="${n1(x - bw * 4 + j / 2)}" y="${n1(row * bh + j / 2)}" width="${n1(bw - j)}" height="${n1(bh - j)}" fill="${col}"/>`;
      }
    }
    return `${r}</pattern>`;
  };

  const defs = (extra = '') => `<defs>
  <g id="fest-rose"><circle r="10" fill="currentColor"/><circle r="6.3" fill="#7d2f3f" opacity=".13"/><path d="M-3.6 1.4a4.2 4.2 0 1 1 5.6 2.6" fill="none" stroke="#7d2f3f" stroke-opacity=".28" stroke-width="1.7" stroke-linecap="round"/></g>
  <g id="fest-daisy"><g fill="currentColor"><circle cy="-6.2" r="4.5"/><circle cx="5.9" cy="-1.9" r="4.5"/><circle cx="3.6" cy="5" r="4.5"/><circle cx="-3.6" cy="5" r="4.5"/><circle cx="-5.9" cy="-1.9" r="4.5"/></g><circle r="3.3" fill="#e3a94a"/></g>
  <path id="fest-leaf" d="M0 0Q6 -5.5 14 0Q6 5.5 0 0Z" fill="currentColor"/>
  <filter id="fest-glow" x="-300%" y="-300%" width="700%" height="700%"><feGaussianBlur stdDeviation="1.3" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  <filter id="fest-glow-g" x="-8%" y="-8%" width="116%" height="116%"><feGaussianBlur stdDeviation="1.6" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  <filter id="fest-blur" x="-5%" y="-5%" width="110%" height="110%"><feGaussianBlur stdDeviation="7"/></filter>
  <linearGradient id="fest-sage" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8aa790"/><stop offset="1" stop-color="#6f9079"/></linearGradient>
  <linearGradient id="fest-wall-eve" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#eedcc2"/><stop offset="1" stop-color="#dfc5a2"/></linearGradient>
  <linearGradient id="fest-golden" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#86adc8"/><stop offset=".7" stop-color="#ecd6c0"/><stop offset="1" stop-color="#f6cfa6"/></linearGradient>
  <radialGradient id="fest-pool" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#ffd98a" stop-opacity=".4"/><stop offset="1" stop-color="#ffd98a" stop-opacity="0"/></radialGradient>
  <g id="fest-lanterne">${LANTERNE}</g><g id="fest-vase">${VASE}</g>
  ${extra}</defs>`;

  const bloom = (x, y, r, c, kind = 'rose') => `<use href="#fest-${kind}" transform="translate(${n1(x)} ${n1(y)}) scale(${n2(r / 10)})" color="${c}"/>`;
  const leaf = (x, y, len, rot, c) => `<use href="#fest-leaf" transform="translate(${n1(x)} ${n1(y)}) rotate(${Math.round(rot)}) scale(${n2(len / 14)})" color="${c}"/>`;

  // Blade og blomster drysset langs en linje (pts). weight(t) i 0–1 styrer, hvor tæt de sidder.
  function garland(pts, { seed, blooms = 0, leaves = 0, spread = 6, size = [3.5, 7], leafLen = [8, 14], weight = null, greens = C.greens, palette = C.blooms }) {
    const rnd = rng(seed);
    const last = pts.length - 1;
    const pick = () => {
      let t = rnd();
      if (weight) for (let k = 0; k < 30 && rnd() > weight(t); k++) t = rnd();
      return t;
    };
    const pos = (t) => {
      const i = Math.min(last - 1, Math.floor(t * last)); const u = t * last - i;
      const [ax, ay] = pts[i]; const [bx, by] = pts[i + 1];
      const dx = bx - ax; const dy = by - ay; const L = Math.hypot(dx, dy) || 1;
      return [ax + dx * u, ay + dy * u, -dy / L, dx / L];
    };
    let out = '';
    for (let i = 0; i < leaves; i++) {
      const [x, y, nx, ny] = pos(pick());
      const o = (rnd() * 2 - 1) * spread;
      const ang = (Math.atan2(ny, nx) * 180) / Math.PI + (o < 0 ? 180 : 0) + (rnd() * 2 - 1) * 55;
      out += leaf(x + nx * o * 0.6, y + ny * o * 0.6, leafLen[0] + rnd() * (leafLen[1] - leafLen[0]), ang, greens[i % greens.length]);
    }
    const bs = [];
    for (let i = 0; i < blooms; i++) {
      const [x, y, nx, ny] = pos(pick());
      const o = (rnd() * 2 - 1) * spread * 0.75;
      bs.push([x + nx * o, y + ny * o, size[0] + rnd() * rnd() * (size[1] - size[0]), palette[Math.floor(rnd() * palette.length)], rnd() < 0.26 ? 'daisy' : 'rose']);
    }
    bs.sort((a, b) => b[2] - a[2]); // de store nederst, de små øverst
    for (const [x, y, r, c, kind] of bs) out += bloom(x, y, r, c, kind);
    return out;
  }

  // Små prikker (stjerner, kronblade) inden for et område.
  function dots(rnd, n, area, fills, [r0, r1], opacity = 1) {
    let out = `<g opacity="${opacity}">`;
    for (let i = 0; i < n; i++) {
      const [x, y] = area(rnd(), rnd());
      out += `<circle cx="${n1(x)}" cy="${n1(y)}" r="${n1(r0 + rnd() * (r1 - r0))}" fill="${fills[i % fills.length]}"/>`;
    }
    return `${out}</g>`;
  }

  // ---------- 2. Genstandene (i cm, nulpunkt midt på foden) ----------

  // Lanterne med LED-lys, 28 cm høj.
  const LANTERNE = [
    '<circle cy="-11" r="27" fill="url(#halo)"/>',
    `<ellipse cy=".3" rx="9.5" ry="1.5" fill="${C.shade}" opacity=".16"/>`,
    '<rect x="-6.3" y="-20.5" width="12.6" height="19" rx="1.2" fill="#ffe9a8" opacity=".36"/>',
    '<rect x="-2.3" y="-10.6" width="4.6" height="9" rx=".6" fill="#fffaf0"/>',
    '<ellipse cy="-13.2" rx="1.5" ry="2.8" fill="#ffd76a" filter="url(#fest-glow)"/>',
    '<ellipse cy="-12.6" rx=".65" ry="1.4" fill="#fff8dc"/>',
    `<rect x="-6.3" y="-20.5" width="12.6" height="19" rx="1.2" fill="none" stroke="${C.iron}" stroke-width="1.3"/>`,
    `<path d="M-7.8 -20.2L0 -25.6L7.8 -20.2Z" fill="${C.iron}"/>`,
    `<rect x="-7.8" y="-2" width="15.6" height="2" rx=".6" fill="${C.iron}"/>`,
    `<circle cy="-27" r="1.5" fill="none" stroke="${C.iron}" stroke-width=".8"/>`,
  ].join('');

  // Lille vase med blomster, ca. 29 cm med blomsterne.
  const VASE = [
    `<ellipse cy=".3" rx="6" ry="1.1" fill="${C.shade}" opacity=".14"/>`,
    '<path d="M-.6 -11Q-2 -16 -5 -20.5M0 -11Q.4 -18 .6 -23.5M.6 -11Q3 -15 5.6 -19.2M-.2 -11Q-4 -13 -7.6 -14.6M.4 -11Q5 -13.4 8.2 -15" fill="none" stroke="#5d8a5e" stroke-width=".7" stroke-linecap="round"/>',
    leaf(-2.6, -15.6, 6, 215, C.greens[1]), leaf(2.4, -14.6, 6.5, -25, C.greens[0]), leaf(-7.6, -14.6, 5.5, 195, C.greens[0]),
    leaf(8.2, -15, 5.5, -12, C.greens[1]), leaf(0.3, -17.5, 5.5, -70, C.greens[2]),
    '<g fill="#fffaf0"><circle cx="-8.4" cy="-18" r="1"/><circle cx="-2.6" cy="-26" r="1"/><circle cx="8.8" cy="-22.4" r="1"/><circle cx="3.8" cy="-27" r=".9"/><circle cx="9.6" cy="-18.4" r=".8"/></g>',
    bloom(-5, -20.8, 4.3, C.blooms[1]), bloom(5.8, -19.4, 3.9, C.blooms[3]), bloom(0.7, -24.4, 4.7, C.blooms[2]),
    '<path d="M-2 -11.4H2L2.2 -9.6Q5.4 -6.6 4.6 -2.4Q4.2 0 2.6 0H-2.6Q-4.2 0 -4.6 -2.4Q-5.4 -6.6 -2.2 -9.6Z" fill="#a9c4b4"/>',
    '<path d="M-2.7 -7.4Q-3.7 -5 -3.1 -2.2" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width=".8" stroke-linecap="round"/>',
    '<rect x="-2.4" y="-12.2" width="4.8" height="1.3" rx=".6" fill="#8fb0a0"/>',
  ].join('');

  // Borddekorationen: lanterne og vase side om side (bordløberen tegnes sammen med bordet).
  // Begge ligger i <defs> og hentes med <use>, så de fylder det samme, uanset hvor mange borde der er.
  const lanterne = (x, y, s) => at(x, y, s, '<use href="#fest-lanterne"/>');
  const bordpynt = (x, y, s) => at(x, y, s, '<use href="#fest-lanterne" x="-9.5"/><use href="#fest-vase" x="10"/>');

  // »Velkommen« i skråskrift som streg, så skiltet ser ens ud uanset skrifttyper på maskinen.
  const VELKOMMEN = (() => {
    const e = 'c2.6 -.6 5.6 -3.2 5.6 -5.6c0 -2.8 -3.6 -3 -4.4 .4c-.8 3.6 .8 7 3.6 7c1.8 0 3 -.9 4.2 -1.8';
    const l = 'c3.2 -2.4 5.6 -9.6 5.4 -15.6c-.2 -5.6 -3.6 -5.2 -3.8 0c-.3 5.6 -.2 11.6 .5 15c.5 2.4 2.2 3 3.4 2.4c.9 -.4 1.4 -1.1 2 -1.8';
    const k = 'c3.2 -2.4 5.6 -9.6 5.4 -15.6c-.2 -5.6 -3.6 -5.2 -3.8 0c-.3 5.6 0 12 .2 17.6c0 -3.4 .3 -6 1.6 -7.6c1.4 -1.8 4.2 -1.6 4.2 .4c0 1.9 -2.4 2.8 -4.6 2.6c2.2 .2 3.2 2 4 3.4c.8 1.3 2.2 .4 3.5 -.8';
    const o = 'c2.4 -1.2 4.8 -4 6.2 -7c-1.8 -1.8 -5 -.2 -5.4 3.6c-.4 3.4 1.2 5.4 3.2 5.4c2.2 0 3.8 -2.4 3.7 -5c-.1 -1.8 -.7 -3.2 -1.5 -4c1 1.4 2.4 1.6 3.6 .8';
    const mHigh = 'c1.2 -1.4 2.6 -1.9 3.4 -1.2c1.2 1 .9 4.6 .7 9.2c.2 -4.6 1.7 -9.6 4 -9.6c2 0 1.6 4.6 1.4 9.6c.2 -4.6 1.7 -9.6 4 -9.6c2 0 1.4 5 1.7 7.6c.2 1.8 1.4 2.4 2.4 1.8c.7 -.4 1.2 -1 1.7 -1.6';
    const m = 'c.6 -3.6 1.8 -7.6 3.6 -7.6c1.8 0 1.5 4.6 1.3 9.6c.2 -4.6 1.7 -9.6 4 -9.6c2 0 1.6 4.6 1.4 9.6c.2 -4.6 1.7 -9.6 4 -9.6c2 0 1.4 5 1.7 7.6c.2 1.8 1.4 2.4 2.4 1.8c.7 -.4 1.2 -1 1.7 -1.8';
    const n = 'c.6 -3.6 1.8 -7.6 3.6 -7.6c1.8 0 1.5 4.6 1.3 9.6c.2 -4.6 1.7 -9.6 4 -9.6c2 0 1.4 5 1.7 7.6c.2 1.8 1.4 2.4 2.4 1.8c1 -.5 1.8 -1.6 2.6 -3';
    return `M0 -19c1.6 -2 4 -1.6 4.8 .8l5.4 20l7.2 -19.6c.8 -2 2.4 -2.8 4.2 -2.4M23 0${e}${l}${k}${o}${mHigh}${m}${e}${n}`;
  })();

  // Velkomstskilt på staffeli, 152 cm højt, tavle 58 × 76 cm.
  const SKILT = [
    `<ellipse cy="1" rx="42" ry="4" fill="${C.shade}" opacity=".14"/>`,
    `<path d="M0 -150V-12" stroke="${C.woodDark}" stroke-width="2.6" stroke-linecap="round"/>`,
    `<path d="M-3 -152L-34 0M3 -152L34 0" stroke="${C.wood}" stroke-width="3.2" stroke-linecap="round"/>`,
    `<rect x="-4.5" y="-155" width="9" height="6" rx="1.5" fill="${C.woodDark}"/>`,
    `<rect x="-29" y="-134" width="58" height="76" rx="1" fill="#fbf6ea" stroke="${C.wood}" stroke-width="1.8"/>`,
    `<g transform="translate(-23.6 -93) skewX(-7) scale(.4)" fill="none" stroke="#3f5a47" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="${VELKOMMEN}"/></g>`,
    '<path d="M-14 -83.6q14 -3.4 28 0" fill="none" stroke="#3f5a47" stroke-width=".75" stroke-linecap="round"/>',
    '<path d="M0 -77.6c-1.6 -2.6 -5 -.6 -3 1.8l3 2.8l3 -2.8c2 -2.4 -1.4 -4.4 -3 -1.8Z" fill="#d9828c"/>',
    // blomsterhjørner
    leaf(-24, -121, 9, 60, C.greens[0]), leaf(-17, -128, 9, 10, C.greens[1]), leaf(-25, -116, 8, 80, C.greens[2]), leaf(-13, -130, 7, -10, C.greens[2]),
    bloom(-23.5, -128.5, 4.6, C.blooms[1]), bloom(-17.5, -125, 3.2, C.blooms[2]), bloom(-25, -121.5, 2.8, C.blooms[3], 'daisy'),
    leaf(24, -71, 9, 240, C.greens[0]), leaf(17, -64, 9, 190, C.greens[1]), leaf(25, -76, 7, 262, C.greens[2]),
    bloom(23.5, -64, 4.2, C.blooms[0]), bloom(17.8, -67.4, 2.9, C.blooms[2], 'daisy'), bloom(24.6, -70.6, 2.6, C.blooms[5]),
    `<rect x="-32" y="-59" width="64" height="3.6" rx="1" fill="${C.woodDark}"/>`,
  ].join('');
  const skilt = (x, y, s) => at(x, y, s, SKILT);

  // Fotobaggrund, 220 × 220 cm: messingstel, salviegrønt stof, lyskæder og blomster.
  const FOTOBAGGRUND = (() => {
    const rnd = rng(31);
    let wires = ''; let lights = '';
    for (let i = 0; i < 12; i++) {
      const x = -96 + i * 17.45; const len = 150 + rnd() * 48;
      wires += `M${n1(x)} -214V${n1(-214 + len)}`;
      for (let y = -203 + rnd() * 9; y < -214 + len; y += 13 + rnd() * 3) lights += `<circle cx="${n1(x + (rnd() - 0.5) * 2)}" cy="${n1(y)}" r="1.6"/>`;
    }
    let folds = '';
    for (let x = -84; x <= 84; x += 21) folds += `M${x} -216V-8`;
    const pts = [];
    for (let y = -70; y >= -218; y -= 10) pts.push([-108, Math.max(y, -218)]);
    for (let x = -98; x <= 108; x += 10) pts.push([x, -218]);
    for (let y = -208; y <= -150; y += 10) pts.push([108, y]);
    // t: 0–.36 venstre stolpe (nedefra), .36–.86 overliggeren, .86–1 højre hjørne
    const w = (t) => (t < 0.08 ? 0.25 : t < 0.5 ? 1 : t < 0.8 ? 0.55 : 0.85);
    return [
      `<ellipse cy="1" rx="124" ry="6" fill="${C.shade}" opacity=".13"/>`,
      '<path d="M-124 -1.4H-92M92 -1.4H124" stroke="#8f7038" stroke-width="3" stroke-linecap="round"/>',
      '<rect x="-106" y="-216" width="212" height="208" fill="url(#fest-sage)"/>',
      `<path d="${folds}" stroke="#4c6b55" stroke-opacity=".3" stroke-width="1.3" fill="none"/>`,
      `<path d="${wires}" stroke="#f6edd6" stroke-opacity=".5" stroke-width=".5" fill="none"/>`,
      `<g fill="#ffeeb4" filter="url(#fest-glow-g)">${lights}</g>`,
      `<path d="M-108 0V-218H108V0" fill="none" stroke="${C.brass}" stroke-width="3.4" stroke-linejoin="round"/>`,
      garland(pts, { seed: 311, leaves: 80, spread: 10, leafLen: [10, 17], weight: w }),
      garland(pts, { seed: 422, blooms: 78, spread: 12, size: [4, 9.5], weight: w }),
    ].join('');
  })();
  const fotobaggrund = (x, y, s) => at(x, y, s, FOTOBAGGRUND);

  // Bryllupsbue, 180 cm bred og 230 cm høj: rund messingbue med blomster hen over toppen og ned ad venstre side.
  const BUE = (() => {
    const pts = [];
    for (let y = 0; y >= -140; y -= 10) pts.push([-85, y]);
    for (let i = 1; i <= 27; i++) { const a = Math.PI - (i / 27) * Math.PI; pts.push([85 * Math.cos(a), -140 - 85 * Math.sin(a)]); }
    for (let y = -130; y <= 0; y += 10) pts.push([85, y]);
    // t: 0–.26 venstre ben (nedefra), .26–.74 selve buen, .74–1 højre ben (ned)
    const wBloom = (t) => (t < 0.05 ? 0.12 : t < 0.15 ? 0.55 : t < 0.63 ? 1 : t < 0.74 ? 0.45 : t < 0.9 ? 0.05 : 0.8);
    const wLeaf = (t) => (t > 0.76 && t < 0.9 ? 0.45 : 1);
    return [
      `<ellipse cx="-85" cy="1" rx="13" ry="2.4" fill="${C.shade}" opacity=".14"/><ellipse cx="85" cy="1" rx="13" ry="2.4" fill="${C.shade}" opacity=".14"/>`,
      `<path d="M-78 0V-140A78 78 0 0 1 78 -140V0" fill="none" stroke="${C.brassLight}" stroke-width="1.6"/>`,
      `<path d="M-85 0V-140A85 85 0 0 1 85 -140V0" fill="none" stroke="${C.brass}" stroke-width="3.2"/>`,
      `<path d="M-94 -1.3H-74M74 -1.3H94" stroke="${C.brass}" stroke-width="2.6" stroke-linecap="round"/>`,
      garland(pts, { seed: 101, leaves: 120, spread: 9, leafLen: [9, 17], weight: wLeaf }),
      garland(pts, { seed: 202, blooms: 100, spread: 11, size: [3.8, 9], weight: wBloom }),
    ].join('');
  })();
  const bue = (x, y, s) => at(x, y, s, BUE);

  // ---------- 3. Borde og stole ----------

  // Træstol ved et rundt bord. (x, y) er bordets midte på gulvet, deg er stolens plads rundt om bordet
  // (0 = til højre, 90 = forrest mod beskueren). Returnerer stregerne (ben og stolper), ryglænets tværtræ og sædet.
  function chair(x, y, s, k, deg) {
    const a = (deg * Math.PI) / 180; const ca = Math.cos(a); const sa = Math.sin(a);
    const sx = x + ca * 95 * s; const sy = y + sa * 95 * s * k;       // sædets midte på gulvet
    const bx = x + ca * 115 * s; const by = y + sa * 115 * s * k;     // ryglænets midte på gulvet
    const tx = -sa * 19 * s; const ty = ca * 19 * s * k;              // halvt ryglæn på tværs
    const p = s < 1.1 ? n1 : Math.round;
    return {
      near: sa > 0.3,
      lines: `M${p(sx - 14 * s)} ${p(sy - 45 * s)}V${p(sy)}M${p(sx + 14 * s)} ${p(sy - 45 * s)}V${p(sy)}M${p(bx - tx)} ${p(by - ty)}V${p(by - ty - 86 * s)}M${p(bx + tx)} ${p(by + ty)}V${p(by + ty - 86 * s)}`,
      rail: `M${p(bx - tx)} ${p(by - ty - 64 * s)}V${p(by - ty - 86 * s)}L${p(bx + tx)} ${p(by + ty - 86 * s)}V${p(by + ty - 64 * s)}Z`,
      seat: `<ellipse cx="${p(sx)}" cy="${p(sy - 45 * s)}" rx="${p(20 * s)}" ry="${p(Math.max(20 * s * k, 6 * s))}"/>`,
    };
  }
  function chairGroup(list, s, near) {
    if (!list.length) return '';
    const lines = `<path d="${list.map((c) => c.lines).join('')}" fill="none" stroke-width="${n1(Math.max(1.4, 2.2 * s))}" stroke-linecap="round"/>`;
    const rails = `<path d="${list.map((c) => c.rail).join('')}" fill="#a9794b" stroke-width="${n1(Math.max(1, 1.2 * s))}" stroke-linejoin="round"/>`;
    const seats = `<g fill="#a17446" stroke="none">${list.map((c) => c.seat).join('')}</g>`;
    // bagved bordet ses ryglænet bag sædet, foran bordet ligger ryglænet nærmest beskueren
    return `<g stroke="#8d6542">${near ? lines + seats + rails : lines + rails + seats}</g>`;
  }

  // Rundt bord (Ø 150 cm) med hvid dug og hørløber tværs over, set lidt oppefra.
  // (x, y) er bordets midte på gulvet, s er px pr. cm, k er hvor fladt bordpladen ses.
  function roundTable(x, y, s, { k = 0.34, plates = true, deco = true, chairs = true } = {}) {
    const R = 75 * s; const ry = R * k; const yt = y - 74 * s;
    const hb = 19 * s; const hf = 21 * s;
    const eb = ry * Math.sqrt(1 - (hb / R) ** 2); const ef = ry * Math.sqrt(1 - (hf / R) ** 2);
    const skirt = 40 * s; const drop = 27 * s;
    const p = n1;
    const seats = chairs ? [242, 298, 14, 166, 62, 118].map((deg) => chair(x, y, s, k, deg)) : [];
    let out = `<ellipse cx="${p(x)}" cy="${p(y)}" rx="${p(R * 1.12)}" ry="${p(ry * 1.12)}" fill="${C.shade}" opacity=".13"/>`;
    out += chairGroup(seats.filter((c) => !c.near), s, false);
    out += `<path d="M${p(x - 30 * s)} ${p(yt + skirt)}V${p(y + ry * 0.15)}M${p(x + 30 * s)} ${p(yt + skirt)}V${p(y + ry * 0.15)}" stroke="#6f5a45" stroke-width="${p(3 * s)}" fill="none"/>`;
    out += `<path d="M${p(x - R)} ${p(yt)}V${p(yt + skirt)}A${p(R)} ${p(ry)} 0 0 0 ${p(x + R)} ${p(yt + skirt)}V${p(yt)}Z" fill="${C.clothSide}"/>`;
    let folds = '';
    for (const f of [-0.88, -0.62, -0.38, 0.38, 0.62, 0.88]) {
      const c = ry * Math.sqrt(1 - f * f);
      folds += `M${p(x + f * R)} ${p(yt + c)}V${p(yt + c + skirt - 3 * s)}`;
    }
    out += `<path d="${folds}" stroke="${C.clothFold}" stroke-width="${p(Math.max(1, 1.1 * s))}" fill="none"/>`;
    // løberens ende hænger ned foran
    out += `<path d="M${p(x - hf)} ${p(yt + ef)}A${p(R)} ${p(ry)} 0 0 0 ${p(x + hf)} ${p(yt + ef)}V${p(yt + ef + drop)}A${p(R)} ${p(ry)} 0 0 1 ${p(x - hf)} ${p(yt + ef + drop)}Z" fill="${C.linenSide}"/>`;
    out += `<ellipse cx="${p(x)}" cy="${p(yt)}" rx="${p(R)}" ry="${p(ry)}" fill="${C.cloth}" stroke="#e4dac6" stroke-width="${p(Math.max(1, 0.9 * s))}"/>`;
    out += `<path d="M${p(x - hb)} ${p(yt - eb)}A${p(R)} ${p(ry)} 0 0 1 ${p(x + hb)} ${p(yt - eb)}L${p(x + hf)} ${p(yt + ef)}A${p(R)} ${p(ry)} 0 0 1 ${p(x - hf)} ${p(yt + ef)}Z" fill="${C.linen}"/>`;
    if (plates) {
      out += '<g fill="#fffdf8" stroke="#d5cab6" stroke-width="1">';
      for (const a of [0, 180, 56, 124, 236, 304]) {
        const ar = (a * Math.PI) / 180;
        out += `<ellipse cx="${p(x + Math.cos(ar) * R * 0.74)}" cy="${p(yt + Math.sin(ar) * ry * 0.74)}" rx="${p(12 * s)}" ry="${p(12 * s * k)}"/>`;
      }
      out += '</g>';
    }
    if (deco) out += bordpynt(x, yt + ry * 0.1, s);
    return out + chairGroup(seats.filter((c) => c.near), s, true);
  }

  // Hvid havestol set bagfra (til vielsen på plænen), i cm.
  const HAVESTOL = [
    '<ellipse cy="-1" rx="27" ry="5" fill="#1f3a22" opacity=".2"/>',
    '<path d="M-17 -48V-7M17 -48V-7" stroke="#d6cfbf" stroke-width="3"/>',
    '<path d="M-22 -46H22L19.5 -54H-19.5Z" fill="#ece5d6"/>',
    '<path d="M-20.5 0V-90M20.5 0V-90" stroke="#f8f4ea" stroke-width="3.6" stroke-linecap="round"/>',
    '<path d="M-20.5 -20H20.5" stroke="#e2dac8" stroke-width="2.4"/>',
    '<rect x="-21.5" y="-50" width="43" height="5" rx="1.5" fill="#e2dac8"/>',
    '<rect x="-22" y="-91" width="44" height="8.5" rx="2.5" fill="#f8f4ea" stroke="#d6cfbf" stroke-width=".7"/>',
    '<rect x="-21" y="-76" width="42" height="6" rx="2" fill="#f8f4ea" stroke="#d6cfbf" stroke-width=".7"/>',
    '<rect x="-21" y="-64" width="42" height="5" rx="2" fill="#f8f4ea" stroke="#d6cfbf" stroke-width=".7"/>',
  ].join('');

  // ---------- 4. Omgivelser ----------

  // Yderdør til festlokalet: grøn fløjdør med ruder, hvid indfatning og overlys. I cm.
  const YDERDOER = [
    '<rect x="-84" y="-262" width="168" height="262" fill="#f3ece0"/>',
    '<rect x="-74" y="-254" width="148" height="34" fill="#f6dfa6"/><path d="M-25 -254V-220M25 -254V-220" stroke="#f3ece0" stroke-width="4"/>',
    '<rect x="-74" y="-214" width="72.5" height="214" fill="#35523f"/><rect x="1.5" y="-214" width="72.5" height="214" fill="#35523f"/>',
    '<rect x="-64" y="-200" width="52" height="92" fill="#f6dfa6"/><rect x="12" y="-200" width="52" height="92" fill="#f6dfa6"/>',
    '<path d="M-38 -200V-108M-64 -154H-12M38 -200V-108M12 -154H64" stroke="#35523f" stroke-width="3"/>',
    '<path d="M-64 -94H-12V-14H-64ZM12 -94H64V-14H12Z" fill="none" stroke="#284032" stroke-width="2"/>',
    '<circle cx="-7.5" cy="-102" r="2.6" fill="#d9b55a"/><circle cx="7.5" cy="-102" r="2.6" fill="#d9b55a"/>',
  ].join('');
  const TRIN = '<rect x="-96" y="0" width="192" height="8" fill="#cfc6b6"/><rect x="-96" y="8" width="192" height="2.2" fill="#b3a998"/>';

  // Hvid fløjdør inde i festlokalet. I cm.
  const INDERDOER = [
    '<rect x="-82" y="-222" width="164" height="222" fill="#fffdf7" stroke="#d6ccb8" stroke-width="1.4"/>',
    '<rect x="-74" y="-214" width="73" height="214" fill="#e6ebdd"/><rect x="1" y="-214" width="73" height="214" fill="#e6ebdd"/>',
    '<path d="M-64 -202H-11V-118H-64ZM-64 -106H-11V-14H-64ZM11 -202H64V-118H11ZM11 -106H64V-14H11Z" fill="none" stroke="#c5ceb9" stroke-width="2"/>',
    '<circle cx="-6.5" cy="-104" r="2.4" fill="#c9a45c"/><circle cx="6.5" cy="-104" r="2.4" fill="#c9a45c"/>',
  ].join('');

  // Loftlampe med hvid skærm.
  function pendant(x, y, s) {
    const w = 26 * s;
    return `<path d="M${n1(x)} -5V${n1(y - w * 0.8)}" stroke="#6b5a48" stroke-width="${n1(Math.max(1.5, s))}"/>`
      + `<circle cx="${n1(x)}" cy="${n1(y)}" r="${n1(w * 3)}" fill="url(#halo)" opacity=".7"/>`
      + `<path d="M${n1(x - w)} ${n1(y)}Q${n1(x - w * 0.9)} ${n1(y - w * 0.75)} ${n1(x)} ${n1(y - w * 0.85)}Q${n1(x + w * 0.9)} ${n1(y - w * 0.75)} ${n1(x + w)} ${n1(y)}Z" fill="#f7f1e3" stroke="#d3c7b0" stroke-width="1"/>`
      + `<ellipse cx="${n1(x)}" cy="${n1(y)}" rx="${n1(w)}" ry="${n1(w * 0.16)}" fill="#ffe9a8"/>`;
  }

  // Festlokale i forsamlingshus-stil: lyse vægge, malet brystningspanel, høje sprossevinduer og plankegulv.
  // floorY er hvor bagvæggen møder gulvet, s er px pr. cm ved bagvæggen, fan er hvor meget gulvbrædderne spreder sig mod forgrunden.
  function hall({ floorY, s, time = 'day', windows = [], doorX = null, lamps = [], fan = 1.5 }) {
    const eve = time === 'evening';
    let out = `<rect width="${W}" height="${n1(floorY)}" fill="${eve ? 'url(#fest-wall-eve)' : 'url(#wall)'}"/>`;
    const ww = 118 * s; const top = floorY - 268 * s; const bot = floorY - 108 * s; const fr = 5 * s;
    for (const x of windows) {
      out += `<rect x="${n1(x - ww / 2 - fr)}" y="${n1(top - fr)}" width="${n1(ww + 2 * fr)}" height="${n1(bot - top + 2 * fr)}" fill="#fffdf7"/>`
        + `<rect x="${n1(x - ww / 2)}" y="${n1(top)}" width="${n1(ww)}" height="${n1(bot - top)}" fill="${eve ? '#25345f' : '#cfe4ee'}"/>`
        + (eve ? '' : `<path d="M${n1(x - ww / 2)} ${n1(bot)}V${n1(bot - 34 * s)}Q${n1(x - ww / 4)} ${n1(bot - 62 * s)} ${n1(x)} ${n1(bot - 40 * s)}T${n1(x + ww / 2)} ${n1(bot - 48 * s)}V${n1(bot)}Z" fill="#a9cf9a"/>`)
        + `<path d="M${n1(x)} ${n1(top)}V${n1(bot)}M${n1(x - ww / 2)} ${n1(top + (bot - top) / 3)}H${n1(x + ww / 2)}M${n1(x - ww / 2)} ${n1(top + ((bot - top) * 2) / 3)}H${n1(x + ww / 2)}" stroke="#fffdf7" stroke-width="${n1(3.2 * s)}"/>`
        + `<rect x="${n1(x - ww / 2 - fr * 2)}" y="${n1(bot + fr)}" width="${n1(ww + 4 * fr)}" height="${n1(3.4 * s)}" fill="#f1e9d8"/>`;
    }
    const pTop = floorY - 96 * s;
    let seams = '';
    for (let x = 30 * s; x < W; x += 62 * s) seams += `M${n1(x)} ${n1(pTop + 8 * s)}V${n1(floorY - 10 * s)}`;
    out += `<rect y="${n1(pTop)}" width="${W}" height="${n1(96 * s)}" fill="${eve ? '#c3cab4' : '#d3dbc8'}"/>`
      + `<path d="${seams}" stroke="${eve ? '#adb69e' : '#bcc6b0'}" stroke-width="${n1(1.4 * s)}" fill="none"/>`
      + `<rect y="${n1(pTop - 3 * s)}" width="${W}" height="${n1(5 * s)}" fill="${eve ? '#adb69e' : '#bcc6b0'}"/>`;
    out += `<rect y="${n1(floorY)}" width="${W}" height="${n1(H - floorY)}" fill="${eve ? '#bd8f61' : '#c9a071'}"/>`;
    let planks = '';
    for (let x = -600; x <= 1800; x += 24 * s) planks += `M${n1(x)} ${n1(floorY)}L${n1(600 + (x - 600) * fan)} ${H}`;
    out += `<path d="${planks}" stroke="#8d6542" stroke-opacity=".3" stroke-width="1.6" fill="none"/>`
      + `<rect y="${n1(floorY - 7 * s)}" width="${W}" height="${n1(7 * s)}" fill="${eve ? '#9fa991' : '#aeb8a1'}"/>`
      + `<path d="M0 ${n1(floorY)}H${W}" stroke="#8d6542" stroke-width="${n1(Math.max(2, 1.6 * s))}"/>`;
    if (doorX != null) out += at(doorX, floorY, s, INDERDOER);
    for (const [x, y, ls] of lamps) out += pendant(x, y, ls || s);
    return out;
  }

  // Løvtræ: stamme og tre runde kroner. y er jorden.
  const roundTree = (x, y, r, c, trunk = '#5b4636') => `<rect x="${n1(x - r * 0.07)}" y="${n1(y - r * 1.3)}" width="${n1(r * 0.14)}" height="${n1(r * 1.3)}" fill="${trunk}"/>`
    + `<circle cx="${n1(x)}" cy="${n1(y - r * 1.95)}" r="${n1(r)}" fill="${c}"/><circle cx="${n1(x - r * 0.6)}" cy="${n1(y - r * 1.5)}" r="${n1(r * 0.72)}" fill="${c}"/><circle cx="${n1(x + r * 0.62)}" cy="${n1(y - r * 1.55)}" r="${n1(r * 0.7)}" fill="${c}"/>`;

  // Klippet hæk med let bølget top.
  function hedge(x1, x2, yTop, yBot, c, bump = 46) {
    let d = `M${x1} ${yBot}V${yTop}`;
    for (let x = x1; x < x2; x += bump) d += `q${bump / 2} ${-bump * 0.14} ${bump} 0`;
    return `<path d="${d}V${yBot}Z" fill="${c}"/>`;
  }

  // Lyskæde mellem to punkter: ledning, pærer og blødt skær (samme udtryk som h.stringLights).
  function strand(x1, y1, x2, y2, n, sag, { r = 6, halo = 24, color = '#ffe7a0' } = {}) {
    const pts = along(x1, y1, x2, y2, n, sag);
    const wire = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${n1(x)} ${n1(y)}`).join('');
    const lit = pts.slice(1, -1).map(([x, y]) => [x, y + r + 3]);
    return `<path d="${wire}" fill="none" stroke="#2b2b2b" stroke-width="2"/>`
      + `<g fill="url(#halo)">${lit.map(([x, y]) => `<circle cx="${n1(x)}" cy="${n1(y)}" r="${halo}"/>`).join('')}</g>`
      + bulbs(lit, color, r);
  }

  // ---------- 5. Billederne ----------

  // Forsidens billede. Venstre ~45 % ligger under overskriften på skærm og nederste ~40 % på mobil,
  // og på brede skærme beskæres top og bund – derfor ligger motivet til højre i et bånd midt i billedet.
  function forsideHero() {
    const rnd = rng(5);
    const s = 1.6;
    let o = `<rect width="${W}" height="${H}" fill="#2f4a2e"/><rect width="${W}" height="540" fill="url(#evening)"/>`;
    o += dots(rnd, 46, (a, b) => [a * W, b * 230], ['#fff'], [0.7, 1.9], 0.7);
    // baggrund: træer, villa og hæk
    o += roundTree(60, 440, 80, '#263a36') + roundTree(560, 440, 64, '#2a3f38') + roundTree(1100, 445, 96, '#263a36') + roundTree(960, 440, 50, '#2a3f38');
    o += at(150, 163, 0.6, house({ x: 0, y: 170, w: 480, h: 300, wall: '#a5563f', roof: '#2e2428', lit: '#ffd98a' }));
    o += hedge(0, W, 404, 470, '#2c4634');
    o += grass(462, '#3d5a3a', '#2f4a2e');
    // trædesten hen til bordet
    o += '<g fill="#5a7354" opacity=".75"><ellipse cx="150" cy="876" rx="44" ry="13"/><ellipse cx="252" cy="816" rx="38" ry="11"/><ellipse cx="348" cy="768" rx="33" ry="9.5"/><ellipse cx="438" cy="732" rx="28" ry="8"/><ellipse cx="520" cy="706" rx="24" ry="7"/><ellipse cx="590" cy="690" rx="20" ry="6"/></g>';
    o += '<ellipse cx="900" cy="684" rx="590" ry="118" fill="url(#fest-pool)"/>';
    // blomsterbuen bag bordet
    o += bue(830, 596, 1.25);
    // lyskæder fra husets gavl ud over haven
    o += strand(330, 246, -30, 204, 9, 20) + strand(330, 246, 1230, 144, 22, 46) + strand(-30, 154, 1230, 230, 30, 74);
    // langbordet med dug og hørløber (begynder til højre for overskriften og fortsætter ud af billedet)
    const yTop = 524; const yFront = 548; const yGround = yFront + 75 * s; const x1 = 630; const x2 = W + 60;
    const drop = 36 * s; // dugen hænger 36 cm ned
    o += `<ellipse cx="950" cy="${yGround + 2}" rx="390" ry="16" fill="#16241a" opacity=".45"/>`;
    for (const x of [656, 890, 1124]) o += `<rect x="${x}" y="${yFront + 40}" width="9" height="${n1(yGround - yFront - 40)}" fill="#3d2f24"/>`;
    o += `<rect x="${x1}" y="${yFront}" width="${x2 - x1}" height="${n1(drop)}" fill="${C.clothSide}"/>`;
    let folds = '';
    for (let x = x1 + 48; x < W; x += 84) folds += `M${x} ${yFront + 7}V${n1(yFront + drop - 5)}`;
    o += `<path d="${folds}" stroke="${C.clothFold}" stroke-width="2" fill="none"/>`;
    o += `<path d="M${x1 + 12} ${yTop}H${x2}V${yFront}H${x1}Z" fill="${C.cloth}"/>`;
    o += `<path d="M${x1 + 40} ${yTop + 6}H${x2}V${yFront - 6}H${x1 + 34}Z" fill="${C.linen}"/>`;
    for (const x of [698, 962]) o += lanterne(x, yTop + 13, s * 1.25);
    for (const x of [830, 1096]) o += bordpynt(x, yTop + 13, s);
    // lanterner i græsset
    o += lanterne(1012, 730, 2.6) + lanterne(1080, 752, 2.0) + lanterne(676, 712, 1.9);
    return defs() + o;
  }

  function borddekoration() {
    const s = 11.5;
    // uskarp baggrund: festlokalet om aftenen
    let o = '<g filter="url(#fest-blur)"><rect x="-40" y="-40" width="1280" height="760" fill="url(#fest-wall-eve)"/>'
      + '<rect x="110" y="-40" width="330" height="420" fill="#fffdf7"/><rect x="130" y="-40" width="290" height="400" fill="#25345f"/><path d="M275 -40V360M130 140H420" stroke="#fffdf7" stroke-width="14"/>'
      + '<rect x="-40" y="440" width="1280" height="260" fill="#c3cab4"/><rect x="-40" y="428" width="1280" height="16" fill="#adb69e"/>'
      + '<circle cx="930" cy="150" r="150" fill="url(#halo)"/><path d="M860 150Q870 90 930 84Q990 90 1000 150Z" fill="#f7f1e3"/><ellipse cx="930" cy="150" rx="70" ry="12" fill="#ffe9a8"/><path d="M930 -40V86" stroke="#6b5a48" stroke-width="5"/></g>';
    // bordet med dug og hørløber
    o += `<path d="M-100 705A1000 135 0 0 0 1300 705V910H-100Z" fill="${C.clothSide}"/>`;
    o += `<path d="M350 835.7A1000 135 0 0 0 850 835.7V910H350Z" fill="${C.linenSide}"/>`;
    o += `<ellipse cx="600" cy="705" rx="1000" ry="135" fill="${C.cloth}" stroke="#e4dac6" stroke-width="4"/>`;
    o += `<path d="M395 573.9A1000 135 0 0 1 805 573.9L850 835.7A1000 135 0 0 1 350 835.7Z" fill="${C.linen}"/>`;
    o += `<path d="M412 575L370 836M788 575L830 836" stroke="${C.linenEdge}" stroke-opacity=".7" stroke-width="2.5" stroke-dasharray="10 7" fill="none"/>`;
    // kuverter i kanten af billedet
    for (const x of [95, 1105]) {
      o += `<ellipse cx="${x}" cy="752" rx="175" ry="48" fill="#fffdf8" stroke="#d5cab6" stroke-width="3"/><ellipse cx="${x}" cy="750" rx="118" ry="31" fill="none" stroke="#e6ddcb" stroke-width="3"/>`;
    }
    // vinglas ved kuverterne
    for (const x of [262, 938]) {
      o += `<ellipse cx="${x}" cy="700" rx="36" ry="8" fill="#fff" fill-opacity=".35" stroke="#fff" stroke-opacity=".8" stroke-width="2.5"/><path d="M${x} 700V596" stroke="#fff" stroke-opacity=".8" stroke-width="5"/>`
        + `<path d="M${x - 38} 470Q${x - 42} 566 ${x} 596Q${x + 42} 566 ${x + 38} 470Z" fill="#fff" fill-opacity=".3" stroke="#fff" stroke-opacity=".8" stroke-width="2.5"/><ellipse cx="${x}" cy="470" rx="38" ry="7" fill="#fff" fill-opacity=".25" stroke="#fff" stroke-opacity=".8" stroke-width="2.5"/>`;
    }
    o += bordpynt(600, 706, s);
    return defs() + o;
  }

  function velkomstskilt() {
    const s = 3.5; const gy = 792;
    let o = `<rect width="${W}" height="${H}" fill="url(#fest-brick)"/>`;
    o += `<rect y="${gy - 98}" width="${W}" height="98" fill="#8f857a"/><rect y="${gy - 98}" width="${W}" height="8" fill="#a39a8e"/>`;
    o += at(335, gy, s, YDERDOER);
    o += `<rect y="${gy}" width="${W}" height="${H - gy}" fill="#c2b6a4"/><path d="M0 ${gy + 36}H${W}M0 ${gy + 78}H${W}M90 ${gy}V${gy + 36}M330 ${gy + 36}V${gy + 78}M520 ${gy}V${gy + 36}M760 ${gy + 36}V${gy + 78}M980 ${gy}V${gy + 36}M1130 ${gy + 36}V${gy + 78}M200 ${gy + 78}V${H}M640 ${gy + 78}V${H}M1040 ${gy + 78}V${H}" stroke="#a89c8a" stroke-width="3" fill="none"/>`;
    o += at(335, gy, s, TRIN);
    o += skilt(885, gy + 46, s);
    o += lanterne(705, gy + 60, 5.4) + lanterne(1062, gy + 52, 4.3) + lanterne(1128, gy + 78, 3.3);
    return defs(brickPattern(s)) + o;
  }

  function fotobaggrundScene() {
    const s = 1.811; // samme målestok som h.person: 326 px = 1,8 m
    let o = hall({ floorY: 752, s, time: 'evening', windows: [150, 1050], lamps: [[330, 140, 2.2], [870, 140, 2.2]] });
    o += fotobaggrund(600, 774, s);
    o += person(508, 814) + person(672, 820);
    return defs() + o;
  }

  function bryllupsbue() {
    const sf = 1.35; const gy = 664; // facadens målestok og sokkellinje; buen står nærmere beskueren
    let o = `<rect width="${W}" height="${H}" fill="url(#day)"/>`;
    // gavlen på festlokalet
    o += `<path d="M-80 296L600 -330L1280 296V${gy}H-80Z" fill="url(#fest-brick)"/>`;
    o += '<path d="M-80 296L600 -330L1280 296" fill="none" stroke="#3a2a2a" stroke-width="30"/><path d="M-80 310L600 -316L1280 310" fill="none" stroke="#f3ece0" stroke-width="12"/>';
    o += '<circle cx="600" cy="150" r="54" fill="#f3ece0"/><circle cx="600" cy="150" r="42" fill="#cfe0e6"/><path d="M600 108V192M558 150H642" stroke="#f3ece0" stroke-width="6"/>';
    for (const x of [188, 1012]) {
      o += `<rect x="${x - 88}" y="346" width="176" height="208" fill="#f3ece0"/><rect x="${x - 77}" y="357" width="154" height="186" fill="#cfe0e6"/><path d="M${x} 357V543M${x - 77} 419H${x + 77}M${x - 77} 481H${x + 77}" stroke="#f3ece0" stroke-width="6"/><rect x="${x - 96}" y="554" width="192" height="9" fill="#e3dacb"/>`;
    }
    o += `<rect y="${gy - 30}" width="${W}" height="30" fill="#8f857a"/>`;
    o += at(600, gy, sf, YDERDOER);
    // forplads: græs og flisegang gennem buen hen til døren
    o += `<rect y="${gy}" width="${W}" height="${H - gy}" fill="#8fb573"/><path d="M0 ${gy + 96}Q600 ${gy + 62} 1200 ${gy + 96}V${H}H0Z" fill="#82aa66"/>`;
    o += `<path d="M500 ${gy}H700L850 ${H}H350Z" fill="#e0d3ba"/>`;
    let joints = `M566 ${gy}L516 ${H}M634 ${gy}L684 ${H}`;
    for (const dy of [26, 60, 104, 160]) { const hw = 100 + (dy / (H - gy)) * 150; joints += `M${n1(600 - hw)} ${gy + dy}H${n1(600 + hw)}`; }
    o += `<path d="${joints}" stroke="#c9bb9f" stroke-width="2.5" fill="none"/><path d="M490 ${gy + 16}L350 ${H}M710 ${gy + 16}L850 ${H}" stroke="#c2b497" stroke-width="5"/>`;
    o += at(600, gy, sf, TRIN);
    for (const [x, r] of [[372, 42], [828, 42], [70, 34], [1130, 34]]) o += `<ellipse cx="${x}" cy="${gy + 6}" rx="${r * 1.1}" ry="9" fill="#3a2a1a" opacity=".18"/><circle cx="${x}" cy="${gy - r + 8}" r="${r}" fill="#4f7d55"/><circle cx="${x - r * 0.3}" cy="${gy - r * 1.25 + 8}" r="${r * 0.5}" fill="#5f8f66"/>`;
    o += bue(600, 806, 1.811);
    o += person(886, 816);
    return defs(brickPattern(sf)) + o;
  }

  function bryllupsbueHave() {
    const rnd = rng(77);
    let o = `<rect width="${W}" height="470" fill="url(#day)"/>`;
    o += roundTree(1010, 400, 96, '#7fae6b') + roundTree(1160, 400, 70, '#6c9f62') + roundTree(520, 395, 60, '#86b674') + roundTree(-10, 400, 80, '#6c9f62');
    o += at(96, 148, 0.56, house({ x: 0, y: 170, w: 480, h: 300, wall: '#ead9a6', roof: '#9b4a3a', lit: '#cfe4ee' }));
    o += hedge(0, W, 352, 450, '#4f8454');
    o += grass(440, '#93bd72', '#86b266');
    // midtergang med kronblade
    o += '<path d="M520 572H680L850 900H350Z" fill="#a9cc88"/>';
    let petals = '';
    for (let i = 0; i < 70; i++) {
      const t = rnd(); const y = 586 + t * 304; const half = 70 + t * 160;
      const x = 600 + (rnd() * 2 - 1) * half; const r = 2.5 + t * 3;
      petals += `<ellipse cx="${n1(x)}" cy="${n1(y)}" rx="${n1(r * 1.5)}" ry="${n1(r * 0.8)}" fill="${['#f7d3cf', '#fbf0de', '#eeb0b3'][i % 3]}" transform="rotate(${Math.round(rnd() * 180)} ${n1(x)} ${n1(y)})"/>`;
    }
    o += petals;
    o += bue(600, 572, 1.6);
    // to korte stolerækker på hver side af midtergangen
    for (const [y, s, x0, dx] of [[664, 1.8, 212, 98], [876, 2.45, 262, 132]]) {
      for (let i = 2; i >= 0; i--) o += at(600 - x0 - i * dx, y, s, HAVESTOL) + at(600 + x0 + i * dx, y, s, HAVESTOL);
    }
    return defs() + o;
  }

  function konfirmationBorde() {
    let o = hall({ floorY: 330, s: 1.15, time: 'day', windows: [135, 395, 655], doorX: 1050, lamps: [[250, 92, 1.7], [600, 92, 1.7], [950, 92, 1.7]], fan: 1.55 });
    o += skilt(890, 348, 1.2);
    // otte borde i rækker på 3, 2 og 3 – de forreste er tættest på og derfor størst
    for (const x of [150, 428, 706]) o += roundTable(x, 452, 1.2, { k: 0.3 });
    for (const x of [395, 805]) o += roundTable(x, 612, 1.48, { k: 0.34 });
    for (const x of [200, 600, 1000]) o += roundTable(x, 800, 1.7, { k: 0.38 });
    return defs() + o;
  }

  function festpakkeFotobaggrund() {
    let o = hall({ floorY: 346, s: 1.15, time: 'evening', windows: [140], doorX: 1046, lamps: [[300, 86, 1.7], [900, 86, 1.7]], fan: 1.6 });
    o += fotobaggrund(600, 360, 1.15);
    o += skilt(790, 364, 1.2);
    // otte borde i rækker på 2, 4 og 2, så der er fri plads foran fotobaggrunden
    for (const x of [215, 985]) o += roundTable(x, 444, 1.14, { k: 0.3 });
    for (const x of [150, 450, 750, 1050]) o += roundTable(x, 588, 1.3, { k: 0.34 });
    for (const x of [300, 900]) o += roundTable(x, 792, 1.75, { k: 0.38 });
    return defs() + o;
  }

  function bryllupspakke() {
    let o = `<rect width="${W}" height="450" fill="url(#fest-golden)"/>`;
    o += roundTree(120, 380, 90, '#6f9a62') + roundTree(980, 380, 100, '#79a56a') + roundTree(1150, 385, 70, '#6f9a62') + roundTree(620, 375, 56, '#82ad70');
    o += at(300, 150, 0.5, house({ x: 0, y: 170, w: 480, h: 300, wall: '#b9684e', roof: '#3a2a2a', lit: '#ffe3a0' }));
    o += hedge(0, W, 338, 440, '#4c7d52');
    o += grass(430, '#8fb46d', '#82a862');
    // sti fra velkomstområdet gennem buen og hen til bordene
    o += '<path d="M676 466Q652 560 606 648Q520 800 320 900H905Q850 780 794 648Q760 552 724 466Z" fill="#e3d6bd"/>';
    // bordene bagved, under en lyskæde
    o += '<rect x="356" y="262" width="6" height="200" fill="#5b4636"/><rect x="1168" y="262" width="6" height="210" fill="#5b4636"/>';
    o += strand(359, 266, 1171, 266, 26, 40, { r: 4.5, halo: 16 });
    for (const [x, y, s] of [[420, 462, 0.84], [1056, 458, 0.82], [912, 466, 0.86], [446, 536, 1.0], [984, 542, 1.02], [1140, 554, 1.06]]) o += roundTable(x, y, s, { k: 0.26, plates: false });
    o += bue(700, 648, 1.45);
    // velkomstområdet forrest
    for (const [x, y, s] of [[572, 706, 2.5], [846, 722, 2.6], [520, 792, 3.2], [912, 818, 3.3]]) o += lanterne(x, y, s);
    o += skilt(250, 852, 3.1);
    o += lanterne(410, 870, 4.7) + lanterne(88, 874, 3.9);
    return defs() + o;
  }

  return {
    'forside-hero': ['Aften i en villahave: langbord med borddekorationer og lanterner under lyskæder, blomsterbue i baggrunden', forsideHero()],
    'borddekoration': ['Borddekoration på et dækket bord: lanterne med LED-lys, lille vase med blomster og bordløber i hør', borddekoration()],
    'velkomstskilt': ['Velkomstskilt på staffeli ved indgangsdøren med tre lanterner ved foden', velkomstskilt()],
    'fotobaggrund': ['Fotobaggrund med blomster og lyskæder i et festlokale, to personer foran som skala', fotobaggrundScene()],
    'bryllupsbue': ['Bryllupsbue med blomster foran indgangsdøren til et festlokale, en person ved siden af som skala', bryllupsbue()],
    'bryllupsbue-have': ['Bryllupsbue med blomster på en græsplæne, stillet op til vielse med to korte stolerækker', bryllupsbueHave()],
    'konfirmation-borde': ['Otte dækkede borde i et festlokale set lidt oppefra, en borddekoration på hvert bord og et velkomstskilt ved døren', konfirmationBorde()],
    'festpakke-fotobaggrund': ['Festlokale med fotobaggrund for enden og otte dækkede borde med borddekorationer foran', festpakkeFotobaggrund()],
    'bryllupspakke': ['Velkomstskilt med lanterner forrest, blomsterbue bagved og dækkede borde med borddekorationer længere tilbage i haven', bryllupspakke()],
  };
};
