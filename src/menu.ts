// language: TypeScript, file: src/menu.ts, runtime: Node 18+, target: pi extension host
// /purge 的交互开关板：内联组件（替换编辑器区），Enter 保存、Esc 放弃。
//
// 状态逻辑全在 panel.ts，这个文件只管渲染、按键、鼠标和过滤输入框。
// 面板自己从不落盘 —— 它只把草稿交还给 commands.ts，由 commands.ts 决定写不写。
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
  Input,
  Key,
  decodePrintableKey,
  matchesKey,
  truncateToWidth,
  visibleWidth,
  type TuiMouseEvent,
  type TuiMouseEventResult,
} from "@earendil-works/pi-tui";
import { activeStyleBlocks } from "./blocks.ts";
import { noteOf } from "./block-notes.ts";
import { FAKE_NOTES } from "./fake-names.ts";
import {
  buildRows,
  clampCursor,
  cycleStyle,
  edgeCursor,
  flipFakeChat,
  isRowOn,
  isTogglable,
  moveCursor,
  newDraft,
  scrollToKeepVisible,
  setAllBlocks,
  summarize,
  toggleRow,
  type PanelRow,
} from "./panel.ts";
import type { Switches } from "./switches.ts";

/** 表头和表尾占掉几行：标题 + 两条分隔线 + 说明行 + 过滤行 + 汇总行 + 两行提示，再留一点余量。 */
const CHROME_LINES = 11;
/** 视口最少留几行，终端再矮也不低于这个数。 */
const MIN_VIEWPORT = 5;
/** 读不到终端高度时的兜底。 */
const FALLBACK_ROWS = 24;
/** 滚轮一格挪几行。 */
const WHEEL_LINES = 3;

// 按键提示分两行：写成一行要 95 列，80 列的终端里会把结尾的「/ 过滤」截掉。
const HINTS = [
  "Enter 保存 · Esc 取消 · ↑↓ 移动 · 空格 勾选 · ←→ 切风格",
  "a 全开 · d 全关 · f 伪造整组 · / 过滤",
];

/**
 * 打开开关板。
 *
 * 返回草稿（用户按了 Enter）或 null（按了 Esc）。
 * 非 TUI 模式直接返回 null —— rpc 模式下 ctx.ui.custom() 会返回 undefined。
 */
