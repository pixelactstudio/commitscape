[English](../../README.md) · [简体中文](./README.zh-CN.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md) · **Español** · [Português](./README.pt-BR.md) · [Deutsch](./README.de.md) · [Français](./README.fr.md) · [हिन्दी](./README.hi.md)

<div align="center">
  <img src="../../.github/logo.svg" alt="commitscape" width="64" height="64" />
  <h1>commitscape</h1>
  <p>Análisis de repositorios a partir del historial de git: qué pasó, quién lo construyó y dónde el código es frágil.</p>
</div>

<p align="center">
  <a href="https://github.com/pixelactstudio/commitscape/actions/workflows/ci.yml">
    <img src="https://github.com/pixelactstudio/commitscape/actions/workflows/ci.yml/badge.svg" alt="CI" />
  </a>
  <a href="https://github.com/pixelactstudio/commitscape/actions/workflows/docker.yml">
    <img src="https://github.com/pixelactstudio/commitscape/actions/workflows/docker.yml/badge.svg" alt="Docker" />
  </a>
  <a href="#licencia">
    <img src="https://img.shields.io/badge/license-MIT%20or%20Apache--2.0-blue" alt="MIT / Apache-2.0" />
  </a>
</p>

commitscape lee todo el historial de un repositorio y lo convierte en un Report: la actividad a lo largo del tiempo, las personas que hicieron el trabajo y si siguen ahí, quién es dueño de cada carpeta, los Hotspots donde se cruzan cambio y tamaño, los archivos que siempre cambian juntos, los Knowledge Islands, las versiones y las dependencias. Cada número dice qué cuenta, y ninguno es una estimación. Lee el historial de un repositorio grande en segundos, desde los propios datos de git.

![El Report de commitscape, dibujado por commitscape](../../.github/commitscape-card.svg)

Hay tres formas de usarlo:

1. **En tu terminal.** Ejecuta `npx commitscape` en cualquier repositorio git para obtener un enlace privado a su Report, o haz una sola pregunta: `commitscape risk`, `commitscape releases`, `commitscape deps`, `commitscape health`.
2. **En el sitio.** Inicia sesión con GitHub y abre cualquier repositorio público, o elige los tuyos, también privados, a través de la GitHub App de commitscape, que solo puede leer.
3. **En GitHub Actions.** Notas de revisión en cada pull request, notas de versión en cada release, un issue para las dependencias de riesgo y Cards para un README, con las [actions](../../actions) de este repositorio.

El proyecto está en una fase temprana. La CLI y el sitio funcionan de principio a fin.

## Primeros pasos

```sh
npx commitscape
```

El historial se lee en tu máquina. El Report solo se sube cuando dices que sí (Enter es sí), cifrado con una clave que solo tiene el enlace, y el enlace se abre en tu navegador. Dura 4 horas por defecto; `--expires 12` lo mantiene 12 horas, `--no-open` solo lo imprime y `--yes` sube sin preguntar. `commitscape share --list` lista los enlaces de esta máquina y `--delete <link>` retira uno.

## Instalación

