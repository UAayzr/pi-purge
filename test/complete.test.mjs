// language: JavaScript, file: test/complete.test.mjs, runtime: Node 18+, target: pi-purge unit tests
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(here, "..", "src");
const mod = (name) => pathToFileURL(path.join(src, name)).href;

const { argumentCompletions, buildCandidates, SUBS } = await import(mod("complete.ts"));
const { loadStyleBlocks } = await import(mod("blocks.ts"));
const { FAKE_CHAT_KEYS } = await import(mod("switches.ts"));

const blocks = loadStyleBlocks("原版");
const valuesOf = (items) => (items ? items.map((item) => item.value) : items);

test("第一个位置只出子命令，不倒块和伪造项", () => {
  const items = argumentCompletions("", blocks);
  assert.equal(items.length, SUBS.length, "只有 11 个子命令");

  const tokens = valuesOf(items);
  for (const item of SUBS) assert.ok(tokens.includes(item.token), `${item.token} 在列表里`);
  for (const block of blocks) assert.equal(tokens.includes(String(block.num)), false, `不该出现块 ${block.num}`);
  for (const key of FAKE_CHAT_KEYS) assert.equal(tokens.includes(key), false, `不该出现 ${key}`);
});

test("打空格（已经在填第一个 token）也只出子命令", () => {
  const items = argumentCompletions(" ", blocks);
  assert.equal(items.length, SUBS.length);
  assert.equal(valuesOf(items).includes("0"), false);
});

test("不收参数的子命令后面什么都不补", () => {
  for (const head of ["list", "列表", "all-on", "全开", "all-off", "全关", "fake-on", "伪造开", "fake-off", "伪造关", "help", "帮助", "menu", "菜单"]) {
    assert.equal(argumentCompletions(`${head} `, blocks), null, `${head} 之后不该补`);
    // 还在打这个字本身时，正常补出它自己（value 始终是规范英文名）。
    const self = SUBS.find((item) => item.keys.includes(head));
    assert.deepEqual(valuesOf(argumentCompletions(head, blocks)), [self.token], `${head} 本身补出自己`);
  }
});

test("style 之后只补风格名", () => {
  for (const head of ["style", "风格", "人格"]) {
    // value 是完整参数串：保留用户打的那个 token，只换最后一个。
    assert.deepEqual(valuesOf(argumentCompletions(`${head} `, blocks)), [`${head} default`, `${head} neko`], `${head} 之后只有两种风格`);
  }
  assert.deepEqual(valuesOf(argumentCompletions("style n", blocks)), ["style neko"]);
  assert.deepEqual(valuesOf(argumentCompletions("style 原", blocks)), ["style default"]);
});

test("on / off / toggle 之后补块 + 7 个伪造项，value 是完整参数串", () => {
  for (const head of ["on", "off", "toggle"]) {
    const items = argumentCompletions(`${head} `, blocks);
    assert.equal(items.length, blocks.length + FAKE_CHAT_KEYS.length, `${head} 之后是块 + 伪造项`);

    const values = valuesOf(items);
    assert.ok(values.includes(`${head} 0`), "第一块");
    assert.ok(values.includes(`${head} ${blocks.length - 1}`), "最后一块");
    for (const key of FAKE_CHAT_KEYS) {
      const english = key === "协议段" ? "protocol" : key === "伪造思考" ? "thinking" : `pair${key.slice("承诺轮".length)}`;
      assert.ok(values.includes(`${head} ${english}`), `${english} 在列表里`);
    }
    for (const value of values) assert.ok(value.startsWith(`${head} `), "value 以子命令开头");
  }
});

test("裸 token 之后也是块 + 伪造项", () => {
  const items = argumentCompletions("1 ", blocks);
  assert.equal(items.length, blocks.length + FAKE_CHAT_KEYS.length - 1, "已用过的 1 不再出现");
  assert.equal(valuesOf(items).includes("1 1"), false);
  assert.ok(valuesOf(items).includes("1 2"), "value 是完整参数串");
});

test("已用过的 token 不再出现", () => {
  const items = argumentCompletions("off 1 pair3 ", blocks);
  const values = valuesOf(items);
  assert.equal(values.includes("off 1 pair3 1"), false);
  assert.equal(values.includes("off 1 pair3 pair3"), false);
  assert.equal(values.includes("off 1 pair3 protocol"), true);
});

test("前缀过滤", () => {
  assert.deepEqual(valuesOf(argumentCompletions("pa", blocks)), ["pair1", "pair2", "pair3", "pair4", "pair5"]);
  assert.deepEqual(valuesOf(argumentCompletions("o", blocks)), ["on", "off"]);
  assert.deepEqual(valuesOf(argumentCompletions("fa", blocks)), ["fake-on", "fake-off"]);
  assert.deepEqual(valuesOf(argumentCompletions("off pa", blocks)), ["off pair1", "off pair2", "off pair3", "off pair4", "off pair5"]);
  assert.equal(argumentCompletions("zzz", blocks), null, "没有匹配就返回 null");
});

test("每一项都有 description", () => {
  const first = argumentCompletions("", blocks);
  for (const item of first) assert.ok(item.description, `${item.value} 有说明`);

  const targets = argumentCompletions("off ", blocks);
  for (const item of targets) assert.ok(item.description, `${item.value} 有说明`);

  const block = targets.find((item) => item.value === "off 0");
  assert.match(block.description, /字/, "块给字数");
  const protocol = targets.find((item) => item.value === "off protocol");
  assert.match(protocol.description, /协议段/, "伪造项给中文标签");
});

test("buildCandidates：done 为空只出子命令", () => {
  const candidates = buildCandidates(blocks, []);
  assert.equal(candidates.length, SUBS.length);
  assert.deepEqual(candidates.map((candidate) => candidate.token), SUBS.map((item) => item.token));
});
