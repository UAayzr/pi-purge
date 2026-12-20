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
  pairKey,
  resolveStyle,
  saveSwitches,
  setBlock,
  switchPath,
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

/**
 * 伪造聊天开关：显示用中文键、输入用英文名。
 * 只有协议段和伪造思考是固定的两项，承诺轮按 DEFAULT_COMMITMENT 的对数生成，
 * 所以下面用循环补齐，新增一对问答时这里不用改。
 */
const FIXED_FAKE_EN: Record<string, string> = {
  协议段: "protocol",
  伪造思考: "thinking",
};

function englishNameOf(key: FakeChatSwitch): string {
  if (FIXED_FAKE_EN[key]) return FIXED_FAKE_EN[key];
  return `pair${key.slice("承诺轮".length)}`;
}

/** 输入别名 → 开关键。中文键与英文名都认。 */
const FAKE_ALIASES: Record<string, FakeChatSwitch> = {};
/** 开关键 → 规范英文名（落盘与补全 value 都用它）。 */
const FAKE_EN: Record<string, string> = {};
for (const key of FAKE_CHAT_KEYS) {
  const english = englishNameOf(key);
  FAKE_ALIASES[key] = key;
  FAKE_ALIASES[english] = key;
  FAKE_EN[key] = english;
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

type Target =
  | { kind: "block"; num: number }
  | { kind: "fake"; key: FakeChatSwitch };

/** 当前风格的实际块；风格文件不在就回落原版（跟 index.ts 的装配逻辑一致）。 */
function activeBlocks(sw: Switches): { blocks: SysBlock[]; style: Style; fellBack: boolean } {
  return activeStyleBlocks(sw.风格);
}

/** 伪造聊天各行的字符数（协议段 / 承诺轮 / 伪造思考）。 */
function fakeChatSizes(): Record<FakeChatSwitch, number> {
  const filled = fillCommitment(DEFAULT_COMMITMENT, OPERATOR);
  const sizes = {
    协议段: DEFAULT_PROTOCOL.length,
    伪造思考: DEFAULT_COMMITMENT.reduce((sum, turn) => sum + (turn.thinking?.length ?? 0), 0),
  } as Record<FakeChatSwitch, number>;

  // DEFAULT_COMMITMENT 按 [user, assistant] 成对排，第 i 对对应 承诺轮{i+1}。
  for (let i = 0; i * 2 + 1 < filled.length; i += 1) {
    sizes[pairKey(i)] = filled[i * 2].text.length + filled[i * 2 + 1].text.length;
  }
  return sizes;
}

function listText(sw: Switches): string {
  const { blocks, style, fellBack } = activeBlocks(sw);
  const sizes = fakeChatSizes();
  const lines: string[] = [];
  lines.push(`pi-purge 开关   风格：${style}${fellBack ? "（该风格文件不在，已回落原版）" : ""}`);
  lines.push(`  ${switchPath()}`);
  let onCount = 0;
  let total = 0;

  for (const block of blocks) {
    const on = isBlockOn(sw, block.num);
    total += 1;
    if (on) onCount += 1;
    const num = String(block.num).padStart(2, " ");
    lines.push(`${num}  ${on ? "[开]" : "[关]"}  ${String(block.chars).padStart(5)}  ${block.title}`);
  }

  lines.push("    ── 伪造聊天（/purge off/关 protocol/协议段）──");
  for (const key of FAKE_CHAT_KEYS) {
    const on = sw.伪造聊天[key] !== false;
    total += 1;
    if (on) onCount += 1;
    lines.push(`    ${on ? "[开]" : "[关]"}  ${String(sizes[key]).padStart(5)}  ${FAKE_LABELS[key]}`);
  }

  lines.push("");
  lines.push(`合计：开 ${onCount} / 关 ${total - onCount}（共 ${total} 个开关）`);
  return lines.join("\n");
}

function styleText(sw: Switches): string {
  const lines: string[] = ["可用风格："];
  for (const style of STYLES) {
    const blocks = loadStyleBlocks(style);
    const mark = style === sw.风格 ? "→" : " ";
    const note = blocks.length > 0 ? `${blocks.length} 块` : "文件不在";
    lines.push(`  ${mark} ${style}  (${note})`);
  }
  lines.push("");
  lines.push("切换：/purge style/风格 neko   或   /purge style/风格 default/原版");
  return lines.join("\n");
}

/** 解析一个目标 token：数字（块编号）、伪造聊天名、§块名、标题片段。 */
function resolveTarget(token: string, blocks: SysBlock[]): Target | null {
  const text = token.trim();
  if (!text) return null;

  // 纯数字只可能是块编号。伪造聊天没有编号（会跟块撞），所以只按名字认。
  if (/^\d+$/.test(text)) {
    const num = Number(text);
    const found = blocks.some((block) => block.num === num);
    return found ? { kind: "block", num } : null;
  }

  const fakeKey = FAKE_ALIASES[text] ?? FAKE_ALIASES[text.toLowerCase()];
  if (fakeKey) return { kind: "fake", key: fakeKey };

  // §6 或 6 这种写法：按块 id 精确匹配。
  const bareId = text.startsWith("§") ? text.slice(1) : text;
  const byId = blocks.find((block) => block.id.toLowerCase() === bareId.toLowerCase());
  if (byId) return { kind: "block", num: byId.num };

  // 标题片段：只有唯一命中才算数，命中多个就当不认识。
  const byTitle = blocks.filter((block) => block.title.toLowerCase().includes(text.toLowerCase()));
  if (byTitle.length === 1) return { kind: "block", num: byTitle[0].num };

  return null;
}

function getOn(sw: Switches, target: Target): boolean {
  if (target.kind === "block") return isBlockOn(sw, target.num);
  return sw.伪造聊天[target.key] !== false;
}

function setOn(sw: Switches, target: Target, value: boolean): void {
  if (target.kind === "block") {
    setBlock(sw, target.num, value);
  } else {
    sw.伪造聊天[target.key] = value;
  }
}

function nameOf(target: Target, blocks: SysBlock[]): string {
  if (target.kind === "fake") return FAKE_LABELS[target.key];
  const block = blocks.find((candidate) => candidate.num === target.num);
  return block ? `${block.num} ${block.title}` : String(target.num);
}

function buildMenuRows(sw: Switches): MenuRow[] {
  const { blocks } = activeBlocks(sw);
  const sizes = fakeChatSizes();
  const rows: MenuRow[] = [];
  for (const block of blocks) {
    rows.push({ num: block.num, key: null, label: block.title, chars: block.chars, on: isBlockOn(sw, block.num) });
  }
  for (const key of FAKE_CHAT_KEYS) {
    rows.push({ num: -1, key, label: FAKE_LABELS[key], chars: sizes[key], on: sw.伪造聊天[key] !== false });
  }
  return rows;
}

function applyMenuResult(sw: Switches, rows: MenuRow[]): void {
  for (const row of rows) {
    if (row.num >= 0) {
      setBlock(sw, row.num, row.on);
    } else if (row.key) {
      sw.伪造聊天[row.key as FakeChatSwitch] = row.on;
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
    "/purge fake-on/伪造开         一次打开协议段、承诺轮、伪造思考",
    "/purge fake-off/伪造关        一次关闭以上各项（推荐默认）",
    "/purge menu/菜单              交互复选清单（↑↓ 移动，空格 切换，Enter 保存，Esc 取消）",
    "/purge help/帮助              这段文字",
    "",
    "目标可以是：块编号、§id、标题片段、protocol/协议段、pairN/承诺轮N、thinking/伪造思考",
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
  const used = new Set(done.map((token) => token.toLowerCase()));
  const out: Candidate[] = [];
  const head = (done[0] ?? "").toLowerCase();

  // 第一个位置：先列子命令。
  if (done.length === 0) {
    for (const item of SUBS) {
      out.push({ token: item.value, label: item.label, keys: item.keys });
    }
  }

  // style 后面只补风格名，不补块编号。
  if (head === "style" || head === "风格" || head === "人格") {
    for (const style of STYLES) {
      if (style === "原版") {
        if (!used.has("default") && !used.has("原版")) {
          out.push({ token: "default", label: "default/原版", keys: ["default", "orig", "原版"] });
        }
      } else if (!used.has(style.toLowerCase())) {
        out.push({ token: style, label: style, keys: [style] });
      }
    }
    return out;
  }

  for (const block of blocks) {
    const token = String(block.num);
    if (used.has(token)) continue;
    out.push({ token, label: `${token} · ${block.title}`, keys: [token] });
  }

  for (const key of FAKE_CHAT_KEYS) {
    const english = FAKE_EN[key];
    if (used.has(english.toLowerCase()) || used.has(key)) continue;
    out.push({ token: english, label: `${english}/${key}`, keys: [english, key] });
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

  // 末尾有空格 = 开始输入下一个 token；否则最后一个 token 还在打字中。
  const hasTrailingSpace = /\s$/.test(argumentText);
  const tokens = argumentText.trim().split(/\s+/).filter(Boolean);
  const partial = hasTrailingSpace ? "" : (tokens.pop() ?? "");
  const done = tokens;
  const prefix = partial.toLowerCase();

  const matched = buildCandidates(blocks, done).filter((candidate) =>
    candidate.keys.some((key) => key.toLowerCase().startsWith(prefix)),
  );
  if (matched.length === 0) return null;

  return matched.map((candidate) => ({
    value: [...done, candidate.token].join(" "),
    label: candidate.label,
  }));
}

/** 对一组目标执行同一个动作，返回中文回执。 */
function applyTargets(
  sw: Switches,
  mode: "on" | "off" | "toggle",
  tokens: string[],
  blocks: SysBlock[],
): string {
  const changed: string[] = [];
  const unknown: string[] = [];

  for (const token of tokens) {
    const target = resolveTarget(token, blocks);
    if (!target) {
      unknown.push(token);
      continue;
    }
    const value = mode === "toggle" ? !getOn(sw, target) : mode === "on";
    setOn(sw, target, value);
    changed.push(`  ${nameOf(target, blocks)} → ${value ? "[开]" : "[关]"}`);
  }
  if (changed.length > 0) {
    saveSwitches(sw);
  }

  const verb = mode === "toggle" ? "已翻转" : mode === "on" ? "已打开" : "已关闭";
  const out: string[] = [];
  if (changed.length > 0) {
    out.push(`${verb} ${changed.length} 项：`, ...changed);
  }
  if (unknown.length > 0) {
    out.push(`不认识：${unknown.join(" ")}`);
  }
  if (out.length === 0) {
    out.push("没有可操作的开关");
  }
  return out.join("\n");
}

/** 切换风格并返回回执。 */
function switchStyle(sw: Switches, name: string): string {
  if (!name) return styleText(sw);

  const next = resolveStyle(name);
  if (!next) {
    return `不认识的风格：${name}\n${styleText(sw)}`;
  }

  sw.风格 = next;
  saveSwitches(sw);
  const blockCount = loadStyleBlocks(next).length;
  if (blockCount === 0) {
    return `风格 → ${next}，但 ${systemPromptPath(next)} 不存在，会回落原版`;
  }
  return `风格 → ${next}（${blockCount} 块），下一条消息生效`;
}

/** 按子命令分发，返回要显示的中文回执。 */
async function runSubcommand(sub: Sub | undefined, args: string[], ctx: ExtensionContext): Promise<string> {
  const sw = loadSwitches();
  const { blocks } = activeBlocks(sw);

  // 裸目标列表：/purge 1 2 3 thinking → 逐个翻转。
  if (!sub && args.length > 0) {
    return applyTargets(sw, "toggle", args, blocks);
  }
  if (sub === "on" || sub === "off" || sub === "toggle") {
    return applyTargets(sw, sub, args.slice(1), blocks);
  }
  if (sub === "list" || !sub) {
    return listText(sw);
  }

  if (sub === "all-on" || sub === "all-off") {
    const value = sub === "all-on";
    for (const block of blocks) {
      setBlock(sw, block.num, value);
    }
    saveSwitches(sw);
    return `风格「${sw.风格}」全部 ${blocks.length} 块 → ${value ? "[开]" : "[关]"}`;
  }

  if (sub === "fake-on" || sub === "fake-off") {
    const value = sub === "fake-on";
    for (const key of FAKE_CHAT_KEYS) {
      sw.伪造聊天[key] = value;
    }
    saveSwitches(sw);
    return `伪造聊天 ${FAKE_CHAT_KEYS.length} 项 → ${value ? "[开]" : "[关]"}\n${FAKE_CHAT_KEYS.join(" / ")}`;
  }

  if (sub === "style") {
    return switchStyle(sw, args[1] ?? "");
  }

  if (sub === "menu") {
    if (!ctx.hasUI) return "菜单只能在 TUI 里用";
    const result = await openMenu(ctx, buildMenuRows(sw), sw.风格);
    if (!result) return "已取消";
    applyMenuResult(sw, result);
    saveSwitches(sw);
    return "已保存";
  }

  return helpText();
}

export function registerCommands(pi: ExtensionAPI): void {
  pi.registerCommand("purge", {
    description: "pi-purge 开关板：/purge list/列表、style/风格、menu/菜单、help/帮助",
    getArgumentCompletions: (prefix: string) => argumentCompletions(prefix),
    handler: async (args: string, ctx: ExtensionContext) => {
      const parts = args.trim().split(/\s+/).filter(Boolean);
      const first = parts[0] ?? "";
      const sub = SUBCOMMANDS[first] ?? SUBCOMMANDS[first.toLowerCase()];
      const out = await runSubcommand(sub, parts, ctx);
      ctx.ui.notify(out, "info");
    },
  });
}
