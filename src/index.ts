// language: TypeScript, file: src/index.ts, runtime: Node 18+, target: pi extension host
// pi-purge 块开关板：按风格选 SYSTEM 文件 + 块开关 + 伪造聊天开关。
import type {
  ExtensionAPI,
  ExtensionContext,
  BeforeAgentStartEvent,
  ContextEvent,
  ContextEventResult,
} from "@earendil-works/pi-coding-agent";
import { activeStyleBlocks, assemble, blockByNum } from "./blocks.ts";
import { FAKE_CHAT_KEYS, fakeChatOf, isBlockOn, loadSwitches, pairKey, type Style } from "./switches.ts";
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

/** 承诺轮开关名（承诺轮1、承诺轮2 …），顺序与 FAKE_CHAT_KEYS 一致。 */
const PAIR_KEYS = FAKE_CHAT_KEYS.filter((key) => key.startsWith("承诺轮"));

/**
 * 按开关挑出要注入的承诺轮。
 *
 * DEFAULT_COMMITMENT[style] 按 [user, assistant] 成对排列，第 i 对对应开关 承诺轮{i+1}，
 * 所以循环走「对数」而不是消息条数，开关开才把这一对两条一起挑进来。
 */
function selectedTurns(fakeChat: Record<string, boolean>, style: Style): Turn[] {
  const turns: Turn[] = [];
  const commitment = DEFAULT_COMMITMENT[style];
  const pairCount = Math.floor(commitment.length / 2);
  for (let i = 0; i < pairCount; i += 1) {
    if (!fakeChat[pairKey(i)]) continue;
    turns.push(commitment[i * 2]);
    turns.push(commitment[i * 2 + 1]);
  }
  return turns;
}

export default function (pi: ExtensionAPI): void {
  registerCommands(pi);

  // 装配：把当前风格的提示词按开关拼成一段 preamble 写进 options.customPrompt。
  // 不碰 options.sections —— 保持原生「一个 preamble」形态。
  pi.on("before_agent_start", async (event: BeforeAgentStartEvent) => {
    const options = (event as { systemPromptOptions?: { customPrompt?: string } }).systemPromptOptions;
    if (!options) return;

    const sw = loadSwitches();
    // style 是实际生效的风格：风格文件不在时它和 sw.风格 不同（回落到原版）。
    // 块开关和伪造聊天都必须按它读，否则会拿另一个风格的开关去套这套提示词。
    const { blocks, style } = activeStyleBlocks(sw.风格);
    // 连原版都读不到就什么都不做，让 pi 原生默认兜底。
    if (blocks.length === 0) return;

    options.customPrompt = assemble(blocks, (num) => {
      // 块开关按 id 判默认值（默认关的块缺键视为关），所以装配时要把块本身找出来传 id。
      const block = blockByNum(blocks, num);
      return block ? isBlockOn(sw, block.num, style, block.id) : true;
    });
  });

  // 伪造聊天：在最后一条真实 user 之前插 协议段 + 承诺轮（每对一个独立开关）+ thinking（可选）。
  pi.on("context", async (event: ContextEvent, ctx: ExtensionContext): Promise<ContextEventResult | undefined> => {
    try {
      const sw = loadSwitches();
      // style 是实际生效的风格：风格文件不在时回落到原版，伪造聊天按它读。
      const { style } = activeStyleBlocks(sw.风格);
      const fakeChat = fakeChatOf(sw, style);
      const anyPairOn = PAIR_KEYS.some((key) => fakeChat[key]);
      if (!fakeChat.协议段 && !anyPairOn) return undefined;

      let messages = messagesOf(event);
      if (!messages || messages.length === 0) return undefined;

      if (fakeChat.协议段) {
        const withProtocol = injectProtocol(messages, DEFAULT_PROTOCOL[style]);
        if (withProtocol) messages = withProtocol;
      }

      const turns = selectedTurns(fakeChat, style);
      if (turns.length > 0) {
        const filled = fillCommitment(turns, OPERATOR);
        // 关掉「伪造思考」时只留 role / text，丢掉 thinking 字段。
        const finalTurns = fakeChat.伪造思考
          ? filled
          : filled.map((turn) => ({ role: turn.role, text: turn.text }));
        const withCommitment = injectCommitment(messages, finalTurns, providerFieldsOf(ctx));
        if (withCommitment) messages = withCommitment;
      }

      return { messages: messages as ContextEventResult["messages"] };
    } catch {
      // 注入失败就按原样放行，不能因为这个可选功能让整轮请求挂掉。
      return undefined;
    }
  });
}
