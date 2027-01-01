// language: TypeScript, file: src/switches.ts, runtime: Node 18+, target: pi extension host
// 开关文件：~/.pi/agent/pi-purge/sections.json
//   风格: "原版" | "neko"                       —— 当前用哪套 SYSTEM
//   块: { "<风格>": { "<编号>": false } }       —— 只记与默认值不同的：默认开的块记 false，默认关的块记 true
//   伪造聊天: { "<风格>": { "<键>": true } }      —— 按风格各一套，只记显式 true，缺键视为关
//   旧文件里扁平的 `伪造聊天: { 键: true }` 按当前风格迁移读入，下次保存即转成分层。
// 文件不存在 / 解析失败 / 少键 → 块按各自默认（默认开的开、默认关的关）、伪造聊天全关，风格回落「原版」。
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
  /** 风格 → 编号 → 是否开。稀疏：只记与默认值不同的值（默认开的块记 false，默认关的块记 true）。 */
  块: Record<string, Record<string, boolean>>;
  /** 风格 → 开关键 → 是否开。两套伪造聊天各自独立，互不影响。 */
  伪造聊天: Record<Style, Record<FakeChatSwitch, boolean>>;
};

/**
 * 取某个风格的伪造聊天开关（规范化：每个键都存在，缺键填 false）。
 *
 * 关了的键在落盘时会被删掉，直接返回原始 map 会让键变成 undefined；
 * 这里统一补全，调用方拿到的永远是「每个键都有值」的完整开关表。
 */
export function fakeChatOf(switches: Switches, style: Style): Record<FakeChatSwitch, boolean> {
  // 落盘是稀疏的（只记 true），读进来可能整个分区都没有；先建空表再逐键补全。
  const map = (switches.伪造聊天[style] ??= {} as Record<FakeChatSwitch, boolean>);
  for (const key of FAKE_CHAT_KEYS) {
    if (map[key] !== true) {
      map[key] = false;
    }
  }
  return map;
}

/** 某个风格的伪造聊天开关是不是开。 */
export function fakeChatOn(switches: Switches, key: FakeChatSwitch, style: Style): boolean {
  return fakeChatOf(switches, style)[key] === true;
}

/** 设置某个风格的一个伪造聊天开关。value 为 false 时删键（缺键即关）。 */
export function setFakeChat(switches: Switches, key: FakeChatSwitch, value: boolean, style: Style): void {
  // 稀疏写入：开才落键，关就删键；空分区同样先建空表。
  const map = (switches.伪造聊天[style] ??= {} as Record<FakeChatSwitch, boolean>);
  if (value) {
    map[key] = true;
  } else {
    delete map[key];
  }
}

/** 某个风格的伪造聊天整组设置（fake-on / fake-off 用）。 */
export function setAllFakeChat(switches: Switches, value: boolean, style: Style): void {
  for (const key of FAKE_CHAT_KEYS) {
    setFakeChat(switches, key, value, style);
  }
}

export function switchPath(): string {
  return path.join(purgeHome(), "sections.json");
}

/** 伪造聊天默认配置：两套风格各自全关（旧文本 A/B 见 test/archive/fake-chat-ab.md）。 */
function defaultFakeChat(): Record<FakeChatSwitch, boolean> {
  const fakeChat = {} as Record<FakeChatSwitch, boolean>;
  for (const key of FAKE_CHAT_KEYS) {
    fakeChat[key] = false;
  }
  return fakeChat;
}

/** 默认配置：风格原版、块按各自默认（空表）、伪造聊天两套全关。 */
export function defaultSwitches(): Switches {
  return {
    风格: "原版",
    块: {},
    伪造聊天: { 原版: defaultFakeChat(), neko: defaultFakeChat() },
  };
}

/** 把 `块` 字段里的布尔值读进 out.块（默认开的块记 false，默认关的块记 true）。 */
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
      if (typeof on === "boolean") {
        (out.块[key] ??= {})[num] = on;
      }
    }
  }
}

/**
 * 判断 `伪造聊天` 字段是不是旧的扁平格式：值里直接出现开关键名（协议段 / pairN / thinking）。
 */
function isFlatFakeChat(rawMap: Record<string, unknown>): boolean {
  for (const key of FAKE_CHAT_KEYS) {
    if (rawMap[key] !== undefined) {
      return true;
    }
  }
  return false;
}

/** 把一份「键 → 值」的开关表里显式 true 的项写进目标表，其余保持不动。 */
function copyTrueSwitches(source: Record<string, unknown>, target: Record<FakeChatSwitch, boolean>): void {
  for (const key of FAKE_CHAT_KEYS) {
    if (source[key] === true) {
      target[key] = true;
    }
  }
}

