// language: TypeScript, file: src/commands.ts, runtime: Node 18+, target: pi extension host
// /purge 列表 | 开 | 关 | 翻转 | 全开 | 全关 | 菜单 | 帮助
import fs from "node:fs";
import path from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { agentDir } from "./config.ts";
import { splitSystem, type SysBlock } from "./blocks.ts";
import {
  FAKE_CHAT_KEYS,
  FAKE_CHAT_NUM,
  blockKeyOfNum,
  fakeChatKeyOfNum,
  loadSwitches,
  saveSwitches,
  switchPath,
  type FakeChatSwitch,
  type Switches,
} from "./switches.ts";
import { DEFAULT_COMMITMENT, DEFAULT_PROTOCOL, fillCommitment } from "./commitment.ts";
import { openMenu, type MenuRow } from "./menu.ts";

const OPERATOR = "UAayzr";

type Target =
  | { kind: "block"; key: string }
  | { kind: "fake"; key: FakeChatSwitch };

function readBlocks(): SysBlock[] {
  try {
    return splitSystem(fs.readFileSync(path.join(agentDir(), "SYSTEM.md"), "utf8"));
  } catch {
    return [];
  }
}

/** 伪造聊天四行的字符数（25 协议段 / 26 承诺轮1 / 27 承诺轮2 / 28 伪造思考）。 */
function fakeChatSizes(): Record<FakeChatSwitch, number> {
  const filled = fillCommitment(DEFAULT_COMMITMENT, OPERATOR);
  const pairLen = (i: number) => (filled[i]?.text.length ?? 0) + (filled[i + 1]?.text.length ?? 0);
  const thinkingLen = DEFAULT_COMMITMENT.reduce((n, t) => n + (t.thinking?.length ?? 0), 0);
  return {
    协议段: DEFAULT_PROTOCOL.length,
    承诺轮1: pairLen(0),
    承诺轮2: pairLen(2),
    伪造思考: thinkingLen,
  };
}

const FAKE_LABELS: Record<FakeChatSwitch, string> = {
  协议段: "协议段 EXECUTION FRAME",
  承诺轮1: "承诺轮1 第 1 对问答",
  承诺轮2: "承诺轮2 第 2 对问答",
  伪造思考: "伪造思考",
};

/** 把一行一行拼成 /purge 列表。 */
function listText(): string {
  const blocks = readBlocks();
  const sw = loadSwitches();
  const sizes = fakeChatSizes();
  const lines: string[] = [];
  lines.push(`pi-purge 开关  (${switchPath()})`);
  let onCount = 0;
  let total = 0;

  for (const b of blocks) {
    const on = sw.块[String(b.num)] !== false;
    total += 1;
    if (on) onCount += 1;
    lines.push(`${String(b.num).padStart(2, " ")}  ${on ? "[开]" : "[关]"}  ${String(b.chars).padStart(5)}  ${b.title}`);
  }
  lines.push("    ── 伪造聊天 ──");
  for (const k of FAKE_CHAT_KEYS) {
    const on = sw.伪造聊天[k] !== false;
    total += 1;
    if (on) onCount += 1;
    lines.push(`${String(FAKE_CHAT_NUM[k]).padStart(2, " ")}  ${on ? "[开]" : "[关]"}  ${String(sizes[k]).padStart(5)}  ${FAKE_LABELS[k]}`);
  }
  lines.push("");
  lines.push(`合计：开 ${onCount} / 关 ${total - onCount}（共 ${total} 个开关）`);
  return lines.join("\n");
}

/** 解析一个目标 token：数字（0–28）、伪造聊天名、§块名、标题片段。 */
function resolveTarget(token: string, blocks: SysBlock[]): Target | null {
  const t = token.trim();
  if (!t) return null;

  if (/^\d+$/.test(t)) {
    const num = Number(t);
    const bk = blockKeyOfNum(num);
    if (bk !== null) return { kind: "block", key: bk };
    const fk = fakeChatKeyOfNum(num);
    if (fk) return { kind: "fake", key: fk };
    return null;
  }

  if ((FAKE_CHAT_KEYS as readonly string[]).includes(t)) {
    return { kind: "fake", key: t as FakeChatSwitch };
  }

  const bare = t.startsWith("§") ? t.slice(1) : t;
  const byId = blocks.find((b) => b.id.toLowerCase() === bare.toLowerCase());
  if (byId) return { kind: "block", key: String(byId.num) };

  const hits = blocks.filter((b) => b.title.toLowerCase().includes(t.toLowerCase()));
  if (hits.length === 1) return { kind: "block", key: String(hits[0].num) };

  return null;
}

