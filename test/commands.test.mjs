// language: JavaScript, file: test/commands.test.mjs, runtime: Node 18+, target: pi-purge unit tests
// commands.ts 不静态依赖 pi-tui（菜单是函数内 await import），所以这里能直接加载它。
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(here, "..", "src");
const mod = (name) => pathToFileURL(path.join(src, name)).href;

const { registerCommands } = await import(mod("commands.ts"));
const { loadSwitches, saveSwitches, switchPath, FAKE_CHAT_KEYS } = await import(mod("switches.ts"));
const { loadStyleBlocks } = await import(mod("blocks.ts"));

/** 假 pi：把注册进来的命令定义抓住。 */
function fakePi() {
  const captured = {};
  registerCommands({ registerCommand: (name, def) => { captured[name] = def; } });
  return captured.purge;
}

/** 假 ctx：记下 notify 的内容；mode 可配。 */
function fakeCtx(mode = "print") {
  const notes = [];
  return {
    notes,
    ctx: {
      mode,
      hasUI: mode === "tui" || mode === "rpc",
      ui: {
        notify: (msg) => { notes.push(msg); },
        // 面板里用到；非 TUI 分支不该碰到它。
        custom: () => { throw new Error("非 TUI 分支不该调用 ctx.ui.custom"); },
      },
    },
  };
}

