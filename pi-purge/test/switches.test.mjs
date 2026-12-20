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
  blockKeyOfNum,
  fakeChatKeyOfNum,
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
    for (const k of FAKE_CHAT_KEYS) assert.equal(s.伪造聊天[k], false);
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

test("saveSwitches 只落盘显式 false（稀疏）", () => {
  withTempHome((dir) => {
    const s = defaultSwitches();
    setBlock(s, 3, true);
    setBlock(s, 6, false);
    saveSwitches(s);
    const raw = JSON.parse(fs.readFileSync(path.join(dir, "sections.json"), "utf8"));
    assert.deepEqual(raw.块["原版"], { "6": false }, "显式 true 不落盘");
    assert.equal(raw.风格, "原版");
  });
});

test("旧扁平格式 块 仍可读（当作原版）", () => {
  withTempHome((dir) => {
    fs.writeFileSync(path.join(dir, "sections.json"), JSON.stringify({ 块: { "6": false } }), "utf8");
    const s = loadSwitches();
    assert.equal(s.风格, "原版");
    assert.equal(isBlockOn(s, 6), false);
    assert.equal(isBlockOn(s, 7), true);
    for (const k of FAKE_CHAT_KEYS) assert.equal(s.伪造聊天[k], false);
  });
});

test("承诺轮开关：键由 pairKey 推导，新增一对不用改键表", async () => {
  const { pairKey } = await import(mod("switches.ts"));
  assert.equal(pairKey(0), "承诺轮1");
  assert.equal(pairKey(4), "承诺轮5");
  assert.ok(FAKE_CHAT_KEYS.includes(pairKey(4)), "pairKey(4) 在键表里");
  assert.ok(FAKE_CHAT_KEYS.includes("承诺轮3"));
  assert.ok(FAKE_CHAT_KEYS.includes("承诺轮4"));
  assert.ok(FAKE_CHAT_KEYS.includes("承诺轮5"));
  assert.equal(FAKE_CHAT_KEYS.length, 7);
});

test("伪造聊天可单独打开，保存后不会丢", () => {
  withTempHome(() => {
    const s = defaultSwitches();
    s.伪造聊天["协议段"] = true;
    s.伪造聊天["承诺轮2"] = true;
    s.伪造聊天["承诺轮3"] = true;
    s.伪造聊天["承诺轮4"] = true;
    s.伪造聊天["承诺轮5"] = true;
    saveSwitches(s);
    const back = loadSwitches();
    assert.equal(back.伪造聊天["协议段"], true);
    assert.equal(back.伪造聊天["承诺轮1"], false);
    assert.equal(back.伪造聊天["承诺轮2"], true);
    assert.equal(back.伪造聊天["承诺轮3"], true);
    assert.equal(back.伪造聊天["承诺轮4"], true);
    assert.equal(back.伪造聊天["承诺轮5"], true);
    assert.equal(back.伪造聊天["伪造思考"], false);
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

test("编号映射：非负整数都是块 key，伪造聊天只有名字", () => {
  assert.equal(blockKeyOfNum(0), "0");
  assert.equal(blockKeyOfNum(34), "34", "块数由文件决定，不写死上限");
  assert.equal(blockKeyOfNum(-1), null);
  assert.equal(blockKeyOfNum(1.5), null);
  assert.equal(fakeChatKeyOfNum(25), "协议段");
  assert.equal(fakeChatKeyOfNum(28), "承诺轮3");
  assert.equal(fakeChatKeyOfNum(30), "承诺轮5");
  assert.equal(fakeChatKeyOfNum(31), "伪造思考");
  assert.equal(fakeChatKeyOfNum(99), null);
});
