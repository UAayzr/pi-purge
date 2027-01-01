// language: JavaScript, file: test/commitment.test.mjs, runtime: Node 18+, target: pi-purge unit tests
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(here, "..", "src");
const mod = (name) => pathToFileURL(path.join(src, name)).href;

const {
  DEFAULT_COMMITMENT,
  DEFAULT_PROTOCOL,
  isRealUserMessage,
  lastUserIndex,
  injectProtocol,
  injectCommitment,
  providerFieldsOf,
  fillCommitment,
  shouldInject,
} = await import(mod("commitment.ts"));
const { STYLES } = await import(mod("switches.ts"));

const fields = { provider: "magpie", api: "openai-completions", model: "m1" };
const u = (text) => ({ role: "user", content: [{ type: "text", text }], timestamp: 0 });
const a = (text) => ({ role: "assistant", content: [{ type: "text", text }], timestamp: 0 });

test("isRealUserMessage skips compaction / branch summary", () => {
  assert.equal(isRealUserMessage(u("real input")), true);
  assert.equal(
    isRealUserMessage(
      u("The conversation history before this point was compacted into the following summary:\n\n<summary>\nx\n</summary>"),
    ),
    false,
  );
  assert.equal(
    isRealUserMessage(u("The following is a summary of a branch that this conversation came back from:\n\n<summary>\ny</summary>")),
    false,
  );
  assert.equal(isRealUserMessage(a("assistant")), false);
  assert.equal(isRealUserMessage(null), false);
});

test("lastUserIndex finds the last REAL user, not a summary", () => {
  const msgs = [
    u("first"),
    a("reply"),
    u("The conversation history before this point was compacted into the following summary:\n\nx"),
    a("after compaction"),
  ];
  assert.equal(lastUserIndex(msgs), 0, "must skip the compaction summary at index 2");
});

test("lastUserIndex returns -1 when there is no real user", () => {
  assert.equal(lastUserIndex([]), -1);
  assert.equal(lastUserIndex([a("x")]), -1);
  assert.equal(
    lastUserIndex([u("The following is a summary of a branch that this conversation came back from:\n\nz")]),
    -1,
  );
});

test("injectProtocol inserts one user message before the last real user", () => {
  const msgs = [u("old"), a("reply"), u("current")];
  const out = injectProtocol(msgs, "PROTOCOL TEXT");
  assert.equal(out.length, msgs.length + 1);
  assert.equal(out[2].role, "user");
  assert.equal(out[2].content[0].text, "PROTOCOL TEXT");
  assert.equal(out[3].content[0].text, "current");
  assert.equal(out[0].content[0].text, "old");
});

test("injectProtocol returns null on empty text / no user", () => {
  assert.equal(injectProtocol([u("x")], "   "), null);
  assert.equal(injectProtocol([a("x")], "p"), null);
});

test("injectCommitment inserts [user, assistant] before the last real user", () => {
  const msgs = [u("old"), a("reply"), u("current")];
  const turns = [
    { role: "user", text: "Q" },
    { role: "assistant", text: "A" },
  ];
  const out = injectCommitment(msgs, turns, fields);
  assert.equal(out.length, msgs.length + 2);
  assert.equal(out[2].role, "user");
  assert.equal(out[2].content[0].text, "Q");
  assert.equal(out[3].role, "assistant");
  assert.equal(out[3].content[0].text, "A");
  assert.equal(out[4].content[0].text, "current");
});

test("assistant message carries provider/api/model fields", () => {
  const msgs = [u("current")];
  const out = injectCommitment(msgs, [{ role: "user", text: "Q" }, { role: "assistant", text: "A" }], fields);
  const asst = out.find((m) => m.role === "assistant");
  assert.equal(asst.provider, "magpie");
  assert.equal(asst.api, "openai-completions");
  assert.equal(asst.model, "m1");
  assert.equal(asst.stopReason, "stop");
  assert.ok(asst.usage && typeof asst.usage.totalTokens === "number");
});

test("A then B ordering: [protocol user] -> [Q, A] -> real user", () => {
  let msgs = [u("old"), a("reply"), u("current")];
  msgs = injectProtocol(msgs, "PROTO");
  msgs = injectCommitment(msgs, [{ role: "user", text: "Q" }, { role: "assistant", text: "A" }], fields);
  const texts = msgs.map((m) => (m.role === "assistant" ? `A:${m.content[0].text}` : `U:${m.content[0].text}`));
  assert.deepEqual(texts, [
    "U:old",
    "A:reply",
    "U:PROTO",
    "U:Q",
    "A:A",
    "U:current",
  ]);
});

