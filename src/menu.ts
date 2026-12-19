// language: TypeScript, file: src/menu.ts, runtime: Node 18+, target: pi extension host
// /purge 菜单 —— ctx.ui.custom 的复选清单：↑↓ 移动，空格 切换，Enter 保存，Esc 取消。
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Key, matchesKey, truncateToWidth } from "@earendil-works/pi-tui";

export type MenuRow = {
  num: number;
  label: string;
  chars: number;
  on: boolean;
};

/** 打开复选清单；返回改过的行（点 Enter）或 null（Esc / 非 TUI）。 */
export async function openMenu(ctx: ExtensionContext, rows: MenuRow[]): Promise<MenuRow[] | null> {
  if (!ctx.hasUI) return null;
  const initial = rows.map((r) => ({ ...r }));

  return await ctx.ui.custom<MenuRow[] | null>((tui, theme, _kb, done) => {
    let index = 0;
    let cached: string[] | undefined;
    const items = initial;

    function refresh(): void {
      cached = undefined;
      tui.requestRender();
    }

    function handleInput(data: string): void {
      if (matchesKey(data, Key.up)) {
        index = (index - 1 + items.length) % items.length;
        refresh();
        return;
      }
      if (matchesKey(data, Key.down)) {
        index = (index + 1) % items.length;
        refresh();
        return;
      }
      if (matchesKey(data, Key.space)) {
        items[index].on = !items[index].on;
        refresh();
        return;
      }
      if (matchesKey(data, Key.enter)) {
        done(items.map((r) => ({ ...r })));
        return;
      }
      if (matchesKey(data, Key.escape)) {
        done(null);
      }
    }

    function render(width: number): string[] {
      if (cached) return cached;
      const w = Math.max(1, width);
      const lines: string[] = [];
      lines.push(truncateToWidth(theme.fg("accent", "pi-purge 开关   ↑↓ 移动  空格 切换  Enter 保存  Esc 取消"), w));
      lines.push(theme.fg("dim", "─".repeat(w)));

      for (let i = 0; i < items.length; i += 1) {
        const r = items[i];
        const selected = i === index;
        if (r.num === 25) lines.push(truncateToWidth(theme.fg("dim", "  ── 伪造聊天 ──"), w));
        const cursor = selected ? theme.fg("accent", "> ") : "  ";
        const box = r.on ? "[x]" : "[ ]";
        const num = String(r.num).padStart(2, " ");
        const body = `${cursor}${box} ${num}  ${r.label}`;
        lines.push(truncateToWidth(theme.fg(selected ? "accent" : "text", body), w - 8) + `  ${String(r.chars).padStart(4)}`);
      }

      lines.push(theme.fg("dim", "─".repeat(w)));
      cached = lines;
      return lines;
    }

    return {
      render,
      invalidate: () => {
        cached = undefined;
      },
      handleInput,
    };
  });
}
