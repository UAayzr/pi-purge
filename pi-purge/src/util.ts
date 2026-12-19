// language: TypeScript, file: src/util.ts, runtime: Node 18+, target: pi extension host
import fs from "node:fs";
import path from "node:path";

export function ensureDir(dir: string): void {
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch {
    /* 目录已存在或父级不可写，交给后面真实写入报错 */
  }
}

export function readTextFile(fp: string): string {
  try {
    return fs.readFileSync(fp, "utf8");
  } catch {
    return "";
  }
}

export function exists(fp: string): boolean {
  try {
    return fs.existsSync(fp);
  } catch {
    return false;
  }
}

/** 先写临时文件再 rename：pi 可能正在读同一路径，半截文件比失败更糟。 */
export function atomicWrite(fp: string, content: string): void {
  ensureDir(path.dirname(fp));
  const tmp = `${fp}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, content, "utf8");
  fs.renameSync(tmp, fp);
}

export function stampOf(d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export function clampCount(value: unknown, fallback = 2, max = 10): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(max, Math.trunc(n)));
}

/** 从一个 assistant message 的 content 里抽纯文本。 */
export function messageText(message: unknown): string {
  if (!message || typeof message !== "object") return "";
  const m = message as { role?: string; content?: unknown };
  if (Array.isArray(m.content)) {
    return m.content
      .map((part) => {
        if (!part || typeof part !== "object") return "";
        const p = part as { type?: string; text?: string };
        return p.type === "text" && typeof p.text === "string" ? p.text : "";
      })
      .join("\n");
  }
  if (typeof m.content === "string") return m.content;
  return "";
}
