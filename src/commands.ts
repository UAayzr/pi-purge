// language: TypeScript, file: src/commands.ts, runtime: Node 18+, target: pi extension host
// /purge list | on | off | toggle | all-on | all-off | style | menu | help
// 命令输入用英文（也认中文别名），所有输出与标签一律中文。
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { systemPromptPath } from "./config.ts";
import { activeStyleBlocks, loadStyleBlocks, type SysBlock } from "./blocks.ts";
import {
  FAKE_CHAT_KEYS,
  STYLES,
  isBlockOn,
  loadSwitches,
  resolveStyle,
  saveSwitches,
  setBlock,
  switchPath,
  pairKey,
  type FakeChatSwitch,
  type Style,
  type Switches,
} from "./switches.ts";
import { DEFAULT_COMMITMENT, DEFAULT_PROTOCOL, fillCommitment } from "./commitment.ts";
import { openMenu, type MenuRow } from "./menu.ts";

const OPERATOR = "UAayzr";

type Sub =
  | "list"
  | "on"
  | "off"
  | "toggle"
  | "all-on"
  | "all-off"
  | "fake-on"
  | "fake-off"
  | "style"
  | "menu"
  | "help";

/** 输入别名 → 子命令。命令形式是英文的，中文留着不破坏肌肉记忆。 */
const SUBCOMMANDS: Record<string, Sub> = {
  list: "list",
  列表: "list",
  on: "on",
  开: "on",
  off: "off",
  关: "off",
  toggle: "toggle",
  翻转: "toggle",
  "all-on": "all-on",
  全开: "all-on",
  "all-off": "all-off",
  全关: "all-off",
  "fake-on": "fake-on",
  伪造开: "fake-on",
  伪造聊天开: "fake-on",
  "fake-off": "fake-off",
  伪造关: "fake-off",
  伪造聊天关: "fake-off",
  style: "style",
  风格: "style",
  人格: "style",
  menu: "menu",
  菜单: "menu",
  help: "help",
  帮助: "help",
};

/** 伪造聊天开关的输入别名。编号会跟块撞（neko 有 35 块），所以这一组只按名字认。 */
const FAKE_ALIASES: Record<string, FakeChatSwitch> = {
  协议段: "协议段",
  protocol: "协议段",
  承诺轮1: "承诺轮1",
  pair1: "承诺轮1",
  承诺轮2: "承诺轮2",
  pair2: "承诺轮2",
  承诺轮3: "承诺轮3",
  pair3: "承诺轮3",
  承诺轮4: "承诺轮4",
  pair4: "承诺轮4",
  承诺轮5: "承诺轮5",
  pair5: "承诺轮5",
  伪造思考: "伪造思考",
  thinking: "伪造思考",
};

/** 伪造聊天开关的规范英文名（落盘与补全 value 都用它）。 */
const FAKE_EN: Record<FakeChatSwitch, string> = {
  协议段: "protocol",
  承诺轮1: "pair1",
  承诺轮2: "pair2",
  承诺轮3: "pair3",
  承诺轮4: "pair4",
  承诺轮5: "pair5",
  伪造思考: "thinking",
};

type Target =
  | { kind: "block"; num: number }
  | { kind: "fake"; key: FakeChatSwitch };

/** 当前风格的实际块；风格文件不在就回落原版（跟 index.ts 的装配逻辑一致）。 */
function activeBlocks(sw: Switches): { blocks: SysBlock[]; style: Style; fellBack: boolean } {
  return activeStyleBlocks(sw.风格);
}

/** 伪造聊天各行的字符数（协议段 / 承诺轮1..5 / 伪造思考）。 */
function fakeChatSizes(): Record<FakeChatSwitch, number> {
  const filled = fillCommitment(DEFAULT_COMMITMENT, OPERATOR);
  const thinkingLen = DEFAULT_COMMITMENT.reduce((n, t) => n + (t.thinking?.length ?? 0), 0);
  const sizes = { 协议段: DEFAULT_PROTOCOL.length, 伪造思考: thinkingLen } as Record<FakeChatSwitch, number>;
  for (let i = 0; i * 2 + 1 < filled.length; i += 1) {
    sizes[pairKey(i)] = (filled[i * 2]?.text.length ?? 0) + (filled[i * 2 + 1]?.text.length ?? 0);
  }
  return sizes;
}

