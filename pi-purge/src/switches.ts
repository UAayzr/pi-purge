// language: TypeScript, file: src/switches.ts, runtime: Node 18+, target: pi extension host
// 开关文件：~/.pi/agent/pi-purge/sections.json
//   风格: "原版" | "neko"                       —— 当前用哪套 SYSTEM
//   块: { "<风格>": { "<编号>": false } }       —— 只记显式 false，缺键视为开
//   伪造聊天: { 协议段, 承诺轮1..5, 伪造思考 }  —— 默认全关（70 次 A/B 的较优配置）
// 文件不存在 / 解析失败 / 少键 → 块全开、伪造聊天全关，风格回落「原版」。
//
// 兼容旧格式：扁平的 `块: { "6": false }` 当作「原版」的；旧字段名 `人格` 当作 `风格`。
import path from "node:path";
import { purgeHome } from "./config.ts";
import { atomicWrite, readTextFile } from "./util.ts";

export type Style = "原版" | "neko";

export const STYLES: readonly Style[] = ["原版", "neko"];

/** 风格名输入别名：命令是英文的，所以给「原版」一个英文写法。 */
const STYLE_ALIASES: Record<string, Style> = {
  原版: "原版",
  default: "原版",
  orig: "原版",
  neko: "neko",
};

/** 风格名 → 合法 Style；不认返回 null。 */
export function resolveStyle(name: string): Style | null {
  const key = name.trim().toLowerCase();
  return STYLE_ALIASES[key] ?? null;
}

export type FakeChatSwitch =
  | "协议段"
  | "承诺轮1"
  | "承诺轮2"
  | "承诺轮3"
  | "承诺轮4"
  | "承诺轮5"
  | "伪造思考";

export const FAKE_CHAT_KEYS: readonly FakeChatSwitch[] = [
  "协议段",
  "承诺轮1",
  "承诺轮2",
  "承诺轮3",
  "承诺轮4",
  "承诺轮5",
  "伪造思考",
];

/** 承诺轮编号（1 起）→ 开关键。DEFAULT_COMMITMENT 第 i 对就是 承诺轮{i+1}。 */
export function pairKey(index: number): FakeChatSwitch {
  return `承诺轮${index + 1}` as FakeChatSwitch;
}

export type Switches = {
  风格: Style;
  /** 风格 → 编号 → 是否开。稀疏：只有显式 false 才落盘。 */
  块: Record<string, Record<string, boolean>>;
  伪造聊天: Record<FakeChatSwitch, boolean>;
};

export function switchPath(): string {
  return path.join(purgeHome(), "sections.json");
}

/** 默认配置：风格原版、块全开、伪造聊天全关。 */
export function defaultSwitches(): Switches {
  // 从键表生成，新增一个开关时不会漏写默认值。
  const fakeChat = {} as Record<FakeChatSwitch, boolean>;
  for (const key of FAKE_CHAT_KEYS) {
    fakeChat[key] = false;
  }
  return { 风格: "原版", 块: {}, 伪造聊天: fakeChat };
}

/** 把 `块` 字段里的显式 false 读进 out.块。 */
function readBlockSwitches(raw: unknown, out: Switches): void {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;

  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    // 旧扁平格式 `块: { "6": false }`：整份当作「原版」的。
    if (typeof value === "boolean") {
      if (value === false) {
        (out.块["原版"] ??= {})[key] = false;
      }
      continue;
    }
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;

    for (const [num, on] of Object.entries(value as Record<string, unknown>)) {
      if (on === false) {
        (out.块[key] ??= {})[num] = false;
      }
    }
  }
}

/** 把 `伪造聊天` 字段里显式 true 的项打开；缺键保持默认的关。 */
function readFakeChatSwitches(raw: unknown, out: Switches): void {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;

  const rawMap = raw as Record<string, unknown>;
  for (const key of FAKE_CHAT_KEYS) {
    if (rawMap[key] === true) {
      out.伪造聊天[key] = true;
    }
  }
}

/** 读开关文件；块缺键视为开，伪造聊天缺键视为关，风格回落「原版」。 */
export function loadSwitches(): Switches {
  const out = defaultSwitches();
  const raw = readTextFile(switchPath());
  if (!raw.trim()) return out;

  let parsed: { 风格?: unknown; 人格?: unknown; 块?: unknown; 伪造聊天?: unknown } | null;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return out; // 坏文件 → 默认配置
  }

  // 旧字段名 `人格` 仍然认。
  let styleName = "";
  if (typeof parsed?.风格 === "string") {
    styleName = parsed.风格;
  } else if (typeof parsed?.人格 === "string") {
    styleName = parsed.人格;
  }
  const style = resolveStyle(styleName);
  if (style) {
    out.风格 = style;
  }

  readBlockSwitches(parsed?.块, out);
  readFakeChatSwitches(parsed?.伪造聊天, out);
  return out;
}

/** 落盘：块只写显式 false；伪造聊天每个键都写明，开关状态才能往返。 */
export function saveSwitches(switches: Switches): void {
  const blocks: Record<string, Record<string, boolean>> = {};
  for (const [style, map] of Object.entries(switches.块)) {
    const off: Record<string, boolean> = {};
    for (const [num, on] of Object.entries(map)) {
      if (on === false) {
        off[num] = false;
      }
    }
    if (Object.keys(off).length > 0) {
      blocks[style] = off;
    }
  }

  const fakeChat: Record<string, boolean> = {};
  for (const key of FAKE_CHAT_KEYS) {
    fakeChat[key] = switches.伪造聊天[key] === true;
  }

  const payload = { 风格: switches.风格, 块: blocks, 伪造聊天: fakeChat };
  atomicWrite(switchPath(), `${JSON.stringify(payload, null, 2)}\n`);
}

/**
 * 某个风格下某个块是否开。块数由文件决定，不写死上限。
 *
 * style 不传时用 switches.风格（用户选的那个）。
 * 风格文件不在、实际回落成另一套提示词时，调用方要把「实际生效的风格」传进来，
 * 否则会拿另一个风格的开关去套这套提示词的块。
 */
export function isBlockOn(switches: Switches, num: number, style: Style = switches.风格): boolean {
  return switches.块[style]?.[String(num)] !== false;
}

/** 某个风格下设置某个块。style 的含义同 isBlockOn。 */
export function setBlock(switches: Switches, num: number, value: boolean, style: Style = switches.风格): void {
  const map = (switches.块[style] ??= {});
  if (value) {
    delete map[String(num)];
  } else {
    map[String(num)] = false;
  }
}
