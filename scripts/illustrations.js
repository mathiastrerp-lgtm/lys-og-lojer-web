'use strict';
// Genererer pladsholder-illustrationer til demo-sortimentet i public/img/seed.
// Kør: node scripts/illustrations.js  (rigtige fotos uploades senere i admin)
const fs = require('node:fs');
const path = require('node:path');

const OUT = path.join(__dirname, '..', 'public', 'img', 'seed');
const W = 1200;
const H = 900;

const defs = `
<defs>
  <linearGradient id="night" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#101a3a"/><stop offset="1" stop-color="#2b3a6e"/></linearGradient>
  <linearGradient id="dusk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1c1236"/><stop offset=".7" stop-color="#4a2350"/><stop offset="1" stop-color="#8a3b3b"/></linearGradient>
  <linearGradient id="day" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9fd4f2"/><stop offset="1" stop-color="#e9f6fb"/></linearGradient>
  <linearGradient id="evening" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#23305c"/><stop offset=".6" stop-color="#c0607a"/><stop offset="1" stop-color="#f3b27a"/></linearGradient>
  <linearGradient id="wall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f4e6d3"/><stop offset="1" stop-color="#e8d2b6"/></linearGradient>
  <radialGradient id="warm" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#ffe9a8"/><stop offset="1" stop-color="#f3b13f"/></radialGradient>
  <radialGradient id="halo" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#ffd76a" stop-opacity=".55"/><stop offset="1" stop-color="#ffd76a" stop-opacity="0"/></radialGradient>
  <radialGradient id="halo-o" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#ff9a3c" stop-opacity=".6"/><stop offset="1" stop-color="#ff9a3c" stop-opacity="0"/></radialGradient>
  <filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  <filter id="softglow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="10" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
</defs>`;

// Tilfældighed med fast frø, så filerne er ens hver gang.
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

const svg = (body, label) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}">${defs}${body}</svg>\n`;

function stars(n, maxY = 420) {
  let s = '';
  for (let i = 0; i < n; i++) s += `<circle cx="${(rnd() * W).toFixed(0)}" cy="${(rnd() * maxY).toFixed(0)}" r="${(rnd() * 1.8 + 0.6).toFixed(1)}" fill="#fff" opacity="${(rnd() * 0.6 + 0.3).toFixed(2)}"/>`;
  return s;
}
const moon = (x, y, r = 46, c = '#fff6d8') => `<circle cx="${x}" cy="${y}" r="${r * 2.2}" fill="url(#halo)"/><circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`;

function snowGround(y = 720) {
  return `<path d="M0 ${y} Q 300 ${y - 30} 600 ${y - 6} T 1200 ${y - 14} V ${H} H 0 Z" fill="#eef3fb"/><path d="M0 ${y + 40} Q 400 ${y + 10} 800 ${y + 36} T 1200 ${y + 30} V ${H} H 0 Z" fill="#dfe8f6"/>`;
}
function grass(y = 720, c1 = '#7fbf5a', c2 = '#5fa043') {
  return `<path d="M0 ${y} Q 300 ${y - 24} 600 ${y - 4} T 1200 ${y - 10} V ${H} H 0 Z" fill="${c1}"/><path d="M0 ${y + 50} Q 400 ${y + 20} 800 ${y + 46} T 1200 ${y + 40} V ${H} H 0 Z" fill="${c2}"/>`;
}

