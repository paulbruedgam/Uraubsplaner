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

| Datei | Inhalt | Stand |
|---|---|---|
| `public/data/ferien-2027.json` | Schulferien aus dem KMK-Ferienkalender 2026/2027 | KMK, Stand 09.10.2025 |
| `public/data/ferien-2028.json` | leer, noch keine verifizierte Quelle | – |

Bekannte Lücken:
- Herbstferien 2027 und Weihnachtsferien 2027/2028 fehlen, weil sie im KMK-Kalender 2026/2027 nicht enthalten sind.
- Für 2028 liegen keine verifizierten Ferientermine vor.

Ferien-Daten werden von Hand aus der jeweiligen KMK-Tabelle übernommen. Vor einer Aktualisierung die Quelle prüfen.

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
- Quellen: Community-Daten (ICS, `paulbrejla/ferien-api-data`) und die manuell gepflegten KMK-Tabellen in `overrides/`. Overrides haben Vorrang. Abweichungen zwischen beiden stehen in der Job-Zusammenfassung.
- Fehlt ein Bundesland oder ein Jahr in der Quelle, zeigt die App einen Hinweis an. Nur Feiertage werden dann dargestellt.
- Damit der Workflow pushen kann: Repository-Einstellung „Settings → Actions → General → Workflow permissions“ auf „Read and write permissions“ setzen.
