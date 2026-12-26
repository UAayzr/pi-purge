// language: TypeScript, file: src/split.ts, runtime: Node 18+, target: pi extension host
// 把 SYSTEM.md 这种「一整块 preamble」按 § 标题切成可单独开关的块。

/** 一个块：id 是 § 后面的编号（"0" / "0b" / "A"），text 是含标题的原文。 */
export type Block = {
  id: string;
  text: string;
};

/** 行首的 §<id>。只认第一列，所以正文里出现的 `§0b` 引用不会被误切。 */
const HEADING = /^§([0-9A-Za-z]+)/;

/**
 * 按行首 `§<id>` 切块，按文件顺序返回。
 * 第一个 § 之前的内容（文件开头的 "You are Neko."）算 head 块，放在数组最前面。
 */
export function splitSections(text: string): Block[] {
  // 原文可能是 CRLF，先统一成 LF，否则每块结尾会多出一个 \r。
  const lines = text.replace(/\r\n/g, "\n").split("\n");

  const blocks: Block[] = [];
  const headLines: string[] = []; // 第一个 § 之前的内容
  let currentId: string | null = null;
  let currentLines: string[] = [];

  for (const line of lines) {
    const match = HEADING.exec(line);
    if (match) {
      // 遇到下一个标题：上一个块到此结束。
      if (currentId !== null) {
        blocks.push({ id: currentId, text: currentLines.join("\n").trimEnd() });
      }
      currentId = match[1];
      currentLines = [line];
    } else if (currentId === null) {
      headLines.push(line);
    } else {
      currentLines.push(line);
    }
  }
  // 循环结束时最后一个块还没推入。
  if (currentId !== null) {
    blocks.push({ id: currentId, text: currentLines.join("\n").trimEnd() });
  }

  // 文件开头就是 § 时 head 为空，不加这一块。
  const headText = headLines.join("\n").trim();
  if (headText) {
    blocks.unshift({ id: "head", text: headText });
  }
  return blocks;
}