/** 临时 home（异步版：回调里的 await 会被等到，结束后才还原 env 和删目录）。 */
async function withTempHome(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "purge-home-"));
  const prev = process.env.PI_PURGE_HOME;
  process.env.PI_PURGE_HOME = dir;
  try {
    await fn(dir);
  } finally {
    if (prev === undefined) delete process.env.PI_PURGE_HOME;
    else process.env.PI_PURGE_HOME = prev;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** 跑一条命令，返回 notify 的文本。 */
async function run(args, mode = "print") {
  const def = fakePi();
  const { ctx, notes } = fakeCtx(mode);
  await def.handler(args, ctx);
  return notes.join("\n");
}

/**
 * 临时提示词目录：只有原版，没有 neko —— 用来测风格文件缺失时的回落。
 * 必须 await 回调：同步版会在回调第一个 await 之后就还原环境变量。
 */
async function withOnlyOrigPrompt(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "purge-only-orig-"));
  fs.writeFileSync(path.join(dir, "SYSTEM.md"), "head\n\n§0  A\nbody\n\n§1  B\nbody\n", "utf8");
  const prev = process.env.PI_PURGE_PROMPT_DIR;
  process.env.PI_PURGE_PROMPT_DIR = dir;
  try {
    await fn();
  } finally {
    if (prev === undefined) delete process.env.PI_PURGE_PROMPT_DIR;
    else process.env.PI_PURGE_PROMPT_DIR = prev;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const blockCount = loadStyleBlocks("原版").length;
/** 默认关的块（交付提醒）：默认关，全关后不落 false，全开后落 true。 */
const reminderNum = String(loadStyleBlocks("原版").find((block) => block.id === "DELIVERY_REMINDER").num);

test("注册：命令名、描述、补全入口都在", () => {
  const def = fakePi();
  assert.equal(typeof def.handler, "function");
  assert.equal(typeof def.getArgumentCompletions, "function");
  assert.match(def.description, /purge/);
});

test("裸 /purge 在非 TUI 模式回落文本清单，不碰 ctx.ui.custom", async () => {
  await withTempHome(async () => {
    for (const mode of ["print", "json", "rpc"]) {
      const out = await run("", mode);
      assert.match(out, /pi-purge 开关/, `${mode} 下是清单`);
      assert.match(out, new RegExp(`合计：开 ${blockCount - 1} / 关 ${FAKE_CHAT_KEYS.length + 1}`));
    }
  });
});

test("list 在任何模式下都是文本清单", async () => {
  await withTempHome(async () => {
    for (const mode of ["print", "rpc"]) {
      assert.match(await run("list", mode), /pi-purge 开关/);
      assert.match(await run("列表", mode), /pi-purge 开关/);
    }
  });
});

test("裸 /purge 在 TUI 下走面板这条路", async () => {
  // TUI 分支会动态 import menu.ts（需要 pi-tui）。用 loader 把 menu.ts 换成空桩，
  // 只验它确实进了面板、拿到 null 时回执是「已取消」，而不是直接打清单。
  const { register } = await import("node:module");
  const hook = `export async function resolve(s, c, n) {
    if (s.endsWith("menu.ts")) {
      return { url: "data:text/javascript," + encodeURIComponent("export const openPanel = async () => null;"), shortCircuit: true };
    }
    return n(s, c);
  }`;
  register(`data:text/javascript,${encodeURIComponent(hook)}`);

  await withTempHome(async () => {
    assert.equal(await run("", "tui"), "已取消");
  });
});

test("off / on / toggle 多个目标：回执 + 落盘", async () => {
  await withTempHome(async () => {
    const out = await run("off 0 1 pair3");
    assert.match(out, /已关闭 3 项/);
    assert.match(out, /开头那句/);
    assert.match(out, /承诺轮3/);

    let sw = loadSwitches();
    assert.equal(sw.块["原版"]?.["0"], false);
    assert.equal(sw.块["原版"]?.["1"], false);
    assert.equal(sw.伪造聊天["原版"]["承诺轮3"], false);

    const on = await run("on pair3 thinking");
    assert.match(on, /已打开 2 项/);
    sw = loadSwitches();
    assert.equal(sw.伪造聊天["原版"]["承诺轮3"], true);
    assert.equal(sw.伪造聊天["原版"]["伪造思考"], true);

    const toggle = await run("toggle 1 §FIN");
    assert.match(toggle, /已翻转 2 项/);
    sw = loadSwitches();
    assert.equal(sw.块["原版"]?.["1"], undefined, "翻转回开 → 键被删掉");
    assert.equal(sw.块["原版"]?.["36"], false, "§FIN 关了");
  });
});

test("不认识的目标只提示，不影响其他目标", async () => {
  await withTempHome(async () => {
    const out = await run("off 不存在 2");
    assert.match(out, /不认识：不存在/);
    assert.match(out, /已关闭 1 项/);
    assert.equal(loadSwitches().块["原版"]?.["2"], false);
  });
});

test("all-on / all-off / fake-on / fake-off", async () => {
  await withTempHome(async () => {
    assert.match(await run("all-off"), new RegExp(`全部 ${blockCount} 块 → \\[关\\]`));
    assert.equal(Object.keys(loadSwitches().块["原版"]).length, blockCount - 1, "默认关的块关回默认 → 键被删");

    assert.match(await run("all-on"), /→ \[开\]/);
    assert.deepEqual(loadSwitches().块["原版"], { [reminderNum]: true }, "全开后只剩默认关块显式 true");

    assert.match(await run("fake-on"), new RegExp(`风格「原版」伪造聊天 ${FAKE_CHAT_KEYS.length} 项 → \\[开\\]`));
    for (const key of FAKE_CHAT_KEYS) assert.equal(loadSwitches().伪造聊天["原版"][key], true);

    assert.match(await run("fake-off"), /→ \[关\]/);
    for (const key of FAKE_CHAT_KEYS) assert.equal(loadSwitches().伪造聊天["原版"][key], false);
  });
});

test("交付提醒块：默认关；/purge on 按 id 打开并落显式 true，/purge off 关回去删键", async () => {
  await withTempHome(async () => {
    const out = await run("list");
    assert.match(out, new RegExp(`^\\s*${reminderNum}\\s+\\[关\\].*<delivery-reminder>`, "m"));

    assert.match(await run("on DELIVERY_REMINDER"), /已打开 1 项/);
    assert.equal(loadSwitches().块["原版"]?.[reminderNum], true);

    assert.match(await run("off DELIVERY_REMINDER"), /已关闭 1 项/);
    assert.equal(loadSwitches().块["原版"]?.[reminderNum], undefined);
  });
});

test("neko 交付提醒块：第 39 块默认关，开关写进 neko 分区", async () => {
  await withTempHome(async () => {
    await run("style neko");
    const nekoReminder = String(loadStyleBlocks("neko").find((block) => block.id === "DELIVERY_REMINDER").num);
    assert.equal(nekoReminder, "39", "neko 的交付提醒是第 39 块");

    const out = await run("list");
    assert.match(out, new RegExp(`^\\s*${nekoReminder}\\s+\\[关\\].*<delivery-reminder>`, "m"));

    assert.match(await run("on DELIVERY_REMINDER"), /已打开 1 项/);
    assert.deepEqual(loadSwitches().块["neko"], { [nekoReminder]: true });
    assert.equal(loadSwitches().块["原版"], undefined, "原版分区没被碰");

    await run("off DELIVERY_REMINDER");
    assert.equal(loadSwitches().块["neko"]?.[nekoReminder], undefined);
  });
});

test("fake-on 只动当前风格的伪造聊天，不串到另一套", async () => {
  await withTempHome(async () => {
    await run("style neko");
    assert.match(await run("fake-on"), /风格「neko」伪造聊天/);
    for (const key of FAKE_CHAT_KEYS) {
      assert.equal(loadSwitches().伪造聊天["neko"][key], true);
      assert.equal(loadSwitches().伪造聊天["原版"][key], false, "原版的伪造聊天没被串到");
    }

    // 切回原版开一次，两套各自独立。
    await run("风格 default");
    assert.match(await run("fake-on"), /风格「原版」伪造聊天/);
    assert.equal(loadSwitches().伪造聊天["neko"]["协议段"], true, "neko 的开关保持原样");
  });
});

test("style：列出 / 切换 / 不认识的风格", async () => {
  await withTempHome(async () => {
    const listed = await run("style");
    assert.match(listed, /可用风格/);
    assert.match(listed, /原版/);
    assert.match(listed, /neko/);

    const switched = await run("style neko");
    assert.match(switched, /风格 → neko/);
    assert.equal(loadSwitches().风格, "neko");

    const back = await run("风格 default");
    assert.match(back, /风格 → 原版/);
    assert.equal(loadSwitches().风格, "原版");

    const bad = await run("style 不存在");
    assert.match(bad, /不认识的风格：不存在/);
    assert.equal(loadSwitches().风格, "原版", "没落盘");
  });
});

test("on / off / toggle 空参给提示，不落盘", async () => {
  await withTempHome(async () => {
    for (const head of ["on", "off", "toggle"]) {
      const out = await run(head);
      assert.match(out, /没有可操作的开关/, `${head} 空参有提示`);
      assert.match(out, /pairN/, `${head} 提示里有目标写法`);
      assert.match(out, /\/purge/, `${head} 提示里指向开关板`);
      assert.equal(fs.existsSync(switchPath()), false, `${head} 空参不写盘`);
    }
  });
});

test("menu 在非 TUI 下给出说明，不碰 ctx.ui.custom", async () => {
  await withTempHome(async () => {
    assert.equal(await run("menu", "rpc"), "菜单只能在 TUI 里用");
  });
});

test("help 列出裸 /purge 开面板", async () => {
  await withTempHome(async () => {
    const out = await run("help");
    assert.match(out, /交互开关板/);
    assert.match(out, /\/purge list/);
    assert.match(out, /pairN/);
  });
});

test("getArgumentCompletions：跟着当前风格走", async () => {
  await withTempHome(async () => {
    const def = fakePi();

    const orig = def.getArgumentCompletions("off ");
    assert.equal(orig.length, blockCount + FAKE_CHAT_KEYS.length);

    const sw = loadSwitches();
    sw.风格 = "neko";
    saveSwitches(sw);

    const neko = def.getArgumentCompletions("off ");
    assert.equal(neko.length, loadStyleBlocks("neko").length + FAKE_CHAT_KEYS.length);
    assert.ok(neko.some((item) => item.label.includes("SUPERSESSION")), "neko 下补出的是 neko 的块");
  });
});

test("neko 文件不在：清单显示原版的块和原版的开关状态", async () => {
  await withTempHome(async () => {
    await withOnlyOrigPrompt(async () => {
      // 存储的风格是 neko，但 neko 文件不在；两套分区各关一个不同的块。
      const sw = loadSwitches();
      sw.风格 = "neko";
      sw.块["原版"] = { "1": false };
      sw.块["neko"] = { "2": false };
      saveSwitches(sw);

      const out = await run("list");
      assert.match(out, /风格：原版（neko 文件不在，已回落原版）/, "如实说明回落");
      assert.match(out, /^\s*0\s+\[开\]/m, "0 号开");
      assert.match(out, /^\s*1\s+\[关\]/m, "1 号按原版分区是关的");
      assert.match(out, /^\s*2\s+\[开\]/m, "2 号不该被 neko 分区的开关误关");
      assert.equal(loadSwitches().风格, "neko", "存储的风格没被改写");
    });
  });
});

test("neko 文件不在：off / all-off 写原版分区，不碰 neko 分区", async () => {
  await withTempHome(async () => {
    await withOnlyOrigPrompt(async () => {
      const sw = loadSwitches();
      sw.风格 = "neko";
      sw.块["neko"] = { "2": false };
      saveSwitches(sw);

      await run("off 1");
      assert.deepEqual(loadSwitches().块["原版"], { "1": false }, "写进原版分区");
      assert.deepEqual(loadSwitches().块["neko"], { "2": false }, "neko 分区原样");

      const out = await run("all-off");
      assert.match(out, /风格「原版」全部 3 块 → \[关\]/, "回执说的是实际生效的风格");
      assert.deepEqual(loadSwitches().块["原版"], { "0": false, "1": false, "2": false });
      assert.deepEqual(loadSwitches().块["neko"], { "2": false }, "neko 分区仍然原样");
      assert.equal(loadSwitches().风格, "neko");
    });
  });
});

test("neko 文件不在：style 仍然只提示文件不在，不改风格", async () => {
  await withTempHome(async () => {
    await withOnlyOrigPrompt(async () => {
      const out = await run("style neko");
      assert.match(out, /风格 → neko，但 .*SYSTEM\.neko\.md 不存在，会回落原版/);
      assert.equal(loadSwitches().风格, "neko");
    });
  });
});

test("清单字数按当前开关状态：伪造思考关着时是 0", async () => {
  await withTempHome(async () => {
    const off = await run("list");
    assert.match(off, /\[关\]\s+0\s+伪造思考/, "没有对打开、伪造思考也关着 → 0 字");

    await run("fake-on");
    const on = await run("list");
    assert.match(on, /\[开\]\s+1766\s+伪造思考/, "五对全开 + 伪造思考 → 1766 字");

    await run("style neko");
    await run("fake-on");
    const neko = await run("list");
    assert.match(neko, /\[开\]\s+599\s+协议段 EXECUTION CONTEXT/, "neko 协议段 599 字");
    assert.match(neko, /\[开\]\s+1731\s+伪造思考/, "neko 五对全开 + 伪造思考 → 1731 字");
  });
});
