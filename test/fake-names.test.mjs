// language: JavaScript, file: test/fake-names.test.mjs, runtime: Node 18+, target: pi-purge unit tests
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(here, "..", "src");
const mod = (name) => pathToFileURL(path.join(src, name)).href;

const { fakeChatSizes, FAKE_ALIASES, FAKE_EN, FAKE_LABELS, englishNameOf } = await import(mod("fake-names.ts"));
const { defaultSwitches, FAKE_CHAT_KEYS } = await import(mod("switches.ts"));

/** 造一份伪造聊天开关：keys 里列的打开，其余关闭。 */
function fakeChatWith(...keys) {
  const fake = defaultSwitches().伪造聊天;
  for (const key of keys) fake[key] = true;
  return fake;
}

test("英文名：协议段 / 承诺轮 / 伪造思考", () => {
  assert.equal(englishNameOf("协议段"), "protocol");
  assert.equal(englishNameOf("伪造思考"), "thinking");
  assert.equal(englishNameOf("承诺轮1"), "pair1");
  assert.equal(englishNameOf("承诺轮5"), "pair5");
});

test("三张表都覆盖全部 7 个键，中英别名一一对应", () => {
  assert.equal(FAKE_CHAT_KEYS.length, 7);
  for (const key of FAKE_CHAT_KEYS) {
    assert.equal(typeof FAKE_LABELS[key], "string", `FAKE_LABELS 有 ${key}`);
    assert.equal(typeof FAKE_EN[key], "string", `FAKE_EN 有 ${key}`);
    assert.equal(FAKE_ALIASES[key], key, `中文键 ${key} 能当输入`);
    assert.equal(FAKE_ALIASES[FAKE_EN[key]], key, `英文名 ${FAKE_EN[key]} 也能当输入`);
  }
});

test("全关：伪造思考 0 字，承诺轮仍显示各自正文字数", () => {
  const sizes = fakeChatSizes(fakeChatWith());
  assert.equal(sizes["伪造思考"], 0, "没有对打开，不注入 thinking");
  assert.equal(sizes["协议段"], 338);
  assert.equal(sizes["承诺轮1"], 124);
  assert.equal(sizes["承诺轮2"], 63);
  assert.equal(sizes["承诺轮3"], 78);
  assert.equal(sizes["承诺轮4"], 80);
  assert.equal(sizes["承诺轮5"], 80);
});

test("只开承诺轮1（没开伪造思考）：thinking 不发，是 0 字", () => {
  const sizes = fakeChatSizes(fakeChatWith("承诺轮1"));
  assert.equal(sizes["伪造思考"], 0, "index.ts 注入时会把 thinking 字段整个丢掉");
});

test("承诺轮1 + 伪造思考：只算第 1 对的 292 字", () => {
  const sizes = fakeChatSizes(fakeChatWith("承诺轮1", "伪造思考"));
  assert.equal(sizes["伪造思考"], 292);
});

test("承诺轮1 + 承诺轮2 + 伪造思考：292 + 169 = 461 字", () => {
  const sizes = fakeChatSizes(fakeChatWith("承诺轮1", "承诺轮2", "伪造思考"));
  assert.equal(sizes["伪造思考"], 292 + 169);
});

test("五对 + 伪造思考全开：1201 字（全部 thinking 的合计）", () => {
  const sizes = fakeChatSizes(fakeChatWith("承诺轮1", "承诺轮2", "承诺轮3", "承诺轮4", "承诺轮5", "伪造思考"));
  assert.equal(sizes["伪造思考"], 1201);
});

test("只开伪造思考、没开任何一对：0 字", () => {
  const sizes = fakeChatSizes(fakeChatWith("伪造思考"));
  assert.equal(sizes["伪造思考"], 0);
});

test("协议段和各对正文字数不随开关状态变", () => {
  const off = fakeChatSizes(fakeChatWith());
  const on = fakeChatSizes(fakeChatWith("协议段", "承诺轮1", "承诺轮2", "承诺轮3", "承诺轮4", "承诺轮5", "伪造思考"));
  for (const key of FAKE_CHAT_KEYS) {
    if (key === "伪造思考") continue;
    assert.equal(on[key], off[key], `${key} 的字数与状态无关`);
  }
});
