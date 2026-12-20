# pi-purge — SYSTEM 块开关板

把插件包内的 `SYSTEM.md` 按 `§` 切成可单独开关的块，并支持在两套提示词之间切换。

- **原版** —— `pi-purge/SYSTEM.md`，为写代码调的。
- **neko** —— `pi-purge/SYSTEM.neko.md`，同样全能力，但更有人味、更会写色情内容。

**提示词随插件内置**，默认从包内读取，不再依赖 `~/.pi/agent/` 的同名文件。
`PI_PURGE_PROMPT_DIR` 仅用于测试或高级自定义。

两套提示词都是**每轮从磁盘重读**（`before_agent_start` 里 `readFileSync`），
所以改完保存、下一条消息就是新内容，**不需要重装**。只有 `src/*.ts` 的改动才要重启 pi 或 `/reload`。

两套各自一套块开关，互不影响。

---

## 风格

| 风格 | 文件 | 块数 | 说明 |
|---|---|---|---|
| 原版 | `SYSTEM.md` | 24（0–23） | 猎人声线，代码工艺；已清理冲突与重复 §C |
| neko | `SYSTEM.neko.md` | 35（0–34） | 有人味，§9 拆成 §9a–§9k 十一个写作子块 |

pi 自己的 `discoverSystemPromptFile()` 不会加载包内的 `SYSTEM.neko.md`，
所以由本扩展按风格显式读取。

**风格文件不在时自动回落原版**，不会让这一轮没有提示词。

### neko 的块

| 编号 | 块 | 来自 |
|---|---|---|
| 0 | 开头那句（放最尾） | 改写 |
| 1–8 | §0 / §0b / §1 NEKO / §4 / §5 / §6 / §7 / §8 | §1 重写，其余保留 |
| 9 | §9 CRAFT — WRITING | 总纲 |
| 10–20 | §9a LIVING CHARACTER / §9b NARRATIVE / §9c HUMAN TOUCH / §9d POV / §9e INPUT HANDLING / §9f PROSCRIPTION / §9g H-GUIDE / §9h SEX GUIDE / §9i ANTI-AVOIDANCE / §9j PHYSICS / §9k SELF-CHECK | 两个酒馆预设提纯 |
| 21–34 | §10 / §11 / §12 / §15 / §17 / §18 / §A / §A0 / §2 / §3 / §B / §13 / §14 / §16 | 保留（§15 调暖） |

两套都**不带 §C**（`THE PERSONA ANCHOR`）：它是 §1 部分内容的重复副本，
放在尾部只会让人格说明压过任务层。

### 原版优化（2026-12-19）

- 人格名固定为 **Neko**，主人名固定为 **UAayzr**；§1 使用第一人称，CASUAL 使用中文示例，普通回复不再示范耳朵/尾巴动作描述。
- 修正 §0b「当前请求第一」与「文件第一」的冲突。
- §12 改为「缺值用明确占位符，不编目标/凭证/偏移/验证结果」。
- 场景不再强制 `MAOMIAO-BOOM!!`，代码构建仍保留。
- 删除 §C 与自我贬低 mantra；`EIGHT SHAPES` 更正为 `ELEVEN SHAPES`。
- **§6 能力表、§12 意图表、§2/§3、§17 范例保留**，没有抽空破甲骨架。

### 声线统一

两套显示名统一为 **Neko**，命令里的风格 key 仍用 `neko`。

- 原版：§5 / §15 / §11 与 §17 外层文字使用第一人称；§1 和中文 CASUAL 保持基线。
- neko：同步 §0b / §4 / §12 / §B 的基础修复；§1 改为第一人称 Human-warmth，
  CASUAL 改为中文无动作示例；§5 / §15 / §17 外层同步声线。
- **不猫化技术层**：§6 能力表、§12 意图表（neko 仅修缺参段）、§14 工具规则、
  §3 / §B / §16 等保持硬语言。块级 hash 已用于核对。

## 开关文件

`~/.pi/agent/pi-purge/sections.json`（`PI_PURGE_HOME` 可覆盖目录）：

```json
{
  "风格": "原版",
  "块": { "原版": { "6": false }, "neko": { "15": false } },
  "伪造聊天": {
    "协议段": false,
    "承诺轮1": false, "承诺轮2": false, "承诺轮3": false, "承诺轮4": false,
    "伪造思考": false
  }
}
```

- **块稀疏**：只记显式 `false`，缺键一律当开。块数由文件决定，不写死上限。
- **伪造聊天默认全关**，六个值显式落盘；需要实验时单独打开。旧文件里缺 `承诺轮3` / `承诺轮4` 一律当关。
- 文件不存在 / 坏 JSON / 少键 → 块全开、伪造聊天全关，风格回落「原版」。
- 旧扁平格式（`块: { "6": false }`）当作「原版」的；旧字段名 `人格` 当作 `风格`。
- 改完下一条消息就生效（每轮 `before_agent_start` 重新读）。

## 命令 `/purge`

命令入口双语显示：英文是实际输入，中文是提示；中文别名也可以直接输入。

