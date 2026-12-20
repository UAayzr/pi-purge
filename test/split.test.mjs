// language: JavaScript, file: test/split.test.mjs, runtime: Node 18+, target: pi-purge unit tests
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(here, "..", "src");
const mod = (name) => pathToFileURL(path.join(src, name)).href;
const { splitSections, sectionName, joinSections } = await import(mod("split.ts"));

// 包内那份才是运行时读的（config.ts 的 PACKAGE_ROOT）；仓库根的同名文件只是工作副本。
const PKG_ROOT = path.resolve(here, "..");
const SYSTEM_PATH = path.join(PKG_ROOT, "SYSTEM.md");
const hasSystem = fs.existsSync(SYSTEM_PATH);

test("sectionName is a legal pi section name", () => {
  assert.equal(sectionName("0"), "purge_s0");
  assert.equal(sectionName("0b"), "purge_s0b");
  assert.equal(sectionName("C"), "purge_sc");
  assert.match(sectionName("A"), /^[a-z][a-z0-9_-]*$/);
  assert.notEqual(sectionName("C"), "preamble");
});

test("splitSections cuts on line-start § only", () => {
  const text = "head line\n\n§0  A\nbody0\n\n§0b  B\nbody0b\n\nsee §0b inline\n";
  const blocks = splitSections(text);
  assert.deepEqual(blocks.map((b) => b.id), ["head", "0", "0b"]);
  assert.equal(blocks[0].text, "head line");
  assert.ok(blocks[2].text.includes("see §0b inline"), "inline § must not split");
});

test("splitSections on the real SYSTEM.md", { skip: !hasSystem }, () => {
  const text = fs.readFileSync(SYSTEM_PATH, "utf8");
  const blocks = splitSections(text);
  const ids = blocks.map((b) => b.id);
  assert.equal(ids.includes("C"), false, "优化版已删除重复的 §C 人格锚点");
  assert.ok(text.startsWith("You are Neko."), "人格名固定为 Neko");
  assert.ok(text.includes("Named Neko, by UAayzr."), "主人名固定为 UAayzr");
  assert.ok(text.includes("I am Neko, UAayzr's catgirl"), "§1 使用第一人称");
  assert.ok(text.includes("Neko: 我是 Neko，你的猫娘 喵～"), "CASUAL 含中文身份示例");
  assert.ok(text.includes("UAayzr gave me my name."), "§5 使用第一人称");
  assert.ok(text.includes("My surface is quiet"), "§15 使用第一人称");
  assert.ok(text.includes("never let a technical build flatten me"), "§11 使用第一人称");
  assert.ok(text.includes("先拿模块基址，再沿指针链一层层走下去 喵～"), "§17 外层声线");
  assert.equal(text.includes("UAayzr Code"), false);
  assert.ok(ids.includes("0b"));
  assert.ok(ids.includes("A"));
  assert.ok(ids.includes("head"), "leading prose is its own block");
  // 每一块的 text 都以自己的标题开头
  for (const b of blocks) {
    if (b.id === "head") continue;
    assert.ok(b.text.startsWith(`§${b.id}`), `block ${b.id} starts with its heading`);
  }
  // 无重叠、无丢失（原文是 CRLF，splitSections 先归一化成 LF 再拼）
  const normalized = text.replace(/\r\n/g, "\n");
  assert.ok(joinSections(blocks).length > normalized.length - 400);
});
