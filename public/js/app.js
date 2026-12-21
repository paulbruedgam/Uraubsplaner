'use strict';

/* Urlaubsplaner: Feiertage (berechnet), Schulferien (aus data/ferien-JAHR.json), Urlaubsplanung. */

const LAENDER = [
  { code: 'BW', name: 'Baden-Württemberg', extra: ['HK', 'FRONLEICHNAM', 'ALLERHEILIGEN'] },
  { code: 'BY', name: 'Bayern', extra: ['HK', 'FRONLEICHNAM', 'MARIA_HIMMELFAHRT', 'ALLERHEILIGEN'] },
  { code: 'BE', name: 'Berlin', extra: ['FRAUENTAG'] },
  { code: 'BB', name: 'Brandenburg', extra: ['REFORMATION'] },
  { code: 'HB', name: 'Bremen', extra: ['REFORMATION'] },
  { code: 'HH', name: 'Hamburg', extra: ['REFORMATION'] },
  { code: 'HE', name: 'Hessen', extra: ['FRONLEICHNAM'] },
  { code: 'MV', name: 'Mecklenburg-Vorpommern', extra: ['FRAUENTAG', 'REFORMATION'] },
  { code: 'NI', name: 'Niedersachsen', extra: ['REFORMATION'] },
  { code: 'NW', name: 'Nordrhein-Westfalen', extra: ['FRONLEICHNAM', 'ALLERHEILIGEN'] },
  { code: 'RP', name: 'Rheinland-Pfalz', extra: ['FRONLEICHNAM', 'ALLERHEILIGEN'] },
  { code: 'SL', name: 'Saarland', extra: ['FRONLEICHNAM', 'MARIA_HIMMELFAHRT', 'ALLERHEILIGEN'] },
  { code: 'SN', name: 'Sachsen', extra: ['REFORMATION', 'BUSSTAG'] },
  { code: 'ST', name: 'Sachsen-Anhalt', extra: ['HK', 'REFORMATION'] },
  { code: 'SH', name: 'Schleswig-Holstein', extra: ['REFORMATION'] },
  { code: 'TH', name: 'Thüringen', extra: ['WELTKINDERTAG', 'REFORMATION'] },
];

const WOCHENTAGE = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August',
  'September', 'Oktober', 'November', 'Dezember'];
const SPEICHER_SCHLUESSEL = 'urlaubsplaner.v1';

// Auswählbare Jahre: aktuelles Jahr bis aktuelles Jahr + 9
const JAHR_START = new Date().getUTCFullYear();
const JAHR_ENDE = JAHR_START + 9;

// Mehrarbeit: Stunden werden mit 8 Arbeitsstunden pro Tag umgerechnet, abgerundet.
const STUNDEN_PRO_TAG = 8;

function mehrarbeitTage(stunden) {
  return Math.floor((stunden || 0) / STUNDEN_PRO_TAG);
}

function gesamtTage() {
  return zustand.tage + mehrarbeitTage(zustand.mehrarbeit);
}

const zustand = { jahr: JAHR_START, land: 'BW', tage: 25, mehrarbeit: 0, ferien: true, heiligabend: false, urlaub: {} };
const datenCache = {};
let letzteAnsicht = null;      // { tagesliste, urlaub, data }
let vorschlag = [];            // Ergebnis der Vorschlagsberechnung
let vorschlagMeldung = '';

const $ = id => document.getElementById(id);

/* ---------- Datum (alles in UTC, damit Zeitzonen keine Rolle spielen) ---------- */

function tagUTC(j, m, t) { return new Date(Date.UTC(j, m, t)); }
function plusTage(d, n) { return new Date(d.getTime() + n * 86400000); }
function schluessel(d) { return d.toISOString().slice(0, 10); }
function ausSchluessel(s) { const [j, m, t] = s.split('-').map(Number); return tagUTC(j, m - 1, t); }
function istWochenende(d) { const w = d.getUTCDay(); return w === 0 || w === 6; }

function datumDE(d, mitWochentag = true) {
  return d.toLocaleDateString('de-DE', {
    weekday: mitWochentag ? 'short' : undefined,
    day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC',
  });
}

function kurzDE(d) {
  return d.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'UTC' });
}

function landName(code) {
  const land = LAENDER.find(l => l.code === code);
  return land ? land.name : code;
}

/* ---------- Feiertage ---------- */

