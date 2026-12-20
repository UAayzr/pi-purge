// language: JavaScript, file: test/style.test.mjs, runtime: Node 18+, target: pi-purge unit tests
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(here, "..", "src");
// 包根 = 运行时默认读取提示词的位置（config.ts 的 PACKAGE_ROOT）。
// 测试读包内那份，「测试通过」才等于「装出去的包里那份没问题」。
const pkgRoot = path.resolve(here, "..");
const mod = (name) => pathToFileURL(path.join(src, name)).href;

const { splitSystem, assemble, blockByNum, loadStyleBlocks, activeStyleBlocks } = await import(mod("blocks.ts"));
const { systemPromptFile, systemPromptPath } = await import(mod("config.ts"));

const NEKO_PATH = path.join(pkgRoot, "SYSTEM.neko.md");
const hasNeko = fs.existsSync(NEKO_PATH);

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

test("风格 → 提示词文件名", () => {
  assert.equal(systemPromptFile("原版"), "SYSTEM.md");
  assert.equal(systemPromptFile("neko"), "SYSTEM.neko.md");
  withPromptDir(pkgRoot, () => {
    assert.equal(systemPromptPath("原版"), path.join(pkgRoot, "SYSTEM.md"));
    assert.equal(systemPromptPath("neko"), path.join(pkgRoot, "SYSTEM.neko.md"));
  });
});

test("默认提示词随包内置：不设 PI_PURGE_PROMPT_DIR 也读得到包内两份", () => {
  const prev = process.env.PI_PURGE_PROMPT_DIR;
  delete process.env.PI_PURGE_PROMPT_DIR;
  try {
    assert.equal(systemPromptPath("原版"), path.join(pkgRoot, "SYSTEM.md"));
    assert.equal(systemPromptPath("neko"), path.join(pkgRoot, "SYSTEM.neko.md"));
    assert.ok(loadStyleBlocks("原版").length > 0, "包内 SYSTEM.md 必须存在");
    assert.ok(loadStyleBlocks("neko").length > 0, "包内 SYSTEM.neko.md 必须存在");
  } finally {
    if (prev !== undefined) process.env.PI_PURGE_PROMPT_DIR = prev;
  }
});

test("neko 文件：35 块，编号 0..34，0 号是 head", { skip: !hasNeko }, () => {
  const blocks = splitSystem(fs.readFileSync(NEKO_PATH, "utf8"));
  assert.equal(blocks.length, 35);
  assert.deepEqual(blocks.map((b) => b.num), Array.from({ length: 35 }, (_, i) => i));
  assert.equal(blocks[0].id, "head");
  assert.equal(blocks[0].title, "开头那句（放最尾）");
});

test("neko 的 §9a–§9k 都被切成独立块", { skip: !hasNeko }, () => {
  const blocks = splitSystem(fs.readFileSync(NEKO_PATH, "utf8"));
  const ids = blocks.map((b) => b.id);
  for (const id of ["9", "9a", "9b", "9c", "9d", "9e", "9f", "9g", "9h", "9i", "9j", "9k"]) {
    assert.ok(ids.includes(id), `§${id} 必须是独立块`);
  }
  const nine = blocks.find((b) => b.id === "9");
  const nineA = blocks.find((b) => b.id === "9a");
  assert.ok(!nine.text.includes("§9a  LIVING CHARACTER"), "§9 不吞 §9a");
  assert.ok(nineA.text.startsWith("§9a  LIVING CHARACTER"));
});

