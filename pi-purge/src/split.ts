// language: TypeScript, file: src/split.ts, runtime: Node 18+, target: pi extension host
// 把 SYSTEM.md 这种「一整块 preamble」按 § 标题切成可独立 diff 的命名 section。
// 渲染顺序 = sections 插入序（system-prompt.js buildSystemPromptSections），所以拆块是重排的前置条件。

/** 一个块：id 是 § 后面的编号（"0" / "0b" / "A" / "C"），text 是含标题的原文。 */
export type Block = {
  id: string;
  /** 合法 section 名，例如 purge_s0b；前言块为 "preamble_head"。 */
  name: string;
  text: string;
};

const HEADING = /^§([0-9A-Za-z]+)/;

/** 与 pi 的 SYSTEM_PROMPT_SECTION_NAME 同一条约束：小写字母开头，只含小写/数字/下划线/连字符。 */
const SECTION_NAME = /^[a-z][a-z0-9_-]*$/;

/**
 * 按行首 `§<id>` 切块。标题行前的正文（文件开头的 "You are UAayzr Code..."）算第一块。
 * 行首的 `§` 只认第一列，正文里的 `§0b` 引用不会被误切。
 */
export function splitSections(text: string): Block[] {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const blocks: Block[] = [];
  let current: { id: string; lines: string[] } | null = null;
  const head: string[] = [];

  for (const line of lines) {
    const m = HEADING.exec(line);
    if (m) {
      if (current) blocks.push({ id: current.id, name: sectionName(current.id), text: current.lines.join("\n").trimEnd() });
      current = { id: m[1], lines: [line] };
    } else if (current) {
      current.lines.push(line);
    } else {
      head.push(line);
    }
  }
  if (current) blocks.push({ id: current.id, name: sectionName(current.id), text: current.lines.join("\n").trimEnd() });

  const headText = head.join("\n").trim();
  if (headText) blocks.unshift({ id: "head", name: "preamble_head", text: headText });
  return blocks;
}

/** §0b → purge_s0b，§C → purge_sc。全是合法 section 名（不含 preamble）。 */
export function sectionName(id: string): string {
  const cleaned = id.toLowerCase().replace(/[^a-z0-9]/g, "");
  const name = `purge_s${cleaned || "x"}`;
  return SECTION_NAME.test(name) ? name : "purge_sx";
}

/** 从块数组里丢掉指定 id 的块（默认丢 §C —— persona 锚点的旧位置）。 */
export function dropSection(blocks: Block[], id = "C"): Block[] {
  return blocks.filter((b) => b.id !== id);
}

/** 找回指定 id 的块。 */
export function findSection(blocks: Block[], id: string): Block | undefined {
  return blocks.find((b) => b.id === id);
}

/** 拼回一整段文本（preamble 用）。 */
export function joinSections(blocks: Block[]): string {
  return blocks.map((b) => b.text).join("\n\n");
}

/** 块清单，给 /purge status 与 /purge preview 看。 */
export function blockSummary(blocks: Block[]): Array<{ name: string; id: string; chars: number }> {
  return blocks.map((b) => ({ name: b.name, id: b.id, chars: b.text.length }));
}