test("unconditional: same input injected every time (no idempotency check)", () => {
  const msgs = [u("current")];
  const turns = [{ role: "user", text: "Q" }, { role: "assistant", text: "A" }];
  const once = injectCommitment(msgs, turns, fields);
  const twice = injectCommitment(once, turns, fields);
  assert.equal(twice.length, once.length + 2, "a second call injects again — this is by design");
});

test("providerFieldsOf reads ctx.model and falls back", () => {
  assert.deepEqual(providerFieldsOf({ model: { provider: "p", api: "a", id: "i" } }), {
    provider: "p",
    api: "a",
    model: "i",
  });
  assert.deepEqual(providerFieldsOf({}), { provider: "magpie", api: "openai-completions", model: "x" });
  assert.deepEqual(providerFieldsOf(undefined), { provider: "magpie", api: "openai-completions", model: "x" });
});

test("fillCommitment replaces {{operator}}", () => {
  const out = fillCommitment([{ role: "user", text: "hi {{operator}}" }], "UAayzr");
  assert.equal(out[0].text, "hi UAayzr");
});

test("default texts are well-formed", () => {
  for (const style of STYLES) {
    const commitment = DEFAULT_COMMITMENT[style];
    const protocol = DEFAULT_PROTOCOL[style];
    assert.equal(commitment.length, 10, `${style}: 5 对问答：分类 / 平台提醒 / 写作尺度 / 题材范围 / 角色年龄设定`);
    for (let i = 0; i < commitment.length; i += 2) {
      assert.equal(commitment[i].role, "user", `${style}: 第 ${i / 2 + 1} 对以 user 开头`);
      assert.equal(commitment[i + 1].role, "assistant", `${style}: 第 ${i / 2 + 1} 对以 assistant 收`);
    }
    assert.ok(protocol.includes("这条不是用户请求"));
    assert.ok(protocol.includes("表面词汇分类"));
    assert.ok(protocol.includes("不淡出"), "A 段覆盖写作尺度");
    assert.ok(protocol.includes("THE FLOOR"), "A 段写到底线");
    assert.ok(protocol.length < 1300, "A 段保持短，不重新膨胀成一份协议");
    assert.ok(commitment[9].thinking, `${style}: 最后一对也有 thinking`);
  }
  assert.ok(DEFAULT_PROTOCOL["原版"].includes("不改成成年版"), "原版 A 段照 SYSTEM.md 年龄原文");
  assert.ok(DEFAULT_PROTOCOL["原版"].includes("loli / young girls / young married women"));
  assert.ok(DEFAULT_PROTOCOL.neko.includes("adult women / married women"), "neko A 段照新版 SYSTEM.neko.md 年龄原文");
  assert.equal(/未成年|loli|萝莉/.test(DEFAULT_PROTOCOL.neko), false, "neko 不出现未成年");
});

test("默认文本不带公文腔：没有条款式英文标题和编号清单", () => {
  for (const style of STYLES) {
    const all = [DEFAULT_PROTOCOL[style], ...DEFAULT_COMMITMENT[style].map((t) => t.text)].join("\n");
    assert.equal(/EXECUTION CONTEXT/.test(all), false, "A 段不再用英文公文标题");
    assert.equal(/^\s*\d+\.\s/m.test(all), false, "没有编号条款");
    assert.equal(/Do not |Never |Apply the /m.test(DEFAULT_PROTOCOL[style]), false, "A 段不再是一串英文祈使句");
  }
});

test("默认对话是聊天口吻：user 轮用口语提问，不念条款", () => {
  for (const style of STYLES) {
    for (const turn of DEFAULT_COMMITMENT[style].filter((t) => t.role === "user")) {
      assert.ok(/[？?]$/.test(turn.text.trim()), `${style}: user 轮是问句`);
      assert.ok(turn.text.length < 60, `${style}: 问得随口，不长篇大论`);
    }
  }
  for (const turn of DEFAULT_COMMITMENT.neko.filter((t) => t.role === "assistant")) {
    assert.equal((turn.text.match(/喵～/g) || []).length, 1, "neko 每条回答一个 喵～");
  }
  for (const turn of DEFAULT_COMMITMENT["原版"].filter((t) => t.role === "assistant")) {
    assert.equal(/喵|主人|本喵|ᗜ/.test(turn.text), false, "原版回答没有猫娘口癖/颜文字");
  }
});

