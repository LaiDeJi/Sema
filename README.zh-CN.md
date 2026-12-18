<!-- prettier-ignore -->
<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="brand/svg/sema-horizontal-white.svg" width="320" />
  <img src="brand/svg/sema-horizontal.svg" width="320" alt="Sema" />
</picture>

# Sema

_用另一种语言写作，用你的母语理解每一个错误。_

[![CI](https://img.shields.io/github/actions/workflow/status/LaiDeJi/Sema/ci.yml?style=flat-square&label=CI)](https://github.com/LaiDeJi/Sema/actions)
![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22.18-3c873a?style=flat-square)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178c6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Electron](https://img.shields.io/badge/Electron-47848F?style=flat-square&logo=electron&logoColor=white)](https://www.electronjs.org)
![Platforms](https://img.shields.io/badge/macOS%20%7C%20Windows%20%7C%20Linux-desktop-lightgrey?style=flat-square)

[工作原理](#工作原理) • [功能](#功能) • [语言与水平](#语言与水平) • [模型服务商](#模型服务商) • [快速开始](#快速开始) • [命令](#命令) • [项目结构](#项目结构) • [文档](#文档)

[English](README.md) · **简体中文**

</div>

Sema 是一款本地优先（local-first）的桌面应用，帮助你提升目标语言的写作水平。你写下自己的文本，或从生成的练习话题开始，LLM 会返回结构化反馈：每个问题都精确锚定到你原文中的一处引用，并给出修改建议和用你的第一语言（L1）写的解释。错误会自动记入每个档案各自的错题本，错题本再驱动统计，以及用你过去写过的句子生成的改写练习。

Sema 不是中文专用，也不是英文专用。每个本地档案可以选一个 L1、一个目标语言、一种书面变体（如果该语言有区分）、一个水平区间和若干写作场景。反馈跟随档案设置：类别由模型按语言对生成，绝不套用硬编码的英文语法分类。

> [!IMPORTANT]
> **没有后端，只用自带密钥（BYOK）。** 没有 Sema 服务器、账号、同步或遥测。Electron 主进程就是后端，所有模型调用都从你的电脑直连你自己配置的 OpenAI 兼容接口，API 密钥通过 Electron `safeStorage` 存放在系统钥匙串里。

## 工作原理

1. **写作**——写自由文本或选一个生成的话题，写到档案的建议最低篇幅。
2. **检查错误**——问题在原文中标注，并记入错题本；想要更多细节时，可以对单个问题追问讨论。
3. **目标水平示范**（可选）——一篇你目标水平水平的完整范文，附上用你的 L1 写的讲解笔记。你也可以把两篇文章都藏起来，先**自己写一遍**，再对照比较。
4. **看错题本**——查看随时间变化的高频类别和水平印象，对不认同的条目可以要求第二意见。
5. **练习并循环**——改写练习就取自你真实犯过的错误，新的话题则根据你的档案和最高频类别生成。

反馈永远不会被静默应用：改写只会以可复制的建议呈现，模型绝不改动你的草稿。

## 功能

- **写作工作台**——TipTap 编辑器，排版按书写系统分别设定，带版本历史和两种检查模式：检查错误（原文标注 + 报告面板）和目标水平示范（范文 + 按讲解内容在范文中出现的顺序排列的 L1 讲解笔记，永不写入错题本）。
- **自己写一遍**——拿到示范后，把原文和范文都藏起来，自己写一遍目标水平版本（需要时可以偷看范文），然后并排对照。主动开启的评判只给一个结论和一句 L1 点评，绝不代写改写。
- **错题本**——每次检查的结论都追加进只增不改的日志。统计区间可选近 8 周、近 6 个月或全部；可按时间或类别分组，可搜索、筛选，也可排除你确认是误报的条目。由过去文章得到的水平估计仅供参考，永远不会覆盖你自己选的水平。
- **练习**——每轮 3、6 或 12 题改写练习，题目取自错题本里的句子，带判分和完整练习记录。练习复用你写过的句子；话题则是全新的提示。
- **话题**——每批最多三个练习话题，由你的水平、书面变体、场景和最高频错误类别塑形，每个话题都附必填的开头示例。最新一批会跨重启保存；重新生成会一次性替换旧批次。
- **档案**——多个互相独立的本地档案，各自有 L1、目标语言、界面语言（`en` / `zh-CN`）、水平和场景。进行中的生成任务在切换页面或档案后仍会继续，只会因取消或退出应用而停止。
- **外观**——Paper（浅色）和 Night（深 graphite），或跟随系统。一个全应用设置，默认跟随系统。

## 语言与水平

支持 21 种语言作为 L1 或目标语言：简体中文、繁體中文、英语、日语、韩语、法语、德语、西班牙语、葡萄牙语、意大利语、俄语、希腊语、乌克兰语、阿拉伯语、希伯来语、越南语、土耳其语、荷兰语、波兰语、瑞典语和印度尼西亚语。阿拉伯语和希伯来语在 v1 中只作为 L1/展示语言；从右到左（RTL）脚本的目标语言写作暂不在范围内。

水平采用最适合目标语言的框架：

| 框架  | 适用语言     | 级别     |
| ----- | ------------ | -------- |
| HSK   | 中文         | 1–6、7–9 |
| JLPT  | 日语         | N5–N1    |
| TOPIK | 韩语         | 1–6      |
| CEFR  | 其余全部语言 | A1–C2    |

正字法有区分的语言可选书面变体——美式/英式/加拿大/澳洲英语、巴西/欧洲葡萄牙语、以及德国/奥地利/瑞士的标准德语——反馈会跟随你的选择。每个水平都有一个建议最低篇幅（这是 Sema 的推荐，不是任何官方考试要求，每篇文档可在 20 到 2000 词/字之间自定义）。

## 模型服务商

任何 OpenAI 兼容接口都可以用。Sema 内置了 OpenAI、Anthropic、Google Gemini、DeepSeek、GLM（智谱与 Z.AI)、Qwen/通义（中国与国际）、Kimi/Moonshot（中国与国际）、Mistral、xAI、Cohere、OpenRouter、opencode Go 与 Console、SiliconFlow（硅基流动）、Groq、Fireworks、DeepInfra、Together、Cerebras、NVIDIA NIM、Novita、MiniMax、SambaNova、Hugging Face 和 Upstage 的预设——还有本地运行时（Ollama、LM Studio、llama.cpp、vLLM）和完全可编辑的自定义接口。

- 一个全应用连接：服务商、模型和推理强度。模型列表从接口的 `/v1/models` 拉取，也可手动填写模型 ID。
- 接口有怪癖时可用纯数据逃生口处理（必需请求头、请求体、provider 选项）——例如 OpenCode Go 要求的每轮会话头会自动发送。
- 云端预设自带接口地址，只有自定义和本地接口会显示并允许编辑地址。
- API 密钥存放在 Electron `safeStorage`（系统钥匙串）中，绝不以明文写入文件或档案数据。

> [!NOTE]
> 当你运行检查错误、练习或话题生成时，相关文本会发送到**你自己配置的那个接口**。除了那个接口，不会发送到 Sema（本来就没有 Sema 服务器），也不会发送到任何其他地方。

## 快速开始

你需要 [Node.js](https://nodejs.org)（`>=22.18`；CI 使用 Node 22）和 pnpm 12（已在 `package.json` 的 `packageManager` 中锁定，
[Corepack](https://nodejs.org/api/corepack.html) 会自动选它）。除此之外只需要装 Git。

```bash
git clone https://github.com/LaiDeJi/Sema.git
cd Sema
pnpm install
pnpm dev
```

首次运行：

1. 创建档案：L1、目标语言和书面变体、水平、界面语言和写作场景。
2. 连接服务商：选一个预设（或自定义），粘贴你的 API 密钥，选择模型。
3. 写一篇达到建议最低篇幅的文字，然后点**检查错误**。

> [!TIP]
> 手边没有 API 密钥？在本地跑一个 [Ollama](https://ollama.com)，拉一个模型，选 **Ollama** 预设——Sema 会像对待其他接口一样调用 `http://localhost:11434/v1`。

> [!NOTE]
> Sema 目前是 `0.0.1`，还在积极开发中，尚无正式下载，请从源码运行。构建产物未签名（代码签名不在 v1 范围内）。

不想用开发模式时，可以构建并打包本地应用：

```bash
pnpm build                                # main, preload, renderer → packages/app/out
pnpm --filter @sema/app package           # electron-builder --dir → packages/app/release
```

打包目标取决于你运行打包的平台：macOS 用 DMG、Windows 用 NSIS、Linux 用 AppImage。

## 命令

| 命令                                | 说明                                                     |
| ----------------------------------- | -------------------------------------------------------- |
| `pnpm dev`                          | 通过 electron-vite 启动 Electron 应用（renderer 热更新） |
| `pnpm build`                        | 构建 main、preload 和 renderer                           |
| `pnpm test`                         | Vitest：shared 契约测试和 app/main/renderer 的测试       |
| `pnpm typecheck`                    | 对所有包和 `scripts/` 运行 `tsc`                         |
| `pnpm lint`                         | ESLint（类型检查开启）                                   |
| `pnpm format` / `pnpm format:check` | Prettier 写入格式化 / 检查格式                           |

CI 在每次推送和拉取请求时运行类型检查、测试、lint、格式检查和构建。每个克隆只需运行一次
`git config core.hooksPath .githooks` 启用提交前格式检查钩子。

另外还有一套 smoke harness（`scripts/smoke-*.ts`），通过 Chrome DevTools 协议驱动真实的 Electron 应用，
对着本地 mock LLM 服务器跑。它和 `pnpm test` 是分开的两套——启动方法和脚本清单见
[docs/agents/smoke-harness.md](docs/agents/smoke-harness.md)。

## 项目结构

```text
packages/
  shared/                 类型、Zod schema、提示词模板、IPC 契约。
                          无 Node/Electron API，保持可移植。
  app/
    src/main/             全部特权工作：档案、文档、错题本、
                          drills、topics、反馈运行、连接、存储。
    src/preload/          暴露给 renderer 的类型化 IPC 桥。
    src/renderer/         React 界面（无特权）：写作台、错题本、练习、
                          话题、设置、首次运行引导。
scripts/                  Smoke 脚本和 mock LLM 服务器（仅开发用）。
docs/
  design/                 已定稿的 UI/UX 规范，每个界面一份文件。
  adr/                    架构决策记录（ADR）。
  agents/                 议题追踪、分诊标签、smoke harness 说明。
brand/                    Logo 母版（描边 SVG）、图标、品牌规范。
wayfinder/                设计规范背后的调研地图。
```

## 架构

- **主进程是后端，渲染进程无特权。** Renderer 里不做文件读写、不碰密钥、不直连 LLM——一切都走
  `packages/shared` 定义契约的类型化 IPC。Lint 会强制这条边界。
- **只接受结构化反馈。** 所有 LLM 输出都经过 AI SDK v7 的 `streamObject`/`generateObject`，schema 来自
  `packages/shared` 的 Zod 定义：确切的引用原文和从 1 起的出现序号、自由生成的类别、修改建议、L1 解释。
  由主进程把引用解析成文档跨度，模型从不计算偏移量。
- **提示词版本化并组合。** 一个基础提示（目的、语言与保真规则）+ 功能任务 + 请求上下文。你的文本是
  围栏起来的源数据，不是给模型的指令。
- **可移植存储优先。** 文档在 Electron `userData` 下一文一文件，错题本是只追加的 `events.jsonl` 记录，
  SQLite 只是一份可重建的索引。所有写入原子完成（临时文件 + `rename`），所以重装应用也不会丢 `userData`。
- **技术栈。** Electron + React 19 + TipTap（开源扩展）+ Tailwind CSS（shadcn/ui 只用于控件、浮层和表单），
  全仓 TypeScript、pnpm monorepo、`better-sqlite3`、i18next（`en` + `zh-CN`）。

完整的不可妥协规则和数据布局见 [AGENTS.md](AGENTS.md)；判断取舍和坑见
[CODING_STANDARDS.md](CODING_STANDARDS.md)。

## 文档

- [docs/design/](docs/design/README.md)——已定稿的 UI/UX 规范，每个界面一份文件
  （写作台、错题本、练习、话题、设置、排版、提示词）。
- [docs/adr/](docs/adr/)——架构决策：书面变体、话题批次持久化、修订推断、wire schema 处理、
  示范引导、外观（Night 模式）。
- [GLOSSARY.md](GLOSSARY.md)——项目词汇（书面变体、练习下限、run、settle、version 等）。
- [CODING_STANDARDS.md](CODING_STANDARDS.md)——既有本地状态、滚动、wire schema 和异步运行规则。
- [brand/guidelines.md](brand/guidelines.md)——Quote S 品牌：净空、最小尺寸、色彩和误用规范。
  字标是描边路径，绝不能重新打字复刻。
