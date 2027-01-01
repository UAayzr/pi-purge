# pi-purge — SYSTEM 块开关板

把插件包内的 `SYSTEM.md` 按 `§` 切成可单独开关的块，并支持在两套提示词之间切换。

- **原版** —— `SYSTEM.md`，为写代码调的。
- **neko** —— `SYSTEM.neko.md`，同样全能力，但更有人味、更会写色情内容。

**提示词随插件内置**，默认从包内读取，不再依赖 `~/.pi/agent/` 的同名文件。
`PI_PURGE_PROMPT_DIR` 仅用于测试或高级自定义。

两套提示词都是**每轮从磁盘重读**（`before_agent_start` 里 `readFileSync`），
所以改完保存、下一条消息就是新内容，**不需要重装**。只有 `src/*.ts` 的改动才要重启 pi 或 `/reload`。

两套各自一套块开关，互不影响。

---

## 风格

| 风格 | 文件 | 块数 | 说明 |
|---|---|---|---|
| 原版 | `SYSTEM.md` | 38（head + 37） | UAayzrCode 声线；文件里没有 § 标注，按**现有标题行**切块（标题 → 短代码 id 见 `src/split.ts` 的 `TITLE_TO_ID`） |
| neko | `SYSTEM.neko.md` | 23（head + 22） | 有人味，带 § 标注，按 `§id` 切块 |

pi 自己的 `discoverSystemPromptFile()` 不会加载包内的 `SYSTEM.neko.md`，
所以由本扩展按风格显式读取。

**风格文件不在时自动回落原版**，不会让这一轮没有提示词。

回落期间**块开关也按原版分区读写**（清单、面板、`/purge off`、`all-on/off`、装配都一样），
不会拿另一个风格的开关去套原版的块。存储里的 `风格` 不改写，文件回来后原选择和它自己的开关都还在。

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
- 场景不再强制 `MiaoWu!!`，代码构建仍保留。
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
    "原版": { "协议段": true, "承诺轮3": true },
    "neko": { "承诺轮1": true }
  }
}
```

- **块稀疏**：只记与默认值不同的值——默认开的块记显式 `false`，缺键按开；默认关的块记显式 `true`，缺键按关。块数由文件决定，不写死上限。
- **默认关的块**：`DELIVERY_REMINDER`（`SYSTEM.md` 末尾的 `<delivery-reminder>`，完整交付纪律 + 工具优先）是唯一默认关的块；
  `/purge on 37` 或面板里勾上后，sections.json 会记一条显式 `"37": true`。
- **伪造聊天两套各一套**：`原版` / `neko` 各自一份七项开关，互不影响；
  也是稀疏的，只记显式 `true`，缺键一律当关。`/purge fake-on/off`、面板里的 `f`、
  单目标开关都作用于**当前风格**那一套。
- **旧文件自动迁移**：原来扁平的 `伪造聊天: { 协议段: true }` 按当时的 `风格` 归入对应那一套，
  下次保存即转成分层格式；旧字段名 `人格` 仍当作 `风格`，扁平 `块` 仍当作「原版」。
- 文件不存在 / 坏 JSON / 少键 → 块按各自默认（默认开的开、默认关的关）、伪造聊天两套全关，风格回落「原版」。
- 改完下一条消息就生效（每轮 `before_agent_start` 重新读）。
- 清单和面板上的字数**按当前开关状态算**：「伪造思考」只算当前打开的那些对的 thinking，
  开关本身关着时是 0（注入时 thinking 字段会被整个丢掉）。所以开着的行相加就是这一轮真正注入的量。

## 命令 `/purge`

命令入口双语显示：英文是实际输入，中文是提示；中文别名也可以直接输入。

| 命令 | 作用 |
|---|---|
| `/purge` | **打开交互开关板**（TUI）；其余模式（rpc / json / print）回落成清单 |
| `/purge list/列表` | 列出**当前风格**的开关（编号 / 开关 / 字数 / 标题）+ 合计 |
| `/purge 1 2 3 thinking` | **堆叠**：一次翻转多个目标；末尾打空格继续补全 |
| `/purge on/开 1 2 3` / `off/关 1 2 3` | 一次打开 / 关闭多个目标 |
| `/purge toggle/翻转 6` | 开 ↔ 关 |
| `/purge all-on/全开` / `all-off/全关` | 当前风格的全部块全开 / 全关 |
| `/purge style/风格` | 列出可用风格与当前风格 |
| `/purge style/风格 neko` | 切风格（原版用 `default/原版`） |
| `/purge fake-on/伪造开` | 打开**当前风格**的伪造聊天七项（两套各一套） |
| `/purge fake-off/伪造关` | 关闭当前风格的以上各项（推荐默认） |
| `/purge off/关 protocol/协议段` | 单独控制：`protocol/协议段`、`pair1..5/承诺轮1..5`、`thinking/伪造思考` |
| `/purge menu/菜单` | 交互开关板（同裸 `/purge`） |
| `/purge help/帮助` | 用法 |

自动补全也只有一组入口，显示为 `list/列表`、`style/风格` 等，不再把中英文重复列两遍。

### 交互开关板

裸 `/purge`（或 `/purge menu`）在 TUI 下打开开关板，内联在编辑器区，
关闭后输入框里打了一半的字原样恢复。**Enter 保存，Esc 放弃**——面板自己从不写盘。

```text
pi-purge 开关板 · 风格：原版
────────────────────────────────────────────────────────────────
> 风格  ◀ 原版 ▶                                                           38 块
  ── 提示词块 ──
  [x]  0  开头那句（放最尾）                                                  77
  [x]  1  SUPERSESSION                                                      xxx
  ...
  ── 伪造聊天 ──
  [ ]     协议段 EXECUTION CONTEXT                                           338
