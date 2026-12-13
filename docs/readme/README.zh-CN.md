[English](../../README.md) · **简体中文** · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [Español](./README.es.md) · [Português](./README.pt-BR.md) · [Deutsch](./README.de.md) · [Français](./README.fr.md) · [हिन्दी](./README.hi.md)

<div align="center">
  <img src="../../.github/logo.svg" alt="commitscape" width="64" height="64" />
  <h1>commitscape</h1>
  <p>基于 git 历史的仓库分析：发生了什么，谁构建了它，代码哪里脆弱。</p>
</div>

<p align="center">
  <a href="https://github.com/pixelactstudio/commitscape/actions/workflows/ci.yml">
    <img src="https://github.com/pixelactstudio/commitscape/actions/workflows/ci.yml/badge.svg" alt="CI" />
  </a>
  <a href="https://github.com/pixelactstudio/commitscape/actions/workflows/docker.yml">
    <img src="https://github.com/pixelactstudio/commitscape/actions/workflows/docker.yml/badge.svg" alt="Docker" />
  </a>
  <a href="#许可证">
    <img src="https://img.shields.io/badge/license-MIT%20or%20Apache--2.0-blue" alt="MIT / Apache-2.0" />
  </a>
</p>

commitscape 读取仓库的完整历史，并生成一份 Report：随时间变化的活跃度、完成工作的人以及他们是否还在、每个文件夹归谁、变更与规模交汇的 Hotspots、总是一起变化的文件、Knowledge Islands、版本发布和依赖。每个数字都说明它统计的是什么，没有一个是猜测。它直接读取 git 自己的数据，几秒钟就能读完一个大型仓库的历史。

![commitscape 为自己绘制的 Report](../../.github/commitscape-card.svg)

有三种使用方式：

1. **在终端中。** 在任意 git 仓库中运行 `npx commitscape`，获得一个指向其 Report 的私密链接；或者只问一个问题：`commitscape risk`、`commitscape releases`、`commitscape deps`、`commitscape health`。
2. **在网站上。** 用 GitHub 登录，打开任意公开仓库；或者通过只读的 commitscape GitHub App 选择你自己的仓库，包括私有仓库。
3. **在 GitHub Actions 中。** 使用本仓库中的 [actions](../../actions)，为每个 pull request 写审查说明，为每个版本写发布说明，为有风险的依赖维护一个 issue，并为 README 生成 Cards。

项目处于早期开发阶段。CLI 和网站都已能端到端运行。

## 快速开始

```sh
npx commitscape
```

历史在你的机器上读取。只有在你同意后（回车即为同意）才会上传 Report，它用只有链接才持有的密钥加密，链接会在浏览器中打开。链接默认有效 4 小时；`--expires 12` 让它保留 12 小时，`--no-open` 只打印链接，`--yes` 不询问直接上传。`commitscape share --list` 列出本机创建的链接，`--delete <link>` 撤下其中一个。

## 安装

