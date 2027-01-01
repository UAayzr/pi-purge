// language: TypeScript, file: src/commands.ts, runtime: Node 18+, target: pi extension host
// /purge list | on | off | toggle | all-on | all-off | fake-on | fake-off | style | menu | help
// 命令输入用英文（也认中文别名），所有输出与标签一律中文。
// 裸 /purge 在 TUI 下开交互开关板，其余模式回落文本清单。
//
// 这个文件不 import pi-tui：菜单在 openPanelAndSave 里用 await import("./menu.ts") 动态加载，
// 所以测试能在没有 node_modules 的情况下直接加载 commands.ts。
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { systemPromptPath } from "./config.ts";
import { activeStyleBlocks, loadStyleBlocks, type SysBlock } from "./blocks.ts";
import { noteOf } from "./block-notes.ts";
import { argumentCompletions } from "./complete.ts";
import { FAKE_ALIASES, FAKE_LABELS, FAKE_NOTES, fakeChatSizes } from "./fake-names.ts";
import { countChanges } from "./panel.ts";
import {
  FAKE_CHAT_KEYS,
  STYLES,
  fakeChatOf,
  fakeChatOn,
  isBlockOn,
  loadSwitches,
  resolveStyle,
  saveSwitches,
  setBlock,
  setAllFakeChat,
  setFakeChat,
  switchPath,
  type FakeChatSwitch,
  type Style,
  type Switches,
} from "./switches.ts";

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

type Target =
  | { kind: "block"; num: number; id: string }
  | { kind: "fake"; key: FakeChatSwitch };

/** 当前风格的实际块；风格文件不在就回落原版（跟 index.ts 的装配逻辑一致）。 */
function activeBlocks(sw: Switches): { blocks: SysBlock[]; style: Style; fellBack: boolean } {
  return activeStyleBlocks(sw.风格);
}

