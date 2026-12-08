'use strict';
// Erhvervssiden /erhverv (designbeskrivelsens afsnit 10.1): sidens seks dele, galleriet »Samme sted – fire sæsoner«,
// sammenligningen, formularen #forslag med fejlrunden – og forløb 2 fra afsnit 12, set fra siden, som en café møder den.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Hjælperne sætter også testenes faste dato (LYS_TODAY = 2026-11-20 – sæsonen er jul), før appen hentes.
const { setup, csrfOf, productId } = require('./helpers');
// Mail er sat op i disse tests (afsender og modtager), så kvitteringen og beskeden til teamet afleveres til testens transportlag.
process.env.MAIL_FROM = 'Pyntvognen <kontakt@eksempel.dk>';
process.env.NOTIFY_EMAIL = 'kontakt@eksempel.dk';
const catalog = require('../src/catalog');
const cartLib = require('../src/cart');

// ---------- Hjælpere: læs siden, som en browser ville ----------

// &shy; er en usynlig bindestreg, der kun viser sig, hvis ordet deles – i teksten er den ingenting.
const decode = (s) => s
  .replace(/&shy;/g, '')
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
// Teksten uden mærker. Mærker inde i en linje (span, strong, a …) fjernes helt; alle andre bliver til et mellemrum.
const plain = (html) => decode(html.replace(/<\/?(?:span|strong|em|a|b)\b[^>]*>/g, '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const attr = (tag, name) => {
  const m = tag.match(new RegExp(`\\s${name}="([^"]*)"`));
  return m ? decode(m[1]) : null;
};
const count = (html, re) => (html.match(re) || []).length;

// Et helt element fra dets startmærke til det lukkemærke, der hører til – også når samme slags element ligger indeni.
function block(html, startRe, tag) {
  const m = startRe.exec(html);
  assert.ok(m, `siden mangler ${startRe}`);
  const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'g');
  re.lastIndex = m.index;
  let depth = 0;
  for (let t = re.exec(html); t; t = re.exec(html)) {
    depth += t[1] ? -1 : 1;
    if (depth === 0) return html.slice(m.index, re.lastIndex);
  }
  return assert.fail(`<${tag}> lukkes ikke: ${startRe}`);
}
const mainOf = (html) => block(html, /<main\b[^>]*>/, 'main');
const sectionOf = (html, id) => block(html, new RegExp(`<section\\b[^>]*\\sid="${id}"[^>]*>`), 'section');
// Delen med formularen. Med fejl er det fejloversigten – ikke afsnittet – der har id="forslag".
const forslagOf = (html) => block(html, /<section\b[^>]*aria-labelledby="forslag-title"[^>]*>/, 'section');

// Galleriets billeder, som de står i html'en fra serveren: ét objekt pr. <figure>, i sidens rækkefølge.
function figures(html) {
  const out = [];
  for (const m of html.matchAll(/<section class="erh-sted" data-area="([^"]+)"[^>]*>/g)) {
    const sted = block(html.slice(m.index), /<section\b[^>]*>/, 'section');
    const areaName = plain(sted.match(/<h3\b[^>]*>([\s\S]*?)<\/h3>/)[1]);
    for (const [fig] of sted.matchAll(/<figure\b[\s\S]*?<\/figure>/g)) {
      const img = fig.match(/<img\b[^>]*>/)[0];
      const caption = fig.match(/<span class="erh-billedtekst">([\s\S]*?)<\/span>/);
      const link = fig.match(/<a\b[^>]*>[\s\S]*?<\/a>/);
      out.push({
        area: m[1], areaName,
        season: attr(fig, 'data-season'), seasonName: attr(fig, 'data-name'), title: attr(fig, 'data-title'),
        heading: plain(fig.match(/<strong class="erh-saeson">([\s\S]*?)<\/strong>/)[1]),
        // alt er billedets egen alt-tekst; describedAs er beskrivelsen i data-alt, som vælgeren bruger (også når alt er tom).
        src: attr(img, 'src'), alt: attr(img, 'alt'), describedAs: attr(fig, 'data-alt'), img,
        caption: caption ? plain(caption[1]) : '',
        mark: /<span class="mark mark-inspiration">Inspiration</.test(fig),
        link: link ? { href: attr(link[0], 'href'), text: plain(link[0]) } : null,
      });
    }
  }
  return out;
}

