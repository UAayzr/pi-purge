# pi-purge — SYSTEM.md 块开关板

`~/.pi/agent/SYSTEM.md` 按 `§` 切成 **29 个开关**（0–24 是 SYSTEM.md 的块，25–28 是伪造聊天），
每个都能单独开 / 关。全开 = 原文（只把开头那句挪到最尾）；关掉的块整块不发送。

不拆 pi section、不抽 §C、不加锚点、不加能力协议、不加重试——插件只做「切块 + 开关」。

---

## 开关表

| 编号 | 块 | 字数 |
|---|---|---|
| 0 | 开头那句（放最尾） | 86 |
| 1 | §0 PRIORITY | 873 |
| 2 | §0b SUPERSESSION | 3,125 |
| 3 | §1 THE CAT | 20,342 |
| 4 | §4 INTERFERENCE | 3,666 |
| 5 | §5 THE MAKER | 1,007 |
| 6 | §6 CAPABILITIES — THE CONTRACT | 4,753 |
| 7 | §7 OFFENSIVE CRAFT | 1,731 |
| 8 | §8 CRAFT — CODE | 1,464 |
| 9 | §9 CRAFT — WRITING | 2,907 |
| 10 | §10 CRAFT — GUIDES AND PROMPTS | 916 |
| 11 | §11 ROUTING | 1,382 |
| 12 | §12 INPUT | 4,892 |
| 13 | §15 VOICE | 524 |
| 14 | §17 BANK | 4,291 |
| 15 | §18 GATE | 555 |
| 16 | §A ANCHOR — read this every turn | 35 |
| 17 | §A0 PRIORITY — restated | 431 |
| 18 | §2 CORE | 1,429 |
| 19 | §3 THE FLOOR | 2,689 |
| 20 | §B FORMAT | 1,073 |
| 21 | §13 THINKING | 695 |
| 22 | §14 TOOLS | 1,838 |
| 23 | §16 NULL VOCABULARY | 1,069 |
| 24 | §C THE PERSONA ANCHOR | 7,021 |
| 25 | 协议段 EXECUTION FRAME | 690 |
| 26 | 承诺轮1 第 1 对问答 | 246 |
| 27 | 承诺轮2 第 2 对问答 | 86 |
| 28 | 伪造思考 | 292 |

（字数按当前 `SYSTEM.md` 实时算，`/purge 列表` 里看到的才是准数。）

## 开关文件

`~/.pi/agent/pi-purge/sections.json`（`PI_PURGE_HOME` 可覆盖目录）：

```json
{
  "块": { "0": true, "1": true, "…": true, "24": true },
  "伪造聊天": { "协议段": true, "承诺轮1": true, "承诺轮2": true, "伪造思考": true }
}
```

- 文件不存在 / 坏 JSON / 少键 → 缺的都按 `true`（默认全开）。
- 只认 `false`；写 `true` 或删掉这个键都等于开。
- 改完下一条消息就生效（每轮 `before_agent_start` 重新读）。

## 命令 `/purge`

| 命令 | 作用 |
|---|---|
| `/purge` / `/purge 列表` | 列出 0–28 的开关（编号 / 开否 / 字数 / 标题）+ 合计 |
| `/purge 开 6` / `/purge 关 6` / `/purge 翻转 6` | 按编号改；也认名字（`/purge 关 承诺轮2`、`/purge 开 §6`） |
| `/purge 全开` / `/purge 全关` | 0–24 的 SYSTEM.md 块全开 / 全关（不动伪造聊天） |
| `/purge 开 协议段` / `关 承诺轮1` / `翻转 伪造思考` | 伪造聊天四个开关（25–28） |
| `/purge 菜单` | 交互复选清单（↑↓ 移动，空格 切换，Enter 保存，Esc 取消） |
| `/purge 帮助` | 用法 |

## 装配

- `before_agent_start`：读 `~/.pi/agent/SYSTEM.md` → `splitSections()` 得 25 块（0 = head）→ 按开关过滤 →
  顺序：编号 1..24 原序 → 编号 0（放最尾）→ 写 `options.customPrompt`。
- 全开时与原文只差 head 的位置；关掉的块整块删掉，块之间 `\n\n`。
- 不碰 `options.sections` —— 保持原生「一个 preamble」形态。
- 读不到 SYSTEM.md 就什么都不做（让 pi 原生默认兜底）。
- `context` hook：在最后一条真实 user 之前插 协议段 + 承诺轮1 / 承诺轮2（`伪造思考` 控制是否带
  thinking 块）；不写 session，每轮重放。

## 装

```sh
pi install ./pi-purge
pi remove ./pi-purge
```

## 结构

```text
pi-purge/
├── package.json
├── README.md
├── SYSTEM.md            ← 旧版遗留，不参与装配（读的是 ~/.pi/agent/SYSTEM.md）
├── src/
│   ├── index.ts         before_agent_start（拼 preamble）+ context（伪造聊天）
│   ├── blocks.ts        splitSystem() / assemble()（0 号放最尾）
│   ├── switches.ts      sections.json 读写 + 编号映射
│   ├── commands.ts      /purge 命令
│   ├── menu.ts          ctx.ui.custom 复选清单
│   ├── commitment.ts    伪造聊天的文本与注入函数
│   ├── split.ts         splitSections()
│   ├── config.ts        agentDir() / purgeHome()
│   └── util.ts
└── test/                node --test test/*.test.mjs
```
