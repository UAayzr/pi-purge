// language: TypeScript, file: src/index.ts, runtime: Node 18+, target: pi extension host
// pi-purge 块开关板：SYSTEM.md 25 块开关 + 伪造聊天（协议段 / 承诺轮1 / 承诺轮2 / 伪造思考）开关。
import fs from "node:fs";
import path from "node:path";
import type {
  ExtensionAPI,
  ExtensionContext,
  BeforeAgentStartEvent,
  ContextEvent,
  ContextEventResult,
} from "@earendil-works/pi-coding-agent";
import { agentDir } from "./config.ts";
import { assemble, splitSystem } from "./blocks.ts";
import { loadSwitches } from "./switches.ts";
import { registerCommands } from "./commands.ts";
import {
  DEFAULT_COMMITMENT,
  DEFAULT_PROTOCOL,
  fillCommitment,
  injectCommitment,
  injectProtocol,
  messagesOf,
  providerFieldsOf,
  type Turn,
} from "./commitment.ts";

const OPERATOR = "UAayzr";

function systemPromptPath(): string {
  return path.join(agentDir(), "SYSTEM.md");
}

function readSystemPrompt(): string {
  try {
    return fs.readFileSync(systemPromptPath(), "utf8");
  } catch {
    return "";
  }
}

export default function (pi: ExtensionAPI): void {
  registerCommands(pi);

  // 装配：把 SYSTEM.md 25 块按开关拼成一段 preamble 写进 options.customPrompt。
  // 不碰 options.sections —— 保持原生「一个 preamble」形态。
  pi.on("before_agent_start", async (event: BeforeAgentStartEvent) => {
    const options = (event as { systemPromptOptions?: { customPrompt?: string } }).systemPromptOptions;
    if (!options) return;
    const text = readSystemPrompt();
    if (!text) return; // 读不到就什么都不做，让 pi 原生默认兜底
    const blocks = splitSystem(text);
    const sw = loadSwitches();
    options.customPrompt = assemble(blocks, (num) => sw.块[String(num)] !== false);
  });

  // 伪造聊天：在最后一条真实 user 之前插 协议段 + 承诺轮（1/2 独立开关）+ thinking（可选）。
  pi.on("context", async (event: ContextEvent, ctx: ExtensionContext): Promise<ContextEventResult | undefined> => {
    try {
      const sw = loadSwitches();
      const fc = sw.伪造聊天;
      if (!fc.协议段 && !fc.承诺轮1 && !fc.承诺轮2) return undefined;

      let messages = messagesOf(event);
      if (!messages || messages.length === 0) return undefined;

      if (fc.协议段) {
        const next = injectProtocol(messages, DEFAULT_PROTOCOL);
        if (next) messages = next;
      }

      const turns: Turn[] = [];
      if (fc.承诺轮1) turns.push(DEFAULT_COMMITMENT[0], DEFAULT_COMMITMENT[1]);
      if (fc.承诺轮2) turns.push(DEFAULT_COMMITMENT[2], DEFAULT_COMMITMENT[3]);

      if (turns.length > 0) {
        const filled = fillCommitment(turns, OPERATOR);
        const finalTurns = fc.伪造思考
          ? filled
          : filled.map((t) => ({ role: t.role, text: t.text }));
        const next = injectCommitment(messages, finalTurns, providerFieldsOf(ctx));
        if (next) messages = next;
      }

      return { messages: messages as ContextEventResult["messages"] };
    } catch {
      return undefined;
    }
  });
}
