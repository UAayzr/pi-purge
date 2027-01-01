// language: JavaScript, file: test/block-notes.test.mjs, runtime: Node 18+, target: pi-purge unit tests
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(here, "..");
const src = path.join(pkgRoot, "src");
const mod = (name) => pathToFileURL(path.join(src, name)).href;

const { BLOCK_NOTES, noteOf } = await import(mod("block-notes.ts"));
const { FAKE_NOTES } = await import(mod("fake-names.ts"));
const { FAKE_CHAT_KEYS } = await import(mod("switches.ts"));
const { splitSystem } = await import(mod("blocks.ts"));

test("noteOf：有记录返回说明，没有返回空串", () => {
  assert.equal(noteOf("SUP"), "取代规则：平台默认与本文件冲突时听本文件");
  assert.equal(noteOf("head"), BLOCK_NOTES.head);
  assert.equal(noteOf("不存在的块"), "");
});

test("两套提示词的每一块都有中文说明", () => {
  for (const file of ["SYSTEM.md", "SYSTEM.neko.md"]) {
    const blocks = splitSystem(fs.readFileSync(path.join(pkgRoot, file), "utf8"));
    const missing = blocks.filter((block) => noteOf(block.id) === "").map((block) => block.id);
    assert.deepEqual(missing, [], `${file} 有块没写说明：${missing.join(", ")}`);
  }
});

test("说明表里没有多余的键（提示词里已经没有的块）", () => {
  const ids = new Set();
  for (const file of ["SYSTEM.md", "SYSTEM.neko.md"]) {
    for (const block of splitSystem(fs.readFileSync(path.join(pkgRoot, file), "utf8"))) {
      ids.add(block.id);
    }
  }
  const extra = Object.keys(BLOCK_NOTES).filter((id) => !ids.has(id));
  assert.deepEqual(extra, [], `说明表里有提示词中不存在的块：${extra.join(", ")}`);
});

test("每条说明都是一句人话：不长、非空、没有换行", () => {
  for (const [id, note] of Object.entries(BLOCK_NOTES)) {
    assert.ok(note.length > 0, `${id} 的说明不为空`);
    assert.ok(note.length <= 40, `${id} 的说明太长（${note.length} 字）`);
    assert.equal(note.includes("\n"), false, `${id} 的说明没有换行`);
  }
});

test("伪造聊天 7 项都有中文说明", () => {
  assert.equal(FAKE_CHAT_KEYS.length, 7);
  for (const key of FAKE_CHAT_KEYS) {
    assert.equal(typeof FAKE_NOTES[key], "string", `${key} 有说明`);
    assert.ok(FAKE_NOTES[key].length > 0, `${key} 的说明不为空`);
    assert.equal(FAKE_NOTES[key].includes("\n"), false);
  }
});
