// Erzeugt public/data/ferien-JAHR.json für das aktuelle Jahr und die folgenden neun Jahre.
//
// Quellen:
// 1. OpenHolidays API (https://www.openholidaysapi.org), Schulferien je Bundesland und Jahr.
//    Kein Schlüssel nötig. endDate ist inklusiv.
// 2. Overrides: overrides/ferien-JAHR.json (manuell aus der KMK-Tabelle oder den Landesseiten).
//    Overrides haben Vorrang vor der API, wenn sich Zeiträume überschneiden.
//
// Abgleich: Jeder Override-Eintrag wird mit den API-Daten verglichen. Abweichungen
// werden gemeldet, aber nicht übernommen. Die Ausgabe landet in der Job-Zusammenfassung.

import { readFile, writeFile, mkdir, appendFile, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AUSGABE = path.join(ROOT, 'public', 'data');
const OVERRIDES = path.join(ROOT, 'overrides');
const API_URL = 'https://openholidaysapi.org/SchoolHolidays';
const QUELLE_NAME = 'OpenHolidays API (https://www.openholidaysapi.org)';

const LAENDER = [
  { code: 'BW', name: 'Baden-Württemberg' },
  { code: 'BY', name: 'Bayern' },
  { code: 'BE', name: 'Berlin' },
  { code: 'BB', name: 'Brandenburg' },
  { code: 'HB', name: 'Bremen' },
  { code: 'HH', name: 'Hamburg' },
  { code: 'HE', name: 'Hessen' },
  { code: 'MV', name: 'Mecklenburg-Vorpommern' },
  { code: 'NI', name: 'Niedersachsen' },
  { code: 'NW', name: 'Nordrhein-Westfalen' },
  { code: 'RP', name: 'Rheinland-Pfalz' },
  { code: 'SL', name: 'Saarland' },
  { code: 'SN', name: 'Sachsen' },
  { code: 'ST', name: 'Sachsen-Anhalt' },
  { code: 'SH', name: 'Schleswig-Holstein' },
  { code: 'TH', name: 'Thüringen' },
];

const heute = new Date();
const startJahr = heute.getUTCFullYear();
const JAHRE = Array.from({ length: 10 }, (_, i) => startJahr + i);
const stand = heute.toISOString().slice(0, 10);

const berichte = [];      // Zeilen für die Job-Zusammenfassung
const abweichungen = []; // Abgleich Override gegen API-Daten
const warnungen = [];

// ---------- OpenHolidays API lesen ----------

// Liefert die Schulferien eines Bundeslandes für ein Jahr als { art, von, bis }.
// bis ist inklusiv. null bedeutet: Abruf fehlgeschlagen, leeres Array: keine Daten für das Jahr.
async function ladeFerien(land, jahr) {
  const url = new URL(API_URL);
  url.searchParams.set('countryIsoCode', 'DE');
  url.searchParams.set('languageIsoCode', 'DE');
  url.searchParams.set('validFrom', `${jahr}-01-01`);
  url.searchParams.set('validTo', `${jahr}-12-31`);
  url.searchParams.set('subdivisionCode', `DE-${land.code}`);
  try {
    const antwort = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!antwort.ok) {
      warnungen.push(`OpenHolidays ${land.code} ${jahr}: HTTP ${antwort.status}`);
      return null;
    }
    const daten = await antwort.json();
    const gesehen = new Set();
    return daten
      .filter(e => (e.subdivisions || []).some(u => u.code === `DE-${land.code}`))
      // Ausnahmen für Teilgebiete (z. B. SH: Inseln und Halligen) nicht übernehmen
      .filter(e => !(e.tags || []).includes('Exception'))
      // Nur allgemeinbildende Schulen: Einträge, die ausschließlich für berufsbildende
      // Schulen gelten (Gruppe ...-BBS, z. B. DE-MV-BBS), nicht übernehmen
      .filter(e => {
        const gruppen = (e.groups || []).map(g => g.code || '');
        return !(gruppen.length && gruppen.every(c => /-BBS$/.test(c)));
      })
      .map(e => {
        const name = (e.name || []).find(n => n.language === 'DE') || (e.name || [])[0];
        return { art: name ? name.text : 'Schulferien', von: e.startDate, bis: e.endDate };
      })
      .filter(e => e.von && e.bis)
      // Exakte Duplikate entfernen
      .filter(e => {
        const k = `${e.art}|${e.von}|${e.bis}`;
        if (gesehen.has(k)) return false;
        gesehen.add(k);
        return true;
      })
      .sort((a, b) => (a.von < b.von ? -1 : a.von > b.von ? 1 : 0));
  } catch (fehler) {
    warnungen.push(`OpenHolidays ${land.code} ${jahr} konnte nicht abgerufen werden: ${fehler.message}`);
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

// Vergleich: Override gegen API-Daten, Abweichungen in die Berichtsliste
function abgleichen(jahr, landCode, overrideEintraege, apiEintraege) {
  for (const o of overrideEintraege) {
    const treffer = apiEintraege.filter(i => ueberschneidet(i, o));
    if (treffer.length === 0) {
      abweichungen.push(`- ${jahr} ${landCode}: Override „${o.art}“ (${o.von}–${o.bis}) hat keine Entsprechung in der API.`);
      continue;
    }
    const exakt = treffer.some(i => i.von === o.von && i.bis === o.bis);
    if (!exakt) {
      const t = treffer[0];
      abweichungen.push(`- ${jahr} ${landCode}: „${o.art}“ laut KMK ${o.von}–${o.bis}, API ${t.von}–${t.bis} (${t.art}).`);
    }
  }
}

// ---------- Hauptlauf ----------

async function baueJahr(jahr) {
  const overrides = await ladeOverrides(jahr);
  const ferien = {};
  const fehlend = [];
  const abgerufen = [];

  for (const land of LAENDER) {
    const abruf = await ladeFerien(land, jahr);
    const api = abruf || [];
    const ov = overrides[land.code] || [];

    if (api.length) abgerufen.push(land.code);
    // Überschneidende API-Einträge derselben Ferienart melden (z. B. regionale Varianten)
    for (let x = 0; x < api.length; x++) {
      for (let y = x + 1; y < api.length; y++) {
        const p = api[x], q = api[y];
        if (p.art === q.art && ueberschneidet(p, q) && !(p.von === q.von && p.bis === q.bis)) {
          const geklaert = ov.some(o => ueberschneidet(o, p) && ueberschneidet(o, q));
          if (!geklaert) {
            warnungen.push(`${jahr} ${land.code}: „${p.art}“ doppelt in der API (${p.von}–${p.bis} und ${q.von}–${q.bis}). Bitte als Override festlegen.`);
          }
        }
      }
    }
    if (ov.length) abgleichen(jahr, land.code, ov, api);

    const zusammen = [
      ...ov,
      ...api.filter(i => !ov.some(o => ueberschneidet(i, o))),
    ].sort((a, b) => (a.von < b.von ? -1 : a.von > b.von ? 1 : 0));

    if (zusammen.length) ferien[land.code] = zusammen;
    else fehlend.push(land.code);
  }

  const abgedeckt = LAENDER.length - fehlend.length;
  const hinweise = [];
  if (abgedeckt < LAENDER.length) {
    hinweise.push(`Für ${LAENDER.length - abgedeckt} von ${LAENDER.length} Bundesländern liegen noch keine Ferientermine vor.`);
  }
  return {
    api: abgerufen.length,
    jahr,
    quelle: `${QUELLE_NAME}, Overrides aus KMK-Tabelle und Landesseiten, soweit vorhanden`,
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
    berichte.push(`- ${jahr}: ${abgedeckt} von ${LAENDER.length} Bundesländern mit Daten, davon ${daten.api} aus der OpenHolidays-API`);
  }

  console.log(berichte.join('\n'));
  if (abweichungen.length) console.log('Abweichungen:\n' + abweichungen.join('\n'));
  if (warnungen.length) console.log('Warnungen:\n' + warnungen.join('\n'));

  if (process.env.GITHUB_STEP_SUMMARY) {
    const zusammenfassung = ['## Ferien-Aktualisierung', '', ...berichte, ''];
    if (warnungen.length) zusammenfassung.push('### Warnungen', '', ...warnungen.map(w => `- ${w}`), '');
    if (abweichungen.length) zusammenfassung.push('### Abweichungen zwischen Overrides und API', '', ...abweichungen, '');
    await appendFile(process.env.GITHUB_STEP_SUMMARY, zusammenfassung.join('\n'), 'utf8');
  }
}

main().catch(fehler => {
  console.error(fehler);
  process.exit(1);
});
