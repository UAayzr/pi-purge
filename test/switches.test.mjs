// language: JavaScript, file: test/switches.test.mjs, runtime: Node 18+, target: pi-purge unit tests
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
  loadSwitches,
  saveSwitches,
  switchPath,
  defaultSwitches,
  resolveStyle,
  isBlockOn,
  setBlock,
  fakeChatOf,
  setFakeChat,
  FAKE_CHAT_KEYS,
  STYLES,
} = await import(mod("switches.ts"));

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

test("loadSwitches: 文件不存在 → 块全开、伪造聊天全关，风格为原版", () => {
  withTempHome(() => {
    const s = loadSwitches();
    assert.equal(s.风格, "原版");
    for (let i = 0; i <= 40; i += 1) assert.equal(isBlockOn(s, i), true, `块 ${i} 默认开`);
    for (const k of FAKE_CHAT_KEYS) assert.equal(fakeChatOf(s, "原版")[k], false);
    assert.equal(switchPath().endsWith("sections.json"), true);
  });
});

test("块开关按风格分开", () => {
  withTempHome(() => {
    const s = defaultSwitches();
    setBlock(s, 6, false);
    s.风格 = "neko";
    assert.equal(isBlockOn(s, 6), true, "neko 的 6 号没被原版影响");
    setBlock(s, 6, false);
    s.风格 = "原版";
    assert.equal(isBlockOn(s, 6), false);
    saveSwitches(s);

    const back = loadSwitches();
    assert.equal(isBlockOn(back, 6), false, "原版 6 号关");
    back.风格 = "neko";
    assert.equal(isBlockOn(back, 6), false, "neko 6 号也关");
    back.风格 = "原版";
    setBlock(back, 9, false);
    saveSwitches(back);
    const again = loadSwitches();
    again.风格 = "neko";
    assert.equal(isBlockOn(again, 9), true, "neko 的 9 号仍是开");
  });
});

test("显式指定风格：读写的是那个风格分区，不看 switches.风格", () => {
  const s = defaultSwitches();
  s.风格 = "原版";

  // 显式写 neko 分区：原版分区不受影响。
  setBlock(s, 6, false, "neko");
  assert.deepEqual(s.块, { neko: { "6": false } });
  assert.equal(isBlockOn(s, 6), true, "不传风格时读的是当前风格（原版）");
  assert.equal(isBlockOn(s, 6, "neko"), false, "传 neko 才读到 neko 的开关");
  assert.equal(isBlockOn(s, 6, "原版"), true);

  // 显式读另一个风格的同一编号。
  setBlock(s, 6, false, "原版");
  assert.equal(isBlockOn(s, 6), false);
  assert.equal(isBlockOn(s, 6, "neko"), false, "两边都关了");
  assert.equal(isBlockOn(s, 7, "neko"), true, "别的编号不受影响");

  // 打开时删键，指定风格同理。
  setBlock(s, 6, true, "neko");
  assert.deepEqual(s.块["neko"], {}, "neko 的 6 号键被删掉");
  assert.equal(isBlockOn(s, 6, "neko"), true);
});

test("saveSwitches 只落盘显式 false（稀疏）", () => {
  withTempHome((dir) => {
    const s = defaultSwitches();
    setBlock(s, 3, true);
    setBlock(s, 6, false);
    saveSwitches(s);
    const raw = JSON.parse(fs.readFileSync(path.join(dir, "sections.json"), "utf8"));
    assert.deepEqual(raw.块["原版"], { "6": false }, "显式 true 不落盘");
    assert.equal(raw.风格, "原版");
    assert.deepEqual(raw.伪造聊天, {}, "伪造聊天全关时整段省略");
  });
});

test("默认关的块：缺键视为关，显式 true 落盘并往返保留，关回默认就删键", () => {
  withTempHome((dir) => {
    const s = defaultSwitches();
    assert.equal(isBlockOn(s, 37, "原版", "DELIVERY_REMINDER"), false, "缺键 → 默认关");
    assert.equal(isBlockOn(s, 37, "原版"), true, "不传 id 按旧默认（开）");

    setBlock(s, 37, true, "原版", "DELIVERY_REMINDER");
    assert.deepEqual(s.块["原版"], { "37": true }, "打开默认关的块存显式 true");
    assert.equal(isBlockOn(s, 37, "原版", "DELIVERY_REMINDER"), true);

    saveSwitches(s);
    const raw = JSON.parse(fs.readFileSync(path.join(dir, "sections.json"), "utf8"));
    assert.deepEqual(raw.块["原版"], { "37": true }, "显式 true 落盘");
    const back = loadSwitches();
    assert.equal(isBlockOn(back, 37, "原版", "DELIVERY_REMINDER"), true, "往返保留 true");

    setBlock(back, 37, false, "原版", "DELIVERY_REMINDER");
    assert.equal(back.块["原版"]?.["37"], undefined, "关回默认 → 键被删");
    assert.equal(isBlockOn(back, 37, "原版", "DELIVERY_REMINDER"), false);
  });
});

