'use strict';
// Stemningsbillede til Om os: en pyntet have i skumringen. Indlæses af scripts/illustrations.js.
// Bruger ikke h.rnd/h.stars – de deler én talrække med de andre motiver, og så ville de andre billeder ændre sig.

module.exports = (h) => {
  const { W, H, along, bulbs, grass, house, tree } = h;
  const COLORS = ['#ffd76a', '#ff9a6b', '#fff1b8', '#ffd76a'];

  // Faste stjerner, så billedet er ens hver gang.
  const stars = [[90, 60], [210, 130], [330, 40], [470, 100], [560, 30], [700, 80], [820, 140], [940, 50], [1060, 110], [1150, 40], [140, 190], [610, 160]]
    .map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="${1 + (i % 3) * 0.6}" fill="#fff" opacity="${0.45 + (i % 4) * 0.12}"/>`).join('');

  // Bart træ med lyskæder i grenene.
  const bareTree = (x, y) => {
    const branches = [
      [x, y, x, y - 330], [x, y - 150, x - 120, y - 290], [x, y - 200, x + 130, y - 320],
      [x - 60, y - 220, x - 170, y - 230], [x + 60, y - 250, x + 180, y - 250], [x, y - 330, x - 50, y - 410], [x, y - 330, x + 60, y - 400],
    ];
    const wood = branches.map(([a, b, c, d], i) => `<path d="M${a} ${b} L ${c} ${d}" stroke="#2a2030" stroke-width="${i ? 9 : 26}" stroke-linecap="round"/>`).join('');
    const lights = branches.slice(1).flatMap(([a, b, c, d]) => along(a, b, c, d, 6, 10));
    return wood + bulbs(lights, COLORS, 5);
  };

  // Lysbue over havegangen.
  const arch = (cx, base, w, top, s) => `<path d="M${cx - w} ${base} Q ${cx - w} ${top} ${cx} ${top} Q ${cx + w} ${top} ${cx + w} ${base}" stroke="#2b2b2b" stroke-width="${6 * s}" fill="none"/>` +
    bulbs(Array.from({ length: 19 }, (_, k) => { const a = Math.PI * (1 - k / 18); return [cx + Math.cos(a) * w, base - Math.sin(a) * (base - top)]; }), '#fff1b8', 6 * s);

  // Lanterne med levende lys langs gangen.
  const lantern = (x, y, s) => `<circle cx="${x}" cy="${y - 30 * s}" r="${60 * s}" fill="url(#halo)"/>` +
    `<rect x="${x - 22 * s}" y="${y - 70 * s}" width="${44 * s}" height="${70 * s}" rx="${6 * s}" fill="none" stroke="#2b2b2b" stroke-width="${5 * s}"/>` +
    `<path d="M${x - 16 * s} ${y - 70 * s} L ${x} ${y - 90 * s} L ${x + 16 * s} ${y - 70 * s}" fill="none" stroke="#2b2b2b" stroke-width="${5 * s}"/>` +
    `<ellipse cx="${x}" cy="${y - 32 * s}" rx="${7 * s}" ry="${13 * s}" fill="#ffd76a" filter="url(#glow)"/>`;

  const garden = `<rect width="${W}" height="${H}" fill="url(#evening)"/>${stars}
    <circle cx="1020" cy="150" r="90" fill="url(#halo)"/><circle cx="1020" cy="150" r="36" fill="#fff6d8"/>
    ${grass(660, '#3d5a3a', '#2f4a2e')}
    ${house({ x: 640, y: 330, w: 440, h: 340, wall: '#7a4a3c', roof: '#2a2030', eaveLights: true })}
    ${bareTree(230, 680)}
    <path d="M800 ${H} L 830 670 L 890 670 L 980 ${H} Z" fill="#cdbb9c"/>
    ${arch(880, 880, 190, 560, 1)}
    ${lantern(760, 830, 1)}${lantern(1010, 840, 1)}${lantern(800, 730, 0.7)}${lantern(940, 735, 0.7)}
    ${tree(470, 520, 0.6)}`;

  return {
    'om-os-have': ['Have i skumringen med lyskæder i træet, en lysbue over havegangen, lanterner og et lille juletræ', garden],
  };
};