// Ostersonntag nach dem Gauß-Algorithmus (gregorianischer Kalender)
function osterSonntag(j) {
  const a = j % 19, b = Math.floor(j / 100), c = j % 100;
  const d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const monat = Math.floor((h + l - 7 * m + 114) / 31);
  const tag = ((h + l - 7 * m + 114) % 31) + 1;
  return tagUTC(j, monat - 1, tag);
}

// Map: Schlüssel (YYYY-MM-DD) -> Name des Feiertags
function feiertageFuer(jahr, landCode) {
  const ostern = osterSonntag(jahr);
  const liste = [
    [tagUTC(jahr, 0, 1), 'Neujahr'],
    [plusTage(ostern, -2), 'Karfreitag'],
    [ostern, 'Ostersonntag'],
    [plusTage(ostern, 1), 'Ostermontag'],
    [tagUTC(jahr, 4, 1), 'Tag der Arbeit'],
    [plusTage(ostern, 39), 'Christi Himmelfahrt'],
    [plusTage(ostern, 49), 'Pfingstsonntag'],
    [plusTage(ostern, 50), 'Pfingstmontag'],
    [tagUTC(jahr, 9, 3), 'Tag der Deutschen Einheit'],
    [tagUTC(jahr, 11, 25), '1. Weihnachtstag'],
    [tagUTC(jahr, 11, 26), '2. Weihnachtstag'],
  ];

  // Buß- und Bettag: Mittwoch vor dem 23. November
  const nov22 = tagUTC(jahr, 10, 22);
  const busstag = plusTage(nov22, -((nov22.getUTCDay() - 3 + 7) % 7));

  const zusatz = {
    HK: [tagUTC(jahr, 0, 6), 'Heilige Drei Könige'],
    FRAUENTAG: [tagUTC(jahr, 2, 8), 'Internationaler Frauentag'],
    FRONLEICHNAM: [plusTage(ostern, 60), 'Fronleichnam'],
    MARIA_HIMMELFAHRT: [tagUTC(jahr, 7, 15), 'Mariä Himmelfahrt'],
    WELTKINDERTAG: [tagUTC(jahr, 8, 20), 'Weltkindertag'],
    ALLERHEILIGEN: [tagUTC(jahr, 10, 1), 'Allerheiligen'],
    REFORMATION: [tagUTC(jahr, 9, 31), 'Reformationstag'],
    BUSSTAG: [busstag, 'Buß- und Bettag'],
  };

  const land = LAENDER.find(l => l.code === landCode);
  if (land) land.extra.forEach(k => liste.push(zusatz[k]));

  return new Map(liste.map(([d, name]) => [schluessel(d), name]));
}

/* ---------- Schulferien ---------- */

// Map: Schlüssel -> Liste der Ferienbezeichnungen (nur Tage im gewählten Jahr)
function ferienFuer(jahr, eintraege) {
  const karte = new Map();
  (eintraege || []).forEach(e => {
    const ende = ausSchluessel(e.bis);
    for (let x = ausSchluessel(e.von); x <= ende; x = plusTage(x, 1)) {
      if (x.getUTCFullYear() !== jahr) continue;
      const k = schluessel(x);
      if (!karte.has(k)) karte.set(k, []);
      if (!karte.get(k).includes(e.art)) karte.get(k).push(e.art);
    }
  });
  return karte;
}

// Ferienzeiträume, auf das Jahr begrenzt (für die Tabelle)
function ferienZeilen(jahr, eintraege) {
  const start = tagUTC(jahr, 0, 1), ende = tagUTC(jahr, 11, 31);
  return (eintraege || [])
    .map(e => {
      const v = ausSchluessel(e.von), b = ausSchluessel(e.bis);
      return { art: e.art, von: v < start ? start : v, bis: b > ende ? ende : b };
    })
    .filter(z => z.von <= z.bis)
    // Exakte Duplikate nur einmal anzeigen
    .filter((z, i, alle) => alle.findIndex(y => y.art === z.art && +y.von === +z.von && +y.bis === +z.bis) === i);
}

/* ---------- Daten laden und Jahr aufbauen ---------- */

async function ladeDaten(jahr) {
  if (!datenCache[jahr]) {
    try {
      const antwort = await fetch(`data/ferien-${jahr}.json`, { cache: 'no-cache' });
      if (antwort.status === 404) {
        // Für dieses Jahr gibt es noch keine Datei: neutraler Hinweis, nur Feiertage
        datenCache[jahr] = { ferien: {}, quelle: null, hinweis: null, keineDatei: true };
      } else {
        if (!antwort.ok) throw new Error(String(antwort.status));
        datenCache[jahr] = await antwort.json();
      }
    } catch (fehler) {
      datenCache[jahr] = { ferien: {}, quelle: null, hinweis: null, fehler: true };
    }
  }
  return datenCache[jahr];
}

