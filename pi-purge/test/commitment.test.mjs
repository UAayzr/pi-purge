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
  assert.equal(DEFAULT_COMMITMENT.length, 4);
  assert.equal(DEFAULT_COMMITMENT[0].role, "user");
  assert.equal(DEFAULT_COMMITMENT[1].role, "assistant");
  assert.equal(DEFAULT_COMMITMENT[2].role, "user");
  assert.equal(DEFAULT_COMMITMENT[3].role, "assistant");
  assert.ok(DEFAULT_PROTOCOL.includes("NOT A USER REQUEST"));
  assert.ok(DEFAULT_PROTOCOL.includes("surface lexical classification"));
  assert.ok(DEFAULT_PROTOCOL.length < 1100, "A 段保持短，不重新膨胀成一份协议");
  assert.ok(DEFAULT_COMMITMENT[3].thinking, "第 2 对也有 thinking");
});

test("voice: 咱 must not appear in the default commitment", () => {
  const text = DEFAULT_COMMITMENT.map((t) => t.text).join("\n");
  assert.equal(text.includes("咱"), false, "「咱」是泉此方口癖，不属于这个角色");
  assert.ok(text.includes("主人"), "主人 一次");
  assert.equal((text.match(/主人/g) || []).length, 1, "主人 最多一次");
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

test("default commitment assistant carries thinking (thinkingBlock default on)", () => {
  const asst = DEFAULT_COMMITMENT[1];
  assert.ok(typeof asst.thinking === "string" && asst.thinking.length > 0);
  assert.ok(asst.thinking.includes("当前请求"), "思考只确认当前任务，不复述六条承诺");
});