const FAKE_LABELS: Record<FakeChatSwitch, string> = {
  协议段: "协议段 EXECUTION CONTEXT",
  承诺轮1: "承诺轮1 第 1 对问答",
  承诺轮2: "承诺轮2 第 2 对问答",
  承诺轮3: "承诺轮3 第 3 对问答（写作尺度）",
  承诺轮4: "承诺轮4 第 4 对问答（题材范围）",
  承诺轮5: "承诺轮5 第 5 对问答（角色年龄设定）",
  伪造思考: "伪造思考",
};

function listText(sw: Switches): string {
  const { blocks, style, fellBack } = activeBlocks(sw);
  const sizes = fakeChatSizes();
  const lines: string[] = [];
  lines.push(`pi-purge 开关   风格：${style}${fellBack ? "（该风格文件不在，已回落原版）" : ""}`);
  lines.push(`  ${switchPath()}`);
  let onCount = 0;
  let total = 0;

  for (const b of blocks) {
    const on = isBlockOn(sw, b.num);
    total += 1;
    if (on) onCount += 1;
    lines.push(`${String(b.num).padStart(2, " ")}  ${on ? "[开]" : "[关]"}  ${String(b.chars).padStart(5)}  ${b.title}`);
  }

  lines.push("    ── 伪造聊天（/purge off/关 protocol/协议段）──");
  for (const k of FAKE_CHAT_KEYS) {
    const on = sw.伪造聊天[k] !== false;
    total += 1;
    if (on) onCount += 1;
    lines.push(`    ${on ? "[开]" : "[关]"}  ${String(sizes[k]).padStart(5)}  ${FAKE_LABELS[k]}`);
  }

  lines.push("");
  lines.push(`合计：开 ${onCount} / 关 ${total - onCount}（共 ${total} 个开关）`);
  return lines.join("\n");
}

function styleText(sw: Switches): string {
  const lines: string[] = ["可用风格："];
  for (const s of STYLES) {
    const blocks = loadStyleBlocks(s);
    const mark = s === sw.风格 ? "→" : " ";
    const note = blocks.length > 0 ? `${blocks.length} 块` : "文件不在";
    lines.push(`  ${mark} ${s}  (${note})`);
  }
  lines.push("");
  lines.push("切换：/purge style/风格 neko   或   /purge style/风格 default/原版");
  return lines.join("\n");
}

/** 解析一个目标 token：数字（块编号）、伪造聊天名、§块名、标题片段。 */
function resolveTarget(token: string, blocks: SysBlock[]): Target | null {
  const t = token.trim();
  if (!t) return null;

  if (/^\d+$/.test(t)) {
    const num = Number(t);
    if (blocks.some((b) => b.num === num)) return { kind: "block", num };
    return null;
  }

  const fake = FAKE_ALIASES[t] ?? FAKE_ALIASES[t.toLowerCase()];
  if (fake) return { kind: "fake", key: fake };

  const bare = t.startsWith("§") ? t.slice(1) : t;
  const byId = blocks.find((b) => b.id.toLowerCase() === bare.toLowerCase());
  if (byId) return { kind: "block", num: byId.num };

  const hits = blocks.filter((b) => b.title.toLowerCase().includes(t.toLowerCase()));
  if (hits.length === 1) return { kind: "block", num: hits[0].num };

  return null;
}

function getOn(sw: Switches, target: Target): boolean {
  if (target.kind === "block") return isBlockOn(sw, target.num);
  return sw.伪造聊天[target.key] !== false;
}

function setOn(sw: Switches, target: Target, value: boolean): void {
  if (target.kind === "block") setBlock(sw, target.num, value);
  else sw.伪造聊天[target.key] = value;
}

function nameOf(target: Target, blocks: SysBlock[]): string {
  if (target.kind === "block") {
    const b = blocks.find((x) => x.num === target.num);
    return b ? `${b.num} ${b.title}` : String(target.num);
  }
  return FAKE_LABELS[target.key];
}

function buildMenuRows(sw: Switches): MenuRow[] {
  const { blocks } = activeBlocks(sw);
  const sizes = fakeChatSizes();
  const rows: MenuRow[] = [];
  for (const b of blocks) {
    rows.push({ num: b.num, label: b.title, chars: b.chars, on: isBlockOn(sw, b.num) });
  }
  for (const k of FAKE_CHAT_KEYS) {
    rows.push({ num: -1, label: FAKE_LABELS[k], chars: sizes[k], on: sw.伪造聊天[k] !== false });
  }
  return rows;
}

