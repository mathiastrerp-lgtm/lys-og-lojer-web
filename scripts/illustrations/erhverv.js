'use strict';
// Erhvervsbillederne: caféindgang, butiksvindue og reception i fire årstider samt
// produktbillederne til det, der står ved indgangen.
//
// - Hvert sted tegnes af ÉN funktion (indgang, vindue, reception), der får årstiden.
//   Mur, dør, ruder, skilt og møbler er derfor ens i alle fire billeder; kun pynt,
//   lys, vejr og underlag skifter.
// - Plantekummer, dørkranse, blomsterguirlande og grantræer er de samme hjælpere i
//   galleriet og på produktbillederne (planter, doorWreath, frameGarland, firPot).
// - Mål: 1 enhed = 5 mm (200 pr. meter), når en hjælper tegnes med s = 1.
// - Egen tilfældighed med fast frø (rng), så billederne ikke afhænger af h.rnd.

module.exports = (h) => {
  const { W, H } = h;
  const TAU = Math.PI * 2;
  const SEASONS = ['foraar', 'sommer', 'efteraar', 'jul'];
  const n = (v) => String(Math.round(v * 10) / 10);

  // ---------- Værktøj ----------

  const rng = (seed) => {
    let s = (seed * 9973 + 12345) % 2147483647;
    const next = () => (s = (s * 16807) % 2147483647) / 2147483647;
    next(); next();
    return next;
  };

  const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const mix = (a, b, k) => `#${rgb(a).map((v, i) => Math.round(v + (rgb(b)[i] - v) * k).toString(16).padStart(2, '0')).join('')}`;
  const plain = (c) => c;
  // Dagslys pr. årstid: farve, der blandes i alt, og hvor meget.
  const OUTDOOR = { foraar: ['#d9ebf7', 0.1], sommer: ['#ffe2a0', 0.09], efteraar: ['#8a5a3c', 0.21], jul: ['#18214a', 0.56], skumring: ['#2a3a7a', 0.6] };
  const INDOOR = { foraar: ['#e6f0f5', 0.05], sommer: ['#fff0c4', 0.1], efteraar: ['#b07c4c', 0.18], jul: ['#8a5a20', 0.3] };
  const toner = (table, season, f = 1) => (c) => mix(c, table[season][0], table[season][1] * f);

  // Samler flader og streger pr. lag og farve, så hver farve kun bliver til ét <path>.
  function painter(t = plain) {
    const z = [];
    const put = (i, k, d) => { const m = z[i] || (z[i] = new Map()); m.set(k, (m.get(k) || '') + d); };
    return {
      fill(i, c, d) { put(i, `f${c}`, d); },
      line(i, c, w, d, dash) { put(i, `s${c}|${w}|${dash || ''}`, d); },
      svg() {
        let o = '';
        for (const m of z) {
          if (!m) continue;
          for (const [k, d] of m) {
            if (k[0] === 'f') { o += `<path d="${d}" fill="${t(k.slice(1))}"/>`; continue; }
            const [c, w, dash] = k.slice(1).split('|');
            o += `<path d="${d}" fill="none" stroke="${t(c)}" stroke-width="${w}" stroke-linecap="round"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`;
          }
        }
        return o;
      },
    };
  }

  // Stumper til stier. Alle løber samme vej rundt, så de kan lægges sammen i ét <path>.
  const dot = (x, y, r) => `M${n(x - r)} ${n(y)}a${n(r)} ${n(r)} 0 1 0 ${n(r * 2)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-r * 2)} 0Z`;
  const oval = (x, y, rx, ry) => `M${n(x - rx)} ${n(y)}a${n(rx)} ${n(ry)} 0 1 0 ${n(rx * 2)} 0a${n(rx)} ${n(ry)} 0 1 0 ${n(-rx * 2)} 0Z`;
  const leafD = (x, y, len, wid, a) => {
    const hx = (Math.cos(a) * len) / 2, hy = (Math.sin(a) * len) / 2, px = -Math.sin(a) * wid, py = Math.cos(a) * wid;
    return `M${n(x - hx)} ${n(y - hy)}q${n(hx + px)} ${n(hy + py)} ${n(hx * 2)} ${n(hy * 2)}q${n(-hx - px)} ${n(-hy - py)} ${n(-hx * 2)} ${n(-hy * 2)}z`;
  };
  const flowerD = (x, y, r, k, a0 = 0) => {
    let d = '';
    for (let i = 0; i < k; i++) {
      const a = a0 + (i / k) * TAU;
      d += leafD(x + Math.cos(a) * r * 0.52, y + Math.sin(a) * r * 0.52, r, r * 0.62 * (6 / k + 0.4), a);
    }
    return d;
  };

  const place = (x, y, s, body) => `<g transform="translate(${n(x)} ${n(y)}) scale(${s})">${body}</g>`;
  const shadow = (rx, ry = 7, o = 0.16, x = 0) => `<ellipse cx="${x}" cy="1" rx="${rx}" ry="${ry}" fill="#000" opacity="${o}"/>`;
  // Personen fra hovedscriptet (326 enheder = 1,8 m) i samme mål som resten af tegningen.
  // Kun silhuetten skaleres; mærket »1,8 m« beholder hovedscriptets størrelse og plads under
  // fødderne, så det ikke fylder mere her end på de øvrige produktbilleder.
  function human(x, y, s) {
    const label = (h.person(Math.round(x), Math.round(y)).match(/<text[\s\S]*$/) || [''])[0];
    return place(x, y, ((s * 200) / 181.1).toFixed(3), h.person(0, 0, '').replace(/\s*<text[\s\S]*$/, '')) + label;
  }

  // ---------- Blomster og småting ----------

  const heads = {
    tulip(P, x, y, r, c) {
      P.fill(2, c, `M${n(x - r)} ${n(y - r * 0.9)}Q${n(x - r * 1.15)} ${n(y + r)} ${n(x)} ${n(y + r)}Q${n(x + r * 1.15)} ${n(y + r)} ${n(x + r)} ${n(y - r * 0.9)}L${n(x + r * 0.45)} ${n(y - r * 0.25)}L${n(x)} ${n(y - r * 1.15)}L${n(x - r * 0.45)} ${n(y - r * 0.25)}Z`);
    },
    daff(P, x, y, r) {
      P.fill(2, '#ffd84d', flowerD(x, y, r, 6, 0.5));
      P.fill(3, '#f29a1f', dot(x, y, r * 0.42));
      P.fill(4, '#ffc94f', dot(x, y, r * 0.2));
    },
    daisy(P, x, y, r, c = '#fffaf0') {
      P.fill(2, c, flowerD(x, y, r, 9, x));
      P.fill(3, '#f2b233', dot(x, y, r * 0.36));
    },
    rose(P, x, y, r, c) {
      P.fill(2, c, dot(x, y, r));
      P.fill(3, mix(c, '#8a3a4a', 0.2), dot(x + r * 0.08, y + r * 0.1, r * 0.62));
      P.fill(4, mix(c, '#8a3a4a', 0.42), dot(x + r * 0.12, y + r * 0.14, r * 0.26));
    },
    dahlia(P, x, y, r, c) {
      P.fill(2, c, flowerD(x, y, r, 11, y));
      P.fill(3, mix(c, '#4a1f1a', 0.35), dot(x, y, r * 0.4));
    },
  };

  function head(P, kind, x, y, hs, c, a, r) {
    if (kind === 'tulip') heads.tulip(P, x, y - hs * 0.4, hs * 0.8, c);
    else if (kind === 'daff') heads.daff(P, x, y, hs);
    else if (kind === 'daisy') heads.daisy(P, x, y, hs * 0.9);
    else if (kind === 'rose') heads.rose(P, x, y, hs * 0.85, c);
    else if (kind === 'dahlia') heads.dahlia(P, x, y, hs, c);
    else if (kind === 'spike') P.line(2, c, n(hs * 0.62), `M${n(x - Math.sin(a) * hs * 3)} ${n(y + Math.cos(a) * hs * 3)}L${n(x)} ${n(y)}`, `0 ${n(hs * 0.56)}`);
    else if (kind === 'plume') P.fill(2, '#e0cb98', leafD(x, y, hs * 3.4, hs * 0.8, a - Math.PI / 2));
    else if (kind === 'sprig') {
      for (let k = -1; k <= 1; k++) P.fill(2, ['#c2512f', '#e0a03a', '#d9772e'][k + 1], leafD(x + Math.sin(a + k * 0.7) * hs * 0.9, y - Math.cos(a + k * 0.7) * hs * 0.9, hs * 2, hs * 0.9, a + k * 0.7 - Math.PI / 2));
    } else if (kind === 'berry') {
      for (let k = 0; k < 4; k++) P.fill(2, '#b3262e', dot(x + (r() - 0.5) * hs * 1.6, y + (r() - 0.5) * hs * 1.6, hs * 0.32));
    }
  }

  const KINDS = {
    foraar: [['tulip', '#e2607a'], ['daff'], ['tulip', '#f2a0b4'], ['daff'], ['tulip', '#f7ead0'], ['tulip', '#e2607a'], ['daff']],
    sommer: [['daisy'], ['rose', '#e88aa6'], ['spike', '#7f8fd6'], ['rose', '#f3b48a'], ['daisy'], ['spike', '#9a84d0'], ['rose', '#f7efe2']],
    efteraar: [['dahlia', '#d9772e'], ['plume'], ['dahlia', '#a03e3a'], ['sprig'], ['dahlia', '#e0a03a'], ['plume'], ['berry']],
  };

  // Buket: stilke i vifte fra (x, y) med årstidens blomster i spidserne. R er den længste stilk.
  function bouquet(P, x, y, R, season, seed, count = 11, spread = 1.1) {
    const r = rng(seed), kinds = KINDS[season], hs = Math.max(7, Math.min(20, R * 0.13));
    const green = season === 'efteraar' ? '#7d7a3c' : '#4f8a45';
    for (let i = 0; i < 6; i++) {
      const a = -1.3 + (2.6 * i) / 5;
      P.fill(0, i % 2 ? '#5c9a48' : green, leafD(x + Math.sin(a) * R * 0.2, y - Math.cos(a) * R * 0.2 - R * 0.03, R * 0.38, R * 0.12, a - Math.PI / 2));
    }
    for (let i = 0; i < count; i++) {
      const [kind, c] = kinds[(i * 3 + seed) % kinds.length];
      const a = (-spread + (2 * spread * (i + 0.5)) / count + (r() - 0.5) * 0.2) * (kind === 'spike' || kind === 'plume' ? 0.6 : 1);
      const len = R * (0.6 + 0.4 * r()) * (1 - (0.22 * Math.abs(a)) / spread) * (kind === 'spike' ? 1.12 : 1);
      const tx = x + Math.sin(a) * len, ty = y - Math.cos(a) * len;
      P.line(1, kind === 'plume' ? '#b99a5e' : green, n(Math.max(2, hs * 0.22)), `M${n(x)} ${n(y)}Q${n(x + Math.sin(a * 0.5) * len * 0.5)} ${n(y - Math.cos(a * 0.5) * len * 0.55)} ${n(tx)} ${n(ty)}`);
      head(P, kind, tx, ty, hs * (0.85 + r() * 0.3), c, a, r);
    }
  }

  const vase = (x, y, w, hh, c, t = plain) => `<path d="M${n(x - w * 0.3)} ${n(y - hh)}Q${n(x - w * 0.72)} ${n(y - hh * 0.45)} ${n(x - w * 0.36)} ${n(y)}H${n(x + w * 0.36)}Q${n(x + w * 0.72)} ${n(y - hh * 0.45)} ${n(x + w * 0.3)} ${n(y - hh)}Z" fill="${t(c)}"/><path d="M${n(x - w * 0.3)} ${n(y - hh)}h${n(w * 0.6)}" stroke="${t(mix(c, '#000000', 0.2))}" stroke-width="${n(Math.max(2, w * 0.06))}"/>`;
  const pot = (x, y, w, hh, c, t = plain) => `<path d="M${n(x - w / 2)} ${n(y - hh)}H${n(x + w / 2)}L${n(x + w * 0.38)} ${n(y)}H${n(x - w * 0.38)}Z" fill="${t(c)}"/><rect x="${n(x - w * 0.56)}" y="${n(y - hh * 1.14)}" width="${n(w * 1.12)}" height="${n(hh * 0.22)}" rx="2" fill="${t(mix(c, '#ffffff', 0.2))}"/>`;

  // Vase eller krukke med en buket i.
  function potted(x, y, w, hh, c, R, season, seed, count, t = plain, kind = 'vase') {
    const P = painter(t);
    bouquet(P, x, y - hh * (kind === 'vase' ? 0.98 : 1.1), R, season, seed, count);
    return P.svg() + (kind === 'vase' ? vase : pot)(x, y, w, hh, c, t);
  }

  // Lyngtue: mørk bund og vifte af perlede aks.
  function heather(P, x, y, R, c, r) {
    P.fill(0, '#4d6b45', oval(x, y - R * 0.16, R * 0.62, R * 0.3));
    for (let i = 0; i < 9; i++) {
      const a = -1.05 + (2.1 * i) / 8 + (r() - 0.5) * 0.12, len = R * (0.72 + r() * 0.28);
      P.line(1, c, n(R * 0.17), `M${n(x + Math.sin(a) * R * 0.2)} ${n(y - Math.cos(a) * R * 0.2)}L${n(x + Math.sin(a) * len)} ${n(y - Math.cos(a) * len)}`, `0 ${n(R * 0.17)}`);
    }
  }
  function heatherPot(x, y, w, c, seed, t = plain) {
    const P = painter(t);
    heather(P, x, y - w * 0.8, w * 0.95, c, rng(seed));
    return P.svg() + pot(x, y, w, w * 0.72, '#b56f4c', t);
  }

  // Lille græskar uden ansigt. (x, y) er midten af bunden.
  function miniPumpkin(P, x, y, r, c = '#e8832e') {
    const cy = y - r * 0.78;
    P.fill(2, mix(c, '#7a3a12', 0.18), oval(x - r * 0.48, cy, r * 0.58, r * 0.76) + oval(x + r * 0.48, cy, r * 0.58, r * 0.76));
    P.fill(3, c, oval(x, cy, r * 0.6, r * 0.8));
    P.line(4, '#5c6b34', n(Math.max(2.5, r * 0.16)), `M${n(x)} ${n(cy - r * 0.78)}q${n(r * 0.05)} ${n(-r * 0.3)} ${n(r * 0.28)} ${n(-r * 0.36)}`);
  }

  const eggS = (x, y, rx, c, band = '#ffffff', rot = 0) => `<g transform="rotate(${rot} ${n(x)} ${n(y)})"><ellipse cx="${n(x)}" cy="${n(y)}" rx="${n(rx)}" ry="${n(rx * 1.3)}" fill="${c}"/><path d="M${n(x - rx * 0.95)} ${n(y)}q${n(rx * 0.48)} ${n(-rx * 0.4)} ${n(rx * 0.95)} 0t${n(rx * 0.95)} 0" stroke="${band}" stroke-width="${n(Math.max(2, rx * 0.22))}" fill="none"/></g>`;

  // Grene i en vase med små blomster langs grenene; eggCols giver ophængte æg.
  function branches(P, x, y, R, seed, cols, eggCols) {
    const r = rng(seed);
    let eggs = '';
    for (let i = 0; i < 7; i++) {
      const a = -0.85 + (1.7 * i) / 6 + (r() - 0.5) * 0.15, len = R * (0.7 + r() * 0.3), bend = (r() - 0.5) * 0.5;
      const tx = x + Math.sin(a) * len, ty = y - Math.cos(a) * len;
      const qx = x + Math.sin(a + bend) * len * 0.55, qy = y - Math.cos(a + bend) * len * 0.55;
      const at = (u) => [(1 - u) * (1 - u) * x + 2 * (1 - u) * u * qx + u * u * tx, (1 - u) * (1 - u) * y + 2 * (1 - u) * u * qy + u * u * ty];
      P.line(0, '#7a5a3a', n(Math.max(2.5, R * 0.016)), `M${n(x)} ${n(y)}Q${n(qx)} ${n(qy)} ${n(tx)} ${n(ty)}`);
      const [sx, sy] = at(0.55), sa = a + (i % 2 ? 0.6 : -0.6);
      P.line(0, '#7a5a3a', n(Math.max(2, R * 0.011)), `M${n(sx)} ${n(sy)}L${n(sx + Math.sin(sa) * len * 0.28)} ${n(sy - Math.cos(sa) * len * 0.28)}`);
      for (let k = 2; k <= 9; k++) {
        const [bx, by] = k === 9 ? [sx + Math.sin(sa) * len * 0.28, sy - Math.cos(sa) * len * 0.28] : at(k / 8);
        P.fill(2, cols[(i + k) % cols.length], dot(bx + (r() - 0.5) * R * 0.05, by + (r() - 0.5) * R * 0.05, R * (0.022 + r() * 0.014)));
      }
      if (eggCols) {
        const [ex, ey] = at(0.62 + r() * 0.3), drop = R * (0.09 + r() * 0.08), rx = R * 0.042;
        P.line(1, '#b9a98f', 1.5, `M${n(ex)} ${n(ey)}v${n(drop)}`);
        eggs += eggS(ex, ey + drop + rx * 1.3, rx, eggCols[i % eggCols.length], '#ffffff', (i % 3 - 1) * 8);
      }
    }
    return eggs;
  }

  // ---------- Produkterne ----------

  // Plantekumme 50 × 50 cm i træ med årstidens planter. (x, y) er midten af bunden;
  // v = 0/1 er sættets to kummer (spejlvendt, så de passer på hver sin side af en dør).
  function planter(x, y, s, season, v = 0, t = plain) {
    const r = rng(40 + v * 7 + SEASONS.indexOf(season) * 31);
    const m = v ? -1 : 1, y0 = -100;
    const P = painter(t);
    let extra = '';
    if (season === 'foraar') {
      P.fill(0, '#4f8a45', oval(0, y0, 47, 9));
      for (let i = 0; i < 14; i++) {
        const x0 = -39 + i * 6 + (r() - 0.5) * 4, lean = x0 * 0.45 + (r() - 0.5) * 24, hh = 50 + r() * 55;
        P.line(0, i % 2 ? '#5c9a48' : '#467d3c', 5, `M${n(x0)} ${y0}Q${n(x0 + lean * 0.15)} ${n(y0 - hh * 0.6)} ${n(x0 + lean)} ${n(y0 - hh)}`);
      }
      [[-42, 58, '#e2607a'], [-28, 86], [-13, 110, '#f2a0b4'], [3, 82], [17, 114, '#e2607a'], [31, 88], [43, 62, '#f7ead0'], [-5, 52], [23, 50, '#f2a0b4'], [-24, 48, '#f7ead0']].forEach(([hx, hh, c]) => {
        const px = hx * m + (r() - 0.5) * 6, py = y0 - hh - (r() - 0.5) * 8;
        P.line(1, '#4f8a45', 3.5, `M${n(px * 0.6)} ${y0}Q${n(px * 0.75)} ${n((y0 + py) / 2)} ${n(px)} ${n(py)}`);
        if (c) heads.tulip(P, px, py - 6, 11, c); else heads.daff(P, px, py, 14);
      });
      for (let i = 0; i < 6; i++) { // perlehyacinter forrest
        const px = -38 + i * 15 + (r() - 0.5) * 6;
        P.line(5, '#6f7fd1', 7, `M${n(px)} ${y0 - 5}L${n(px + (r() - 0.5) * 6)} ${y0 - 26}`, '0 6');
      }
    } else if (season === 'sommer') {
      const dome = [[0, -118, 44], [-34, -124, 30], [34, -124, 30], [-16, -158, 28], [18, -160, 28], [-54, -108, 17], [54, -108, 17]];
      for (let i = 0; i < 8; i++) { // lavendel bagest
        const bx = (-42 + i * 12 + (r() - 0.5) * 5) * 0.8, tx = bx * 1.55 + (r() - 0.5) * 8, ty = -205 - r() * 28;
        P.line(0, '#6a9a55', 2.5, `M${n(bx)} -150L${n(tx)} ${n(ty)}`);
        P.line(0, '#8d7fd2', 7, `M${n((bx + tx) / 2)} ${n((ty - 150) / 2)}L${n(tx)} ${n(ty)}`, '0 6.5');
      }
      dome.forEach(([cx, cy, rr], i) => P.fill(1, ['#4f8a45', '#5f9c4f', '#457a3e'][i % 3], dot(cx, cy, rr)));
      const spots = [];
      const pick = (minD) => {
        for (let k = 0; k < 60; k++) {
          const [cx, cy, rr] = dome[Math.floor(r() * 5)], a = r() * TAU, d = r() * rr * 0.85;
          const p = [cx + Math.cos(a) * d, cy + Math.sin(a) * d * 0.9];
          if (p[1] < -108 && spots.every((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) > minD)) { spots.push(p); return p; }
        }
        return null;
      };
      for (let i = 0; i < 9; i++) { const p = pick(21); if (p) heads.daisy(P, p[0], p[1], 10.5); }
      for (let i = 0; i < 8; i++) { const p = pick(17); if (p) heads.rose(P, p[0], p[1], 9, i % 2 ? '#e8739a' : '#f09ab5'); }
      [-36, -10, 18, 40].forEach((vx, i) => { // ranker ud over kanten
        const bx = vx * m, dx = (r() - 0.5) * 14, len = 30 + r() * 26;
        P.line(5, '#4f8a45', 3, `M${n(bx)} ${y0 - 4}q${n(dx * 1.4)} ${n(len * 0.4)} ${n(dx)} ${n(len)}`);
        for (let k = 1; k <= 3; k++) P.fill(6, (k + i) % 2 ? '#63a052' : '#e8739a', dot(bx + (dx * k) / 3 + (k % 2 ? -4 : 4), y0 - 4 + (len * k) / 3, 4.6));
      });
    } else {
      for (let i = 0; i < 8; i++) { // prydgræs bagest
        const a = -0.56 + (1.12 * i) / 7 + (r() - 0.5) * 0.1, len = 82 + r() * 34;
        const tx = Math.sin(a) * len, ty = y0 - Math.cos(a) * len;
        P.line(0, '#b99a5e', 2.5, `M0 ${y0}Q${n(tx * 0.2)} ${n(y0 - len * 0.7)} ${n(tx)} ${n(ty)}`);
        P.fill(0, '#e0cb98', leafD(tx * 0.97, ty + 5, 27, 8, a * 1.25 - Math.PI / 2));
      }
      heather(P, -28 * m, y0 + 2, 42, '#a45c9c', r);
      heather(P, 5 * m, y0 - 2, 46, '#c77ba6', r);
      heather(P, 32 * m, y0 + 2, 38, '#ead9e6', r);
      miniPumpkin(P, -15 * m, y0 + 5, 17, '#e8832e');
      miniPumpkin(P, 24 * m, y0 + 4, 12, '#f0dcae');
      extra = shadow(34, 5, 0.16, -74 * m);
      miniPumpkin(P, -70 * m, 0, 20, '#e2762a');
      miniPumpkin(P, -94 * m, 0, 11, '#f0dcae');
    }
    const box = `<rect x="-46" y="-96" width="92" height="94" fill="${t('#a8835f')}"/>` +
      `<path d="M-46 -73H46M-46 -50H46M-46 -27H46" stroke="${t('#8b6a4b')}" stroke-width="2.5"/>` +
      `<rect x="-50" y="-100" width="9" height="100" fill="${t('#8f6c4c')}"/><rect x="41" y="-100" width="9" height="100" fill="${t('#8f6c4c')}"/>` +
      `<rect x="-52" y="-102" width="104" height="10" rx="2" fill="${t('#c09a72')}"/>`;
    return place(x, y, s, shadow(64) + extra + box + P.svg());
  }

  // Grantræ med lys i krukke, 1,3 m i alt. v = 0/1 er sættets to træer.
  function firPot(x, y, s, v = 0, { t = plain, snow = false, halo = true } = {}) {
    const m = v ? -1 : 1;
    let o = shadow(54);
    if (halo) o += '<ellipse cx="0" cy="-176" rx="120" ry="130" fill="url(#halo)" opacity=".75"/>';
    o += `<rect x="-6" y="-100" width="12" height="22" fill="${t('#6b4a30')}"/><path d="M-40 -74H40L32 0H-32Z" fill="${t('#6d6966')}"/><rect x="-45" y="-84" width="90" height="14" rx="3" fill="${t('#88837d')}"/>`;
    const pts = [];
    let caps = '';
    [[-180, -92, 58], [-216, -130, 47], [-246, -170, 36], [-270, -210, 24]].forEach(([top, base, hw], i) => {
      let d = `M0 ${top}L${hw} ${base}`;
      for (let k = 1; k <= 6; k++) d += `L${n(hw - (k * hw) / 3)} ${base - (k % 2 ? 9 : 0)}`;
      o += `<path d="${d}Z" fill="${t(i % 2 ? '#377d52' : '#2c6844')}"/>`;
      const q = top + (base - top) * 0.42;
      if (snow) caps += `<path d="M0 ${top}L${n(hw * 0.4)} ${n(q)}Q${n(hw * 0.2)} ${n(q - 9)} 0 ${n(q - 2)}Q${n(-hw * 0.2)} ${n(q - 9)} ${n(-hw * 0.4)} ${n(q)}Z" fill="#f4f7fd"/>`;
      pts.push(...h.along(-hw * 0.7 * m, base - 28, hw * 0.7 * m, base - 15, i < 2 ? 5 : 3, 5));
    });
    return place(x, y, s, o + caps + h.bulbs(pts, '#fff0b8', 3.6));
  }

  // Dørkrans, ca. 50 cm. R er ringens radius; (x, y) er midten.
  function doorWreath(x, y, R, kind, t = plain) {
    const spring = kind === 'foraar', r = rng(spring ? 211 : 223), P = painter(t);
    const cols = spring ? ['#7fb24f', '#9cc963', '#5f9440', '#b5d67a'] : ['#d9772e', '#c2512f', '#e0a03a', '#9a4a2a', '#c98a2e', '#7d6a2c'];
    const ring = `<path d="M${n(x)} ${n(y - R)}V${n(y - R * 1.9)}" stroke="${t(spring ? '#f3dc8e' : '#d8c090')}" stroke-width="${n(R * 0.1)}"/>` +
      `<circle cx="${n(x)}" cy="${n(y - R * 1.9)}" r="${n(R * 0.07)}" fill="${t('#c9ab62')}"/>` +
      `<circle cx="${n(x)}" cy="${n(y)}" r="${n(R)}" fill="none" stroke="${t(spring ? '#8a6b45' : '#6b4a2f')}" stroke-width="${n(R * 0.3)}"/>`;
    for (let i = 0; i < 52; i++) { // to forskudte rækker blade rundt om ringen
      const a = (i / 52) * TAU + (r() - 0.5) * 0.08, rad = R * ((i % 2 ? 0.84 : 1.08) + r() * 0.14);
      P.fill(i % 2, cols[i % cols.length], leafD(x + Math.cos(a) * rad, y + Math.sin(a) * rad, R * 0.52, R * 0.26, a + Math.PI / 2 + (i % 2 ? -0.5 : 0.5) + (r() - 0.5) * 0.7));
    }
    if (spring) {
      for (let k = 0; k < 9; k++) { // små blomster uden om æggene forneden
        const a = ((132 + k * 34.5 + (r() - 0.5) * 8) * Math.PI) / 180, rad = R * (0.92 + r() * 0.2);
        const fx = x + Math.cos(a) * rad, fy = y + Math.sin(a) * rad;
        if (k % 3 === 0) heads.daff(P, fx, fy, R * 0.2); else heads.daisy(P, fx, fy, R * 0.19, k % 3 === 1 ? '#fffaf0' : '#f6b3c4');
      }
      [[66, '#f6e7bd'], [90, '#bcd8e6'], [114, '#f3c3cf']].forEach(([deg, c]) => {
        const a = (deg * Math.PI) / 180;
        P.fill(5, c, oval(x + Math.cos(a) * R * 1.02, y + Math.sin(a) * R * 1.02, R * 0.16, R * 0.21));
      });
      P.fill(5, '#f3dc8e', leafD(x - R * 0.24, y - R * 1.12, R * 0.5, R * 0.3, -0.45) + leafD(x + R * 0.24, y - R * 1.12, R * 0.5, R * 0.3, 0.45 + Math.PI));
      P.fill(6, '#e6c66a', dot(x, y - R * 1.06, R * 0.09));
    } else {
      for (let k = 0; k < 6; k++) { // røde bær
        const a = (k / 6) * TAU + 0.5 + (r() - 0.5) * 0.3, bx = x + Math.cos(a) * R, by = y + Math.sin(a) * R;
        for (let j = 0; j < 3; j++) P.fill(5, '#b3262e', dot(bx + Math.cos(j * 2.1) * R * 0.09, by + Math.sin(j * 2.1) * R * 0.09, R * 0.075));
      }
      [200, 335].forEach((deg) => { // kogler
        const a = (deg * Math.PI) / 180, cx = x + Math.cos(a) * R, cy = y + Math.sin(a) * R;
        P.fill(5, '#6b4528', oval(cx, cy, R * 0.15, R * 0.2));
        P.line(6, '#8a6240', n(R * 0.04), `M${n(cx - R * 0.1)} ${n(cy - R * 0.05)}q${n(R * 0.1)} ${n(R * 0.08)} ${n(R * 0.2)} 0M${n(cx - R * 0.1)} ${n(cy + R * 0.06)}q${n(R * 0.1)} ${n(R * 0.08)} ${n(R * 0.2)} 0`);
      });
      const by = y + R * 1.08; // sløjfe i hessian forneden
      P.fill(5, '#d8c090', leafD(x - R * 0.26, by - R * 0.02, R * 0.52, R * 0.32, 0.35 + Math.PI) + leafD(x + R * 0.26, by - R * 0.02, R * 0.52, R * 0.32, -0.35) +
        `M${n(x)} ${n(by)}L${n(x - R * 0.3)} ${n(by + R * 0.5)}L${n(x - R * 0.12)} ${n(by + R * 0.52)}Z` + `M${n(x)} ${n(by)}L${n(x + R * 0.12)} ${n(by + R * 0.52)}L${n(x + R * 0.3)} ${n(by + R * 0.5)}Z`);
      P.fill(6, '#c2a66e', dot(x, by, R * 0.1));
    }
    return ring + P.svg();
  }

  // Blomsterguirlande langs en række punkter. s skalerer blade og blomster.
  function garland(pts, s, seed, t = plain) {
    const r = rng(seed), P = painter(t), seg = [];
    let L = 0;
    for (let i = 1; i < pts.length; i++) { seg.push(Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])); L += seg[i - 1]; }
    const at = (u) => {
      let i = 0;
      while (i < seg.length - 1 && u > seg[i]) u -= seg[i++];
      const k = seg[i] ? u / seg[i] : 0, [ax, ay] = pts[i], [bx, by] = pts[i + 1];
      return [ax + (bx - ax) * k, ay + (by - ay) * k, Math.atan2(by - ay, bx - ax)];
    };
    P.line(0, '#3f7a3c', n(7 * s), `M${pts.map(([px, py]) => `${n(px)} ${n(py)}`).join('L')}`);
    const greens = ['#4f8a45', '#63a052', '#3f7a3c', '#7db35f'];
    for (let u = 0, i = 0; u <= L; u += 10 * s, i++) {
      const [px, py, a] = at(u);
      for (const side of [-1, 1]) {
        const dir = a + side * (0.9 + (r() - 0.5) * 0.6);
        P.fill(1, greens[(i + (side > 0 ? 1 : 0)) % 4], leafD(px + Math.cos(dir) * 9 * s, py + Math.sin(dir) * 9 * s, 26 * s, 13 * s, dir));
      }
    }
    const cols = ['#e88aa6', '#fff6ea', '#f3b48a', '#f2a0b4', '#fff6ea', '#c9a0dc'];
    for (let u = 12 * s, i = 0; u <= L - 6 * s; u += (28 + r() * 10) * s, i++) {
      const [px, py, a] = at(u), off = (r() - 0.5) * 12 * s, fx = px - Math.sin(a) * off, fy = py + Math.cos(a) * off;
      if (i % 3 === 1) heads.daisy(P, fx, fy, 10.5 * s); else heads.rose(P, fx, fy, (9.5 + r() * 2.5) * s, cols[i % cols.length]);
    }
    return P.svg();
  }

  // Guirlanden på 3 m om en dørkarm: op ad venstre side, hen over toppen og et stykke ned i højre side.
  function frameGarland(cx, top, w, dl, dr, s, t = plain) {
    const x0 = cx - w / 2, x1 = cx + w / 2, pts = [];
    for (let i = 0; i <= 8; i++) pts.push([x0 + Math.sin(i * 1.3) * 3 * s, top + dl * (1 - i / 8)]);
    for (let i = 1; i <= 12; i++) pts.push([x0 + (w * i) / 12, top + Math.sin((Math.PI * i) / 12) * 9 * s]);
    for (let i = 1; i <= 6; i++) pts.push([x1 + Math.sin(i * 1.7) * 3 * s, top + (dr * i) / 6]);
    return garland(pts, s, 77, t);
  }

  // ---------- Fælles for stederne ----------

  function pavement(t, y = 790, base = '#b3aa9d', joint = '#9a9185') {
    const mid = y + (H - y) * 0.52;
    let d = `M0 ${n(mid)}H${W}`;
    for (let x = 90; x < W; x += 180) d += `M${x} ${y}V${n(mid)}`;
    for (let x = 0; x < W; x += 180) d += `M${x} ${n(mid)}V${H}`;
    return `<rect y="${y}" width="${W}" height="${H - y}" fill="${t(base)}"/><path d="${d}" stroke="${t(joint)}" stroke-width="2" fill="none"/><rect y="${y}" width="${W}" height="7" fill="#000" opacity=".1"/>`;
  }
  const snowGround = (y) => `<path d="M0 ${y - 4}Q150 ${y - 13} 300 ${y - 5}T600 ${y - 4}T900 ${y - 8}T${W} ${y - 4}V${H}H0Z" fill="#d9e1f1"/><path d="M0 ${y + 54}Q200 ${y + 38} 420 ${y + 52}T820 ${y + 50}T${W} ${y + 46}V${H}H0Z" fill="#c6d0e8"/>`;
  const snowCap = (x0, x1, y, th = 9) => {
    let d = `M${n(x0)} ${n(y)}q2 ${-th} 14 ${-th}`, x = x0 + 14, i = 0;
    while (x + 44 < x1 - 14) { d += `q22 ${i % 2 ? 3 : -4} 44 0`; x += 44; i++; }
    return `<path d="${d}H${n(x1 - 14)}q12 0 14 ${th}Z" fill="#eef2fb"/>`;
  };
  function snowfall(seed, count) {
    const r = rng(seed), d = ['', '', ''];
    for (let i = 0; i < count; i++) d[i % 3] += dot(r() * W, r() * H, 1.6 + r() * 2.6);
    return d.map((p, i) => `<path d="${p}" fill="#fff" opacity="${[0.9, 0.65, 0.4][i]}"/>`).join('');
  }
  function litter(seed, count, x0, x1, y0, y1, size = 16, t = plain) {
    const r = rng(seed), P = painter(t), cols = ['#d9772e', '#c2512f', '#e0a03a', '#9a4a2a', '#c98a2e'];
    for (let i = 0; i < count; i++) P.fill(0, cols[i % 5], leafD(x0 + r() * (x1 - x0), y0 + r() * (y1 - y0), size * (0.7 + r() * 0.6), size * 0.5, r() * Math.PI));
    return P.svg();
  }
  // Lyserøde kronblade, som foråret drysser på fortovet.
  function petals(seed, count, t = plain) {
    const r = rng(seed);
    let d = '';
    for (let i = 0; i < count; i++) d += leafD(r() * W, 800 + r() * 92, 10, 6, r() * Math.PI);
    return `<path d="${d}" fill="${t('#f4c3d0')}"/>`;
  }
  // Lysende gaveæske fra hovedscriptet. (x, y) er nederste venstre hjørne, w bredden.
  const gift = (x, y, w, c) => place(x, y - (w / 110) * 92, (w / 110).toFixed(3), h.giftBox(0, 0, 110, 92, c));
  const SIGN = 'font-family="Georgia, \'Times New Roman\', serif" font-weight="700" text-anchor="middle"';

  // ---------- Caféens indgang ----------

  function indgang(season, { sign = 'CAFÉ' } = {}) {
    const t = toner(OUTDOOR, season), td = toner(OUTDOOR, season, 0.45);
    const jul = season === 'jul', aut = season === 'efteraar';
    const glow = jul ? 1 : aut ? 0.55 : 0; // hvor meget lyset indefra fylder
    const glass = glow ? mix(t('#62797d'), '#ffd98a', jul ? 1 : 0.55) : t(season === 'sommer' ? '#6f8f97' : '#68858f');
    const wood = t('#2f4a3a'), woodLo = t('#27402f'), woodHi = t('#3b5c48'), stone = t('#d6ccbc'), dark = t('#333333');
    const cream = t('#efe4cf'), stripe = t('#55745f'), lamp = glow ? '#ffe9a8' : t('#e4dccb'), brass = t('#b89a55');
    const halo = (x, y, r, o = 1) => (glow ? `<circle cx="${x}" cy="${y}" r="${r}" fill="url(#halo)" opacity="${n(o * glow)}"/>` : '');
    const shine = (d, o) => `<path d="${d}" fill="#fff" opacity="${n(glow ? o / 2 : o)}"/>`;

    // Murværk som mønster: fire skifter, to sten pr. skifte.
    const tones = ['#b4664a', '#a95d45', '#bc7053', '#b4664a', '#a2573f', '#b96a4d', '#b4664a', '#ad6248'];
    let bricks = `<rect width="92" height="52" fill="${t('#cdb69d')}"/>`;
    for (let row = 0; row < 4; row++) {
      for (let i = -1; i < 2; i++) bricks += `<rect x="${i * 46 + (row % 2 ? 23 : 0) + 1}" y="${row * 13 + 1}" width="44" height="11" fill="${t(tones[row * 2 + ((i % 2) + 2) % 2])}"/>`;
    }
    let o = `<defs><pattern id="erhverv-mur" width="92" height="52" patternUnits="userSpaceOnUse">${bricks}</pattern></defs><rect width="${W}" height="790" fill="url(#erhverv-mur)"/>`;

    // Førstesalens vinduer (kun underkanten ses) og sokkel.
    const upper = (x, on) => `<rect x="${x - 10}" y="-10" width="200" height="66" fill="${t('#efe9dd')}"/><rect x="${x}" y="0" width="180" height="46" fill="${jul ? (on ? '#ffd98a' : t('#7c8aa6')) : t('#7c97a3')}"/>` +
      `<path d="M${x} 0h36q-6 30-36 42zM${x + 180} 0h-36q6 30 36 42z" fill="#fff" opacity="${jul && !on ? 0.15 : 0.55}"/><rect x="${x + 86}" y="0" width="8" height="46" fill="${t('#efe9dd')}"/><rect x="${x - 18}" y="56" width="216" height="12" fill="${stone}"/>`;
    o += upper(160, true) + upper(860, false);
    o += `<rect y="730" width="${W}" height="60" fill="${t('#8e8880')}"/><rect y="730" width="${W}" height="5" fill="#fff" opacity=".18"/>`;

    // Skiltefelt med gesims.
    o += `<rect x="52" y="150" width="1096" height="16" fill="${stone}"/><rect x="68" y="166" width="1064" height="96" fill="${wood}"/><rect x="68" y="166" width="1064" height="7" fill="#000" opacity=".18"/>` +
      `<rect x="430" y="180" width="340" height="58" fill="none" stroke="${t('#e9d9b0')}" stroke-width="2" opacity=".5"/>` +
      `<text x="608" y="229" ${SIGN} font-size="54" letter-spacing="16" fill="${jul ? '#ffe9b0' : t('#f1e2bd')}"${jul ? ' filter="url(#glow)"' : ''}>${sign}</text>`;

    // Caféens ruder med pendler og cafégardin bag glasset.
    const shopWindow = (x) => {
      let w = `<rect x="${x - 12}" y="262" width="304" height="528" fill="${wood}"/><rect x="${x}" y="276" width="280" height="364" fill="${glass}"/>`;
      for (const lx of [x + 70, x + 210]) w += `<path d="M${lx} 276V398" stroke="${dark}" stroke-width="3"/>${halo(lx, 424, 64)}<path d="M${lx - 24} 424q0-28 24-28t24 28z" fill="${dark}"/><ellipse cx="${lx}" cy="425" rx="13" ry="5" fill="${lamp}"/>`;
      w += `<rect x="${x}" y="536" width="280" height="104" fill="${glow ? mix(t('#e9dfcc'), '#ffe2a6', 0.6 * glow) : t('#d9d0be')}"/>` +
        `<path d="${Array.from({ length: 9 }, (_, i) => `M${x + 28 + i * 28} 540V640`).join('')}" stroke="#000" opacity=".08" stroke-width="3"/><path d="M${x} 536H${x + 280}" stroke="${brass}" stroke-width="5"/>`;
      w += shine(`M${x + 26} 322h56l-70 150v-120z`, 0.14) + shine(`M${x + 196} 338h40l-90 190h-40z`, 0.1);
      w += `<rect x="${x}" y="308" width="280" height="${season === 'sommer' ? 34 : 24}" fill="#000" opacity="${season === 'sommer' ? 0.2 : 0.14}"/><rect x="${x + 136}" y="276" width="8" height="364" fill="${wood}"/>`;
      w += `<rect x="${x - 18}" y="640" width="316" height="13" fill="${woodHi}"/><rect x="${x + 6}" y="672" width="126" height="98" fill="${woodLo}"/><rect x="${x + 148}" y="672" width="126" height="98" fill="${woodLo}"/>`;
      return w;
    };
    const awning = (x) => {
      let a = `<rect x="${x - 26}" y="250" width="332" height="58" fill="${cream}"/>`;
      for (let i = 0; i < 9; i++) a += `<rect x="${x - 16 + i * 37}" y="250" width="17" height="58" fill="${stripe}"/>`;
      return `${a}<rect x="${x - 26}" y="284" width="332" height="24" fill="#000" opacity=".07"/><path d="M${x - 26} 306${'q18.4 24 36.9 0'.repeat(9)}z" fill="${cream}"/>` +
        `<path d="M${x - 26} 306H${x + 306}" stroke="${stripe}" stroke-width="3"/><rect x="${x - 30}" y="244" width="340" height="8" rx="2" fill="${dark}"/>`;
    };
    const wallLamp = (x) => `${halo(x, 320, 74)}<path d="M${x} 284v14" stroke="${dark}" stroke-width="5"/><path d="M${x - 15} 304l5-10h20l5 10z" fill="${dark}"/><rect x="${x - 10}" y="304" width="20" height="28" fill="${lamp}"/><rect x="${x - 13}" y="332" width="26" height="5" fill="${dark}"/>`;
    o += shopWindow(110) + shopWindow(810);

    // Døren: 1 × 2,1 m med rude, overvindue, sparkeplade og greb.
    o += `<rect x="486" y="262" width="228" height="498" fill="${wood}"/><rect x="500" y="276" width="200" height="50" fill="${glass}"/>` +
      `<rect x="500" y="340" width="200" height="420" fill="${woodHi}"/><rect x="524" y="364" width="152" height="234" fill="${glass}"/>` +
      shine('M540 364h44l-60 130v-96z', 0.14) +
      `<rect x="524" y="622" width="152" height="100" fill="${wood}"/><rect x="500" y="738" width="200" height="22" fill="${brass}"/><rect x="682" y="556" width="7" height="80" rx="3.5" fill="${t('#c9ab62')}"/>`;
    o += awning(110) + awning(810) + wallLamp(444) + wallLamp(756);

    // Fortov eller sne, trin, cafébord og bænk.
    o += jul ? snowGround(790) + halo(250, 812, 230, 0.7) + halo(950, 812, 230, 0.7) + halo(600, 800, 170, 0.8) : pavement(t);
    o += `<rect x="478" y="760" width="244" height="30" fill="${stone}"/><rect x="478" y="760" width="244" height="6" fill="#fff" opacity=".3"/><rect x="478" y="784" width="244" height="6" fill="#000" opacity=".12"/>`;
    const chair = (d) => `<g transform="translate(${-d * 82} 0) scale(${d} 1)"><path d="M-24 0L-20 -90M22 0L18 -90M-20 -90L-28 -172" stroke="${dark}" stroke-width="5" stroke-linecap="round"/>` +
      `<rect x="-27" y="-98" width="52" height="9" rx="3" fill="${t('#c9a36a')}"/><path d="M-25 -122L-29 -168" stroke="${t('#c9a36a')}" stroke-width="10" stroke-linecap="round"/></g>`;
    o += place(232, 792, 1, `${jul ? '' : shadow(122, 8, 0.14)}${chair(1)}${chair(-1)}<path d="M0 -142V-6M-30 0Q0 -22 30 0" stroke="${dark}" stroke-width="6" fill="none" stroke-linecap="round"/><rect x="-56" y="-150" width="112" height="9" rx="3" fill="${t('#e6dccb')}"/>`);
    o += place(966, 792, 1, `${jul ? '' : shadow(120, 8, 0.14)}<path d="M-92 0V-176M92 0V-176" stroke="${dark}" stroke-width="7" stroke-linecap="round"/>` +
      `<rect x="-104" y="-100" width="208" height="12" rx="3" fill="${t('#c9a36a')}"/><rect x="-100" y="-150" width="200" height="14" rx="3" fill="${t('#c9a36a')}"/><rect x="-100" y="-174" width="200" height="14" rx="3" fill="${t('#c9a36a')}"/>`);

    // Årstidens pynt.
    if (season === 'foraar') {
      o += petals(2, 26, td) + planter(426, 794, 1, season, 0, td) + planter(774, 794, 1, season, 1, td) + doorWreath(600, 462, 34, 'foraar', td);
    } else if (season === 'sommer') {
      o += frameGarland(600, 264, 226, 200, 150, 1, td) + planter(426, 794, 1, season, 0, td) + planter(774, 794, 1, season, 1, td);
    } else if (aut) {
      o += litter(3, 16, 20, 1180, 772, 790, 15, td) + planter(426, 794, 1, season, 0, td) + planter(774, 794, 1, season, 1, td) + doorWreath(600, 462, 34, 'efteraar', td);
      // Sættet er på fem lygter: to på trinnet, to på fortovet foran og én på bænken.
      o += h.pumpkin(916, 673, 0.29) + h.pumpkin(508, 739, 0.32) + h.pumpkin(690, 742, 0.27) + h.pumpkin(704, 806, 0.36) + h.pumpkin(468, 812, 0.3);
      o += litter(4, 34, 10, 1190, 800, 890, 17, td) + litter(6, 5, 486, 716, 754, 764, 13, td);
    } else {
      o += snowCap(52, 1148, 150, 10) + snowCap(84, 420, 244, 11) + snowCap(784, 1120, 244, 11) + snowCap(92, 408, 640, 8) + snowCap(792, 1108, 640, 8) +
        snowCap(142, 358, 56, 7) + snowCap(842, 1058, 56, 7) + snowCap(478, 722, 761, 9) + snowCap(176, 288, 643, 8) + snowCap(862, 1070, 693, 8) + snowCap(866, 1066, 619, 6) +
        snowCap(429, 459, 295, 6) + snowCap(741, 771, 295, 6);
      o += firPot(426, 794, 1, 0, { t: td, snow: true }) + firPot(774, 794, 1, 1, { t: td, snow: true });
      o += place(600, 462, 0.56, h.wreath(0, 0, 70));
      o += gift(826, 802, 96, '#c8243a') + gift(1010, 692, 62, '#3b5bb5') + gift(912, 812, 74, '#2f7a4a');
      o += snowfall(5, 90);
    }
    return o;
  }

  // ---------- Butiksvinduet ----------

  function vindue(season) {
    const t = toner(OUTDOOR, season), td = toner(OUTDOOR, season, 0.45);
    const jul = season === 'jul', aut = season === 'efteraar';
    const glow = jul ? 1 : aut ? 0.5 : 0;
    const ti = (c) => mix(mix(c, '#46525a', glow ? 0 : 0.12), '#ffd98a', 0.34 * glow); // lyset i udstillingen
    const frame = t('#33454f'), stone = t('#d6ccbc');

    let o = '<defs><clipPath id="erhverv-rude"><rect x="154" y="194" width="892" height="498"/></clipPath></defs>';
    o += `<rect width="${W}" height="790" fill="${t('#e1cba0')}"/><rect y="716" width="${W}" height="74" fill="${t('#8e8880')}"/><rect y="716" width="${W}" height="5" fill="#fff" opacity=".18"/>`;
    o += `<rect x="250" y="52" width="700" height="98" rx="4" fill="${frame}"/><rect x="264" y="66" width="672" height="70" fill="none" stroke="${t('#e9d9b0')}" stroke-width="2" opacity=".5"/>` +
      `<text x="609" y="122" ${SIGN} font-size="58" letter-spacing="18" fill="${jul ? '#ffe9b0' : t('#f1e2bd')}"${jul ? ' filter="url(#glow)"' : ''}>BUTIK</text>`;

    // Udstillingen bag ruden: bagvæg, loft, sidevægge, gulv, spots og tre podier.
    o += `<rect x="138" y="178" width="924" height="530" fill="${frame}"/><g clip-path="url(#erhverv-rude)">`;
    o += `<rect x="154" y="194" width="892" height="498" fill="${ti('#d9cdba')}"/><path d="M154 194L200 212H1000L1046 194Z" fill="${ti('#efe7d9')}"/>` +
      `<path d="M154 194L200 212V606L154 692Z" fill="${ti('#c6b9a4')}"/><path d="M1046 194L1000 212V606L1046 692Z" fill="${ti('#c6b9a4')}"/><path d="M154 692L200 606H1000L1046 692Z" fill="${ti('#b59067')}"/>`;
    for (const sx of [380, 600, 820]) {
      o += `<rect x="${sx - 9}" y="204" width="18" height="16" rx="3" fill="${ti('#3a3a3a')}"/>`;
      if (glow) o += `<path d="M${sx - 8} 220L${sx - 96} 606H${sx + 96}L${sx + 8} 220Z" fill="#fff3c4" opacity="${n(0.12 * glow)}"/>`;
    }
    const plinth = (x0, x1, y0, y1) => `<ellipse cx="${(x0 + x1) / 2}" cy="${y1}" rx="${(x1 - x0) / 2 + 12}" ry="7" fill="#000" opacity=".12"/><rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" fill="${ti('#efe7da')}"/><path d="M${x0} ${y0}l12-12H${x1 - 12}l12 12Z" fill="${ti('#fbf7ee')}"/>`;
    o += plinth(228, 332, 440, 656) + plinth(380, 820, 566, 664) + plinth(868, 962, 572, 660);

    const P = painter();
    if (season === 'foraar') {
      const eggs = branches(P, 600, 450, 250, 5, ['#f5c6d2', '#fff4f0', '#f0a7bb'], ['#f6e7bd', '#bcd8e6', '#f3c3cf', '#cfe3b4']);
      o += P.svg() + eggs + vase(600, 560, 84, 112, '#8fa9b4');
      o += potted(468, 560, 46, 38, '#b56f4c', 70, 'foraar', 3, 7, plain, 'pot') + potted(738, 560, 46, 38, '#b56f4c', 64, 'foraar', 8, 7, plain, 'pot');
      o += eggS(524, 548, 10, '#f3c3cf', '#fff', -20) + eggS(682, 549, 9, '#bcd8e6', '#fff', 25) + eggS(700, 551, 8, '#f6e7bd', '#f2b233', -10);
      o += potted(280, 435, 40, 56, '#e8dfd0', 80, 'foraar', 12, 9) + potted(915, 567, 50, 40, '#9aa3a6', 66, 'foraar', 21, 7, plain, 'pot');
    } else if (season === 'sommer') {
      o += potted(600, 560, 78, 122, '#a9c4c8', 205, 'sommer', 4, 19) + potted(466, 560, 54, 62, '#e8dfd0', 96, 'sommer', 9, 9) + potted(738, 560, 60, 48, '#c8b08a', 88, 'sommer', 14, 9, plain, 'pot');
      o += potted(280, 435, 48, 42, '#b56f4c', 84, 'sommer', 19, 9, plain, 'pot') + potted(915, 567, 50, 60, '#8fa9b4', 80, 'sommer', 23, 9);
    } else if (aut) {
      const r = rng(61); // løvguirlande øverst i ruden
      P.line(0, '#8a6b45', 2, 'M200 286Q400 350 600 300Q800 350 1000 286');
      for (let i = 0; i <= 26; i++) {
        const u = i / 26, x = 200 + 800 * u, y = 286 + Math.abs(Math.sin(u * TAU)) * 34 + (u > 0.25 && u < 0.75 ? 8 : 0);
        P.fill(1, ['#d9772e', '#c2512f', '#e0a03a', '#9a4a2a', '#c98a2e'][i % 5], leafD(x, y + 14, 30, 15, Math.PI / 2 + (r() - 0.5) * 0.9));
      }
      miniPumpkin(P, 566, 560, 54, '#e8832e'); miniPumpkin(P, 660, 560, 36, '#f0dcae'); miniPumpkin(P, 492, 560, 25, '#d9692a');
      miniPumpkin(P, 356, 680, 42, '#e2762a'); miniPumpkin(P, 838, 682, 30, '#f0dcae'); miniPumpkin(P, 950, 567, 15, '#e8832e');
      o += heatherPot(742, 560, 52, '#a45c9c', 31) + heatherPot(428, 560, 44, '#c77ba6', 32) + heatherPot(902, 567, 46, '#ead9e6', 33);
      o += potted(280, 435, 44, 60, '#8a6b55', 112, 'efteraar', 6, 11) + P.svg() + litter(8, 14, 210, 990, 640, 686, 15);
    } else {
      o += h.tree(600, 304, 0.72) + gift(404, 560, 76, '#c8243a') + gift(716, 560, 62, '#3b5bb5') + gift(246, 435, 68, '#2f7a4a') + gift(882, 567, 64, '#c8243a') + gift(318, 684, 92, '#3b5bb5') + gift(800, 686, 80, '#2f7a4a');
      const lights = h.along(176, 280, 600, 280, 15, 44).concat(h.along(600, 280, 1024, 280, 15, 44).slice(1));
      o += `<path d="M${lights.map(([x, y]) => `${n(x)} ${n(y)}`).join('L')}" stroke="#5b4636" stroke-width="2" fill="none"/>${h.bulbs(lights, '#fff0b8', 4.5)}`;
    }
    o += '</g>';
    o += `<path d="M190 194h110L170 520v-250z" fill="#fff" opacity="${glow ? 0.05 : 0.1}"/><path d="M700 194h70L560 692h-70z" fill="#fff" opacity="${glow ? 0.04 : 0.07}"/>`;
    o += `<rect x="154" y="262" width="892" height="8" fill="${frame}"/><rect x="448" y="194" width="8" height="68" fill="${frame}"/><rect x="744" y="194" width="8" height="68" fill="${frame}"/>`;
    o += `<rect x="124" y="702" width="952" height="16" fill="${stone}"/><rect x="138" y="718" width="924" height="6" fill="#000" opacity=".15"/>`;

    // Lidt pynt udenfor: sættets to kummer eller grantræer, og vejret.
    if (jul) {
      o += snowGround(790) + `<ellipse cx="600" cy="812" rx="470" ry="70" fill="url(#halo)" opacity=".8"/>` + snowCap(124, 1076, 704, 14) + snowCap(250, 950, 53, 10);
      o += firPot(100, 794, 1.25, 1, { t: td, snow: true }) + firPot(1100, 794, 1.25, 0, { t: td, snow: true }) + snowfall(9, 90);
    } else {
      o += pavement(t);
      if (aut) o += litter(12, 30, 10, 1190, 796, 890, 18, td);
      if (season === 'foraar') o += petals(14, 22, td);
      if (season === 'sommer') {
        const pts = [];
        for (let i = 0; i <= 6; i++) pts.push([146 + Math.sin(i * 1.3) * 3, 300 - 19 * i]);
        for (let i = 1; i <= 16; i++) pts.push([146 + (454 * i) / 16, 186 + Math.sin((Math.PI * i) / 16) * 34]);
        for (let i = 1; i <= 16; i++) pts.push([600 + (454 * i) / 16, 186 + Math.sin((Math.PI * i) / 16) * 34]);
        for (let i = 1; i <= 6; i++) pts.push([1054 + Math.sin(i * 1.7) * 3, 186 + 19 * i]);
        o += garland(pts, 1.25, 78, td);
      }
      o += planter(100, 794, 1.25, season, 1, td) + planter(1100, 794, 1.25, season, 0, td);
    }
    return o;
  }

  // ---------- Receptionen ----------

  function reception(season) {
    const t = toner(INDOOR, season), jul = season === 'jul', aut = season === 'efteraar';
    const glow = jul ? 1 : aut ? 0.5 : 0;
    const white = t('#f6f0e5'), oak = t('#c6a073'), dark = t('#3a3d40');

    let o = `<defs><clipPath id="erhverv-udsigt"><rect x="64" y="134" width="272" height="422"/></clipPath>` +
      `<pattern id="erhverv-lameller" width="22" height="40" patternUnits="userSpaceOnUse"><rect width="22" height="40" fill="${t('#6a5038')}"/><rect width="15" height="40" fill="${oak}"/></pattern></defs>`;
    o += `<rect width="${W}" height="700" fill="${t('#ece2d1')}"/><rect x="450" width="440" height="700" fill="url(#erhverv-lameller)"/>`;
    o += `<rect y="700" width="${W}" height="200" fill="${t('#c9a880')}"/><path d="M0 728H${W}M0 768H${W}M0 824H${W}" stroke="${t('#b39269')}" stroke-width="2"/><rect y="684" width="${W}" height="16" fill="${white}"/>`;
    if (!glow) o += '<path d="M70 700h270l110 200H-10z" fill="#fff" opacity=".1"/>';

    // Vinduet med udsigt til genboen og et træ, der følger årstiden.
    let v = `<rect x="64" y="134" width="272" height="422" fill="${{ foraar: 'url(#day)', sommer: 'url(#day)', efteraar: '#cdd6d9', jul: 'url(#night)' }[season]}"/>`;
    if (season === 'foraar') v += '<ellipse cx="262" cy="196" rx="52" ry="15" fill="#fff" opacity=".85"/><ellipse cx="300" cy="210" rx="40" ry="12" fill="#fff" opacity=".85"/>';
    if (season === 'sommer') v += '<circle cx="282" cy="190" r="26" fill="#fff3b0"/>';
    if (jul) v += h.moon(282, 192, 16) + [[90, 170], [150, 230], [230, 300], [310, 320], [250, 380], [84, 250]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.6" fill="#fff" opacity=".8"/>`).join('');
    v += `<path d="M360 484L260 412L154 484Z" fill="${jul ? '#dfe6f4' : '#8c6f63'}"/><rect x="164" y="484" width="172" height="80" fill="${jul ? '#4b4c6c' : aut ? '#bf9a80' : '#c9a58f'}"/>` +
      `<rect x="262" y="502" width="34" height="40" fill="${jul || aut ? '#ffd98a' : '#e9f1f4'}"/><rect x="216" y="502" width="34" height="40" fill="${jul ? '#6a6c8c' : '#e9f1f4'}"/>`;
    v += `<path d="M126 560V396M126 480L166 424M126 446L90 392M126 420L150 362M126 400L112 340" stroke="${jul ? '#3d3046' : '#6b4a30'}" stroke-width="7" fill="none" stroke-linecap="round"/>`;
    const crown = [[126, 372, 52], [162, 404, 30], [96, 392, 32], [144, 334, 34], [106, 338, 32]];
    if (season === 'foraar') {
      const r = rng(17);
      v += `<path d="${crown.map(([x, y, rr]) => dot(x, y, rr)).join('')}" fill="#cfe6a8" opacity=".75"/>`;
      let d = '';
      for (let i = 0; i < 40; i++) { const [x, y, rr] = crown[i % 5]; const a = r() * TAU, k = r() * rr; d += dot(x + Math.cos(a) * k, y + Math.sin(a) * k, 4.5); }
      v += `<path d="${d}" fill="#f7c9d6"/>`;
    } else if (season === 'sommer') {
      v += crown.map(([x, y, rr], i) => `<circle cx="${x}" cy="${y}" r="${rr}" fill="${['#5f9c4f', '#4f8a45', '#6aa85a'][i % 3]}"/>`).join('');
    } else if (aut) {
      v += crown.map(([x, y, rr], i) => `<circle cx="${x}" cy="${y}" r="${rr - 4}" fill="${['#e0a03a', '#d9772e', '#c2512f'][i % 3]}"/>`).join('') + litter(21, 9, 70, 330, 300, 540, 12);
    } else {
      v += '<path d="M166 421L126 477M90 389L124 441M150 359L126 415M112 337L125 395" stroke="#eef2fb" stroke-width="4" fill="none" stroke-linecap="round"/><rect x="64" y="540" width="272" height="20" fill="#dfe6f4"/>';
      const r = rng(23);
      let d = '';
      for (let i = 0; i < 26; i++) d += dot(66 + r() * 268, 136 + r() * 400, 1.5 + r() * 2);
      v += `<path d="${d}" fill="#fff" opacity=".8"/>`;
    }
    o += `<rect x="52" y="122" width="296" height="446" fill="${white}"/><g clip-path="url(#erhverv-udsigt)">${v}</g>` +
      `<rect x="196" y="134" width="8" height="422" fill="${white}"/><rect x="64" y="264" width="272" height="8" fill="${white}"/><rect x="38" y="566" width="324" height="14" rx="2" fill="${white}"/><rect x="52" y="580" width="296" height="5" fill="#000" opacity=".08"/>`;
    o += `<rect x="84" y="608" width="232" height="72" rx="4" fill="${t('#f1ebdf')}"/><path d="${Array.from({ length: 13 }, (_, i) => `M${100 + i * 16.5} 616V672`).join('')}" stroke="${t('#d9d0c0')}" stroke-width="2"/>`;

    // Billede på væggen, pendler, skranke med skærm, plante og lænestol.
    o += `<rect x="1000" y="150" width="130" height="170" fill="${oak}"/><rect x="1010" y="160" width="110" height="150" fill="${t('#f4eee2')}"/><circle cx="1050" cy="222" r="26" fill="${t('#c98f6c')}"/><path d="M1026 284q39-56 78 0z" fill="${t('#8fa596')}"/>`;
    for (const lx of [560, 670, 780]) {
      o += `<path d="M${lx} 0V92" stroke="${dark}" stroke-width="3"/>${glow ? `<circle cx="${lx}" cy="150" r="96" fill="url(#halo)" opacity="${n(glow * 0.9)}"/>` : ''}` +
        `<path d="M${lx - 36} 132q0-40 36-40t36 40z" fill="${dark}"/><ellipse cx="${lx}" cy="133" rx="20" ry="6" fill="${glow ? '#ffe9a8' : t('#e9e2d2')}"/>`;
    }
    o += '<ellipse cx="670" cy="704" rx="262" ry="10" fill="#000" opacity=".12"/>' +
      `<rect x="430" y="494" width="480" height="206" fill="${t('#f4eee3')}"/><path d="M550 512V688M670 512V688M790 512V688" stroke="${t('#e2dacb')}" stroke-width="3"/>` +
      `<rect x="430" y="494" width="480" height="7" fill="${glow ? '#ffe2a0' : '#000'}" opacity="${glow ? 0.9 : 0.1}"/><rect x="430" y="688" width="480" height="12" fill="${t('#5a4634')}"/>` +
      `<rect x="418" y="478" width="504" height="17" rx="3" fill="${t('#b98e5d')}"/>` +
      `<rect x="772" y="398" width="104" height="66" rx="5" fill="${dark}"/><circle cx="824" cy="431" r="5" fill="${t('#6a6f74')}"/><rect x="818" y="464" width="12" height="14" fill="${dark}"/>`;
    {
      const P = painter(t), r = rng(77);
      P.line(0, '#5c4a35', 5, 'M985 650Q980 560 962 470M985 650Q992 540 1012 440M985 650Q985 560 986 400');
      [[962, 470], [1012, 440], [986, 400], [948, 524], [1022, 504], [970, 566], [1004, 574], [940, 452], [1030, 424], [990, 472], [966, 412], [1010, 384]].forEach(([px, py], i) => {
        P.fill(1, ['#3f7a4a', '#2f6b47', '#4f8a55'][i % 3], leafD(px, py, 74, 34, -Math.PI / 2 + (px - 985) * 0.02 + (r() - 0.5) * 0.3));
      });
      o += `<ellipse cx="985" cy="730" rx="52" ry="7" fill="#000" opacity=".14"/>${P.svg()}${pot(985, 728, 78, 72, '#d9cfbf', t)}`;
    }
    o += '<ellipse cx="1126" cy="732" rx="72" ry="7" fill="#000" opacity=".14"/>' +
      `<path d="M1082 730V690M1170 730V690" stroke="${t('#8a6a48')}" stroke-width="7" stroke-linecap="round"/><rect x="1070" y="560" width="112" height="100" rx="18" fill="${t('#8fa596')}"/>` +
      `<rect x="1062" y="640" width="128" height="52" rx="14" fill="${t('#7f9687')}"/><rect x="1056" y="610" width="22" height="80" rx="10" fill="${t('#748b7c')}"/><rect x="1174" y="610" width="22" height="80" rx="10" fill="${t('#748b7c')}"/>`;

    // Årstidens dekoration på skranken og på gulvet ved skranken.
    const dx = 618, dy = 478, fx = 372, fy = 742;
    const floorShadow = `<ellipse cx="${fx}" cy="${fy + 2}" rx="78" ry="8" fill="#000" opacity=".14"/>`;
    if (season === 'foraar') {
      const P = painter();
      branches(P, fx, fy - 138, 250, 9, ['#ffd84d', '#ffe680', '#f7c9d6']);
      o += floorShadow + P.svg() + vase(fx, fy, 96, 142, '#e3d8c6', t) + potted(fx - 96, fy + 12, 56, 44, '#9aa3a6', 76, 'foraar', 15, 8, plain, 'pot');
      o += potted(dx, dy, 46, 60, '#8fa9b4', 86, 'foraar', 5, 11);
    } else if (season === 'sommer') {
      o += floorShadow + potted(fx, fy, 100, 132, '#c8b08a', 215, 'sommer', 11, 19) + potted(fx - 98, fy + 12, 54, 46, '#b56f4c', 72, 'sommer', 17, 8, plain, 'pot');
      o += potted(dx, dy, 50, 62, '#a9c4c8', 92, 'sommer', 6, 12);
    } else if (aut) {
      const P = painter(t);
      miniPumpkin(P, fx - 96, fy + 14, 42, '#e8832e'); miniPumpkin(P, fx - 34, fy + 22, 26, '#f0dcae'); miniPumpkin(P, fx + 78, fy + 16, 30, '#d9692a');
      miniPumpkin(P, dx + 56, dy, 17, '#e8832e'); miniPumpkin(P, dx - 48, dy, 12, '#f0dcae');
      o += floorShadow + potted(fx, fy, 92, 132, '#8a6b55', 210, 'efteraar', 13, 15, t) + heatherPot(fx - 158, fy + 6, 54, '#a45c9c', 41, t) + P.svg();
      o += potted(dx, dy, 46, 52, '#8a6b55', 80, 'efteraar', 7, 11, t);
    } else {
      o += place(670, 284, 0.8, h.wreath(0, 0, 70));
      o += `<ellipse cx="${fx}" cy="${fy + 2}" rx="150" ry="10" fill="#000" opacity=".16"/><ellipse cx="${fx}" cy="560" rx="230" ry="230" fill="url(#halo)" opacity=".5"/>` +
        h.tree(fx, fy - 334, 0.95) + gift(fx - 150, fy + 12, 84, '#c8243a') + gift(fx + 62, fy + 16, 72, '#3b5bb5') + gift(fx - 52, fy + 22, 58, '#2f7a4a');
      // Juledekoration: to bloklys med gran og røde bær.
      const P = painter();
      for (let i = 0; i < 12; i++) { const a = (i < 6 ? Math.PI : 0) + ((i % 6) - 2.5) * 0.2; P.fill(0, i % 2 ? '#2f6b47' : '#3d8257', leafD(dx + Math.cos(a) * 30, dy - 7 + Math.sin(a) * 30, 46, 11, a)); }
      [[-22, 0], [24, -3], [2, 2], [40, 1], [-40, 2]].forEach(([bx, by]) => P.fill(2, '#b3262e', dot(dx + bx, dy - 8 + by, 5)));
      o += `<circle cx="${dx}" cy="${dy - 70}" r="70" fill="url(#halo)"/>${P.svg()}` +
        `<rect x="${dx - 22}" y="${dy - 62}" width="20" height="56" rx="2" fill="#f6efe2"/><rect x="${dx + 4}" y="${dy - 46}" width="20" height="40" rx="2" fill="#f6efe2"/>` +
        `<g fill="#ffd76a" filter="url(#glow)"><ellipse cx="${dx - 12}" cy="${dy - 74}" rx="5" ry="10"/><ellipse cx="${dx + 14}" cy="${dy - 58}" rx="5" ry="10"/></g>`;
    }
    return o;
  }

  // ---------- Produktbilleder: rolig mur og fortov ----------

  function studio(groundY, t = plain, wall = 'url(#wall)') {
    return `<rect width="${W}" height="${H}" fill="${wall}"/><rect y="${groundY - 70}" width="${W}" height="70" fill="${t('#b9ac98')}"/><rect y="${groundY - 70}" width="${W}" height="5" fill="#fff" opacity=".2"/>${pavement(t, groundY, '#958c81', '#7f776d')}`;
  }
  // Fyldingsdør med hvid karm og et trin. (x, y) er midten af dørtrinnet; dørbladet er 0,95 × 2,1 m.
  function plainDoor(x, y, s, t = plain) {
    return place(x, y, s, `<rect x="-111" y="-436" width="222" height="436" fill="${t('#f4eee2')}"/><rect x="-111" y="-436" width="222" height="436" fill="none" stroke="#000" stroke-opacity=".1" stroke-width="2"/>` +
      `<rect x="-95" y="-420" width="190" height="420" fill="${t('#2f4a3a')}"/><rect x="-69" y="-394" width="138" height="206" fill="${t('#27402f')}"/><rect x="-69" y="-164" width="138" height="136" fill="${t('#27402f')}"/>` +
      `<rect x="73" y="-224" width="8" height="48" rx="4" fill="${t('#c9ab62')}"/><circle cx="77" cy="-234" r="7" fill="${t('#c9ab62')}"/>` +
      `<rect x="-124" y="-14" width="248" height="14" fill="${t('#cfc5b5')}"/>`);
  }

  const kummer = (season) => studio(750) + planter(310, 812, 1.85, season, 0) + planter(640, 812, 1.85, season, 1) + human(1000, 824, 1.85);
  const kransPaaDoer = (kind) => `<rect width="${W}" height="${H}" fill="url(#wall)"/>${plainDoor(600, 1455, 3.2)}${doorWreath(600, 495, 109, kind)}`;
  const dusk = toner(OUTDOOR, 'skumring'), duskSoft = toner(OUTDOOR, 'skumring', 0.4);

  const scenes = {
    'plantekummer-foraar': ['To plantekummer med påskeliljer og tulipaner ved en mur, med en person som målestok', kummer('foraar')],
    'plantekummer-sommer': ['To plantekummer med sommerblomster ved en mur, med en person som målestok', kummer('sommer')],
    'plantekummer-efteraar': ['To plantekummer med lyng, prydgræs og små græskar ved en mur, med en person som målestok', kummer('efteraar')],
    'doerkrans-foraar': ['Forårskrans med lyse blade, små blomster og æg på en hoveddør', kransPaaDoer('foraar')],
    'doerkrans-efteraar': ['Efterårskrans med løv i varme farver, kogler og røde bær på en hoveddør', kransPaaDoer('efteraar')],
    'blomsterguirlande': ['Blomsterguirlande på tre meter hængt op om en dørkarm, med en person som målestok',
      studio(800) + plainDoor(500, 800, 1.6) + frameGarland(500, 96, 368, 320, 240, 1.6) + human(930, 832, 1.6)],
    'grantraeer-i-krukker': ['To små grantræer med lys i krukker ved en mur i skumringen, med en person som målestok',
      studio(750, dusk, dusk('#ecdcc6')) + firPot(320, 812, 1.85, 0, { t: duskSoft }) + firPot(640, 812, 1.85, 1, { t: duskSoft }) + human(1000, 824, 1.85)],
  };

  const TEXT = {
    indgang: {
      foraar: 'Caféindgang om foråret med to plantekummer med påskeliljer og tulipaner og en forårskrans på døren',
      sommer: 'Caféindgang om sommeren med to plantekummer med sommerblomster og en blomsterguirlande om døren',
      efteraar: 'Caféindgang om efteråret med to plantekummer med lyng og græskar, en efterårskrans på døren og fem græskarlygter',
      jul: 'Caféindgang en vinteraften i sne med to grantræer med lys i krukker, en julekrans med lys på døren og tre lysende gaveæsker',
    },
    vindue: {
      foraar: 'Butiksvindue om foråret med grene med påskeæg og forårsblomster i udstillingen og to plantekummer med forårsblomster foran',
      sommer: 'Butiksvindue om sommeren med buketter af sommerblomster i udstillingen, en blomsterguirlande over ruden og to plantekummer foran',
      efteraar: 'Butiksvindue om efteråret med græskar, lyng og efterårsløv i udstillingen og to plantekummer med lyng og græskar foran',
      jul: 'Butiksvindue en vinteraften med juletræ, gaver og lyskæde i udstillingen, to grantræer med lys foran og sne på fortovet',
    },
    reception: {
      foraar: 'Reception om foråret med en forårsbuket på skranken og blomstrende grene i en gulvvase',
      sommer: 'Reception om sommeren med sommerblomster på skranken og en stor buket i en gulvvase',
      efteraar: 'Reception om efteråret med en efterårsbuket på skranken og græskar, lyng og en høj buket på gulvet',
      jul: 'Reception ved juletid med juletræ med lys og gaver, en julekrans på væggen og en juledekoration på skranken',
    },
  };
  // Forsidens påskebillede: indgangen om foråret med to store påskeharer, kæmpe påskeæg og forårsblomster.
  // Harerne er 120 cm (som »Påskehare 120 cm«), æggene 40–80 cm (som »Kæmpe påskeæg«).
  function paaskeIndgang() {
    const hare = (x, flip) => `<g transform="translate(${x} 0) scale(${flip ? -1 : 1} 1) translate(${-x} 0)">${h.bunny(x, 666, 0.445)}</g>`;
    const eggs = h.egg(150, 808, 44, 60, '#ff8fb1', '#fff3a8', -10) + h.egg(238, 836, 30, 40, '#7fd0c5', '#ffffff', 8) +
      h.egg(1056, 812, 40, 54, '#ffd84d', '#4c9be8', 8) + h.egg(1134, 842, 26, 34, '#b28cff', '#ffffff', -6) +
      h.egg(346, 852, 22, 30, '#ffd84d', '#ff8fb1', -4) + h.egg(866, 856, 22, 30, '#ff8fb1', '#7fd0c5', 6);
    return indgang('foraar', { sign: 'BUTIK' }) + hare(318, false) + hare(884, true) + eggs;
  }
  scenes['paaske-indgang'] = ['Indgang pyntet op til påske med to store påskeharer, kæmpe påskeæg og plantekummer med påskeliljer og tulipaner', paaskeIndgang()];

  const places = { indgang, vindue, reception };
  for (const [area, draw] of Object.entries(places)) {
    for (const season of SEASONS) scenes[`erhverv-${area}-${season}`] = [TEXT[area][season], draw(season)];
  }
  return scenes;
};
