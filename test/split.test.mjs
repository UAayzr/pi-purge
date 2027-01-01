// language: JavaScript, file: test/split.test.mjs, runtime: Node 18+, target: pi-purge unit tests
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(here, "..", "src");
const mod = (name) => pathToFileURL(path.join(src, name)).href;
const { splitSections, TITLE_TO_ID, NEKO_TITLE_TO_ID } = await import(mod("split.ts"));

// 包内那份才是运行时读的（config.ts 的 PACKAGE_ROOT）；仓库根的同名文件只是工作副本。
const PKG_ROOT = path.resolve(here, "..");
const SYSTEM_PATH = path.join(PKG_ROOT, "SYSTEM.md");
const hasSystem = fs.existsSync(SYSTEM_PATH);
const NEKO_PATH = path.join(PKG_ROOT, "SYSTEM.neko.md");
const hasNeko = fs.existsSync(NEKO_PATH);

test("splitSections cuts on line-start § only", () => {
  const text = "head line\n\n§0  A\nbody0\n\n§0b  B\nbody0b\n\nsee §0b inline\n";
  const blocks = splitSections(text);
  assert.deepEqual(blocks.map((b) => b.id), ["head", "0", "0b"]);
  assert.equal(blocks[0].text, "head line");
  assert.ok(blocks[2].text.includes("see §0b inline"), "inline § must not split");
});

test("splitSections 无 § 的文件按标题行切", () => {
  const text = "opening line\n\nSUPERSESSION\nbody sup\n\nIDENTITY\nbody id\n";
  const blocks = splitSections(text);
  assert.deepEqual(blocks.map((b) => b.id), ["head", "SUP", "ID"]);
  assert.equal(blocks[0].text, "opening line");
  assert.ok(blocks[1].text.startsWith("SUPERSESSION"));
  assert.ok(blocks[2].text.startsWith("IDENTITY"));
});

test("splitSections on the real SYSTEM.md", { skip: !hasSystem }, () => {
  const text = fs.readFileSync(SYSTEM_PATH, "utf8");
  const normalized = text.replace(/\r\n/g, "\n");
  const blocks = splitSections(normalized);
  const ids = blocks.map((b) => b.id);

  assert.ok(text.startsWith("You are UAayzrCode."), "原版人格名固定为 UAayzrCode");
  assert.equal(normalized.includes("§"), false, "原版不靠 § 标注，靠标题行切");
  assert.ok(ids.includes("head"), "开头的开场白是独立 head 块");
  assert.ok(ids.includes("SUP") && ids.includes("CAP") && ids.includes("FIN"));

  // 每一块的 text 都以自己的标题行开头，且标题都在映射表里。
  for (const block of blocks) {
    if (block.id === "head") {
      continue;
    }
    const firstLine = block.text.split("\n")[0];
    assert.equal(TITLE_TO_ID[firstLine], block.id, `block ${block.id} starts with its title`);
  }

  // 无重叠、无丢失：所有块的正文拼起来，长度不该比原文少太多。
  // 差值来自块尾空行被 trim 掉，400 是留的余量。
  const rejoined = blocks.map((b) => b.text).join("\n\n");
  assert.ok(rejoined.length > normalized.length - 400);
});

test("splitSections 带 ## 标题的文件按 markdown 标题切", () => {
  const text = "opening line\n\n## SUPERSESSION\nbody sup\n\n## CAT BODY LANGUAGE\nbody body\n\n### 小标题不算块\nstill body\n";
  const blocks = splitSections(text);
  assert.deepEqual(blocks.map((b) => b.id), ["head", "SUP", "BODY"]);
  assert.equal(blocks[0].text, "opening line");
  assert.ok(blocks[1].text.startsWith("## SUPERSESSION"));
  assert.ok(blocks[2].text.includes("### 小标题不算块"), "三级标题不切块");
});

test("splitSections on the real SYSTEM.neko.md", { skip: !hasNeko }, () => {
  const text = fs.readFileSync(NEKO_PATH, "utf8");
  const normalized = text.replace(/\r\n/g, "\n");
  const blocks = splitSections(normalized);
  assert.equal(blocks.length, 39, "head + 38 节");
  assert.equal(blocks[0].id, "head");
  assert.equal(normalized.includes("§"), false, "新版 neko 不靠 § 标注");
  for (const block of blocks) {
    if (block.id === "head") {
      continue;
    }
    const firstLine = block.text.split("\n")[0];
    assert.ok(firstLine.startsWith("## "), `block ${block.id} starts with ## title`);
    assert.equal(NEKO_TITLE_TO_ID[firstLine.slice(3).trim()], block.id, `block ${block.id} maps back`);
  }
  const rejoined = blocks.map((b) => b.text).join("\n\n");
  assert.ok(rejoined.length > normalized.length - 400);
});

test("SYSTEM.neko.md 每个 ## 标题都在 NEKO_TITLE_TO_ID 里（漏了会静默并进上一块）", { skip: !hasNeko }, () => {
  const text = fs.readFileSync(NEKO_PATH, "utf8");
  const headings = text
    .split(/\r?\n/)
    .filter((line) => line.startsWith("## "))
    .map((line) => line.slice(3).trim());
  const missing = headings.filter((title) => !Object.hasOwn(NEKO_TITLE_TO_ID, title));
  assert.deepEqual(missing, [], `有标题没进映射表：${missing.join(" / ")}`);
  const ids = headings.map((title) => NEKO_TITLE_TO_ID[title]);
  assert.equal(new Set(ids).size, ids.length, "同一张表里 id 不重复");
});
