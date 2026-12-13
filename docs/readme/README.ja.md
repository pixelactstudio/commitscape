[English](../../README.md) · [简体中文](./README.zh-CN.md) · **日本語** · [한국어](./README.ko.md) · [Español](./README.es.md) · [Português](./README.pt-BR.md) · [Deutsch](./README.de.md) · [Français](./README.fr.md) · [हिन्दी](./README.hi.md)

<div align="center">
  <img src="../../.github/logo.svg" alt="commitscape" width="64" height="64" />
  <h1>commitscape</h1>
  <p>git の履歴からのリポジトリ分析：何が起きたか、誰が作ったか、コードのどこが脆いか。</p>
</div>

<p align="center">
  <a href="https://github.com/pixelactstudio/commitscape/actions/workflows/ci.yml">
    <img src="https://github.com/pixelactstudio/commitscape/actions/workflows/ci.yml/badge.svg" alt="CI" />
  </a>
  <a href="https://github.com/pixelactstudio/commitscape/actions/workflows/docker.yml">
    <img src="https://github.com/pixelactstudio/commitscape/actions/workflows/docker.yml/badge.svg" alt="Docker" />
  </a>
  <a href="#ライセンス">
    <img src="https://img.shields.io/badge/license-MIT%20or%20Apache--2.0-blue" alt="MIT / Apache-2.0" />
  </a>
</p>

commitscape はリポジトリの履歴をすべて読み、Report にまとめます。時間ごとのアクティビティ、作業をした人とその人がまだいるかどうか、各フォルダーの持ち主、変更と規模が重なる Hotspots、いつも一緒に変わるファイル、Knowledge Islands、リリース、依存関係。どの数値も何を数えたかを示し、推測はひとつもありません。git 自身のデータから読むので、大きなリポジトリの履歴も数秒で読み終えます。

![commitscape が描いた commitscape 自身の Report](../../.github/commitscape-card.svg)

使い方は 3 つあります。

1. **ターミナルで。** 任意の git リポジトリで `npx commitscape` を実行すると、その Report への非公開リンクが得られます。ひとつだけ質問することもできます：`commitscape risk`、`commitscape releases`、`commitscape deps`、`commitscape health`。
2. **サイトで。** GitHub でサインインし、任意の公開リポジトリを開きます。読み取り専用の commitscape GitHub App から、非公開のものも含めて自分のリポジトリを選ぶこともできます。
3. **GitHub Actions で。** このリポジトリの [actions](../../actions) で、すべての pull request にレビューのメモを、すべてのリリースにリリースノートを付け、危ない依存関係の issue を保ち、README 用の Cards を作れます。

プロジェクトは開発の初期段階です。CLI とサイトは端から端まで動きます。

## はじめに

```sh
npx commitscape
```

履歴はあなたのマシンで読まれます。Report はあなたが承認してから（Enter は承認）、リンクだけが持つ鍵で暗号化してアップロードされ、リンクがブラウザーで開きます。リンクは既定で 4 時間有効です。`--expires 12` で 12 時間、`--no-open` でリンクを表示するだけ、`--yes` で確認なしにアップロードします。`commitscape share --list` はこのマシンが作ったリンクを一覧し、`--delete <link>` でひとつ取り下げます。

## インストール