function listText(sw: Switches): string {
  const { blocks, style, fellBack } = activeBlocks(sw);
  const fakeChat = fakeChatOf(sw, style);
  const sizes = fakeChatSizes(fakeChat, style);
  const lines: string[] = [];
  lines.push(`pi-purge 开关   风格：${style}${fellBack ? `（${sw.风格} 文件不在，已回落原版）` : ""}`);
  lines.push(`  ${switchPath()}`);
  let onCount = 0;
  let total = 0;

  // 块开关按 style 读，也就是这批块实际所属的风格。
  // 每行后面跟一句中文说明：英文标题看不出这块管什么。
  for (const block of blocks) {
    const on = isBlockOn(sw, block.num, style, block.id);
    total += 1;
    if (on) onCount += 1;
    const num = String(block.num).padStart(2, " ");
    lines.push(`${num}  ${on ? "[开]" : "[关]"}  ${String(block.chars).padStart(5)}  ${block.title}`);
    const note = noteOf(block.id);
    if (note !== "") {
      lines.push(`      ${note}`);
    }
  }

  lines.push("    ── 伪造聊天（按当前风格；/purge off/关 protocol/协议段）──");
  for (const key of FAKE_CHAT_KEYS) {
    const on = fakeChatOn(sw, key, style);
    total += 1;
    if (on) onCount += 1;
    lines.push(`    ${on ? "[开]" : "[关]"}  ${String(sizes[key]).padStart(5)}  ${FAKE_LABELS[key]}`);
    lines.push(`      ${FAKE_NOTES[key]}`);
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
  if (!text) {
    return null;
  }

  // 纯数字只可能是块编号。伪造聊天没有编号（会跟块撞），所以只按名字认。
  if (/^\d+$/.test(text)) {
    const num = Number(text);
    const found = blocks.find((block) => block.num === num);
    if (!found) {
      return null;
    }
    return { kind: "block", num: found.num, id: found.id };
  }

  // 伪造聊天：中文键和英文名都认，先按原样查，再按小写查。
  const fakeKey = FAKE_ALIASES[text] ?? FAKE_ALIASES[text.toLowerCase()];
  if (fakeKey) {
    return { kind: "fake", key: fakeKey };
  }

  // §CAP 或 CAP 这种写法：按块 id 精确匹配。
  let bareId = text;
  if (text.startsWith("§")) {
    bareId = text.slice(1);
  }
  const byId = blocks.find((block) => block.id.toLowerCase() === bareId.toLowerCase());
  if (byId) {
    return { kind: "block", num: byId.num, id: byId.id };
  }

  // 标题片段：只有唯一命中才算数，命中多个就当不认识。
  const lower = text.toLowerCase();
  const byTitle = blocks.filter((block) => block.title.toLowerCase().includes(lower));
  if (byTitle.length === 1) {
    return { kind: "block", num: byTitle[0].num, id: byTitle[0].id };
  }

  return null;
}

/** 一个目标现在是开的还是关的。块和伪造聊天都按 style（实际生效的风格）读。 */
function getOn(sw: Switches, target: Target, style: Style): boolean {
  if (target.kind === "block") {
    return isBlockOn(sw, target.num, style, target.id);
  }
  return fakeChatOn(sw, target.key, style);
}

/** 设置一个目标的开关。块和伪造聊天都写进 style 的分区。 */
function setOn(sw: Switches, target: Target, value: boolean, style: Style): void {
  if (target.kind === "block") {
    setBlock(sw, target.num, value, style, target.id);
  } else {
    setFakeChat(sw, target.key, value, style);
  }
}

/** 回执里怎么称呼这个目标。 */
function nameOf(target: Target, blocks: SysBlock[]): string {
  if (target.kind === "fake") {
    return FAKE_LABELS[target.key];
  }
  const block = blocks.find((candidate) => candidate.num === target.num);
  if (!block) {
    return String(target.num);
  }
  return `${block.num} ${block.title}`;
}

function helpText(): string {
  return [
    "/purge                       打开交互开关板（TUI）；其余模式列清单",
    "/purge list/列表              列出当前风格的开关（编号 / 开关 / 字数 / 标题）",
    "/purge 1 2 3 thinking         堆叠：一次翻转多个目标（末尾打空格继续补全）",
    "/purge on/开 1 2 3            一次打开多个目标",
    "/purge off/关 1 2 3           一次关闭多个目标",
    "/purge toggle/翻转 6          开 ↔ 关",
    "/purge all-on/全开            当前风格全部块打开",
    "/purge all-off/全关           当前风格全部块关闭",
    "/purge style/风格             列出可用风格与当前风格",
    "/purge style/风格 neko        切到 neko；原版用 default/原版",
    "/purge fake-on/伪造开         打开当前风格的协议段、承诺轮、伪造思考（两套各一套）",
    "/purge fake-off/伪造关        关闭当前风格的以上各项（推荐默认）",
    "/purge menu/菜单              交互开关板（同裸 /purge）",
    "/purge help/帮助              这段文字",
    "",
    "目标可以是：块编号、块 id（CAP / §CAP）、标题片段、protocol/协议段、pairN/承诺轮N、thinking/伪造思考",
  ].join("\n");
}

/**
 * 对一组目标执行同一个动作，返回中文回执。
 * blocks 和 style 来自 activeBlocks(sw)：目标要在「这批块」里找，块开关要写进 style 的分区。
 */
function applyTargets(
  sw: Switches,
  mode: "on" | "off" | "toggle",
  tokens: string[],
  blocks: SysBlock[],
  style: Style,
): string {
  const changed: string[] = [];
  const unknown: string[] = [];

  for (const token of tokens) {
    const target = resolveTarget(token, blocks);
    if (!target) {
      // 不认识的目标只记一笔，不影响其他目标。
      unknown.push(token);
      continue;
    }

    let value = mode === "on";
    if (mode === "toggle") {
      value = !getOn(sw, target, style);
    }
    setOn(sw, target, value, style);
    changed.push(`  ${nameOf(target, blocks)} → ${value ? "[开]" : "[关]"}`);
  }

  // 有改动才写盘。
  if (changed.length > 0) {
    saveSwitches(sw);
  }

  let verb = "已关闭";
  if (mode === "toggle") {
    verb = "已翻转";
  } else if (mode === "on") {
    verb = "已打开";
  }

  const out: string[] = [];
  if (changed.length > 0) {
    out.push(`${verb} ${changed.length} 项：`, ...changed);
  }
  if (unknown.length > 0) {
    out.push(`不认识：${unknown.join(" ")}`);
  }
  if (out.length === 0) {
    out.push(
      "没有可操作的开关。",
      "目标写法：块编号、块 id（CAP / §CAP）、标题片段、protocol/协议段、pairN/承诺轮N、thinking/伪造思考",
      "不打参数直接 /purge 可以打开开关板。",
    );
  }
  return out.join("\n");
}

/** 切换风格并返回回执。不带风格名时只列出可用风格。 */
function switchStyle(sw: Switches, name: string): string {
  if (!name) {
    return styleText(sw);
  }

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

/**
 * 开交互开关板，Enter 才落盘，Esc 什么都不写。
 * 菜单走动态 import：commands.ts 顶层不碰 pi-tui，测试才加载得了。
 */
async function openPanelAndSave(ctx: ExtensionContext, original: Switches): Promise<string> {
  const { openPanel } = await import("./menu.ts");
  const draft = await openPanel(ctx, original);
  if (!draft) return "已取消";

  const changes = countChanges(original, draft);
  if (changes === 0) return "无改动";
  saveSwitches(draft);
  return `已保存 ${changes} 项改动`;
}

/** 按子命令分发，返回要显示的中文回执。 */
async function runSubcommand(sub: Sub | undefined, args: string[], ctx: ExtensionContext): Promise<string> {
  const sw = loadSwitches();
  // style 是这批块实际所属的风格：风格文件不在时它和 sw.风格 不同，块开关按它读写。
  const { blocks, style } = activeBlocks(sw);

  // 裸命令且没参数：TUI 下开开关板，其余模式（rpc / json / print）回落文本清单。
  if (!sub && args.length === 0) {
    if (ctx.mode === "tui") {
      return openPanelAndSave(ctx, sw);
    }
    return listText(sw);
  }

  // 裸目标列表：/purge 1 2 3 thinking → 逐个翻转。
  if (!sub) {
    return applyTargets(sw, "toggle", args, blocks, style);
  }

  if (sub === "on" || sub === "off" || sub === "toggle") {
    return applyTargets(sw, sub, args.slice(1), blocks, style);
  }

  if (sub === "list") {
    return listText(sw);
  }

  if (sub === "all-on" || sub === "all-off") {
    const value = sub === "all-on";
    for (const block of blocks) {
      setBlock(sw, block.num, value, style, block.id);
    }
    saveSwitches(sw);
    return `风格「${style}」全部 ${blocks.length} 块 → ${value ? "[开]" : "[关]"}`;
  }

  if (sub === "fake-on" || sub === "fake-off") {
    const value = sub === "fake-on";
    setAllFakeChat(sw, value, style);
    saveSwitches(sw);
    return `风格「${style}」伪造聊天 ${FAKE_CHAT_KEYS.length} 项 → ${value ? "[开]" : "[关]"}\n${FAKE_CHAT_KEYS.join(" / ")}`;
  }

  if (sub === "style") {
    return switchStyle(sw, args[1] ?? "");
  }

  if (sub === "menu") {
    if (ctx.mode !== "tui") {
      return "菜单只能在 TUI 里用";
    }
    return openPanelAndSave(ctx, sw);
  }

  return helpText();
}

export function registerCommands(pi: ExtensionAPI): void {
  pi.registerCommand("purge", {
    description: "pi-purge 开关板：裸 /purge 开面板，另有 list/列表、style/风格、help/帮助",
    // 补全要跟着当前风格走，所以每次都现读一次开关。
    getArgumentCompletions: (prefix: string) => {
      const sw = loadSwitches();
      return argumentCompletions(prefix, activeBlocks(sw).blocks);
    },
    handler: async (args: string, ctx: ExtensionContext) => {
      const parts = args.trim().split(/\s+/).filter(Boolean);
      const first = parts[0] ?? "";
      // 子命令先按原样查，再按小写查，这样「Style」「LIST」也能认。
      const sub = SUBCOMMANDS[first] ?? SUBCOMMANDS[first.toLowerCase()];
      const out = await runSubcommand(sub, parts, ctx);
      ctx.ui.notify(out, "info");
    },
  });
}
