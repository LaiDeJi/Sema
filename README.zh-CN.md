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

[工作原理](#工作原理) • [功能](#功能) • [截图](#截图) • [语言与水平](#语言与水平) • [模型服务商](#模型服务商) • [快速开始](#快速开始) • [命令](#命令) • [项目结构](#项目结构) • [架构](#架构) • [你的数据](#你的数据) • [文档](#文档)

[English](README.md) · **简体中文**

</div>

Sema 是一款本地优先（local-first）的桌面应用，帮助你在练习语言中提升写作。你写下自己的文本，
或从生成的选题开始，LLM 会返回结构化反馈：每个问题都精确锚定到你原文中的一处引用，并给出修改建议和用你的第一语言（L1）写的解释。错误会自动记入每个档案各自的错题本，错题本再驱动统计，以及用你过去写过的句子生成的改写练习。你的文档、错题本、专项练习、选题和连接都以可移植文件保存在这台电脑上。

Sema 不是中文专用，也不是英文专用。每个本地档案可以选一个 L1、一个练习语言、一种书面变体（如果该语言有区分）、一个目标水平和若干练习题材。反馈跟随档案设置：类别由模型按语言对生成，绝不套用硬编码的英文语法分类。

> [!IMPORTANT]
> **没有后端，只用自带密钥（BYOK）。** 没有 Sema 服务器、账号、同步或遥测。Electron 主进程就是后端，所有模型调用都从你的电脑直连你自己配置的 OpenAI 兼容接口，API 密钥通过 Electron `safeStorage` 存放在系统钥匙串里。

## 工作原理

1. **写作**——写自由文本或选一个生成的选题，写到档案的建议最低篇幅。
2. **检查错误**——问题在原文中标注，并记入错题本；想要更多细节时，可以对单个问题追问讨论。
3. **目标水平示范**（可选）——一篇你目标水平的完整范文，附上用你的 L1 写的教学提示。你也可以把两篇文本都藏起来，先**自己写一遍**，再对照比较。
4. **看错题本**——查看随时间变化的高频类别、目标水平与最近首次估算的对照（证据足够强时才建议提高一档），对不认同的条目可以要求第二意见。
5. **专项练习并循环**——改写练习就取自你真实犯过的错误，新的选题则根据你的档案和最高频类别生成。

反馈永远不会被静默应用：改写只会以可复制的建议呈现，模型绝不改动你的草稿。

## 功能

- **写作**——TipTap 编辑器，排版按书写系统分别设定，带版本历史。**检查错误**在原文中标注问题并打开批改报告面板；每条问题都有只能复制的建议改法、L1 解释，以及保存在该版本上的追问讨论。**目标水平示范**给出完整范文和按范文出现顺序排列的 L1 教学提示，永不写入错题本。
- **写作记录**——这个档案里每一篇保存过的文章，最近修改的排在最前，显示类型、字数和最后修改日期；点击一行回到写作。从未写过的空白草稿不会出现在列表里，写过后或批改后才会出现。
- **自己写一遍**——拿到目标水平示范后，把原文和范文都藏起来，自己写一遍目标水平版本（需要时可以偷看范文），然后并排对照。主动开启的点评只给一个结论和一句 L1 点评，绝不代写改写。你的版本和点评只保存在当前会话：不会成为文档版本、改动草稿，也不会写进错题本。
- **错题本**——每次检查错误得出结论都追加进只增不改的错题本日志。统计区间可选近 8 周、近 6 个月或全部；可按时间或类别分组，可搜索、筛选，也可排除你确认是误报的条目，并可要求第二意见。水平频段显示目标水平（目标水平：B1）与近 90 天内最近 6 篇的首次估算；只有至少 5 篇高于目标水平、且这 6 篇跨度至少 14 天时，才会建议把目标水平提高一档。提高须由你主动操作，可以撤销；点“先不改”后，要再积累 5 篇首次估算，建议才会重新出现。低于或等于目标水平的估算仍可见作证据，但不会触发建议；估算永远不会自动改变目标水平。
- **专项练习**——每轮 3、6 或 12 题改写练习，题目取自错题本里的句子，带判分和完整练习记录。专项练习复用你写过的句子；选题则是全新的题目。
- **选题**——每批最多三个练习题目，由你的目标水平、书面变体、练习题材和最高频错误类别塑形，每个题目都附必填的开头示例。最新一批会跨重启保存；重新生成会一次性替换旧批次。
- **档案**——多个互相独立的本地档案，各自有 L1、练习语言和书面变体、界面语言（`en` / `zh-CN`）、目标水平和练习题材。进行中的生成任务在切换页面或档案后仍会继续，只会因取消或退出应用而停止。
- **外观**——Paper（浅色）和 Night（深 graphite），或跟随系统。一个全应用设置，默认跟随系统。

## 截图

以下截图来自真实 Electron 应用，使用隔离的本地档案与本地 mock OpenAI 兼容接口；英文界面截图见
[README.md](README.md#screenshots)。

| Paper（浅色）                                                                                                                | Night（夜间）                                                                                                              |
| ---------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| **检查错误**<br>![检查错误（Paper）：原文问题标注与批改报告面板](docs/screenshots/zh-CN/correctness-paper.png)               | **检查错误**<br>![检查错误（Night）：深色主题下的原文标注与批改报告](docs/screenshots/zh-CN/correctness-night.png)         |
| **目标水平示范**<br>![目标水平示范（Paper）：原文与范文双栏对照及 L1 教学提示](docs/screenshots/zh-CN/improvement-paper.png) | **目标水平示范**<br>![目标水平示范（Night）：深色主题下的双栏对照与教学提示](docs/screenshots/zh-CN/improvement-night.png) |
| **自己写一遍**<br>![自己写一遍（Paper）：仅本次会话的版本与范文并排对照](docs/screenshots/zh-CN/own-version-paper.png)       | **自己写一遍**<br>![自己写一遍（Night）：深色主题下并排对照的自己版本与范文](docs/screenshots/zh-CN/own-version-night.png) |

## 语言与水平

21 种语言可作为 L1，19 种可作为练习语言：简体中文、繁體中文、英语、日语、韩语、法语、德语、西班牙语、葡萄牙语、意大利语、俄语、希腊语、乌克兰语、阿拉伯语、希伯来语、越南语、土耳其语、荷兰语、波兰语、瑞典语和印度尼西亚语。阿拉伯语和希伯来语在 v1 中只作为 L1/展示语言（不提供 RTL 练习语言写作）：它们出现在 L1 选择器与原文展示中，不能选作练习语言。

水平采用最适合练习语言的框架：

| 框架  | 适用语言     | 级别     |
| ----- | ------------ | -------- |
| HSK   | 中文         | 1–6、7–9 |
| JLPT  | 日语         | N5–N1    |
| TOPIK | 韩语         | 1–6      |
| CEFR  | 其余全部语言 | A1–C2    |

档案所选的唯一水平就是目标水平——你希望写到的水平。批改、范文、选题和专项练习都按它来；过去文章的估算永远不会自动改变它。

正字法有区分的语言可选书面变体——美式/英式/加拿大/澳洲英语、巴西/欧洲葡萄牙语、以及德国/奥地利/瑞士的标准德语——反馈和生成的选题都会跟随你的选择。每个目标水平都有一个建议最低篇幅（这是 Sema 的推荐，不是任何官方考试要求，每篇文档可在 20 到 2000 词/字之间自定义）。

## 模型服务商

任何 OpenAI 兼容接口都可以用。Sema 内置了 OpenAI、Anthropic、Google Gemini、DeepSeek、GLM（智谱与 Z.AI）、Qwen/通义（中国与国际）、Kimi/Moonshot（中国与国际）、Mistral、xAI、Cohere、OpenRouter、opencode Go 与 Console、SiliconFlow（硅基流动）、Groq、Fireworks、DeepInfra、Together、Cerebras、NVIDIA NIM、Novita、MiniMax、SambaNova、Hugging Face 和 Upstage 的预设——还有本地运行时（Ollama、LM Studio、llama.cpp、vLLM）和完全可编辑的自定义接口。

- 一个全应用连接：服务商、模型和推理强度。模型列表从接口的 `/v1/models` 拉取，也可手动填写模型 ID。
- 推理强度先从 `/models` 探测得到的接口声明值解析，其次使用发布时由 `scripts/sync-model-efforts.ts` 生成的内置 models.dev 快照，最后回退到通用的 low/medium/high。该快照从不在运行时拉取；接口声明的值会保存在连接的模型目录中；快照冲突时宁可回退也不猜测（ADR-0009）。
- 接口有怪癖时可用纯数据逃生口处理（必需请求头、请求体、provider 选项），再用 `quirks` 选择器处理 `response_format`——例如 OpenCode Go 要求的每轮会话头会自动发送。
- 云端预设自带接口地址，只有自定义和本地接口会显示并允许编辑地址。
- API 密钥存放在 Electron `safeStorage`（系统钥匙串）中，绝不以明文写入文件或档案数据。

> [!NOTE]
> 当你运行检查错误、专项练习或选题时，相关文本会发送到**你自己配置的那个接口**。除了那个接口，不会发送到 Sema（本来就没有 Sema 服务器），也不会发送到任何其他地方。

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

1. 创建档案：L1、练习语言和书面变体、目标水平、界面语言和练习题材。
2. 连接服务商：选一个预设（或自定义），粘贴你的 API 密钥，选择模型。
3. 写一篇达到建议最低篇幅的文字，然后点**检查错误**。

> [!TIP]
> 手边没有 API 密钥？在本地跑一个 [Ollama](https://ollama.com)，拉一个模型，选 **Ollama** 预设——Sema 会像对待其他接口一样调用 `http://localhost:11434/v1`。

> [!NOTE]
> Sema 目前是 `0.0.1`，还在积极开发中，尚无正式下载，请从源码运行。构建产物未签名（代码签名不在 v1 范围内）。

要构建并打包本地应用，请使用[命令](#命令)里的打包命令。

## 命令

| 命令                                | 说明                                                                      |
| ----------------------------------- | ------------------------------------------------------------------------- |
| `pnpm dev`                          | 通过 electron-vite 启动 Electron 应用（renderer 热更新）                  |
| `pnpm build`                        | 构建 main、preload 和 renderer → `packages/app/out`                       |
| `pnpm --filter @sema/app package`   | 通过 electron-builder `--dir` 构建并打包本地应用 → `packages/app/release` |
| `pnpm test`                         | Vitest：shared 契约测试和 app/main/renderer 的测试                        |
| `pnpm typecheck`                    | 对所有包和 `scripts/` 运行 `tsc`                                          |
| `pnpm lint`                         | ESLint（类型检查开启）                                                    |
| `pnpm lint:fix`                     | ESLint 自动修复（`--fix`）                                                |
| `pnpm format` / `pnpm format:check` | Prettier 写入格式化 / 检查格式                                            |

打包目标取决于你运行打包的平台：macOS 用 DMG、Windows 用 NSIS、Linux 用 AppImage。

CI 在每次推送和拉取请求时运行类型检查、测试、lint、格式检查和构建。每个克隆只需运行一次
`git config core.hooksPath .githooks` 启用提交前格式检查钩子。

另外还有一套 smoke harness（`scripts/smoke-*.ts`），通过 Chrome DevTools 协议驱动真实的 Electron 应用，
对着本地 mock LLM 服务器跑。它和 `pnpm test` 是分开的两套——启动方法和脚本清单见
[docs/agents/smoke-harness.md](docs/agents/smoke-harness.md)。

## 项目结构

```text
packages/
  shared/                 类型、Zod schema、提示词构建器、模型推理强度快照、
                          和 IPC 契约。无 Node/Electron API，保持可移植。
  app/
    src/main/             全部特权工作：档案、文档、错题本、专项练习、选题、
                          批改、追问、自己写一遍点评、运行、连接、日志、存储。
    src/preload/          暴露给 renderer 的类型化 IPC 桥。
    src/renderer/         React 界面（无特权）：写作、写作记录、错题本、
                          专项练习、选题、设置、首次运行引导。
scripts/                  Smoke 脚本、mock LLM 服务器，以及 release 时的
                          模型推理强度快照生成器（仅开发用）。
docs/
  design/                 已定稿的 UI/UX 规范，每个界面一份文件。
  adr/                    架构决策记录（ADR）。
  research/               背景调研笔记（接口预设、写作应用、篇幅要求）。
  screenshots/            README 使用的应用截图（英文与简体中文）。
  agents/                 议题追踪、分诊标签、领域文档、smoke harness 说明。
brand/                    Logo 母版（描边 SVG）、图标、品牌规范。
wayfinder/                设计规范背后的调研地图。
```

## 架构

- **主进程是后端，渲染进程无特权。** Renderer 里不做文件读写、不碰密钥、不直连 LLM——一切都走
  `packages/shared` 定义契约的类型化 IPC。ESLint 会强制这条边界。
- **外壳不提供浏览器命令。** 主进程安装精简的应用菜单（macOS 的应用与窗口角色，加上每个平台都有的编辑与剪贴板角色；没有 View 菜单，非 macOS 上隐藏菜单栏），并在所有环境中拦截重新加载、开发者工具、缩放、全屏和打印快捷键。新窗口请求一律拒绝，离开已加载应用文档的导航会被阻止，Windows/Linux 的浏览器应用命令会被忽略——只保留标准的编辑命令。
- **统一的结构化输出通道。** 所有模型调用都经过 `createObjectStream`
  （`packages/app/src/main/llm/provider.ts`），基于 AI SDK v7 的 `@ai-sdk/openai-compatible`，
  `maxRetries: 0`。它用 `wireSchemaOf`（`packages/app/src/main/llm/wire-schema.ts`）转换每个 Zod
  schema，从 wire schema 中去掉字符串 `maxLength`，防止接口把长度上限当作中途截断生成的限制
  （ADR-0006）；长度上限只留在应用侧的 Zod 校验。主进程重新校验最终对象，并把“原文引用 + 从 1 起的出现序号”解析成文档跨度——模型从不计算偏移量。检查错误、修订检查、追问回答、第二意见、选题、专项练习、目标水平示范和自己写一遍的点评都走这条通道。适配器按配置指纹缓存，API 密钥以 run 开始时的密钥函数传入。
- **提示词版本化并组合。** 一个基础提示（目的、语言与保真规则）+ 功能任务 + 请求上下文。你的文本是
  围栏起来的源数据，不是给模型的指令。
- **每次 run 都在不可变 snapshot 上只 settle 一次。** 每个用户发起的模型调用都是应用生命周期内的 run，围绕不可变 snapshot 运行；它只 settle 一次（内容、空结果或取消），在切换页面和档案后仍会继续，只会因取消或退出应用而停止。
- **可移植文件是唯一事实来源。** Electron `userData` 下每篇文档、每轮专项练习各一个 JSON 文件，
  每个档案一份持久化的 `topics/last-batch.json`，错题本是只追加的 `journal/events.jsonl` 记录。
  任何派生状态都从这些文件重建——没有数据库。所有写入原子完成（临时文件 + `rename`），
  所以重装应用也不会丢 `userData`。
- **技术栈。** Electron + React 19 + TipTap（开源扩展）+ Tailwind CSS（shadcn/ui 只用于控件、浮层和表单），
  全仓 TypeScript、pnpm monorepo、i18next（`en` + `zh-CN`）。

完整的不可妥协规则和数据布局见 [AGENTS.md](AGENTS.md)；判断取舍和坑见
[CODING_STANDARDS.md](CODING_STANDARDS.md)。

## 你的数据

Sema 保存的所有内容都在 Electron 的 `userData` 目录下——没有数据库，也没有 Sema 服务器。

- `profiles/<id>/settings.json`、`profiles/<id>/documents/*.json`、`profiles/<id>/drills/*.json`、
  `profiles/<id>/topics/last-batch.json`，以及只追加的 `profiles/<id>/journal/events.jsonl`。
- `profiles.json`（当前档案、档案顺序、全应用外观）和 `connections.json`（模型连接，不含密钥）。
- `connection-secrets.json`：API 密钥由 Electron `safeStorage`（系统钥匙串）加密，按来源作用域凭据 ID
  存放——绝不是明文、档案数据或日志。
- `logs/llm-calls.jsonl` 和 `logs/llm-errors.jsonl`：只含元数据的调用日志，分别按 5 MB × 3 和 2 MB × 2
  轮转，绝不包含提示词、正文或密钥。

所有写入都是原子的（临时文件 + `rename`）。重装应用会保留 `userData`，所以你的档案、文档、错题本、
专项练习、选题、连接和日志都会保留下来。

## 文档

- [docs/design/](docs/design/README.md)——已定稿的 UI/UX 规范，每个界面一份文件
  （外壳、首次运行、调用状态、写作工作区、提示词、新建文档面板、错题本、专项练习、选题、设置、排版）。
- [docs/adr/](docs/adr/)——九份架构决策记录：
  - [0001——书面变体](docs/adr/0001-written-varieties.md)：英语、葡萄牙语和德语的正字法变体是档案设置，
    不是语言行；提示词会带上所选变体。
  - [0002——持久化最新选题批次](docs/adr/0002-durable-latest-topic-batch.md)：打开选题不调用模型；
    每个档案只持久保存一批最多三个可见题目，没有归档。
  - [0003——修订推断与工作区操作](docs/adr/0003-revision-inference-and-workspace-actions.md)：只有当确切引用
    已从正文消失时才推断问题已解决；可见工作区拥有主操作；目标水平示范要么完整要么不保存。
  - [0004——操作放在工作区里](docs/adr/0004-workspace-actions-live-in-the-workspace.md)：检查与重新生成操作位于
    写作、检查错误和目标水平示范各自的工作区内；文档栏只保留文档身份、版本、工作区切换和更多菜单。
  - [0005——目标水平示范引导与自己写一遍点评](docs/adr/0005-improvement-guidance-and-shadow-judgment.md)：可选的再改原因
    不超过 200 字并受保真规则约束；主动开启的点评只返回一个结论和一句 L1 点评，绝不改写。
  - [0006——wire schema 去掉字符串 maxLength](docs/adr/0006-wire-schemas-strip-string-max-length.md)：`createObjectStream`
    从 wire schema 中删除字符串 `maxLength`，防止接口按字段上限中途截断；校验留在应用侧。
  - [0007——重新生成是单向的](docs/adr/0007-regenerate-is-one-way.md)：移除“上一批”撤销；整批重新生成 settle 后
    直接替换可见批次，运行期间的取消是唯一退路。
  - [0008——外观：Night 模式](docs/adr/0008-appearance-night-mode.md)：全应用共用的系统 / 浅色（Paper）/ 夜间
    （深 graphite）选择保存在 `profiles.json`；主进程在首帧前绘制原生窗口外观。
  - [0009——模型推理强度解析](docs/adr/0009-model-effort-resolution.md)：先用 `/models` 探测返回值，其次用发布时
    打包的 models.dev 快照，最后回退到通用值；运行时从不拉取。
  - [0010——wire schema 严格完整](docs/adr/0010-wire-schemas-strict-complete-required.md)：每个 wire 对象的
    `required` 列出全部属性；可选模型字段可为 null（null 表示缺席），而不是省略。
- [GLOSSARY.md](GLOSSARY.md)——项目词汇（书面变体、练习下限、run、settle、version 等）。
- [CODING_STANDARDS.md](CODING_STANDARDS.md)——既有本地状态、滚动、wire schema 和异步运行规则。
- [brand/guidelines.md](brand/guidelines.md)——Quote S 品牌：净空、最小尺寸、色彩和误用规范。
  字标是描边路径，绝不能重新打字复刻。