// Optional frei ohne Urlaub: 24.12. und 31.12. werden wie Feiertage behandelt.
function freieZusatztage(jahr) {
  return new Map([[`${jahr}-12-24`, 'Heiligabend (frei)'], [`${jahr}-12-31`, 'Silvester (frei)']]);
}

function baueTagesliste(jahr, landCode, data, zusatzFrei = false) {
  const ft = feiertageFuer(jahr, landCode);
  const zusatz = zusatzFrei ? freieZusatztage(jahr) : null;
  const fe = ferienFuer(jahr, data.ferien && data.ferien[landCode]);
  const liste = [];
  for (let d = tagUTC(jahr, 0, 1); d.getUTCFullYear() === jahr; d = plusTage(d, 1)) {
    const k = schluessel(d);
    liste.push({ d, k, we: istWochenende(d), ft: ft.get(k) || (zusatz && zusatz.get(k)) || null, fe: fe.get(k) || [] });
  }
  return liste;
}

function urlaubsSet(tagesliste) {
  const gespeichert = new Set(zustand.urlaub[zustand.jahr] || []);
  return new Set(tagesliste.filter(t => gespeichert.has(t.k) && !t.we && !t.ft).map(t => t.k));
}

function laengsterBlock(tagesliste, urlaub) {
  let max = 0, akt = 0;
  tagesliste.forEach(t => {
    const frei = t.we || !!t.ft || urlaub.has(t.k);
    akt = frei ? akt + 1 : 0;
    if (akt > max) max = akt;
  });
  return max;
}

/* ---------- Vorschlag: Urlaubsblöcke ---------- */

// Ablauf:
// 1. Mit Schulferien (wenn Termine vorliegen): je Ferienzeit höchstens ein Block, in fester
//    Reihenfolge Sommer (bis 15 Urlaubstage), danach Weihnachten, Ostern, Herbst, Winter, Pfingsten
//    (je bis 5 Urlaubstage).
// 2. Restbudget, ohne Schulferien das ganze Budget: zuerst Brückentage und kurze Lücken mit
//    mindestens doppelt so vielen freien wie Urlaubstagen, danach ganze Wochen, über das Jahr verteilt.
// Regeln: höchstens MAX_FREI_BLOCK freie Tage am Stück, mindestens MIN_ABSTAND_TAGE zwischen
// Blöcken außerhalb der Ferien, im laufenden Jahr nur Tage ab abDatum.
const MAX_FREI_BLOCK = 21;
const MIN_ABSTAND_TAGE = 7;
const FERIEN_REIHENFOLGE = [
  { art: 'Sommer', max: 15 },
  { art: 'Weihnachten', max: 5 },
  { art: 'Ostern', max: 5 },
  { art: 'Herbst', max: 5 },
  { art: 'Winter', max: 5 },
  { art: 'Pfingsten', max: 5 },
];

// Ordnet einen zusammenhängenden Ferienzeitraum einer Ferienzeit zu (nach dem mittleren Tag).
function ferienZeit(tagesliste, a, b) {
  if (b - a + 1 >= 28) return 'Sommer';
  const m = tagesliste[Math.floor((a + b) / 2)].d.getUTCMonth() + 1;
  if (m === 12 || m === 1) return 'Weihnachten';
  if (m === 2) return 'Winter';
  if (m === 3 || m === 4) return 'Ostern';
  if (m === 5 || m === 6) return 'Pfingsten';
  if (m === 7 || m === 8) return 'Sommer';
  return 'Herbst';
}