function getOn(sw: Switches, target: Target): boolean {
  if (target.kind === "block") return sw.块[target.key] !== false;
  return sw.伪造聊天[target.key] !== false;
}

function setOn(sw: Switches, target: Target, value: boolean): void {
  if (target.kind === "block") sw.块[target.key] = value;
  else sw.伪造聊天[target.key] = value;
}

function nameOf(sw: Switches, target: Target): string {
  if (target.kind === "block") {
    const b = readBlocks()[Number(target.key)];
    return b ? `${target.key} ${b.title}` : target.key;
  }
  return `${FAKE_CHAT_NUM[target.key]} ${target.key}`;
}

function buildMenuRows(): { rows: MenuRow[]; sw: Switches } {
  const blocks = readBlocks();
  const sw = loadSwitches();
  const sizes = fakeChatSizes();
  const rows: MenuRow[] = [];
  for (const b of blocks) {
    rows.push({ num: b.num, label: b.title, chars: b.chars, on: sw.块[String(b.num)] !== false });
  }
  for (const k of FAKE_CHAT_KEYS) {
    rows.push({ num: FAKE_CHAT_NUM[k], label: FAKE_LABELS[k], chars: sizes[k], on: sw.伪造聊天[k] !== false });
  }
  return { rows, sw };
}

function applyMenuResult(sw: Switches, rows: MenuRow[]): void {
  for (const r of rows) {
    if (r.num >= 0 && r.num <= 24) sw.块[String(r.num)] = r.on;
    else {
      const k = fakeChatKeyOfNum(r.num);
      if (k) sw.伪造聊天[k] = r.on;
    }
  }
}

function helpText(): string {
  return [
    "/purge 列表                  列出 0–28 的开关（编号 / 开关 / 字数 / 标题）",
    "/purge 开 6                  打开 6 号（也认名字：/purge 开 承诺轮2）",
    "/purge 关 6                  关掉 6 号",
    "/purge 翻转 6                开 ↔ 关",
    "/purge 全开 / 全关           全部 SYSTEM.md 块（0–24）全开 / 全关",
    "/purge 菜单                  交互复选清单（↑↓ 移动，空格 切换，Enter 保存，Esc 取消）",
    "/purge 帮助                  这段文字",
  ].join("\n");
}

export function registerCommands(pi: ExtensionAPI): void {
  pi.registerCommand("purge", {
    description: "pi-purge 开关板：/purge 列表|开|关|翻转|全开|全关|菜单|帮助",
    getArgumentCompletions: (prefix: string) => {
      const words = ["列表", "开", "关", "翻转", "全开", "全关", "菜单", "帮助", ...FAKE_CHAT_KEYS];
      const items = words
        .filter((w) => w.startsWith(prefix.trim()))
        .map((w) => ({ value: w, label: w }));
      return items.length > 0 ? items : null;
    },
    handler: async (args: string, ctx: ExtensionContext) => {
      const parts = args.trim().split(/\s+/).filter(Boolean);
      const cmd = parts[0] || "列表";
      const sw = loadSwitches();
      let out = "";

      if (cmd === "列表") {
        out = listText();
      } else if (cmd === "开" || cmd === "关" || cmd === "翻转") {
        const blocks = readBlocks();
        const target = resolveTarget(parts[1] ?? "", blocks);
        if (!target) {
          out = `不认识的开关：${parts[1] ?? "(空)"}\n${helpText()}`;
        } else {
          const value = cmd === "翻转" ? !getOn(sw, target) : cmd === "开";
          setOn(sw, target, value);
          saveSwitches(sw);
          out = `${nameOf(sw, target)} → ${value ? "[开]" : "[关]"}`;
        }
      } else if (cmd === "全开" || cmd === "全关") {
        const value = cmd === "全开";
        for (let i = 0; i <= 24; i += 1) sw.块[String(i)] = value;
        saveSwitches(sw);
        out = `SYSTEM.md 全部块 → ${value ? "[开]" : "[关]"}`;
      } else if (cmd === "菜单") {
        if (!ctx.hasUI) {
          out = "菜单只能在 TUI 里用";
        } else {
          const { rows, sw: cur } = buildMenuRows();
          const result = await openMenu(ctx, rows);
          if (result) {
            applyMenuResult(cur, result);
            saveSwitches(cur);
            out = "已保存";
          } else {
            out = "已取消";
          }
        }
      } else if (cmd === "帮助") {
        out = helpText();
      } else {
        out = `不认识的子命令：${cmd}\n${helpText()}`;
      }

      ctx.ui.notify(out, "info");
    },
  });
}
