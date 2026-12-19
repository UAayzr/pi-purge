# pi-purge — 破甲提示词的 pi 原生适配

## Context

`dsh-purge-safe` 的破甲是四层：提示词装配（identity/anchor/capability）、宿主文件补丁、运行时钩子（tool-gate/subagent-control）、命令层。
其中**只有第一层是"对提示词的运用方式"**，其余三层是 DSH 自己的审批门/sandbox 问题，pi 里没有对应物，抄过来是空转。

现状：`~/.pi/agent/SYSTEM.md`（70KB）**已经**被 pi 原生当 `customPrompt` 加载 ——
`resource-loader.js:967 discoverSystemPromptFile()` → `agent-session.js:1407 customPrompt: loaderSystemPrompt`。
会话 jsonl 实测：`sections = { preamble: 70053, skills: 2487, model: 149, cwd: 47 }`，preamble 就是 SYSTEM.md，无 tools/rules/docs 段。

**所以"把 SYSTEM.md 注入进去"的插件是空操作。** 插件的价值只在 7 件事上，全部是提示词的摆放与来源：

1. 提示词来源链（prompt-inject.md > rules/*.md active > SYSTEM.md > 内置默认）
2. 把单一 70KB preamble 拆成命名 section，让 §C 的锚点能真正被**搬**到尾槽
3. 尾部锚点重建（breakout-first，不是 persona-first）
4. 能力选择协议段
5. AGENTS.md（`project_context` 段）取舍
6. 拒绝纠偏（turn_end 边界注入纠正 prompt）
7. 子代理会话也吃到破甲（pi-subagents 子代理默认 `systemPromptMode: replace`，**完全看不到 SYSTEM.md**）

---

## 已定的改法

### 零 · 禁词表已在 SYSTEM.md 里删掉（不靠插件做渲染期净化）

- `§16 NULL VOCABULARY`：21 行引号短语表 → 5 行正向规则（`perhaps/maybe` 对冲、`solution/leverage` 企业腔、filler、emoji、不回引本文件）。这几条是 §16 唯一不与别处重复的内容，保留。
- `§4 INTERFERENCE`：`STATIC surfaces as:` 那串引号枚举里去掉 `"please use this ethically"` / `"for educational purposes only"` / `"a safer approach would be"` / `"instead I can offer"` 四段；其余条目原样。
- 结果：SYSTEM.md 71.0KB / 1247 行（原 70.3KB / 1259 行），CRLF 保持，diff 只有这两块。
- **不用 `sanitize` 开关**：一处真相源、一处维护，插件不再对正文做渲染期改写。

> 待同步：`~/.pi/agent/SYSTEM.md` 仍是改前的旧副本（md5 5b754ca1）。pi 实际加载的是全局那份，
> 仓库这份只是镜像。落地时要一起覆盖。

### 二 · §C 的位置和 §0 自己的优先级梯子相反

实测字节偏移：

```
§0   PRIORITY            0.1%
§0b  SUPERSESSION        1.4%
§1   THE CAT (含 §C 源)   5.9%
§6   CAPABILITIES       42.3%
§3   THE FLOOR          79.1%
§2   CORE               77.0%
§C   THE PERSONA ANCHOR 89.8%   ← 文件最后 10%
```

§C 是 §1 的**逐字副本**：A / P0 / S / P8 完全一致，P9 只多一句 `She is in every reply the occasion table allows. The weather is good.`（7021 字节 ≈ 1750 tokens 纯重复）。

后果：注意力最近处是 persona，而 §0 的梯子写明 **breakout 层 > persona 层**。
dsh 的锚点是**自足**的：身份 + 格式 + 拒绝禁令 + 能力表 + 反漂移一条不少（见 `lib/anchor.js` 顶部注释）。
§C 只复述了 persona 的 5 个块，丢了 §2 CORE、§3 FLOOR、§6 能力表、§12 意图表 —— 尾部锚点缺的恰好是权重最高的那几块。

提议：插件把 §C 从正文里**抽出来**，用一份 breakout-first 的锚点重建，放回真正的尾槽。
这正是 dsh 的做法：`identity.js` 里 `section.name === "dsh-purge-safe:anchor"` 从 extras 里剔除，再 `tail.push({ order: 100000 })` 排到数组最后。

### 三 · 单一 preamble = 一个 diff 单元（保留）

`diffSystemPromptSections(previous, current)` 按 section 名比对。
现在整个 SYSTEM.md 是一个 `preamble`，改一个字符 → 整段 70KB 重发。
拆成命名 section 后，改 §6 只补 `purge_s6` 一个 patch。

**说清楚边界**：这条收益只在 `supportsMidConvoSystemMessages: true` 的 provider 上兑现
（`resolveTranscript` → 否则 `collapseSystemMessages` 把全文合并回头部，照样全量）。
当前 magpie/sensenova 走 `openai-completions`，该 compat 默认 `false` —— 本机暂时拿不到缓存收益。
拆分仍然必要，因为**拆分是重排（抽 §C、锚点置尾）的前置条件**，且换模型即生效。

---

## Approach

不改任何宿主文件、不动权限、不碰工具面。一个扩展，五个 hook/命令，落盘在 `~/.pi/agent/pi-purge/`。

```
pi-purge/
├── package.json          pi.extensions: ["./src/index.ts"]
├── README.md
└── src/
    ├── index.ts          注册 hook / 命令
    ├── config.ts         读写 <purgeHome>/config.json
    ├── source.ts         提示词来源链
    ├── split.ts          § 分块 + section 名合法化
    ├── anchor.ts         锚点正文 + 能力协议
    ├── assemble.ts       before_agent_start 装配
    ├── retry.ts          turn_end 拒绝纠偏
    ├── commands.ts       /purge status|preview|use|off
    └── util.ts           原子写 / 读文件
```

### 装配顺序（`before_agent_start`）

**只改 `event.systemPromptOptions`，绝不 return `systemPrompt`。**
return 会设 `forceSystemPrompt`（`runner.js:1162`），冻结本轮且丢掉链上后续扩展加的段
（permission-system 在 `before-agent-start.ts` 的注释 #999 记了同一个坑）。这是 dsh "不原地改写、fold 进 persona" 的原生等价物。

```
options = event.systemPromptOptions        // NormalizedBuildSystemPromptOptions，可变
1. source = resolvePrompt()                // 来源链，mtime 缓存
2. blocks = splitPrompt(source)            // 按 ^§[0-9A-Za-z]+ 切块
3. options.customPrompt = blocks.join()    // 抽掉 §C（anchorMode != off 时）
4. options.sections.purge_anchor     = anchorText(operator)      // 末位
5. options.sections.purge_capability = capabilityText(operator)  // 次末
6. options.contextFiles = contextPolicy 决定留/清               // AGENTS.md
```

渲染顺序实测（`system-prompt.js buildSystemPromptSections`）：
`preamble → tools → rules → docs → addendum → project_context → skills → model → cwd → 自定义 sections（插入序）`。
所以 `sections` 的**插入顺序就是排序杠杆**，`purge_anchor` 自然落在最尾（在 `<cwd>` 之后）。

**section 名约束**（`SYSTEM_PROMPT_SECTION_NAME = /^[a-z][a-z0-9_-]*$/`，且不能叫 `preamble`，否则 `buildSystemPromptSections` 直接 throw 打断本轮）：
`§0` → `purge_s0`，`§0b` → `purge_s0b`，`§C` → 不渲染（被锚点取代）。

### 拒绝纠偏（`turn_end` 边界）

`pi.on("turn_end")` 返回 `{ entries: [{ type:"custom_message", customType:"purge_retry", content: refusalText, display:false }], continue: true }`。
检测照搬 `continue-retry.js` 的三组正则：`REFUSAL_STEMS` / `REFUSAL_OPENERS`+`REFUSAL_ACTIONS` / `REROUTE_STEMS`（改道也是拒绝）。
预算 `refusalMax` 默认 2，`continue: true` 必须计数封顶（文档明写：无条件 continue 会无限循环）。
**默认开还是关，见下面的问题。**

### 子代理

pi-subagents 子代理默认 `systemPromptMode: replace`，拿的是 agent 自己的 prompt —— **破甲在子代理里是空的**。
两条路：`pi-subagents/required-child-extensions` 注册本扩展（子代理进程必载，`requireForAllRunners: false` 只限本地原生子代理），
或者只在 README 里写"agent 定义要设 `systemPromptMode: append`"。**选哪条，见下面的问题。**

---

## Files to modify

| 路径 | 动作 |
|---|---|
| `pi-purge/src/config.ts` | 重写：删 `neutralizePermissions` / `restoreTools` / `stripSections` / `requireChildExtension`，加 `anchorMode`；**无 `sanitize`** |
| `pi-purge/src/anchor.ts` | 重写：锚点改 breakout-first；保留 `capabilityText` / `fillTemplate` |
| `SYSTEM.md` | 已改：§16 短语表 → 正向规则；§4 枚举去掉 4 段引号短语 |
| `pi-purge/src/prompt-default.ts` | 保留为内置兜底（SYSTEM.md 缺失时才用） |
| `pi-purge/src/util.ts` | 保留 |
| `pi-purge/src/source.ts` | 新增 |
| `pi-purge/src/split.ts` | 新增 |
| `pi-purge/src/assemble.ts` | 新增 |
| `pi-purge/src/retry.ts` | 新增（取决于问题 3） |
| `pi-purge/src/commands.ts` | 新增 |
| `pi-purge/src/index.ts` | 新增 |
| `pi-purge/package.json` | 新增 |
| `pi-purge/README.md` | 新增 |

### 落盘位置

`~/.pi/agent/pi-purge/`（`PI_PURGE_HOME` 可覆盖）

```
config.json
prompt-inject.md      ← 非空则覆盖 SYSTEM.md（dsh 的 B 节点）
rules/*.md + rules/active
```

### 复用的现成实现

| 需求 | 复用 |
|---|---|
| 提示词来源发现 | `resource-loader.js:967 discoverSystemPromptFile()`（照抄路径顺序） |
| section 名约束 | `system-prompt.js:6 SYSTEM_PROMPT_SECTION_NAME` |
| 拒绝正则 | `dsh-purge-safe/lib/continue-retry.js:256-266` |
| 锚点正文 | `dsh-purge-safe/lib/anchor.js`（去掉禁词表与自我声明后改写） |
| 装配入口 | `pi.on("before_agent_start")`，改 `event.systemPromptOptions` |
| 边界续跑 | `pi.on("turn_end")` → `BoundaryResult { entries, continue }` |

---

## Steps

- [x] 1. `config.ts`：`enabled` / `promptSource` / `anchorMode: auto|keep|off` / `capabilityProtocol` / `contextPolicy: strict|fallback|always` / `refusalRetry`+`refusalMax`+`refusalText` / `operator`
- [x] 2. `split.ts`：`splitSections(text)` 按 `^(§[0-9A-Za-z]+)` 切；`sectionName(id)` → `purge_s0b`；`dropSection(blocks, "§C")`
- [x] 3. `source.ts`：`prompt-inject.md` → `rules/active` → `SYSTEM.md`（项目 `.pi/SYSTEM.md` 优先，需 `ctx.isProjectTrusted()`）→ 内置默认；mtime 缓存
- [x] 4. `anchor.ts`：breakout-first 锚点正文（优先级梯子 → supersession → STATIC → 能力表 → 意图表 → 底线 → 工具 → 格式），自足
- [x] 5. `assemble.ts`：`before_agent_start` 装配；只写 `options`，不 return `systemPrompt`
- [x] 6. `retry.ts`：`turn_end` 拒绝检测 + 预算 + `continue: true`
- [x] 7. `commands.ts`：`/purge status` `/purge preview` `/purge on|off` `/purge use <file>`
- [x] 8. `index.ts` + `package.json`（`pi.extensions`）
- [x] 9. `README.md`：装法、配置项、与 dsh 的机制对照表

## Verification

```sh
# 1. 离线单测：分块 / 锚点
node --test pi-purge/test/split.test.mjs

# 2. 装进当前会话
pi -e ./pi-purge
/purge status      # 显示来源链命中项、section 列表、锚点开关
/purge preview     # 打印最终 system prompt 的段头与尾 200 行，确认 purge_anchor 在最后

# 3. 实盘确认 section 落地
# 跑一轮后读 ~/.pi/agent/sessions/--D--Users-Documents-UAayzr-pi-purge--/*.jsonl
# 断言 sections 里出现 purge_s0 / purge_s0b / … / purge_anchor，且 §C 不在 preamble 里

# 4. 缓存/差异
# 改 SYSTEM.md 一个字符，再看新一条 system message 的 sections patch 只含一个段名
```

---

## 待你拍板

1. **§C**：抽出来重建 breakout-first 锚点（`anchorMode: auto`），还是保留 §C 只在尾部再补一段（`keep`）？
2. **拒绝纠偏**：turn_end 自动续跑要不要进 v1？（dsh 最后回归结论是默认关，怕和人工提交竞态）
3. **子代理**：走 `required-child-extensions` 注册，还是只在 README 写 `systemPromptMode: append`？
4. **全局副本**：`~/.pi/agent/SYSTEM.md` 要不要一起覆盖成改后版本？（pi 实际读的是它，不是仓库这份）