export async function openPanel(ctx: ExtensionContext, original: Switches): Promise<Switches | null> {
  if (ctx.mode !== "tui") {
    return null;
  }

  return await ctx.ui.custom<Switches | null>(
    (tui, theme, _keybindings, done) => {
      // ---- 状态 ----
      const draft = newDraft(original);
      const input = new Input({ prompt: "过滤：" });

      // 块和它们实际所属的风格。每次重建都重读一次提示词文件。
      // style 可能和 draft.风格 不同：风格文件不在时回落到原版，
      // 这时行来自原版，块开关也必须按原版分区读写。
      let active = activeStyleBlocks(draft.风格);
      let rows: PanelRow[] = buildRows(draft, "", active.blocks, active.style);
      let cursor = 0;
      let scroll = 0;
      let filtering = false;
      let focused = false;

      // 渲染结果的缓存，按「宽度 + 终端高度」判等。
      let cachedWidth: number | undefined;
      let cachedRows: number | undefined;
      let cachedLines: string[] | undefined;
      // 每条输出行对应哪个 row 下标；表头和表尾是 -1。鼠标点击靠它命中。
      let lineToRow: number[] = [];

      // ---- 派生量 ----

      function terminalRows(): number {
        return tui.terminal?.rows ?? FALLBACK_ROWS;
      }

      /** 视口能显示几行：终端高度扣掉表头表尾，但不少于下限、也不超过实际行数。 */
      function viewportHeight(): number {
        const available = terminalRows() - CHROME_LINES;
        return Math.max(MIN_VIEWPORT, Math.min(rows.length, available));
      }

      /** 状态变了：丢掉缓存，请 pi 重画。 */
      function refresh(): void {
        cachedLines = undefined;
        cachedWidth = undefined;
        tui.requestRender();
      }

      /** 草稿或过滤词变了之后：重建行，把光标夹回合法位置，再保证它在视口里。 */
      function rebuild(): void {
        active = activeStyleBlocks(draft.风格);
        rows = buildRows(draft, input.getValue(), active.blocks, active.style);
        cursor = clampCursor(rows, cursor);
        scroll = scrollToKeepVisible(scroll, cursor, rows.length, viewportHeight());
      }

      /** 把光标挪到指定位置（落不到可勾选的行上就夹回最近的），并让它留在视口里。 */
      function moveTo(next: number): void {
        cursor = clampCursor(rows, next);
        scroll = scrollToKeepVisible(scroll, cursor, rows.length, viewportHeight());
        refresh();
      }

      /** 进出过滤模式。clearQuery 为 true 时顺便清空查询。 */
      function setFiltering(value: boolean, clearQuery: boolean): void {
        filtering = value;
        if (clearQuery) {
          input.setValue("");
        }
        // 输入框的焦点跟着面板走：面板有焦点且正在过滤，输入框才算聚焦。
        input.focused = filtering && focused;
        rebuild();
        refresh();
      }

      // 过滤框自己的 Enter / Esc：只退出过滤，不关面板。
      input.onSubmit = () => setFiltering(false, false);
      input.onEscape = () => setFiltering(false, true);

      // ---- 按键 ----

      function handleInput(data: string): void {
        if (filtering) {
          handleFilterInput(data);
          return;
        }

        // 移动光标。
        if (matchesKey(data, Key.up)) {
          moveTo(moveCursor(rows, cursor, -1));
          return;
        }
        if (matchesKey(data, Key.down)) {
          moveTo(moveCursor(rows, cursor, 1));
          return;
        }
        if (matchesKey(data, Key.home)) {
          moveTo(edgeCursor(rows, "first"));
          return;
        }
        if (matchesKey(data, Key.end)) {
          moveTo(edgeCursor(rows, "last"));
          return;
        }
        if (matchesKey(data, Key.pageUp)) {
          moveTo(cursor - viewportHeight());
          return;
        }
        if (matchesKey(data, Key.pageDown)) {
          moveTo(cursor + viewportHeight());
          return;
        }

        // 保存 / 放弃。
        if (matchesKey(data, Key.enter)) {
          done(draft);
          return;
        }
        if (matchesKey(data, Key.escape)) {
          done(null);
          return;
        }

        // 勾选当前行。
        if (matchesKey(data, Key.space)) {
          toggleRow(draft, rows[cursor], active.style);
          rebuild();
          refresh();
          return;
        }

        // 切风格：只在风格行上有效。
        if (matchesKey(data, Key.left) || matchesKey(data, Key.right) || matchesKey(data, Key.tab)) {
          if (rows[cursor]?.kind !== "style") {
            return;
          }
          cycleStyle(draft, matchesKey(data, Key.left) ? -1 : 1);
          rebuild();
          refresh();
          return;
        }

        // 单字符命令不能只比 data === "a"：开了 Kitty 键盘协议的终端发的是 CSI-u 序列
        //（例如 a 是 "\x1b[97u"），matchesKey 认不出，decodePrintableKey 能解。
        const char = printableCharOf(data);
        if (char === "a" || char === "d") {
          setAllBlocks(draft, char === "a");
          rebuild();
          refresh();
          return;
        }
        if (char === "f") {
          flipFakeChat(draft, active.style);
          rebuild();
          refresh();
          return;
        }
        if (char === "/") {
          setFiltering(true, false);
        }
      }

      /** 过滤模式下的按键：上下键归面板，其余全交给输入框。 */
      function handleFilterInput(data: string): void {
        if (matchesKey(data, Key.up)) {
          moveTo(moveCursor(rows, cursor, -1));
          return;
        }
        if (matchesKey(data, Key.down)) {
          moveTo(moveCursor(rows, cursor, 1));
          return;
        }

        const before = input.getValue();
        input.handleInput(data);
        if (input.getValue() !== before) {
          rebuild();
          refresh();
        }
      }

      /** 这一下按键是哪个可打印字符；不是单个可打印字符时返回 undefined。 */
      function printableCharOf(data: string): string | undefined {
        const decoded = decodePrintableKey(data);
        if (decoded !== undefined) {
          return decoded;
        }
        if (data.length === 1 && data.charCodeAt(0) >= 32) {
          return data;
        }
        return undefined;
      }

      // ---- 鼠标 ----

      function handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
        // 滚轮挪的是光标，不是单独滚 scroll：render() 每次都会把 scroll 拉回「光标可见」，
        // 只改 scroll 会被立刻抹掉，视口一动不动。
        if (event.type === "wheel" && event.wheelDelta) {
          const before = cursor;
          const delta = event.wheelDelta < 0 ? -WHEEL_LINES : WHEEL_LINES;
          moveTo(moveCursor(rows, cursor, delta));
          return { handled: true, render: cursor !== before };
        }

        if (event.button !== "left") {
          return undefined;
        }
        const rowIndex = lineToRow[event.y];
        if (rowIndex === undefined || rowIndex < 0 || rowIndex >= rows.length) {
          return undefined;
        }

        if (event.type === "press") {
          // 点在分组标题上时，光标落到那一组的第一条 —— 标题不画光标标记，
          // 不夹的话光标会变成看不见的。
          moveTo(rowIndex);
          return { handled: true, focus: true };
        }

        if (event.type === "click") {
          // 勾不勾看的是被点的那一行（rowIndex），不是夹取之后的光标行：
          // 点分组标题时光标会落到该组第一条，标题本身不可勾，所以什么都不改。
          const clicked = rows[rowIndex];
          moveTo(rowIndex);
          if (isTogglable(clicked)) {
            toggleRow(draft, clicked, active.style);
          }
          rebuild();
          refresh();
          return { handled: true };
        }

        return undefined;
      }

      // ---- 渲染 ----

      /** 画一行。width 是面板可用的总列数。 */
      function renderRow(row: PanelRow, selected: boolean, width: number): string {
        const cursorMark = selected ? theme.fg("accent", "> ") : "  ";
        const color = selected ? "accent" : "text";

        if (row.kind === "style") {
          const body = `${cursorMark}风格  ◀ ${draft.风格} ▶`;
          const count = `${active.blocks.length} 块`;
          // 中文占两格，补白要按可见宽度算，不能用 .length。
          const pad = Math.max(1, width - visibleWidth(body) - visibleWidth(count));
          return theme.fg(color, body) + " ".repeat(pad) + theme.fg("dim", count);
        }

        if (row.kind === "group") {
          return theme.fg("dim", `  ── ${row.label} ──`);
        }

        const box = isRowOn(draft, row, active.style) ? "[x]" : "[ ]";
        let num = "  ";
        if (row.kind === "block") {
          num = String(row.num).padStart(2, " ");
        }
        const body = `${cursorMark}${box} ${num}  ${row.label}`;
        const chars = String(row.chars).padStart(5);
        const pad = Math.max(1, width - visibleWidth(body) - chars.length);
        return theme.fg(color, body) + " ".repeat(pad) + theme.fg("dim", chars);
      }

      /** 光标所在那一行的中文说明，底栏显示。没有说明时返回空串。 */
      function noteOfCursor(): string {
        const row = rows[cursor];
        if (!row) {
          return "";
        }
        if (row.kind === "style") {
          return "风格：← → 或 Tab 切换两套提示词";
        }
        if (row.kind === "group") {
          return row.label;
        }
        if (row.kind === "fake") {
          return FAKE_NOTES[row.key];
        }
        return noteOf(row.id);
      }

      function render(width: number): string[] {
        // 缓存按「宽度 + 终端高度」判等：pi-tui 的 resize 回调只调 requestRender()、不调 invalidate()，
        // 只改高度（拉高或压矮窗口）时宽度没变，只看宽度会一直命中旧缓存，视口不跟着重排。
        const termRows = terminalRows();
        if (cachedLines && cachedWidth === width && cachedRows === termRows) {
          return cachedLines;
        }

        const w = Math.max(1, width);
        const lines: string[] = [];
        const mapping: number[] = [];

        // 每条输出行都过一遍截断，同时记下它对应哪个 row。
        function push(text: string, rowIndex: number): void {
          lines.push(truncateToWidth(text, w));
          mapping.push(rowIndex);
        }

        // 风格文件不在时如实说：面板上摆的是原版的块，开关也按原版走。
        let title = `pi-purge 开关板 · 风格：${draft.风格}`;
        if (active.fellBack) {
          title += `（${draft.风格} 文件不在，改用${active.style}）`;
        }
        push(theme.fg("accent", title), -1);
        push(theme.fg("dim", "─".repeat(w)), -1);

        const height = viewportHeight();
        scroll = scrollToKeepVisible(scroll, cursor, rows.length, height);
        const end = Math.min(rows.length, scroll + height);
        for (let i = scroll; i < end; i += 1) {
          push(renderRow(rows[i], i === cursor, w), i);
        }

        push(theme.fg("dim", "─".repeat(w)), -1);

        // 光标行的中文说明：英文标题看不懂时，靠这一行知道这块管什么。
        const note = noteOfCursor();
        if (note !== "") {
          push(theme.fg("text", `  ${note}`), -1);
        }

        // 过滤行：正在过滤，或者过滤词还没清空时才画。
        const query = input.getValue();
        if (filtering || query !== "") {
          for (const line of input.render(w)) {
            push(line, -1);
          }
        }

        const stats = summarize(draft, rows, active.style);
        push(theme.fg("dim", `开 ${stats.on} / 关 ${stats.off} · 合计 ${stats.chars} 字`), -1);
        for (const hint of HINTS) {
          push(theme.fg("dim", hint), -1);
        }

        lineToRow = mapping;
        cachedWidth = width;
        cachedRows = termRows;
        cachedLines = lines;
        return lines;
      }

      return {
        // 让 PageUp / PageDown 翻面板的列表，而不是去滚聊天记录。
        capturesViewportInput: true,
        // 面板含输入框，所以要实现 Focusable 并把焦点转发给输入框，
        // 否则中文输入法的候选窗会出现在错误的位置。
        get focused(): boolean {
          return focused;
        },
        set focused(value: boolean) {
          focused = value;
          input.focused = filtering && value;
        },
        render,
        handleInput,
        handleMouse,
        invalidate(): void {
          cachedLines = undefined;
          cachedWidth = undefined;
        },
      };
    },
    // 告诉支持 program status 的终端：pi 正在等用户输入。
    { blocked: { kind: "question", message: "pi-purge 开关板" } },
  );
}
