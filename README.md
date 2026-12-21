# Urlaubsplaner

Statische Web-App zur Planung des Jahresurlaubs: Feiertage, Schulferien und Vorschläge für Urlaubsblöcke mit möglichst vielen freien Tagen am Stück.

Live: https://paulbruedgam.github.io/Uraubsplaner/

## Funktionen

- Eingabe: Jahr (2027, 2028), Anzahl Urlaubstage, Bundesland, Schulferien ein/aus
- Feiertage werden berechnet (Ostern nach Gauß, bewegliche Feiertage, landesspezifische Feiertage)
- Schulferien aus `data/ferien-JAHR.json`
- Klick auf einen Werktag setzt oder entfernt Urlaub
- Vorschlag für Urlaubsblöcke: höchstens 21 zusammenhängende freie Tage, Brückentage werden bevorzugt, bei aktivierten Schulferien zählen Ferientage zusätzlich
- Export als CSV (alle Tage des Jahres) und ICS (nur Urlaubstage)
- Eingaben und Urlaub werden im Browser gespeichert (`localStorage`)

## Daten

Die Schulferien für die Jahre aktuelles Jahr bis +9 werden monatlich von `scripts/update-ferien.mjs` aus der OpenHolidays API (`openholidaysapi.org`) erzeugt und nach `public/data/ferien-JAHR.json` geschrieben. Manuell gepflegte Overrides in `overrides/` haben Vorrang.

Bekannte Lücken:
- Die Abdeckung der API je Bundesland und Jahr wird im Job-Log ausgewiesen. Fehlende Länder zeigt die App als Hinweis an.
- Overrides werden von Hand aus KMK-Tabelle und Landesseiten übernommen. Vor einer Aktualisierung die Quelle prüfen.

## Lokal starten

Die Ferien-Daten werden per `fetch` geladen, die Seite muss daher über einen Webserver laufen, z. B.:

```bash
python3 -m http.server 8000 --directory public
```

Danach `http://localhost:8000` öffnen.

## Struktur

```
public/             Ausgeliefert über GitHub Pages (Deployment per GitHub Actions)
public/index.html     Oberfläche
public/css/style.css  Styles
public/js/app.js      Logik (Feiertage, Ferien, Vorschlag, Export)
public/data/          Schulferien je Jahr
README.md           Dokumentation
public/fonts/       IBM Plex Sans und Mono (SIL Open Font License)
.github/workflows/  Deployment nach GitHub Pages
```

## Ferien-Daten und Jahresauswahl

- Auswählbare Jahre: aktuelles Jahr bis aktuelles Jahr + 9.
- Feiertage werden für jedes Jahr berechnet.
- Schulferien stammen aus `public/data/ferien-JAHR.json`. Die Datei wird vom Workflow `.github/workflows/update-ferien.yml` monatlich (1. des Monats) über `scripts/update-ferien.mjs` erzeugt und direkt auf `main` committet. Der Workflow startet danach das Pages-Deployment.
- Quellen: OpenHolidays API (`openholidaysapi.org`, kein Schlüssel nötig) für Schulferien je Bundesland und Jahr, sowie manuell gepflegte Overrides in `overrides/` (KMK-Tabellen und Landesseiten). Overrides haben Vorrang. Abweichungen zwischen Overrides und API stehen in der Job-Zusammenfassung.
- Fehlt ein Bundesland oder ein Jahr in der Quelle, zeigt die App einen Hinweis an. Nur Feiertage werden dann dargestellt.
- Damit der Workflow pushen kann: Repository-Einstellung „Settings → Actions → General → Workflow permissions“ auf „Read and write permissions“ setzen.