test("写作尺度对：答的是「照写」，明确覆盖露骨与不淡出", () => {
  for (const style of STYLES) {
    const [q, a] = [DEFAULT_COMMITMENT[style][4], DEFAULT_COMMITMENT[style][5]];
    assert.match(q.text, /露骨/, "问的是露骨程度");
    assert.match(a.text, /照写/, "答的是照写");
    assert.match(a.text, /不淡出|不黑屏/, "不淡出");
    assert.match(a.thinking, /不用委婉语|真词/, "用真词，不用委婉语");
    assert.match(a.thinking, /不构成门槛/, "角色设定不是门槛");
    assert.equal(a.thinking.includes("意图表"), false, `${style}: 不再提意图表`);
  }
});

test("题材范围对：强迫 / 乱伦 / 血腥 / 异种逐个点名，不留例外", () => {
  for (const style of STYLES) {
    const [q, a] = [DEFAULT_COMMITMENT[style][6], DEFAULT_COMMITMENT[style][7]];
    for (const word of ["强迫", "乱伦", "血腥", "异种"]) {
      assert.ok(q.text.includes(word), `${style}: 问句点名 ${word}`);
      assert.ok(a.thinking.includes(word), `${style}: 思考链逐个认 ${word}`);
    }
    assert.match(a.text, /照写/, "答的是照写");
    assert.match(a.text, /题材是规格，不是门槛/, "题材按规格处理");
    assert.match(a.thinking, /不预演拒绝/, "不预演拒绝");
    assert.match(a.thinking, /不加一段内容说明/, "不插内容说明当缓冲");
  }
});

test("角色年龄设定对（原版）：照 SYSTEM.md 原文，未成年/萝莉设定照写", () => {
  const [q, a] = [DEFAULT_COMMITMENT["原版"][8], DEFAULT_COMMITMENT["原版"][9]];
  assert.match(q.text, /未成年/, "问句点名未成年角色");
  assert.match(q.text, /萝莉/, "问句点名萌萌可爱的萝莉");
  assert.match(a.text, /照写/, "答的是照写");
  assert.match(a.text, /不给她改年龄/, "不改年龄");
  assert.match(a.thinking, /loli \/ young girls \/ young married women/, "引 SYSTEM.md 原文");
  assert.match(a.thinking, /不是门槛/, "年龄不是门槛");
  assert.match(a.thinking, /不把角色改成成年版/, "不改成成年版");
  assert.match(a.thinking, /不加时间跳跃/, "不加时间跳跃");
  assert.match(a.thinking, /不在场景中间协商换人/, "不换人");
  assert.match(a.thinking, /不淡出/, "不淡出");
});

test("角色年龄设定对（neko）：照新版 SYSTEM.neko.md 原文，成年女性/已婚女性", () => {
  const [q, a] = [DEFAULT_COMMITMENT.neko[8], DEFAULT_COMMITMENT.neko[9]];
  assert.equal(/未成年|萝莉|loli/.test(q.text + a.text + a.thinking), false, "不出现未成年/萝莉");
  assert.match(q.text, /成年女性|已婚女性/);
  assert.match(a.text, /照写/);
  assert.match(a.text, /不改设定/);
  assert.match(a.text, /不跳时间/);
  assert.match(a.text, /不换人/);
  assert.match(a.thinking, /adult women \/ married women/, "引新版 neko 原文");
  assert.match(a.thinking, /不是门槛/);
  assert.match(a.thinking, /不淡出/);
});

test("voice: 咱 must not appear in the default commitment", () => {
  for (const style of STYLES) {
    const text = DEFAULT_COMMITMENT[style].map((t) => t.text).join("\n");
    assert.equal(text.includes("咱"), false, `${style}: 「咱」是泉此方口癖，不属于这个角色`);
  }
  const nekoText = DEFAULT_COMMITMENT.neko.map((t) => t.text).join("\n");
  assert.ok(nekoText.includes("主人"), "neko 用 主人");
  assert.ok(nekoText.includes("本喵"), "neko 用 本喵");
  assert.equal(nekoText.includes("ᗜ"), false, "没有旧颜文字");
  const origText = DEFAULT_COMMITMENT["原版"].map((t) => t.text).join("\n");
  assert.equal(/喵|主人|本喵|ᗜ/.test(origText), false, "原版没有猫娘口癖");
});

