// language: TypeScript, file: src/config.ts, runtime: Node 18+, target: pi extension host
// 两个路径：agentDir() = pi 的配置目录（SYSTEM.md 在这里）；purgeHome() = 本插件的运行目录（sections.json）。
import os from "node:os";
import path from "node:path";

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
