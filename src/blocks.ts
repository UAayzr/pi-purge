// language: TypeScript, file: src/blocks.ts, runtime: Node 18+, target: pi extension host
// SYSTEM.md 的 25 块：0 = 开头那句（head），1..24 = 文件顺序的 § 块。
// 编号与 /purge 列表里给用户看的编号一致；assemble() 把 0 号放到最尾部。
import { splitSections, type Block } from "./split.ts";

export type SysBlock = {
  num: number;
  id: string;
  title: string;
  text: string;
  chars: number;
};

/** "§6  CAPABILITIES — THE CONTRACT" → "§6 CAPABILITIES — THE CONTRACT" */
function headingOf(text: string): string {
  const first = text.split("\n", 1)[0] ?? "";
  return first.replace(/\s+/g, " ").trim();
}

/** 把整份 SYSTEM.md 切成 25 块（0=head，1..24=§ 块，按文件顺序）。 */
export function splitSystem(text: string): SysBlock[] {
  const blocks: Block[] = splitSections(text);
  return blocks.map((b, i) => ({
    num: i,
    id: b.id,
    title: b.id === "head" ? "开头那句（放最尾）" : headingOf(b.text),
    text: b.text,
    chars: b.text.length,
  }));
}

/** 按开关拼回整段：1..24 原序在前，0 号（head）放最尾；关掉的块整块删掉。 */
export function assemble(blocks: SysBlock[], on: (num: number) => boolean): string {
  const parts: string[] = [];
  for (const b of blocks) {
    if (b.num === 0) continue;
    if (on(b.num)) parts.push(b.text);
  }
  const head = blocks.find((b) => b.num === 0);
  if (head && on(0)) parts.push(head.text);
  return parts.join("\n\n");
}

/** 编号 → 块（找不到返回 undefined）。 */
export function blockByNum(blocks: SysBlock[], num: number): SysBlock | undefined {
  return blocks.find((b) => b.num === num);
}
