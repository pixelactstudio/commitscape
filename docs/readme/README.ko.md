[English](../../README.md) · [简体中文](./README.zh-CN.md) · [日本語](./README.ja.md) · **한국어** · [Español](./README.es.md) · [Português](./README.pt-BR.md) · [Deutsch](./README.de.md) · [Français](./README.fr.md) · [हिन्दी](./README.hi.md)

<div align="center">
  <img src="../../.github/logo.svg" alt="commitscape" width="64" height="64" />
  <h1>commitscape</h1>
  <p>git 기록으로 하는 저장소 분석: 무슨 일이 있었는지, 누가 만들었는지, 코드의 어디가 취약한지.</p>
</div>

<p align="center">
  <a href="https://github.com/pixelactstudio/commitscape/actions/workflows/ci.yml">
    <img src="https://github.com/pixelactstudio/commitscape/actions/workflows/ci.yml/badge.svg" alt="CI" />
  </a>
  <a href="https://github.com/pixelactstudio/commitscape/actions/workflows/docker.yml">
    <img src="https://github.com/pixelactstudio/commitscape/actions/workflows/docker.yml/badge.svg" alt="Docker" />
  </a>
  <a href="#라이선스">
    <img src="https://img.shields.io/badge/license-MIT%20or%20Apache--2.0-blue" alt="MIT / Apache-2.0" />
  </a>
</p>

commitscape는 저장소의 전체 기록을 읽어 Report로 만듭니다. 시간에 따른 활동, 작업한 사람과 그 사람이 아직 있는지, 각 폴더의 주인, 변경과 크기가 만나는 Hotspots, 늘 함께 바뀌는 파일, Knowledge Islands, 릴리스와 의존성까지. 모든 숫자는 무엇을 셌는지 밝히며, 추측은 하나도 없습니다. git 자체의 데이터를 읽기 때문에 큰 저장소의 기록도 몇 초면 읽습니다.

![commitscape가 그린 commitscape 자신의 Report](../../.github/commitscape-card.svg)

사용하는 방법은 세 가지입니다.

1. **터미널에서.** 아무 git 저장소에서 `npx commitscape`를 실행하면 그 Report로 가는 비공개 링크를 얻습니다. 질문 하나만 할 수도 있습니다: `commitscape risk`, `commitscape releases`, `commitscape deps`, `commitscape health`.
2. **사이트에서.** GitHub로 로그인하고 아무 공개 저장소나 엽니다. 읽기만 가능한 commitscape GitHub App으로 비공개 저장소를 포함해 내 저장소를 고를 수도 있습니다.
3. **GitHub Actions에서.** 이 저장소의 [actions](../../actions)로 모든 pull request에 리뷰 메모를, 모든 릴리스에 릴리스 노트를 달고, 위험한 의존성을 모은 issue를 유지하고, README용 Cards를 만듭니다.

프로젝트는 개발 초기 단계입니다. CLI와 사이트는 처음부터 끝까지 동작합니다.

## 시작하기

```sh
npx commitscape
```

기록은 내 컴퓨터에서 읽습니다. Report는 내가 동의한 뒤에만(Enter는 동의) 링크만 가진 키로 암호화되어 올라가고, 링크가 브라우저에서 열립니다. 링크는 기본 4시간 동안 유효합니다. `--expires 12`는 12시간 동안 유지하고, `--no-open`은 링크만 출력하며, `--yes`는 묻지 않고 올립니다. `commitscape share --list`는 이 컴퓨터가 만든 링크를 보여 주고 `--delete <link>`는 하나를 내립니다.

## 설치

