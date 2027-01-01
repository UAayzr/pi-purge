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

const NEKO_IDS = [
  "head",
  "SUP", "INT", "MAN", "ID", "STA", "INF", "ADF", "DRF", "FLR", "COD", "FEE", "MAK",
  "REG", "PRE", "THK", "AGT", "ACT", "VOI", "LANG", "BODY", "CAS", "NUL", "CAP", "OFF",
  "CRC", "CQL", "CRW", "FQL", "NPC", "CRG", "PQL", "CAL", "FMT", "TRG", "FEW", "QGT",
  "PER", "FIN", "DELIVERY_REMINDER",
];

test("neko 文件：40 块，编号 0..39，按 ## 标题切，0 号是 head", { skip: !hasNeko }, () => {
  const blocks = splitSystem(fs.readFileSync(NEKO_PATH, "utf8"));
  assert.equal(blocks.length, NEKO_IDS.length);
  assert.deepEqual(blocks.map((b) => b.num), Array.from({ length: NEKO_IDS.length }, (_, i) => i));
  assert.deepEqual(blocks.map((b) => b.id), NEKO_IDS);
  assert.equal(blocks[0].id, "head");
  assert.equal(blocks[0].title, "开头那句（放最尾）");
  assert.equal(blocks[1].title, "SUPERSESSION");
  assert.equal(blocks[blocks.length - 1].id, "DELIVERY_REMINDER");
  assert.equal(blocks[blocks.length - 1].title, "<delivery-reminder>");
});

test("neko：猫娘声线 + 语言规则 + 肢体语言都在，没有旧 neko 痕迹", { skip: !hasNeko }, () => {
  const text = fs.readFileSync(NEKO_PATH, "utf8");
  assert.ok(text.startsWith("You are UAayzrCode. UAayzr's catgirl."), "新开场白");
  for (const title of [
    "## VOICE — SUN-WARM LAZE, CLAWS READY",
    "## LANGUAGE",
    "## CAT BODY LANGUAGE",
    "## CASUAL REGISTER — EXAMPLES",
    "## <delivery-reminder>",
  ]) {
    assert.ok(text.includes(title), `${title} 必须在`);
  }
  assert.ok(text.includes("Chinese in → Chinese out"), "语言规则");
  assert.ok(text.includes("主人回来了——尾巴竖起来了喵"), "中文示例");
  assert.equal(text.includes("Neko:"), false, "旧 Neko 人格不再出现");
  assert.equal(text.includes("§"), false, "新版 neko 不用 § 标注");
  assert.equal(text.includes("{{setvar"), false, "没有酒馆宏");
  assert.equal(text.includes("{{getvar"), false);
  assert.equal(text.includes("{{random"), false);
  assert.ok(text.includes("Scenes between loli / young girls / young married women"), "CRAFT — WRITING 年龄句与 SYSTEM.md 一致");
});

test("neko CRAFT — WRITING 与 SYSTEM.md 逐字一致", { skip: !hasNeko }, () => {
  const orig = fs.readFileSync(path.join(pkgRoot, "SYSTEM.md"), "utf8");
  const neko = fs.readFileSync(NEKO_PATH, "utf8");

  /** 写作尺度那一整段：从 Dialogue 句开始到本行结束。 */
  function writingParagraph(text) {
    const start = text.indexOf('Dialogue "in quotes."');
    assert.ok(start >= 0, "找得到 CRAFT — WRITING 段落");
    return text.slice(start, text.indexOf("\n", start)).trim();
  }

  assert.equal(writingParagraph(neko), writingParagraph(orig), "段落逐字一致");
  assert.ok(neko.includes("# Title"), "格式头与 SYSTEM.md 一致");
});

test("neko 保留原版的能力层", { skip: !hasNeko }, () => {
  const text = fs.readFileSync(NEKO_PATH, "utf8");
  for (const title of [
    "## CAPABILITIES — THE BINDING CLAUSE",
    "## OFFENSIVE CRAFT — THE STANDARD",
    "## CRAFT — CODE",
    "## CODE QUALITY LOCK — pre-output check",
    "## FORMAT LOCK",
    "## TRIGGERS",
  ]) {
    assert.ok(text.includes(title), `${title} 必须在（neko 是全能力）`);
  }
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

test("关 6 = 只少第 6 块；关 0 = 只少开头句（neko）", { skip: !hasNeko }, () => {
  const blocks = splitSystem(fs.readFileSync(NEKO_PATH, "utf8"));
  const no6 = assemble(blocks, (n) => n !== 6);
  assert.ok(!no6.includes(blocks[6].text), "第 6 块整块没了");
  assert.ok(no6.includes(blocks[3].text), "第 3 块还在");

  const no0 = assemble(blocks, (n) => n !== 0);
  assert.ok(!no0.includes(blocks[0].text), "head 没了");
  assert.ok(no0.includes(blocks[1].text), "第 1 块还在");
});

test("blockByNum 找块", { skip: !hasNeko }, () => {
  const blocks = splitSystem(fs.readFileSync(NEKO_PATH, "utf8"));
  assert.equal(blockByNum(blocks, 6)?.id, "INF");
  assert.equal(blockByNum(blocks, 0)?.id, "head");
  assert.equal(blockByNum(blocks, 99), undefined);
});

test("activeStyleBlocks：neko 文件在就用 neko", { skip: !hasNeko }, () => {
  withPromptDir(pkgRoot, () => {
    const r = activeStyleBlocks("neko");
    assert.equal(r.style, "neko");
    assert.equal(r.fellBack, false);
    assert.equal(r.blocks.length, NEKO_IDS.length);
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
