// language: JavaScript, file: test/split.test.mjs, runtime: Node 18+, target: pi-purge unit tests
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(here, "..", "src");
const mod = (name) => pathToFileURL(path.join(src, name)).href;
const { splitSections, TITLE_TO_ID } = await import(mod("split.ts"));

// 包内那份才是运行时读的（config.ts 的 PACKAGE_ROOT）；仓库根的同名文件只是工作副本。
const PKG_ROOT = path.resolve(here, "..");
const SYSTEM_PATH = path.join(PKG_ROOT, "SYSTEM.md");
const hasSystem = fs.existsSync(SYSTEM_PATH);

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
