'use strict';
const { hasPrice, priceFor, addonPrice } = require('./catalog');

// Pakkefinderens regler som rene funktioner, så de kan testes uden database.

// Passer pakken til antallet af borde – evt. med bord-tilvalget (»To ekstra borddekorationer«)?
// status:
//   'uden-borde'  – pakken er ikke bordbaseret
//   'daekker'     – pakken dækker antallet, som den er (også når kunden ikke har sagt, hvor mange borde)
//   'med-tilvalg' – pakken dækker antallet med `count` × bord-tilvalget
//   'for-mange'   – flere borde, end pakken kan dække: her laver vi et forslag
// `total` er prisen for pakken inkl. de nødvendige bord-tilvalg, eller null når noget af det er »Pris efter aftale«.
function fitPackage(pkg, borde, dage = 0) {
  const n = Math.floor(Number(borde)) || 0;
  const price = hasPrice(pkg) ? priceFor(pkg, dage) : null;
  const tables = Number(pkg.tables) || 0;
  if (!(tables > 0)) return { status: 'uden-borde', total: price };
  if (n <= tables) return { status: 'daekker', covered: tables, total: price };
  const addon = pkg.tableAddon || (pkg.addons || []).find((a) => a.addsTables > 0) || null;
  if (!addon) return { status: 'for-mange', covered: tables };
  const count = Math.ceil((n - tables) / addon.addsTables);
  if (count > (addon.maxCount || 1)) return { status: 'for-mange', covered: tables + (addon.maxCount || 1) * addon.addsTables };
  const extra = hasPrice(addon) ? addonPrice(addon, count, dage) : null;
  return {
    status: 'med-tilvalg', count, addon,
    covered: tables + count * addon.addsTables,
    extra, total: price === null || extra === null ? null : price + extra,
  };
}

module.exports = { fitPackage };
