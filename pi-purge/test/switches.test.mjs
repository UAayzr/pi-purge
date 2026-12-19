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

const { loadSwitches, saveSwitches, switchPath, fakeChatKeyOfNum, blockKeyOfNum, defaultSwitches } =
  await import(mod("switches.ts"));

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

test("loadSwitches: 文件不存在 → 全开", () => {
  withTempHome(() => {
    const s = loadSwitches();
    for (let i = 0; i <= 24; i += 1) assert.equal(s.块[String(i)], true);
    assert.equal(s.伪造聊天["协议段"], true);
    assert.equal(s.伪造聊天["承诺轮1"], true);
    assert.equal(s.伪造聊天["承诺轮2"], true);
    assert.equal(s.伪造聊天["伪造思考"], true);
    assert.equal(switchPath().endsWith("sections.json"), true);
  });
});

test("saveSwitches → loadSwitches 往返：false 保留，缺键视 true", () => {
  withTempHome(() => {
    const s = defaultSwitches();
    s.块["6"] = false;
    s.伪造聊天["承诺轮2"] = false;
    saveSwitches(s);
    const back = loadSwitches();
    assert.equal(back.块["6"], false);
    assert.equal(back.伪造聊天["承诺轮2"], false);
    assert.equal(back.块["5"], true);
    assert.equal(back.伪造聊天["协议段"], true);
  });
});

test("loadSwitches: 旧文件少键 / 坏 JSON → 其余按 true", () => {
  withTempHome((dir) => {
    fs.writeFileSync(path.join(dir, "sections.json"), JSON.stringify({ 块: { "6": false } }), "utf8");
    const s = loadSwitches();
    assert.equal(s.块["6"], false);
    assert.equal(s.块["7"], true);
    assert.equal(s.伪造聊天["协议段"], true);

    fs.writeFileSync(path.join(dir, "sections.json"), "{ not json", "utf8");
    const s2 = loadSwitches();
    assert.equal(s2.块["6"], true);
  });
});

test("编号映射：0–24 是块，25–28 是伪造聊天", () => {
  assert.equal(blockKeyOfNum(0), "0");
  assert.equal(blockKeyOfNum(24), "24");
  assert.equal(blockKeyOfNum(25), null);
  assert.equal(fakeChatKeyOfNum(25), "协议段");
  assert.equal(fakeChatKeyOfNum(26), "承诺轮1");
  assert.equal(fakeChatKeyOfNum(27), "承诺轮2");
  assert.equal(fakeChatKeyOfNum(28), "伪造思考");
  assert.equal(fakeChatKeyOfNum(24), null);
});