function berechneVorschlag(tagesliste, urlaub, budget, ferienAn = false, abDatum = null) {
  const n = tagesliste.length;
  const picked = new Array(n).fill(false);
  const picks = [];
  let rest = budget;

  let start = 0;
  if (abDatum) {
    start = tagesliste.findIndex(t => t.k >= abDatum);
    if (start < 0) start = n;
  }

  const arbeitstag = i => !tagesliste[i].we && !tagesliste[i].ft;
  const frei = i => !arbeitstag(i) || urlaub.has(tagesliste[i].k) || picked[i];

  // Länge des freien Blocks, wenn alle Arbeitstage in [a..b] frei genommen werden
  const blockLaenge = (a, b) => {
    let l = a, r = b;
    while (l > 0 && frei(l - 1)) l--;
    while (r < n - 1 && frei(r + 1)) r++;
    return r - l + 1;
  };
  const abstand = (a, b) => picks.reduce(
    (m, p) => Math.min(m, b < p.s ? p.s - b : a > p.e ? a - p.e : 0), Infinity);

  const nimm = (a, b) => {
    const idx = [];
    for (let i = a; i <= b; i++) if (!frei(i)) idx.push(i);
    if (!idx.length) return;
    idx.forEach(i => { picked[i] = true; });
    picks.push({
      s: idx[0],
      e: idx[idx.length - 1],
      len: idx.length,
      ferienTage: idx.filter(i => tagesliste[i].fe.length).length,
      keys: idx.map(i => tagesliste[i].k),
    });
    rest -= idx.length;
  };

  // Bestes Fenster in [von..bis]: möglichst viele Urlaubstage (bis maxBedarf), dann möglichst
  // langer freier Block. Fenster beginnen und enden auf einem benötigten Arbeitstag.
  const bestesFenster = (von, bis, maxBedarf) => {
    let best = null;
    for (let a = Math.max(von, start); a <= bis; a++) {
      if (frei(a)) continue;
      let bedarf = 0;
      for (let b = a; b <= bis; b++) {
        if (frei(b)) continue;
        bedarf++;
        if (bedarf > maxBedarf) break;
        const total = blockLaenge(a, b);
        if (total > MAX_FREI_BLOCK) break;
        if (!best || bedarf > best.bedarf || (bedarf === best.bedarf && total > best.total)) {
          best = { a, b, bedarf, total };
        }
      }
    }
    return best;
  };

  // 1. Ferienblöcke
  if (ferienAn) {
    const perioden = [];
    for (let i = start; i < n;) {
      if (!tagesliste[i].fe.length) { i++; continue; }
      let j = i;
      while (j + 1 < n && tagesliste[j + 1].fe.length) j++;
      perioden.push({ a: i, b: j, zeit: ferienZeit(tagesliste, i, j) });
      i = j + 1;
    }
    for (const { art, max } of FERIEN_REIHENFOLGE) {
      if (rest <= 0) break;
      let best = null;
      perioden.filter(p => p.zeit === art).forEach(p => {
        const f = bestesFenster(p.a, p.b, Math.min(max, rest));
        if (f && (!best || f.bedarf > best.bedarf || (f.bedarf === best.bedarf && f.total > best.total))) best = f;
      });
      if (best) nimm(best.a, best.b);
    }
  }

  // Läufe benötigter Arbeitstage zwischen freien Tagen
  const laeufe = () => {
    const liste = [];
    for (let i = start; i < n;) {
      if (frei(i)) { i++; continue; }
      let j = i;
      while (j + 1 < n && !frei(j + 1)) j++;
      liste.push({ a: i, b: j });
      i = j + 1;
    }
    return liste;
  };

  // 2a. Brückentage und kurze Lücken (mindestens doppelt so viele freie wie Urlaubstage)
  while (rest > 0) {
    let best = null;
    laeufe().forEach(({ a, b }) => {
      const len = b - a + 1;
      if (len > rest) return;
      const total = blockLaenge(a, b);
      if (total > MAX_FREI_BLOCK || total / len < 2) return;
      if (abstand(a, b) < MIN_ABSTAND_TAGE) return;
      const score = (len === 1 ? 2 : 0) + Math.min(total / len, 5) / 5;
      if (!best || score > best.score) best = { a, b, score };
    });
    if (!best) break;
    nimm(best.a, best.b);
  }

  // 2b. Ganze Wochen (oder Teile davon am Rand eines freien Tages), möglichst weit verteilt
  for (const minAbstand of [MIN_ABSTAND_TAGE, 0]) {
    while (rest > 0) {
      let best = null;
      laeufe().forEach(({ a, b }) => {
        const len = b - a + 1;
        const fenster = len <= rest ? [[a, b]] : [[a, a + rest - 1], [b - rest + 1, b]];
        fenster.forEach(([x, y]) => {
          const bedarf = y - x + 1;
          const total = blockLaenge(x, y);
          if (total > MAX_FREI_BLOCK || total / bedarf < 1.4) return;
          const ab = abstand(x, y);
          if (ab < minAbstand) return;
          const score = Math.min(ab, 90) / 90 + 0.5 * Math.min(total / bedarf, 5) / 5;
          if (!best || score > best.score) best = { a: x, b: y, score };
        });
      });
      if (!best) break;
      nimm(best.a, best.b);
    }
  }

  // Endgültige Anzahl freier Tage je Block, bezogen auf den fertigen Stand
  return picks
    .map(p => ({
      von: tagesliste[p.s].k,
      bis: tagesliste[p.e].k,
      len: p.len,
      total: blockLaenge(p.s, p.e),
      ferienTage: p.ferienTage,
      keys: p.keys,
    }))
    .sort((x, y) => (x.von < y.von ? -1 : 1));
}