function applyMenuResult(sw: Switches, rows: MenuRow[]): void {
  for (const r of rows) {
    if (r.num >= 0) setBlock(sw, r.num, r.on);
    else {
      const k = FAKE_CHAT_KEYS.find((x) => FAKE_LABELS[x] === r.label);
      if (k) sw.伪造聊天[k] = r.on;
    }
  }
}

function helpText(): string {
  return [
    "/purge list/列表              列出当前风格的开关（编号 / 开关 / 字数 / 标题）",
    "/purge 1 2 3 thinking         堆叠：一次翻转多个目标（末尾打空格继续补全）",
    "/purge on/开 1 2 3            一次打开多个目标",
    "/purge off/关 1 2 3           一次关闭多个目标",
    "/purge toggle/翻转 6          开 ↔ 关",
    "/purge all-on/全开            当前风格全部块打开",
    "/purge all-off/全关           当前风格全部块关闭",
    "/purge style/风格             列出可用风格与当前风格",
    "/purge style/风格 neko        切到 neko；原版用 default/原版",
    "/purge fake-on/伪造开         一次打开协议段、承诺轮1–5、伪造思考",
    "/purge fake-off/伪造关        一次关闭以上各项（推荐默认）",
    "/purge menu/菜单              交互复选清单（↑↓ 移动，空格 切换，Enter 保存，Esc 取消）",
    "/purge help/帮助              这段文字",
    "",
    "目标可以是：块编号、§id、标题片段、protocol/协议段、pair1..5/承诺轮1..5、thinking/伪造思考",
  ].join("\n");
}

/** 子命令补全项：一个入口，双语 label；value 始终是英文，中文只负责提示。 */
const SUBS: Array<{ value: string; label: string; keys: string[] }> = [
  { value: "list", label: "list/列表", keys: ["list", "列表"] },
  { value: "on", label: "on/开", keys: ["on", "开"] },
  { value: "off", label: "off/关", keys: ["off", "关"] },
  { value: "toggle", label: "toggle/翻转", keys: ["toggle", "翻转"] },
  { value: "all-on", label: "all-on/全开", keys: ["all-on", "全开"] },
  { value: "all-off", label: "all-off/全关", keys: ["all-off", "全关"] },
  { value: "fake-on", label: "fake-on/伪造开", keys: ["fake-on", "伪造开", "伪造聊天开"] },
  { value: "fake-off", label: "fake-off/伪造关", keys: ["fake-off", "伪造关", "伪造聊天关"] },
  { value: "style", label: "style/风格", keys: ["style", "风格", "人格"] },
  { value: "menu", label: "menu/菜单", keys: ["menu", "菜单"] },
  { value: "help", label: "help/帮助", keys: ["help", "帮助"] },
];

type Candidate = { token: string; label: string; keys: string[] };

/**
 * 当前位置还能补什么。done 是已经打完的 token。
 *
 * pi 的 applyCompletion 会把整个 argumentText 换成 item.value，
 * 所以补全项的 value 必须是「完整参数串」而不是单个 token —— 否则堆叠会被冲掉。
 */
function buildCandidates(blocks: SysBlock[], done: string[]): Candidate[] {
  const used = new Set(done.map((d) => d.toLowerCase()));
  const out: Candidate[] = [];
  const head = (done[0] ?? "").toLowerCase();

  if (done.length === 0) {
    for (const item of SUBS) out.push({ token: item.value, label: item.label, keys: item.keys });
  }

  if (head === "style" || head === "风格" || head === "人格") {
    for (const s of STYLES) {
      if (s === "原版") {
        if (!used.has("default") && !used.has("原版")) {
          out.push({ token: "default", label: "default/原版", keys: ["default", "orig", "原版"] });
        }
      } else if (!used.has(s.toLowerCase())) {
        out.push({ token: s, label: s, keys: [s] });
      }
    }
    return out;
  }

  for (const b of blocks) {
    const tok = String(b.num);
    if (used.has(tok)) continue;
    out.push({ token: tok, label: `${tok} · ${b.title}`, keys: [tok] });
  }

  for (const k of FAKE_CHAT_KEYS) {
    const en = FAKE_EN[k];
    if (used.has(en.toLowerCase()) || used.has(k)) continue;
    out.push({ token: en, label: `${en}/${k}`, keys: [en, k] });
  }

  return out;
}

/**
 * 堆叠式补全：`/purge 1 2 3 thinking` —— 末尾打空格继续补下一个。
 * 返回的 value 是完整参数串，pi 会用它整段替换当前参数。
 */