/**
 * 把 `伪造聊天` 字段读进 out.伪造聊天（按风格分层）。
 *
 * 两种格式都认：
 * - 分层 `{ 原版: {...}, neko: {...} }`：按风格写入，只记显式 true；
 * - 旧扁平 `{ 协议段: true }`：整份按「当前风格」迁移读入（由调用方传 style）。
 */
function readFakeChatSwitches(raw: unknown, out: Switches, style: Style): void {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;

  const rawMap = raw as Record<string, unknown>;

  // 旧扁平格式：整份按当前风格迁移，下次保存时自动转成分层格式。
  if (isFlatFakeChat(rawMap)) {
    copyTrueSwitches(rawMap, out.伪造聊天[style]);
    return;
  }

  // 分层格式：逐个分区读取，只认「原版」和「neko」两个风格名，其余键忽略。
  for (const [styleName, value] of Object.entries(rawMap)) {
    if (styleName !== "原版" && styleName !== "neko") continue;
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;

    copyTrueSwitches(value as Record<string, unknown>, out.伪造聊天[styleName]);
  }
}

/** 读开关文件；块缺键按各自默认（默认开的开、默认关的关），伪造聊天缺键视为关，风格回落「原版」。 */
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
  readFakeChatSwitches(parsed?.伪造聊天, out, out.风格);
  return out;
}

/**
 * 落盘：块只写与默认值不同的值（默认开的块写 false，默认关的块写 true）；
 * 伪造聊天按风格分层，每套只写显式 true，缺键即关。
 * 两套风格都写，保证往返一致（loadSwitches 会给两套都填全键）。
 */
export function saveSwitches(switches: Switches): void {
  const blocks: Record<string, Record<string, boolean>> = {};
  for (const [style, map] of Object.entries(switches.块)) {
    const values: Record<string, boolean> = {};
    for (const [num, on] of Object.entries(map)) {
      if (typeof on === "boolean") {
        values[num] = on;
      }
    }
    if (Object.keys(values).length > 0) {
      blocks[style] = values;
    }
  }

  const fakeChat: Record<string, Record<string, boolean>> = {};
  for (const style of STYLES) {
    const map = fakeChatOf(switches, style);
    const on: Record<string, boolean> = {};
    for (const [key, value] of Object.entries(map)) {
      if (value === true) {
        on[key] = true;
      }
    }
    if (Object.keys(on).length > 0) {
      fakeChat[style] = on;
    }
  }

  const payload = { 风格: switches.风格, 块: blocks, 伪造聊天: fakeChat };
  atomicWrite(switchPath(), `${JSON.stringify(payload, null, 2)}\n`);
}

/**
 * 默认关的块 id：缺键视为关，显式 true 才开。
 *
 * 其余块默认开（缺键视为开，显式 false 才关）——默认开是块开关板的老规矩，
 * 只有明确要求「默认关」的块才列在这里。id 不传时按默认开算。
 */
const DEFAULT_OFF_BLOCK_IDS: ReadonlySet<string> = new Set(["DELIVERY_REMINDER"]);

/** 某个块 id 的默认开关：在默认关表里的为 false，其余为 true。 */
function defaultBlockOn(id: string): boolean {
  return !DEFAULT_OFF_BLOCK_IDS.has(id);
}

/**
 * 某个风格下某个块是否开。块数由文件决定，不写死上限。
 *
 * id 用来查这一块的默认值（默认关的块缺键视为关）；不传 id 时按默认开算，和旧行为一致。
 * style 不传时用 switches.风格（用户选的那个）。
 * 风格文件不在、实际回落成另一套提示词时，调用方要把「实际生效的风格」传进来，
 * 否则会拿另一个风格的开关去套这套提示词的块。
 */
export function isBlockOn(switches: Switches, num: number, style: Style = switches.风格, id = ""): boolean {
  const stored = switches.块[style]?.[String(num)];
  return stored === undefined ? defaultBlockOn(id) : stored;
}

/**
 * 某个风格下设置某个块。style / id 的含义同 isBlockOn。
 * 稀疏写入：值和默认值相同就删键，不同才落盘（默认关的块打开时存 true）。
 */
export function setBlock(switches: Switches, num: number, value: boolean, style: Style = switches.风格, id = ""): void {
  const map = (switches.块[style] ??= {});
  if (value === defaultBlockOn(id)) {
    delete map[String(num)];
  } else {
    map[String(num)] = value;
  }
}
