// language: TypeScript, file: src/util.ts, runtime: Node 18+, target: pi extension host
import fs from "node:fs";
import path from "node:path";

/** 建目录。失败不抛：真正写入时才会报出有用的错误。 */
export function ensureDir(dir: string): void {
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch {
    /* 目录已存在或父级不可写 */
  }
}

/** 读文本文件。读不到返回空串，让调用方按「没有配置」处理。 */
export function readTextFile(filePath: string): string {
  try {
    return fs.readFileSync(filePath, "utf8");
  } catch {
    return "";
  }
}

/** 先写临时文件再改名：pi 可能正在读同一路径，半截文件比写失败更糟。 */
export function atomicWrite(filePath: string, content: string): void {
  ensureDir(path.dirname(filePath));
  const tempPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tempPath, content, "utf8");
  fs.renameSync(tempPath, filePath);
}
