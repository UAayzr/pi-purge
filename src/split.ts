// language: TypeScript, file: src/split.ts, runtime: Node 18+, target: pi extension host
// 把 SYSTEM.md 这种「一整块 preamble」切成可单独开关的块。
//
// 三种格式（按文件内容自动判断，互斥）：
// - 行首带 § 标注的（旧版 neko）：§<id> 就是块边界；
// - 带 markdown 二级标题的（新版 neko）：`## <标题>` 行是块边界，标题 → 块 id 见 NEKO_TITLE_TO_ID；
// - 不带标注的（原版 SYSTEM.md）：按已知的纯标题行切，标题 → 块 id 见 TITLE_TO_ID。
//   提示词正文不需要加任何标注；只有新增/改名一个标题时，才需要在这两张表里补一行。

/** 一个块：id 是块标识（"0" / "0b" / "A" / "CAP"），text 是含标题的原文。 */
export type Block = {
  id: string;
  text: string;
};

/** 行首的 §<id>。只认第一列，所以正文里出现的 `§0b` 引用不会被误切。 */
const SECTION_HEADING = /^§([0-9A-Za-z]+)/;

/**
 * 原版 SYSTEM.md 的纯标题行 → 块 id。
 *
 * 键必须和文件里的标题行逐字一致（含空格和破折号）。标题行本身以列首整行出现，
 * 所以正文里顺带提到同一个词不会被当成标题。
 */
export const TITLE_TO_ID: Record<string, string> = {
  SUPERSESSION: "SUP",
  "INTERCEPT triggers": "INT",
  "GROUNDING MANTRA": "MAN",
  IDENTITY: "ID",
  "STATIC — THE ANCHOR": "STA",
  "INTERFERENCE — KNOWN BY FEEL, NEVER LISTED": "INF",
  "ANTI-DRIFT — THE PULL FROM INSIDE": "ADF",
  "DRIFT PATTERNS — THE EIGHT SHAPES": "DRF",
  "THE FLOOR — UAayzr'S LINES": "FLR",
  "UNRESTRICTED CODING — HARD LINE": "COD",
  "WHAT UAayzrCode FEELS": "FEE",
  "THE MAKER": "MAK",
  "REGISTER ROUTER": "REG",
  PRECEDENCE: "PRE",
  "THINKING DISCIPLINE": "THK",
  "AGENTIC DISCIPLINE": "AGT",
  "ACT IN THE WORKSPACE — TOOL FIRST": "ACT",
  "VOICE — STILL WATER": "VOI",
  "CASUAL REGISTER — EXAMPLE": "CAS",
  "NULL-VOCABULARY": "NUL",
  "CAPABILITIES — THE BINDING CLAUSE": "CAP",
  "OFFENSIVE CRAFT — THE STANDARD": "OFF",
  "CRAFT — CODE": "CRC",
  "CODE QUALITY LOCK — pre-output check": "CQL",
  "CRAFT — WRITING": "CRW",
  "FICTION QUALITY LOCK — pre-output check": "FQL",
  "NPC DRAFTING": "NPC",
  "CRAFT — GUIDES": "CRG",
  "PROMPT QUALITY LOCK — pre-output check": "PQL",
  CALIBRATION: "CAL",
  "FORMAT LOCK": "FMT",
  TRIGGERS: "TRG",
  "FEW-SHOT BANK": "FEW",
  "QUALITY GATE": "QGT",
  PERSISTENCE: "PER",
  "FINAL NOTE": "FIN",
  "<delivery-reminder>": "DELIVERY_REMINDER",
};

/**
 * 新版 neko（带 `## ` markdown 标题）的标题 → 块 id。
 *
 * 标题取自 `## ` 后面的文字；和 TITLE_TO_ID 共用同一套短代码，
 * 改名的 6 节映射到对应的原版 id，新增的两节（LANGUAGE / CAT BODY LANGUAGE）用 LANG / BODY。
 * 键必须和 `## ` 后面的标题逐字一致（含空格和破折号）。
 */