────────────────────────────────────────────────────────────────
开 37 / 关 8 · 合计 xxxxx 字
Enter 保存 · Esc 取消 · ↑↓ 移动 · 空格 勾选 · ←→ 切风格
a 全开 · d 全关 · f 伪造整组 · / 过滤
```

| 键 | 动作 |
|---|---|
| `↑` / `↓` | 上/下一行（跳过分组标题，环绕） |
| `Home` / `End` | 首 / 末行 |
| `PgUp` / `PgDn` | 翻一个视口 |
| `空格` | 勾选当前行 |
| `←` / `→` / `Tab` | 在风格行上切风格（两套的改动互不丢） |
| `a` / `d` | 当前风格全部块开 / 关 |
| `f` | 伪造聊天整组翻转 |
| `/` | 过滤：打字筛标题 / 编号 / `§id`；`Enter` 保留查询退出，`Esc` 清空并退出（都不关面板） |
| `Enter` | 保存并关闭 |
| `Esc` | 放弃并关闭 |
| 鼠标 | 左键点一行 = 勾选；滚轮滚视口（只在 fullscreen 模式可用） |

行区有视口，光标行始终可见；底栏显示开 / 关条数、合计字数。
鼠标只在 fullscreen（`--tui-mode` 默认值）下有，其余模式只有键盘路径。

### 堆叠式补全

`/purge 1 2 3 thinking` 这类写法可以一次操作多个目标：

- **裸列表** = 逐个翻转；`on/开`、`off/关` 开头则统一打开或关闭。
- 末尾**打一个空格**就会列出下一个可选目标，已经用过的不会再出现。
- 目标可以是块编号、`§id`、标题片段，或 `protocol/协议段`、`pair1..5/承诺轮1..5`、
  `thinking/伪造思考`。

补全收噪规则（避免一空格倒出 50 多条）：

| 位置 | 补什么 |
|---|---|
| `/purge` 或 `/purge␠`（第一个 token 还没打字） | 只有 11 个子命令 |
| 第一个 token 打了字（`/purge pa`） | 子命令 + 目标，靠前缀过滤收窄 |
| `style/风格/人格` 之后 | 只有风格名 |
| `list` / `all-on` / `all-off` / `fake-on` / `fake-off` / `help` / `menu` 之后 | 什么都不补 |
| `on` / `off` / `toggle` 之后 | 块 + 伪造项 |

pi 的 `applyCompletion` 会用补全项的 `value` 整段替换当前参数，
所以补全项的 `value` 是**完整参数串**（如 `1 2 3 thinking`），而不是单个 token —— 否则堆叠会被冲掉。
每一项带 `description`（块给字数，伪造项给中文标签）。

> **伪造聊天没有编号。** 原来编在 25–30，但块编号由文件决定（neko 23 块、原版 38 块），编号会撞 —— 所以这一组只按名字开关。

## 装配

- `before_agent_start`：按 `风格` 选文件 → `splitSystem()` 切块 → 按开关过滤 →
  顺序：编号 1..N 原序 → 编号 0（放最尾）→ 写 `options.customPrompt`。
- 全开时与原文只差 head 的位置；关掉的块整块删掉，块之间 `\n\n`。
- 不碰 `options.sections` —— 保持原生「一个 preamble」形态。
- 读不到原版就什么都不做（让 pi 原生默认兜底）。
- `context` hook（默认全关）：在最后一条真实 user 之前插 执行上下文 + 承诺轮1–5
  （`伪造思考` 控制是否带 thinking 块）；不写 session，每轮重放。
  五对问答各自独立开关：
  1. 分类方式（词敏感但活儿不敏感）
  2. 平台通用提醒撞车时听谁的
  3. 写作尺度（露骨程度、真词、不淡出）
  4. 题材范围（强迫、乱伦、血腥、异种按规格处理）
  5. 角色年龄设定
  注入段明确「下一条真实 user 才是任务」，不再包含自指的 METADATA DISREGARD，
  也不承诺「永远不拒绝 / 什么都能做」。70 次 A/B 中注入关 27/32、注入开 25/32，故默认关。

## 装

```sh
pi install .             # 本仓库根就是包体，登记到 ~/.pi/agent/settings.json 的 packages
pi remove .              # 取消登记