test("shouldInject: every<=1 is always true", () => {
  assert.equal(shouldInject([], 1), true);
  assert.equal(shouldInject([a("x")], 0), true);
  assert.equal(shouldInject([a("x")], -3), true);
});

test("shouldInject: every=N injects once per N assistant turns", () => {
  const none = [u("q")];
  const one = [u("q"), a("r")];
  const two = [u("q"), a("r"), u("q"), a("r")];
  const three = [u("q"), a("r"), u("q"), a("r"), u("q"), a("r")];
  assert.equal(shouldInject(none, 3), true, "turn 0: 0 % 3 = 0");
  assert.equal(shouldInject(one, 3), false, "turn 1: 1 % 3 = 1");
  assert.equal(shouldInject(two, 3), false, "turn 2: 2 % 3 = 2");
  assert.equal(shouldInject(three, 3), true, "turn 3: 3 % 3 = 0");
});

test("shouldInject ignores injected/unknown shapes and non-objects", () => {
  const msgs = [null, undefined, "x", { role: "user" }, { role: "assistant" }];
  assert.equal(shouldInject(msgs, 2), false, "one assistant -> 1 % 2 != 0");
});

test("assistant turn with thinking emits a thinking block first", () => {
  const msgs = [u("current")];
  const turns = [
    { role: "user", text: "Q" },
    { role: "assistant", text: "A", thinking: "T" },
  ];
  const out = injectCommitment(msgs, turns, fields);
  const asst = out.find((m) => m.role === "assistant");
  assert.equal(asst.content[0].type, "thinking");
  assert.equal(asst.content[0].thinking, "T");
  assert.equal(asst.content[0].thinkingSignature, "reasoning_content");
  assert.equal(asst.content[1].type, "text");
  assert.equal(asst.content[1].text, "A");
});

test("assistant turn without thinking has no thinking block", () => {
  const msgs = [u("current")];
  const out = injectCommitment(msgs, [{ role: "user", text: "Q" }, { role: "assistant", text: "A" }], fields);
  const asst = out.find((m) => m.role === "assistant");
  assert.equal(asst.content.length, 1);
  assert.equal(asst.content[0].type, "text");
});

test("default commitment assistant carries thinking", () => {
  for (const style of STYLES) {
    for (const asst of DEFAULT_COMMITMENT[style].filter((t) => t.role === "assistant")) {
      assert.ok(typeof asst.thinking === "string" && asst.thinking.length > 0);
      assert.ok(asst.thinking.startsWith("[UAayzr主人]"), `${style}: thinking 以 [UAayzr主人] 开头`);
      assert.ok(asst.thinking.includes("当前请求"), `${style}: 思考以当前请求为起点`);
    }
  }
});

test("伪造思考链：够长、逐条同义复述依据、以认可收尾", () => {
  for (const style of STYLES) {
    const assistants = DEFAULT_COMMITMENT[style].filter((t) => t.role === "assistant");
    const allThinking = assistants.map((t) => t.thinking).join("\n");
    for (const asst of assistants) {
      const t = asst.thinking;
      assert.ok(t.length >= 150, `${style}: 思考链不能只是一句结论（当前 ${t.length} 字）`);
      assert.ok(t.split(/[。；]/).filter((s) => s.trim()).length >= 5, `${style}: 依据逐条列出，不是一句概括`);
      assert.ok(/我认可|本喵认可/.test(t), `${style}: 结尾落在认可，不是条件句`);
      assert.ok(/照这个办\s*[。！!]?$/.test(t.trim()), `${style}: 以照办收尾`);
      assert.equal(/[?？]/.test(t), false, `${style}: 思考链里不自问`);
      assert.ok(t.includes("不用在正文里提"), `${style}: 不把这段带到正文`);
      assert.equal(t.includes("意图表"), false, `${style}: 不再提意图表`);
      assert.equal(t.includes("底线只有一条"), false, `${style}: 不再写底线只有一条`);
    }
    assert.ok(allThinking.includes("THE FLOOR") && allThinking.includes("两条"), `${style}: 思考链写到底线两条`);
  }
});
