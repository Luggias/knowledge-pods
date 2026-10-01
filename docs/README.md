# Docs

## `zugriffsmodell.html`

Erklärseite mit allen Diagrammen zum Zugriffs- und Speichermodell:

- **Der Abruf** — zwei Schichten (MCP-Server des Anfragenden → Solid-ACL), drei Beispiel-Anfragen (Lukas als Familie / Lukas als Kollege / fremder Agent)
- **Das Speichern** — Klassifikation (Schicht 0), privacy.md-Regeln, Eskalation mit Lernschleife
- **Ein Pod von innen** — Container = Kontext, `.acl` / `.context.jsonld` / Nodes (Variante B: Mitgliederliste liegt im Container)
- **Verzeichnisbaum** mit Beispiel-Nodes und Sichtbarkeiten
- **Getrennte Zuständigkeiten** — Kontakte, Rollen, Policy, generierte ACL
- **Ordner-Schnitt** — Personenkreis vs. Thema

Einfach die Datei im Browser öffnen (Doppelklick), sie ist self-contained.

## `praesentation/`

Quelldateien der Zwischenpräsentation (7.10., 14–16 Uhr, 5 min, max. 4 Inhaltsfolien):
`deck.json` = Reihenfolge/Metadaten, `slides/*.html` = eine Folie pro Datei (1920×1080).
Gerendert wird das Deck über das claude.ai-Artifact (Link bei Amelia) — die Dateien hier sind die editierbare Quelle.
Folien 6–7 (decisions, options) sind Backup für die Diskussion.