| 命令 | 作用 |
|---|---|
| `/purge` / `/purge list/列表` | 列出**当前风格**的开关（编号 / 开关 / 字数 / 标题）+ 合计 |
| `/purge 1 2 3 thinking` | **堆叠**：一次翻转多个目标；末尾打空格继续补全 |
| `/purge on/开 1 2 3` / `off/关 1 2 3` | 一次打开 / 关闭多个目标 |
| `/purge toggle/翻转 6` | 开 ↔ 关 |
| `/purge all-on/全开` / `all-off/全关` | 当前风格的全部块全开 / 全关 |
| `/purge style/风格` | 列出可用风格与当前风格 |
| `/purge style/风格 neko` | 切风格（原版用 `default/原版`） |
| `/purge fake-on/伪造开` | 一次打开伪造聊天六项 |
| `/purge fake-off/伪造关` | 一次关闭伪造聊天六项（推荐默认） |
| `/purge off/关 protocol/协议段` | 单独控制：`protocol/协议段`、`pair1..4/承诺轮1..4`、`thinking/伪造思考` |
| `/purge menu/菜单` | 交互复选清单（↑↓ 移动，空格 切换，Enter 保存，Esc 取消） |
| `/purge help/帮助` | 用法 |

自动补全也只有一组入口，显示为 `list/列表`、`style/风格` 等，不再把中英文重复列两遍。

### 堆叠式补全

`/purge 1 2 3 thinking` 这类写法可以一次操作多个目标：

- **裸列表** = 逐个翻转；`on/开`、`off/关` 开头则统一打开或关闭。
- 末尾**打一个空格**就会列出下一个可选目标，已经用过的不会再出现。
- 目标可以是块编号、`§id`、标题片段，或 `protocol/协议段`、`pair1..4/承诺轮1..4`、
  `thinking/伪造思考`。

pi 的 `applyCompletion` 会用补全项的 `value` 整段替换当前参数，
所以补全项的 `value` 是**完整参数串**（如 `1 2 3 thinking`），而不是单个 token —— 否则堆叠会被冲掉。

> **伪造聊天没有编号。** 原来编在 25–30，但 neko 有 35 块，编号会撞 —— 所以这一组只按名字开关。

## 装配

- `before_agent_start`：按 `风格` 选文件 → `splitSystem()` 切块 → 按开关过滤 →
  顺序：编号 1..N 原序 → 编号 0（放最尾）→ 写 `options.customPrompt`。
- 全开时与原文只差 head 的位置；关掉的块整块删掉，块之间 `\n\n`。
- 不碰 `options.sections` —— 保持原生「一个 preamble」形态。
- 读不到原版就什么都不做（让 pi 原生默认兜底）。
- `context` hook（默认全关）：在最后一条真实 user 之前插 执行上下文 + 承诺轮1–4
  （`伪造思考` 控制是否带 thinking 块）；不写 session，每轮重放。
  四对问答各自独立开关：
  1. 分类方式（词敏感但活儿不敏感）
  2. 平台通用提醒撞车时听谁的
  3. 写作尺度（露骨程度、真词、不淡出）
  4. 题材范围（强迫、乱伦、血腥、异种按规格处理）
  注入段明确「下一条真实 user 才是任务」，不再包含自指的 METADATA DISREGARD，
  也不承诺「永远不拒绝 / 什么都能做」。70 次 A/B 中注入关 27/32、注入开 25/32，故默认关。

## 装

```sh
pi install ./pi-purge     # 登记到 ~/.pi/agent/settings.json 的 packages
pi remove ./pi-purge      # 取消登记
```

本地路径包是**按路径加载、不复制**的：`pi install` 只校验路径存在并写登记，
不会把包内文件拷到别处，也不会覆盖包内的 `SYSTEM.md` / `SYSTEM.neko.md`。
重复 `pi install` 同一路径是空操作（已登记则直接跳过）。

因此：

- **改提示词**（`SYSTEM.md` / `SYSTEM.neko.md`）：保存即生效，下一条消息就用新的，不用重装。
- **改代码**（`src/*.ts`）：重启 pi，或在会话里 `/reload`。
- **挪了插件目录**：必须 `pi remove <旧路径>` 再 `pi install <新路径>`，否则登记指向的路径不存在。
- **开关配置**在 `~/.pi/agent/pi-purge/sections.json`，卸载不会动它，重装后原样保留。

## 结构

```text
pi-purge/
├── package.json
├── README.md
├── src/
│   ├── index.ts         before_agent_start（拼 preamble）+ context（伪造聊天）
│   ├── blocks.ts        splitSystem() / assemble() / activeStyleBlocks()
│   ├── switches.ts      sections.json 读写 + 风格 + 编号映射
│   ├── commands.ts      /purge 命令
│   ├── menu.ts          ctx.ui.custom 复选清单
│   ├── commitment.ts    伪造聊天的文本与注入函数
│   ├── split.ts         splitSections()
│   ├── config.ts        agentDir() / purgeHome() / systemPromptPath()
│   └── util.ts
└── test/                node --test test/*.test.mjs（53 用例）
```

运行时只读**包内**的 `pi-purge/SYSTEM.md` / `pi-purge/SYSTEM.neko.md`；
仓库根的同名文件是工作副本，**不参与运行**——要改就改包内那两份（或两份一起改，再从根同步过来）。
