// language: TypeScript, file: src/index.ts, runtime: Node 18+, target: pi extension host
// pi-purge 块开关板：按风格选 SYSTEM 文件 + 块开关 + 伪造聊天开关。
import type {
  ExtensionAPI,
  ExtensionContext,
  BeforeAgentStartEvent,
  ContextEvent,
  ContextEventResult,
} from "@earendil-works/pi-coding-agent";
import { activeStyleBlocks, assemble } from "./blocks.ts";
import { FAKE_CHAT_KEYS, isBlockOn, loadSwitches, pairKey } from "./switches.ts";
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

export default function (pi: ExtensionAPI): void {
  registerCommands(pi);

  // 装配：把当前风格的提示词按开关拼成一段 preamble 写进 options.customPrompt。
  // 不碰 options.sections —— 保持原生「一个 preamble」形态。
  pi.on("before_agent_start", async (event: BeforeAgentStartEvent) => {
    const options = (event as { systemPromptOptions?: { customPrompt?: string } }).systemPromptOptions;
    if (!options) return;

    const sw = loadSwitches();
    const { blocks } = activeStyleBlocks(sw.风格);
    // 连原版都读不到就什么都不做，让 pi 原生默认兜底。
    if (blocks.length === 0) return;

    options.customPrompt = assemble(blocks, (num) => isBlockOn(sw, num));
  });

  // 伪造聊天：在最后一条真实 user 之前插 协议段 + 承诺轮（每对一个独立开关）+ thinking（可选）。
  pi.on("context", async (event: ContextEvent, ctx: ExtensionContext): Promise<ContextEventResult | undefined> => {
    try {
      const sw = loadSwitches();
      const fc = sw.伪造聊天;
      const pairs = FAKE_CHAT_KEYS.filter((k) => k.startsWith("承诺轮"));
      if (!fc.协议段 && !pairs.some((k) => fc[k])) return undefined;

      let messages = messagesOf(event);
      if (!messages || messages.length === 0) return undefined;

      if (fc.协议段) {
        const next = injectProtocol(messages, DEFAULT_PROTOCOL);
        if (next) messages = next;
      }

      // DEFAULT_COMMITMENT 按 [user, assistant] 成对排；第 i 对对应开关 承诺轮{i+1}。
      const turns: Turn[] = [];
      for (let i = 0; i * 2 + 1 < DEFAULT_COMMITMENT.length; i += 1) {
        if (!fc[pairKey(i)]) continue;
        turns.push(DEFAULT_COMMITMENT[i * 2], DEFAULT_COMMITMENT[i * 2 + 1]);
      }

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
