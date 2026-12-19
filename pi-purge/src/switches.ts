// language: TypeScript, file: src/switches.ts, runtime: Node 18+, target: pi extension host
// 开关文件：~/.pi/agent/pi-purge/sections.json
//   块: { "0".."24": boolean }   —— SYSTEM.md 的 25 个块
//   伪造聊天: { 协议段, 承诺轮1, 承诺轮2, 伪造思考 } —— 编号 25–28
// 文件不存在 / 解析失败 / 少键 → 全部视为 true（默认全开）。
import path from "node:path";
import { purgeHome } from "./config.ts";
import { atomicWrite, readTextFile } from "./util.ts";

export type FakeChatSwitch = "协议段" | "承诺轮1" | "承诺轮2" | "伪造思考";

export const FAKE_CHAT_KEYS: readonly FakeChatSwitch[] = ["协议段", "承诺轮1", "承诺轮2", "伪造思考"];

export const FAKE_CHAT_NUM: Record<FakeChatSwitch, number> = {
  协议段: 25,
  承诺轮1: 26,
  承诺轮2: 27,
  伪造思考: 28,
};

export type Switches = {
  块: Record<string, boolean>;
  伪造聊天: Record<FakeChatSwitch, boolean>;
};

export function switchPath(): string {
  return path.join(purgeHome(), "sections.json");
}

export function defaultSwitches(): Switches {
  const blocks: Record<string, boolean> = {};
  for (let i = 0; i <= 24; i += 1) blocks[String(i)] = true;
  return {
    块: blocks,
    伪造聊天: { 协议段: true, 承诺轮1: true, 承诺轮2: true, 伪造思考: true },
  };
}

/** 读开关文件；缺键/坏文件 → 视为 true。 */
export function loadSwitches(): Switches {
  const out = defaultSwitches();
  const raw = readTextFile(switchPath());
  if (!raw.trim()) return out;
  try {
    const obj = JSON.parse(raw) as { 块?: Record<string, unknown>; 伪造聊天?: Record<string, unknown> };
    const blocks = obj?.块;
    if (blocks && typeof blocks === "object") {
      for (let i = 0; i <= 24; i += 1) {
        if (blocks[String(i)] === false) out.块[String(i)] = false;
      }
    }
    const fc = obj?.伪造聊天;
    if (fc && typeof fc === "object") {
      for (const k of FAKE_CHAT_KEYS) {
        if (fc[k] === false) out.伪造聊天[k] = false;
      }
    }
  } catch {
    /* 坏文件 → 全开 */
  }
  return out;
}

export function saveSwitches(s: Switches): void {
  atomicWrite(switchPath(), `${JSON.stringify(s, null, 2)}\n`);
}

/** 编号 → 伪造聊天键（25–28），其它返回 null。 */
export function fakeChatKeyOfNum(num: number): FakeChatSwitch | null {
  for (const k of FAKE_CHAT_KEYS) {
    if (FAKE_CHAT_NUM[k] === num) return k;
  }
  return null;
}

/** 编号 0–24 → 块 key。 */
export function blockKeyOfNum(num: number): string | null {
  return num >= 0 && num <= 24 ? String(num) : null;
}