function bulbs(points, color = '#ffd76a', r = 5) {
  return `<g filter="url(#glow)">${points.map(([x, y], i) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}" fill="${Array.isArray(color) ? color[i % color.length] : color}"/>`).join('')}</g>`;
}
function along(x1, y1, x2, y2, n, sag = 0) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    pts.push([x1 + (x2 - x1) * t, y1 + (y2 - y1) * t + Math.sin(Math.PI * t) * sag]);
  }
  return pts;
}

// Hus med tag, dør og oplyste vinduer. Døren er 2 m høj og giver skala.
function house({ x = 640, y = 330, w = 480, h = 390, wall = '#c9563c', roof = '#3a2a2a', eaveLights = false, snow = false, lit = '#ffd98a' } = {}) {
  const roofTop = y - 170;
  let s = `<g>
    <path d="M${x - 30} ${y} L${x + w / 2} ${roofTop} L${x + w + 30} ${y} Z" fill="${roof}"/>
    ${snow ? `<path d="M${x - 30} ${y} L${x + w / 2} ${roofTop} L${x + w + 30} ${y} L${x + w + 10} ${y - 10} L${x + w / 2} ${roofTop + 16} L${x - 10} ${y - 10} Z" fill="#f4f8ff"/>` : ''}
    <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${wall}"/>
    <rect x="${x + w / 2 - 45}" y="${y + h - 190}" width="90" height="190" rx="6" fill="#4b3326"/>
    <circle cx="${x + w / 2 + 28}" cy="${y + h - 95}" r="5" fill="#e7c36a"/>
    <rect x="${x + 50}" y="${y + 70}" width="110" height="120" rx="4" fill="${lit}"/><path d="M${x + 105} ${y + 70} V${y + 190} M${x + 50} ${y + 130} H${x + 160}" stroke="#fff" stroke-width="7"/>
    <rect x="${x + w - 160}" y="${y + 70}" width="110" height="120" rx="4" fill="${lit}"/><path d="M${x + w - 105} ${y + 70} V${y + 190} M${x + w - 160} ${y + 130} H${x + w - 50}" stroke="#fff" stroke-width="7"/>
    <rect x="${x + w / 2 - 40}" y="${y - 95}" width="80" height="70" rx="4" fill="${lit}"/>
  </g>`;
  if (eaveLights) {
    s += bulbs(along(x - 30, y + 4, x + w / 2, roofTop + 4, 14).concat(along(x + w / 2, roofTop + 4, x + w + 30, y + 4, 14).slice(1)), ['#ffd76a', '#ff6b6b', '#7ee0a1', '#7fb6ff']);
  }
  return s;
}

function reindeer(x, y, s = 1, color = '#fff3c4') {
  const g = `<g transform="translate(${x} ${y}) scale(${s})" fill="none" stroke="${color}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" filter="url(#glow)">
    <path d="M0 0 C 30 -30 150 -30 180 0 C 190 20 170 40 150 40 L 30 40 C 10 40 -10 20 0 0 Z"/>
    <path d="M30 40 L 20 140 M60 40 L 66 140 M140 40 L 132 140 M165 36 L 178 140"/>
    <path d="M170 0 L 200 -70 L 230 -60 L 238 -40 L 205 -30 L 184 6"/>
    <path d="M205 -66 L 196 -120 M200 -96 L 176 -118 M220 -68 L 236 -122 M230 -98 L 258 -112"/>
    <path d="M-2 4 L -20 -14"/>
  </g>`;
  const pts = [];
  for (let i = 0; i < 26; i++) pts.push([x + s * (rnd() * 180), y + s * (rnd() * 40 - 10)]);
  return g + bulbs(pts.map(([a, b]) => [a, b]), '#fff8d6', 3.2 * s);
}

function santa(x, y, s = 1) {
  return `<g transform="translate(${x} ${y}) scale(${s})">
    <ellipse cx="0" cy="250" rx="90" ry="14" fill="#000" opacity=".18"/>
    <path d="M-70 240 L -60 80 Q 0 50 60 80 L 70 240 Z" fill="#c8243a"/>
    <rect x="-66" y="150" width="132" height="22" fill="#2a1a12"/><rect x="-14" y="148" width="28" height="26" rx="3" fill="none" stroke="#e7c36a" stroke-width="5"/>
    <path d="M-70 232 H 70 V 250 H -70 Z" fill="#fff"/>
    <rect x="-48" y="236" width="38" height="22" rx="8" fill="#1d1d1d"/><rect x="10" y="236" width="38" height="22" rx="8" fill="#1d1d1d"/>
    <path d="M-60 90 Q -100 140 -80 190" stroke="#c8243a" stroke-width="30" fill="none" stroke-linecap="round"/>
    <path d="M60 90 Q 100 140 80 190" stroke="#c8243a" stroke-width="30" fill="none" stroke-linecap="round"/>
    <circle cx="-80" cy="196" r="16" fill="#fff"/><circle cx="80" cy="196" r="16" fill="#fff"/>
    <circle cx="0" cy="40" r="42" fill="#f6cfb2"/>
    <path d="M-44 44 Q -40 120 0 128 Q 40 120 44 44 Q 20 70 0 64 Q -20 70 -44 44 Z" fill="#fff"/>
    <circle cx="-14" cy="34" r="4" fill="#2a1a12"/><circle cx="14" cy="34" r="4" fill="#2a1a12"/><circle cx="0" cy="48" r="7" fill="#e98b7c"/>
    <path d="M-46 14 Q 0 -60 50 0 Q 70 30 70 40" fill="#c8243a"/>
    <rect x="-50" y="2" width="100" height="18" rx="9" fill="#fff"/><circle cx="72" cy="44" r="12" fill="#fff"/>
  </g>`;
}

function giftBox(x, y, w, h, c, ribbon = '#ffe08a') {
  return `<g filter="url(#softglow)"><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}" opacity=".9"/></g>
    <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}"/>
    <rect x="${x + w / 2 - 8}" y="${y}" width="16" height="${h}" fill="${ribbon}"/><rect x="${x}" y="${y + h * 0.35}" width="${w}" height="14" fill="${ribbon}"/>
    <path d="M${x + w / 2} ${y} q -40 -40 -50 -6 q 10 16 50 6 q 40 -40 50 -6 q -10 16 -50 6" fill="none" stroke="${ribbon}" stroke-width="9"/>`;
}

function tree(x, y, s = 1, lights = true) {
  let t = `<g transform="translate(${x} ${y}) scale(${s})">
    <rect x="-18" y="300" width="36" height="50" fill="#6b4226"/>
    <path d="M0 0 L 90 120 L 50 120 L 130 220 L 80 220 L 160 320 L -160 320 L -80 220 L -130 220 L -50 120 L -90 120 Z" fill="#2f7a4a"/>
    <path d="M0 -36 l 10 26 28 2 -22 18 8 27 -24 -15 -24 15 8 -27 -22 -18 28 -2 z" fill="#ffd76a" filter="url(#glow)"/>
  </g>`;
  if (lights) {
    const pts = [];
    [[-60, 100, 60, 115], [-100, 190, 100, 205], [-140, 290, 140, 305]].forEach(([a, b, c, d]) => pts.push(...along(x + a * s, y + b * s, x + c * s, y + d * s, 9, 18 * s)));
    t += bulbs(pts, ['#ffd76a', '#ff6b6b', '#7fb6ff', '#ffffff'], 5 * s);
  }
  return t;
}

function wreath(x, y, r = 70) {
  let leaves = '';
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    leaves += `<ellipse cx="${(x + Math.cos(a) * r).toFixed(1)}" cy="${(y + Math.sin(a) * r).toFixed(1)}" rx="22" ry="12" transform="rotate(${((a * 180) / Math.PI + 60).toFixed(0)} ${(x + Math.cos(a) * r).toFixed(1)} ${(y + Math.sin(a) * r).toFixed(1)})" fill="${i % 2 ? '#2f7a4a' : '#3f9460'}"/>`;
  }
  const pts = [];
  for (let i = 0; i < 18; i++) { const a = (i / 18) * Math.PI * 2; pts.push([x + Math.cos(a) * (r + 6), y + Math.sin(a) * (r + 6)]); }
  return leaves + bulbs(pts, '#fff1b8', 4) + `<path d="M${x} ${y + r} l -34 34 l 14 4 l 20 -30 l 20 30 l 14 -4 z" fill="#c8243a"/><circle cx="${x}" cy="${y + r}" r="12" fill="#c8243a"/>`;
}

function pumpkin(x, y, s = 1, face = true) {
  return `<g transform="translate(${x} ${y}) scale(${s})">
    <circle cx="0" cy="0" r="120" fill="url(#halo-o)"/>
    <ellipse cx="-40" cy="0" rx="50" ry="62" fill="#e8742a"/><ellipse cx="40" cy="0" rx="50" ry="62" fill="#e8742a"/><ellipse cx="0" cy="0" rx="55" ry="66" fill="#f08a34"/>
    <path d="M-4 -64 q 4 -26 18 -30" stroke="#4b6b2a" stroke-width="10" fill="none" stroke-linecap="round"/>
    ${face ? '<g fill="#ffd25a" filter="url(#glow)"><path d="M-40 -18 l 16 -22 16 22 z"/><path d="M8 -18 l 16 -22 16 22 z"/><path d="M-44 14 q 44 40 88 0 l -12 4 -8 -10 -10 12 -14 -10 -14 10 -10 -12 -8 10 z"/></g>' : ''}
  </g>`;
}

function skeleton(x, y, s = 1) {
  const bone = '#f3efe2';
  return `<g transform="translate(${x} ${y}) scale(${s})" stroke="${bone}" stroke-linecap="round" fill="none">
    <circle cx="0" cy="0" r="38" fill="${bone}" stroke="none"/>
    <circle cx="-14" cy="-4" r="9" fill="#1c1236" stroke="none"/><circle cx="14" cy="-4" r="9" fill="#1c1236" stroke="none"/>
    <path d="M-12 22 H 12 M-6 18 V 26 M0 18 V 26 M6 18 V 26" stroke="#1c1236" stroke-width="3"/>
    <path d="M0 40 V 200" stroke-width="10"/>
    <path d="M-40 70 Q 0 60 40 70 M-44 95 Q 0 85 44 95 M-40 120 Q 0 110 40 120 M-32 145 Q 0 136 32 145" stroke-width="8"/>
    <path d="M-50 60 L -80 140 L -70 220 M50 60 L 90 130 L 110 60" stroke-width="10"/>
    <path d="M-34 200 Q 0 215 34 200" stroke-width="12"/>
    <path d="M-26 206 L -36 310 L -30 400 L -60 404 M26 206 L 38 310 L 32 400 L 62 404" stroke-width="12"/>
  </g>`;
}

function ghost(x, y, s = 1) {
  return `<g transform="translate(${x} ${y}) scale(${s})" filter="url(#softglow)">
    <path d="M-70 160 L -70 0 Q -70 -90 0 -90 Q 70 -90 70 0 L 70 160 L 46 136 L 24 160 L 0 136 L -24 160 L -46 136 Z" fill="#f2f6ff" opacity=".95"/>
    <ellipse cx="-24" cy="-10" rx="11" ry="16" fill="#1c1236"/><ellipse cx="24" cy="-10" rx="11" ry="16" fill="#1c1236"/><ellipse cx="0" cy="32" rx="14" ry="18" fill="#1c1236"/>
  </g>`;
}

function bunny(x, y, s = 1) {
  return `<g transform="translate(${x} ${y}) scale(${s})">
    <ellipse cx="0" cy="300" rx="120" ry="16" fill="#000" opacity=".15"/>
    <ellipse cx="-40" cy="-150" rx="26" ry="90" fill="#e9dcc8" transform="rotate(-10 -40 -150)"/><ellipse cx="-40" cy="-150" rx="12" ry="70" fill="#f3b4b8" transform="rotate(-10 -40 -150)"/>
    <ellipse cx="40" cy="-150" rx="26" ry="90" fill="#e9dcc8" transform="rotate(12 40 -150)"/><ellipse cx="40" cy="-150" rx="12" ry="70" fill="#f3b4b8" transform="rotate(12 40 -150)"/>
    <ellipse cx="0" cy="170" rx="110" ry="130" fill="#e9dcc8"/><ellipse cx="0" cy="190" rx="66" ry="90" fill="#fbf4ea"/>
    <circle cx="0" cy="-20" r="80" fill="#e9dcc8"/>
    <circle cx="-28" cy="-30" r="10" fill="#3a2a2a"/><circle cx="28" cy="-30" r="10" fill="#3a2a2a"/>
    <path d="M-10 0 L 10 0 L 0 12 Z" fill="#e98b9c"/><path d="M0 12 Q -14 30 -28 22 M0 12 Q 14 30 28 22" stroke="#3a2a2a" stroke-width="4" fill="none"/>
    <path d="M-60 60 Q 0 90 60 60 L 60 80 Q 0 110 -60 80 Z" fill="#4c9be8"/>
    <ellipse cx="-60" cy="292" rx="40" ry="18" fill="#fbf4ea"/><ellipse cx="60" cy="292" rx="40" ry="18" fill="#fbf4ea"/>
  </g>`;
}

function egg(x, y, rx, ry, c1, c2, rot = 0) {
  return `<g transform="rotate(${rot} ${x} ${y})"><ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${c1}"/>
    <path d="M${x - rx} ${y - ry * 0.1} q ${rx / 2} -${ry * 0.18} ${rx} 0 t ${rx} 0" stroke="${c2}" stroke-width="${Math.max(4, rx * 0.12)}" fill="none"/>
    <path d="M${x - rx * 0.92} ${y + ry * 0.3} H ${x + rx * 0.92}" stroke="#fff" stroke-width="${Math.max(3, rx * 0.08)}" stroke-dasharray="${rx * 0.12} ${rx * 0.12}"/></g>`;
}

function flowers(n, y0 = 760) {
  let f = '';
  const cs = ['#ffd84d', '#ff8fb1', '#fff', '#b28cff'];
  for (let i = 0; i < n; i++) {
    const x = rnd() * W; const y = y0 + rnd() * 120; const c = cs[i % cs.length];
    f += `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="7" fill="${c}"/><circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="3" fill="#f39a1f"/>`;
  }
  return f;
}

function stringLights(y, sag, n = 10, colors = ['#ffe7a0']) {
  const pts = along(-20, y, W + 20, y, n * 3, sag);
  return `<path d="M-20 ${y} Q ${W / 2} ${y + sag * 2} ${W + 20} ${y}" stroke="#2b2b2b" stroke-width="3" fill="none"/>` +
    pts.map(([x, yy], i) => `<circle cx="${x.toFixed(0)}" cy="${(yy + 14).toFixed(0)}" r="28" fill="url(#halo)"/><path d="M${x.toFixed(0)} ${yy.toFixed(0)} v 6" stroke="#2b2b2b" stroke-width="3"/><circle cx="${x.toFixed(0)}" cy="${(yy + 14).toFixed(0)}" r="8" fill="${colors[i % colors.length]}" filter="url(#glow)"/>`).join('');
}

function room({ wall = 'url(#wall)', floor = '#b98a5c' } = {}) {
  return `<rect width="${W}" height="${H}" fill="${wall}"/><rect y="700" width="${W}" height="200" fill="${floor}"/>
    <path d="M0 700 H ${W}" stroke="#8d6542" stroke-width="6"/>
    <rect x="80" y="140" width="300" height="380" rx="6" fill="#20305e"/><path d="M230 140 V 520 M80 330 H 380" stroke="#fff" stroke-width="10"/>${stars(14, 0).replace(/cy="0"/g, 'cy="200"')}
    <rect x="70" y="130" width="320" height="400" rx="8" fill="none" stroke="#fff" stroke-width="14"/>`;
}

function person(x, y, label = '1,8 m') {
  // Silhuet af en voksen til skala.
  return `<g opacity=".35"><circle cx="${x}" cy="${y - 300}" r="26" fill="#1b1b1b"/><path d="M${x - 38} ${y - 270} h 76 l 10 140 h -16 l -6 130 h -22 l -4 -100 -4 100 h -22 l -6 -130 h -16 z" fill="#1b1b1b"/></g>
    <text x="${x}" y="${y + 30}" font-family="sans-serif" font-size="22" fill="#fff" text-anchor="middle" opacity=".8">${label}</text>`;
}

const scenes = {
  'jul-hero': ['Hus om aftenen med lyskæder, oplyst rensdyr og julemand i forhaven',
    `<rect width="${W}" height="${H}" fill="url(#night)"/>${stars(70)}${moon(1040, 120)}${snowGround(700)}${house({ x: 360, y: 300, eaveLights: true, snow: true })}${reindeer(80, 620, 1.05)}${santa(1000, 470, 0.95)}${giftBox(860, 640, 90, 80, '#c8243a')}${giftBox(950, 660, 70, 60, '#2f7a4a')}`],
  'rensdyr': ['Oplyst rensdyr i haven foran et hus',
    `<rect width="${W}" height="${H}" fill="url(#night)"/>${stars(60)}${moon(150, 120, 38)}${snowGround(720)}${house({ x: 620, y: 310, snow: true })}${reindeer(160, 540, 1.6)}${person(1100, 800)}`],
  'julemand': ['Julemandsfigur ved hoveddøren',
    `<rect width="${W}" height="${H}" fill="url(#night)"/>${stars(50)}${snowGround(720)}${house({ x: 260, y: 300, snow: true, eaveLights: true })}${santa(860, 470, 1)}${person(1080, 800)}`],
  'gaveaesker': ['Tre lysende gaveæsker i sneen',
    `<rect width="${W}" height="${H}" fill="url(#night)"/>${stars(80)}${moon(1000, 140, 40)}${snowGround(640)}${giftBox(250, 520, 260, 220, '#c8243a')}${giftBox(540, 580, 200, 160, '#2f7a4a')}${giftBox(770, 620, 150, 120, '#3b5bb5')}`],
  'krans': ['Julekrans med lys på en hoveddør',
    `<rect width="${W}" height="${H}" fill="#7a2f2a"/><rect x="380" y="80" width="440" height="820" rx="10" fill="#2f4a3a"/><rect x="420" y="120" width="360" height="300" rx="6" fill="#294234"/><rect x="420" y="460" width="360" height="400" rx="6" fill="#294234"/><circle cx="740" cy="520" r="12" fill="#e7c36a"/>${wreath(600, 280, 110)}<rect x="0" y="860" width="${W}" height="40" fill="#5b524a"/>`],
  'juletrae': ['Pyntet juletræ med lys i en stue',
    `${room()}${tree(760, 260, 1.3)}${giftBox(560, 680, 110, 90, '#c8243a')}${giftBox(900, 690, 100, 80, '#3b5bb5')}<rect x="420" y="600" width="70" height="100" fill="#8d6542"/>`],
  'halloween-hero': ['Hus til halloween med græskarlygter, spøgelse og skelet',
    `<rect width="${W}" height="${H}" fill="url(#dusk)"/>${stars(50)}${moon(980, 130, 60, '#ffe7b0')}${grass(720, '#2e2a3a', '#231f2e')}${house({ x: 360, y: 300, wall: '#4a4060', roof: '#1e1a29', lit: '#ffb347' })}${pumpkin(200, 730, 0.9)}${pumpkin(310, 760, 0.6)}${pumpkin(1020, 740, 0.8)}${ghost(1030, 420, 0.9)}${skeleton(170, 360, 0.85)}`],
  'graeskar': ['Fem græskarlygter på trappen',
    `<rect width="${W}" height="${H}" fill="url(#dusk)"/>${stars(40)}${moon(1050, 120, 44, '#ffe7b0')}<rect x="200" y="560" width="800" height="60" fill="#3a3346"/><rect x="160" y="620" width="880" height="60" fill="#332d3f"/><rect x="120" y="680" width="960" height="220" fill="#2b2636"/>${pumpkin(330, 510, 0.8)}${pumpkin(860, 510, 0.7)}${pumpkin(600, 600, 1)}${pumpkin(330, 650, 0.7, false)}${pumpkin(900, 660, 0.85)}`],
  'skelet': ['Skelet i naturlig størrelse i forhaven',
    `<rect width="${W}" height="${H}" fill="url(#dusk)"/>${stars(40)}${moon(220, 140, 50, '#ffe7b0')}${grass(740, '#2e2a3a', '#231f2e')}${house({ x: 620, y: 330, wall: '#4a4060', roof: '#1e1a29', lit: '#ffb347' })}${skeleton(380, 330, 1)}${person(150, 820)}`],
  'spoegelse': ['Lysende spøgelse foran huset',
    `<rect width="${W}" height="${H}" fill="url(#dusk)"/>${stars(60)}${grass(740, '#2e2a3a', '#231f2e')}${house({ x: 140, y: 330, wall: '#4a4060', roof: '#1e1a29', lit: '#ffb347' })}${ghost(880, 430, 1.4)}`],
  'spindelvaev': ['Spindelvæv og edderkopper i et vindue',
    `${room({ wall: '#3b3247', floor: '#2a2333' })}<g stroke="#e9e6f5" stroke-width="2.5" fill="none" opacity=".9">${[0, 1, 2, 3, 4, 5, 6].map((i) => `<path d="M1200 0 L ${1200 - Math.cos((i / 6) * Math.PI / 2) * 700} ${Math.sin((i / 6) * Math.PI / 2) * 700}"/>`).join('')}${[120, 230, 340, 450, 560].map((r) => `<path d="${[0, 1, 2, 3, 4, 5, 6].map((i, k) => `${k ? 'L' : 'M'} ${(1200 - Math.cos((i / 6) * Math.PI / 2) * r).toFixed(0)} ${(Math.sin((i / 6) * Math.PI / 2) * r).toFixed(0)}`).join(' ')}"/>`).join('')}</g>${[[860, 260], [1010, 420], [700, 120]].map(([x, y]) => `<path d="M${x} 0 V ${y - 20}" stroke="#e9e6f5" stroke-width="2"/><g fill="#111" stroke="#111" stroke-width="5"><ellipse cx="${x}" cy="${y}" rx="22" ry="26"/><path d="M${x - 20} ${y - 6} l -30 -20 M${x - 20} ${y + 6} l -32 0 M${x - 20} ${y + 14} l -28 22 M${x + 20} ${y - 6} l 30 -20 M${x + 20} ${y + 6} l 32 0 M${x + 20} ${y + 14} l 28 22" fill="none"/></g>`).join('')}${pumpkin(560, 650, 0.6)}`],
  'paaske-hero': ['Have i foråret med stor påskehare og kæmpe påskeæg',
    `<rect width="${W}" height="${H}" fill="url(#day)"/><circle cx="1050" cy="130" r="70" fill="#ffe27a"/>${grass(700)}${house({ x: 520, y: 300, wall: '#f2d36b', roof: '#9b4a3a', lit: '#bfe2f5' })}${bunny(260, 430, 0.95)}${egg(1010, 760, 60, 80, '#ff8fb1', '#fff3a8', -10)}${egg(1110, 790, 45, 60, '#7fd0c5', '#ffffff', 12)}${flowers(30)}`],
  'paaskehare': ['Påskehare på 120 cm i forhaven',
    `<rect width="${W}" height="${H}" fill="url(#day)"/>${grass(720)}${house({ x: 620, y: 320, wall: '#f2d36b', roof: '#9b4a3a', lit: '#bfe2f5' })}${bunny(330, 450, 1)}${person(1120, 820)}${flowers(26)}`],
  'paaskeaeg': ['Kæmpe påskeæg på græsplænen',
    `<rect width="${W}" height="${H}" fill="url(#day)"/><circle cx="160" cy="130" r="60" fill="#ffe27a"/>${grass(640)}${egg(340, 640, 120, 160, '#ff8fb1', '#fff3a8', -8)}${egg(640, 690, 95, 125, '#ffd84d', '#4c9be8', 6)}${egg(890, 720, 80, 105, '#7fd0c5', '#ff8fb1', -4)}${egg(1060, 760, 55, 72, '#b28cff', '#ffffff', 10)}${flowers(30)}`],
  'paasketrae': ['Påsketræ med farvede æg i en vase',
    `${room({ wall: '#fbefd9', floor: '#c9a27a' })}<rect x="640" y="580" width="140" height="130" rx="30" fill="#4c9be8"/><g stroke="#6b4a2a" stroke-width="10" stroke-linecap="round" fill="none"><path d="M710 590 Q 690 400 600 220"/><path d="M710 590 Q 740 380 860 200"/><path d="M700 460 Q 620 400 540 380"/><path d="M720 420 Q 800 360 920 350"/><path d="M660 360 Q 700 260 720 140"/></g>${[[600, 250, '#ff8fb1'], [560, 395, '#ffd84d'], [840, 225, '#7fd0c5'], [900, 365, '#b28cff'], [720, 170, '#ff8fb1'], [650, 320, '#4c9be8'], [790, 300, '#ffd84d']].map(([x, y, c]) => `<path d="M${x} ${y - 30} v 18" stroke="#999" stroke-width="2"/>${egg(x, y, 16, 21, c, '#fff', 0)}`).join('')}`],
  'fest-hero': ['Have med lyskæder over et langbord til fest',
    `<rect width="${W}" height="${H}" fill="url(#evening)"/>${stars(30, 200)}${grass(700, '#3d5a3a', '#2f4a2e')}${stringLights(90, 60, 10)}${stringLights(190, 50, 10)}<rect x="200" y="610" width="800" height="24" fill="#f6f0e6"/><rect x="230" y="634" width="14" height="110" fill="#5b4636"/><rect x="956" y="634" width="14" height="110" fill="#5b4636"/>${[300, 420, 540, 660, 780, 900].map((x) => `<circle cx="${x}" cy="596" r="14" fill="url(#halo)"/><rect x="${x - 5}" y="580" width="10" height="30" fill="#fff"/><circle cx="${x}" cy="576" r="5" fill="#ffd76a" filter="url(#glow)"/>`).join('')}`],
  'lyskaede': ['Lyskæde på 20 meter med store pærer over terrassen',
    `<rect width="${W}" height="${H}" fill="url(#evening)"/>${stars(30, 200)}${grass(740, '#3d5a3a', '#2f4a2e')}${stringLights(140, 90, 9)}<rect x="0" y="560" width="${W}" height="40" fill="#8d6542"/>${person(1080, 830)}`],
  'lysbuer': ['Lysbuer over havegangen',
    `<rect width="${W}" height="${H}" fill="url(#evening)"/>${stars(30, 200)}${grass(700, '#3d5a3a', '#2f4a2e')}<path d="M520 900 L 600 640 L 680 640 L 760 900 Z" fill="#d9cbb2"/>${[[600, 1], [600, 0.75], [600, 0.56]].map(([, s], i) => { const cx = 640; const w = 360 * s; const top = 260 + i * 120; const base = 880 - i * 90; return `<path d="M${cx - w} ${base} Q ${cx - w} ${top} ${cx} ${top} Q ${cx + w} ${top} ${cx + w} ${base}" stroke="#2b2b2b" stroke-width="${6 * s}" fill="none"/>` + bulbs(Array.from({ length: 21 }, (_, k) => { const t = k / 20; const a = Math.PI * (1 - t); return [cx + Math.cos(a) * w, base - Math.sin(a) * (base - top)]; }), '#fff1b8', 6 * s); }).join('')}`],
  'bordlys': ['Seks lanterner med lys på et langbord i haven',
    `<rect width="${W}" height="${H}" fill="url(#evening)"/>${stars(20, 200)}${grass(640, '#3d5a3a', '#2f4a2e')}${stringLights(80, 50, 9)}<rect x="80" y="560" width="1040" height="30" fill="#f6f0e6"/><rect x="120" y="590" width="18" height="220" fill="#5b4636"/><rect x="1062" y="590" width="18" height="220" fill="#5b4636"/>${[190, 360, 530, 700, 870, 1030].map((x) => `<circle cx="${x}" cy="510" r="80" fill="url(#halo)"/><rect x="${x - 34}" y="450" width="68" height="110" rx="10" fill="none" stroke="#2b2b2b" stroke-width="7"/><path d="M${x - 24} 450 L ${x} 420 L ${x + 24} 450" fill="none" stroke="#2b2b2b" stroke-width="7"/><path d="M${x} 412 v -14" stroke="#2b2b2b" stroke-width="5"/><ellipse cx="${x}" cy="515" rx="11" ry="20" fill="#ffd76a" filter="url(#glow)"/><rect x="${x - 10}" y="530" width="20" height="26" fill="#fff"/>`).join('')}`],
  'firma-indgang': ['Butiksindgang med julemand, krans og lysende gaveæsker',
    `<rect width="${W}" height="${H}" fill="url(#night)"/>${stars(30, 120)}<rect x="0" y="120" width="${W}" height="640" fill="#3c4a63"/><rect x="0" y="120" width="${W}" height="70" fill="#1f2a40"/><text x="600" y="168" font-family="Georgia, serif" font-size="40" fill="#ffd76a" text-anchor="middle" letter-spacing="6">BUTIK</text>${bulbs(along(0, 196, W, 196, 40), ['#ffd76a', '#ff6b6b', '#7ee0a1', '#7fb6ff'], 5)}<rect x="60" y="250" width="330" height="380" rx="6" fill="#ffe6a8"/><rect x="810" y="250" width="330" height="380" rx="6" fill="#ffe6a8"/><path d="M225 250 V630 M975 250 V630" stroke="#3c4a63" stroke-width="10"/><rect x="480" y="230" width="240" height="530" rx="6" fill="#2f4a3a"/><rect x="500" y="260" width="200" height="300" fill="#ffe6a8" opacity=".9"/>${wreath(600, 380, 62)}<rect x="0" y="760" width="${W}" height="140" fill="#8a8f99"/>${santa(400, 520, 0.95)}${giftBox(760, 680, 110, 90, '#c8243a')}${giftBox(880, 700, 80, 70, '#2f7a4a')}${person(1080, 860)}`],
};

// Flere motiver ligger i egne moduler, så filen her ikke vokser sig uoverskuelig.
// Hvert modul eksporterer en funktion, der får hjælperne herfra og returnerer { filnavn: [billedtekst, svgIndhold] }.
const helpers = {
  W, H, rnd, stars, moon, snowGround, grass, bulbs, along, house, reindeer, santa, giftBox, tree, wreath,
  pumpkin, skeleton, ghost, bunny, egg, flowers, stringLights, room, person,
};
for (const mod of ['fest', 'erhverv', 'om-os']) {
  const file = path.join(__dirname, 'illustrations', `${mod}.js`);
  if (fs.existsSync(file)) Object.assign(scenes, require(file)(helpers));
}

fs.mkdirSync(OUT, { recursive: true });
for (const [name, [label, body]] of Object.entries(scenes)) {
  fs.writeFileSync(path.join(OUT, `${name}.svg`), svg(body, label));
}
console.log(`Skrev ${Object.keys(scenes).length} illustrationer til ${path.relative(process.cwd(), OUT)}`);