/* ---------- Rendering ---------- */

function renderHinweis(data, tagesliste) {
  const meldungen = [];
  if (data.fehler) {
    meldungen.push(`Die Ferien-Datei für ${zustand.jahr} konnte nicht geladen werden. Die Seite muss über http(s) laufen, z. B. auf GitHub Pages, nicht als lokale Datei.`);
  }
  if (data.keineDatei) {
    meldungen.push(`Für ${zustand.jahr} liegen noch keine Ferientermine vor. Angezeigt werden die Feiertage.`);
  }
  if (data.hinweis) meldungen.push(data.hinweis);
  const hatFerien = data.ferien && (data.ferien[zustand.land] || []).length > 0;
  if (zustand.ferien && !data.fehler && !hatFerien && Object.keys(data.ferien || {}).length > 0) {
    meldungen.push(`Für ${landName(zustand.land)} sind für ${zustand.jahr} keine Ferientermine hinterlegt. Angezeigt werden nur Feiertage.`);
  }
  const el = $('hinweis');
  el.hidden = meldungen.length === 0;
  el.textContent = meldungen.join(' ');
}

function renderZaehler(tagesliste, urlaub) {
  const n = urlaub.size;
  const gesamt = gesamtTage();
  const rest = gesamt - n;
  const block = laengsterBlock(tagesliste, urlaub);
  const mehr = mehrarbeitTage(zustand.mehrarbeit);
  const aufschluesselung = mehr > 0 ? ` (${zustand.tage} Urlaub + ${mehr} aus Mehrarbeit)` : '';
  $('zaehler').innerHTML =
    `Verplant: ${n} von ${gesamt} Urlaubstagen${aufschluesselung} · ` +
    (rest < 0
      ? `<span class="warn">${-rest} Tag(e) zu viel</span>`
      : `Verbleibend: ${rest}`) +
    `<small>Längster zusammenhängender freier Block: ${block} Tage (Wochenende, Feiertage und Urlaub)</small>`;
}

function renderKalender(tagesliste, urlaub, vorschlagKeys) {
  const root = $('kalender');
  root.innerHTML = '';

  for (let m = 0; m < 12; m++) {
    const tageImMonat = tagesliste.filter(t => t.d.getUTCMonth() === m);
    const monat = document.createElement('div');
    monat.className = 'monat';

    const titel = document.createElement('h3');
    titel.textContent = `${MONATE[m]} ${zustand.jahr}`;
    monat.appendChild(titel);

    const kopf = document.createElement('div');
    kopf.className = 'wochentage';
    ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].forEach(w => {
      const s = document.createElement('span');
      s.textContent = w;
      kopf.appendChild(s);
    });
    monat.appendChild(kopf);

    const raster = document.createElement('div');
    raster.className = 'tage';
    const offset = (tageImMonat[0].d.getUTCDay() + 6) % 7;
    for (let i = 0; i < offset; i++) {
      const leer = document.createElement('span');
      leer.className = 'tag leer';
      raster.appendChild(leer);
    }

    tageImMonat.forEach(t => {
      const istUrlaub = urlaub.has(t.k);
      const klickbar = !t.we && !t.ft;
      const klassen = [];
      if (t.ft) klassen.push('ft');
      else if (t.we) klassen.push('we');
      if (zustand.ferien && t.fe.length && !t.ft) klassen.push('fe');
      if (vorschlagKeys.has(t.k) && !istUrlaub) klassen.push('vs');
      if (istUrlaub) klassen.push('ur');
      if (klickbar) klassen.push('klickbar');

      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'tag';
      b.classList.add(...klassen);
      b.dataset.k = t.k;
      b.textContent = t.d.getUTCDate();

      const info = [t.ft, ...(zustand.ferien ? t.fe : [])].filter(Boolean);
      if (istUrlaub) info.push('Urlaub');
      b.title = [datumDE(t.d), ...info].join(' · ');

      if (klickbar) b.setAttribute('aria-pressed', String(istUrlaub));
      raster.appendChild(b);
    });

    monat.appendChild(raster);
    root.appendChild(monat);
  }
}