// Et lille DOM til at køre public/js/erhverv.js uden en browser: elementer med egenskaber, attributter, klasser, børn, klik og
// de få selektorer, scriptet bruger (tag, .klasse, [attribut], tag[attribut] og »forælder barn«).
function fakeDocument() {
  const PROPS = { src: 'src', alt: 'alt', id: 'id', type: 'type', width: 'width', height: 'height', className: 'class' };
  class El {
    constructor(tag) { this.tagName = tag.toUpperCase(); this.attrs = new Map(); this.children = []; this.parentNode = null; this.listeners = {}; this.text = ''; this.hidden = false; }
    getAttribute(n) { return this.attrs.has(n) ? this.attrs.get(n) : null; }
    setAttribute(n, v) { this.attrs.set(n, String(v)); }
    hasAttribute(n) { return this.attrs.has(n); }
    get classList() {
      const el = this;
      const list = () => (el.getAttribute('class') || '').split(/\s+/).filter(Boolean);
      return { add: (c) => el.setAttribute('class', [...new Set([...list(), c])].join(' ')), remove: (c) => el.setAttribute('class', list().filter((x) => x !== c).join(' ')), contains: (c) => list().includes(c) };
    }
    get firstChild() { return this.children[0] || null; }
    appendChild(c) { if (c.parentNode) c.parentNode.removeChild(c); c.parentNode = this; this.children.push(c); return c; }
    removeChild(c) { this.children = this.children.filter((x) => x !== c); c.parentNode = null; return c; }
    insertBefore(c, ref) { if (c.parentNode) c.parentNode.removeChild(c); c.parentNode = this; const i = ref ? this.children.indexOf(ref) : -1; if (i < 0) this.children.push(c); else this.children.splice(i, 0, c); return c; }
    cloneNode(deep) { const c = new El(this.tagName); this.attrs.forEach((v, k) => c.attrs.set(k, v)); c.text = this.text; c.hidden = this.hidden; if (deep) this.children.forEach((x) => c.appendChild(x.cloneNode(true))); return c; }
    get textContent() { return this.text + this.children.map((c) => c.textContent).join(''); }
    set textContent(v) { this.children.forEach((c) => { c.parentNode = null; }); this.children = []; this.text = String(v); }
    addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
    click() { (this.listeners.click || []).forEach((fn) => fn({ target: this })); }
    descendants() { return this.children.flatMap((c) => [c, ...c.descendants()]); }
    matchesSimple(sel) {
      const m = sel.match(/^([a-z0-9]*)(?:\.([\w-]+))?(?:\[([\w-]+)\])?$/);
      if (!m) throw new Error(`selektoren kendes ikke: ${sel}`);
      return (!m[1] || this.tagName === m[1].toUpperCase()) && (!m[2] || this.classList.contains(m[2])) && (!m[3] || this.hasAttribute(m[3]));
    }
    querySelectorAll(selector) {
      const parts = selector.trim().split(/\s+/);
      const last = parts.pop();
      return this.descendants().filter((el) => {
        if (!el.matchesSimple(last)) return false;
        if (!parts.length) return true;
        for (let p = el.parentNode; p && p !== this.parentNode; p = p.parentNode) if (p.matchesSimple(parts[0])) return true;
        return false;
      });
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  }
  for (const [prop, name] of Object.entries(PROPS)) {
    Object.defineProperty(El.prototype, prop, { get() { return this.getAttribute(name) ?? ''; }, set(v) { this.setAttribute(name, v); } });
  }
  const body = new El('body');
  const document = { body, createElement: (tag) => new El(tag), querySelector: (s) => body.querySelector(s), querySelectorAll: (s) => body.querySelectorAll(s) };
  // $('tag', { attributter }, [børn] | 'tekst')
  const $ = (tag, attrs = {}, kids = []) => {
    const el = new El(tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    for (const kid of [].concat(kids)) { if (typeof kid === 'string') el.appendChild(Object.assign(new El('#text'), { text: kid })); else el.appendChild(kid); }
    return el;
  };
  return { document, $ };
}

// Sammenligningstabellen: overskriftsrækken og rækkerne som celler med mærke, scope og tekst.
function tableOf(html) {
  const table = block(html, /<table class="erh-tabel"[^>]*>/, 'table');
  const rows = [...table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].map(([, tr]) => (
    [...tr.matchAll(/<(th|td)\b([^>]*)>([\s\S]*?)<\/\1>/g)].map(([, tag, attrs, inner]) => ({ tag, scope: attr(attrs, 'scope'), text: plain(inner), html: inner }))
  ));
  return { table, head: rows[0], body: rows.slice(1), texts: rows.slice(1).map((r) => r.map((c) => c.text)) };
}

// Formularen til forslaget: felterne med type, navn, værdi, afkrydsning og ledetekst.
function formOf(html) {
  const m = html.match(/<form\b[^>]*action="\/forespoergsel\/aftale"[^>]*>[\s\S]*?<\/form>/);
  assert.ok(m, 'formularen til forslaget mangler');
  const src = m[0];
  const tag = src.match(/^<form\b[^>]*>/)[0];
  const labels = new Map([...src.matchAll(/<label\b[^>]*\sfor="([^"]+)"[^>]*>([\s\S]*?)<\/label>/g)].map(([, id, inner]) => [id, plain(inner)]));
  const inputs = [...src.matchAll(/<input\b[^>]*>/g)].map(([t]) => ({
    type: attr(t, 'type'), id: attr(t, 'id'), name: attr(t, 'name'), value: attr(t, 'value'),
    checked: /\schecked[\s>]/.test(t), label: labels.get(attr(t, 'id')) || '',
  }));
  const button = src.match(/<button\b[^>]*type="submit"[^>]*>([\s\S]*?)<\/button>/);
  assert.ok(button, 'formularen har ingen knap');
  return { src, method: attr(tag, 'method'), action: attr(tag, 'action'), novalidate: /\snovalidate[\s>]/.test(tag), inputs, button: plain(button[1]), buttonTag: button[0] };
}
const chosen = (f, name) => f.inputs.filter((i) => i.name === name && i.checked).map((i) => i.value);
const values = (f, name) => f.inputs.filter((i) => i.name === name).map((i) => i.value);

// Kunden vælger i formularen ud fra teksten ved feltet: pick(f, 'place', 'Butik') eller pick(f, 'seasons', ['Forår', 'Jul']).
function pick(f, name, wanted) {
  const list = [].concat(wanted);
  const group = f.inputs.filter((i) => i.name === name);
  for (const l of list) assert.ok(group.some((i) => i.label === l), `formularen har ikke valget »${l}« i ${name}`);
  for (const i of group) i.checked = list.includes(i.label);
  return f;
}
// Det, en browser sender: de skjulte felter og de afkrydsede valg – i formularens rækkefølge (seasons=foraar&seasons=jul).
function body(f) {
  const p = new URLSearchParams();
  for (const i of f.inputs) if (i.type === 'hidden' || i.checked) p.append(i.name, i.value);
  return p.toString();
}
const submit = (agent, f) => agent.post(f.action).type('form').send(body(f));

// Kundens cookie, som browseren ville få den.
function sessionOf(res) {
  const raw = (res.headers['set-cookie'] || []).find((c) => c.startsWith('lol='));
  return raw ? JSON.parse(Buffer.from(raw.split(';')[0].slice(4), 'base64').toString('utf8')) : null;
}

const post = (agent, url, data) => agent.post(url).type('form').send(data);
const setting = (db, key, value) => db.run(
  'INSERT INTO settings (key, value) VALUES (:key, :value) ON CONFLICT(key) DO UPDATE SET value = excluded.value', { key, value: String(value) },
);
const page = async (ctx) => (await ctx.agent.get('/erhverv').expect(200)).text;
const erhvervspakker = (db) => catalog.listPackages(db, { primaryGroup: 'erhverv' });

const KONTAKT = { name: 'Mette Madsen', email: 'mette@eksempel.dk', phone: '20 30 40 50', accept: '1' };
const ALLE_SAESONER = ['foraar', 'sommer', 'efteraar', 'jul'];
const FEJL = { place: 'Vælg, hvilken type sted det er.', areas: 'Vælg, hvor mange områder vi skal pynte.', seasons: 'Vælg mindst én sæson.' };

// ---------- Siden som helhed ----------

describe('erhvervssiden: sidens dele', () => {
  test('titel, beskrivelse, én h1 og de seks dele i rækkefølgen fra 10.1', async () => {
    const ctx = setup();
    const res = await ctx.agent.get('/erhverv').expect(200).expect('Content-Type', /html/);
    const html = res.text;
    assert.match(html, /<html lang="da">/);
    assert.match(html, /<title>Sæsonudsmykning til virksomheder – Pyntvognen<\/title>/);
    const description = html.match(/<meta name="description" content="([^"]+)">/);
    assert.ok(description, 'siden mangler en meta description');
    assert.match(description[1], /Sæsonudsmykning til caféer, butikker og kontorer/);
    assert.ok(description[1].length >= 70 && description[1].length <= 200, `beskrivelsen er ${description[1].length} tegn`);

    assert.equal(count(html, /<h1\b/g), 1);
    assert.match(html, /<h1 id="erhverv-title">Sæsonudsmykning til virksomheder<\/h1>/);
    assert.match(html, /<a href="\/erhverv" aria-current="page">Butik og erhverv<\/a>/); // menuen viser, hvor man er

    // Rækkefølgen: top, galleri, sammenligning, formular, enkelt sæson, links videre
    const main = mainOf(html);
    const steder = [
      '<h1 id="erhverv-title">',
      '<a class="btn btn-primary" href="#forslag">Få forslag til min virksomhed</a>',
      '>Samme sted – fire sæsoner</h2>',
      '>Engangsudsmykning eller sæsonaftale?</h2>',
      'id="forslag"',
      'action="/forespoergsel/aftale"',
      '>Lej en enkelt sæson</h2>',
      'href="/inspiration/cafeindgang-fire-saesoner"',
      'href="/kontakt?emne=',
    ].map((stykke) => [stykke, main.indexOf(stykke)]);
    for (const [stykke, i] of steder) assert.ok(i >= 0, `siden mangler: ${stykke}`);
    assert.deepEqual(steder.map(([, i]) => i), steder.map(([, i]) => i).sort((a, b) => a - b), 'delene står ikke i rækkefølgen fra 10.1');

    // Overskrifterne i orden: ét niveau ad gangen, og hver del har sin egen h2
    assert.deepEqual([...main.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/g)].map((m) => plain(m[1])), [
      'Samme sted – fire sæsoner', 'Engangsudsmykning eller sæsonaftale?', 'Få et forslag til jeres virksomhed', 'Lej en enkelt sæson', 'Vil I vide mere?',
    ]);
    // Knappen øverst peger på noget, der findes – og kun ét sted
    assert.equal(count(html, /\sid="forslag"/g), 1);
    assert.equal(count(html, /\sid="enkelt-saeson"/g), 1);
    assert.match(main, /<a class="btn btn-ghost" href="#enkelt-saeson">Lej en enkelt sæson<\/a>/);
  });

  test('ingen kode i selve siden: scriptet hentes som fil, og der er hverken style- eller on…-attributter', async () => {
    const ctx = setup();
    const res = await ctx.agent.get('/erhverv').expect(200);
    assert.match(res.headers['content-security-policy'], /script-src 'self'/);
    assert.match(res.text, /<script src="\/js\/erhverv\.js" defer><\/script>/);
    for (const [, attrs] of res.text.matchAll(/<script\b([^>]*)>/g)) assert.match(attrs, /\ssrc="\/js\/[a-z-]+\.js"/, 'et script uden fil');
    const main = mainOf(res.text);
    assert.doesNotMatch(main, /\sstyle="/);
    assert.doesNotMatch(main, /\son[a-z]+="/);
    assert.doesNotMatch(main, /(?:src|href)="(?:https?:)?\/\//); // ingen eksterne adresser
    // Stilarket og scriptet findes
    assert.match(res.text, /<link rel="stylesheet" href="\/css\/erhverv\.css">/);
    await ctx.agent.get('/css/erhverv.css').expect(200).expect('Content-Type', /css/);
    await ctx.agent.get('/js/erhverv.js').expect(200).expect('Content-Type', /javascript/);
  });

  test('virksomheden tiltales »I« og »jeres«, og ordene følger ordlisten i 8.6', async () => {
    const ctx = setup();
    const html = await page(ctx);
    const tekst = plain(mainOf(html));
    for (const ord of [/\bkurv/i, /\bbestil/i, /\bkøb/i, /lejeforespørgsel/i, /mest populære/i, /på lager/i, /\budsolgt/i, /undefined/, /NaN/, /\[object/, /12 34 56 78/, /hej@lysogloejer\.dk/]) {
      assert.doesNotMatch(tekst, ord);
    }
    // Ingen »du« på en side til virksomheder (knappens »min virksomhed« er ordlyden fra designbeskrivelsen)
    const ordene = new Set(tekst.toLowerCase().split(/[^a-zæøåé]+/));
    for (const ord of ['du', 'dig', 'din', 'dit', 'dine']) assert.ok(!ordene.has(ord), `siden siger »${ord}« til en virksomhed`);
    for (const ord of ['i', 'jeres']) assert.ok(ordene.has(ord), `siden bruger ikke »${ord}«`);
    assert.match(tekst, /føj den til jeres forespørgsel/);
    assert.match(tekst, /Intet er aftalt, før I har sagt ja\./);
    // Ingen opdigtede kunder, udtalelser eller svartider
    assert.doesNotMatch(tekst, /udtalelse|anbefaler|vores kunder|tilfredse|inden for \d+ (timer|dage|hverdage)/i);
  });

  test('links videre: guiden om caféens indgang, når den er aktiv – og altid kontakt', async () => {
    const ctx = setup();
    const mere = block(await page(ctx), /<section\b[^>]*aria-labelledby="mere-title"[^>]*>/, 'section');
    assert.match(mere, /<a class="tile" href="\/inspiration\/cafeindgang-fire-saesoner"><span class="tile-title">Sådan får caféens indgang fire udtryk på et år<\/span>/);
    assert.match(mere, /<a class="tile" href="\/kontakt\?emne=Firma%20eller%20forening"><span class="tile-title">Skriv til os<\/span>/);
    assert.equal(count(mere, /<li>/g), 2);
    // Kontaktsiden tager imod emnet
    const kontakt = await ctx.agent.get('/kontakt?emne=Firma%20eller%20forening').expect(200);
    assert.match(kontakt.text, /Firma eller forening/);

    // Skjult guide: linket er væk, kontakt står der stadig – og teksten lover ikke en guide
    ctx.db.run("UPDATE guides SET active = 0 WHERE slug = 'cafeindgang-fire-saesoner'");
    const uden = block(await page(ctx), /<section\b[^>]*aria-labelledby="mere-title"[^>]*>/, 'section');
    assert.doesNotMatch(uden, /\/inspiration\//);
    assert.doesNotMatch(plain(uden), /guide/i);
    assert.match(plain(uden), /^Vil I vide mere\? Skriv til os om jeres sted\./);
    assert.match(uden, /href="\/kontakt\?emne=Firma%20eller%20forening"/);
    assert.equal(count(uden, /<li>/g), 1);
  });

  test('guiden findes også, når ejeren har givet den en ny adresse – eller når der kun er en anden guide til erhverv', async () => {
    const ctx = setup();
    const { db } = ctx;
    const mere = async () => block(await page(ctx), /<section class="section-tight section-alt erh-mere"[^>]*>/, 'section');
    db.run("UPDATE guides SET slug = 'cafeens-indgang-aaret-rundt' WHERE slug = 'cafeindgang-fire-saesoner'");
    let del = await mere();
    assert.match(del, /<a class="tile" href="\/inspiration\/cafeens-indgang-aaret-rundt"><span class="tile-title">Sådan får caféens indgang fire udtryk på et år<\/span>/);
    assert.match(plain(del), /Læs guiden, eller skriv til os om jeres sted\./);
    // Skjules den, er der ingen anden guide til erhverv – påskeguiden hører til påskepakken og bruges ikke
    db.run("UPDATE guides SET active = 0 WHERE slug = 'cafeens-indgang-aaret-rundt'");
    del = await mere();
    assert.ok(db.get("SELECT 1 AS ok FROM guides WHERE slug = 'paaskepynt-hjemme-butik-kontor' AND active = 1"), 'påskeguiden skal stadig være synlig');
    assert.doesNotMatch(del, /\/inspiration\//);
    assert.match(plain(del), /Skriv til os om jeres sted\./);
    // En anden guide, hvis pakke hører til erhverv, tager pladsen
    db.run("UPDATE guides SET active = 1, package_id = (SELECT id FROM packages WHERE slug = 'firmaets-indgang'), slug = 'pynt-firmaets-indgang', title = 'Sådan pynter I firmaets indgang' WHERE slug = 'paaskepynt-hjemme-butik-kontor'");
    del = await mere();
    assert.match(del, /href="\/inspiration\/pynt-firmaets-indgang"/);
  });

  test('trinene under formularen lover kun det, de næste sider spørger om', async () => {
    const ctx = setup();
    const trin = plain(block(forslagOf(await page(ctx)), /<ol class="step-list">/, 'ol'));
    assert.match(trin, /På næste side skriver I postnummer og gerne, hvornår I vil i gang\. Derefter jeres kontaktoplysninger – og gerne lidt om stedet\./);
    // Og det passer: trin 1 spørger om postnummer og »hvornår«, trin 2 om kontaktoplysninger og en besked
    const _csrf = await csrfOf(ctx.agent, '/erhverv');
    await post(ctx.agent, '/forespoergsel/aftale', { _csrf, place: 'cafe', areas: '1', seasons: ['jul'] }).expect(302);
    const trin1 = (await ctx.agent.get('/forespoergsel').expect(200)).text;
    assert.match(trin1, /<label for="postcode">/);
    assert.match(trin1, /Hvornår vil I gerne i gang\?/);
    assert.doesNotMatch(trin1, /<label for="(name|email|message)">/);
  });

  test('alle interne links på siden fører til en side, der findes', async () => {
    const ctx = setup();
    const main = mainOf(await page(ctx));
    const links = [...new Set([...main.matchAll(/<a\b[^>]*\shref="(\/[^"#]*)/g)].map((m) => decode(m[1])))];
    assert.ok(links.length >= 7, `kun ${links.length} links`); // fem opsætninger, guiden og kontakt
    for (const url of links) await ctx.agent.get(url).expect(200);
    // Ankrene peger på noget, der findes på siden
    for (const [, id] of main.matchAll(/<a\b[^>]*\shref="#([^"]+)"/g)) assert.match(main, new RegExp(`\\sid="${id}"`), `#${id} findes ikke`);
  });
});

// ---------- Galleriet ----------

describe('galleriet »Samme sted – fire sæsoner«', () => {
  test('alle 12 billeder står i rækker pr. sted – med beskrivelse, billedtekst, mærke og link', async () => {
    const ctx = setup();
    const html = await page(ctx);
    const figs = figures(html);
    assert.equal(figs.length, 12);
    // Tre steder med hver fire sæsoner, i årets rækkefølge
    assert.deepEqual([...new Set(figs.map((f) => `${f.area}:${f.areaName}`))], ['indgang:Caféindgang', 'vindue:Butiksvindue', 'reception:Reception']);
    for (const area of ['indgang', 'vindue', 'reception']) {
      const egne = figs.filter((f) => f.area === area);
      assert.deepEqual(egne.map((f) => f.season), ALLE_SAESONER, area);
      assert.deepEqual(egne.map((f) => f.heading), ['Forår', 'Sommer', 'Efterår', 'Jul'], area);
      assert.deepEqual(egne.map((f) => f.seasonName), ['Forår', 'Sommer', 'Efterår', 'Jul'], area);
    }

    // Beskrivelse og billedtekst kommer fra catalog.listShowcase: »<område> <sæson>: <billedtekst>«
    // Toppens billede (Butiksvindue til jul) står først på siden og er beskrevet dér – i rækken er det en gentagelse med alt="",
    // men vælgeren får beskrivelsen fra data-alt.
    const rows = catalog.listShowcase(ctx.db).flatMap((sted) => sted.rows);
    assert.equal(rows.length, 12);
    const heroSrc = '/img/seed/erhverv-vindue-jul.svg';
    for (const f of figs) {
      const row = rows.find((r) => r.area === f.area && r.season === f.season);
      assert.equal(f.src, row.image_url);
      assert.equal(f.describedAs, row.alt);
      assert.equal(f.alt, f.src === heroSrc ? '' : row.alt, f.src);
      assert.equal(f.caption, row.caption);
      assert.ok(f.caption.length > 10, `${f.area}/${f.season} mangler billedtekst`);
      assert.equal(f.describedAs, `${f.areaName} ${catalog.SEASON_PHRASES[f.season]}: ${f.caption}`);
      assert.equal(f.title, `${f.areaName} ${catalog.SEASON_PHRASES[f.season]}`);
      assert.equal(f.mark, true, `${f.src} mangler mærket »Inspiration«`); // tegningerne er ikke vores egne fotos
      assert.match(f.img, /\sloading="lazy"/);
      assert.match(f.img, /\swidth="600" height="450"/);
      assert.ok(fs.existsSync(path.join(__dirname, '..', 'public', f.src)), `billedfilen findes ikke: ${f.src}`);
    }
    assert.equal(figs.find((f) => f.area === 'indgang' && f.season === 'jul').alt,
      'Caféindgang til jul: Grantræer med lys i krukker, en julekrans med lys på døren og lysende gaveæsker');
    assert.equal(figs.find((f) => f.area === 'vindue' && f.season === 'foraar').alt,
      'Butiksvindue om foråret: Grene med påskeæg og forårsblomster i udstillingen og plantekummer med forårsblomster foran');
    assert.equal(new Set(figs.map((f) => f.src)).size, 12); // tolv forskellige billeder
    assert.equal(new Set(figs.map((f) => f.describedAs)).size, 12);

    // »Se opsætningen« ved de fire billeder, der har en pakke – de andre steder løses med et forslag
    assert.deepEqual(figs.filter((f) => f.area === 'indgang').map((f) => f.link), [
      { href: '/opsaetninger/cafe-indgang-foraar', text: 'Se opsætningen: Caféens indgang – forår' },
      { href: '/opsaetninger/cafe-indgang-sommer', text: 'Se opsætningen: Caféens indgang – sommer' },
      { href: '/opsaetninger/cafe-indgang-efteraar', text: 'Se opsætningen: Caféens indgang – efterår' },
      { href: '/opsaetninger/cafe-indgang-jul', text: 'Se opsætningen: Caféens indgang – jul' },
    ]);
    for (const f of figs.filter((x) => x.area !== 'indgang')) assert.deepEqual(f.link, { href: '#forslag', text: `Få et forslag: ${f.title}` });
    assert.equal(count(sectionOf(html, 'saesoner'), />Se opsætningen</g), 4);

    // Hvert sted er et afsnit med sin egen overskrift
    for (const area of ['indgang', 'vindue', 'reception']) {
      assert.match(html, new RegExp(`<section class="erh-sted" data-area="${area}" aria-labelledby="sted-${area}">\\s*<h3 id="sted-${area}">`));
    }
  });

  test('vælgeren starter på den aktuelle sæson – og toppens billede er sæsonens', async () => {
    const ctx = setup();
    const jul = await page(ctx);
    assert.equal(catalog.currentSeason(process.env.LYS_TODAY), 'jul');
    assert.match(jul, /<div class="erh-galleri" data-erh-galleri data-season="jul">/);
    // Toppen viser sæsonen fra et andet sted end det, galleriet starter på. Billedet står først på siden og er beskrevet her
    // (designbeskrivelsens afsnit 2) – med JavaScript er galleriets rækker skjult, så ellers ville ingen beskrivelse af det være tilbage.
    const top = block(jul, /<section class="hero erh-hero"[^>]*>/, 'section');
    assert.match(top, /<img src="\/img\/seed\/erhverv-vindue-jul\.svg" alt="Butiksvindue til jul: [^"]+" width="1200" height="900" fetchpriority="high">/);
    assert.equal(figures(jul).find((f) => f.area === 'vindue' && f.season === 'jul').alt, ''); // gentagelsen i rækken
    assert.match(top, /<span class="mark mark-inspiration">Inspiration</);
    assert.match(sectionOf(jul, 'enkelt-saeson'), /<p class="card-eyebrow">Lige nu: Jul<\/p>\s*<h3 class="card-title"><a href="\/opsaetninger\/cafe-indgang-jul">/);

    const foer = process.env.LYS_TODAY;
    try {
      process.env.LYS_TODAY = '2026-04-10';
      assert.equal(catalog.currentSeason('2026-04-10'), 'foraar');
      const foraar = await page(ctx);
      assert.match(foraar, /<div class="erh-galleri" data-erh-galleri data-season="foraar">/);
      assert.match(block(foraar, /<section class="hero erh-hero"[^>]*>/, 'section'), /<img src="\/img\/seed\/erhverv-vindue-foraar\.svg" alt="Butiksvindue om foråret: /);
      assert.match(sectionOf(foraar, 'enkelt-saeson'), /<p class="card-eyebrow">Lige nu: Forår<\/p>\s*<h3 class="card-title"><a href="\/opsaetninger\/cafe-indgang-foraar">/);
      assert.equal(figures(foraar).length, 12); // rækkerne er de samme hele året
    } finally {
      process.env.LYS_TODAY = foer;
    }
  });

  test('manglende billeder giver hverken huller eller knapper uden indhold', async () => {
    const ctx = setup();
    const { db } = ctx;
    db.run("DELETE FROM showcase WHERE area = 'reception'"); // et helt sted mangler
    db.run("DELETE FROM showcase WHERE area = 'vindue' AND season IN ('sommer', 'efteraar')"); // to sæsoner mangler
    db.run("UPDATE showcase SET image_url = '' WHERE area = 'indgang' AND season = 'sommer'"); // en række uden billede
    db.run("UPDATE showcase SET caption = '' WHERE area = 'vindue' AND season = 'jul'"); // et billede uden billedtekst
    // Rækker, siden ikke kender, springes over
    db.run("INSERT INTO showcase (area, season, image_url, caption) VALUES ('lager', 'jul', '/img/seed/erhverv-indgang-jul.svg', 'Et ukendt sted')");
    db.run("INSERT INTO showcase (area, season, image_url, caption) VALUES ('indgang', 'vinter', '/img/seed/erhverv-indgang-jul.svg', 'En ukendt sæson')");

    const html = await page(ctx);
    const figs = figures(html);
    assert.deepEqual(figs.map((f) => `${f.area}/${f.season}`), ['indgang/foraar', 'indgang/efteraar', 'indgang/jul', 'vindue/foraar', 'vindue/jul']);
    const galleri = sectionOf(html, 'saesoner');
    assert.doesNotMatch(galleri, /Reception|Et ukendt sted|En ukendt sæson|data-area="lager"|data-season="vinter"/);
    assert.equal(count(galleri, /<li>/g), 5); // ingen tomme pladser i rækkerne
    assert.equal(count(galleri, /<section class="erh-sted"/g), 2);
    assert.doesNotMatch(galleri, /<ul class="erh-raekke plain">\s*<\/ul>/);
    assert.doesNotMatch(html, /\ssrc=""/);
    for (const f of figs) {
      assert.ok(f.src && f.describedAs && f.link && f.link.href && f.link.text, `${f.area}/${f.season} er ikke komplet`);
    }
    // Uden billedtekst: beskrivelsen er stedet og sæsonen, og der står ingen tom tekst under billedet
    const udenTekst = figs.find((f) => f.area === 'vindue' && f.season === 'jul');
    assert.equal(udenTekst.describedAs, 'Butiksvindue til jul');
    assert.equal(udenTekst.caption, '');
    assert.doesNotMatch(galleri, /<span class="erh-billedtekst">\s*<\/span>/);
    assert.equal(count(html, /<h1\b/g), 1);
    assert.doesNotMatch(plain(mainOf(html)), /undefined|NaN/);
  });

  test('»Se opsætningen« kun, når billedet har en aktiv opsætning', async () => {
    const ctx = setup();
    const { db } = ctx;
    db.run("UPDATE packages SET active = 0 WHERE slug = 'cafe-indgang-jul'"); // skjult opsætning
    db.run("UPDATE showcase SET package_id = NULL WHERE area = 'indgang' AND season = 'foraar'"); // ingen opsætning
    db.run("UPDATE showcase SET package_id = (SELECT id FROM packages WHERE slug = 'firmaets-indgang') WHERE area = 'reception' AND season = 'jul'");
    const html = await page(ctx);
    const link = (area, season) => figures(html).find((f) => f.area === area && f.season === season).link;
    assert.deepEqual(link('indgang', 'jul'), { href: '#forslag', text: 'Få et forslag: Caféindgang til jul' });
    assert.deepEqual(link('indgang', 'foraar'), { href: '#forslag', text: 'Få et forslag: Caféindgang om foråret' });
    assert.deepEqual(link('indgang', 'sommer'), { href: '/opsaetninger/cafe-indgang-sommer', text: 'Se opsætningen: Caféens indgang – sommer' });
    assert.deepEqual(link('reception', 'jul'), { href: '/opsaetninger/firmaets-indgang', text: 'Se opsætningen: Pynt til firmaets indgang' });
    assert.doesNotMatch(mainOf(html), /cafe-indgang-jul"/); // den skjulte opsætning linkes der ikke til nogen steder
    assert.equal(count(sectionOf(html, 'saesoner'), />Se opsætningen</g), 3);
  });

  test('mærket »Inspiration« står kun på de billeder, det gælder', async () => {
    const ctx = setup();
    const { db } = ctx;
    // Ejerens eget foto er ikke inspiration – medmindre det er mærket i admin
    db.run("UPDATE showcase SET image_url = '/uploads/vores-reception.jpg' WHERE area = 'reception' AND season = 'jul'");
    db.run("UPDATE showcase SET image_url = '/uploads/laant-billede.jpg' WHERE area = 'reception' AND season = 'sommer'");
    catalog.markInspiration(db, '/uploads/laant-billede.jpg');
    const figs = figures(await page(ctx));
    const fig = (season) => figs.find((f) => f.area === 'reception' && f.season === season);
    assert.equal(fig('jul').src, '/uploads/vores-reception.jpg');
    assert.equal(fig('jul').mark, false);
    assert.equal(fig('sommer').mark, true);
    assert.equal(fig('foraar').mark, true);
    assert.equal(figs.filter((f) => f.mark).length, 11);
  });

  test('uden billeder i galleriet: delen er væk, og resten af siden står', async () => {
    const ctx = setup();
    ctx.db.run('DELETE FROM showcase');
    const html = await page(ctx);
    const main = mainOf(html);
    assert.doesNotMatch(main, /Samme sted – fire sæsoner|data-erh-galleri|erh-sted|id="saesoner"/);
    assert.equal(figures(html).length, 0);
    // Toppen står uden billede – ikke med et tomt
    const top = block(html, /<section class="hero erh-hero"[^>]*>/, 'section');
    assert.doesNotMatch(top, /<img\b/);
    assert.match(top, /<div class="wrap hero-grid hero-grid-text">/);
    assert.equal(count(html, /<h1\b/g), 1);
    assert.match(main, /<a class="btn btn-primary" href="#forslag">Få forslag til min virksomhed<\/a>/);
    assert.equal(tableOf(html).body.length, 4);
    assert.equal(formOf(html).inputs.filter((i) => i.name === 'seasons').length, 4);
    // »Lej en enkelt sæson« viser stadig alle fem opsætninger – nu uden en fremhævet, og med deres egne billedbeskrivelser
    const enkelt = sectionOf(html, 'enkelt-saeson');
    assert.doesNotMatch(enkelt, /Lige nu:/);
    assert.equal(count(enkelt, /<article class="card card-package/g), 5);
    assert.equal(count(enkelt, /<img\b[^>]*\salt=""/g), 0);
    assert.doesNotMatch(plain(main), /undefined|NaN/);
  });

  test('scriptet bygger vælgeren af sidens egne rækker: knapper med aria-pressed, og skiftet læses høfligt op', () => {
    const js = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'erhverv.js'), 'utf8');
    assert.match(js, /querySelector\('\[data-erh-galleri\]'\)/);
    assert.match(js, /getAttribute\('data-season'\)/); // starter på sæsonen fra serveren
    assert.match(js, /el\('button'/);
    assert.match(js, /\.type = 'button'/);
    assert.match(js, /setAttribute\('aria-pressed', /);
    assert.match(js, /setAttribute\('aria-live', 'polite'\)/);
    assert.match(js, /setAttribute\('role', 'group'\)/);
    assert.match(js, /\.hidden = true/); // rækkerne skjules først, når vælgeren er bygget
    // Indhold sættes som tekst – aldrig som html – og intet hentes udefra
    assert.doesNotMatch(js, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function|https?:\/\//);
  });

  test('vælgeren virker: et klik skifter det store billede, beskrivelsen, aria-pressed og teksten – og de små billeder har mærket', () => {
    // Scriptet køres mod et lille DOM med samme opbygning som sidens rækker (to steder, to sæsoner hver). Toppens billede går
    // igen i rækken med alt="" – beskrivelsen står i data-alt, og vælgeren skal bruge den.
    const { document, $ } = fakeDocument();
    const rod = $('div', { 'data-erh-galleri': '', 'data-season': 'jul' });
    document.body.appendChild(rod);
    const raekke = (area, navn, billeder) => {
      const afsnit = $('section', { 'data-area': area }, [$('h3', {}, navn)]);
      for (const b of billeder) {
        const figur = $('figure', { 'data-season': b.season, 'data-name': b.name, 'data-title': `${navn} ${b.name}`, 'data-alt': b.alt }, [
          $('div', { class: 'media' }, [$('img', { src: b.src, alt: b.imgAlt ?? b.alt }),
            $('span', { class: 'mark mark-inspiration' }, ['Inspiration', $('span', { class: 'visually-hidden' }, ': Billedet er en illustration')])]),
          $('figcaption', {}, [$('span', { class: 'erh-billedtekst' }, b.caption), $('a', { href: b.href }, 'Se opsætningen')]),
        ]);
        afsnit.appendChild(figur);
      }
      rod.appendChild(afsnit);
      return afsnit;
    };
    const cafe = raekke('indgang', 'Caféindgang', [
      { season: 'foraar', name: 'Forår', src: '/a-foraar.svg', alt: 'Café om foråret', caption: 'Påskeliljer', href: '/opsaetninger/a' },
      { season: 'jul', name: 'Jul', src: '/a-jul.svg', alt: 'Café til jul', caption: 'Grantræer', href: '/opsaetninger/b' },
    ]);
    const vindue = raekke('vindue', 'Butiksvindue', [
      { season: 'foraar', name: 'Forår', src: '/b-foraar.svg', alt: 'Vindue om foråret', caption: 'Grene', href: '#forslag' },
      { season: 'jul', name: 'Jul', src: '/b-jul.svg', alt: 'Vindue til jul', imgAlt: '', caption: 'Juletræ', href: '#forslag' },
    ]);
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'erhverv.js'), 'utf8'), { document, window: {}, setTimeout: () => 0 });

    // Rækkerne er skjult, og vælgeren står først – den starter på det første sted i sæsonen fra serveren
    assert.equal(cafe.hidden, true);
    assert.equal(vindue.hidden, true);
    const vaelger = rod.children[0];
    assert.equal(vaelger.className, 'erh-vaelger');
    const stort = vaelger.querySelector('.erh-scene').querySelector('img');
    const steder = vaelger.querySelector('.erh-steder').children;
    const thumbs = () => vaelger.querySelector('.erh-saesoner').children;
    const om = vaelger.querySelector('.erh-om');
    const pressed = (list) => list.map((k) => k.getAttribute('aria-pressed'));
    assert.deepEqual([stort.src, stort.alt], ['/a-jul.svg', 'Café til jul']);
    assert.deepEqual(pressed(steder), ['true', 'false']);
    assert.deepEqual(pressed(thumbs()), ['false', 'true']);
    assert.equal(om.textContent, 'Caféindgang JulGrantræerSe opsætningen');
    assert.equal(om.getAttribute('aria-live'), 'polite');
    // Det store billede har mærket med forklaringen; de små har et lille mærke uden forklaring, skjult for skærmlæsere
    assert.equal(vaelger.querySelector('.erh-scene').querySelector('.mark-inspiration').textContent, 'Inspiration: Billedet er en illustration');
    for (const knap of thumbs()) {
      const maerke = knap.querySelector('.mark-inspiration');
      assert.ok(maerke, 'det lille billede mangler mærket »Inspiration«');
      assert.equal(maerke.textContent, 'Inspiration');
      assert.equal(maerke.getAttribute('aria-hidden'), 'true');
      assert.equal(knap.querySelector('img').alt, '');
    }

    // Klik på sæsonen »Forår«
    thumbs()[0].click();
    assert.deepEqual([stort.src, stort.alt], ['/a-foraar.svg', 'Café om foråret']);
    assert.deepEqual(pressed(thumbs()), ['true', 'false']);
    assert.equal(om.textContent, 'Caféindgang ForårPåskeliljerSe opsætningen');

    // Klik på stedet »Butiksvindue«: samme sæson, nyt sted – og beskrivelsen fra data-alt, selv om billedet i rækken har alt=""
    steder[1].click();
    assert.deepEqual([stort.src, stort.alt], ['/b-foraar.svg', 'Vindue om foråret']);
    assert.deepEqual(pressed(steder), ['false', 'true']);
    thumbs()[1].click();
    assert.deepEqual([stort.src, stort.alt], ['/b-jul.svg', 'Vindue til jul']);
    assert.equal(om.querySelector('a').getAttribute('href'), '#forslag');
    assert.equal(vaelger.querySelector('.erh-scene').querySelectorAll('.mark-inspiration').length, 1); // mærket skiftes, ikke lægges oven på
  });
});

// ---------- Sammenligningen ----------

describe('sammenligningen »Engangsudsmykning eller sæsonaftale?«', () => {
  test('en rigtig tabel med kolonne- og rækkeoverskrifter og teksterne fra 10.1', async () => {
    const ctx = setup();
    const t = tableOf(await page(ctx));
    assert.match(t.table, /<caption class="visually-hidden">Engangsudsmykning og sæsonaftale sammenlignet<\/caption>/);
    assert.deepEqual(t.head.map((c) => [c.tag, c.scope, c.text]), [['td', null, ''], ['th', 'col', 'Engangsudsmykning'], ['th', 'col', 'Sæsonaftale']]);
    for (const row of t.body) assert.deepEqual(row.map((c) => [c.tag, c.scope]), [['th', 'row'], ['td', null], ['td', null]]);
    assert.deepEqual(t.texts, [
      ['Antal områder', 'Ét område pr. opsætning', 'Op til 2 områder'],
      ['Årlige skift', 'Ét – til den sæson, I vælger', '4 årlige skift'],
      ['Inkluderet service', 'Selvafhentning. Levering, opsætning og nedtagning kan tilkøbes', 'Lokal levering og opsætning i aftalt omfang'],
      ['Prisgrundlag', 'Pris pr. opsætning – fra 475 kr. Eksempelpris inkl. moms', 'Fast pris pr. måned – regneeksempel: 1.795 kr. pr. måned Eksempelpris inkl. moms'],
    ]);
    // Rækkerne lægges om på små skærme (CSS), så tabellens roller står udtrykkeligt i html'en
    assert.match(t.table, /^<table class="erh-tabel" role="table">/);
    assert.equal(count(t.table, /<tr role="row">/g), 5);
    assert.equal(count(t.table, /role="rowheader" scope="row"/g), 4);
    assert.equal(count(t.table, /role="columnheader" scope="col"/g), 2);
    assert.equal(count(t.table, /<td role="cell">/g), 9);
  });

  test('tallene følger indstillingerne', async () => {
    const ctx = setup();
    const { db } = ctx;
    setting(db, 'agreement_areas', 3);
    setting(db, 'agreement_shifts', 6);
    setting(db, 'agreement_price', 2450);
    let html = await page(ctx);
    let t = tableOf(html);
    assert.deepEqual(t.texts.map((r) => r[2]), [
      'Op til 3 områder', '6 årlige skift', 'Lokal levering og opsætning i aftalt omfang',
      'Fast pris pr. måned – regneeksempel: 2.450 kr. pr. måned Eksempelpris inkl. moms',
    ]);
    assert.match(plain(sectionOf(html, 'sammenlign')), /Sæsonaftalens pris er et regneeksempel med op til 3 områder og 6 årlige skift\./);
    assert.doesNotMatch(plain(sectionOf(html, 'sammenlign')), /1\.795|Op til 2|4 årlige/);

    // Ental: ét område og ét skift
    setting(db, 'agreement_areas', 1);
    setting(db, 'agreement_shifts', 1);
    html = await page(ctx);
    t = tableOf(html);
    assert.deepEqual(t.texts.map((r) => r[2]).slice(0, 2), ['Ét område', '1 årligt skift']);
    assert.match(plain(sectionOf(html, 'sammenlign')), /regneeksempel med op til 1 område og 1 årligt skift\./);
  });

  test('begge beløb bærer prismærket – »Eksempelpris inkl. moms« før og »inkl. moms« efter, at priserne er godkendt', async () => {
    const ctx = setup();
    const pris = (t) => t.body[3].slice(1).map((c) => c.html);
    const foer = tableOf(await page(ctx));
    assert.equal(count(foer.table, /<span class="price-note price-note-example">Eksempelpris inkl\. moms<\/span>/g), 2);
    for (const celle of pris(foer)) {
      // Mærket står lige efter beløbet – i samme celle
      assert.match(celle, /<strong class="erh-beloeb">[\d.]+ kr\.<\/strong>[\s\S]*<span class="price-note price-note-example">Eksempelpris inkl\. moms<\/span>/);
    }

    setting(ctx.db, 'prices_approved', 1);
    const html = await page(ctx);
    const efter = tableOf(html);
    assert.equal(count(efter.table, /<span class="price-note">inkl\. moms<\/span>/g), 2);
    for (const celle of pris(efter)) assert.match(celle, /<strong class="erh-beloeb">[\d.]+ kr\.<\/strong>[\s\S]*<span class="price-note">inkl\. moms<\/span>/);
    assert.deepEqual(efter.texts[3], ['Prisgrundlag', 'Pris pr. opsætning – fra 475 kr. inkl. moms', 'Fast pris pr. måned – regneeksempel: 1.795 kr. pr. måned inkl. moms']);
    assert.doesNotMatch(mainOf(html), /Eksempelpris|eksempelpriser/); // heller ikke ved kortene længere nede
    // Hvert beløb på siden har et mærke i nærheden: i tabellen, på det fremhævede kort og under de små kort
    assert.match(sectionOf(html, 'enkelt-saeson'), /<p class="price-note price-note-block">Alle beløb er inkl\. moms<\/p>/);
  });

  test('sæsonaftalens beløb står som et regneeksempel – ikke som en pris, man kan få', async () => {
    const ctx = setup();
    const html = await page(ctx);
    const t = tableOf(html);
    assert.match(t.body[3][2].html, /regneeksempel: <strong class="erh-beloeb">1\.795 kr\.<\/strong> <span class="erh-enhed">pr\. måned<\/span>/);
    assert.match(sectionOf(html, 'sammenlign'), /<p class="erh-tabel-note">Sæsonaftalens pris er et regneeksempel med op til 2 områder og 4 årlige skift\. Jeres pris afhænger af stedet og omfanget og står i tilbuddet\. Intet er aftalt, før I har sagt ja\.<\/p>/);
    // Beløbet står kun dér, hvor der står »regneeksempel«
    assert.equal(count(mainOf(html), /1\.795 kr\./g), 1);
  });

  test('»fra« er den billigste aktive erhvervspakke, der har en pris', async () => {
    const ctx = setup();
    const { db } = ctx;
    const fra = async () => tableOf(await page(ctx)).texts[3][1];
    assert.equal(Math.min(...erhvervspakker(db).filter((p) => p.hasPrice).map((p) => p.price)), 475);
    assert.equal(await fra(), 'Pris pr. opsætning – fra 475 kr. Eksempelpris inkl. moms');

    // En billigere pakke til private tæller ikke med
    db.run("UPDATE packages SET price = 95 WHERE slug = 'sommerfest-lille-have'");
    assert.equal(await fra(), 'Pris pr. opsætning – fra 475 kr. Eksempelpris inkl. moms');
    // Prisen ændres i admin
    db.run("UPDATE packages SET price = 425 WHERE slug = 'firmaets-indgang'");
    assert.equal(await fra(), 'Pris pr. opsætning – fra 425 kr. Eksempelpris inkl. moms');
    // »Pris efter aftale« (0 kr.) er ikke den billigste pris
    db.run("UPDATE packages SET price = 0 WHERE slug = 'firmaets-indgang'");
    assert.equal(await fra(), 'Pris pr. opsætning – fra 475 kr. Eksempelpris inkl. moms');
    // En skjult pakke tæller ikke med
    db.run("UPDATE packages SET active = 0 WHERE slug = 'cafe-indgang-foraar'");
    assert.equal(await fra(), 'Pris pr. opsætning – fra 545 kr. Eksempelpris inkl. moms');

    // Ingen erhvervspakke har en pris: »fra« udelades helt – der står aldrig »fra 0 kr.«
    db.run("UPDATE packages SET price = 0 WHERE slug LIKE 'cafe-indgang-%'");
    const html = await page(ctx);
    const t = tableOf(html);
    assert.equal(t.texts[3][1], 'Pris pr. opsætning');
    assert.doesNotMatch(t.body[3][1].html, /price-note|erh-pris|fra/);
    assert.equal(t.texts[3][2], 'Fast pris pr. måned – regneeksempel: 1.795 kr. pr. måned Eksempelpris inkl. moms'); // regneeksemplet står der stadig
    assert.doesNotMatch(plain(mainOf(html)), /(^|[^\d.])0 kr\./);
  });

  test('tomme indstillinger: ingen tal, ingen »0 kr.« og ingen »NaN« – siden står stadig', async () => {
    const ctx = setup();
    const { db } = ctx;
    for (const tomt of ['', '   ', 'abc', '0', '-5']) {
      for (const key of ['agreement_price', 'agreement_areas', 'agreement_shifts']) setting(db, key, tomt);
      const html = await page(ctx);
      const t = tableOf(html);
      assert.deepEqual(t.texts.map((r) => r[2]), [
        'Efter aftale', 'Efter aftale', 'Lokal levering og opsætning i aftalt omfang', 'Fast pris pr. måned – den står i jeres tilbud',
      ], `indstillingerne er »${tomt}«`);
      assert.equal(count(t.table, /<span class="price-note/g), 1); // kun ved »fra 475 kr.«
      assert.match(sectionOf(html, 'sammenlign'), /<p class="erh-tabel-note">Prisen på en sæsonaftale afhænger af stedet og omfanget\. I får den i tilbuddet\. Intet er aftalt, før I har sagt ja\.<\/p>/);
      const tekst = plain(mainOf(html));
      assert.doesNotMatch(tekst, /NaN|undefined|regneeksempel|(^|[^\d.])0 kr\.|Op til 0|\b0 årlige/i, `indstillingerne er »${tomt}«`);
    }

    // Kun prisen mangler: omfanget står der, beløbet gør ikke
    setting(db, 'agreement_areas', 2);
    setting(db, 'agreement_shifts', 4);
    let t = tableOf(await page(ctx));
    assert.deepEqual(t.texts.map((r) => r[2]), ['Op til 2 områder', '4 årlige skift', 'Lokal levering og opsætning i aftalt omfang', 'Fast pris pr. måned – den står i jeres tilbud']);
    // Kun omfanget mangler: regneeksemplet nævner ikke områder og skift
    setting(db, 'agreement_price', '1795');
    setting(db, 'agreement_areas', '');
    setting(db, 'agreement_shifts', '');
    const html = await page(ctx);
    t = tableOf(html);
    assert.deepEqual(t.texts.map((r) => r[2]).slice(0, 2), ['Efter aftale', 'Efter aftale']);
    assert.match(sectionOf(html, 'sammenlign'), /<p class="erh-tabel-note">Sæsonaftalens pris er et regneeksempel\. Jeres pris afhænger af stedet og omfanget og står i tilbuddet\. Intet er aftalt, før I har sagt ja\.<\/p>/);

    // Serviceområdet vises kun, når det er udfyldt
    assert.match(forslagOf(html), /<p class="erh-omraade">Vores serviceområde er <strong>Roskilde og nærmeste omegn<\/strong>\.<\/p>/);
    setting(db, 'service_area', '');
    assert.doesNotMatch(mainOf(await page(ctx)), /serviceområde|erh-omraade/i);
  });

  test('tal skrevet på dansk: »1.795« er 1.795 kr. – og forespørgslen viser samme regneeksempel som siden', async () => {
    const ctx = setup();
    const { db, agent } = ctx;
    setting(db, 'agreement_price', '1.795');
    setting(db, 'agreement_areas', '2');
    setting(db, 'agreement_shifts', '1');
    const t = tableOf(await page(ctx));
    assert.deepEqual(t.texts.map((r) => r[2]), [
      'Op til 2 områder', '1 årligt skift', 'Lokal levering og opsætning i aftalt omfang',
      'Fast pris pr. måned – regneeksempel: 1.795 kr. pr. måned Eksempelpris inkl. moms',
    ]);
    // Det samme regneeksempel ved forslaget i »Min forespørgsel« – med ental for ét skift
    const _csrf = await csrfOf(agent, '/erhverv');
    await post(agent, '/forespoergsel/aftale', { _csrf, place: 'cafe', areas: '2', seasons: ['foraar', 'jul'] }).expect(302);
    const kurv = plain(mainOf((await agent.get('/forespoergsel').expect(200)).text));
    assert.match(kurv, /Regneeksempel: en sæsonaftale med op til 2 områder og 1 årligt skift koster 1\.795 kr\. pr\. måned/);
    // Tal, siden ikke kan bruge, giver hverken et eksempel på siden eller i forespørgslen
    for (const skaev of ['0.5', 'Infinity', '-1795']) {
      setting(db, 'agreement_price', skaev);
      assert.match(tableOf(await page(ctx)).texts[3][2], /den står i jeres tilbud$/, skaev);
      const igen = plain(mainOf((await agent.get('/forespoergsel').expect(200)).text));
      assert.doesNotMatch(igen, /Regneeksempel|∞|NaN|0\.5/, skaev);
    }
  });
});

// ---------- Formularen ----------

describe('formularen #forslag', () => {
  test('type sted, antal områder og sæsoner – alle fire sæsoner er valgt fra start', async () => {
    const ctx = setup();
    const html = await page(ctx);
    const del = forslagOf(html);
    assert.match(del, /^<section class="section section-alt erh-forslag" id="forslag" aria-labelledby="forslag-title">/);
    assert.doesNotMatch(del, /error-summary|has-error|class="error"|erh-har-forslag/);

    const f = formOf(html);
    assert.deepEqual([f.method, f.action, f.novalidate], ['post', '/forespoergsel/aftale', true]);
    const csrf = f.inputs.filter((i) => i.type === 'hidden');
    assert.deepEqual(csrf.map((i) => i.name), ['_csrf']);
    assert.ok(csrf[0].value.length >= 20);

    // Tre grupper med hver sin overskrift (fieldset og legend). Kravet står i overskriften – ikke kun i fejlen bagefter –
    // og de to radiogrupper er markeret som påkrævede (formularen har novalidate, så browseren blander sig ikke).
    assert.deepEqual([...f.src.matchAll(/<fieldset\b[^>]*>\s*<legend>([\s\S]*?)<\/legend>/g)].map((m) => plain(m[1])), [
      'Hvilken type sted er det? (vælg én)', 'Hvor mange områder skal vi pynte? (vælg én)', 'Hvilke sæsoner? (vælg mindst én)',
    ]);
    for (const tag of f.src.match(/<input type="radio"[^>]*>/g)) assert.match(tag, /\srequired(?=[\s>])/, tag);
    for (const tag of f.src.match(/<input type="checkbox"[^>]*>/g)) assert.doesNotMatch(tag, /\srequired/, tag); // én af dem er nok
    const felter = (name) => f.inputs.filter((i) => i.name === name).map((i) => [i.type, i.id, i.value, i.label]);
    assert.deepEqual(felter('place'), Object.entries(catalog.PLACES).map(([key, label]) => ['radio', `place-${key}`, key, label]));
    assert.deepEqual(felter('areas'), [['radio', 'areas-1', '1', '1 område'], ['radio', 'areas-2', '2', '2 områder'], ['radio', 'areas-3', '3', '3 eller flere']]);
    assert.deepEqual(felter('seasons'), Object.entries(catalog.SEASONS).map(([key, label]) => ['checkbox', `seasons-${key}`, key, label]));
    assert.equal(f.inputs.length, 1 + 4 + 3 + 4);
    // Hvert felt har sit eget id og sin egen ledetekst
    assert.equal(new Set(f.inputs.filter((i) => i.id).map((i) => i.id)).size, 11);
    for (const i of f.inputs.filter((x) => x.type !== 'hidden')) assert.ok(i.label, `${i.id} mangler en ledetekst`);

    // Fra start: alle fire sæsoner, men hverken sted eller antal
    assert.deepEqual(chosen(f, 'seasons'), ALLE_SAESONER);
    assert.deepEqual([chosen(f, 'place'), chosen(f, 'areas')], [[], []]);

    // Knappen og hjælpeteksten, der hører til den
    assert.equal(f.button, 'Få forslag til min virksomhed');
    assert.match(f.buttonTag, /aria-describedby="forslag-hjaelp"/);
    assert.match(f.src, /<p class="hint" id="forslag-hjaelp">Det er uforpligtende\. I får et tilbud, før noget er aftalt\.<\/p>/);
    // Hjælpeteksterne er knyttet til deres gruppe
    assert.match(f.src, /<fieldset class="fieldset" aria-describedby="areas-hjaelp">/);
    assert.match(f.src, /<fieldset class="fieldset" aria-describedby="seasons-hjaelp">/);
    assert.match(f.src, /<p class="hint" id="seasons-hjaelp">Vælger I flere sæsoner, er det en sæsonaftale\. Vælger I én, er det en engangsudsmykning\.<\/p>/);
    // Siden gemmes gerne af browseren, så længe den ikke viser kundens egne valg
    const res = await ctx.agent.get('/erhverv');
    assert.notEqual(res.headers['cache-control'], 'no-store');
  });

  test('hvert valg i formularen tages imod af POST /forespoergsel/aftale', async () => {
    const ctx = setup();
    const f = formOf(await page(ctx));
    for (const place of values(f, 'place')) {
      for (const areas of values(f, 'areas')) {
        for (const seasons of [values(f, 'seasons'), ...values(f, 'seasons').map((s) => [s])]) {
          const { errors, value } = cartLib.parseAgreement({ place, areas, seasons });
          assert.deepEqual(errors, {}, `${place}/${areas}/${seasons}`);
          assert.ok(cartLib.agreementLine(value), `${place}/${areas}/${seasons} giver ingen linje`);
        }
      }
    }
    // Og gennem siden: det sidste valg i hver gruppe
    const sidste = (name) => f.inputs.filter((i) => i.name === name).pop().label;
    pick(pick(pick(f, 'place', sidste('place')), 'areas', sidste('areas')), 'seasons', sidste('seasons'));
    const res = await submit(ctx.agent, f).expect(302);
    assert.equal(res.headers.location, '/forespoergsel');
    assert.deepEqual(sessionOf(res).cart.agreement, { place: 'andet', areas: 3, seasons: ['jul'] });
  });

  test('fejlrunden: uden sæsoner → tilbage til #forslag med fejlen ved feltet, og sted og antal står der stadig', async () => {
    const ctx = setup();
    const f = pick(pick(pick(formOf(await page(ctx)), 'place', 'Butik'), 'areas', '3 eller flere'), 'seasons', []);
    const sendt = await submit(ctx.agent, f).expect(302);
    assert.equal(sendt.headers.location, '/erhverv#forslag');
    assert.equal(sessionOf(sendt).cart, undefined); // intet er lagt i forespørgslen

    const res = await ctx.agent.get('/erhverv').expect(200);
    const html = res.text;
    const del = forslagOf(html);
    // Fejloversigten er selv ankeret #forslag og kan få fokus – så lander både browseren og skærmlæseren på fejlen
    assert.match(del, /<div class="error-summary" role="alert" id="forslag" tabindex="-1" data-error-summary>\s*<h3>Forslaget er ikke føjet til jeres forespørgsel endnu<\/h3>\s*<ul>\s*<li><a href="#seasons-foraar">Vælg mindst én sæson\.<\/a><\/li>\s*<\/ul>/);
    assert.equal(count(html, /\sid="forslag"/g), 1);
    assert.match(del, /^<section class="section section-alt erh-forslag" aria-labelledby="forslag-title">/);
    assert.match(html, /\sid="seasons-foraar"/); // linket i oversigten peger på feltet

    // Fejlen står ved feltet og er knyttet til gruppen
    assert.match(del, /<fieldset class="fieldset has-error" aria-describedby="seasons-hjaelp seasons-fejl">\s*<legend>Hvilke sæsoner\? <span class="erh-krav">\(vælg mindst én\)<\/span><\/legend>/);
    assert.match(del, /<p class="error" id="seasons-fejl">Vælg mindst én sæson\.<\/p>/);
    assert.equal(count(del, /has-error/g), 1);
    assert.equal(count(del, /<p class="error"/g), 1);

    // Beskeden vises én gang – i formularen, ikke også øverst på siden
    assert.doesNotMatch(html, /class="flash /);
    assert.equal(count(plain(html), /Vælg mindst én sæson\./g), 2); // i oversigten og ved feltet

    // Kundens valg er bevaret
    const igen = formOf(html);
    assert.deepEqual([chosen(igen, 'place'), chosen(igen, 'areas'), chosen(igen, 'seasons')], [['butik'], ['3'], []]);
    assert.equal(igen.button, 'Få forslag til min virksomhed');
    assert.equal(res.headers['cache-control'], 'no-store'); // Tilbage-knappen skal ikke vise en gammel fejl
    assert.equal(sessionOf(res).agreementDraft, undefined); // forsøget er hentet og væk

    // Næste gang siden vises, er fejlen og forsøget væk
    const ren = await page(ctx);
    assert.doesNotMatch(ren, /error-summary|has-error|class="error"|class="flash /);
    assert.match(forslagOf(ren), /^<section class="section section-alt erh-forslag" id="forslag"/);
    const tom = formOf(ren);
    assert.deepEqual([chosen(tom, 'place'), chosen(tom, 'areas'), chosen(tom, 'seasons')], [[], [], ALLE_SAESONER]);

    // Kunden retter fejlen på siden med fejlen og kommer videre
    await submit(ctx.agent, pick(pick(pick(formOf(await page(ctx)), 'place', 'Butik'), 'areas', '3 eller flere'), 'seasons', [])).expect(302);
    const rettet = pick(formOf(await page(ctx)), 'seasons', ['Efterår', 'Jul']);
    assert.deepEqual([chosen(rettet, 'place'), chosen(rettet, 'areas')], [['butik'], ['3']]);
    const ok = await submit(ctx.agent, rettet).expect(302);
    assert.equal(ok.headers.location, '/forespoergsel');
    assert.deepEqual(sessionOf(ok).cart.agreement, { place: 'butik', areas: 3, seasons: ['efteraar', 'jul'] });
    assert.equal(sessionOf(ok).agreementDraft, undefined);
  });

  test('flere fejl: hvert felt får sin egen fejl, og oversigten linker til felterne i formularens rækkefølge', async () => {
    const ctx = setup();
    const f = pick(formOf(await page(ctx)), 'seasons', []); // intet er valgt
    assert.equal((await submit(ctx.agent, f).expect(302)).headers.location, '/erhverv#forslag');
    const html = await page(ctx);
    const del = forslagOf(html);
    assert.deepEqual([...del.matchAll(/<li><a href="#([^"]+)">([^<]+)<\/a><\/li>/g)].map((m) => [m[1], decode(m[2])]), [
      ['place-cafe', FEJL.place], ['areas-1', FEJL.areas], ['seasons-foraar', FEJL.seasons],
    ]);
    for (const id of ['place-cafe', 'areas-1', 'seasons-foraar']) assert.match(del, new RegExp(`<input [^>]*id="${id}"`));
    assert.match(del, /<fieldset class="fieldset has-error" aria-describedby="place-fejl">/);
    assert.match(del, /<fieldset class="fieldset has-error" aria-describedby="areas-hjaelp areas-fejl">/);
    assert.match(del, /<fieldset class="fieldset has-error" aria-describedby="seasons-hjaelp seasons-fejl">/);
    for (const [name, besked] of Object.entries(FEJL)) {
      assert.match(del, new RegExp(`<p class="error" id="${name}-fejl">${besked.replace(/[.?]/g, '\\$&')}</p>`));
      assert.equal(count(plain(html), new RegExp(besked.replace(/[.?]/g, '\\$&'), 'g')), 2, besked); // oversigten og feltet – ikke en tredje gang øverst
    }
    assert.doesNotMatch(html, /class="flash /);
    assert.equal(count(html, /<h1\b/g), 1);

    // Værdier, formularen ikke har, giver samme fejl – og vises ikke på siden
    const _csrf = await csrfOf(ctx.agent, '/erhverv');
    await post(ctx.agent, '/forespoergsel/aftale', { _csrf, place: '"><b>hacket', areas: '7', seasons: ['vinter'] }).expect(302);
    const snyd = await page(ctx);
    assert.doesNotMatch(snyd, /hacket/);
    assert.doesNotMatch(forslagOf(snyd), /vinter/); // (»vinteraften« kan godt stå i en billedbeskrivelse længere nede)
    assert.equal(count(forslagOf(snyd), /<p class="error"/g), 3);
    assert.deepEqual(chosen(formOf(snyd), 'seasons'), []);
  });

  test('andre beskeder øverst på siden vises som normalt', async () => {
    const ctx = setup();
    const _csrf = await csrfOf(ctx.agent, '/erhverv');
    await post(ctx.agent, '/forespoergsel/tilfoej', { _csrf, kind: 'product', id: 999999, qty: 1 }).expect(302);
    const html = await page(ctx);
    assert.match(html, /<div class="flash flash-error" role="status">Varen findes ikke længere\.<\/div>/);
    assert.doesNotMatch(forslagOf(html), /error-summary|has-error/);
  });

  test('forudfyldt fra forslaget i forespørgslen – og formularen opdaterer det', async () => {
    const ctx = setup();
    const _csrf = await csrfOf(ctx.agent, '/erhverv');
    await post(ctx.agent, '/forespoergsel/aftale', { _csrf, place: 'reception', areas: '3', seasons: ['jul', 'foraar'] }).expect(302);
    await ctx.agent.get('/forespoergsel').expect(200); // beskeden »Forslaget er føjet til …« er vist

    const res = await ctx.agent.get('/erhverv').expect(200);
    const html = res.text;
    const f = formOf(html);
    assert.deepEqual([chosen(f, 'place'), chosen(f, 'areas'), chosen(f, 'seasons')], [['reception'], ['3'], ['foraar', 'jul']]);
    // Siden siger, at der allerede ligger et forslag, og at formularen afløser det. Knappen hedder det samme som altid (10.1).
    const linje = cartLib.agreementLine({ place: 'reception', areas: 3, seasons: ['foraar', 'jul'] });
    assert.equal(linje.name, 'Sæsonaftale med 2 årlige skift');
    const del = forslagOf(html);
    assert.match(del, /<div class="note note-success erh-har-forslag">/);
    assert.match(plain(del), new RegExp(`Der ligger allerede et forslag i jeres forespørgsel: ${linje.name} \\(${linje.note}\\)\\.`));
    assert.match(plain(del), /Kontor eller reception · 3 eller flere områder · Forår og jul/);
    assert.match(del, /Sender I formularen igen, afløser det nye forslag det gamle\. Ellers kan I <a href="\/forespoergsel">gå til »Min forespørgsel«<\/a>\./);
    assert.equal(f.button, 'Få forslag til min virksomhed');
    assert.match(del, /<p class="hint" id="forslag-hjaelp">Det er uforpligtende\. I får et tilbud, før noget er aftalt\.<\/p>/);
    assert.match(del, /^<section class="section section-alt erh-forslag" id="forslag"/); // »Ret forslaget« i forespørgslen lander her
    assert.match(html, /class="badge">1</); // forslaget tæller med i »Min forespørgsel«
    assert.equal(res.headers['cache-control'], 'no-store');

    // Kunden retter til én sæson og ét område: forslaget erstattes – der kommer ikke to
    const ok = await submit(ctx.agent, pick(pick(f, 'areas', '1 område'), 'seasons', 'Jul')).expect(302);
    assert.equal(ok.headers.location, '/forespoergsel');
    assert.deepEqual(sessionOf(ok).cart.agreement, { place: 'reception', areas: 1, seasons: ['jul'] });
    const kurv = (await ctx.agent.get('/forespoergsel').expect(200)).text;
    assert.match(kurv, /Engangsudsmykning – Jul/);
    assert.match(kurv, /Kontor eller reception · 1 område · Jul/);
    assert.doesNotMatch(kurv, /Sæsonaftale med 2 årlige skift/);
    assert.match(kurv, /class="badge">1</);
    assert.match(kurv, /href="\/erhverv#forslag">Ret forslaget/);
    const nu = formOf(await page(ctx));
    assert.deepEqual([chosen(nu, 'place'), chosen(nu, 'areas'), chosen(nu, 'seasons')], [['reception'], ['1'], ['jul']]);

    // Fjernes forslaget i forespørgslen, er formularen tom igen
    await post(ctx.agent, '/forespoergsel', { _csrf, action: 'remove:agreement' }).expect(302);
    const tom = await page(ctx);
    assert.doesNotMatch(tom, /erh-har-forslag|Opdater forslaget/);
    assert.deepEqual([chosen(formOf(tom), 'place'), chosen(formOf(tom), 'seasons')], [[], ALLE_SAESONER]);
  });

  test('et forsøg med fejl vises frem for det gemte forslag – og det gemte forslag er urørt', async () => {
    const ctx = setup();
    const _csrf = await csrfOf(ctx.agent, '/erhverv');
    await post(ctx.agent, '/forespoergsel/aftale', { _csrf, place: 'cafe', areas: '2', seasons: ALLE_SAESONER }).expect(302);
    await ctx.agent.get('/forespoergsel').expect(200);
    // Kunden vil rette til en butik, men får fjernet alle sæsoner
    const forsoeg = pick(pick(formOf(await page(ctx)), 'place', 'Butik'), 'seasons', []);
    const sendt = await submit(ctx.agent, forsoeg).expect(302);
    assert.equal(sendt.headers.location, '/erhverv#forslag');
    assert.deepEqual(sessionOf(sendt).cart.agreement, { place: 'cafe', areas: 2, seasons: ALLE_SAESONER });

    const html = await page(ctx);
    const f = formOf(html);
    assert.deepEqual([chosen(f, 'place'), chosen(f, 'areas'), chosen(f, 'seasons')], [['butik'], ['2'], []]);
    const del = forslagOf(html);
    // Overskriften siger, at ændringen ikke er gemt – ikke at forslaget mangler, for det gamle ligger der stadig
    assert.match(del, /<div class="error-summary" role="alert" id="forslag" tabindex="-1" data-error-summary>\s*<h3>Ændringen er ikke gemt endnu<\/h3>/);
    assert.doesNotMatch(plain(del), /ikke føjet til jeres forespørgsel/);
    assert.match(plain(del), /Jeres tidligere forslag ligger stadig i forespørgslen: Sæsonaftale med 4 årlige skift \(Café eller restaurant · 2 områder · Forår, sommer, efterår og jul\)\./);
    assert.equal(count(html, /\sid="forslag"/g), 1);
    // Næste visning: det gemte forslag igen
    const igen = formOf(await page(ctx));
    assert.deepEqual([chosen(igen, 'place'), chosen(igen, 'areas'), chosen(igen, 'seasons')], [['cafe'], ['2'], ALLE_SAESONER]);
  });

  test('formularen kræver sidens CSRF-token', async () => {
    const ctx = setup();
    const f = pick(pick(formOf(await page(ctx)), 'place', 'Butik'), 'areas', '1 område');
    f.inputs.find((i) => i.name === '_csrf').value = 'forkert';
    await submit(ctx.agent, f).expect(403);
  });
});

// ---------- Lej en enkelt sæson ----------

describe('»Lej en enkelt sæson«', () => {
  test('erhvervspakkerne som kort – sæsonens opsætning først, og kun pakker med erhverv som primær anledning', async () => {
    const ctx = setup();
    const { db } = ctx;
    const html = await page(ctx);
    const del = sectionOf(html, 'enkelt-saeson');
    const pakker = erhvervspakker(db);
    assert.deepEqual(pakker.map((p) => p.slug).sort(), ['cafe-indgang-efteraar', 'cafe-indgang-foraar', 'cafe-indgang-jul', 'cafe-indgang-sommer', 'firmaets-indgang']);
    const kort = [...del.matchAll(/<article class="card card-package[^"]*">[\s\S]*?<\/article>/g)].map((m) => m[0]);
    assert.equal(kort.length, 5);
    for (const p of pakker) {
      const egne = kort.filter((k) => k.includes(`<h3 class="card-title"><a href="${p.url}">`));
      assert.equal(egne.length, 1, `${p.slug} skal stå der netop én gang`);
      assert.equal(plain(egne[0].match(/<h3 class="card-title">([\s\S]*?)<\/h3>/)[1]), p.name);
      assert.match(plain(egne[0]), new RegExp(`${String(p.price).replace(/(\d)(\d{3})$/, '$1.$2')} kr\\.`));
    }
    // Pakker til private står her ikke – heller ikke selv om de også kan bruges af en virksomhed
    for (const p of catalog.listPackages(db).filter((x) => !pakker.some((e) => e.id === x.id))) {
      assert.ok(!del.includes(`href="${p.url}"`), `${p.slug} hører ikke til erhverv`);
    }

    // Sæsonens opsætning står først og for sig: »Lige nu: Jul« med det, der er med
    assert.match(kort[0], /<p class="card-eyebrow">Lige nu: Jul<\/p>\s*<h3 class="card-title"><a href="\/opsaetninger\/cafe-indgang-jul">Caféens indgang – jul<\/a><\/h3>/);
    const jul = pakker.find((p) => p.slug === 'cafe-indgang-jul');
    assert.ok(plain(kort[0]).includes(`Med: ${cartLib.contentsText(jul.items)}`));
    assert.match(plain(kort[0]), /Med: Grantræer med lys i krukker/);
    assert.doesNotMatch(kort.slice(1).join(''), /card-eyebrow|Lige nu/);

    // Hvert beløb har et prismærke: på det fremhævede kort og samlet under de små kort
    assert.match(kort[0], /<span class="amount">745 kr\.<\/span>[\s\S]*<span class="price-note price-note-example">Eksempelpris inkl\. moms<\/span>/);
    assert.match(del, /<p class="price-note price-note-block price-note-example">Alle beløb er eksempelpriser inkl\. moms<\/p>/);
    // Kortene har deres egen beskrivelse: med JavaScript er galleriets rækker skjult, så et kort med alt="" ville have mærket
    // »Inspiration« læst op ved et billede, der aldrig er beskrevet. Kun en gentagelse af toppens billede har alt="".
    const top = block(html, /<section class="hero erh-hero"[^>]*>/, 'section').match(/<img\b[^>]*>/)[0];
    for (const k of kort) {
      const img = k.match(/<img\b[^>]*>/)[0];
      if (attr(img, 'src') === attr(top, 'src')) assert.equal(attr(img, 'alt'), '', attr(img, 'src'));
      else assert.ok(attr(img, 'alt').length > 10, `${attr(img, 'src')} mangler en beskrivelse`);
      assert.match(k, /<span class="mark mark-inspiration">Inspiration</);
    }
    assert.equal(attr(kort[4].match(/<img\b[^>]*>/)[0], 'alt'), 'Butiksindgang med julemand, krans og lysende gaveæsker');
  });

  test('en pakke uden pris står som »Pris efter aftale« – aldrig som 0 kr.', async () => {
    const ctx = setup();
    ctx.db.run("UPDATE packages SET price = 0 WHERE slug IN ('firmaets-indgang', 'cafe-indgang-jul')");
    const del = sectionOf(await page(ctx), 'enkelt-saeson');
    assert.equal(count(del, /Pris efter aftale/g), 2);
    assert.doesNotMatch(plain(del), /(^|[^\d.])0 kr\./);
    assert.match(del, /Lige nu: Jul/); // sæsonens opsætning står stadig først
  });

  test('uden aktive erhvervspakker: delen og genvejen til den er væk – resten står', async () => {
    const ctx = setup();
    const { db } = ctx;
    for (const p of erhvervspakker(db)) db.run('UPDATE packages SET active = 0 WHERE id = :id', { id: p.id });
    const html = await page(ctx);
    const main = mainOf(html);
    assert.doesNotMatch(main, /Lej en enkelt sæson|enkelt-saeson|card-package/);
    assert.match(main, /<a class="btn btn-primary" href="#forslag">Få forslag til min virksomhed<\/a>/);
    assert.equal(tableOf(html).texts[3][1], 'Pris pr. opsætning');
    // Galleriet står der stadig – nu uden links til opsætninger
    const figs = figures(html);
    assert.equal(figs.length, 12);
    for (const f of figs) assert.equal(f.link.href, '#forslag');
    assert.doesNotMatch(plain(main), /undefined|NaN/);
  });
});

// ---------- Forløb 2 (afsnit 12), set fra siden ----------

describe('forløb 2 fra siden: en café beder om forslag til en sæsonaftale', () => {
  test('fra /erhverv til sendt forespørgsel: linjen agreement, »Kræver tilbud«, virksomhed påkrævet, ingen datoer – og mails, der siger, hvad der er bedt om', async () => {
    const ctx = setup();
    const { agent, db, sent } = ctx;

    // Caféen åbner erhvervssiden og sender formularen, som den står: alle fire sæsoner er valgt i forvejen
    const f = pick(pick(formOf(await page(ctx)), 'place', 'Café eller restaurant'), 'areas', '2 områder');
    assert.equal(body(f).replace(/^_csrf=[^&]+&/, ''), 'place=cafe&areas=2&seasons=foraar&seasons=sommer&seasons=efteraar&seasons=jul');
    const added = await submit(agent, f).expect(302);
    assert.equal(added.headers.location, '/forespoergsel');
    assert.deepEqual(sessionOf(added).cart.agreement, { place: 'cafe', areas: 2, seasons: ALLE_SAESONER });

    // »Min forespørgsel«: forslaget er en linje, der kræver tilbud – med »I« og »jeres«
    const kurv = (await agent.get('/forespoergsel').expect(200)).text;
    assert.match(kurv, /Forslaget er føjet til jeres forespørgsel\./);
    assert.match(kurv, /class="badge">1</);
    assert.match(kurv, /Sæsonaftale med 4 årlige skift/);
    assert.match(kurv, /Café eller restaurant · 2 områder · Forår, sommer, efterår og jul/);
    assert.match(kurv, /Kræver tilbud/);
    assert.match(kurv, /Ingen endnu\. I får prisen i tilbuddet\./);
    assert.match(kurv, /Hvornår vil I gerne i gang\?/);
    assert.match(kurv, /href="\/erhverv#forslag">Ret forslaget/);
    assert.doesNotMatch(kurv, /name="start"|name="end"|name="date_mode"/); // ingen lejeperiode til et forslag

    // Trin 1: kun postnummeret kræves
    const next = await post(agent, '/forespoergsel', { _csrf: f.inputs[0].value, action: 'continue', postcode: '4000', when_text: 'Fra 1. marts' }).expect(302);
    assert.equal(next.headers.location, '/forespoergsel/oversigt');
    const overview = (await agent.get('/forespoergsel/oversigt').expect(200)).text;
    assert.match(overview, /Sæsonaftale med 4 årlige skift/);
    assert.match(overview, /Levering og opsætning aftales i forslaget/);
    assert.match(overview, /<dt>Hvornår<\/dt><dd>Fra 1\. marts<\/dd>/);
    assert.match(overview, /Intet er aftalt, før I har sagt ja/);
    assert.doesNotMatch(overview, /Lejeperiode|Du henter selv/);

    // Virksomhedens navn er påkrævet
    const missing = await post(agent, '/forespoergsel/send', { _csrf: f.inputs[0].value, ...KONTAKT }).expect(422);
    assert.match(missing.text, /Skriv virksomhedens navn\./);
    assert.equal(db.get('SELECT COUNT(*) AS n FROM inquiries').n, 0);
    assert.equal(sent.length, 0);

    const done = await post(agent, '/forespoergsel/send', { _csrf: f.inputs[0].value, ...KONTAKT, company: 'Café Kornblomst', message: 'Vi har to indgange.' }).expect(302);
    assert.equal(done.headers.location, '/forespoergsel/tak');

    // Det gemte: fulfilment »aftale«, ingen datoer – og én linje af typen agreement med rigtigt navn og note
    const inq = { ...db.get('SELECT * FROM inquiries WHERE id = 1') };
    assert.deepEqual(
      [inq.ref, inq.status, inq.fulfilment, inq.start_date, inq.end_date, inq.days, inq.when_text, inq.postcode, inq.company, inq.subtotal, inq.deposit_total],
      ['PV-2026-0001', 'modtaget', 'aftale', '', '', 0, 'Fra 1. marts', '4000', 'Café Kornblomst', 0, 0],
    );
    const lines = db.all('SELECT * FROM inquiry_items WHERE inquiry_id = 1 ORDER BY id').map((r) => ({ ...r }));
    assert.deepEqual(lines.map(({ id, inquiry_id, ...l }) => l), [{
      kind: 'agreement', ref_id: 0, name: 'Sæsonaftale med 4 årlige skift', quantity: 1, unit_price: 0, line_price: 0, deposit: 0,
      components: '[]', note: 'Café eller restaurant · 2 områder · Forår, sommer, efterår og jul', needs_quote: 1,
    }]);

    // Mails: kunden og teamet får at vide, hvad der er bedt om – uden beløb
    assert.equal(sent.length, 2);
    const kvittering = sent.find((m) => m.subject === 'Vi har modtaget jeres forespørgsel (PV-2026-0001)');
    const besked = sent.find((m) => m.subject === 'Ny forespørgsel PV-2026-0001 fra Mette Madsen');
    assert.ok(kvittering && besked, `emnerne var: ${sent.map((m) => m.subject).join(' | ')}`);
    assert.equal(kvittering.to, 'mette@eksempel.dk');
    assert.equal(besked.to, 'kontakt@eksempel.dk');
    for (const mail of [kvittering, besked]) {
      assert.match(mail.text, /\n- Sæsonaftale med 4 årlige skift: Kræver tilbud\n {2}Forslag til virksomhed · Café eller restaurant · 2 områder · Forår, sommer, efterår og jul\n/, mail.subject);
      assert.match(mail.text, /\nHvornår: Fra 1\. marts\nPostnummer: 4000\nLevering og opsætning aftales i forslaget\n/, mail.subject);
      assert.match(mail.text, /Vi har to indgange\./, mail.subject);
      const html = plain(mail.html);
      assert.ok(html.includes('Sæsonaftale med 4 årlige skift'), mail.subject);
      assert.ok(html.includes('Forslag til virksomhed · Café eller restaurant · 2 områder · Forår, sommer, efterår og jul'), mail.subject);
      assert.doesNotMatch(mail.text + mail.html, /\d kr\.|Lejeperiode|Depositum/, mail.subject); // heller ikke regneeksemplet
    }
    assert.match(kvittering.text, /Vi har modtaget jeres forespørgsel\. Forespørgselsnummer: PV-2026-0001/);
    assert.match(kvittering.text, /\nDET HAR I SENDT\n/);
    assert.match(kvittering.text, /Vi sender et tilbud\. Intet er aftalt, før I har sagt ja\./);
    assert.match(besked.text, /\nVirksomhed: Café Kornblomst\n/);
    assert.match(besked.text, /\nKRÆVER TILBUD\n- Sæsonaftale med 4 årlige skift \(Forslag til virksomhed\)\n/);

    // Kvitteringssiden – og erhvervssiden er klar til et nyt forslag
    const thanks = (await agent.get('/forespoergsel/tak').expect(200)).text;
    assert.match(thanks, /Vi har modtaget jeres forespørgsel/);
    assert.match(thanks, /PV-2026-0001/);
    assert.match(thanks, /Sæsonaftale med 4 årlige skift/);
    assert.doesNotMatch(thanks, /(^|[^\d.])0 kr\./);
    const efter = await page(ctx);
    assert.doesNotMatch(efter, /erh-har-forslag|Opdater forslaget/);
    assert.deepEqual([chosen(formOf(efter), 'place'), chosen(formOf(efter), 'seasons')], [[], ALLE_SAESONER]);
  });

  test('forslaget sammen med lejelinjer: begge dele sendes, og forslaget er sin egen linje', async () => {
    const ctx = setup();
    const { agent, db, sent } = ctx;
    const _csrf = await csrfOf(agent, '/erhverv');
    // En opsætning fra »Lej en enkelt sæson« og en vare ligger allerede i forespørgslen
    const jul = erhvervspakker(db).find((p) => p.slug === 'cafe-indgang-jul');
    await post(agent, '/forespoergsel/tilfoej', { _csrf, kind: 'package', id: jul.id, qty: 1 }).expect(302);
    await post(agent, '/forespoergsel/tilfoej', { _csrf, kind: 'product', id: productId(db, 'lyskaede-20-m'), qty: 1 }).expect(302);

    // Erhvervssiden viser tallet i »Min forespørgsel« – og har endnu intet forslag
    const foer = await page(ctx);
    assert.match(foer, /class="badge">2</);
    assert.doesNotMatch(foer, /erh-har-forslag/);

    const f = pick(pick(formOf(foer), 'place', 'Café eller restaurant'), 'areas', '1 område');
    const added = await submit(agent, f).expect(302);
    assert.equal(added.headers.location, '/forespoergsel');
    const session = sessionOf(added);
    assert.deepEqual(session.cart.items.map((i) => [i.kind, i.id, i.qty]), [['package', jul.id, 1], ['product', productId(db, 'lyskaede-20-m'), 1]]);
    assert.deepEqual(session.cart.agreement, { place: 'cafe', areas: 1, seasons: ALLE_SAESONER });

    const kurv = (await agent.get('/forespoergsel').expect(200)).text;
    assert.match(kurv, /Forslaget er føjet til din forespørgsel\./); // med lejelinjer er det »din«
    assert.match(kurv, /class="badge">3</);
    assert.match(kurv, /Caféens indgang – jul/);
    assert.match(kurv, /Lyskæde 20 m med store pærer/);
    assert.match(kurv, /Sæsonaftale med 4 årlige skift/);
    assert.match(kurv, /Café eller restaurant · 1 område · Forår, sommer, efterår og jul/);
    // Erhvervssiden siger nu, at forslaget ligger der
    assert.match(plain(forslagOf(await page(ctx))), /Der ligger allerede et forslag i jeres forespørgsel: Sæsonaftale med 4 årlige skift/);

    // Med lejelinjer gælder trin 1 som for en almindelig leje: periode, postnummer og afhentning eller levering
    await post(agent, '/forespoergsel', { _csrf, action: 'continue', date_mode: 'dato', start: '2026-12-01', end: '2026-12-07', postcode: '4000', fulfilment: 'afhentning' }).expect(302);
    const overview = (await agent.get('/forespoergsel/oversigt').expect(200)).text;
    assert.match(overview, /1 × Lyskæde 20 m med store pærer/);
    assert.match(overview, /Forslag til virksomhed · Café eller restaurant/);
    await post(agent, '/forespoergsel/send', { _csrf, ...KONTAKT }).expect(422); // virksomhed er påkrævet, når der er et forslag
    await post(agent, '/forespoergsel/send', { _csrf, ...KONTAKT, company: 'Café Kornblomst' }).expect(302);

    const inq = { ...db.get('SELECT * FROM inquiries WHERE id = 1') };
    assert.deepEqual([inq.fulfilment, inq.start_date, inq.end_date, inq.company], ['afhentning', '2026-12-01', '2026-12-07', 'Café Kornblomst']);
    const lines = db.all('SELECT * FROM inquiry_items WHERE inquiry_id = 1 ORDER BY id').map((r) => ({ ...r }));
    assert.deepEqual(lines.map((l) => [l.kind, l.name, l.needs_quote]), [
      ['package', 'Caféens indgang – jul', 0],
      ['product', 'Lyskæde 20 m med store pærer', 0],
      ['agreement', 'Sæsonaftale med 4 årlige skift', 1],
    ]);
    assert.equal(lines[2].note, 'Café eller restaurant · 1 område · Forår, sommer, efterår og jul');
    assert.equal(inq.subtotal, lines[0].line_price + lines[1].line_price); // forslaget har ingen pris
    assert.ok(inq.subtotal > 0);

    // Begge mails nævner både lejen og forslaget
    assert.equal(sent.length, 2);
    for (const mail of sent) {
      assert.match(mail.text, /- 1 × Lyskæde 20 m med store pærer: 225 kr\.\n/, mail.subject);
      assert.match(mail.text, /- 1 × Caféens indgang – jul: 745 kr\.\n/, mail.subject);
      assert.match(mail.text, /- Sæsonaftale med 4 årlige skift: Kræver tilbud\n {2}Forslag til virksomhed · Café eller restaurant · 1 område · Forår, sommer, efterår og jul\n/, mail.subject);
    }
  });

  test('én sæson er en engangsudsmykning – også den sendes som et forslag, der kræver tilbud', async () => {
    const ctx = setup();
    const { agent, db } = ctx;
    const f = pick(pick(pick(formOf(await page(ctx)), 'place', 'Butik'), 'areas', '1 område'), 'seasons', 'Jul');
    await submit(agent, f).expect(302);
    const kurv = (await agent.get('/forespoergsel').expect(200)).text;
    assert.match(kurv, /Engangsudsmykning – Jul/);
    assert.match(kurv, /Butik · 1 område · Jul/);
    assert.match(kurv, /Kræver tilbud/);
    const _csrf = f.inputs[0].value;
    await post(agent, '/forespoergsel', { _csrf, action: 'continue', postcode: '4000' }).expect(302);
    await post(agent, '/forespoergsel/send', { _csrf, ...KONTAKT, company: 'Butik Bjørn' }).expect(302);
    const line = { ...db.get('SELECT * FROM inquiry_items WHERE inquiry_id = 1') };
    assert.deepEqual([line.kind, line.name, line.note, line.needs_quote], ['agreement', 'Engangsudsmykning – Jul', 'Butik · 1 område · Jul', 1]);
    assert.equal(db.get('SELECT fulfilment FROM inquiries WHERE id = 1').fulfilment, 'aftale');
  });
});