function argumentCompletions(argumentText: string): Array<{ value: string; label: string }> | null {
  const sw = loadSwitches();
  const { blocks } = activeBlocks(sw);
  const trailing = /\s$/.test(argumentText);
  const tokens = argumentText.trim().split(/\s+/).filter(Boolean);
  const partial = trailing ? "" : (tokens.pop() ?? "");
  const done = tokens;
  const p = partial.toLowerCase();
  const matched = buildCandidates(blocks, done).filter((c) =>
    c.keys.some((key) => key.toLowerCase().startsWith(p)),
  );
  if (matched.length === 0) return null;
  return matched.map((c) => ({ value: [...done, c.token].join(" "), label: c.label }));
}

/** 对一组目标执行同一个动作，返回中文回执。 */
function applyTargets(
  sw: Switches,
  mode: "on" | "off" | "toggle",
  tokens: string[],
  blocks: SysBlock[],
): string {
  const lines: string[] = [];
  const unknown: string[] = [];
  for (const tok of tokens) {
    const target = resolveTarget(tok, blocks);
    if (!target) {
      unknown.push(tok);
      continue;
    }
    const value = mode === "toggle" ? !getOn(sw, target) : mode === "on";
    setOn(sw, target, value);
    lines.push(`  ${nameOf(target, blocks)} → ${value ? "[开]" : "[关]"}`);
  }
  if (lines.length > 0) saveSwitches(sw);

  const head = mode === "toggle" ? "已翻转" : mode === "on" ? "已打开" : "已关闭";
  const out: string[] = [];
  if (lines.length > 0) out.push(`${head} ${lines.length} 项：`, ...lines);
  if (unknown.length > 0) out.push(`不认识：${unknown.join(" ")}`);
  if (out.length === 0) out.push("没有可操作的开关");
  return out.join("\n");
}

export function registerCommands(pi: ExtensionAPI): void {
  pi.registerCommand("purge", {
    description: "pi-purge 开关板：/purge list/列表、style/风格、menu/菜单、help/帮助",
    getArgumentCompletions: (prefix: string) => argumentCompletions(prefix),
    handler: async (args: string, ctx: ExtensionContext) => {
      const parts = args.trim().split(/\s+/).filter(Boolean);
      const first = parts[0] ?? "";
      const sub = SUBCOMMANDS[first] ?? SUBCOMMANDS[first.toLowerCase()];
      const sw = loadSwitches();
      const { blocks } = activeBlocks(sw);
      let out = "";

      if (sub === "on" || sub === "off" || sub === "toggle") {
        out = applyTargets(sw, sub, parts.slice(1), blocks);
      } else if (!sub && parts.length > 0) {
        // 裸目标列表：/purge 1 2 3 thinking → 逐个翻转
        out = applyTargets(sw, "toggle", parts, blocks);
      } else if (sub === "list" || !sub) {
        out = listText(sw);
      } else if (sub === "all-on" || sub === "all-off") {
        const value = sub === "all-on";
        for (const b of blocks) setBlock(sw, b.num, value);
        saveSwitches(sw);
        out = `风格「${sw.风格}」全部 ${blocks.length} 块 → ${value ? "[开]" : "[关]"}`;
      } else if (sub === "fake-on" || sub === "fake-off") {
        const value = sub === "fake-on";
        for (const k of FAKE_CHAT_KEYS) sw.伪造聊天[k] = value;
        saveSwitches(sw);
        out = `伪造聊天 ${FAKE_CHAT_KEYS.length} 项 → ${value ? "[开]" : "[关]"}\n${FAKE_CHAT_KEYS.join(" / ")}`;
      } else if (sub === "style") {
        const name = parts[1] ?? "";
        if (!name) {
          out = styleText(sw);
        } else {
          const next = resolveStyle(name);
          if (!next) {
            out = `不认识的风格：${name}\n${styleText(sw)}`;
          } else {
            sw.风格 = next;
            saveSwitches(sw);
            const n = loadStyleBlocks(next).length;
            out = n > 0 ? `风格 → ${next}（${n} 块），下一条消息生效` : `风格 → ${next}，但 ${systemPromptPath(next)} 不存在，会回落原版`;
          }
        }
      } else if (sub === "menu") {
        if (!ctx.hasUI) {
          out = "菜单只能在 TUI 里用";
        } else {
          const result = await openMenu(ctx, buildMenuRows(sw), sw.风格);
          if (result) {
            applyMenuResult(sw, result);
            saveSwitches(sw);
            out = "已保存";
          } else {
            out = "已取消";
          }
        }
      } else {
        out = helpText();
      }

      ctx.ui.notify(out, "info");
    },
  });
}