| Cómo | Comando |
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
| Un binario | el archivo para tu plataforma de la [última versión](https://github.com/pixelactstudio/commitscape/releases/latest) |

Hay binarios precompilados para Linux en x64 y ARM (glibc o musl), macOS en Intel y Apple silicon, y Windows en x64. El paquete de npm instala solo el binario de tu plataforma, no ejecuta nada al instalarse y no necesita Node para funcionar.

## Comandos

| Comando | Qué hace |
|---|---|
| `commitscape [path]` | Lo mismo que `commitscape share` |
| `commitscape share [path]` | Un enlace cifrado al Report de este repositorio; `--list` y `--delete <link>` los gestionan |
| `commitscape risk [path] --window 1y` | Dónde el código es frágil y quién puede ocuparse: un resumen, Hotspots, archivos que cambian juntos, código cuyos dueños se fueron, Knowledge Islands |
| `commitscape releases [path]` | Cada versión de una familia de tags y un canal, con su rango, tamaño, personas y el ritmo de versiones |
| `commitscape release-notes [path] --tag v2.1.0` | Notas de versión para un tag, o `--tag HEAD` antes de crearlo: sus commits por tipo y un agradecimiento a su gente, con bienvenida a quienes contribuyen por primera vez |
| `commitscape review --base main --head <branch>` | Notas para un pull request: revisores sugeridos, los Hotspots que toca y archivos que suelen cambiar con él pero faltan |
| `commitscape deps [path] --flagged` | Cada dependencia directa de los manifiestos en HEAD con su última versión, el último commit de su repositorio, Maintainers, Bus Factor y un estado: retired, abandoned, one person, quiet, healthy o unknown |
| `commitscape health [path]` | Si un proyecto está vivo y si depende de una sola persona, desde una ruta, una URL de GitHub o `owner/name` |
| `commitscape compare <repo> <repo> [<repo> <repo>]` | De 2 a 4 repositorios lado a lado: estado, Maintainers, Bus Factor, versiones, tiempos de respuesta, edad del código, quién hace el trabajo y 24 meses de actividad |
| `commitscape org <folder>` | Una fila por repositorio de una carpeta, una lista (`--repos owner/a,owner/b`) o una organización o usuario de GitHub (`--owner <login>`) |
| `commitscape codeowners [path] --out .github/CODEOWNERS` | Un archivo CODEOWNERS según quién hizo los commits en cada carpeta; `--check` sale con 1 si el archivo está desactualizado |
| `commitscape surviving [path] --person <id>` | Las Surviving Lines de una persona: las líneas en HEAD que blame le atribuye, sin contar reformateos |
| `commitscape get <answer> [path]` | Cualquier respuesta del sitio, como el mismo JSON, desde un repositorio local: `get /api/risk?rank=complexity`, `get releases`; `get list` las nombra todas |

Cada comando imprime con `--format table`, `json` o `markdown`; `--json` es lo mismo que `--format json`. `compare` y `org` también dan un enlace con `--share`. `--help` en cualquier comando lista todas las opciones.

## GitHub Actions

| Action | Qué hace |
|---|---|
| [review](../../actions/review) | Comenta notas de revisión en cada pull request: revisores, Hotspots, archivos que faltan |
| [release](../../actions/release) | Añade notas de versión a cada release publicada |
| [deps](../../actions/deps) | Mantiene un issue con las dependencias retiradas, abandonadas o en manos de una sola persona |
| [card](../../actions/card) | Mantiene Cards del sitio en tu repositorio, actualizadas según un horario |

```yaml
- uses: pixelactstudio/commitscape/actions/review@v1
```

## En el sitio

- **Cualquier repositorio público de GitHub.** Ve a `/gh/<owner>/<name>`. Los datos de GitHub aparecen al instante y el Report llega cuando se lee el historial: segundos para la mayoría de los repositorios.
- **Tus propios repositorios.** Elige repositorios a través de la GitHub App de commitscape, que solo puede leer. El Report de un repositorio privado solo se muestra a quienes GitHub permite verlo.
- **Una API y MCP.** La respuesta de cada pantalla está en JSON bajo `/api`, y `/mcp` permite a un cliente MCP buscar un repositorio y leer su Report.
- **Abierto a todos.** Las Cards y los Reports compartidos. Las demás páginas piden iniciar sesión con GitHub.

## Privacidad

- En tu máquina, commitscape no envía un repositorio a ninguna parte hasta que dices que sí.
- `share` (y un `commitscape` sin más) sube el Report cifrado con AES-256-GCM. La clave solo está en el enlace, después del `#`, que los navegadores nunca envían, así que el sitio guarda lo que no puede leer. Nunca incluye direcciones de correo.
- Cada ejecución de `share`, `health` o `surviving` envía un recuento de uso anónimo: el comando, cuánto tardó, cómo terminó, la versión y tu plataforma, con un id aleatorio. `COMMITSCAPE_TELEMETRY=0` o `DO_NOT_TRACK=1` lo desactivan.
- Sin comprobaciones de actualizaciones, y nada se ejecuta al instalar. En el sitio, ninguna dirección de correo sale del Builder.

## Cómo está hecho

Un motor en Rust lee el historial de git, en la CLI de tu máquina y en el Builder del sitio. El sitio (TanStack Start sobre Node) dibuja cada página en el servidor y nunca ejecuta git. El servicio del motor (Rust) responde a sus preguntas desde los packs que escribe cada Build. El Builder clona el repositorio y ejecuta `commitscape build`. Los datos se guardan en Postgres y en un bucket compatible con S3.

![Quién habla con quién: el sitio, el servicio del motor, el Builder, Postgres, el bucket y GitHub](../diagrams/system.svg)

El README en inglés describe en detalle cómo está hecho y cómo trabajar en él.

- [Vocabulario del dominio](../../CONTEXT.md)
- [Decisiones de arquitectura](../adr)
- [Alojarlo tú mismo](../../DEPLOY.md)

## Desarrollo

Requisitos: Rust (stable), Node.js 26, pnpm 12 y Docker.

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

El sitio corre en [http://localhost:3100](http://localhost:3100) y el servicio del motor en el puerto 4100. Turborepo ejecuta cada tarea, y cada app compila y prueba con Vite+. La CI ejecuta todas las comprobaciones en cada pull request, y Renovate mantiene las dependencias al día. Los commits y los títulos de pull request siguen [Conventional Commits](https://www.conventionalcommits.org/); release-please genera con ellos las versiones, el changelog y las releases.

## Licencia

commitscape es software de código abierto, con licencia [MIT](../../LICENSE-MIT) o [Apache 2.0](../../LICENSE-APACHE), a tu elección. Copyright 2026 Dev Talan.

Un proyecto de código abierto de [Pixelact Studio](https://pixelactstudio.com).
