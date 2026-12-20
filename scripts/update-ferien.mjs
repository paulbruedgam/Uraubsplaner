// Erzeugt public/data/ferien-JAHR.json für das aktuelle Jahr und die folgenden neun Jahre.
//
// Quellen:
// 1. Community-Daten: ferien-api-data (ICS-Dateien, https://github.com/paulbrejla/ferien-api-data)
// 2. Overrides: overrides/ferien-JAHR.json (manuell aus der KMK-Tabelle übernommen).
//    Overrides haben Vorrang vor der Community-Quelle, wenn sich Zeiträume überschneiden.
//
// Abgleich: Jeder Override-Eintrag wird mit den Community-Daten verglichen. Abweichungen
// werden gemeldet, aber nicht übernommen. Die Ausgabe landet in der Job-Zusammenfassung.
//
// Lokaler Test: FERIEN_QUELLE_DIR=/pfad/zu/resources/de node scripts/update-ferien.mjs

import { readFile, writeFile, mkdir, appendFile, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AUSGABE = path.join(ROOT, 'public', 'data');
const OVERRIDES = path.join(ROOT, 'overrides');
const QUELLE_URL = 'https://raw.githubusercontent.com/paulbrejla/ferien-api-data/main/resources/de';
const QUELLE_LOKAL = process.env.FERIEN_QUELLE_DIR || '';

const LAENDER = [
  { code: 'BW', name: 'Baden-Württemberg', datei: 'baden-württemberg' },
  { code: 'BY', name: 'Bayern', datei: 'bayern' },
  { code: 'BE', name: 'Berlin', datei: 'berlin' },
  { code: 'BB', name: 'Brandenburg', datei: 'brandenburg' },
  { code: 'HB', name: 'Bremen', datei: 'bremen' },
  { code: 'HH', name: 'Hamburg', datei: 'hamburg' },
  { code: 'HE', name: 'Hessen', datei: 'hessen' },
  { code: 'MV', name: 'Mecklenburg-Vorpommern', datei: 'mecklenburg-vorpommern' },
  { code: 'NI', name: 'Niedersachsen', datei: 'niedersachsen' },
  { code: 'NW', name: 'Nordrhein-Westfalen', datei: 'nordrhein-westfalen' },
  { code: 'RP', name: 'Rheinland-Pfalz', datei: 'rheinland-pfalz' },
  { code: 'SL', name: 'Saarland', datei: 'saarland' },
  { code: 'SN', name: 'Sachsen', datei: 'sachsen' },
  { code: 'ST', name: 'Sachsen-Anhalt', datei: 'sachsen-anhalt' },
  { code: 'SH', name: 'Schleswig-Holstein', datei: 'schleswig-holstein' },
  { code: 'TH', name: 'Thüringen', datei: 'thüringen' },
];

const heute = new Date();
const startJahr = heute.getUTCFullYear();
const JAHRE = Array.from({ length: 10 }, (_, i) => startJahr + i);
const stand = heute.toISOString().slice(0, 10);

const berichte = [];      // Zeilen für die Job-Zusammenfassung
const abweichungen = []; // Abgleich Override gegen Community-Daten
const warnungen = [];

// ---------- ICS lesen ----------

function ausICSDatum(s) {
  return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
}

function parseICS(text) {
  const zeilen = text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
  const ereignisse = [];
  let ev = null;
  for (const z of zeilen) {
    if (z === 'BEGIN:VEVENT') { ev = {}; continue; }
    if (z === 'END:VEVENT') { if (ev && ev.start && ev.summary) ereignisse.push(ev); ev = null; continue; }
    if (!ev) continue;
    const idx = z.indexOf(':');
    if (idx < 0) continue;
    const schluessel = z.slice(0, idx).split(';')[0];
    const wert = z.slice(idx + 1).trim();
    if (schluessel === 'DTSTART') ev.start = ausICSDatum(wert.slice(0, 8));
    if (schluessel === 'DTEND') ev.ende = ausICSDatum(wert.slice(0, 8));
    if (schluessel === 'SUMMARY') ev.summary = wert;
  }
  return ereignisse;
}

// DTEND ist in dieser Quelle inklusiv (geprüft an den Bayern-Daten 2025).
function zuEintrag(ev, landName, jahr) {
  const bis = ev.ende && ev.ende >= ev.start ? ev.ende : ev.start;
  const art = ev.summary
    .replace(new RegExp(`\\s*${landName}\\s+${jahr}`), '')
    .trim();
  return { art, von: ev.start, bis };
}

// Dateinamen können in NFC oder NFD vorliegen (ü ist dann zwei Zeichen), daher beide Schreibweisen probieren.
async function ladeICS(land, jahr) {
  const dateiname = `ferien_${land.datei}_${jahr}.ics`;
  try {
    if (QUELLE_LOKAL) {
      const ziel = dateiname.normalize('NFC');
      const gefunden = (await readdir(QUELLE_LOKAL)).find(f => f.normalize('NFC') === ziel);
      if (!gefunden) return null;
      return await readFile(path.join(QUELLE_LOKAL, gefunden), 'utf8');
    }
    for (const form of ['NFC', 'NFD']) {
      const name = dateiname.normalize(form);
      const antwort = await fetch(`${QUELLE_URL}/${encodeURIComponent(name)}`);
      if (antwort.ok) return await antwort.text();
    }
    return null;
  } catch (fehler) {
    warnungen.push(`ICS ${dateiname} konnte nicht geladen werden: ${fehler.message}`);
    return null;
  }
}

// ---------- Overrides ----------

async function ladeOverrides(jahr) {
  const p = path.join(OVERRIDES, `ferien-${jahr}.json`);
  if (!existsSync(p)) return {};
  const d = JSON.parse(await readFile(p, 'utf8'));
  return d.ferien || {};
}

const ueberschneidet = (a, b) => a.von <= b.bis && b.von <= a.bis;

// Vergleich: Override gegen Community-Daten, Abweichungen in die Berichtsliste
function abgleichen(jahr, landCode, overrideEintraege, icsEintraege) {
  for (const o of overrideEintraege) {
    const treffer = icsEintraege.filter(i => ueberschneidet(i, o));
    if (treffer.length === 0) {
      abweichungen.push(`- ${jahr} ${landCode}: Override „${o.art}“ (${o.von}–${o.bis}) hat keine Entsprechung in der Community-Quelle.`);
      continue;
    }
    const exakt = treffer.some(i => i.von === o.von && i.bis === o.bis);
    if (!exakt) {
      const t = treffer[0];
      abweichungen.push(`- ${jahr} ${landCode}: „${o.art}“ laut KMK ${o.von}–${o.bis}, Community ${t.von}–${t.bis} (${t.art}).`);
    }
  }
}

// ---------- Hauptlauf ----------

async function baueJahr(jahr) {
  const overrides = await ladeOverrides(jahr);
  const ferien = {};
  const fehlend = [];
  const community = [];

  for (const land of LAENDER) {
    const text = await ladeICS(land, jahr);
    const ics = text ? parseICS(text).map(ev => zuEintrag(ev, land.name, jahr)) : [];
    const ov = overrides[land.code] || [];

    if (ics.length) community.push(land.code);
    if (ov.length) abgleichen(jahr, land.code, ov, ics);

    const zusammen = [
      ...ov,
      ...ics.filter(i => !ov.some(o => ueberschneidet(i, o))),
    ].sort((a, b) => (a.von < b.von ? -1 : a.von > b.von ? 1 : 0));

    if (zusammen.length) ferien[land.code] = zusammen;
    else fehlend.push(land.code);
  }

  const abgedeckt = LAENDER.length - fehlend.length;
  const hinweise = [];
  if (abgedeckt < LAENDER.length) {
    hinweise.push(`Für ${LAENDER.length - abgedeckt} von ${LAENDER.length} Bundesländern liegen noch keine Ferientermine vor.`);
  }
  if (community.length < LAENDER.length) {
    hinweise.push(`Herbst- und Weihnachtsferien sind nicht für alle Bundesländer verfügbar (Community-Daten: ${community.length} von ${LAENDER.length} Bundesländern).`);
  }
  return {
    community: community.length,
    jahr,
    quelle: 'Community-Daten ferien-api-data (ICS, https://github.com/paulbrejla/ferien-api-data), Overrides aus der KMK-Tabelle, soweit vorhanden',
    stand,
    hinweis: hinweise.join(' ') || null,
    fehlend,
    ferien,
  };
}

async function main() {
  await mkdir(AUSGABE, { recursive: true });
  berichte.push(`Stand: ${stand}, Jahre: ${JAHRE[0]}–${JAHRE[JAHRE.length - 1]}`);

  for (const jahr of JAHRE) {
    const daten = await baueJahr(jahr);
    const datei = path.join(AUSGABE, `ferien-${jahr}.json`);
    await writeFile(datei, JSON.stringify(daten, null, 2) + '\n', 'utf8');
    const abgedeckt = LAENDER.length - daten.fehlend.length;
    berichte.push(`- ${jahr}: ${abgedeckt} von ${LAENDER.length} Bundesländern mit Daten, davon ${daten.community} aus der Community-Quelle`);
  }

  console.log(berichte.join('\n'));
  if (abweichungen.length) console.log('Abweichungen:\n' + abweichungen.join('\n'));
  if (warnungen.length) console.log('Warnungen:\n' + warnungen.join('\n'));

  if (process.env.GITHUB_STEP_SUMMARY) {
    const zusammenfassung = ['## Ferien-Aktualisierung', '', ...berichte, ''];
    if (warnungen.length) zusammenfassung.push('### Warnungen', '', ...warnungen.map(w => `- ${w}`), '');
    if (abweichungen.length) zusammenfassung.push('### Abweichungen zur KMK-Tabelle', '', ...abweichungen, '');
    await appendFile(process.env.GITHUB_STEP_SUMMARY, zusammenfassung.join('\n'), 'utf8');
  }
}

main().catch(fehler => {
  console.error(fehler);
  process.exit(1);
});
