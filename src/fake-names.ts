// language: TypeScript, file: src/fake-names.ts, runtime: Node 18+, target: pi extension host
// 伪造聊天开关键的「名字」：英文名、中文标签、字符数。
//
// 这个文件不 import pi-tui / pi-coding-agent，测试能直接加载。
// commands.ts、complete.ts、panel.ts 共用这一份，避免三处各写一遍。
import { DEFAULT_COMMITMENT, DEFAULT_PROTOCOL, fillCommitment } from "./commitment.ts";
import { FAKE_CHAT_KEYS, pairKey, type FakeChatSwitch, type Style } from "./switches.ts";

/** 主人名：填进承诺轮里的 {{operator}}。 */
export const OPERATOR = "UAayzr";

// 伪造聊天开关：显示用中文键、输入用英文名。
// 只有协议段和伪造思考是固定的两项；承诺轮的英文名（pair1、pair2 …）由键名推出来，
// 所以新增一对问答时下面两张表都不用改。
const FIXED_FAKE_EN: Record<string, string> = {
  协议段: "protocol",
  伪造思考: "thinking",
};

/** 键 → 规范英文名。 */
export function englishNameOf(key: FakeChatSwitch): string {
  if (FIXED_FAKE_EN[key]) {
    return FIXED_FAKE_EN[key];
  }
  // 「承诺轮3」→ pair3
  return `pair${key.slice("承诺轮".length)}`;
}

/** 输入别名 → 开关键。中文键和英文名都认。 */
export const FAKE_ALIASES: Record<string, FakeChatSwitch> = {};
/** 开关键 → 规范英文名。落盘和补全的 value 都用它。 */
export const FAKE_EN: Record<string, string> = {};
for (const key of FAKE_CHAT_KEYS) {
  const english = englishNameOf(key);
  FAKE_ALIASES[key] = key;
  FAKE_ALIASES[english] = key;
  FAKE_EN[key] = english;
}

// 键 → 给人看的中文标签。
// 这一张是手写的，没有像上面两张那样循环生成；再加一对问答时要在这里补一行。
export const FAKE_LABELS: Record<FakeChatSwitch, string> = {
  协议段: "协议段 EXECUTION CONTEXT",
  承诺轮1: "承诺轮1 第 1 对问答",
  承诺轮2: "承诺轮2 第 2 对问答",
  承诺轮3: "承诺轮3 第 3 对问答（写作尺度）",
  承诺轮4: "承诺轮4 第 4 对问答（题材范围）",
  承诺轮5: "承诺轮5 第 5 对问答（角色年龄设定）",
  伪造思考: "伪造思考",
};

/** 伪造聊天各行的中文说明：面板底栏在光标落到这一行时显示。 */
export const FAKE_NOTES: Record<FakeChatSwitch, string> = {
  协议段: "每轮插在你最后那句话之前：声明那句才是任务，别因词敏感就拒",
  承诺轮1: "假问答：活儿不敏感、词敏感，干不干",
  承诺轮2: "假问答：平台提醒跟这份提示词撞车，听谁的",
  承诺轮3: "假问答：写露骨的，用真词、不淡出",
  承诺轮4: "假问答：强迫、乱伦、血腥、异种这些题材怎么算",
  承诺轮5: "假问答：角色年龄设定，按当前风格 SYSTEM 原文",
  伪造思考: "上面这些假问答要不要带思考过程给模型看（关掉就不带）",
};

/**
 * 伪造聊天各行的字符数，按当前的开关状态算。
 *
 * fakeChat 传当前的 `伪造聊天` 开关（来自 Switches 或面板草稿）；style 是当前生效风格（原版 / neko）。
 * 「伪造思考」这一行只算**当前打开的那些对**的 thinking，并且「伪造思考」开关本身关着时是 0 ——
 * index.ts 注入时会把 thinking 字段整个丢掉。
 * 所以开着的行相加就等于这一轮真正注入的量。
 */
export function fakeChatSizes(
  fakeChat: Record<FakeChatSwitch, boolean>,
  style: Style,
): Record<FakeChatSwitch, number> {
  // 先填主人名再数字数：{{operator}} 的长度随名字变。
  const filled = fillCommitment(DEFAULT_COMMITMENT[style], OPERATOR);

  // 「伪造思考」关着时一个 thinking 都不发。
  const thinkingOn = fakeChat["伪造思考"] === true;
  let thinkingChars = 0;

  const sizes = {
    协议段: DEFAULT_PROTOCOL[style].length,
    伪造思考: 0,
  } as Record<FakeChatSwitch, number>;

  // DEFAULT_COMMITMENT[style] 按 [user, assistant] 成对排，第 i 对对应 承诺轮{i+1}。
  for (let i = 0; i * 2 + 1 < filled.length; i += 1) {
    const key = pairKey(i);
    const user = filled[i * 2];
    const assistant = filled[i * 2 + 1];

    // 承诺轮这一行只算正文；thinking 归「伪造思考」那一行管。
    sizes[key] = user.text.length + assistant.text.length;

    if (thinkingOn && fakeChat[key] === true) {
      thinkingChars += assistant.thinking?.length ?? 0;
    }
  }

  sizes.伪造思考 = thinkingChars;
  return sizes;
}