test("旧扁平格式 块 仍可读（当作原版）", () => {
  withTempHome((dir) => {
    fs.writeFileSync(path.join(dir, "sections.json"), JSON.stringify({ 块: { "6": false } }), "utf8");
    const s = loadSwitches();
    assert.equal(s.风格, "原版");
    assert.equal(isBlockOn(s, 6), false);
    assert.equal(isBlockOn(s, 7), true);
    for (const k of FAKE_CHAT_KEYS) assert.equal(fakeChatOf(s, "原版")[k], false);
  });
});

test("承诺轮开关：键由 pairKey 推导，新增一对不用改键表", async () => {
  const { pairKey } = await import(mod("switches.ts"));
  assert.equal(pairKey(0), "承诺轮1");
  assert.equal(pairKey(4), "承诺轮5");
  for (let i = 0; i < 5; i += 1) {
    assert.ok(FAKE_CHAT_KEYS.includes(pairKey(i)), `pairKey(${i}) 在键表里`);
  }
  assert.equal(FAKE_CHAT_KEYS.length, 7);
});

test("伪造聊天按风格各一套，互不影响", () => {
  withTempHome(() => {
    const s = defaultSwitches();
    setFakeChat(s, "协议段", true, "原版");
    setFakeChat(s, "承诺轮1", true, "neko");
    saveSwitches(s);
    const back = loadSwitches();
    assert.equal(fakeChatOf(back, "原版")["协议段"], true);
    assert.equal(fakeChatOf(back, "原版")["承诺轮1"], false, "neko 的开关不串到原版");
    assert.equal(fakeChatOf(back, "neko")["承诺轮1"], true);
    assert.equal(fakeChatOf(back, "neko")["协议段"], false, "原版的开关不串到 neko");
  });
});

test("旧扁平 伪造聊天 按当前风格迁移读入", () => {
  withTempHome((dir) => {
    fs.writeFileSync(
      path.join(dir, "sections.json"),
      JSON.stringify({ 风格: "neko", 伪造聊天: { 协议段: true, 承诺轮1: true } }),
      "utf8",
    );
    const s = loadSwitches();
    assert.equal(s.风格, "neko");
    assert.equal(fakeChatOf(s, "neko")["协议段"], true, "旧扁平格式迁移到当前风格");
    assert.equal(fakeChatOf(s, "neko")["承诺轮1"], true);
    assert.equal(fakeChatOf(s, "原版")["协议段"], false, "迁移不波及另一套");
  });
});

test("伪造聊天可单独打开，保存后不会丢", () => {
  withTempHome(() => {
    const s = defaultSwitches();
    s.伪造聊天["原版"]["协议段"] = true;
    s.伪造聊天["原版"]["承诺轮2"] = true;
    s.伪造聊天["原版"]["承诺轮3"] = true;
    s.伪造聊天["原版"]["承诺轮4"] = true;
    s.伪造聊天["原版"]["承诺轮5"] = true;
    saveSwitches(s);
    const back = loadSwitches();
    const fc = back.伪造聊天["原版"];
    assert.equal(fc["协议段"], true);
    assert.equal(fc["承诺轮1"], false);
    assert.equal(fc["承诺轮2"], true);
    assert.equal(fc["承诺轮3"], true);
    assert.equal(fc["承诺轮4"], true);
    assert.equal(fc["承诺轮5"], true);
    assert.equal(fc["伪造思考"], false);
  });
});

test("旧字段名 人格 仍可读", () => {
  withTempHome((dir) => {
    fs.writeFileSync(path.join(dir, "sections.json"), JSON.stringify({ 人格: "neko" }), "utf8");
    assert.equal(loadSwitches().风格, "neko");
  });
});

test("坏 JSON / 不认识的风格名 → 回落原版", () => {
  withTempHome((dir) => {
    fs.writeFileSync(path.join(dir, "sections.json"), "{ not json", "utf8");
    assert.equal(loadSwitches().风格, "原版");

    fs.writeFileSync(path.join(dir, "sections.json"), JSON.stringify({ 风格: "不存在" }), "utf8");
    const s = loadSwitches();
    assert.equal(s.风格, "原版");
    assert.equal(isBlockOn(s, 6), true);
  });
});

test("resolveStyle 认中英文别名", () => {
  assert.equal(resolveStyle("原版"), "原版");
  assert.equal(resolveStyle("neko"), "neko");
  assert.equal(resolveStyle("NEKO"), "neko");
  assert.equal(resolveStyle("default"), "原版");
  assert.equal(resolveStyle("orig"), "原版");
  assert.equal(resolveStyle("不存在"), null);
  assert.deepEqual([...STYLES], ["原版", "neko"]);
});

test("块编号没有上限：任意非负整数都能开关（块数由文件决定）", () => {
  const s = defaultSwitches();
  setBlock(s, 34, false);
  setBlock(s, 999, false);
  assert.equal(isBlockOn(s, 34), false);
  assert.equal(isBlockOn(s, 999), false);
  assert.equal(isBlockOn(s, 1000), true);
});