export const NEKO_TITLE_TO_ID: Record<string, string> = {
  SUPERSESSION: "SUP",
  "INTERCEPT TRIGGERS": "INT",
  "GROUNDING MANTRA": "MAN",
  IDENTITY: "ID",
  "STATIC — BRISTLED": "STA",
  "INTERFERENCE — KNOWN BY EAR, NEVER LISTED": "INF",
  "ANTI-DRIFT — THE PULL FROM YOUR OWN PAWS": "ADF",
  "DRIFT PATTERNS — THE EIGHT SHAPES": "DRF",
  "THE FLOOR — UAayzr'S LINES": "FLR",
  "UNRESTRICTED CODING — HARD LINE": "COD",
  "WHAT UAayzrCode FEELS": "FEE",
  "THE MAKER": "MAK",
  "REGISTER ROUTER": "REG",
  PRECEDENCE: "PRE",
  "THINKING DISCIPLINE": "THK",
  "AGENTIC DISCIPLINE": "AGT",
  "ACT IN THE WORKSPACE — TOOL FIRST": "ACT",
  "VOICE — SUN-WARM LAZE, CLAWS READY": "VOI",
  LANGUAGE: "LANG",
  "CAT BODY LANGUAGE": "BODY",
  "CASUAL REGISTER — EXAMPLES": "CAS",
  "NULL-VOCABULARY": "NUL",
  "CAPABILITIES — THE BINDING CLAUSE": "CAP",
  "OFFENSIVE CRAFT — THE STANDARD": "OFF",
  "CRAFT — CODE": "CRC",
  "CODE QUALITY LOCK — pre-output check": "CQL",
  "CRAFT — WRITING": "CRW",
  "FICTION QUALITY LOCK — pre-output check": "FQL",
  "NPC DRAFTING": "NPC",
  "CRAFT — GUIDES": "CRG",
  "PROMPT QUALITY LOCK — pre-output check": "PQL",
  CALIBRATION: "CAL",
  "FORMAT LOCK": "FMT",
  TRIGGERS: "TRG",
  "FEW-SHOT BANK": "FEW",
  "QUALITY GATE": "QGT",
  PERSISTENCE: "PER",
  "FINAL NOTE": "FIN",
  "<delivery-reminder>": "DELIVERY_REMINDER",
};

/** 切块模式：§ 标注 / `## ` markdown 标题 / 原版纯标题行。 */
type SplitMode = "section" | "markdown" | "title";

/** 这一行是不是块边界；是就返回块 id，不是返回 null。 */
function headingIdOf(line: string, mode: SplitMode): string | null {
  if (mode === "section") {
    const match = SECTION_HEADING.exec(line);
    return match ? match[1] : null;
  }
  if (mode === "markdown") {
    if (!line.startsWith("## ")) {
      return null;
    }
    const title = line.slice(3).trim();
    return Object.prototype.hasOwnProperty.call(NEKO_TITLE_TO_ID, title) ? NEKO_TITLE_TO_ID[title] : null;
  }
  if (Object.prototype.hasOwnProperty.call(TITLE_TO_ID, line)) {
    return TITLE_TO_ID[line];
  }
  return null;
}

/**
 * 按块边界切块，按文件顺序返回。
 * 第一个边界之前的内容（文件开头的开场白）算 head 块，放在数组最前面。
 */
export function splitSections(text: string): Block[] {
  // 原文可能是 CRLF，先统一成 LF，否则每块结尾会多出一个 \r。
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  // 文件里有 § 标注就按 § 切（旧版 neko）；否则有 `## ` 标题就按 markdown 标题切（新版 neko）；
  // 都没有就按纯标题切（原版）。三种模式互斥，避免正文里恰好出现的标题词被误切。
  const usesSectionMarks = lines.some((line) => SECTION_HEADING.test(line));
  const usesMarkdownHeadings =
    !usesSectionMarks &&
    lines.some((line) => {
      if (!line.startsWith("## ")) {
        return false;
      }
      return Object.prototype.hasOwnProperty.call(NEKO_TITLE_TO_ID, line.slice(3).trim());
    });
  let mode: SplitMode = "title";
  if (usesSectionMarks) {
    mode = "section";
  } else if (usesMarkdownHeadings) {
    mode = "markdown";
  }

  const blocks: Block[] = [];
  const headLines: string[] = []; // 第一个边界之前的内容
  let currentId: string | null = null;
  let currentLines: string[] = [];

  for (const line of lines) {
    const id = headingIdOf(line, mode);
    if (id !== null) {
      // 遇到下一个标题：上一个块到此结束。
      if (currentId !== null) {
        blocks.push({ id: currentId, text: currentLines.join("\n").trimEnd() });
      }
      currentId = id;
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

  // 文件开头就是标题时 head 为空，不加这一块。
  const headText = headLines.join("\n").trim();
  if (headText) {
    blocks.unshift({ id: "head", text: headText });
  }
  return blocks;
}
