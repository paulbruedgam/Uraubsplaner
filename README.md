# Urlaubsplaner

Statische Web-App zur Planung des Jahresurlaubs: Feiertage, Schulferien und Vorschläge für Urlaubsblöcke mit möglichst vielen freien Tagen am Stück.

Live: https://paulbruedgam.github.io/urlaubsplaner/

## Funktionen

- Eingaben: Jahr (aktuelles Jahr bis aktuelles Jahr + 9), Urlaubstage, Mehrarbeit in Stunden, Bundesland, Schulferien ein/aus, 24.12. und 31.12. als freie Tage ein/aus
- Mehrarbeit: 8 Stunden ergeben einen Urlaubstag, der Rest wird abgerundet. Die Tage werden zu den Urlaubstagen addiert.
- Feiertage werden für jedes Jahr berechnet (Ostern nach Gauß, bewegliche und landesspezifische Feiertage). Mariä Himmelfahrt gilt in Bayern nur in Gemeinden mit überwiegend katholischer Bevölkerung, wird aber landesweit angezeigt. Weitere regional begrenzte Feiertage (z. B. Augsburger Friedensfest) sind nicht enthalten.
- Schulferien aus `public/data/ferien-JAHR.json`, sofern für das Jahr vorhanden
- Klick auf einen Werktag setzt oder entfernt Urlaub
- Vorschlag für Urlaubsblöcke (siehe unten)
- Export als CSV (alle Tage des Jahres) und ICS (Urlaubstage, bei aktivierter Option auch 24.12. und 31.12.)
- Eingaben und Urlaub werden im Browser gespeichert (`localStorage`)

## Vorschlag

- Höchstens 21 freie Tage am Stück.
- Im laufenden Jahr werden nur Tage ab morgen vorgeschlagen.
- Mit Schulferien: je Ferienzeit höchstens ein Block, in dieser Reihenfolge: Sommer (bis 15 Urlaubstage), Weihnachten, Ostern, Herbst, Winter, Pfingsten (je bis 5 Urlaubstage).
- Restbudget und Vorschlag ohne Schulferien: zuerst Brückentage und kurze Lücken mit mindestens doppelt so vielen freien wie Urlaubstagen, danach ganze Wochen, möglichst weit über das Jahr verteilt.
- Liegen für das Jahr keine Ferientermine vor, gilt die Logik ohne Schulferien. Die App zeigt dazu einen Hinweis.

Der Vorschlag ist eine Heuristik und ersetzt keine Abstimmung mit dem Arbeitgeber.

## Ferien-Daten

- Quelle: [OpenHolidays API](https://www.openholidaysapi.org) (kein Schlüssel nötig), Schulferien je Bundesland und Jahr.
- Übernommen werden nur Termine allgemeinbildender Schulen. Einträge nur für berufsbildende Schulen (Gruppe `…-BBS`, z. B. in MV) und Ausnahmen für Teilgebiete (Tag `Exception`, z. B. Inseln und Halligen in SH) werden verworfen, exakte Duplikate entfernt.
- Overrides: `overrides/ferien-JAHR.json`, manuell aus KMK-Tabelle und Landesseiten übernommen. Sie haben Vorrang vor der API, wenn sich Zeiträume überschneiden. Vor einer Änderung die Quelle prüfen.
- Erzeugung: `scripts/update-ferien.mjs` schreibt `public/data/ferien-JAHR.json` für das aktuelle Jahr bis + 9.
- Der Workflow `.github/workflows/update-ferien.yml` läuft am 1. jedes Monats und manuell. Er committet geänderte Daten auf den Branch, auf dem er läuft. Nur auf `main` folgt danach das Pages-Deployment.
- Die Job-Zusammenfassung zeigt die Abdeckung je Jahr, Abweichungen zwischen Overrides und API und doppelte API-Einträge (z. B. regionale Varianten). Doppelte Einträge sollten per Override festgelegt werden.
- Fehlen Ferientermine für ein Land oder Jahr, zeigt die App einen Hinweis und nur die Feiertage.

## Einrichtung (GitHub)

- Settings → Pages → Source: „GitHub Actions“
- Settings → Actions → General → Workflow permissions: „Read and write permissions“, damit der Update-Workflow pushen kann

## Lokal starten

Die Ferien-Daten werden per `fetch` geladen, die Seite muss daher über einen Webserver laufen, z. B.:

```bash
python3 -m http.server 8000 --directory public
```

Danach `http://localhost:8000` öffnen.

Ferien-Daten lokal neu erzeugen (Node 20, Zugriff auf die API nötig):

```bash
node scripts/update-ferien.mjs
```

## Struktur

```
public/                          Ausgeliefert über GitHub Pages
public/index.html                  Oberfläche
public/css/style.css               Styles
public/js/app.js                   Logik (Feiertage, Ferien, Vorschlag, Export)
public/data/                       Schulferien je Jahr (generiert)
public/assets/logo.svg             Logo und Favicon
public/fonts/                      IBM Plex Sans und Mono (SIL Open Font License)
overrides/                       Manuell gepflegte Ferientermine
scripts/update-ferien.mjs        Erzeugt public/data aus API und Overrides
.github/workflows/pages.yml      Deployment nach GitHub Pages bei Push auf main
.github/workflows/update-ferien.yml  Monatliche Aktualisierung der Ferien-Daten
README.md                        Dokumentation
```
