[English](../../README.md) · [简体中文](./README.zh-CN.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [Español](./README.es.md) · [Português](./README.pt-BR.md) · [Deutsch](./README.de.md) · **Français** · [हिन्दी](./README.hi.md)

<div align="center">
  <img src="../../.github/logo.svg" alt="commitscape" width="64" height="64" />
  <h1>commitscape</h1>
  <p>L'analyse de dépôts à partir de l'historique git : ce qui s'est passé, qui l'a construit et où le code est fragile.</p>
</div>

<p align="center">
  <a href="https://github.com/pixelactstudio/commitscape/actions/workflows/ci.yml">
    <img src="https://github.com/pixelactstudio/commitscape/actions/workflows/ci.yml/badge.svg" alt="CI" />
  </a>
  <a href="https://github.com/pixelactstudio/commitscape/actions/workflows/docker.yml">
    <img src="https://github.com/pixelactstudio/commitscape/actions/workflows/docker.yml/badge.svg" alt="Docker" />
  </a>
  <a href="#licence">
    <img src="https://img.shields.io/badge/license-MIT%20or%20Apache--2.0-blue" alt="MIT / Apache-2.0" />
  </a>
</p>

commitscape lit tout l'historique d'un dépôt et en fait un Report : l'activité dans le temps, les personnes qui ont fait le travail et si elles sont encore là, à qui appartient chaque dossier, les Hotspots où changement et taille se rencontrent, les fichiers qui changent toujours ensemble, les Knowledge Islands, les versions et les dépendances. Chaque chiffre dit ce qu'il compte, et aucun n'est une estimation. Il lit l'historique d'un grand dépôt en quelques secondes, à partir des données de git.

![Le Report de commitscape, dessiné par commitscape](../../.github/commitscape-card.svg)

Il y a trois façons de l'utiliser :

1. **Dans votre terminal.** Lancez `npx commitscape` dans n'importe quel dépôt git pour obtenir un lien privé vers son Report, ou posez une seule question : `commitscape risk`, `commitscape releases`, `commitscape deps`, `commitscape health`.
2. **Sur le site.** Connectez-vous avec GitHub et ouvrez n'importe quel dépôt public, ou choisissez les vôtres, privés compris, via la GitHub App de commitscape, qui ne peut que lire.
3. **Dans GitHub Actions.** Des notes de revue sur chaque pull request, des notes de version sur chaque release, une issue pour les dépendances à risque et des Cards pour un README, avec les [actions](../../actions) de ce dépôt.

Le projet en est à ses débuts. La CLI et le site fonctionnent de bout en bout.

## Pour commencer

```sh
npx commitscape
```

L'historique est lu sur votre machine. Le Report n'est envoyé qu'après votre accord (Entrée veut dire oui), chiffré avec une clé que seul le lien contient, et le lien s'ouvre dans votre navigateur. Il reste valable 4 heures par défaut ; `--expires 12` le garde 12 heures, `--no-open` l'affiche seulement et `--yes` envoie sans demander. `commitscape share --list` liste les liens de cette machine et `--delete <link>` en retire un.

## Installation

| Comment | Commande |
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
| Un binaire | l'archive de votre plateforme dans la [dernière release](https://github.com/pixelactstudio/commitscape/releases/latest) |

Des binaires précompilés existent pour Linux sur x64 et ARM (glibc ou musl), macOS sur Intel et Apple silicon, et Windows sur x64. Le paquet npm n'installe que le binaire de votre plateforme, n'exécute rien à l'installation et n'a pas besoin de Node pour fonctionner.

## Commandes

| Commande | Ce qu'elle fait |
|---|---|
| `commitscape [path]` | Comme `commitscape share` |
| `commitscape share [path]` | Un lien chiffré vers le Report de ce dépôt ; `--list` et `--delete <link>` les gèrent |
| `commitscape risk [path] --window 1y` | Où le code est fragile et qui peut s'en occuper : un résumé, les Hotspots, les fichiers qui changent ensemble, le code dont les propriétaires sont partis, les Knowledge Islands |
| `commitscape releases [path]` | Chaque version d'une famille de tags et d'un canal, avec son étendue, sa taille, ses personnes et le rythme des versions |
| `commitscape release-notes [path] --tag v2.1.0` | Des notes de version pour un tag, ou `--tag HEAD` avant de le créer : ses commits par type et un merci à ses contributeurs, en accueillant les nouveaux |
| `commitscape review --base main --head <branch>` | Des notes pour une pull request : les relecteurs suggérés, les Hotspots touchés et les fichiers qui changent d'habitude avec elle mais manquent |
| `commitscape deps [path] --flagged` | Chaque dépendance directe des manifestes à HEAD avec sa dernière version, le dernier commit de son dépôt, ses Maintainers, son Bus Factor et un statut : retired, abandoned, one person, quiet, healthy ou unknown |
| `commitscape health [path]` | Si un projet est vivant et s'il dépend d'une seule personne, depuis un chemin, une URL GitHub ou `owner/name` |
| `commitscape compare <repo> <repo> [<repo> <repo>]` | De 2 à 4 dépôts côte à côte : statut, Maintainers, Bus Factor, versions, délais de réponse, âge du code, qui fait le travail et 24 mois d'activité |
| `commitscape org <folder>` | Une ligne par dépôt d'un dossier, d'une liste (`--repos owner/a,owner/b`) ou d'une organisation ou d'un utilisateur GitHub (`--owner <login>`) |
| `commitscape codeowners [path] --out .github/CODEOWNERS` | Un fichier CODEOWNERS d'après qui a fait les commits dans chaque dossier ; `--check` sort avec 1 quand le fichier n'est plus à jour |
| `commitscape surviving [path] --person <id>` | Les Surviving Lines d'une personne : les lignes à HEAD que blame lui attribue, sans compter les reformatages |
| `commitscape get <answer> [path]` | N'importe quelle réponse du site, dans le même JSON, depuis un dépôt local : `get /api/risk?rank=complexity`, `get releases` ; `get list` les nomme toutes |

Chaque commande affiche avec `--format table`, `json` ou `markdown` ; `--json` équivaut à `--format json`. `compare` et `org` donnent aussi un lien avec `--share`. `--help` sur chaque commande liste toutes ses options.

## GitHub Actions

| Action | Ce qu'elle fait |
|---|---|
| [review](../../actions/review) | Commente des notes de revue sur chaque pull request : relecteurs, Hotspots, fichiers oubliés |
| [release](../../actions/release) | Ajoute des notes de version à chaque release publiée |
| [deps](../../actions/deps) | Tient une issue des dépendances abandonnées, retirées ou entre les mains d'une seule personne |
| [card](../../actions/card) | Garde des Cards du site dans votre dépôt, à jour selon un planning |

```yaml
- uses: pixelactstudio/commitscape/actions/review@v1
```

## Sur le site

- **N'importe quel dépôt public GitHub.** Allez sur `/gh/<owner>/<name>`. Les informations de GitHub s'affichent tout de suite, et le Report suit dès que l'historique est lu : quelques secondes pour la plupart des dépôts.
- **Vos propres dépôts.** Choisissez des dépôts via la GitHub App de commitscape, qui ne peut que lire. Le Report d'un dépôt privé n'est montré qu'aux personnes que GitHub autorise à le voir.
- **Une API et MCP.** La réponse de chaque écran est en JSON sous `/api`, et `/mcp` permet à un client MCP de chercher un dépôt et de lire son Report.
- **Ouvert à tous.** Les Cards et les Reports partagés. Les autres pages demandent une connexion avec GitHub.

## Confidentialité

- Sur votre machine, commitscape n'envoie un dépôt nulle part tant que vous n'avez pas dit oui.
- `share` (et `commitscape` seul) envoie le Report chiffré en AES-256-GCM. La clé n'est que dans le lien, après le `#`, que les navigateurs n'envoient jamais : le site stocke ce qu'il ne peut pas lire. Aucune adresse e-mail n'y figure.
- Chaque exécution de `share`, `health` ou `surviving` envoie un comptage d'usage anonyme : la commande, sa durée, son issue, la version et votre plateforme, sous un identifiant aléatoire. `COMMITSCAPE_TELEMETRY=0` ou `DO_NOT_TRACK=1` le désactive.
- Aucune vérification de mise à jour, et rien ne s'exécute à l'installation. Sur le site, aucune adresse e-mail ne quitte le Builder.

## Comment c'est construit

Un moteur Rust lit l'historique git, dans la CLI sur votre machine et dans le Builder pour le site. Le site (TanStack Start sur Node) dessine chaque page côté serveur et n'exécute jamais git. Le service moteur (Rust) répond à ses questions à partir des packs que chaque Build écrit. Le Builder clone le dépôt et lance `commitscape build`. Les données sont dans Postgres et dans un bucket compatible S3.

![Qui parle à qui : le site, le service moteur, le Builder, Postgres, le bucket et GitHub](../diagrams/system.svg)

Le README en anglais décrit en détail comment c'est construit et comment y travailler.

- [Vocabulaire du domaine](../../CONTEXT.md)
- [Décisions d'architecture](../adr)
- [L'héberger soi-même](../../DEPLOY.md)

## Développement

Prérequis : Rust (stable), Node.js 24, pnpm 12 et Docker.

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

Le site tourne sur [http://localhost:3100](http://localhost:3100) et le service moteur sur le port 4100. Turborepo lance chaque tâche, et chaque app compile et teste avec Vite+. La CI lance toutes les vérifications sur chaque pull request, et Renovate tient les dépendances à jour. Les commits et les titres de pull request suivent [Conventional Commits](https://www.conventionalcommits.org/) ; release-please en tire les versions, le changelog et les releases.

## Licence

commitscape est un logiciel libre, sous [licence MIT](../../LICENSE-MIT) ou [licence Apache 2.0](../../LICENSE-APACHE), au choix. Copyright 2026 Dev Talan.

Un projet open source de [Pixelact Studio](https://pixelactstudio.com).
