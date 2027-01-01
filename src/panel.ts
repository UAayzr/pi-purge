// language: TypeScript, file: src/panel.ts, runtime: Node 18+, target: pi extension host
// 开关板的纯逻辑：行模型、草稿、勾选、批量、切风格、改动计数、光标与视口。
//
// 这个文件不 import pi-tui / pi-coding-agent，所以测试能直接加载它。
// 渲染和按键在 menu.ts，由 menu.ts 调用这里导出的函数。
//
// 草稿就是一份 Switches 副本：面板里的所有操作都只改草稿，
// Enter 时由 commands.ts 一次性 saveSwitches；面板自己从不落盘，Esc 就是什么都不写。
import { activeStyleBlocks, type SysBlock } from "./blocks.ts";
import { FAKE_EN, FAKE_LABELS, fakeChatSizes } from "./fake-names.ts";
import {
  FAKE_CHAT_KEYS,
  STYLES,
  fakeChatOf,
  fakeChatOn,
  isBlockOn,
  setBlock,
  setFakeChat,
  type FakeChatSwitch,
  type Style,
  type Switches,
} from "./switches.ts";

/**
 * 面板里的一行。
 *
 * 分组标题也算一行（kind: "group"），这样视口、鼠标命中、过滤全都用同一套下标，
 * 不用为标题另开一套定位逻辑。
 */
export type PanelRow =
  | { kind: "style"; label: string }
  | { kind: "group"; label: string }
  | { kind: "block"; num: number; id: string; label: string; chars: number }
  | { kind: "fake"; key: FakeChatSwitch; label: string; chars: number };

/**
 * 复制一份开关配置当草稿。
 *
 * 必须深拷贝：Switches.块 是「风格 → 编号 → 是否开」两层 map，
 * 而 switches.ts 的 setBlock 是原地 delete / 赋值。浅拷贝会让草稿和调用方共享内层 map，
 * 这样即使面板按 Esc 取消，调用方那份配置也已经被改了。
 */
export function newDraft(sw: Switches): Switches {
  return structuredClone(sw);
}

/** 这一行有没有开关可勾。风格行和分组标题没有。 */
export function isTogglable(row: PanelRow): boolean {
  return row.kind === "block" || row.kind === "fake";
}

/**
 * 这一行在草稿里是不是开的。风格行和分组标题没有开关，一律 false。
 *
 * style 必须是这批行实际来自的风格（activeStyleBlocks 返回的 style），不能省：
 * 风格文件不在时行来自回落后的提示词，而开关默认按 draft.风格 读写，
 * 不传 style 就会拿另一个风格的开关去套这批块。
 */
export function isRowOn(draft: Switches, row: PanelRow, style: Style): boolean {
  if (row.kind === "block") {
    return isBlockOn(draft, row.num, style, row.id);
  }
  if (row.kind === "fake") {
    return draft.伪造聊天[style]?.[row.key] === true;
  }
  return false;
}

/** 翻转一行。风格行和分组标题没有开关，翻转是空操作。style 的含义同 isRowOn。 */
export function toggleRow(draft: Switches, row: PanelRow, style: Style): void {
  if (row.kind === "block") {
    setBlock(draft, row.num, !isBlockOn(draft, row.num, style, row.id), style, row.id);
    return;
  }
  if (row.kind === "fake") {
    setFakeChat(draft, row.key, !fakeChatOn(draft, row.key, style), style);
  }
}

/** 当前风格的全部块一次打开或关闭。块和分区都按实际生效的风格取。 */
export function setAllBlocks(draft: Switches, value: boolean): void {
  const { blocks, style } = activeStyleBlocks(draft.风格);
  for (const block of blocks) {
    setBlock(draft, block.num, value, style, block.id);
  }
}

/** 某个风格的伪造聊天整组翻转：本来就全开就全关，否则全开。 */
export function flipFakeChat(draft: Switches, style: Style = draft.风格): void {
  const map = fakeChatOf(draft, style);
  let allOn = true;
  for (const key of FAKE_CHAT_KEYS) {
    if (map[key] !== true) {
      allOn = false;
      break;
    }
  }
  for (const key of FAKE_CHAT_KEYS) {
    setFakeChat(draft, key, !allOn, style);
  }
}

