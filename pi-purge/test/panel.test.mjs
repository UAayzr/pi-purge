// language: JavaScript, file: test/panel.test.mjs, runtime: Node 18+, target: pi-purge unit tests
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(here, "..", "src");
const mod = (name) => pathToFileURL(path.join(src, name)).href;

const {
  blocksOf,
  buildRows,
  clampCursor,
  countChanges,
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
} = await import(mod("panel.ts"));
const { defaultSwitches, loadSwitches, saveSwitches, switchPath, STYLES, FAKE_CHAT_KEYS } = await import(
  mod("switches.ts")
);

function withTempHome(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "purge-home-"));
  const prev = process.env.PI_PURGE_HOME;
  process.env.PI_PURGE_HOME = dir;
  try {
    fn(dir);
  } finally {
    if (prev === undefined) delete process.env.PI_PURGE_HOME;
    else process.env.PI_PURGE_HOME = prev;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const firstBlockRow = (rows) => rows.find((row) => row.kind === "block");
const fakeRowsOf = (rows) => rows.filter((row) => row.kind === "fake");

test("newDraft 是两层深拷贝：改草稿不碰原配置", () => {
  const original = defaultSwitches();
  original.块["原版"] = { "6": false };
  original.伪造聊天["协议段"] = true;

  const draft = newDraft(original);
  setAllBlocks(draft, false);
  flipFakeChat(draft);
  cycleStyle(draft, 1);

  assert.deepEqual(original.块["原版"], { "6": false }, "原配置的块 map 没被改");
  assert.equal(original.伪造聊天["协议段"], true, "原配置的伪造聊天没被改");
  assert.equal(original.风格, "原版", "原配置的风格没被改");
});

test("buildRows：风格行 + 两个分组标题 + 块 + 伪造聊天", () => {
  const rows = buildRows(defaultSwitches());
  const blocks = blocksOf(defaultSwitches());

  assert.equal(rows[0].kind, "style");
  assert.equal(rows[1].kind, "group");
  assert.equal(rows[1].label, "提示词块");
  assert.equal(rows.filter((row) => row.kind === "group").length, 2);

  const blockRows = rows.filter((row) => row.kind === "block");
  assert.equal(blockRows.length, blocks.length, "每个块一行");
  assert.deepEqual(
    blockRows.map((row) => row.num),
    blocks.map((block) => block.num),
  );

  const fakes = fakeRowsOf(rows);
  assert.equal(fakes.length, FAKE_CHAT_KEYS.length);
  assert.deepEqual(fakes.map((row) => row.key), [...FAKE_CHAT_KEYS]);

  const groups = rows.filter((row) => row.kind === "group");
  assert.ok(rows.indexOf(groups[1]) < rows.indexOf(fakes[0]), "伪造聊天标题在它那组前面");
  assert.ok(rows.indexOf(groups[1]) > rows.indexOf(blockRows[blockRows.length - 1]), "它在块那组后面");
});

test("过滤：按标题 / 编号 / §id 命中，大小写不敏感，风格行始终在", () => {
  const draft = defaultSwitches();
  const all = buildRows(draft);

  const byTitle = buildRows(draft, "priority");
  assert.equal(byTitle[0].kind, "style");
  assert.ok(byTitle.some((row) => row.kind === "block" && row.label.toUpperCase().includes("PRIORITY")));

  const byId = buildRows(draft, "§0b");
  assert.equal(byId[0].kind, "style");
  assert.ok(byId.some((row) => row.kind === "block" && row.id === "0b"));

  const byNum = buildRows(draft, "12");
  assert.ok(byNum.some((row) => row.kind === "block" && row.num === 12));

  const byFake = buildRows(draft, "PROTOCOL");
  assert.equal(fakeRowsOf(byFake).length, 1, "英文名也能命中");
  assert.equal(byFake.some((row) => row.kind === "block"), false, "没命中块就不该有块分组");
  assert.equal(byFake.filter((row) => row.kind === "group").length, 1);

  const none = buildRows(draft, "这个查询一定命中不到任何东西");
  assert.deepEqual(none, [{ kind: "style", label: "风格" }], "只剩风格行");

  assert.equal(all.length > buildRows(draft, "PRIORITY").length, true);
});

test("isTogglable / toggleRow：只有块行和伪造行能勾", () => {
  const draft = defaultSwitches();
  const rows = buildRows(draft);

  assert.equal(isTogglable(rows[0]), false, "风格行不能勾");
  assert.equal(isTogglable(rows[1]), false, "分组标题不能勾");

  const block = firstBlockRow(rows);
  assert.equal(isRowOn(draft, block), true, "块默认开");
  toggleRow(draft, block);
  assert.equal(isRowOn(draft, block), false);
  toggleRow(draft, block);
  assert.equal(isRowOn(draft, block), true);

  const fake = fakeRowsOf(rows)[0];
  assert.equal(isRowOn(draft, fake), false, "伪造聊天默认关");
  toggleRow(draft, fake);
  assert.equal(isRowOn(draft, fake), true);

  // 不可勾选的行翻转是空操作。
  const before = JSON.stringify(draft);
  toggleRow(draft, rows[0]);
  toggleRow(draft, rows[1]);
  assert.equal(JSON.stringify(draft), before);
});

test("setAllBlocks 只动当前风格的块；flipFakeChat 整组翻转", () => {
  const draft = defaultSwitches();
  draft.块["neko"] = { "15": false };
  cycleStyle(draft, -1); // 原版 → neko（环绕）
  assert.equal(draft.风格, "neko");

  setAllBlocks(draft, false);
  const nekoBlocks = blocksOf(draft);
  for (const block of nekoBlocks) {
    assert.equal(isRowOn(draft, { kind: "block", num: block.num, id: block.id, label: block.title, chars: 0 }), false);
  }
  assert.deepEqual(draft.块["原版"], undefined, "另一套风格的块没被碰");

  flipFakeChat(draft);
  for (const key of FAKE_CHAT_KEYS) assert.equal(draft.伪造聊天[key], true);
  flipFakeChat(draft);
  for (const key of FAKE_CHAT_KEYS) assert.equal(draft.伪造聊天[key], false);
});

test("cycleStyle：环绕、只产出 STYLES 成员、另一套草稿不丢", () => {
  const draft = defaultSwitches();
  assert.deepEqual([...STYLES], ["原版", "neko"]);

  cycleStyle(draft, 1);
  assert.equal(draft.风格, "neko");
  const nekoCount = buildRows(draft).filter((row) => row.kind === "block").length;

  // 在 neko 下关一块，切回原版再切回来，这块还是关的。
  const target = firstBlockRow(buildRows(draft));
  toggleRow(draft, target);
  cycleStyle(draft, 1);
  assert.equal(draft.风格, "原版", "neko 之后再往后环绕回原版");
  assert.equal(buildRows(draft).filter((row) => row.kind === "block").length < nekoCount, true);

  cycleStyle(draft, -1);
  assert.equal(draft.风格, "neko");
  const back = firstBlockRow(buildRows(draft));
  assert.equal(back.num, target.num);
  assert.equal(isRowOn(draft, back), false, "切回来之后那一块还是关的");

  for (let i = 0; i < 5; i += 1) {
    cycleStyle(draft, 1);
    assert.ok(STYLES.includes(draft.风格), "只会产出 STYLES 成员");
  }
});

test("countChanges：风格、伪造聊天、块逐项计", () => {
  const original = defaultSwitches();
  const same = newDraft(original);
  assert.equal(countChanges(original, same), 0, "没改动就是 0");

  const one = newDraft(original);
  toggleRow(one, firstBlockRow(buildRows(one)));
  assert.equal(countChanges(original, one), 1);

  const two = newDraft(original);
  cycleStyle(two, 1);
  toggleRow(two, fakeRowsOf(buildRows(two))[0]);
  assert.equal(countChanges(original, two), 2, "风格算一项 + 伪造一项");

  const three = newDraft(original);
  setAllBlocks(three, false);
  assert.equal(countChanges(original, three), blocksOf(three).length);
});

test("saveSwitches(draft) 往返：草稿决定落盘内容", () => {
  withTempHome(() => {
    const original = defaultSwitches();
    const draft = newDraft(original);
    toggleRow(draft, firstBlockRow(buildRows(draft)));
    toggleRow(draft, fakeRowsOf(buildRows(draft))[2]);
    cycleStyle(draft, 1);

    assert.equal(fs.existsSync(switchPath()), false, "落盘前没有文件");
    saveSwitches(draft);

    const back = loadSwitches();
    assert.equal(back.风格, draft.风格);
    assert.deepEqual(back.块, draft.块);
    assert.deepEqual(back.伪造聊天, draft.伪造聊天);
    assert.equal(countChanges(back, draft), 0, "读回来和草稿一致");
  });
});

test("summarize：只数可勾选的行，字数只算开着的", () => {
  const draft = defaultSwitches();
  const rows = buildRows(draft);
  const all = summarize(draft, rows);
  assert.equal(all.on, blocksOf(draft).length);
  assert.equal(all.off, FAKE_CHAT_KEYS.length);
  assert.ok(all.chars > 0);

  const block = firstBlockRow(rows);
  toggleRow(draft, block);
  const after = summarize(draft, rows);
  assert.equal(after.on, all.on - 1);
  assert.equal(after.off, all.off + 1);
  assert.equal(after.chars, all.chars - block.chars);
});

test("moveCursor：跳过分组标题、按步数走、环绕", () => {
  const rows = buildRows(defaultSwitches());
  const last = rows.length - 1;

  // 从风格行往下：跳过「提示词块」标题，落到第 0 块。
  assert.equal(moveCursor(rows, 0, 1), 2);
  // 从第 0 块往上：跳回风格行。
  assert.equal(moveCursor(rows, 2, -1), 0);
  // 在风格行再往上：环绕到最后一行的伪造项。
  assert.equal(rows[moveCursor(rows, 0, -1)].kind, "fake");
  // 末行再往下：环绕回风格行。
  assert.equal(moveCursor(rows, last, 1), 0);

  // 多步：delta 是「挪几条可勾选的行」，不是行下标。
  assert.equal(moveCursor(rows, 0, 3), 4, "跳过标题后落在第 2 块");
  assert.equal(moveCursor(rows, 0, -2), last - 1, "往上两步跳过标题");
  assert.equal(moveCursor(rows, 0, 0), 0, "delta 为 0 只夹回可勾选的行");
  assert.equal(moveCursor(rows, 1, 0), 2, "落在分组标题上会往后找");

  // 步数超过总行数也只会绕回可勾选的行，不会停在标题上。
  for (const delta of [rows.length, rows.length + 5, -rows.length, -rows.length - 5]) {
    assert.notEqual(rows[moveCursor(rows, 0, delta)].kind, "group");
  }
});

test("edgeCursor / clampCursor", () => {
  const rows = buildRows(defaultSwitches());
  assert.equal(edgeCursor(rows, "first"), 0, "第一条可勾选的是风格行");
  assert.equal(rows[edgeCursor(rows, "last")].kind, "fake");

  assert.equal(clampCursor(rows, -5), 0);
  assert.equal(clampCursor(rows, 999), rows.length - 1);
  assert.equal(rows[clampCursor(rows, 1)].kind, "block", "落在分组标题上会往后找");
  assert.equal(clampCursor([], 3), 0);
});

test("scrollToKeepVisible：光标在上 / 下边界时滚动，总数不够时为 0", () => {
  assert.equal(scrollToKeepVisible(0, 0, 10, 5), 0);
  assert.equal(scrollToKeepVisible(0, 4, 10, 5), 0, "光标还在视口里");
  assert.equal(scrollToKeepVisible(0, 5, 10, 5), 1, "光标刚好掉出下边界");
  assert.equal(scrollToKeepVisible(3, 2, 10, 5), 2, "光标掉出上边界");
  assert.equal(scrollToKeepVisible(3, 9, 10, 5), 5, "夹到最大滚动量");
  assert.equal(scrollToKeepVisible(4, 0, 3, 5), 0, "总数比视口小");
  assert.equal(scrollToKeepVisible(-3, 2, 10, 5), 0, "负滚动量夹回 0");
});