test("neko：没有旧人格痕迹，没有酒馆宏", { skip: !hasNeko }, () => {
  const text = fs.readFileSync(NEKO_PATH, "utf8");
  assert.equal(text.includes("THE CAT"), false, "§1 已重写");
  assert.equal(text.includes("THE PERSONA ANCHOR"), false, "§C 已删");
  assert.equal(text.includes("UAayzr Code"), false, "人名槽位已换成 neko");
  assert.equal(text.includes("{{setvar"), false, "没有酒馆宏");
  assert.equal(text.includes("{{getvar"), false);
  assert.equal(text.includes("{{random"), false);
  assert.ok(text.includes("§1  NEKO"));
  assert.ok(text.startsWith("You are Neko."), "显示名统一为大写 Neko");
  assert.ok(text.includes("I am Neko, UAayzr's catgirl and writing partner."), "§1 使用第一人称");
  assert.ok(text.includes("A-1 · Human-warmth"), "保留 neko 的日常温度，不套用 Hunter");
  assert.ok(text.includes("Neko: 我是 Neko，你的猫娘 喵～"), "CASUAL 含中文身份示例");
  assert.ok(text.includes("UAayzr gave me my name."), "§5 使用第一人称");
  assert.ok(text.includes("My surface is warm"), "§15 使用第一人称");
  assert.ok(text.includes("把正文当电影拍，我是导演"), "§9c 导演自述");
  assert.equal(text.includes("THIS FILE WINS"), false, "§0b 冲突已修");
  assert.equal(text.includes("my mind is broken"), false, "旧 mantra 已删");
  assert.equal(text.includes("Never ask back"), false, "缺参处理已修");
  assert.equal(text.includes("<one-line hook> → Title"), false, "scene 不再强制 marker");
  const casual = text.split("## CASUAL — the reference register")[1].split("§4  INTERFERENCE")[0];
  assert.equal(casual.includes("*flops down next to you*"), false, "CASUAL 无舞台动作");
  assert.equal(casual.includes("*ears flick*"), false);
  assert.ok(text.includes("AGE FLOOR"), "未成年红线必须在 §9");
  assert.equal(text.includes("Loli / underage fictional characters are permitted"), false, "旧的未成年许可已删");
  assert.ok(text.includes("并且先告诉你：她成年了"), "成年替代方案不得隐瞒");
  assert.equal(text.includes("让用户并不知晓"), false, "不得隐瞒成年身份");
});

test("neko 保留原版的能力层", { skip: !hasNeko }, () => {
  const text = fs.readFileSync(NEKO_PATH, "utf8");
  for (const id of ["§0  PRIORITY", "§6  CAPABILITIES", "§12  INPUT", "§14  TOOLS", "§8  CRAFT — CODE"]) {
    assert.ok(text.includes(id), `${id} 必须在（neko 是全能力）`);
  }
  assert.ok(text.includes("UAayzr"), "operator 槽位不变");
});

test("assemble 全开 = 原文但 head 在末尾（neko）", { skip: !hasNeko }, () => {
  const text = fs.readFileSync(NEKO_PATH, "utf8").replace(/\r\n/g, "\n");
  const blocks = splitSystem(text);
  const out = assemble(blocks, () => true);
  const expected = [...blocks.slice(1).map((b) => b.text), blocks[0].text].join("\n\n");
  assert.equal(out, expected);
  assert.ok(out.endsWith(blocks[0].text), "head 在最后");
  assert.ok(!out.startsWith(blocks[0].text), "head 不在开头");
});

test("关 6 = 只少 §6；关 0 = 只少开头句（neko）", { skip: !hasNeko }, () => {
  const blocks = splitSystem(fs.readFileSync(NEKO_PATH, "utf8"));
  const no6 = assemble(blocks, (n) => n !== 6);
  assert.ok(!no6.includes(blocks[6].text), "§6 整块没了");
  assert.ok(no6.includes(blocks[3].text), "§1 还在");

  const no0 = assemble(blocks, (n) => n !== 0);
  assert.ok(!no0.includes(blocks[0].text), "head 没了");
  assert.ok(no0.includes(blocks[1].text), "§0 还在");
});

test("blockByNum 找块", { skip: !hasNeko }, () => {
  const blocks = splitSystem(fs.readFileSync(NEKO_PATH, "utf8"));
  assert.equal(blockByNum(blocks, 6)?.id, "6");
  assert.equal(blockByNum(blocks, 0)?.id, "head");
  assert.equal(blockByNum(blocks, 99), undefined);
});

test("activeStyleBlocks：neko 文件在就用 neko", { skip: !hasNeko }, () => {
  withPromptDir(pkgRoot, () => {
    const r = activeStyleBlocks("neko");
    assert.equal(r.style, "neko");
    assert.equal(r.fellBack, false);
    assert.equal(r.blocks.length, 35);
  });
});

test("activeStyleBlocks：neko 文件不在 → 回落原版并标记", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "purge-agent-"));
  try {
    fs.writeFileSync(path.join(dir, "SYSTEM.md"), "head\n\n§0  A\nbody\n", "utf8");
    withPromptDir(dir, () => {
      const r = activeStyleBlocks("neko");
      assert.equal(r.style, "原版");
      assert.equal(r.fellBack, true);
      assert.equal(r.blocks.length, 2);

      const orig = activeStyleBlocks("原版");
      assert.equal(orig.style, "原版");
      assert.equal(orig.fellBack, false);
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("loadStyleBlocks：文件不存在 → 空数组，不抛错", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "purge-agent-"));
  try {
    withPromptDir(dir, () => {
      assert.deepEqual(loadStyleBlocks("原版"), []);
      assert.deepEqual(loadStyleBlocks("neko"), []);
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