/**
 * 在可用风格里往一个方向切一格，到头就绕回来。
 *
 * 只从 STYLES 里取：saveSwitches 会把 `风格` 原样写盘、不做校验，
 * 写进一个非法值的话，下次 loadSwitches 会静默回落到原版。
 */
export function cycleStyle(draft: Switches, dir: 1 | -1): void {
  const index = STYLES.indexOf(draft.风格);
  const next = (index + dir + STYLES.length) % STYLES.length;
  draft.风格 = STYLES[next] as Style;
}

/** 这一行拿哪些文字去跟过滤词比。大小写不敏感的子串匹配。 */
function matchTextOf(row: PanelRow): string {
  if (row.kind === "block") {
    return `${row.label} ${row.num} §${row.id}`;
  }
  if (row.kind === "fake") {
    return `${row.label} ${row.key} ${FAKE_EN[row.key]}`;
  }
  return "";
}

/**
 * 按草稿造出面板的行。
 *
 * query 非空时只留匹配的块行和伪造行；风格行永远保留，方便随时切风格；
 * 某一组没有任何行剩下时，就不插那个分组标题。
 * blocks 可以由调用方传入（面板每次重建只读一次盘），不传就自己读。
 */
export function buildRows(
  draft: Switches,
  query = "",
  blocks?: SysBlock[],
  style?: Style,
): PanelRow[] {
  const active = blocks && style ? { blocks, style } : activeStyleBlocks(draft.风格);
  const useBlocks = blocks ?? active.blocks;
  const useStyle = style ?? active.style;
  const needle = query.trim().toLowerCase();
  // 字数按实际生效的风格算（风格文件不在时用回落后的风格），只有打开的对才把 thinking 计入「伪造思考」那一行。
  const sizes = fakeChatSizes(fakeChatOf(draft, useStyle), useStyle);
  const rows: PanelRow[] = [{ kind: "style", label: "风格" }];

  const blockRows: PanelRow[] = [];
  for (const block of useBlocks) {
    const row: PanelRow = { kind: "block", num: block.num, id: block.id, label: block.title, chars: block.chars };
    if (needle === "" || matchTextOf(row).toLowerCase().includes(needle)) {
      blockRows.push(row);
    }
  }
  if (blockRows.length > 0) {
    rows.push({ kind: "group", label: "提示词块" });
    rows.push(...blockRows);
  }

  const fakeRows: PanelRow[] = [];
  for (const key of FAKE_CHAT_KEYS) {
    const row: PanelRow = { kind: "fake", key, label: FAKE_LABELS[key], chars: sizes[key] };
    if (needle === "" || matchTextOf(row).toLowerCase().includes(needle)) {
      fakeRows.push(row);
    }
  }
  if (fakeRows.length > 0) {
    rows.push({ kind: "group", label: "伪造聊天" });
    rows.push(...fakeRows);
  }

  return rows;
}

/**
 * 草稿相对原配置改了几项。
 *
 * 风格算一项；伪造聊天按风格、逐个键算；块按风格、逐个编号算。
 * 块比「原始存储值」：缺键 = 默认；默认开的块存 false，默认关的块存 true，值不同算一项。
 * 伪造聊天只比「是不是显式 true」——缺键和 false 都等价于关。
 */
export function countChanges(original: Switches, draft: Switches): number {
  let changes = 0;
  if (original.风格 !== draft.风格) {
    changes += 1;
  }

  // 一套配置可能只写了某几个风格的伪造聊天，所以两边出现过的风格都要比。
  const fakeStyles = new Set([...Object.keys(original.伪造聊天), ...Object.keys(draft.伪造聊天)]);
  for (const style of fakeStyles) {
    const before = fakeChatOf(original, style as Style);
    const after = fakeChatOf(draft, style as Style);
    for (const key of FAKE_CHAT_KEYS) {
      const wasOn = before[key] === true;
      const isOn = after[key] === true;
      if (wasOn !== isOn) {
        changes += 1;
      }
    }
  }

  // 一份配置可能只写了某几个风格的块，所以两边出现过的风格都要比。
  const styleNames = new Set([...Object.keys(original.块), ...Object.keys(draft.块)]);
  for (const style of styleNames) {
    const before = original.块[style] ?? {};
    const after = draft.块[style] ?? {};
    const nums = new Set([...Object.keys(before), ...Object.keys(after)]);
    for (const num of nums) {
      // 块稀疏存的是「与默认值不同的值」：默认开的块存 false，默认关的块存 true，缺键 = 默认。
      if (before[num] !== after[num]) {
        changes += 1;
      }
    }
  }
  return changes;
}

