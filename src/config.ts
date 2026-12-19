// language: TypeScript, file: src/config.ts, runtime: Node 18+, target: pi extension host
// 三个路径：agentDir() = pi 的配置目录（SYSTEM 文件在这里）；purgeHome() = 本插件的运行目录（sections.json）；
// systemPromptFile() / systemPromptPath() = 风格 → 提示词文件。
import os from "node:os";
import path from "node:path";
import type { Style } from "./switches.ts";

/** PI_CODING_AGENT_DIR 覆盖配置目录，默认 ~/.pi/agent（与 pi 自身一致）。 */
export function agentDir(): string {
  const env = process.env.PI_CODING_AGENT_DIR?.trim();
  return env ? path.resolve(env) : path.join(os.homedir(), ".pi", "agent");
}

/** 本插件的运行目录：PI_PURGE_HOME 覆盖，否则 <agentDir>/pi-purge。 */
export function purgeHome(): string {
  const env = process.env.PI_PURGE_HOME?.trim();
  return env ? path.resolve(env) : path.join(agentDir(), "pi-purge");
}

/**
 * 风格 → 提示词文件名。
 * pi 的 discoverSystemPromptFile() 只认 `SYSTEM.md` 这个名字，所以 `SYSTEM.neko.md`
 * 放在同一个目录里也不会被 pi 自己加载 —— 只有本扩展按风格显式去读它。
 */
export function systemPromptFile(style: Style): string {
  return style === "neko" ? "SYSTEM.neko.md" : "SYSTEM.md";
}

export function systemPromptPath(style: Style): string {
  return path.join(agentDir(), systemPromptFile(style));
}
