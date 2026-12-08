'use strict';
// Formatering og dato-hjælpere. Alle datoer håndteres som 'ÅÅÅÅ-MM-DD' (lokal kalenderdato).

const moneyFmt = new Intl.NumberFormat('da-DK', { maximumFractionDigits: 0 });
const dateFmt = new Intl.DateTimeFormat('da-DK', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const shortDateFmt = new Intl.DateTimeFormat('da-DK', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const weekdayFmt = new Intl.DateTimeFormat('da-DK', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

function kr(amount) {
  return `${moneyFmt.format(Number(amount) || 0)} kr.`;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseDate(str) {
  if (typeof str !== 'string' || !DATE_RE.test(str)) return null;
  const d = new Date(`${str}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== str) return null;
  return d;
}

function isoDate(d) {
  return d.toISOString().slice(0, 10);
}

// "I dag" i dansk tid som 'ÅÅÅÅ-MM-DD'. Kan overstyres i tests via LYS_TODAY.
function today() {
  if (process.env.LYS_TODAY && parseDate(process.env.LYS_TODAY)) return process.env.LYS_TODAY;
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Copenhagen' }).format(new Date());
}

function addDays(str, n) {
  const d = parseDate(str);
  d.setUTCDate(d.getUTCDate() + n);
  return isoDate(d);
}

// Antal lejedage inkl. både første og sidste dag.
function rentalDays(start, end) {
  const a = parseDate(start);
  const b = parseDate(end);
  if (!a || !b) return 0;
  return Math.round((b - a) / 86400000) + 1;
}

function longDate(str) {
  const d = parseDate(str);
  return d ? dateFmt.format(d) : '';
}
function shortDate(str) {
  const d = parseDate(str);
  return d ? shortDateFmt.format(d) : '';
}
// Datoen skrevet ud med ugedag, fx »lørdag den 8. maj 2027« – vises ved datofelterne. Tom tekst for en ugyldig dato.
function weekdayDate(str) {
  const d = parseDate(str);
  return d ? weekdayFmt.format(d) : '';
}

// En lejeperiode skrevet ud: »7. maj 2027 – 9. maj 2027«. En periode på én dag er bare datoen: »7. maj 2027«.
function period(start, end) {
  if (!start || !end) return '';
  if (start === end) return longDate(start);
  return `${longDate(start)} – ${longDate(end)}`;
}

// Mål med bredden først, når den kendes – det er den, kunden skal bruge for at se, om tingen kan være der (afsnit 7.2):
// »Højde 150 cm · bredde 60 cm« → »Bredde 60 cm · højde 150 cm«.
// Står der ord efter bredden i sidste led (»Højde 220 cm · bredde 160 cm pr. bue«), gælder de alle målene: de flyttes med ud
// til det nye sidste led – »Bredde 160 cm · højde 220 cm pr. bue«. Ord efter bredden midt i teksten følger bredden.
const WIDTH_RE = /^(bredde\s+(?:ca\.\s+)?\d+(?:,\d+)?(?:\s*[–-]\s*\d+(?:,\d+)?)?\s*(?:mm|cm|m))(?:\s+(\S.*))?$/i;
function widthFirst(dimensions) {
  const text = String(dimensions ?? '').trim();
  const parts = text.split(/\s+·\s+/);
  const at = parts.findIndex((part) => WIDTH_RE.test(part));
  if (at <= 0) return text;
  let [width] = parts.splice(at, 1);
  if (at === parts.length) {
    // Bredden var sidste led: ordene efter den hører til hele målet og bliver stående sidst.
    const [, measure, tail] = width.match(WIDTH_RE);
    if (tail) {
      width = measure;
      parts[parts.length - 1] += ` ${tail}`;
    }
  }
  return [upperFirst(width), lowerFirst(parts[0]), ...parts.slice(1)].join(' · ');
}

// Første bogstav stort: »bredde 60 cm« → »Bredde 60 cm«.
function upperFirst(value) {
  const s = String(value ?? '');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// Et navn inde i en sætning: kun første bogstav gøres småt, og kun når det andet bogstav ikke er stort.
// »Bordlys med LED« → »bordlys med LED«, men »LED-lyskæde« står, som det er. Brug den i stedet for toLowerCase() på navne.
function lowerFirst(value) {
  const s = String(value ?? '');
  if (!s) return '';
  const second = s.charAt(1);
  if (second && second !== second.toLowerCase()) return s;
  return s.charAt(0).toLowerCase() + s.slice(1);
}

// SQLite datetime('now') er UTC: vis i dansk tid.
function timestamp(sqlDate) {
  if (!sqlDate) return '';
  const d = new Date(`${sqlDate.replace(' ', 'T')}Z`);
  return new Intl.DateTimeFormat('da-DK', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Copenhagen',
  }).format(d);
}

function slugify(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/æ/g, 'ae').replace(/ø/g, 'oe').replace(/å/g, 'aa')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'pynt';
}

function plural(n, one, many) {
  return `${n} ${n === 1 ? one : many}`;
}

module.exports = {
  kr, parseDate, isoDate, today, addDays, rentalDays, longDate, shortDate, weekdayDate, period, widthFirst, upperFirst, lowerFirst, timestamp, slugify, plural,
};