/**
 * 底栏要显示的汇总：开和关各几条，以及当前开着的项合计多少字。
 * 合计等于这一轮真正注入的量：各行字数按当前开关状态算过（见 fakeChatSizes）。
 */
export function summarize(draft: Switches, rows: PanelRow[], style: Style): { on: number; off: number; chars: number } {
  let on = 0;
  let off = 0;
  let chars = 0;
  for (const row of rows) {
    if (row.kind !== "block" && row.kind !== "fake") {
      continue;
    }
    if (isRowOn(draft, row, style)) {
      on += 1;
      chars += row.chars;
    } else {
      off += 1;
    }
  }
  return { on, off, chars };
}

/**
 * 从 cursor 出发，往 delta 方向挪 delta 条可勾选的行；跳过分组标题，到头绕回来。
 *
 * delta 是「挪几条可勾选的行」，不是行下标：一次翻一屏时跳过的标题不算步数。
 * delta 为 0 时只把光标夹回可勾选的行；一条可勾选的行都没有时返回 0。
 */
export function moveCursor(rows: PanelRow[], cursor: number, delta: number): number {
  const total = rows.length;
  if (total === 0) {
    return 0;
  }
  if (delta === 0) {
    return clampCursor(rows, cursor);
  }

  const step = delta > 0 ? 1 : -1;
  // 步数封顶到总行数：再多的步数绕回来也是同一批行。
  let remaining = Math.min(Math.abs(delta), total);
  let at = cursor;

  // 最多绕 total 格一定回到起点，不会死循环。
  for (let hopped = 0; hopped < total; hopped += 1) {
    at = (at + step + total) % total;
    if (rows[at].kind === "group") {
      continue;
    }
    remaining -= 1;
    if (remaining === 0) {
      return at;
    }
  }
  return 0;
}

/** 第一条 / 最后一条可勾选的行。过滤到只剩分组标题时返回 0。 */
export function edgeCursor(rows: PanelRow[], end: "first" | "last"): number {
  const total = rows.length;
  if (total === 0) {
    return 0;
  }

  if (end === "first") {
    for (let i = 0; i < total; i += 1) {
      if (rows[i].kind !== "group") {
        return i;
      }
    }
    return 0;
  }

  for (let i = total - 1; i >= 0; i -= 1) {
    if (rows[i].kind !== "group") {
      return i;
    }
  }
  return 0;
}

/**
 * 把光标夹回一条可勾选的行上。
 *
 * 过滤后行数变了、光标越界时要夹；落在分组标题上时往后找，找不到再往前 ——
 * 分组标题不画光标标记，光标停在标题上等于屏幕上没有光标。
 */
export function clampCursor(rows: PanelRow[], cursor: number): number {
  if (rows.length === 0) {
    return 0;
  }

  const at = Math.min(Math.max(cursor, 0), rows.length - 1);
  if (rows[at].kind !== "group") {
    return at;
  }

  for (let i = at + 1; i < rows.length; i += 1) {
    if (rows[i].kind !== "group") {
      return i;
    }
  }
  for (let i = at - 1; i >= 0; i -= 1) {
    if (rows[i].kind !== "group") {
      return i;
    }
  }
  return 0;
}

/**
 * 算滚动量，保证光标行在视口里：光标在上面就往上滚，在下面就往下滚。
 * 最后夹到合法范围，所以总行数比视口还少时永远是 0。
 */
export function scrollToKeepVisible(scroll: number, cursor: number, total: number, height: number): number {
  const maxScroll = Math.max(0, total - height);

  let next = scroll;
  if (cursor < scroll) {
    next = cursor;
  } else if (cursor >= scroll + height) {
    next = cursor - height + 1;
  }

  return Math.min(Math.max(next, 0), maxScroll);
}
