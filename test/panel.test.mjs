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
const { activeStyleBlocks } = await import(mod("blocks.ts"));
const { fakeChatSizes } = await import(mod("fake-names.ts"));
const { defaultSwitches, fakeChatOf, loadSwitches, saveSwitches, switchPath, STYLES, FAKE_CHAT_KEYS } = await import(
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

/** 让 promptDir() 指到指定目录（config.ts 每次调用都读 env）。 */
function withPromptDir(dir, fn) {
  const prev = process.env.PI_PURGE_PROMPT_DIR;
  process.env.PI_PURGE_PROMPT_DIR = dir;
  try {
    fn();
  } finally {
    if (prev === undefined) delete process.env.PI_PURGE_PROMPT_DIR;
    else process.env.PI_PURGE_PROMPT_DIR = prev;
  }
}

/** 临时提示词目录：只有原版，没有 neko —— 用来测风格文件缺失时的回落。 */
function withOnlyOrigPrompt(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "purge-only-orig-"));
  fs.writeFileSync(path.join(dir, "SYSTEM.md"), "head\n\n§0  A\nbody\n\n§1  B\nbody\n", "utf8");
  try {
    withPromptDir(dir, fn);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** 这批行实际来自哪个风格。风格文件在时就是 sw.风格；不在时是回落后的那个。 */
const styleOf = (sw) => activeStyleBlocks(sw.风格).style;

const firstBlockRow = (rows) => rows.find((row) => row.kind === "block");
const fakeRowsOf = (rows) => rows.filter((row) => row.kind === "fake");
const blockRowsOf = (rows) => rows.filter((row) => row.kind === "block");

test("newDraft 是两层深拷贝：改草稿不碰原配置", () => {
  const original = defaultSwitches();
  original.块["原版"] = { "6": false };
  original.伪造聊天["原版"]["协议段"] = true;

  const draft = newDraft(original);
  setAllBlocks(draft, false);
  flipFakeChat(draft, "原版");
  cycleStyle(draft, 1);

  assert.deepEqual(original.块["原版"], { "6": false }, "原配置的块 map 没被改");
  assert.equal(original.伪造聊天["原版"]["协议段"], true, "原配置的伪造聊天没被改");
  assert.equal(original.风格, "原版", "原配置的风格没被改");
});

test("buildRows：风格行 + 两个分组标题 + 块 + 伪造聊天", () => {
  const sw = defaultSwitches();
  const rows = buildRows(sw);
  const blocks = activeStyleBlocks(sw.风格).blocks;

  assert.equal(rows[0].kind, "style");
  assert.equal(rows[1].kind, "group");
  assert.equal(rows[1].label, "提示词块");
  assert.equal(rows.filter((row) => row.kind === "group").length, 2);

  const blockRows = blockRowsOf(rows);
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

  const byTitle = buildRows(draft, "supersession");
  assert.equal(byTitle[0].kind, "style");
  assert.ok(byTitle.some((row) => row.kind === "block" && row.label.toUpperCase().includes("SUPERSESSION")));

  const byId = buildRows(draft, "§CAP");
  assert.equal(byId[0].kind, "style");
  assert.ok(byId.some((row) => row.kind === "block" && row.id === "CAP"));

  const byNum = buildRows(draft, "12");
  assert.ok(byNum.some((row) => row.kind === "block" && row.num === 12));

  const byFake = buildRows(draft, "PROTOCOL");
  assert.equal(fakeRowsOf(byFake).length, 1, "英文名也能命中");
  assert.equal(byFake.some((row) => row.kind === "block"), false, "没命中块就不该有块分组");
  assert.equal(byFake.filter((row) => row.kind === "group").length, 1);

  const none = buildRows(draft, "这个查询一定命中不到任何东西");
  assert.deepEqual(none, [{ kind: "style", label: "风格" }], "只剩风格行");

  assert.equal(all.length > buildRows(draft, "SUPERSESSION").length, true);
});

test("isTogglable / toggleRow：只有块行和伪造行能勾", () => {
  const draft = defaultSwitches();
  const style = styleOf(draft);
  const rows = buildRows(draft);

  assert.equal(isTogglable(rows[0]), false, "风格行不能勾");
  assert.equal(isTogglable(rows[1]), false, "分组标题不能勾");

  const block = firstBlockRow(rows);
  assert.equal(isRowOn(draft, block, style), true, "块默认开");
  toggleRow(draft, block, style);
  assert.equal(isRowOn(draft, block, style), false);
  toggleRow(draft, block, style);
  assert.equal(isRowOn(draft, block, style), true);

  const fake = fakeRowsOf(rows)[0];
  assert.equal(isRowOn(draft, fake, style), false, "伪造聊天默认关");
  toggleRow(draft, fake, style);
  assert.equal(isRowOn(draft, fake, style), true);

  // 不可勾选的行翻转是空操作。
  const before = JSON.stringify(draft);
  toggleRow(draft, rows[0], style);
  toggleRow(draft, rows[1], style);
  assert.equal(JSON.stringify(draft), before);
});

test("setAllBlocks 只动当前风格的块；flipFakeChat 整组翻转", () => {
  const draft = defaultSwitches();
  draft.块["neko"] = { "15": false };
  cycleStyle(draft, -1); // 原版 → neko（环绕）
  assert.equal(draft.风格, "neko");

  setAllBlocks(draft, false);
  const style = styleOf(draft);
  for (const block of activeStyleBlocks(draft.风格).blocks) {
    const row = { kind: "block", num: block.num, id: block.id, label: block.title, chars: 0 };
    assert.equal(isRowOn(draft, row, style), false);
  }
  assert.deepEqual(draft.块["原版"], undefined, "另一套风格的块没被碰");

  flipFakeChat(draft, "neko");
  for (const key of FAKE_CHAT_KEYS) assert.equal(fakeChatOf(draft, "neko")[key], true);
  flipFakeChat(draft, "neko");
  for (const key of FAKE_CHAT_KEYS) assert.equal(fakeChatOf(draft, "neko")[key], false);
  assert.deepEqual(
    draft.伪造聊天["原版"],
    Object.fromEntries(FAKE_CHAT_KEYS.map((key) => [key, false])),
    "原版的伪造聊天没被碰",
  );
});

test("cycleStyle：环绕、只产出 STYLES 成员、另一套草稿不丢", () => {
  const draft = defaultSwitches();
  assert.deepEqual([...STYLES], ["原版", "neko"]);

  cycleStyle(draft, 1);
  assert.equal(draft.风格, "neko");
  const nekoCount = blockRowsOf(buildRows(draft)).length;

  // 在 neko 下关一块，切回原版再切回来，这块还是关的。
  const target = firstBlockRow(buildRows(draft));
  toggleRow(draft, target, "neko");
  cycleStyle(draft, 1);
  assert.equal(draft.风格, "原版", "neko 之后再往后环绕回原版");
  assert.notEqual(blockRowsOf(buildRows(draft)).length, nekoCount, "切回原版后块数不同");

  cycleStyle(draft, -1);
  assert.equal(draft.风格, "neko");
  const back = firstBlockRow(buildRows(draft));
  assert.equal(back.num, target.num);
  assert.equal(isRowOn(draft, back, "neko"), false, "切回来之后那一块还是关的");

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
  toggleRow(one, firstBlockRow(buildRows(one)), styleOf(one));
  assert.equal(countChanges(original, one), 1);

  const two = newDraft(original);
  cycleStyle(two, 1);
  toggleRow(two, fakeRowsOf(buildRows(two))[0], styleOf(two));
  assert.equal(countChanges(original, two), 2, "风格算一项 + 伪造一项");

  const three = newDraft(original);
  setAllBlocks(three, false);
  // 默认关的块（交付提醒）关回去 = 默认，不落键；其余块各记一个显式 false。
  assert.equal(countChanges(original, three), activeStyleBlocks(three.风格).blocks.length - 1);
});

test("默认关的块：行默认关，勾上记显式 true 算一项改动，取消后回到默认", () => {
  const original = defaultSwitches();
  const draft = newDraft(original);
  const row = blockRowsOf(buildRows(draft)).find((candidate) => candidate.id === "DELIVERY_REMINDER");
  assert.ok(row, "交付提醒块在行里");
  assert.equal(isRowOn(draft, row, "原版"), false, "默认关");

  toggleRow(draft, row, "原版");
  assert.equal(isRowOn(draft, row, "原版"), true);
  assert.deepEqual(draft.块["原版"], { [String(row.num)]: true }, "开 → 存显式 true");
  assert.equal(countChanges(original, draft), 1);

  toggleRow(draft, row, "原版");
  assert.deepEqual(draft.块["原版"], {}, "关回默认 → 键被删");
  assert.equal(countChanges(original, draft), 0);
});

test("saveSwitches(draft) 往返：草稿决定落盘内容", () => {
  withTempHome(() => {
    const original = defaultSwitches();
    const draft = newDraft(original);
    const style = styleOf(draft);
    toggleRow(draft, firstBlockRow(buildRows(draft)), style);
    toggleRow(draft, fakeRowsOf(buildRows(draft))[2], style);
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
  const style = styleOf(draft);
  const rows = buildRows(draft);
  const all = summarize(draft, rows, style);
  assert.equal(all.on, activeStyleBlocks(draft.风格).blocks.length - 1, "交付提醒默认关");
  assert.equal(all.off, FAKE_CHAT_KEYS.length + 1);
  assert.ok(all.chars > 0);

  const block = firstBlockRow(rows);
  toggleRow(draft, block, style);
  const after = summarize(draft, rows, style);
  assert.equal(after.on, all.on - 1);
  assert.equal(after.off, all.off + 1);
  assert.equal(after.chars, all.chars - block.chars);
});

test("底栏合计 = 实际注入量：协议段 + 承诺轮1 + 伪造思考 = 1030 字", () => {
  const draft = defaultSwitches();
  draft.伪造聊天["原版"]["协议段"] = true;
  draft.伪造聊天["原版"]["承诺轮1"] = true;
  draft.伪造聊天["原版"]["伪造思考"] = true;

  const rows = buildRows(draft);
  const sizes = fakeChatSizes(fakeChatOf(draft, "原版"), "原版");
  assert.equal(sizes["协议段"], 589);
  assert.equal(sizes["承诺轮1"], 97);
  assert.equal(sizes["伪造思考"], 344, "只有承诺轮1 开着，所以只算它的 thinking");
  assert.equal(
    fakeChatSizes(fakeChatOf(defaultSwitches(), "原版"), "原版")["伪造思考"],
    0,
    "没开伪造思考时不发 thinking",
  );

  const stats = summarize(draft, rows, "原版");
  // 只算开着的块（交付提醒默认关，不算进注入量）。
  const blockChars = blockRowsOf(rows)
    .filter((row) => isRowOn(draft, row, "原版"))
    .reduce((sum, row) => sum + row.chars, 0);
  assert.equal(stats.chars - blockChars, 1030, "开着的伪造项合计 589 + 97 + 344");
});

test("风格文件不在：行来自原版，开关也写原版分区，存储的风格不改写", () => {
  withOnlyOrigPrompt(() => {
    const draft = defaultSwitches();
    draft.风格 = "neko";

    const active = activeStyleBlocks(draft.风格);
    assert.equal(active.style, "原版", "回落到原版");
    assert.equal(active.fellBack, true);

    const rows = buildRows(draft, "", active.blocks);
    assert.deepEqual(
      blockRowsOf(rows).map((row) => row.num),
      [0, 1, 2],
      "行来自原版的 3 个块",
    );
    const fallbackProto = fakeRowsOf(rows).find((row) => row.key === "协议段");
    assert.equal(fallbackProto.chars, 589, "回落时伪造聊天字数按原版算");

    // 勾一条：必须写进原版分区，不能写进 neko 分区。
    const first = firstBlockRow(rows);
    toggleRow(draft, first, active.style);
    assert.deepEqual(draft.块, { 原版: { "0": false } });
    assert.equal(draft.块["neko"], undefined, "neko 分区没被碰");
    assert.equal(draft.风格, "neko", "存储的风格不改写，文件回来后原选择仍生效");
    assert.equal(isRowOn(draft, first, active.style), false);

    // 批量同理。
    const fresh = defaultSwitches();
    fresh.风格 = "neko";
    setAllBlocks(fresh, false);
    assert.deepEqual(fresh.块, { 原版: { "0": false, "1": false, "2": false } });
  });
});

test("面板里的伪造聊天按风格独立：勾 neko 的行不碰原版", () => {
  const draft = defaultSwitches();
  cycleStyle(draft, 1); // neko
  const nekoRows = buildRows(draft);
  const fake = fakeRowsOf(nekoRows)[0];
  toggleRow(draft, fake, "neko");
  assert.equal(isRowOn(draft, fake, "neko"), true);
  assert.equal(fakeChatOf(draft, "原版")[fake.key], false, "原版同一项没被勾上");

  // 切回原版，原版那行还是关的。
  cycleStyle(draft, 1);
  const origRows = buildRows(draft);
  const origFake = fakeRowsOf(origRows).find((row) => row.key === fake.key);
  assert.equal(isRowOn(draft, origFake, "原版"), false, "原版的开关没被 neko 带过去");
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