| 方式 | 命令 |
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
| 二进制文件 | 从[最新版本](https://github.com/pixelactstudio/commitscape/releases/latest)下载对应平台的压缩包 |

预编译二进制覆盖 x64 和 ARM 上的 Linux（glibc 或 musl）、Intel 和 Apple 芯片上的 macOS，以及 x64 上的 Windows。npm 包只安装你所在平台的二进制，安装时不运行任何东西，运行时也不需要 Node。

## 命令

| 命令 | 作用 |
|---|---|
| `commitscape [path]` | 与 `commitscape share` 相同 |
| `commitscape share [path]` | 指向此仓库 Report 的加密链接；`--list` 和 `--delete <link>` 用来管理它们 |
| `commitscape risk [path] --window 1y` | 代码哪里脆弱、谁能处理：摘要、Hotspots、一起变化的文件、所有者已离开的代码、Knowledge Islands |
| `commitscape releases [path]` | 某个标签系列和渠道的每个版本，包括范围、规模、参与者和发布节奏 |
| `commitscape release-notes [path] --tag v2.1.0` | 某个版本标签的发布说明，或在打标签前使用 `--tag HEAD`：按类型列出提交，并感谢参与者，欢迎首次贡献者 |
| `commitscape review --base main --head <branch>` | pull request 的审查说明：建议的审查者、涉及的 Hotspots，以及通常会一起变化却被遗漏的文件 |
| `commitscape deps [path] --flagged` | HEAD 处清单中的每个直接依赖：最新版本、其仓库的最后一次提交、Maintainers、Bus Factor，以及状态：retired、abandoned、one person、quiet、healthy 或 unknown |
| `commitscape health [path]` | 一个项目是否还活跃、是否依赖某一个人，可以给路径、GitHub URL 或 `owner/name` |
| `commitscape compare <repo> <repo> [<repo> <repo>]` | 并排比较 2 到 4 个仓库：状态、Maintainers、Bus Factor、发布、响应时间、代码年龄、谁在做事以及 24 个月的活跃度 |
| `commitscape org <folder>` | 一个文件夹、一个列表（`--repos owner/a,owner/b`）或一个 GitHub 组织或用户（`--owner <login>`）中每个仓库一行 |
| `commitscape codeowners [path] --out .github/CODEOWNERS` | 根据每个文件夹下的提交者生成 CODEOWNERS 文件；文件过期时 `--check` 以 1 退出 |
| `commitscape surviving [path] --person <id>` | 某个人的 Surviving Lines：blame 在 HEAD 处归给此人的代码行，跳过重新格式化 |
| `commitscape get <answer> [path]` | 网站给出的任何答案，以相同的 JSON 从本地仓库得出：`get /api/risk?rank=complexity`、`get releases`；`get list` 列出全部 |

每个命令都可以用 `--format table`、`json` 或 `markdown` 输出；`--json` 是 `--format json` 的简写。`compare` 和 `org` 还可以用 `--share` 生成链接。任何命令加 `--help` 都会列出全部选项。

## GitHub Actions

| Action | 作用 |
|---|---|
| [review](../../actions/review) | 在每个 pull request 上评论审查说明：审查者、Hotspots、遗漏的文件 |
| [release](../../actions/release) | 为每个已发布的版本添加发布说明 |
| [deps](../../actions/deps) | 维护一个 issue，列出已退役、已弃置或只由一人维护的依赖 |
| [card](../../actions/card) | 按计划把网站上的 Cards 保存在你的仓库中并保持最新 |

```yaml
- uses: pixelactstudio/commitscape/actions/review@v1
```

## 在网站上

- **任意公开的 GitHub 仓库。** 打开 `/gh/<owner>/<name>`。GitHub 的信息立即显示，读完历史后 Report 随之出现：大多数仓库只需几秒。
- **你自己的仓库。** 通过只读的 commitscape GitHub App 选择仓库。私有仓库的 Report 只对 GitHub 认可可以查看的人显示。
- **API 和 MCP。** 每个页面的答案都以 JSON 形式提供在 `/api` 下，`/mcp` 让 MCP 客户端查找仓库并读取其 Report。
- **对所有人开放。** Cards 和共享的 Report。其他页面都需要用 GitHub 登录。

## 隐私

- 在你的机器上，在你同意之前，commitscape 不会把仓库发送到任何地方。
- `share`（以及单独的 `commitscape`）上传用 AES-256-GCM 加密的 Report。密钥只在链接的 `#` 之后，浏览器从不发送这一部分，因此网站存储的是它无法读取的内容。其中从不包含电子邮件地址。
- 每次运行 `share`、`health` 或 `surviving` 都会发送一次匿名使用计数：命令、耗时、结果、版本和平台，附带一个随机 id。设置 `COMMITSCAPE_TELEMETRY=0` 或 `DO_NOT_TRACK=1` 即可关闭。
- 不检查更新，安装时不运行任何东西。在网站上，电子邮件地址不会离开 Builder。

## 如何构建

一个 Rust 引擎读取 git 历史，既在你机器上的 CLI 中，也在为网站工作的 Builder 中。网站（Node 上的 TanStack Start）在服务器端绘制每个页面，从不运行 git。引擎服务（Rust）根据每次 Build 写出的 pack 回答网站的问题。Builder 克隆仓库并运行 `commitscape build`。数据保存在 Postgres 和一个兼容 S3 的存储桶中。

![谁与谁通信：网站、引擎服务、Builder、Postgres、存储桶和 GitHub](../diagrams/system.svg)

英文 README 详细介绍了它的构建方式以及如何参与开发。

- [领域术语](../../CONTEXT.md)
- [架构决策](../adr)
- [自行部署](../../DEPLOY.md)

## 开发

要求：Rust（stable）、Node.js 24、pnpm 12 和 Docker。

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

网站运行在 [http://localhost:3100](http://localhost:3100)，引擎服务在 4100 端口。Turborepo 运行所有任务，每个应用都用 Vite+ 构建和测试。CI 在每个 pull request 上运行全部检查，Renovate 让依赖保持最新。提交和 pull request 标题遵循 [Conventional Commits](https://www.conventionalcommits.org/)；release-please 据此生成版本号、更新日志和发布。

## 许可证

commitscape 是开源软件，可任选 [MIT 许可证](../../LICENSE-MIT) 或 [Apache 2.0 许可证](../../LICENSE-APACHE)。Copyright 2026 Dev Talan。

[Pixelact Studio](https://pixelactstudio.com) 的开源项目。
