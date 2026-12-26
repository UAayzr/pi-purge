// language: TypeScript, file: src/config.ts, runtime: Node 18+, target: pi extension host
// 路径：agentDir() = pi 配置目录；purgeHome() = 开关目录；提示词默认随包内置。
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Style } from "./switches.ts";

/** 包根目录：src/config.ts 的上一级。提示词放在这里的 SYSTEM*.md。 */
const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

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

/** 提示词目录：默认插件包内；PI_PURGE_PROMPT_DIR 仅用于测试或高级自定义。 */
export function promptDir(): string {
  const env = process.env.PI_PURGE_PROMPT_DIR?.trim();
  return env ? path.resolve(env) : PACKAGE_ROOT;
}

/** 风格 → 包内提示词文件名。 */
export function systemPromptFile(style: Style): string {
  return style === "neko" ? "SYSTEM.neko.md" : "SYSTEM.md";
}

/** 默认读取插件包内的提示词，不再依赖 ~/.pi/agent/ 的同名文件。 */
export function systemPromptPath(style: Style): string {
  return path.join(promptDir(), systemPromptFile(style));
}