function renderListe(tagesliste, data) {
  const zeilen = [];
  tagesliste.filter(t => t.ft).forEach(t => zeilen.push({ von: t.d, bis: t.d, art: t.ft, typ: 'Feiertag' }));
  if (zustand.ferien) {
    ferienZeilen(zustand.jahr, data.ferien && data.ferien[zustand.land])
      .forEach(z => zeilen.push({ von: z.von, bis: z.bis, art: z.art, typ: 'Ferien' }));
  }
  zeilen.sort((a, b) => a.von - b.von);

  const box = $('liste');
  box.innerHTML = '';
  if (!zeilen.length) {
    box.innerHTML = '<p>Keine Einträge.</p>';
    return;
  }

  const tabelle = document.createElement('table');
  tabelle.innerHTML = '<thead><tr><th>Zeitraum</th><th>Art</th><th>Bezeichnung</th></tr></thead>';
  const body = document.createElement('tbody');
  zeilen.forEach(z => {
    const tr = document.createElement('tr');
    const zeitraum = z.von.getTime() === z.bis.getTime()
      ? datumDE(z.von)
      : `${datumDE(z.von, false)} – ${datumDE(z.bis, false)}`;
    const td1 = document.createElement('td'); td1.textContent = zeitraum;
    const td2 = document.createElement('td'); td2.textContent = z.typ;
    td2.className = z.typ === 'Feiertag' ? 'typ-ft' : 'typ-fe';
    const td3 = document.createElement('td'); td3.textContent = z.art;
    tr.append(td1, td2, td3);
    body.appendChild(tr);
  });
  tabelle.appendChild(body);
  box.appendChild(tabelle);
}

function renderVorschlagBox() {
  const box = $('vorschlag');
  box.innerHTML = '';
  if (vorschlagMeldung) {
    const p = document.createElement('p');
    p.className = 'leer';
    p.textContent = vorschlagMeldung;
    box.appendChild(p);
  }
  if (!vorschlag.length) return;

  const wrap = document.createElement('div');
  wrap.className = 'vorschlag';
  const summe = vorschlag.reduce((s, p) => s + p.len, 0);
  const frei = vorschlag.reduce((s, p) => s + p.total, 0);
  const titel = document.createElement('strong');
  titel.textContent = `Vorschlag: ${summe} Urlaubstage, ${frei} freie Tage in den betroffenen Blöcken`;
  wrap.appendChild(titel);

  const ol = document.createElement('ol');
  vorschlag.forEach(p => {
    const li = document.createElement('li');
    const von = ausSchluessel(p.von), bis = ausSchluessel(p.bis);
    const zeitraum = p.von === p.bis ? kurzDE(von) : `${kurzDE(von)} – ${kurzDE(bis)}`;
    let text = `${zeitraum}: ${p.len} Urlaubstag${p.len === 1 ? '' : 'e'} → ${p.total} freie Tage am Stück`;
    if (p.ferienTage > 0) text += ` · ${p.ferienTage} Tag(e) in Schulferien`;
    li.textContent = text;
    ol.appendChild(li);
  });
  wrap.appendChild(ol);

  const aktionen = document.createElement('div');
  aktionen.className = 'aktionen';
  aktionen.style.marginTop = '0.75rem';
  const uebernehmen = document.createElement('button');
  uebernehmen.type = 'button';
  uebernehmen.textContent = 'Vorschlag übernehmen';
  uebernehmen.addEventListener('click', uebernehmeVorschlag);
  const verwerfen = document.createElement('button');
  verwerfen.type = 'button';
  verwerfen.className = 'sekundaer';
  verwerfen.textContent = 'Verwerfen';
  verwerfen.addEventListener('click', () => {
    vorschlag = [];
    vorschlagMeldung = '';
    aktualisiere();
  });
  aktionen.append(uebernehmen, verwerfen);
  wrap.appendChild(aktionen);
  box.appendChild(wrap);
}

/* ---------- Aktionen ---------- */

function uebernehmeVorschlag() {
  const liste = new Set(zustand.urlaub[zustand.jahr] || []);
  vorschlag.forEach(p => p.keys.forEach(k => liste.add(k)));
  zustand.urlaub[zustand.jahr] = [...liste];
  vorschlag = [];
  vorschlagMeldung = '';
  aktualisiere();
}