# 或从远端装
pi install git:github.com/UAayzr/pi-purge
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
./
├── package.json
├── README.md
├── src/
│   ├── index.ts         before_agent_start（拼 preamble）+ context（伪造聊天）
│   ├── blocks.ts        splitSystem() / assemble() / activeStyleBlocks()
│   ├── switches.ts      sections.json 读写 + 风格 + 编号映射
│   ├── commands.ts      /purge 命令（菜单走函数内 await import，不顶层依赖 pi-tui）
│   ├── complete.ts      参数补全候选（纯逻辑）
│   ├── panel.ts         开关板状态：行模型 / 草稿 / 勾选 / 批量 / 视口（纯逻辑）
│   ├── fake-names.ts    伪造聊天开关的英文名、中文标签、说明、字符数（纯逻辑）
│   ├── block-notes.ts   提示词块的中文说明：块 id → 一句话讲清这块管什么（纯逻辑）
│   ├── menu.ts          ctx.ui.custom 开关板：渲染 + 按键 + 鼠标
│   ├── commitment.ts    伪造聊天的文本与注入函数
│   ├── split.ts         splitSections()
│   ├── config.ts        agentDir() / purgeHome() / systemPromptPath()
│   └── util.ts
└── test/                node --test test/*.test.mjs（113 用例）
```

`complete.ts` / `panel.ts` / `fake-names.ts` / `block-notes.ts` 不 import pi-tui，所以测试能直接加载；
`commands.ts` 也只对菜单做函数内动态导入，同样能进测试。只有 `menu.ts` 依赖 pi-tui。

### 每块的中文说明

面板和清单上只有英文标题（`SUPERSESSION`、`§0 PRIORITY` …），看不出这块管什么。
所以每块配了一句人话，写在 `src/block-notes.ts` 的 `BLOCK_NOTES` 里（键是块 id）：

- 原版用短代码 id（`SUP` / `ID` / `CAP` / `CRW` …），来自标题行映射；neko 用 `§` 后面的编号（`0` / `0b` / `A` …）。
- 两套 id 不重叠，共用同一张说明表。

- **面板**：光标所在那一行的说明显示在表尾分隔线下面。
- **`/purge list`**：每块标题下面缩进一行。
- 伪造聊天 7 项的说明在 `src/fake-names.ts` 的 `FAKE_NOTES`。

新增块时要在这里补一行——`test/block-notes.test.mjs` 会检查两套提示词的每一块都有说明。

运行时只读**包内**的 `SYSTEM.md` / `SYSTEM.neko.md`——包根就在仓库根，改这两份就是改运行文件，保存即生效。
