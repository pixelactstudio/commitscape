[English](../../README.md) · [简体中文](./README.zh-CN.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [Español](./README.es.md) · [Português](./README.pt-BR.md) · **Deutsch** · [Français](./README.fr.md) · [हिन्दी](./README.hi.md)

<div align="center">
  <img src="../../.github/logo.svg" alt="commitscape" width="64" height="64" />
  <h1>commitscape</h1>
  <p>Repository-Analysen aus der Git-Historie: was passiert ist, wer es gebaut hat und wo der Code fragil ist.</p>
</div>

<p align="center">
  <a href="https://github.com/pixelactstudio/commitscape/actions/workflows/ci.yml">
    <img src="https://github.com/pixelactstudio/commitscape/actions/workflows/ci.yml/badge.svg" alt="CI" />
  </a>
  <a href="https://github.com/pixelactstudio/commitscape/actions/workflows/docker.yml">
    <img src="https://github.com/pixelactstudio/commitscape/actions/workflows/docker.yml/badge.svg" alt="Docker" />
  </a>
  <a href="#lizenz">
    <img src="https://img.shields.io/badge/license-MIT%20or%20Apache--2.0-blue" alt="MIT / Apache-2.0" />
  </a>
</p>

commitscape liest die gesamte Historie eines Repositorys und macht daraus einen Report: Aktivität über die Zeit, die Leute, die die Arbeit gemacht haben, und ob sie noch da sind, wem welcher Ordner gehört, die Hotspots, wo Änderungen und Größe zusammenkommen, Dateien, die sich immer gemeinsam ändern, Knowledge Islands, Releases und Abhängigkeiten. Jede Zahl sagt, was sie zählt, und keine ist geschätzt. Auch die Historie großer Repositorys liest es in Sekunden, direkt aus den Daten von Git.

![Der eigene Report von commitscape, von commitscape gezeichnet](../../.github/commitscape-card.svg)

Es gibt drei Wege, es zu nutzen:

1. **Im Terminal.** Führe `npx commitscape` in einem beliebigen Git-Repository aus, um einen privaten Link zu seinem Report zu bekommen, oder stelle eine einzelne Frage: `commitscape risk`, `commitscape releases`, `commitscape deps`, `commitscape health`.
2. **Auf der Website.** Melde dich mit GitHub an und öffne ein beliebiges öffentliches Repository, oder wähle deine eigenen, auch private, über die GitHub-App von commitscape, die nur lesen kann.
3. **In GitHub Actions.** Review-Notizen zu jedem Pull Request, Release Notes zu jedem Release, ein Issue für riskante Abhängigkeiten und Cards für ein README, mit den [Actions](../../actions) in diesem Repository.

Das Projekt ist in einer frühen Phase. Die CLI und die Website funktionieren von Anfang bis Ende.

## Loslegen

```sh
npx commitscape
```

Die Historie wird auf deinem Rechner gelesen. Der Report wird erst hochgeladen, wenn du zustimmst (Enter heißt ja), verschlüsselt mit einem Schlüssel, den nur der Link enthält, und der Link öffnet sich im Browser. Er gilt standardmäßig 4 Stunden; `--expires 12` hält ihn 12 Stunden, `--no-open` gibt ihn nur aus und `--yes` lädt ohne Nachfrage hoch. `commitscape share --list` listet die Links dieses Rechners, `--delete <link>` nimmt einen herunter.

## Installation

| Wie | Befehl |
|---|---|
| npm | `npx commitscape`, `pnpm dlx commitscape`, `npm install -g commitscape` |
| Homebrew | `brew install pixelactstudio/commitscape/commitscape` |
| winget | `winget install DevTalan.Commitscape` |
| Scoop | `scoop bucket add pixelactstudio https://github.com/pixelactstudio/scoop-bucket`, `scoop install commitscape` |
| Arch (AUR) | `yay -S commitscape-bin` |
| Debian, Ubuntu | `sudo apt install ./commitscape_*_amd64.deb` |
| Fedora, RHEL | `sudo dnf install ./commitscape-*.x86_64.rpm` |
| Cargo | `cargo install commitscape` |
| Nix | `nix run github:pixelactstudio/commitscape` |
| Ein Binary | das Archiv für deine Plattform aus dem [neuesten Release](https://github.com/pixelactstudio/commitscape/releases/latest) |

Fertige Binaries gibt es für Linux auf x64 und ARM (glibc oder musl), macOS auf Intel und Apple Silicon und Windows auf x64. Das npm-Paket installiert nur das Binary deiner Plattform, führt bei der Installation nichts aus und braucht danach kein Node.

## Befehle

| Befehl | Was es tut |
|---|---|
| `commitscape [path]` | Dasselbe wie `commitscape share` |
| `commitscape share [path]` | Ein verschlüsselter Link zum Report dieses Repositorys; `--list` und `--delete <link>` verwalten sie |
| `commitscape risk [path] --window 1y` | Wo der Code fragil ist und wer sich darum kümmern kann: eine Zusammenfassung, Hotspots, Dateien, die sich gemeinsam ändern, Code, dessen Eigentümer gegangen sind, Knowledge Islands |
| `commitscape releases [path]` | Jedes Release einer Tag-Familie und eines Kanals, mit Umfang, Größe, Leuten und dem Release-Rhythmus |
| `commitscape release-notes [path] --tag v2.1.0` | Release Notes für einen Versions-Tag, oder `--tag HEAD` vor dem Taggen: die Commits nach Art und ein Dank an die Leute, Erstbeitragende begrüßt |
| `commitscape review --base main --head <branch>` | Notizen für einen Pull Request: vorgeschlagene Reviewer, berührte Hotspots und Dateien, die sich sonst mitändern, aber fehlen |
| `commitscape deps [path] --flagged` | Jede direkte Abhängigkeit in den Manifesten bei HEAD mit neuestem Release, letztem Commit, Maintainern, Bus Factor und einem Status: retired, abandoned, one person, quiet, healthy oder unknown |
| `commitscape health [path]` | Ob ein Projekt lebt und ob es an einer Person hängt, aus einem Pfad, einer GitHub-URL oder `owner/name` |
| `commitscape compare <repo> <repo> [<repo> <repo>]` | 2 bis 4 Repositorys nebeneinander: Status, Maintainer, Bus Factor, Releases, Antwortzeiten, Code-Alter, wer die Arbeit macht und 24 Monate Aktivität |
| `commitscape org <folder>` | Eine Zeile pro Repository eines Ordners, einer Liste (`--repos owner/a,owner/b`) oder einer GitHub-Organisation oder eines Nutzers (`--owner <login>`) |
| `commitscape codeowners [path] --out .github/CODEOWNERS` | Eine CODEOWNERS-Datei daraus, wer die Commits unter jedem Ordner gemacht hat; `--check` endet mit 1, wenn die Datei veraltet ist |
| `commitscape surviving [path] --person <id>` | Die Surviving Lines einer Person: die Zeilen bei HEAD, die blame ihr zuschreibt, Umformatierungen durchgereicht |
| `commitscape get <answer> [path]` | Jede Antwort der Website als dasselbe JSON, aus einem lokalen Repository: `get /api/risk?rank=complexity`, `get releases`; `get list` nennt alle |

Jeder Befehl gibt mit `--format table`, `json` oder `markdown` aus; `--json` ist kurz für `--format json`. `compare` und `org` geben mit `--share` auch einen Link. `--help` listet bei jedem Befehl alle Optionen.

## GitHub Actions

| Action | Was es tut |
|---|---|
| [review](../../actions/review) | Kommentiert Review-Notizen zu jedem Pull Request: Reviewer, Hotspots, fehlende Dateien |
| [release](../../actions/release) | Fügt jedem veröffentlichten Release Release Notes hinzu |
| [deps](../../actions/deps) | Hält ein Issue mit den Abhängigkeiten, die retired, abandoned oder in der Hand einer Person sind |
| [card](../../actions/card) | Hält Cards der Website in deinem Repository aktuell, nach Zeitplan |

```yaml
- uses: pixelactstudio/commitscape/actions/review@v1
```

## Auf der Website

- **Jedes öffentliche GitHub-Repository.** Öffne `/gh/<owner>/<name>`. Die Fakten von GitHub erscheinen sofort, der Report folgt, sobald die Historie gelesen ist: bei den meisten Repositorys in Sekunden.
- **Deine eigenen Repositorys.** Wähle Repositorys über die GitHub-App von commitscape, die nur lesen kann. Der Report eines privaten Repositorys wird nur Leuten gezeigt, die es laut GitHub sehen dürfen.
- **Eine API und MCP.** Die Antwort jedes Bildschirms gibt es als JSON unter `/api`, und unter `/mcp` kann ein MCP-Client ein Repository nachschlagen und seinen Report lesen.
- **Für alle offen.** Cards und geteilte Reports. Jede andere Seite verlangt eine Anmeldung mit GitHub.

## Datenschutz

- Auf deinem Rechner schickt commitscape ein Repository nirgendwohin, bevor du zustimmst.
- `share` (und ein bloßes `commitscape`) lädt den Report mit AES-256-GCM verschlüsselt hoch. Der Schlüssel steht nur im Link, nach dem `#`, den Browser nie senden, also speichert die Website, was sie nicht lesen kann. Keine E-Mail-Adresse ist je enthalten.
- Jeder Lauf von `share`, `health` oder `surviving` sendet eine anonyme Nutzungszählung: Befehl, Dauer, Ergebnis, Version und Plattform, unter einer zufälligen ID. `COMMITSCAPE_TELEMETRY=0` oder `DO_NOT_TRACK=1` schaltet sie ab.
- Keine Update-Prüfungen, und bei der Installation läuft nichts. Auf der Website verlässt keine E-Mail-Adresse den Builder.

## Wie es gebaut ist

Eine Rust-Engine liest die Git-Historie, in der CLI auf deinem Rechner und im Builder für die Website. Die Website (TanStack Start auf Node) zeichnet jede Seite auf dem Server und führt nie Git aus. Der Engine-Dienst (Rust) beantwortet ihre Fragen aus Packs, die jeder Build schreibt. Der Builder klont das Repository und führt `commitscape build` aus. Daten liegen in Postgres und in einem S3-kompatiblen Bucket.

![Wer mit wem spricht: die Website, der Engine-Dienst, der Builder, Postgres, der Bucket und GitHub](../diagrams/system.svg)

Das englische README beschreibt den Aufbau und die Entwicklung ausführlich.

- [Fachbegriffe](../../CONTEXT.md)
- [Architekturentscheidungen](../adr)
- [Selbst betreiben](../../DEPLOY.md)

## Entwicklung

Voraussetzungen: Rust (stable), Node.js 26, pnpm 12 und Docker.

```sh
git clone git@github.com:pixelactstudio/commitscape.git
cd commitscape
pnpm install
pnpm services
cargo xtask fixtures --force
cargo build --release -p commitscape
cp apps/site/.env.example apps/site/.env
cp apps/builder/.env.example apps/builder/.env
cp apps/engine/.env.example apps/engine/.env
pnpm dev:engine
pnpm dev:builder
pnpm dev:site
```

Die Website läuft unter [http://localhost:3100](http://localhost:3100), der Engine-Dienst auf Port 4100. Turborepo führt jede Aufgabe aus, und jede App baut und testet mit Vite+. CI führt bei jedem Pull Request alle Prüfungen aus, und Renovate hält die Abhängigkeiten aktuell. Commits und Pull-Request-Titel folgen [Conventional Commits](https://www.conventionalcommits.org/); release-please erzeugt daraus Versionen, Changelog und Releases.

## Lizenz

commitscape ist Open-Source-Software unter der [MIT-Lizenz](../../LICENSE-MIT) oder der [Apache License 2.0](../../LICENSE-APACHE), nach deiner Wahl. Copyright 2026 Dev Talan.

Ein Open-Source-Projekt von [Pixelact Studio](https://pixelactstudio.com).
