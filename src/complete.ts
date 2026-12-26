// language: TypeScript, file: src/complete.ts, runtime: Node 18+, target: pi extension host
// /purge 的参数补全候选。
//
// 这个文件不 import pi-tui / pi-coding-agent，测试能直接加载。
//
// 收噪规则：
//   第一个 token 还没打字（/purge 或 /purge␠）  只出子命令
//   第一个 token 打了字                          子命令 + 目标，靠前缀过滤收窄
//                                                （裸目标列表 /purge 1 2 3 thinking 要留着）
//   style 之后                                   只出风格名
//   不收参数的子命令                             什么都不出
//   on / off / toggle 之后                       块 + 伪造项
//
// pi 的 applyCompletion 会把整个 argumentText 换成 item.value，
// 所以补全项的 value 必须是「完整参数串」而不是单个 token —— 否则堆叠会被冲掉。
import type { SysBlock } from "./blocks.ts";
import { FAKE_EN, FAKE_LABELS } from "./fake-names.ts";
import { FAKE_CHAT_KEYS, STYLES } from "./switches.ts";

/** 一个补全候选。token 是要补进去的那一个词，keys 是它认的输入写法。 */
export type Candidate = {
  token: string;
  label: string;
  keys: string[];
  description: string;
};

/** 子命令补全项：只有一组入口，label 双语；value 始终是英文，中文只负责提示。 */
export const SUBS: Candidate[] = [
  { token: "list", label: "list/列表", keys: ["list", "列表"], description: "列出当前风格的开关" },
  { token: "on", label: "on/开", keys: ["on", "开"], description: "打开指定目标" },
  { token: "off", label: "off/关", keys: ["off", "关"], description: "关闭指定目标" },
  { token: "toggle", label: "toggle/翻转", keys: ["toggle", "翻转"], description: "开 ↔ 关" },
  { token: "all-on", label: "all-on/全开", keys: ["all-on", "全开"], description: "当前风格全部块打开" },
  { token: "all-off", label: "all-off/全关", keys: ["all-off", "全关"], description: "当前风格全部块关闭" },
  { token: "fake-on", label: "fake-on/伪造开", keys: ["fake-on", "伪造开", "伪造聊天开"], description: "打开当前风格的伪造聊天全部项" },
  { token: "fake-off", label: "fake-off/伪造关", keys: ["fake-off", "伪造关", "伪造聊天关"], description: "关闭当前风格的伪造聊天全部项" },
  { token: "style", label: "style/风格", keys: ["style", "风格", "人格"], description: "切换提示词风格" },
  { token: "menu", label: "menu/菜单", keys: ["menu", "菜单"], description: "打开交互开关板" },
  { token: "help", label: "help/帮助", keys: ["help", "帮助"], description: "用法" },
];

/** style 的三种写法：后面只补风格名，不补块编号。 */
const STYLE_HEADS = new Set(["style", "风格", "人格"]);

/** 不收参数的子命令（含中文别名）：后面不补任何东西。 */
const NO_ARG_HEADS = new Set([
  "list", "列表",
  "all-on", "全开",
  "all-off", "全关",
  "fake-on", "伪造开", "伪造聊天开",
  "fake-off", "伪造关", "伪造聊天关",
  "help", "帮助",
  "menu", "菜单",
]);

/**
 * 当前位置还能补什么。
 *
 * done 是已经打完的 token。
 * 第一个 token 位置默认只给子命令；withTargets 为 true 时（用户已经在打字）连目标一起给。
 */
export function buildCandidates(blocks: SysBlock[], done: string[], withTargets = false): Candidate[] {
  // 已经用过的 token 不再出现。
  const used = new Set(done.map((token) => token.toLowerCase()));
  const head = (done[0] ?? "").toLowerCase();
  const out: Candidate[] = [];

  if (STYLE_HEADS.has(head)) {
    for (const style of STYLES) {
      if (style === "原版") {
        if (!used.has("default") && !used.has("原版")) {
          out.push({ token: "default", label: "default/原版", keys: ["default", "orig", "原版"], description: "切到原版提示词" });
        }
      } else if (!used.has(style.toLowerCase())) {
        out.push({ token: style, label: style, keys: [style], description: `切到 ${style} 提示词` });
      }
    }
    return out;
  }

  if (NO_ARG_HEADS.has(head)) {
    return out;
  }

  if (done.length === 0) {
    for (const item of SUBS) {
      out.push(item);
    }
    if (!withTargets) {
      return out;
    }
  }

  for (const block of blocks) {
    const token = String(block.num);
    if (used.has(token)) {
      continue;
    }
    out.push({ token, label: `${token} · ${block.title}`, keys: [token], description: `${block.chars} 字` });
  }

  for (const key of FAKE_CHAT_KEYS) {
    const english = FAKE_EN[key];
    if (used.has(english.toLowerCase()) || used.has(key)) {
      continue;
    }
    out.push({ token: english, label: `${english}/${key}`, keys: [english, key], description: FAKE_LABELS[key] });
  }

  return out;
}

/**
 * 堆叠式补全：`/purge 1 2 3 thinking` —— 末尾打空格继续补下一个。
 *
 * 返回的 value 是完整参数串，pi 会用它整段替换当前参数。
 * blocks 由调用方按当前风格传入，这里不读盘。
 */
export function argumentCompletions(
  argumentText: string,
  blocks: SysBlock[],
): Array<{ value: string; label: string; description: string }> | null {
  // 末尾有空格 = 开始输入下一个 token；否则最后一个 token 还在打字中。
  const hasTrailingSpace = /\s$/.test(argumentText);
  const tokens = argumentText.trim().split(/\s+/).filter(Boolean);
  const partial = hasTrailingSpace ? "" : (tokens.pop() ?? "");
  const done = tokens;
  const prefix = partial.toLowerCase();

  // 只有「第一个 token 且还没打字」才只给子命令；打了字就把目标一起给，
  // 否则 /purge pa 这类裸目标写法补不出来。
  const withTargets = done.length > 0 || partial !== "";

  const matched = buildCandidates(blocks, done, withTargets).filter((candidate) => {
    for (const key of candidate.keys) {
      if (key.toLowerCase().startsWith(prefix)) {
        return true;
      }
    }
    return false;
  });
  if (matched.length === 0) {
    return null;
  }

  return matched.map((candidate) => ({
    value: [...done, candidate.token].join(" "),
    label: candidate.label,
    description: candidate.description,
  }));
}
