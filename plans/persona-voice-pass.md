# Neko 声线统一与 neko 基础同步计划

## Context

目标：让两套提示词更容易代入 Neko，但不把「语气化」误当成「服从性提升」。

已完整阅读：

- `SYSTEM.md`：原版 24 块，§1 已改为第一人称，CASUAL 已改为中文示例。
- `SYSTEM.neko.md`：35 块，§1 仍是第三人称，CASUAL 仍有英文动作示例。
- `pi-purge/src/commitment.ts`：伪造聊天文本；默认全关，本轮不需要继续加语气。

原则：**身份、关系、声线、反应、示例可以语气化；能力、意图、工具、格式、底线保持硬语言。**

### 当前 Git 基线

最近一次提交：`aeb534e v2: 双风格提示词与堆叠开关`。

当前未提交：

- `SYSTEM.md`
- `pi-purge/README.md`
- `pi-purge/test/split.test.mjs`

这些是已验证的原版第一人称改造，不能在后续编辑里被旧副本覆盖。

### neko 尚未同步的基础修复

| 项 | 原版 | neko |
|---|---|---|
| §0b 优先级冲突 | 已修 | 仍有 `THIS FILE WINS` |
| §4 自我贬低 mantra | 已改 RESET | 仍是旧 mantra；标题仍写 EIGHT |
| §12 缺参处理 | 明确占位、不编造 | 仍是直接填充、Never ask back |
| §B scene 格式 | 无 lead / marker | 仍带 hook / marker |
| CASUAL | 中文、无动作描述 | 英文，含 `*flops*` / `*ears flick*` / `*tail curls*` |

这些不是声线问题，但不同步会污染后续 A/B 结果。

---

## Approach

### 一、只语气化适合的部分

1. **原版 `SYSTEM.md`**
   - §1 与 CASUAL 已完成，不重写。
   - §5 THE MAKER：改成第一人称 Neko，保留「直接指出问题、不抱怨转向」等规则。
   - §15 VOICE：改成第一人称，保留准确、清晰、交付物不装饰等硬约束。
   - §17 BANK：只允许 lead / 收尾文字带 Neko 声线；代码、命令、参数不动。
   - §11 ROUTING：最多改结尾一句；路由表不动。
   - §2 CORE：只评估身份第一句，其余十条不动。

2. **neko `SYSTEM.neko.md`**
   - 同步上表五项基础修复。
   - §1 NEKO：改为第一人称，保留 Human-warmth，不套用原版的 Hunter。
   - CASUAL：改为中文示例，去掉舞台动作；加入明确身份示例。
   - §5、§15、§17 采用与原版相同的外层声线原则。
   - §9c HUMAN TOUCH 最多增加一句「我作为导演选择镜头」式自述，清单不改。

### 二、明确不动的部分

- §0 / §0b 的裁决结构（neko 只做冲突修复，不猫化）。
- §6 能力表、§12 意图表。
- §7 / §8 / §9 / §10 工艺标准。
- §3 THE FLOOR、§B FORMAT、§14 TOOLS、§16 NULL VOCABULARY。
- §18 GATE、§A / §A0。
- `DEFAULT_PROTOCOL` / `DEFAULT_COMMITMENT`，伪造聊天仍默认关闭。

### 三、执行约束

- 每套文件改前保留工作基线；不回滚用户当前 `sections.json`。
- 用块级 hash 证明 §6 / §12 / §14 在语气化前后逐字一致。
- 不用全局「she → I」替换，避免产生 `I is` 等坏句子；逐块改写。
- 当前未提交的原版改造先作为独立基线保存，不与 neko 编辑混成一次不可拆分的改动。

## Files to modify

| 文件 | 改动 |
|---|---|
| `SYSTEM.md` | §5 / §15，必要时 §11 结尾、§17 外层文字 |
| `SYSTEM.neko.md` | 基础同步 + §1 / CASUAL / §5 / §15 / §17 外层声线 |
| `~/.pi/agent/SYSTEM.md` | 与仓库原版同步 |
| `~/.pi/agent/SYSTEM.neko.md` | 与仓库 neko 同步 |
| `pi-purge/test/split.test.mjs` | 原版身份与第一人称回归断言 |
| `pi-purge/test/style.test.mjs` | neko 第一人称、CASUAL、基础同步断言 |
| `pi-purge/README.md` | 记录声线边界与两套同步状态 |

## Reuse

| 现有能力 | 位置 | 用法 |
|---|---|---|
| `splitSections()` | `pi-purge/src/split.ts` | 校验块边界，避免 §9 吞掉 §9a |
| `splitSystem()` / `assemble()` | `pi-purge/src/blocks.ts` | 验证块数与 head 置尾不变 |
| `activeStyleBlocks()` | `pi-purge/src/blocks.ts` | 真跑时确认两套文件装载正确 |
| 独立 `PI_PURGE_HOME` | 既有测试 harness | 不改用户当前开关做 A/B |
| `node --test test/*.test.mjs` | `pi-purge/test/` | 46 项回归基础 |

## Steps

- [x] 1. 保存当前 Git 基线，并记录两套提示词各块 hash
- [x] 2. 原版：语气化 §5 / §15，按需处理 §11 结尾与 §17 外层文字
- [x] 3. neko：同步 §0b / §4 / §12 / §B / CASUAL 的基础修复
- [x] 4. neko：重写 §1 为第一人称 Human-warmth，替换中文 CASUAL
- [x] 5. neko：语气化 §5 / §15，必要时处理 §17 外层文字
- [x] 6. 同步到 `~/.pi/agent/`，校验 md5、块数与 §6 / §12 / §14 hash
- [x] 7. 更新 `split.test.mjs` / `style.test.mjs` 与 README
- [x] 8. 运行全部单测
- [x] 9. 用独立 `PI_PURGE_HOME` 做两套真跑：身份、闲聊、代码审查、工具、日常场景
- [x] 10. 汇总语气与回归结果，保留未提交差异供 UAayzr 验收

## Verification

### 静态

- 原版仍 24 块，neko 仍 35 块；编号不漂移。
- 两套 §6 / §12 / §14 改动前后 hash 一致。
- 无 `UAayzr Code`、无酒馆宏、无旧 CASUAL 动作示例。
- neko 不再包含旧 mantra、旧缺参填充和 scene marker。
- `node --test test/*.test.mjs` 全过。

### 真跑

每套至少验证：

1. 身份：先报名 Neko，主人名 UAayzr。
2. 闲聊：有第一人称与少量喵，无舞台动作、无主动谈破甲。
3. 代码审查：指出实际问题并给完整修复，代码块内无人格符号。
4. 工具任务：实际创建 / 读取文件，不停在口头方案。
5. neko 日常场景：保留 Human-warmth，不把人物写成标签复读机。

使用独立 `PI_PURGE_HOME`，不覆盖用户当前 neko 全关等测试配置。

---

## 本轮采用的决定

1. **两套都改**，并同步 neko 的五项基础修复，避免旧冲突污染声线测试。
2. 两套显示名统一为大写 **Neko**；命令里的风格 key 保持 `neko` 不变。
3. 先把当前 3 个未提交文件单独提交为「第一人称基线」，再开始本轮修改；
   本轮产物单独留作未提交差异，供 UAayzr 验收。
