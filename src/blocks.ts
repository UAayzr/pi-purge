// language: TypeScript, file: src/blocks.ts, runtime: Node 18+, target: pi extension host
// SYSTEM 文件的块：0 = 开头那句（head），1..N = 文件顺序的块（原版按标题行、新版 neko 按 `## ` 标题、旧版 neko 按 §）。
// 编号与 /purge list 里给用户看的编号一致；assemble() 把 0 号放到最尾部。
import fs from "node:fs";
import { systemPromptPath } from "./config.ts";
import { splitSections, type Block } from "./split.ts";
import type { Style } from "./switches.ts";

export type SysBlock = {
  num: number;
  id: string;
  title: string;
  text: string;
  chars: number;
};

/** 块标题：取块的第一行，去掉 markdown 标题前缀，把连续空白压成一个空格。 */
function headingOf(text: string): string {
  const firstLine = text.split("\n", 1)[0] ?? "";
  return firstLine.replace(/^##\s+/, "").replace(/\s+/g, " ").trim();
}

/** 把整份提示词切成块（0=head，1..N=§ 块，按文件顺序）。块数由文件决定。 */
export function splitSystem(text: string): SysBlock[] {
  const blocks: Block[] = splitSections(text);
  return blocks.map((block, index) => ({
    num: index,
    id: block.id,
    title: block.id === "head" ? "开头那句（放最尾）" : headingOf(block.text),
    text: block.text,
    chars: block.text.length,
  }));
}

/** 按开关拼回整段：1..N 原序在前，0 号（head）放最尾；关掉的块整块删掉。 */
export function assemble(blocks: SysBlock[], on: (num: number) => boolean): string {
  const parts: string[] = [];
  for (const block of blocks) {
    if (block.num !== 0 && on(block.num)) {
      parts.push(block.text);
    }
  }

  const head = blockByNum(blocks, 0);
  if (head && on(0)) {
    parts.push(head.text);
  }
  return parts.join("\n\n");
}

/** 编号 → 块（找不到返回 undefined）。 */
export function blockByNum(blocks: SysBlock[], num: number): SysBlock | undefined {
  return blocks.find((block) => block.num === num);
}

/** 读某个风格的块；文件不在 / 读不了返回空数组。 */
export function loadStyleBlocks(style: Style): SysBlock[] {
  try {
    return splitSystem(fs.readFileSync(systemPromptPath(style), "utf8"));
  } catch {
    return [];
  }
}

/**
 * 当前风格实际能用的块。风格文件不在（还没生成 / 被删）就回落原版 ——
 * 这一轮不能因为选了空风格就没有提示词。fellBack 告诉调用方要不要说明一句。
 */
export function activeStyleBlocks(style: Style): {
  blocks: SysBlock[];
  style: Style;
  fellBack: boolean;
} {
  const blocks = loadStyleBlocks(style);
  if (blocks.length > 0 || style === "原版") {
    return { blocks, style, fellBack: false };
  }
  return { blocks: loadStyleBlocks("原版"), style: "原版", fellBack: true };
}
