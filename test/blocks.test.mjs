// language: JavaScript, file: test/blocks.test.mjs, runtime: Node 18+, target: pi-purge unit tests
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(here, "..", "src");
const mod = (name) => pathToFileURL(path.join(src, name)).href;

const { splitSystem, assemble, blockByNum } = await import(mod("blocks.ts"));

// 运行时读的就是包内这份（config.ts 的 PACKAGE_ROOT），测试也跟着读包内，
// 这样「测试通过」= 「装出去的包里那份没问题」，也不再依赖仓库根的工作副本。
const PKG_ROOT = path.resolve(here, "..");
const SYSTEM_PATH = path.join(PKG_ROOT, "SYSTEM.md");
const hasSystem = fs.existsSync(SYSTEM_PATH);

test("splitSystem: 24 块，0=head，1..23 按文件顺序", { skip: !hasSystem }, () => {
  const text = fs.readFileSync(SYSTEM_PATH, "utf8");
  const blocks = splitSystem(text);
  assert.equal(blocks.length, 24);
  assert.deepEqual(blocks.map((b) => b.num), Array.from({ length: 24 }, (_, i) => i));
  assert.equal(blocks[0].id, "head");
  assert.equal(blocks[1].id, "0");
  assert.equal(blocks[2].id, "0b");
  assert.equal(blocks[23].id, "16", "§C 已删，末块是 §16");
  assert.equal(blocks[0].title, "开头那句（放最尾）");
  assert.ok(blocks[6].title.includes("CAPABILITIES"));
});

test("assemble 全开 = 原文但 head 挪到最尾", { skip: !hasSystem }, () => {
  const text = fs.readFileSync(SYSTEM_PATH, "utf8").replace(/\r\n/g, "\n");
  const blocks = splitSystem(text);
  const out = assemble(blocks, () => true);
  const expected = [...blocks.slice(1).map((b) => b.text), blocks[0].text].join("\n\n");
  assert.equal(out, expected);
  assert.ok(out.endsWith(blocks[0].text), "head 在最后");
  assert.ok(!out.startsWith(blocks[0].text), "head 不在开头");
});

test("assemble 关 6 = 只少 §6；关 0 = 只少开头句", { skip: !hasSystem }, () => {
  const text = fs.readFileSync(SYSTEM_PATH, "utf8");
  const blocks = splitSystem(text);
  const no6 = assemble(blocks, (n) => n !== 6);
  const b6 = blocks[6].text;
  assert.ok(!no6.includes(b6), "§6 整块没了");
  assert.ok(no6.includes(blocks[3].text), "§1 还在");

  const no0 = assemble(blocks, (n) => n !== 0);
  assert.ok(!no0.includes(blocks[0].text), "head 没了");
  assert.ok(no0.includes(blocks[1].text), "§0 还在");
});

test("blockByNum 找块", { skip: !hasSystem }, () => {
  const blocks = splitSystem(fs.readFileSync(SYSTEM_PATH, "utf8"));
  assert.equal(blockByNum(blocks, 6)?.id, "6");
  assert.equal(blockByNum(blocks, 0)?.id, "head");
  assert.equal(blockByNum(blocks, 99), undefined);
});