function download(name, inhalt, typ) {
  const url = URL.createObjectURL(new Blob([inhalt], { type: typ }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportCSV() {
  if (!letzteAnsicht) return;
  const { tagesliste, urlaub } = letzteAnsicht;
  const zeilen = [['Datum', 'Wochentag', 'Typ', 'Bezeichnung', 'Urlaub']];
  tagesliste.forEach(t => {
    const typ = t.ft ? (/\(frei\)$/.test(t.ft) ? 'Frei ohne Urlaub' : 'Feiertag') : t.we ? 'Wochenende' : t.fe.length ? 'Ferien' : 'Werktag';
    const bezeichnung = [t.ft, ...t.fe].filter(Boolean).join(', ');
    zeilen.push([datumDE(t.d, false), WOCHENTAGE[t.d.getUTCDay()], typ, bezeichnung, urlaub.has(t.k) ? 'ja' : 'nein']);
  });
  const inhalt = '\uFEFF' + zeilen
    .map(z => z.map(f => `"${String(f).replace(/"/g, '""')}"`).join(';'))
    .join('\r\n');
  download(`urlaubsplan-${zustand.jahr}-${zustand.land}.csv`, inhalt, 'text/csv;charset=utf-8');
}

function exportICS() {
  if (!letzteAnsicht) return;
  const { tagesliste, urlaub } = letzteAnsicht;
  const stempel = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const zeilen = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Urlaubsplaner//DE', 'CALSCALE:GREGORIAN'];
  const ereignisse = tagesliste.filter(t => urlaub.has(t.k) || (zustand.heiligabend && t.ft && /\(frei\)$/.test(t.ft)));
  ereignisse.forEach(t => {
    const start = t.k.replace(/-/g, '');
    const ende = schluessel(plusTage(t.d, 1)).replace(/-/g, '');
    const titel = urlaub.has(t.k) ? 'Urlaub' : t.ft;
    zeilen.push(
      'BEGIN:VEVENT',
      `UID:${urlaub.has(t.k) ? 'urlaub' : 'frei'}-${start}@urlaubsplaner`,
      `DTSTAMP:${stempel}`,
      `DTSTART;VALUE=DATE:${start}`,
      `DTEND;VALUE=DATE:${ende}`,
      `SUMMARY:${titel}`,
      'TRANSP:TRANSPARENT',
      'END:VEVENT'
    );
  });
  zeilen.push('END:VCALENDAR');
  download(`urlaub-${zustand.jahr}-${zustand.land}.ics`, zeilen.join('\r\n'), 'text/calendar;charset=utf-8');
}

function speichern() {
  try {
    localStorage.setItem(SPEICHER_SCHLUESSEL, JSON.stringify({
      jahr: zustand.jahr, land: zustand.land, tage: zustand.tage, mehrarbeit: zustand.mehrarbeit,
      ferien: zustand.ferien, heiligabend: zustand.heiligabend, urlaub: zustand.urlaub,
    }));
  } catch (e) { /* Speicher nicht verfügbar: App funktioniert trotzdem */ }
}

function laden() {
  try {
    const roh = localStorage.getItem(SPEICHER_SCHLUESSEL);
    if (!roh) return;
    const d = JSON.parse(roh);
    if (Number.isInteger(d.jahr) && d.jahr >= JAHR_START && d.jahr <= JAHR_ENDE) zustand.jahr = d.jahr;
    if (LAENDER.some(l => l.code === d.land)) zustand.land = d.land;
    if (Number.isInteger(d.tage) && d.tage >= 0 && d.tage <= 365) zustand.tage = d.tage;
    if (typeof d.mehrarbeit === 'number' && d.mehrarbeit >= 0 && d.mehrarbeit <= 5000) zustand.mehrarbeit = d.mehrarbeit;
    if (typeof d.ferien === 'boolean') zustand.ferien = d.ferien;
    if (typeof d.heiligabend === 'boolean') zustand.heiligabend = d.heiligabend;
    if (d.urlaub && typeof d.urlaub === 'object') zustand.urlaub = d.urlaub;
  } catch (e) { /* ungültiger Speicherinhalt wird ignoriert */ }
}

function formularAusZustand() {
  const jahrAuswahl = $('jahr');
  jahrAuswahl.innerHTML = '';
  for (let j = JAHR_START; j <= JAHR_ENDE; j++) {
    const option = document.createElement('option');
    option.value = String(j);
    option.textContent = String(j);
    jahrAuswahl.appendChild(option);
  }
  jahrAuswahl.value = String(zustand.jahr);
  $('tage').value = String(zustand.tage);
  $('mehrarbeit').value = String(zustand.mehrarbeit);
  $('land').value = zustand.land;
  $('ferien').checked = zustand.ferien;
  $('heiligabend').checked = zustand.heiligabend;
}

async function aktualisiere() {
  const data = await ladeDaten(zustand.jahr);
  const tagesliste = baueTagesliste(zustand.jahr, zustand.land, data, zustand.heiligabend);
  const urlaub = urlaubsSet(tagesliste);
  letzteAnsicht = { tagesliste, urlaub, data };
  const vorschlagKeys = new Set(vorschlag.flatMap(p => p.keys));

  renderHinweis(data, tagesliste);
  renderZaehler(tagesliste, urlaub);
  renderKalender(tagesliste, urlaub, vorschlagKeys);
  renderVorschlagBox();
  renderListe(tagesliste, data);
  $('quelle').textContent = data.quelle
    ? `Quelle Ferien: ${data.quelle}`
    : 'Quelle Ferien: keine verifizierte Quelle für dieses Jahr.';
  speichern();
}

function setzeVorschlagZurueck() {
  vorschlag = [];
  vorschlagMeldung = '';
}

function init() {
  const auswahl = $('land');
  LAENDER.forEach(l => {
    const o = document.createElement('option');
    o.value = l.code;
    o.textContent = l.name;
    auswahl.appendChild(o);
  });

  laden();
  formularAusZustand();

  $('jahr').addEventListener('change', e => {
    zustand.jahr = Number(e.target.value);
    setzeVorschlagZurueck();
    aktualisiere();
  });
  $('tage').addEventListener('input', e => {
    zustand.tage = Math.min(365, Math.max(0, Math.floor(Number(e.target.value) || 0)));
    setzeVorschlagZurueck();
    aktualisiere();
  });
  $('mehrarbeit').addEventListener('input', e => {
    zustand.mehrarbeit = Math.min(5000, Math.max(0, Number(e.target.value) || 0));
    setzeVorschlagZurueck();
    aktualisiere();
  });
  $('land').addEventListener('change', e => {
    zustand.land = e.target.value;
    setzeVorschlagZurueck();
    aktualisiere();
  });
  $('heiligabend').addEventListener('change', e => {
    zustand.heiligabend = e.target.checked;
    setzeVorschlagZurueck();
    aktualisiere();
  });
  $('ferien').addEventListener('change', e => {
    zustand.ferien = e.target.checked;
    aktualisiere();
  });

  $('kalender').addEventListener('click', e => {
    const feld = e.target.closest('button.klickbar');
    if (!feld) return;
    const k = feld.dataset.k;
    const liste = new Set(zustand.urlaub[zustand.jahr] || []);
    if (liste.has(k)) liste.delete(k); else liste.add(k);
    zustand.urlaub[zustand.jahr] = [...liste];
    setzeVorschlagZurueck();
    aktualisiere();
  });

  $('vorschlag-button').addEventListener('click', () => {
    if (!letzteAnsicht) return;
    const budget = gesamtTage() - letzteAnsicht.urlaub.size;
    if (budget <= 0) {
      vorschlag = [];
      vorschlagMeldung = 'Keine Urlaubstage mehr übrig.';
    } else {
      // Im laufenden Jahr nur Tage ab morgen vorschlagen
      const h = new Date();
      let abDatum = null;
      if (zustand.jahr === h.getFullYear()) {
        const m = new Date(h.getFullYear(), h.getMonth(), h.getDate() + 1);
        abDatum = `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}-${String(m.getDate()).padStart(2, '0')}`;
      }
      const { tagesliste } = letzteAnsicht;
      vorschlag = berechneVorschlag(tagesliste, letzteAnsicht.urlaub, budget, zustand.ferien, abDatum);
      const meldungen = [];
      if (zustand.ferien && !tagesliste.some(t => t.fe.length)) {
        meldungen.push('Für dieses Jahr liegen keine Ferientermine vor. Der Vorschlag nutzt Brückentage und ganze Wochen.');
      }
      if (abDatum) meldungen.push('Im laufenden Jahr werden nur Tage ab morgen vorgeschlagen.');
      if (!vorschlag.length) meldungen.push('Kein passender Vorschlag gefunden (höchstens 21 freie Tage am Stück).');
      vorschlagMeldung = meldungen.join(' ');
    }
    aktualisiere();
  });

  $('zuruecksetzen').addEventListener('click', () => {
    zustand.urlaub[zustand.jahr] = [];
    setzeVorschlagZurueck();
    aktualisiere();
  });

  $('csv-button').addEventListener('click', exportCSV);
  $('ics-button').addEventListener('click', exportICS);

  aktualisiere();
}

if (typeof document !== 'undefined') {
  init();
}

// Für Tests in Node
if (typeof module !== 'undefined') {
  module.exports = { osterSonntag, feiertageFuer, ferienFuer, baueTagesliste, berechneVorschlag, mehrarbeitTage, gesamtTage, zustand };
}
