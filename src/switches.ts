// language: TypeScript, file: src/switches.ts, runtime: Node 18+, target: pi extension host
// 开关文件：~/.pi/agent/pi-purge/sections.json
//   风格: "原版" | "neko"                      —— 当前用哪套 SYSTEM
//   块: { "<风格>": { "<编号>": false } }      —— 只记显式 false，缺键视为开
//   伪造聊天: { 协议段, 承诺轮1..5, 伪造思考 } —— 默认全关（70 次 A/B 的较优配置）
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

/** Style → 落盘用的键（就是 Style 本身）。 */
export function styleKey(style: Style): string {
  return style;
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

export const FAKE_CHAT_NUM: Record<FakeChatSwitch, number> = {
  协议段: 25,
  承诺轮1: 26,
  承诺轮2: 27,
  承诺轮3: 28,
  承诺轮4: 29,
  承诺轮5: 30,
  伪造思考: 31,
};

export type Switches = {
  风格: Style;
  /** 风格 → 编号 → 是否开。稀疏：只有显式 false 才落盘。 */
  块: Record<string, Record<string, boolean>>;
  伪造聊天: Record<FakeChatSwitch, boolean>;
};

export function switchPath(): string {
  return path.join(purgeHome(), "sections.json");
}

export function defaultSwitches(): Switches {
  return {
    风格: "原版",
    块: {},
    伪造聊天: {
      协议段: false,
      承诺轮1: false,
      承诺轮2: false,
      承诺轮3: false,
      承诺轮4: false,
      承诺轮5: false,
      伪造思考: false,
    },
  };
}

/** 只认 false：其它任何值（true / 缺 / 字符串）都当开。 */
function isOff(value: unknown): boolean {
  return value === false;
}

/** 读开关文件；块缺键视为开，伪造聊天缺键视为关，风格回落「原版」。 */
export function loadSwitches(): Switches {
  const out = defaultSwitches();
  const raw = readTextFile(switchPath());
  if (!raw.trim()) return out;
  try {
    const obj = JSON.parse(raw) as {
      风格?: unknown;
      人格?: unknown;
      块?: unknown;
      伪造聊天?: unknown;
    };

    const styleRaw = typeof obj?.风格 === "string" ? obj.风格 : typeof obj?.人格 === "string" ? obj.人格 : "";
    const style = resolveStyle(styleRaw);
    if (style) out.风格 = style;

    const blocks = obj?.块;
    if (blocks && typeof blocks === "object" && !Array.isArray(blocks)) {
      for (const [key, value] of Object.entries(blocks as Record<string, unknown>)) {
        if (typeof value === "boolean") {
          // 旧扁平格式：整份当作「原版」的
          if (isOff(value)) {
            (out.块["原版"] ??= {})[key] = false;
          }
        } else if (value && typeof value === "object" && !Array.isArray(value)) {
          for (const [num, on] of Object.entries(value as Record<string, unknown>)) {
            if (isOff(on)) (out.块[key] ??= {})[num] = false;
          }
        }
      }
    }

    const fc = obj?.伪造聊天;
    if (fc && typeof fc === "object" && !Array.isArray(fc)) {
      for (const k of FAKE_CHAT_KEYS) {
        // 默认关，所以只认显式 true；旧文件里的 false 也自然保持关。
        if ((fc as Record<string, unknown>)[k] === true) out.伪造聊天[k] = true;
      }
    }
  } catch {
    /* 坏文件 → 默认配置 */
  }
  return out;
}

/** 落盘：块只写显式 false；伪造聊天默认关，四个值都写明，开启状态才能往返。 */
export function saveSwitches(s: Switches): void {
  const blocks: Record<string, Record<string, boolean>> = {};
  for (const [style, map] of Object.entries(s.块)) {
    const off: Record<string, boolean> = {};
    for (const [num, on] of Object.entries(map)) {
      if (on === false) off[num] = false;
    }
    if (Object.keys(off).length > 0) blocks[style] = off;
  }
  const fake: Record<string, boolean> = {};
  for (const k of FAKE_CHAT_KEYS) {
    fake[k] = s.伪造聊天[k] === true;
  }
  const payload = { 风格: s.风格, 块: blocks, 伪造聊天: fake };
  atomicWrite(switchPath(), `${JSON.stringify(payload, null, 2)}\n`);
}

/** 当前风格下某个块是否开。块数由文件决定，不写死上限。 */
export function isBlockOn(s: Switches, num: number): boolean {
  return s.块[s.风格]?.[String(num)] !== false;
}

/** 当前风格下设置某个块。 */
export function setBlock(s: Switches, num: number, value: boolean): void {
  const map = (s.块[s.风格] ??= {});
  if (value) delete map[String(num)];
  else map[String(num)] = false;
}

/** 编号 → 伪造聊天键（25–31），其它返回 null。 */
export function fakeChatKeyOfNum(num: number): FakeChatSwitch | null {
  for (const k of FAKE_CHAT_KEYS) {
    if (FAKE_CHAT_NUM[k] === num) return k;
  }
  return null;
}

/** 编号 → 块 key（非负整数即可，块数由文件决定）。 */
export function blockKeyOfNum(num: number): string | null {
  return Number.isInteger(num) && num >= 0 ? String(num) : null;
}