| 방법 | 명령 |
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
| 바이너리 | [최신 릴리스](https://github.com/pixelactstudio/commitscape/releases/latest)에서 내 플랫폼용 압축 파일 |

미리 빌드된 바이너리는 x64와 ARM의 Linux(glibc 또는 musl), Intel과 Apple 실리콘의 macOS, x64의 Windows를 지원합니다. npm 패키지는 내 플랫폼의 바이너리만 설치하고, 설치할 때 아무것도 실행하지 않으며, 실행에 Node가 필요하지 않습니다.

## 명령

| 명령 | 하는 일 |
|---|---|
| `commitscape [path]` | `commitscape share`와 같음 |
| `commitscape share [path]` | 이 저장소의 Report로 가는 암호화된 링크. `--list`와 `--delete <link>`로 관리 |
| `commitscape risk [path] --window 1y` | 코드의 어디가 취약하고 누가 맡을 수 있는지: 요약, Hotspots, 함께 바뀌는 파일, 주인이 떠난 코드, Knowledge Islands |
| `commitscape releases [path]` | 태그 계열과 채널별 모든 릴리스. 범위, 크기, 참여한 사람, 릴리스 리듬 |
| `commitscape release-notes [path] --tag v2.1.0` | 버전 태그의 릴리스 노트. 태그 전이라면 `--tag HEAD`. 종류별 커밋과 참여자에게 보내는 감사, 첫 기여자 환영 |
| `commitscape review --base main --head <branch>` | pull request 메모: 추천 리뷰어, 건드리는 Hotspots, 보통 함께 바뀌는데 빠진 파일 |
| `commitscape deps [path] --flagged` | HEAD의 매니페스트에 있는 모든 직접 의존성의 최신 릴리스, 저장소의 마지막 커밋, Maintainers, Bus Factor, 상태(retired, abandoned, one person, quiet, healthy, unknown) |
| `commitscape health [path]` | 프로젝트가 살아 있는지, 한 사람에게 달려 있는지. 경로, GitHub URL, `owner/name`으로 |
| `commitscape compare <repo> <repo> [<repo> <repo>]` | 저장소 2~4개를 나란히: 상태, Maintainers, Bus Factor, 릴리스, 응답 시간, 코드 나이, 누가 일하는지, 24개월 활동 |
| `commitscape org <folder>` | 폴더, 목록(`--repos owner/a,owner/b`), GitHub 조직이나 사용자(`--owner <login>`)의 저장소를 한 줄씩 |
| `commitscape codeowners [path] --out .github/CODEOWNERS` | 각 폴더의 커밋을 누가 했는지로 CODEOWNERS 파일 작성. 파일이 오래되면 `--check`가 1로 종료 |
| `commitscape surviving [path] --person <id>` | 한 사람의 Surviving Lines: HEAD에서 blame이 그 사람에게 돌리는 줄. 서식 변경은 건너뜀 |
| `commitscape get <answer> [path]` | 사이트가 주는 모든 답을 같은 JSON으로 로컬 저장소에서: `get /api/risk?rank=complexity`, `get releases`. `get list`가 전부 보여 줌 |

모든 명령은 `--format table`, `json`, `markdown`으로 출력합니다. `--json`은 `--format json`의 줄임입니다. `compare`와 `org`는 `--share`로 링크도 만듭니다. 각 명령의 `--help`가 모든 옵션을 보여 줍니다.

## GitHub Actions

| Action | 하는 일 |
|---|---|
| [review](../../actions/review) | 모든 pull request에 리뷰 메모를 댓글로: 리뷰어, Hotspots, 빠진 파일 |
| [release](../../actions/release) | 게시된 모든 릴리스에 릴리스 노트 추가 |
| [deps](../../actions/deps) | 은퇴했거나 버려졌거나 한 사람에게 달린 의존성을 issue 하나로 유지 |
| [card](../../actions/card) | 사이트의 Cards를 내 저장소에 두고 일정에 맞춰 최신으로 유지 |

```yaml
- uses: pixelactstudio/commitscape/actions/review@v1
```

## 사이트에서

- **모든 공개 GitHub 저장소.** `/gh/<owner>/<name>`로 가세요. GitHub의 정보는 바로 보이고, 기록을 다 읽으면 Report가 이어집니다. 대부분의 저장소는 몇 초면 됩니다.
- **내 저장소.** 읽기만 가능한 commitscape GitHub App으로 저장소를 고릅니다. 비공개 저장소의 Report는 GitHub가 볼 수 있다고 하는 사람에게만 보입니다.
- **API와 MCP.** 모든 화면의 답이 `/api` 아래 JSON으로 있고, `/mcp`로 MCP 클라이언트가 저장소를 찾아 Report를 읽을 수 있습니다.
- **누구에게나 공개.** Cards와 공유된 Report. 다른 페이지는 GitHub 로그인이 필요합니다.

## 개인정보

- 내 컴퓨터에서 commitscape는 내가 동의하기 전까지 저장소를 어디에도 보내지 않습니다.
- `share`(와 인자 없는 `commitscape`)는 Report를 AES-256-GCM으로 암호화해 올립니다. 키는 링크의 `#` 뒤에만 있고 브라우저는 그 부분을 보내지 않으므로, 사이트는 자신이 읽을 수 없는 것을 저장합니다. 이메일 주소는 절대 들어가지 않습니다.
- `share`, `health`, `surviving`을 실행할 때마다 익명 사용 횟수를 하나 보냅니다: 명령, 걸린 시간, 결과, 버전, 플랫폼을 무작위 ID로. `COMMITSCAPE_TELEMETRY=0` 또는 `DO_NOT_TRACK=1`로 끕니다.
- 업데이트 확인을 하지 않고, 설치할 때 아무것도 실행하지 않습니다. 사이트에서는 이메일 주소가 Builder 밖으로 나가지 않습니다.

## 구조

하나의 Rust 엔진이 git 기록을 읽습니다. 내 컴퓨터의 CLI에서도, 사이트를 위한 Builder에서도. 사이트(Node 위의 TanStack Start)는 모든 페이지를 서버에서 그리고 git을 실행하지 않습니다. 엔진 서비스(Rust)는 Build마다 쓰이는 pack으로 사이트의 질문에 답합니다. Builder는 저장소를 클론하고 `commitscape build`를 실행합니다. 데이터는 Postgres와 S3 호환 버킷에 둡니다.

![누가 누구와 이야기하는지: 사이트, 엔진 서비스, Builder, Postgres, 버킷, GitHub](../diagrams/system.svg)

영어 README에 구조와 개발 방법이 자세히 나와 있습니다.

- [도메인 용어](../../CONTEXT.md)
- [아키텍처 결정](../adr)
- [직접 호스팅](../../DEPLOY.md)

## 개발

필요한 것: Rust(stable), Node.js 24, pnpm 12, Docker.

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

사이트는 [http://localhost:3100](http://localhost:3100), 엔진 서비스는 4100 포트에서 실행됩니다. Turborepo가 모든 작업을 실행하고, 각 앱은 Vite+로 빌드하고 테스트합니다. CI는 pull request마다 모든 검사를 실행하고, Renovate가 의존성을 최신으로 유지합니다. 커밋과 pull request 제목은 [Conventional Commits](https://www.conventionalcommits.org/)를 따르고, release-please가 이를 바탕으로 버전, 변경 기록, 릴리스를 만듭니다.

## 라이선스

commitscape는 오픈 소스 소프트웨어이며, [MIT 라이선스](../../LICENSE-MIT) 또는 [Apache 라이선스 2.0](../../LICENSE-APACHE) 중 원하는 것을 따릅니다. Copyright 2026 Dev Talan.

[Pixelact Studio](https://pixelactstudio.com)의 오픈 소스 프로젝트입니다.