| 方法 | コマンド |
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
| バイナリー | [最新リリース](https://github.com/pixelactstudio/commitscape/releases/latest)からお使いのプラットフォーム用のアーカイブ |

ビルド済みバイナリーは、x64 と ARM の Linux（glibc または musl）、Intel と Apple シリコンの macOS、x64 の Windows に対応しています。npm パッケージはお使いのプラットフォームのバイナリーだけを入れ、インストール時に何も実行せず、動作に Node は不要です。

## コマンド

| コマンド | 内容 |
|---|---|
| `commitscape [path]` | `commitscape share` と同じ |
| `commitscape share [path]` | このリポジトリの Report への暗号化されたリンク。`--list` と `--delete <link>` で管理 |
| `commitscape risk [path] --window 1y` | コードのどこが脆く、誰が対処できるか：概要、Hotspots、一緒に変わるファイル、持ち主が去ったコード、Knowledge Islands |
| `commitscape releases [path]` | タグ系列とチャンネルごとの全リリース。範囲、規模、関わった人、リリースのリズム |
| `commitscape release-notes [path] --tag v2.1.0` | バージョンタグのリリースノート。タグを打つ前なら `--tag HEAD`。種類別のコミットと関わった人への感謝、初めての貢献者の歓迎 |
| `commitscape review --base main --head <branch>` | pull request のメモ：おすすめのレビュアー、触れている Hotspots、いつもは一緒に変わるのに含まれていないファイル |
| `commitscape deps [path] --flagged` | HEAD のマニフェストにある直接の依存関係ごとに、最新リリース、リポジトリの最終コミット、Maintainers、Bus Factor、状態（retired、abandoned、one person、quiet、healthy、unknown） |
| `commitscape health [path]` | プロジェクトが生きているか、一人に頼っていないか。パス、GitHub の URL、`owner/name` から |
| `commitscape compare <repo> <repo> [<repo> <repo>]` | 2〜4 個のリポジトリを並べて比較：状態、Maintainers、Bus Factor、リリース、応答時間、コードの年齢、誰が作業しているか、24 か月のアクティビティ |
| `commitscape org <folder>` | フォルダー、リスト（`--repos owner/a,owner/b`）、GitHub の組織またはユーザー（`--owner <login>`）のリポジトリを 1 行ずつ |
| `commitscape codeowners [path] --out .github/CODEOWNERS` | 各フォルダーのコミットを誰がしたかから CODEOWNERS ファイルを作成。古くなっていれば `--check` が 1 で終了 |
| `commitscape surviving [path] --person <id>` | ある人の Surviving Lines：HEAD で blame がその人に帰す行。再フォーマットは通り抜けます |
| `commitscape get <answer> [path]` | サイトが返すどの答えも、同じ JSON でローカルのリポジトリから：`get /api/risk?rank=complexity`、`get releases`。`get list` ですべて表示 |

どのコマンドも `--format table`、`json`、`markdown` で出力できます。`--json` は `--format json` の短縮形です。`compare` と `org` は `--share` でリンクも作れます。各コマンドの `--help` ですべてのオプションを表示します。

## GitHub Actions

| Action | 内容 |
|---|---|
| [review](../../actions/review) | すべての pull request にレビューのメモをコメント：レビュアー、Hotspots、抜けているファイル |
| [release](../../actions/release) | 公開されたすべてのリリースにリリースノートを追加 |
| [deps](../../actions/deps) | 引退した、放置された、または一人に頼っている依存関係を 1 つの issue にまとめて保つ |
| [card](../../actions/card) | サイトの Cards をリポジトリに置き、スケジュールで最新に保つ |

```yaml
- uses: pixelactstudio/commitscape/actions/review@v1
```

## サイトで

- **任意の公開 GitHub リポジトリ。** `/gh/<owner>/<name>` を開きます。GitHub の情報はすぐに表示され、履歴を読み終えると Report が続きます。ほとんどのリポジトリで数秒です。
- **自分のリポジトリ。** 読み取り専用の commitscape GitHub App からリポジトリを選びます。非公開リポジトリの Report は、GitHub が閲覧を認める人にだけ表示されます。
- **API と MCP。** すべての画面の答えが `/api` の下で JSON として得られ、`/mcp` では MCP クライアントがリポジトリを探して Report を読めます。
- **誰でも閲覧可能。** Cards と共有された Report。それ以外のページは GitHub でのサインインが必要です。

## プライバシー

- あなたのマシンでは、承認するまで commitscape はリポジトリをどこにも送りません。
- `share`（と引数なしの `commitscape`）は Report を AES-256-GCM で暗号化してアップロードします。鍵はリンクの `#` の後ろにだけあり、ブラウザーはそこを送らないので、サイトは自分では読めないものを保存します。メールアドレスは一切含まれません。
- `share`、`health`、`surviving` を実行するたびに、匿名の利用回数を 1 件送ります：コマンド、かかった時間、結果、バージョン、プラットフォームを、ランダムな ID で。`COMMITSCAPE_TELEMETRY=0` または `DO_NOT_TRACK=1` で止まります。
- 更新の確認はせず、インストール時に何も実行しません。サイトでは、メールアドレスが Builder の外に出ることはありません。

## しくみ

1 つの Rust エンジンが git の履歴を読みます。あなたのマシンの CLI でも、サイトのための Builder でも。サイト（Node 上の TanStack Start）はすべてのページをサーバーで描き、git を実行することはありません。エンジンサービス（Rust）は、Build ごとに書かれる pack からサイトの質問に答えます。Builder はリポジトリをクローンして `commitscape build` を実行します。データは Postgres と S3 互換のバケットに置かれます。

![誰が誰と話すか：サイト、エンジンサービス、Builder、Postgres、バケット、GitHub](../diagrams/system.svg)

英語の README に、しくみと開発の方法が詳しく書かれています。

- [ドメイン用語](../../CONTEXT.md)
- [アーキテクチャの決定](../adr)
- [セルフホスト](../../DEPLOY.md)

## 開発

必要なもの：Rust（stable）、Node.js 24、pnpm 12、Docker。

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

サイトは [http://localhost:3100](http://localhost:3100)、エンジンサービスはポート 4100 で動きます。Turborepo がすべてのタスクを実行し、各アプリは Vite+ でビルドとテストを行います。CI は pull request ごとにすべてのチェックを実行し、Renovate が依存関係を最新に保ちます。コミットと pull request のタイトルは [Conventional Commits](https://www.conventionalcommits.org/) に従い、release-please がそこからバージョン、変更履歴、リリースを作ります。

## ライセンス

commitscape はオープンソースソフトウェアで、[MIT License](../../LICENSE-MIT) または [Apache License 2.0](../../LICENSE-APACHE) のどちらかを選べます。Copyright 2026 Dev Talan。

[Pixelact Studio](https://pixelactstudio.com) のオープンソースプロジェクトです。
