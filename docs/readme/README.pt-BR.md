[English](../../README.md) · [简体中文](./README.zh-CN.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [Español](./README.es.md) · **Português** · [Deutsch](./README.de.md) · [Français](./README.fr.md) · [हिन्दी](./README.hi.md)

<div align="center">
  <img src="../../.github/logo.svg" alt="commitscape" width="64" height="64" />
  <h1>commitscape</h1>
  <p>Análise de repositórios a partir do histórico do git: o que aconteceu, quem construiu e onde o código é frágil.</p>
</div>

<p align="center">
  <a href="https://github.com/pixelactstudio/commitscape/actions/workflows/ci.yml">
    <img src="https://github.com/pixelactstudio/commitscape/actions/workflows/ci.yml/badge.svg" alt="CI" />
  </a>
  <a href="https://github.com/pixelactstudio/commitscape/actions/workflows/docker.yml">
    <img src="https://github.com/pixelactstudio/commitscape/actions/workflows/docker.yml/badge.svg" alt="Docker" />
  </a>
  <a href="#licença">
    <img src="https://img.shields.io/badge/license-MIT%20or%20Apache--2.0-blue" alt="MIT / Apache-2.0" />
  </a>
</p>

O commitscape lê todo o histórico de um repositório e o transforma em um Report: a atividade ao longo do tempo, as pessoas que fizeram o trabalho e se ainda estão por perto, quem é dono de cada pasta, os Hotspots onde mudança e tamanho se encontram, arquivos que sempre mudam juntos, Knowledge Islands, releases e dependências. Cada número diz o que conta, e nenhum é um palpite. Ele lê o histórico de um repositório grande em segundos, direto dos dados do git.

![O Report do próprio commitscape, desenhado pelo commitscape](../../.github/commitscape-card.svg)

Há três formas de usar:

1. **No terminal.** Rode `npx commitscape` em qualquer repositório git para ter um link privado para o Report dele, ou faça uma pergunta só: `commitscape risk`, `commitscape releases`, `commitscape deps`, `commitscape health`.
2. **No site.** Entre com o GitHub e abra qualquer repositório público, ou escolha os seus, inclusive privados, pela GitHub App do commitscape, que só pode ler.
3. **No GitHub Actions.** Notas de revisão em cada pull request, notas de release em cada release, uma issue para dependências arriscadas e Cards para um README, com as [actions](../../actions) deste repositório.

O projeto está no começo. A CLI e o site funcionam de ponta a ponta.

## Primeiros passos

```sh
npx commitscape
```

O histórico é lido na sua máquina. O Report só é enviado depois que você diz sim (Enter é sim), criptografado com uma chave que só o link tem, e o link abre no navegador. Ele vale 4 horas por padrão; `--expires 12` mantém por 12 horas, `--no-open` só imprime o link e `--yes` envia sem perguntar. `commitscape share --list` lista os links desta máquina e `--delete <link>` derruba um.

## Instalação

| Como | Comando |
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
| Um binário | o arquivo da sua plataforma na [última release](https://github.com/pixelactstudio/commitscape/releases/latest) |

Há binários prontos para Linux em x64 e ARM (glibc ou musl), macOS em Intel e Apple silicon e Windows em x64. O pacote npm instala só o binário da sua plataforma, não roda nada na instalação e não precisa de Node para funcionar.

## Comandos

| Comando | O que faz |
|---|---|
| `commitscape [path]` | O mesmo que `commitscape share` |
| `commitscape share [path]` | Um link criptografado para o Report deste repositório; `--list` e `--delete <link>` gerenciam os links |
| `commitscape risk [path] --window 1y` | Onde o código é frágil e quem pode cuidar dele: um resumo, Hotspots, arquivos que mudam juntos, código cujos donos saíram, Knowledge Islands |
| `commitscape releases [path]` | Cada release de uma família de tags e um canal, com intervalo, tamanho, pessoas e o ritmo de releases |
| `commitscape release-notes [path] --tag v2.1.0` | Notas de release para uma tag de versão, ou `--tag HEAD` antes de criar a tag: os commits por tipo e um agradecimento às pessoas, com boas-vindas a quem contribui pela primeira vez |
| `commitscape review --base main --head <branch>` | Notas para um pull request: revisores sugeridos, os Hotspots que ele toca e arquivos que costumam mudar junto mas ficaram de fora |
| `commitscape deps [path] --flagged` | Cada dependência direta dos manifestos em HEAD com a última versão, o último commit do repositório, Maintainers, Bus Factor e um status: retired, abandoned, one person, quiet, healthy ou unknown |
| `commitscape health [path]` | Se um projeto está vivo e se depende de uma só pessoa, a partir de um caminho, uma URL do GitHub ou `owner/name` |
| `commitscape compare <repo> <repo> [<repo> <repo>]` | De 2 a 4 repositórios lado a lado: status, Maintainers, Bus Factor, releases, tempos de resposta, idade do código, quem faz o trabalho e 24 meses de atividade |
| `commitscape org <folder>` | Uma linha por repositório de uma pasta, de uma lista (`--repos owner/a,owner/b`) ou de uma organização ou usuário do GitHub (`--owner <login>`) |
| `commitscape codeowners [path] --out .github/CODEOWNERS` | Um arquivo CODEOWNERS a partir de quem fez os commits em cada pasta; `--check` sai com 1 quando o arquivo está desatualizado |
| `commitscape surviving [path] --person <id>` | As Surviving Lines de uma pessoa: as linhas em HEAD que o blame atribui a ela, ignorando reformatações |
| `commitscape get <answer> [path]` | Qualquer resposta do site, no mesmo JSON, a partir de um repositório local: `get /api/risk?rank=complexity`, `get releases`; `get list` lista todas |

Todo comando imprime com `--format table`, `json` ou `markdown`; `--json` é o mesmo que `--format json`. `compare` e `org` também geram um link com `--share`. `--help` em qualquer comando lista todas as opções.

## GitHub Actions

| Action | O que faz |
|---|---|
| [review](../../actions/review) | Comenta notas de revisão em cada pull request: revisores, Hotspots, arquivos que faltaram |
| [release](../../actions/release) | Adiciona notas de release a cada release publicada |
| [deps](../../actions/deps) | Mantém uma issue com as dependências aposentadas, abandonadas ou nas mãos de uma só pessoa |
| [card](../../actions/card) | Mantém Cards do site no seu repositório, atualizados em um agendamento |

```yaml
- uses: pixelactstudio/commitscape/actions/review@v1
```

## No site

- **Qualquer repositório público do GitHub.** Acesse `/gh/<owner>/<name>`. Os dados do GitHub aparecem na hora, e o Report vem quando o histórico é lido: segundos para a maioria dos repositórios.
- **Seus próprios repositórios.** Escolha repositórios pela GitHub App do commitscape, que só pode ler. O Report de um repositório privado só aparece para quem o GitHub diz que pode vê-lo.
- **Uma API e MCP.** A resposta de cada tela é JSON em `/api`, e `/mcp` deixa um cliente MCP buscar um repositório e ler o Report dele.
- **Aberto a todos.** Cards e Reports compartilhados. As outras páginas pedem login com o GitHub.

## Privacidade

- Na sua máquina, o commitscape não envia um repositório a lugar nenhum até você dizer sim.
- `share` (e um `commitscape` sozinho) envia o Report criptografado com AES-256-GCM. A chave fica só no link, depois do `#`, que os navegadores nunca enviam, então o site guarda o que não consegue ler. Nenhum endereço de e-mail é incluído.
- Cada execução de `share`, `health` ou `surviving` envia uma contagem de uso anônima: o comando, quanto tempo levou, como terminou, a versão e a sua plataforma, com um id aleatório. `COMMITSCAPE_TELEMETRY=0` ou `DO_NOT_TRACK=1` desligam isso.
- Sem verificação de atualizações, e nada roda na instalação. No site, nenhum endereço de e-mail sai do Builder.

## Como é feito

Um motor em Rust lê o histórico do git, na CLI da sua máquina e no Builder do site. O site (TanStack Start no Node) desenha cada página no servidor e nunca roda git. O serviço do motor (Rust) responde às perguntas dele a partir dos packs que cada Build escreve. O Builder clona o repositório e roda `commitscape build`. Os dados ficam no Postgres e em um bucket compatível com S3.

![Quem fala com quem: o site, o serviço do motor, o Builder, o Postgres, o bucket e o GitHub](../diagrams/system.svg)

O README em inglês descreve em detalhes como é feito e como trabalhar nele.

- [Vocabulário do domínio](../../CONTEXT.md)
- [Decisões de arquitetura](../adr)
- [Hospedar você mesmo](../../DEPLOY.md)

## Desenvolvimento

Requisitos: Rust (stable), Node.js 26, pnpm 12 e Docker.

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

O site roda em [http://localhost:3100](http://localhost:3100) e o serviço do motor na porta 4100. O Turborepo roda cada tarefa, e cada app compila e testa com Vite+. A CI roda todas as verificações em cada pull request, e o Renovate mantém as dependências em dia. Commits e títulos de pull request seguem [Conventional Commits](https://www.conventionalcommits.org/); o release-please gera a partir deles as versões, o changelog e as releases.

## Licença

O commitscape é software de código aberto, sob a [Licença MIT](../../LICENSE-MIT) ou a [Licença Apache 2.0](../../LICENSE-APACHE), à sua escolha. Copyright 2026 Dev Talan.

Um projeto de código aberto da [Pixelact Studio](https://pixelactstudio.com).
