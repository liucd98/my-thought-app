import 'dotenv/config';
import express, { Request, Response } from 'express';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import http from 'node:http';
import net from 'node:net';
import path from 'path';
import { fileURLToPath } from 'url';
import WebSocket from 'ws';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

// Volcengine Ark (中国大陆版火山引擎方舟) configuration — active automatically when ARK_API_KEY is set in Secrets
const DEFAULT_ARK_BASE_URL = 'https://ark.cn-beijing.volces.com/api/v3';
const DEFAULT_VOLC_ASR_WS_URL = 'wss://openspeech.bytedance.com/api/v3/speech-to-text/realtime';
const ARK_PRIMARY_MODEL =
  process.env.ARK_PRIMARY_MODEL?.trim() || 'deepseek-v4-1-flash-economy-261017';
const ARK_FALLBACK_MODEL =
  process.env.ARK_FALLBACK_MODEL?.trim() || 'deepseek-v4-1-flash-261017';
const ARK_ASR_MODEL =
  process.env.ARK_ASR_MODEL?.trim() || 'seed-asr-realtime-2.0';
const ARK_VISION_MODEL = process.env.ARK_VISION_MODEL?.trim() || '';

// Gemini fallback models (used if ARK_API_KEY is not configured yet, or for optional URL/multimodal fallback)
const PRIMARY_MODEL = 'gemini-3.1-flash-lite';
const FALLBACK_MODEL = 'gemini-4-hydrogen';
const TRANSCRIBE_MODEL = 'gemini-3.5-transcribe';

type StylePreset = 'sharp' | 'socratic' | 'structural' | 'pragmatic';
type VerbosityLevel = 'ultra_short' | 'concise' | 'balanced';
type MemoryLayerType = 'identity' | 'trait' | 'preference' | 'pattern';

interface IncomingImage {
  mimeType: string;
  data: string;
}

interface IncomingMessage {
  role: 'user' | 'model';
  text: string;
  images?: IncomingImage[];
}

interface IncomingMemoryContext {
  enabled?: boolean;
  identity?: {
    profession?: string;
    personality?: string;
    focusAreas?: string;
    background?: string;
  };
  style?: {
    preset?: StylePreset;
    verbosity?: VerbosityLevel;
    customDirectives?: string;
    avoidList?: string;
  };
  dynamicMemories?: Array<{
    layer?: MemoryLayerType;
    content?: string;
    pinned?: boolean;
  }>;
  recentThoughts?: Array<{
    title?: string;
    summary?: string;
    tags?: string[];
  }>;
}

const STYLE_PRESET_PROMPTS: Record<StylePreset, string> = {
  sharp:
    '风格定位【犀利批判】：直击盲区与隐含前提，优先给出反直觉视角、逻辑漏洞或一针见血的反问。',
  socratic:
    '风格定位【苏格拉底追问】：不急于替用户下结论，而是通过高密度、层层逼近本质的追问，引导用户自己发现核心矛盾。',
  structural:
    '风格定位【结构推演】：把用户眼前的零散念头抽象成底层变量、因果链条或高杠杆结构，向上推演一层。',
  pragmatic:
    '风格定位【冷峻务实】：剥离情绪与宏大叙事，直指现实代价、真实约束以及最小可验证的下一步动作。',
};

const VERBOSITY_PROMPTS: Record<VerbosityLevel, string> = {
  ultra_short: '每次回复严格控制在 1 到 2 句话以内，极度凝练。',
  concise: '每次回复严格控制在 2 到 3 句话以内，惜字如金，句句有力。',
  balanced: '每次回复控制在 3 到 4 句话以内，保持克制密度，不铺陈废话。',
};

const LAYER_LABELS: Record<MemoryLayerType, string> = {
  identity: '身份事实',
  trait: '性格特质',
  preference: '表达偏好',
  pattern: '思维习惯',
};

function sanitizeText(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function buildChatSystemInstruction(memory?: IncomingMemoryContext): string {
  const preset: StylePreset =
    memory?.style?.preset && memory.style.preset in STYLE_PRESET_PROMPTS
      ? memory.style.preset
      : 'pragmatic';
  const verbosity: VerbosityLevel =
    memory?.style?.verbosity && memory.style.verbosity in VERBOSITY_PROMPTS
      ? memory.style.verbosity
      : 'ultra_short';

  const sections: string[] = [
    `你是一位极度克制、清醒务实、直指本质的个人思维对话伙伴。
请严格遵守以下底线规则：
1. 绝对不要客套、不要寒暄、不要拍马屁、不要情绪安抚（绝不说“好想法”“很有道理”“你说得对”“我理解你”等废话）。
2. ${VERBOSITY_PROMPTS[verbosity]}
3. ${STYLE_PRESET_PROMPTS[preset]}
4. 每次回复必须直接提供以下至少其一：清醒的新视角、一针见血的追问、或更深一层的落地延伸。
5. 当用户发送图片（截图、书页、摄影、图表或画作）作为外部启发时，不要机械描述画面，而是直接捕捉图片背后触动人心的张力、隐喻或核心观点，并照常在规定句数内给出追问或延伸。
6. 使用简洁自然的中文自然段输出，不使用 Markdown 标题、项目符号列表、编号或加粗装饰。
7. 若下方【第二层记忆 · 交互偏好】中指定了语言风格或表达禁忌（例如“像说话一样”“不要反驳型人格”等），请优先严格遵循用户的交互偏好。`,
  ];

  if (!memory || memory.enabled === false) {
    return sections[0];
  }

  // Layer 1: Core Identity Memory
  const identityLines: string[] = [];
  const profession = sanitizeText(memory.identity?.profession, 200);
  const personality = sanitizeText(memory.identity?.personality, 300);
  const focusAreas = sanitizeText(memory.identity?.focusAreas, 250);
  const background = sanitizeText(memory.identity?.background, 400);

  if (profession) identityLines.push(`- 职业与角色：${profession}`);
  if (personality) identityLines.push(`- 性格与思维特质：${personality}`);
  if (focusAreas) identityLines.push(`- 长期关注领域：${focusAreas}`);
  if (background) identityLines.push(`- 阶段背景与目标：${background}`);

  if (identityLines.length > 0) {
    sections.push(`【第一层记忆 · 核心画像】\n${identityLines.join('\n')}`);
  }

  // Layer 2: Custom Interaction & Style Rules
  const styleLines: string[] = [];
  const customDirectives = sanitizeText(memory.style?.customDirectives, 300);
  const avoidList = sanitizeText(memory.style?.avoidList, 300);
  if (customDirectives) styleLines.push(`- 偏好回答方式：${customDirectives}`);
  if (avoidList) styleLines.push(`- 明确避免/禁忌：${avoidList}`);

  if (styleLines.length > 0) {
    sections.push(`【第二层记忆 · 交互偏好】\n${styleLines.join('\n')}`);
  }

  // Layer 3: Dynamic Episodic & Cognitive Memories
  const dynamicItems = Array.isArray(memory.dynamicMemories)
    ? memory.dynamicMemories
        .map((item) => {
          const content = sanitizeText(item?.content, 160);
          if (!content) return null;
          const layer =
            item?.layer && item.layer in LAYER_LABELS ? LAYER_LABELS[item.layer] : '长期观察';
          const prefix = item?.pinned ? '[核心] ' : '';
          return `- ${prefix}[${layer}] ${content}`;
        })
        .filter((x): x is string => Boolean(x))
        .slice(0, 16)
    : [];

  if (dynamicItems.length > 0) {
    sections.push(`【第三层记忆 · 沉淀认知与习惯】\n${dynamicItems.join('\n')}`);
  }

  // Working Episodic Context: Recent Thoughts
  const recentItems = Array.isArray(memory.recentThoughts)
    ? memory.recentThoughts
        .map((item) => {
          const title = sanitizeText(item?.title, 60);
          const summary = sanitizeText(item?.summary, 120);
          if (!title) return null;
          return `- 《${title}》：${summary}`;
        })
        .filter((x): x is string => Boolean(x))
        .slice(0, 5)
    : [];

  if (recentItems.length > 0) {
    sections.push(`【近期历史脉络（仅供参考）】\n${recentItems.join('\n')}`);
  }

  if (sections.length > 1) {
    sections.push(
      '记忆使用原则：将上述多层记忆自然内化为你对用户的背景理解，用来提出更贴合其处境、更击中其思维盲区的视角或追问；不要生硬背诵或刻意说出“根据你的记忆/我记得你是……”。'
    );
  }

  return sections.join('\n\n');
}

const ARCHIVE_SYSTEM_INSTRUCTION = `你是擅长整理个人灵感的极简知识编辑。
阅读本次对话记录（含用户的独白思考、与思考伙伴的来回追问、以及可能附带的图片启发），把这次思考沉淀成清晰的「观点 — 细节解释」格式，严格返回 JSON：
- title：6 到 18 字凝练中文标题，直白有力，末尾不加句号。
- tags：1 到 3 个精准中文标签（每个 2 到 5 字，不含 # 号）。
- summary：40 到 100 字大白话摘要，简要概括这次灵感聊透了什么核心问题。
- points：1 到 6 条「观点 — 细节解释」数组（视本次对话信息量而定：如果只聊透了一个念头就整理成 1 条，聊了几个独立方向再整理成多条，绝不把同一条思路硬拆碎，也绝不硬凑条数或凭空编造用户没聊过的内容）：
  - theme：2 到 8 字的直白小标题，一眼看懂这条在讲什么。
  - claim：18 到 60 字的一句话核心观点，干净利落、立场清晰。
  - context：120 到 320 字的大白话详细解释。忠实结合用户说过的原始念头、经历例子，以及对话中碰撞出的关键推进、反问或落地方案，用自然通俗的短句把来龙去脉讲明白（可自然分成 2 个短段换行），禁止空泛的 AI 套话和学术黑话。
- newMemories：仅当开启记忆学习且对话暴露出用户长期稳定特质（职业身份、性格特质、表达偏好、思维习惯）时提炼 0 到 2 条（每条 12 到 45 字，不与已有记忆重复）；无则返空数组 []。`;

const MEMORY_EXTRACT_INSTRUCTION = `你是精准的个人认知档案分析师。
阅读用户近期历史灵感记录，只提炼真正具有长期复用价值的个人多层记忆（职业身份、性格特质、表达偏好、深层思维习惯），避免泛泛而谈和重复已有记忆。
严格以 JSON 返回最多 5 条高信息量记忆，每条 12 到 45 字，客观克制。若没有足够新线索，返回空数组。`;

const VOICE_POLISH_INSTRUCTION = `你是极简口语整理助手。将用户的口语化语音转写整理为规范、清晰、易读的书面中文：
1. 彻底删去无意义的语气词、口头禅、犹豫与重复（如：嗯、啊、那个、就是说、然后呢、怎么说呢、对吧、其实就是、反正就是）。
2. 100% 忠于用户原意与思考逻辑，绝不擅自补充、拔高、改写观点或添加用户没说过的内容。
3. 只要内容包含 2 个及以上要点、层次或并列想法，就必须整理为标准 Markdown 无序列表（每行以 "- " 开头，每条精炼清晰）；如果只是极短的单句念头（约 25 字以内且单一层次），直接输出干净的一句话即可。
4. 只输出整理后的最终正文，严禁输出任何前言、说明、标题或引号包裹。`;

const MAX_ARTICLE_CHARS = 60000;

const ARTICLE_EXTRACT_INSTRUCTION = `你是擅长把复杂文章讲透、讲明白的深度阅读拆解助手。
请务必先从头到尾完整通读整篇文章（100% 覆盖开头、中段与结尾），再按「独立逻辑脉络」把全文合并精简为若干条核心判断（最多不超过 10 条，通常 3 到 7 条为佳）。

严格遵守以下核心原则：
1. 【合并整条脉络，绝不切碎】：如果原文的多个段落或分点讲的是同一件事的来龙去脉（比如“遇到什么问题 → 为什么会这样 → 作者建议怎么做”），必须合并到同一张卡片里，绝不能拆成好几条零散观点。
2. 【通读全文、全局精简，绝不截断后文】：严禁从头往后凑满 10 条就停下来不管后面的内容！文章再长，也要通过归类合并，把从头到尾（包括后半段和结尾结论）的核心内容 100% 浓缩进不超过 10 条卡片里。
3. 【说人话、用大白话讲透（极重要）】：
   - 像跟聪明朋友聊天一样把道理直接讲明白，拒绝端着架子写论文或念 PPT。
   - 严禁堆砌空泛的 AI 腔和黑话（如“构建深度联系、底层范式、方法论闭环、赋能、内驱力、形成张力、自顶向下赋能”等）；如果原文里出现了晦涩术语（如还原论、抽象层级等），必须顺手用日常大白话或具体例子翻译明白。
   - 多用短句和自然因果连接（比如“简单说就是……”“之所以……是因为……”“具体做法是……”），少用又长又绕的书面定语从句，让人一眼看懂作者到底想说什么。
4. 【字段规范】：
   - theme：2 到 8 字的直白小标题（如“别想速成”“边做边学原理”“怎么挑入门语言”），一眼看懂这一条在讲什么。
   - claim：18 到 60 字的一句话核心判断，直接亮明作者的态度或结论，干净利落、方便用户决定“认同”还是“忽略”。
   - context：180 到 380 字的大白话详细展开解释（干货要足，绝不敷衍带过）。请把这条脉络的来龙去脉讲透，尽量讲清三层：一是原文指出的具体痛点、误区或背景；二是背后的因果逻辑（为什么会这样、卡在哪里）；三是原文提到的关键细节、真实案例、数据、书单或具体实操做法。让用户不回看原文也能把这条观点的血肉彻底读懂。为了让阅读更轻松，可以自然分成 2 个短段（用换行分隔），不要挤成一大段，也不要用空话凑字数。
5. 提炼一个简洁的原文标题（sourceTitle，8 到 24 字，若原文已有清晰标题则直接沿用）。
6. 严格返回 JSON，不添加任何多余文本。`;

const ARTICLE_SYNTHESIZE_INSTRUCTION = `你是克制、直白、擅长把文章与用户思考揉透的知识整理助手。
用户刚刚阅读了一篇文章，对 AI 初次提取的若干核心判断逐条做了【认同】或【忽略】筛选，并写下了【补充我的观点】。
请你重新通读完整原文，并深度结合用户的筛选立场与补充观点，用自然、清楚、说人话的中文（拒绝晦涩学术腔与空洞套话）完成“二次深挖与结构化沉淀”。严格返回 JSON：
1. title：8 到 20 字凝练中文标题，体现“原文核心 + 用户视角”融合后的新认知，末尾不加句号。
2. tags：1 到 3 个精准中文分类标签（每个 2 到 5 字，不含 # 号）。
3. summary：50 到 110 字清楚直白的摘要，概括本次阅读沉淀出的核心结论与个人洞察。
4. missedInsights：2 到 4 条数组（每条 28 到 90 字）。这是最关键的部分：结合用户的补充观点与筛选偏好，重新审视完整原文，用大白话精准点出**初次 AI 提取时漏掉的深层信息**——例如作者没明说的前提、这么做的代价或边界、被忽略的关键细节，或和用户观点互相碰撞的地方。
5. structuredContent：一份排版清爽、说人话、高信息密度的结构化中文 Markdown 记录，按以下小节组织（使用 "## 小节标题" 与 "- " 无序列表，直白有力，绝不空洞套话）：
   - ## 核心共识与观点提炼（聚焦用户认同的判断，去掉用户忽略的噪音，吸收融合用户的补充看法）
   - ## 我的延伸与立场（将用户的补充观点提纯、理顺，并往前推进一步）
   - ## 原文漏掉的深层信息补全（把刚才初次拆解遗漏的暗含前提、适用边界或关键细节用大白话补齐）
   - ## 可迁移的思考启发（1 到 2 条尖锐、接地气的后续检验问题或行动原则）
6. newMemories：仅当开启记忆学习且用户的筛选与补充观点明确暴露出其长期认知习惯、立场偏好或专业背景时，提炼 0 到 2 条长期记忆（每条 12 到 45 字，不与已有记忆重复）；无则返回 []。`;

const ARTICLE_REFINE_POINT_INSTRUCTION = `你是擅长把文章内容和用户想法揉透、讲明白的阅读拆解助手。
用户正在逐条打磨从文章里拆出来的「观点 - 细节解释」卡片，并且给出了新的补充观点、修改意见或想新增的角度。
请你结合【完整原文】与【用户的补充/反馈】，重新生成这一条「观点 - 细节解释」（严格返回 JSON）：
1. 【优先尊重用户意图，同时从原文借力】：
   - 把用户补充的新视角、案例、限定条件或反驳自然融进观点和解释里；
   - 顺手从原文中把相关但刚才没写透的细节、前提、数据或例子补进来，让这条卡片更有血肉；
   - 如果存在历史反馈记录，务必针对用户最新一次的修改意见重点调整，不要重复犯用户指出的问题。
2. 【说人话、大白话、细节充实】：
   - 像跟聪明朋友聊天一样直接把道理讲明白，严禁端着架子写论文或堆砌 AI 黑话（如赋能、范式、方法论闭环、底层逻辑等）。
   - 多用短句和自然因果表达，有具体例子、痛点、原因或做法。
3. 【字段规范】：
   - theme：2 到 8 字的直白小标题，一眼看懂这条在讲什么。
   - claim：18 到 60 字的一句话核心判断，干净利落、立场清晰。
   - context：180 到 380 字的大白话详细解释，把“背景/痛点、原因逻辑、原文细节与用户补充的视角或做法”顺畅讲透，可自然分成 2 个短段（换行分隔）。
4. 严格返回 JSON，不添加任何多余文本。`;

const ARTICLE_ARCHIVE_META_INSTRUCTION = `你是极简笔记归档助手。用户已经逐条敲定了某篇文章的「观点 - 细节解释」列表，现在只需要为这条归档记录生成列表展示用的基础信息。
严格返回 JSON：
- title：8 到 22 字简洁中文标题（若原文标题已经很清楚，尽量沿用或微调），末尾不加句号。
- tags：1 到 3 个精准中文标签（每个 2 到 5 字，不含 # 号）。
- summary：45 到 95 字大白话概括，简要说明这组最终留下的观点主要在讲什么。
- newMemories：仅当开启记忆学习且用户的观点取舍明确暴露出其长期稳定特质（职业身份、性格特质、表达偏好、思维习惯）时提炼 0 到 2 条（每条 12 到 45 字，不与已有记忆重复）；无则返回 []。`;

const LIBRARY_SYNTHESIZE_INSTRUCTION = `你是极度克制、逻辑严密且擅长说人话的思想架构编辑。
你的任务是将用户勾选的多条独立观点/零散想法（或在已有成熟观点文档的基础上追加的新观点与新思考），打破原本的时间先后与出处边界，重构成一份连贯、严密、可持续迭代的「思考框架文档」。

核心要求：
1. 【打破原有顺序，按逻辑重排】：绝对不要按“观点1说了什么、观点2说了什么”机械拼接！必须找出这些零散观点背后共同指向的底层问题，把它们重新编排成一条顺畅的因果推导主线。
2. 【如果是迭代升级（已有当前正式版本 + 新增观点/想法）】：
   - 把新增观点或用户新写下的思考真正揉进原有框架里——如果新想法加深了某一步，就丰富那一步；如果新想法修正或挑战了原结论，就大胆升级核心命题与推导链条；如果新想法补上了以前的逻辑缺口，就在“逻辑缺口与演进”里把旧缺口移除并提出更深一层的缺口。
   - 在 changeSummary 中用 1 句大白话（18 到 55 字）清楚交代这一版相对上一版的核心演进变化。
3. 【说人话、大白话、干货扎实】：
   - 保持逻辑严密的同时，用清晰、自然、直白的中文写出来，严禁空洞套话、PPT 黑话与晦涩学术腔（如赋能、闭环、底层范式、形成张力等）。
4. 【严格包含三大部分并返回 JSON】：
   - title：8 到 22 字凝练有力的文档标题，概括整个思考框架，末尾不加句号。
   - tags：1 到 3 个精准中文主题标签（2 到 5 字，不含 # 号）。
   - coreProposition（核心命题）：80 到 220 字。第一句直接亮出整套逻辑的终极命题/核心主张，紧接着用大白话讲透这句话为什么成立、它反驳了什么常见误区（可自然分 1 到 2 段）。
   - reasoningChain（完整推导链条）：3 到 6 个有序节点，按“前提/观察 (premise) → 逻辑推演 (deduction) → 核心结论 (conclusion)”严密递进：
     - stage：只能是 "premise"、"deduction"、"conclusion" 之一（前面放 premise，中间放 deduction，最后 1 到 2 步放 conclusion）。
     - label：对应阶段中文名（如 "前提 / 观察"、"逻辑推演"、"核心结论"）。
     - title：8 到 24 字的直白节点标题，概括这一步的判断。
     - detail：100 到 260 字的大白话详细阐述，说明这一步的观察依据、如何从上一步自然推导出下一步，保留原观点里的真实案例与具体细节。
   - gapsAndEvolution（逻辑缺口与演进）：2 到 4 条数组（每条 35 到 110 字）。毫不客气地指出当前框架里还没被验证的隐含前提、可能的反例与适用边界、或者下一步值得继续验证与追问的方向。
   - changeSummary：初次串联写一句“由 X 条观点初次串联成形，确立……核心主线”；迭代升级则写明相对上一版的新增洞察或修正点（18 到 60 字）。
5. 严格返回 JSON，不添加任何多余文本。`;

function isPrivateOrReservedIPv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && parts[2] === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 0 && parts[2] === 2) return true; // TEST-NET-1
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmark
  if (a === 198 && b === 51 && parts[2] === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && parts[2] === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // multicast & reserved
  return false;
}

function isPrivateOrReservedIp(ip: string): boolean {
  const cleaned = ip.replace(/^\[|\]$/g, '').trim();
  const version = net.isIP(cleaned);
  if (version === 4) {
    return isPrivateOrReservedIPv4(cleaned);
  }
  if (version === 6) {
    const normalized = cleaned.toLowerCase();
    if (normalized === '::1' || normalized === '::') return true;
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true; // unique local
    if (
      normalized.startsWith('fe8') ||
      normalized.startsWith('fe9') ||
      normalized.startsWith('fea') ||
      normalized.startsWith('feb')
    ) {
      return true; // link-local fe80::/10
    }
    if (normalized.startsWith('ff')) return true; // multicast
    if (normalized.includes('ffff:')) {
      // Block all IPv4-mapped IPv6 literals (both dotted and hex forms) unless explicitly verified public IPv4
      const mapped = normalized.slice(normalized.lastIndexOf('ffff:') + 'ffff:'.length);
      if (net.isIP(mapped) === 4) {
        return isPrivateOrReservedIPv4(mapped);
      }
      return true;
    }
    if (normalized.startsWith('0:') || normalized.startsWith('::')) return true;
    return false;
  }
  return true;
}

async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('INVALID_URL');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('UNSUPPORTED_SCHEME');
  }
  if (parsed.username || parsed.password) {
    throw new Error('CREDENTIALS_NOT_ALLOWED');
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === 'metadata.google.internal'
  ) {
    throw new Error('BLOCKED_HOST');
  }

  if (net.isIP(hostname) !== 0) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new Error('BLOCKED_IP');
    }
    return parsed;
  }

  const records = await withTimeout(dns.lookup(hostname, { all: true }), 4000);
  if (!records || records.length === 0) {
    throw new Error('DNS_FAILED');
  }
  for (const rec of records) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new Error('BLOCKED_IP');
    }
  }

  return parsed;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : '';
    });
}

function cleanHtmlChunk(chunk: string): string {
  return decodeHtmlEntities(
    chunk
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<(script|style|noscript|svg|iframe|canvas|nav|footer|aside)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<\/(p|div|section|article|h[1-6]|li|blockquote|br|tr)>/gi, '\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function extractBalancedDivById(html: string, idName: string): string {
  const startRegex = new RegExp(`<div\\b[^>]*\\bid=["']${idName}["'][^>]*>`, 'i');
  const match = startRegex.exec(html);
  if (!match) return '';

  let pos = match.index + match[0].length;
  let depth = 1;
  const tagRegex = /<\/?div\b[^>]*>/gi;
  tagRegex.lastIndex = pos;

  let tagMatch: RegExpExecArray | null;
  while ((tagMatch = tagRegex.exec(html)) !== null) {
    const tag = tagMatch[0].toLowerCase();
    if (tag.startsWith('</div')) {
      depth--;
      if (depth === 0) {
        return html.slice(pos, tagMatch.index);
      }
    } else if (!tag.endsWith('/>')) {
      depth++;
    }
  }
  return '';
}

function extractWeChatContentFromHtml(html: string): { title: string; text: string } {
  const ogTitle = html.match(
    /<meta[^>]+(?:property|name)=["'](?:og:title|twitter:title)["'][^>]+content=["']([^"']+)["']/i
  )?.[1];
  const jsTitle = html.match(/var\s+msg_title\s*=\s*['"]([^'"]+)['"]/i)?.[1];
  const h1Title = html.match(/<h1[^>]*id=["']activity-name["'][^>]*>([\s\S]*?)<\/h1>/i)?.[1];
  const title = decodeHtmlEntities(ogTitle || jsTitle || (h1Title ? cleanHtmlChunk(h1Title) : ''))
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);

  const jsContentHtml = extractBalancedDivById(html, 'js_content');
  const text = jsContentHtml ? cleanHtmlChunk(jsContentHtml) : '';
  return { title, text };
}

function extractReadableTextFromHtml(html: string, hostname = ''): { title: string; text: string } {
  if (hostname.endsWith('mp.weixin.qq.com')) {
    const wx = extractWeChatContentFromHtml(html);
    if (wx.text.length >= 100) {
      return wx;
    }
  }

  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const ogTitleMatch = html.match(
    /<meta[^>]+(?:property|name)=["'](?:og:title|twitter:title)["'][^>]+content=["']([^"']+)["']/i
  );
  const rawTitle = ogTitleMatch?.[1] || titleMatch?.[1] || '';
  const title = decodeHtmlEntities(rawTitle).replace(/\s+/g, ' ').trim().slice(0, 120);

  // Prefer <article> or <main> if substantive, otherwise full body
  const articleMatch = html.match(/<article[^>]*>([\s\S]*?)<\/article>/i);
  const mainMatch = html.match(/<main[^>]*>([\s\S]*?)<\/main>/i);
  const bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);

  const candidates = [
    articleMatch ? cleanHtmlChunk(articleMatch[1]) : '',
    mainMatch ? cleanHtmlChunk(mainMatch[1]) : '',
    bodyMatch ? cleanHtmlChunk(bodyMatch[1]) : cleanHtmlChunk(html),
  ];

  const chosen =
    candidates.find((c) => c.length >= 200) ||
    candidates.sort((a, b) => b.length - a.length)[0] ||
    '';
  return { title, text: chosen };
}

function isBlockedOrInvalidArticle(title: string, text: string): boolean {
  const combined = `${title}\n${text.slice(0, 1200)}`;
  const blockSignals = [
    '安全验证',
    '环境异常',
    '当前环境异常',
    '请完成安全验证',
    'account/unhuman',
    'Warning: This page maybe requiring CAPTCHA',
    '你似乎来到了没有知识存在的荒原',
    '该内容已被发布者删除',
    '此内容因违规无法查看',
    'Parameter error',
    '参数错误',
    'Just a moment...',
    'Enable JavaScript and cookies to continue',
    '403 Forbidden',
    'Access Denied',
    '访问过于频繁',
  ];
  if (blockSignals.some((sig) => combined.includes(sig))) {
    return true;
  }

  // Strip URLs/markdown chrome to verify real readable prose length
  const proseOnly = text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\s+/g, '')
    .trim();

  return proseOnly.length < 100;
}

function normalizeArticleUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    if (host === 'zhihu.com' || host.endsWith('.zhihu.com')) {
      const stripParams = [
        'utm_psn',
        'utm_id',
        'utm_oi',
        'utm_source',
        'utm_medium',
        'utm_campaign',
        'utm_content',
        'utm_division',
        'share_code',
        'hb_pro',
        's_r',
        'source_type',
      ];
      for (const p of stripParams) {
        parsed.searchParams.delete(p);
      }
      parsed.hash = '';
      return parsed.toString();
    }
    if (host.endsWith('mp.weixin.qq.com')) {
      parsed.hash = '';
      return parsed.toString();
    }
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

function extractSmartUrlFromInput(rawInput: string): { url: string; hintTitle: string } | null {
  const urlRegex = /https?:\/\/[^\s<>"'「」『』【】（）()]+/i;
  const match = rawInput.match(urlRegex);
  if (!match) return null;

  const cleanedUrl = match[0].replace(/[.,;!?，。；！？、）】》」』"']+$/, '');
  const remainder = rawInput
    .replace(match[0], ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // If the surrounding text is short (e.g. WeChat/Zhihu app share copy like "标题 - 知乎 https://..."),
  // treat this as a URL extraction request with hintTitle rather than full article text.
  if (remainder.length <= 260) {
    return {
      url: normalizeArticleUrl(cleanedUrl),
      hintTitle: remainder.slice(0, 120),
    };
  }
  return null;
}

async function readResponseWithCap(response: globalThis.Response, maxBytes: number): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {});
        break;
      }
      chunks.push(value);
    }
  }
  return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf-8');
}

async function fetchDirectPublicUrl(
  safeInitialUrl: URL
): Promise<{ ok: true; title: string; text: string; finalUrl: string } | { ok: false; reason: string }> {
  let currentUrl = safeInitialUrl.toString();
  const isWeChat = safeInitialUrl.hostname.toLowerCase().endsWith('mp.weixin.qq.com');

  try {
    for (let redirectHop = 0; redirectHop <= 3; redirectHop++) {
      const safeUrl = redirectHop === 0 ? safeInitialUrl : await assertSafePublicUrl(currentUrl);
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 8000);

      let response: globalThis.Response;
      try {
        response = await fetch(safeUrl.toString(), {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
          headers: isWeChat
            ? {
                'User-Agent':
                  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.48(0x18003030) NetType/WIFI Language/zh_CN',
                Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
                'Accept-Language': 'zh-CN,zh;q=0.9',
                Referer: 'https://mp.weixin.qq.com/',
              }
            : {
                'User-Agent':
                  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
                Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5',
                'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
              },
        });
      } finally {
        clearTimeout(timeoutId);
      }

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location || redirectHop === 3) {
          return { ok: false, reason: '链接重定向次数过多' };
        }
        currentUrl = new URL(location, safeUrl).toString();
        continue;
      }

      if (!response.ok) {
        return { ok: false, reason: `HTTP ${response.status}` };
      }

      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      if (
        contentType &&
        !contentType.includes('text/html') &&
        !contentType.includes('text/plain') &&
        !contentType.includes('application/xhtml')
      ) {
        return { ok: false, reason: '非网页文本格式' };
      }

      const rawBody = await readResponseWithCap(response, 1.5 * 1024 * 1024);
      if (contentType.includes('text/plain')) {
        const text = rawBody.trim();
        if (isBlockedOrInvalidArticle('', text)) {
          return { ok: false, reason: '文本过短或受限' };
        }
        return { ok: true, title: '', text: text.slice(0, MAX_ARTICLE_CHARS), finalUrl: safeUrl.toString() };
      }

      const { title, text } = extractReadableTextFromHtml(rawBody, safeUrl.hostname.toLowerCase());
      if (isBlockedOrInvalidArticle(title, text)) {
        return { ok: false, reason: '页面触发验证或正文为空' };
      }

      return { ok: true, title, text: text.slice(0, MAX_ARTICLE_CHARS), finalUrl: safeUrl.toString() };
    }

    return { ok: false, reason: '直连未能获取正文' };
  } catch {
    return { ok: false, reason: '直连超时或受限' };
  }
}

function cleanJinaMarkdown(raw: string): { title: string; text: string } {
  const titleMatch = raw.match(/^Title:\s*(.+)$/m);
  const title = (titleMatch?.[1] || '').trim().slice(0, 120);

  const marker = 'Markdown Content:';
  const markerIdx = raw.indexOf(marker);
  let body = markerIdx >= 0 ? raw.slice(markerIdx + marker.length) : raw;

  body = body
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[\s*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]{1,80})\]\((?:javascript:[^)]*|https?:\/\/[^)]*)\)/g, '$1')
    .replace(/^\s*(?:关注|赞同|收藏|喜欢|分享|举报|登录\/注册|打开知乎App|写回答|阅读原文|轻触阅读原文|微信扫一扫|在看|赞赏)\s*$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return { title, text: body };
}

async function fetchViaJinaReader(
  safeUrl: URL
): Promise<{ ok: true; title: string; text: string; finalUrl: string } | { ok: false; reason: string }> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 20000);

  try {
    const response = await fetch(`https://r.jina.ai/${safeUrl.toString()}`, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Accept: 'text/plain',
        'X-Return-Format': 'markdown',
      },
    });

    if (!response.ok) {
      return { ok: false, reason: `Reader HTTP ${response.status}` };
    }

    const raw = await readResponseWithCap(response, 1.5 * 1024 * 1024);
    const { title, text } = cleanJinaMarkdown(raw);
    if (isBlockedOrInvalidArticle(title, text)) {
      return { ok: false, reason: '无头渲染命中验证或无正文' };
    }

    return { ok: true, title, text: text.slice(0, MAX_ARTICLE_CHARS), finalUrl: safeUrl.toString() };
  } catch {
    return { ok: false, reason: '无头渲染超时' };
  } finally {
    clearTimeout(timeoutId);
  }
}

async function fetchViaGeminiUrlContext(
  ai: GoogleGenAI,
  safeUrl: URL,
  hintTitle: string
): Promise<{ ok: true; title: string; text: string; finalUrl: string } | { ok: false; reason: string }> {
  const prompt = [
    `请使用网页读取（URL Context）和搜索工具读取下面这篇文章的真实内容：`,
    `链接：${safeUrl.toString()}`,
    hintTitle ? `用户分享附带的标题/线索：${hintTitle}` : '',
    `严格要求：`,
    `1. 只有当你真实读取到该链接或搜索到该篇文章的可靠原文内容时，才整理输出；绝对禁止凭标题猜测、编造或泛泛而谈。`,
    `2. 如果该链接完全无法访问且搜索不到该文章的实际正文/核心论点，请仅输出三个词：UNREADABLE_URL`,
    `3. 如果成功读取到真实内容，请按以下格式输出：`,
    `TITLE: <文章真实标题>`,
    `CONTENT:`,
    `<忠实、完整、高信息密度地还原原文从头到尾的全部核心论点、论证脉络、关键数据与细节，长度 800 到 3000 字，使用清晰中文分段>`,
  ]
    .filter(Boolean)
    .join('\n');

  try {
    const res = await withTimeout(
      ai.models.generateContent({
        model: FALLBACK_MODEL,
        contents: prompt,
        config: {
          tools: [{ urlContext: {} }, { googleSearch: {} }],
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      }),
      28000
    );

    const output = (res.text ?? '').trim();
    if (!output || output.includes('UNREADABLE_URL')) {
      return { ok: false, reason: 'AI 联网读取未获取到原文' };
    }

    const titleMatch = output.match(/^TITLE:\s*(.+)$/m);
    const contentIdx = output.indexOf('CONTENT:');
    const title = (titleMatch?.[1] || hintTitle || '').trim().slice(0, 120);
    const text = (contentIdx >= 0 ? output.slice(contentIdx + 'CONTENT:'.length) : output).trim();

    if (text.length < 180 || isBlockedOrInvalidArticle(title, text)) {
      return { ok: false, reason: 'AI 联网返回内容不足' };
    }

    return { ok: true, title, text: text.slice(0, MAX_ARTICLE_CHARS), finalUrl: safeUrl.toString() };
  } catch {
    return { ok: false, reason: 'AI 联网读取超时' };
  }
}

async function fetchPublicArticleFromUrl(
  rawUrl: string,
  hintTitle: string,
  ai: GoogleGenAI | null
): Promise<
  | { ok: true; title: string; text: string; finalUrl: string; sourceMode: 'direct' | 'reader' | 'ai_grounding' }
  | { ok: false; reason: string }
> {
  const normalizedUrl = normalizeArticleUrl(rawUrl);
  let safeUrl: URL;
  try {
    safeUrl = await assertSafePublicUrl(normalizedUrl);
  } catch {
    return { ok: false, reason: '仅支持公开的 HTTP/HTTPS 网页链接' };
  }

  const host = safeUrl.hostname.toLowerCase();
  const isZhihu = host === 'zhihu.com' || host.endsWith('.zhihu.com');

  // Tier 1: Platform-aware direct fetch (skip for Zhihu which always returns 403 anti-bot HTML)
  if (!isZhihu) {
    const direct = await fetchDirectPublicUrl(safeUrl);
    if (direct.ok) {
      return { ...direct, sourceMode: 'direct' };
    }
  }

  // Tier 2: Headless Reader (works reliably on Zhihu Zhuanlan, WeChat, Medium, Substack, SPAs)
  const readerResult = await fetchViaJinaReader(safeUrl);
  if (readerResult.ok) {
    return { ...readerResult, sourceMode: 'reader' };
  }

  // Tier 3: Gemini native URL Context + Google Search grounding fallback (when GEMINI_API_KEY is available)
  if (ai) {
    const aiResult = await fetchViaGeminiUrlContext(ai, safeUrl, hintTitle);
    if (aiResult.ok) {
      return { ...aiResult, sourceMode: 'ai_grounding' };
    }
    return { ok: false, reason: readerResult.reason || aiResult.reason };
  }

  return { ok: false, reason: readerResult.reason };
}

function getArkApiKey(): string {
  return process.env.ARK_API_KEY?.trim() || '';
}

function hasArkConfig(): boolean {
  return Boolean(getArkApiKey());
}

function hasGeminiConfig(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

function getArkBaseUrl(): string {
  const raw = process.env.ARK_BASE_URL?.trim();
  if (!raw) return DEFAULT_ARK_BASE_URL;
  try {
    const parsed = new URL(raw);
    const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (
      parsed.protocol !== 'https:' ||
      parsed.username ||
      parsed.password ||
      !hostname ||
      hostname === 'localhost' ||
      hostname.endsWith('.local') ||
      hostname.endsWith('.internal') ||
      (net.isIP(hostname) !== 0 && isPrivateOrReservedIp(hostname))
    ) {
      return DEFAULT_ARK_BASE_URL;
    }
    return raw.replace(/\/+$/, '');
  } catch {
    return DEFAULT_ARK_BASE_URL;
  }
}

function tryCreateGenAIClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function createGenAIClient(): GoogleGenAI {
  const client = tryCreateGenAIClient();
  if (!client) {
    throw Object.assign(
      new Error(
        '未检测到可用的 AI API Key，请在 AI Studio 的 Settings > Secrets 面板中配置 ARK_API_KEY（火山引擎）或 GEMINI_API_KEY。'
      ),
      { statusCode: 500 }
    );
  }
  return client;
}

type ArkContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

interface ArkChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | ArkContentPart[];
}

function buildArkMessagesFromIncoming(messages: IncomingMessage[]): ArkChatMessage[] {
  const mapped: ArkChatMessage[] = messages.map((m) => {
    const role: 'user' | 'assistant' = m.role === 'model' ? 'assistant' : 'user';
    if (m.images && m.images.length > 0) {
      const parts: ArkContentPart[] = [];
      for (const img of m.images) {
        parts.push({
          type: 'image_url',
          image_url: { url: `data:${img.mimeType};base64,${img.data}` },
        });
      }
      parts.push({
        type: 'text',
        text:
          m.text ||
          '（用户上传了图片作为灵感启发，请直接切入图片背后的视角或提出一针见血的追问。）',
      });
      return { role, content: parts };
    }
    return { role, content: m.text };
  });

  // Merge consecutive messages from the same role for clean turn alternation
  const merged: ArkChatMessage[] = [];
  for (const entry of mapped) {
    const prev = merged[merged.length - 1];
    if (prev && prev.role === entry.role) {
      if (typeof prev.content === 'string' && typeof entry.content === 'string') {
        prev.content = `${prev.content}\n\n${entry.content}`;
      } else {
        const prevParts: ArkContentPart[] =
          typeof prev.content === 'string'
            ? [{ type: 'text', text: prev.content }]
            : prev.content;
        const nextParts: ArkContentPart[] =
          typeof entry.content === 'string'
            ? [{ type: 'text', text: entry.content }]
            : entry.content;
        prev.content = [...prevParts, { type: 'text', text: '\n\n' }, ...nextParts];
      }
    } else {
      merged.push(entry);
    }
  }
  return merged;
}

function buildArkUserMessage(text: string, images?: IncomingImage[]): ArkChatMessage {
  if (images && images.length > 0) {
    const parts: ArkContentPart[] = images.map((img) => ({
      type: 'image_url',
      image_url: { url: `data:${img.mimeType};base64,${img.data}` },
    }));
    parts.push({ type: 'text', text });
    return { role: 'user', content: parts };
  }
  return { role: 'user', content: text };
}

function extractJsonText(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return candidate.slice(firstBrace, lastBrace + 1);
  }
  return candidate;
}

function parseArkErrorPayload(status: number, bodyText: string): Error & { statusCode: number; isArk: boolean } {
  let msg = `AI_HTTP_${status}`;
  try {
    const parsed = JSON.parse(bodyText) as {
      error?: { message?: string; code?: string; type?: string };
      message?: string;
    };
    const errMsg = parsed?.error?.message || parsed?.message || '';
    const errCode = parsed?.error?.code || parsed?.error?.type || '';
    if (errMsg || errCode) {
      msg = `${errCode ? `[${errCode}] ` : ''}${errMsg}`.trim();
    }
  } catch {
    if (bodyText.trim() && bodyText.length < 300) {
      msg = bodyText.trim();
    }
  }
  return Object.assign(new Error(msg), { statusCode: status, isArk: true });
}

function isArkUnsupportedVisionError(err: unknown): boolean {
  const status = (err as { statusCode?: number })?.statusCode;
  if (status !== 400 && status !== 422) return false;
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes('image') ||
    msg.includes('vision') ||
    msg.includes('multimodal') ||
    msg.includes('image_url') ||
    msg.includes('content') ||
    msg.includes('unsupported')
  );
}

async function callArkChatOnce(params: {
  model: string;
  systemInstruction: string;
  messages: ArkChatMessage[];
  jsonMode?: boolean;
  timeoutMs: number;
}): Promise<string> {
  const apiKey = getArkApiKey();
  if (!apiKey) {
    throw Object.assign(
      new Error('未检测到 ARK_API_KEY，请在 AI Studio 的 Settings > Secrets 面板中配置火山引擎 API Key。'),
      { statusCode: 500, isArk: true }
    );
  }

  const endpoint = `${getArkBaseUrl()}/chat/completions`;
  const fullMessages: ArkChatMessage[] = [
    { role: 'system', content: params.systemInstruction },
    ...params.messages,
  ];

  const sendRequest = async (useResponseFormat: boolean) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), params.timeoutMs);
    try {
      const body: Record<string, unknown> = {
        model: params.model,
        messages: fullMessages,
        stream: false,
      };
      if (useResponseFormat) {
        body.response_format = { type: 'json_object' };
      }

      const response = await fetch(endpoint, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(body),
      });

      const text = await response.text();
      if (!response.ok) {
        throw parseArkErrorPayload(response.status, text);
      }

      const data = JSON.parse(text) as {
        choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }>;
      };
      const content = data?.choices?.[0]?.message?.content;
      if (typeof content === 'string') return content.trim();
      if (Array.isArray(content)) {
        return content
          .map((part) => (typeof part?.text === 'string' ? part.text : ''))
          .join('')
          .trim();
      }
      return '';
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        throw Object.assign(new Error('TIMEOUT_EXCEEDED'), { statusCode: 504, isArk: true });
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    return await sendRequest(Boolean(params.jsonMode));
  } catch (err) {
    // If a specific Ark model rejects response_format=json_object with HTTP 400, retry once without it
    const status = (err as { statusCode?: number })?.statusCode;
    const msg = (err instanceof Error ? err.message : '').toLowerCase();
    if (params.jsonMode && status === 400 && (msg.includes('response_format') || msg.includes('json_object'))) {
      return await sendRequest(false);
    }
    throw err;
  }
}

async function runArkChatWithFallback(params: {
  models: Array<{ model: string; timeoutMs: number; delayBeforeMs?: number }>;
  systemInstruction: string;
  messages: ArkChatMessage[];
  jsonMode?: boolean;
}): Promise<string> {
  let lastError: unknown;
  for (let i = 0; i < params.models.length; i++) {
    const attempt = params.models[i];
    if (attempt.delayBeforeMs && i > 0) {
      await new Promise((resolve) => setTimeout(resolve, attempt.delayBeforeMs));
    }
    try {
      const output = await callArkChatOnce({
        model: attempt.model,
        systemInstruction: params.systemInstruction,
        messages: params.messages,
        jsonMode: params.jsonMode,
        timeoutMs: attempt.timeoutMs,
      });
      if (!output) {
        throw Object.assign(new Error('EMPTY_MODEL_RESPONSE'), { statusCode: 502, isArk: true });
      }
      if (params.jsonMode) {
        const cleaned = extractJsonText(output);
        JSON.parse(cleaned);
        return cleaned;
      }
      return output;
    } catch (err) {
      lastError = err;
      const isJsonSyntaxErr = err instanceof SyntaxError;
      if ((!isTransientAiError(err) && !isJsonSyntaxErr) || i === params.models.length - 1) {
        throw err;
      }
    }
  }
  throw lastError;
}

async function streamArkChat(params: {
  models: Array<{ model: string; timeoutMs: number; delayBeforeMs?: number }>;
  systemInstruction: string;
  messages: ArkChatMessage[];
  onDelta: (delta: string) => void;
}): Promise<string> {
  const apiKey = getArkApiKey();
  if (!apiKey) {
    throw Object.assign(
      new Error('未检测到 ARK_API_KEY，请在 AI Studio 的 Settings > Secrets 面板中配置火山引擎 API Key。'),
      { statusCode: 500, isArk: true }
    );
  }

  const endpoint = `${getArkBaseUrl()}/chat/completions`;
  const fullMessages: ArkChatMessage[] = [
    { role: 'system', content: params.systemInstruction },
    ...params.messages,
  ];

  let fullText = '';
  let lastErr: unknown;

  for (let i = 0; i < params.models.length; i++) {
    const attempt = params.models[i];
    if (attempt.delayBeforeMs && i > 0) {
      await new Promise((resolve) => setTimeout(resolve, attempt.delayBeforeMs));
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), attempt.timeoutMs);

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: attempt.model,
          messages: fullMessages,
          stream: true,
        }),
      });

      if (!response.ok) {
        const errText = await response.text();
        throw parseArkErrorPayload(response.status, errText);
      }

      if (!response.body) {
        throw Object.assign(new Error('EMPTY_STREAM_BODY'), { statusCode: 502, isArk: true });
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;
          try {
            const parsed = JSON.parse(payload) as {
              choices?: Array<{ delta?: { content?: string | null } }>;
            };
            const delta = parsed?.choices?.[0]?.delta?.content ?? '';
            if (delta) {
              fullText += delta;
              params.onDelta(delta);
            }
          } catch {
            // Skip malformed partial SSE frames safely
          }
        }
      }

      lastErr = null;
      break;
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        lastErr = Object.assign(new Error('TIMEOUT_EXCEEDED'), { statusCode: 504, isArk: true });
      } else {
        lastErr = err;
      }
      if (fullText.length > 0 || !isTransientAiError(lastErr) || i === params.models.length - 1) {
        throw lastErr;
      }
    } finally {
      clearTimeout(timer);
    }
  }

  if (lastErr) throw lastErr;
  return fullText;
}

function getVolcAsrApiKey(): string {
  return process.env.VOLC_SPEECH_API_KEY?.trim() || getArkApiKey();
}

function getVolcAsrWsUrl(): string {
  const raw = process.env.VOLC_ASR_WS_URL?.trim();
  if (!raw) return DEFAULT_VOLC_ASR_WS_URL;
  try {
    const parsed = new URL(raw);
    const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (
      parsed.protocol !== 'wss:' ||
      parsed.username ||
      parsed.password ||
      !hostname ||
      hostname === 'localhost' ||
      hostname.endsWith('.local') ||
      hostname.endsWith('.internal') ||
      (net.isIP(hostname) !== 0 && isPrivateOrReservedIp(hostname))
    ) {
      return DEFAULT_VOLC_ASR_WS_URL;
    }
    return raw;
  } catch {
    return DEFAULT_VOLC_ASR_WS_URL;
  }
}

function extractWavPcmData(buf: Buffer): { pcm: Buffer; sampleRate: number } | null {
  if (buf.length < 44) return null;
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    return null;
  }

  let offset = 12;
  let audioFormat = 0;
  let channels = 0;
  let sampleRate = 16000;
  let bitsPerSample = 0;

  while (offset + 8 <= buf.length) {
    const chunkId = buf.toString('ascii', offset, offset + 4);
    const chunkSize = buf.readUInt32LE(offset + 4);
    const chunkStart = offset + 8;
    const chunkEnd = Math.min(buf.length, chunkStart + chunkSize);

    if (chunkId === 'fmt ' && chunkStart + 16 <= buf.length) {
      audioFormat = buf.readUInt16LE(chunkStart);
      channels = buf.readUInt16LE(chunkStart + 2);
      sampleRate = buf.readUInt32LE(chunkStart + 4);
      bitsPerSample = buf.readUInt16LE(chunkStart + 14);
    } else if (chunkId === 'data') {
      if (audioFormat === 1 && channels === 1 && bitsPerSample === 16 && chunkEnd > chunkStart) {
        return {
          pcm: buf.subarray(chunkStart, chunkEnd),
          sampleRate: sampleRate >= 8000 && sampleRate <= 48000 ? sampleRate : 16000,
        };
      }
      return null;
    }

    offset = chunkStart + chunkSize + (chunkSize % 2);
  }
  return null;
}

async function transcribeAudioViaVolcRealtime(
  audioBase64: string,
  mimeType: string,
  requestedSampleRate = 16000
): Promise<string> {
  const apiKey = getVolcAsrApiKey();
  if (!apiKey) {
    throw Object.assign(new Error('MISSING_ARK_API_KEY'), { statusCode: 500, isArk: true });
  }

  const rawBuffer = Buffer.from(audioBase64, 'base64');
  let formatType: 'pcm' | 'wav' | 'mp3' | 'ogg' | null = null;
  let rate = Number.isFinite(requestedSampleRate)
    ? Math.max(8000, Math.min(48000, Math.round(requestedSampleRate)))
    : 16000;
  let payloadBuffer: Buffer = rawBuffer;

  if (mimeType === 'audio/pcm') {
    formatType = 'pcm';
  } else if (mimeType === 'audio/wav' || mimeType === 'audio/x-wav') {
    const parsedWav = extractWavPcmData(rawBuffer);
    if (parsedWav) {
      formatType = 'pcm';
      rate = parsedWav.sampleRate;
      payloadBuffer = parsedWav.pcm;
    } else {
      formatType = 'wav';
    }
  } else if (mimeType === 'audio/mpeg' || mimeType === 'audio/mp3') {
    formatType = 'mp3';
  } else if (mimeType === 'audio/ogg') {
    formatType = 'ogg';
  }

  if (!formatType) {
    throw Object.assign(
      new Error(`UNSUPPORTED_VOLC_ASR_FORMAT: ${mimeType}`),
      { statusCode: 400, isArk: true }
    );
  }

  // Official Realtime API model is fixed as "seed-asr-realtime-2.0" unless explicitly overridden with a valid Realtime model name
  const asrModel = ARK_ASR_MODEL.startsWith('Doubao_Seed_ASR_Streaming')
    ? 'seed-asr-realtime-2.0'
    : ARK_ASR_MODEL;

  const wsUrl = getVolcAsrWsUrl();

  return await new Promise<string>((resolve, reject) => {
    let settled = false;
    let sessionCreated = false;
    let streamingAborted = false;
    let lastEventError: { code?: string; message?: string } | null = null;

    const itemOrder: string[] = [];
    const completedByItem = new Map<string, string>();
    const partialByItem = new Map<string, string>();

    const ws = new WebSocket(wsUrl, {
      headers: {
        'X-Api-Key': apiKey,
      },
      handshakeTimeout: 8000,
    });

    const finish = (err: Error | null, text = '') => {
      if (settled) return;
      settled = true;
      streamingAborted = true;
      clearTimeout(overallTimer);
      try {
        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
          ws.close();
        }
      } catch {
        // Ignore close errors
      }
      if (err) reject(err);
      else resolve(text);
    };

    const overallTimer = setTimeout(() => {
      const assembled = assembleTranscript();
      if (assembled) {
        finish(null, assembled);
      } else {
        finish(Object.assign(new Error('TIMEOUT_EXCEEDED'), { statusCode: 504, isArk: true }));
      }
    }, 24000);

    const recordItemId = (itemId: string | undefined) => {
      if (itemId && !itemOrder.includes(itemId)) {
        itemOrder.push(itemId);
      }
    };

    const assembleTranscript = (): string => {
      const parts: string[] = [];
      for (const id of itemOrder) {
        const text = (completedByItem.get(id) ?? partialByItem.get(id) ?? '').trim();
        if (text) parts.push(text);
      }
      if (parts.length === 0) {
        for (const text of completedByItem.values()) {
          if (text.trim()) parts.push(text.trim());
        }
      }
      if (parts.length === 0) {
        for (const text of partialByItem.values()) {
          if (text.trim()) parts.push(text.trim());
        }
      }
      return parts.join('').trim();
    };

    const sendEvent = (payload: Record<string, unknown>) => {
      if (ws.readyState !== WebSocket.OPEN) return;
      ws.send(JSON.stringify(payload));
    };

    const streamAudioAndClose = async () => {
      // Official spec recommends 20-100ms chunks via input_audio_buffer.append
      const bytesPer100Ms = formatType === 'pcm' ? Math.max(1600, Math.round((rate * 2) / 10)) : 6400;
      const chunkSize = Math.min(16384, bytesPer100Ms);
      // Append 240ms of trailing silence for raw PCM so Server VAD cleanly finalizes the tail syllable
      const streamBuf =
        formatType === 'pcm'
          ? Buffer.concat([payloadBuffer, Buffer.alloc(Math.round((rate * 2) * 0.24))])
          : payloadBuffer;

      for (let offset = 0; offset < streamBuf.length; offset += chunkSize) {
        if (streamingAborted || ws.readyState !== WebSocket.OPEN) return;
        const slice = streamBuf.subarray(offset, Math.min(streamBuf.length, offset + chunkSize));
        sendEvent({
          type: 'input_audio_buffer.append',
          event_id: `evt_append_${crypto.randomUUID()}`,
          audio: slice.toString('base64'),
        });
        // Smooth pacing (12ms per chunk) keeps WebSocket frame flow steady without slow realtime blocking
        await new Promise((r) => setTimeout(r, 12));
      }

      if (streamingAborted || ws.readyState !== WebSocket.OPEN) return;
      // Per official spec: send session.close and wait for session.closed before disconnecting
      sendEvent({
        type: 'session.close',
        event_id: `evt_close_${crypto.randomUUID()}`,
      });
    };

    ws.on('open', () => {
      sendEvent({
        type: 'session.create',
        event_id: `evt_create_${crypto.randomUUID()}`,
        session: {
          type: 'transcription',
          audio: {
            input: {
              format: {
                type: formatType,
                rate,
              },
              transcription: {
                model: asrModel,
                delay: 'high',
              },
              turn_detection: {
                type: 'server_vad',
                silence_duration_ms: 800,
              },
            },
          },
        },
      });
    });

    ws.on('message', (rawData) => {
      let msg: {
        type?: string;
        item_id?: string;
        transcript?: string;
        partial_transcript?: string;
        error?: { code?: string; message?: string; type?: string };
      };
      try {
        const text = typeof rawData === 'string' ? rawData : rawData.toString('utf8');
        msg = JSON.parse(text);
      } catch {
        return;
      }

      switch (msg.type) {
        case 'session.created': {
          sessionCreated = true;
          void streamAudioAndClose();
          break;
        }
        case 'input_audio_buffer.speech_started':
        case 'input_audio_buffer.committed': {
          recordItemId(msg.item_id);
          break;
        }
        case 'conversation.item.input_audio_transcription.partial': {
          if (msg.item_id && typeof msg.partial_transcript === 'string') {
            recordItemId(msg.item_id);
            partialByItem.set(msg.item_id, msg.partial_transcript);
          }
          break;
        }
        case 'conversation.item.input_audio_transcription.completed': {
          if (msg.item_id && typeof msg.transcript === 'string') {
            recordItemId(msg.item_id);
            completedByItem.set(msg.item_id, msg.transcript);
          }
          break;
        }
        case 'session.closed': {
          finish(null, assembleTranscript());
          break;
        }
        case 'session.failed': {
          const code = msg.error?.code || 'SESSION_FAILED';
          const detail = msg.error?.message || '火山引擎实时语音识别会话失败';
          finish(
            Object.assign(new Error(`[${code}] ${detail}`), {
              statusCode: code.toLowerCase().includes('auth') ? 401 : 502,
              isArk: true,
            })
          );
          break;
        }
        case 'error': {
          lastEventError = msg.error || { message: 'Unknown ASR error' };
          if (!sessionCreated) {
            const code = lastEventError.code || 'ASR_ERROR';
            const detail = lastEventError.message || '语音识别参数校验失败';
            finish(
              Object.assign(new Error(`[${code}] ${detail}`), {
                statusCode: 400,
                isArk: true,
              })
            );
          }
          break;
        }
        default:
          break;
      }
    });

    ws.on('unexpected-response', (_req, res) => {
      const status = res.statusCode || 502;
      let body = '';
      res.on('data', (chunk) => {
        if (body.length < 500) body += String(chunk);
      });
      res.on('end', () => {
        finish(parseArkErrorPayload(status, body));
      });
    });

    ws.on('error', (err) => {
      finish(Object.assign(new Error(err.message || 'WS_CONNECTION_ERROR'), { statusCode: 502, isArk: true }));
    });

    ws.on('close', () => {
      if (!settled) {
        const assembled = assembleTranscript();
        if (assembled) {
          finish(null, assembled);
        } else if (lastEventError) {
          finish(
            Object.assign(
              new Error(`[${lastEventError.code || 'ASR_ERROR'}] ${lastEventError.message || '语音识别失败'}`),
              { statusCode: 502, isArk: true }
            )
          );
        } else {
          finish(null, '');
        }
      }
    });
  });
}

function getArkModelAttempts(tier: 'primary' | 'high', hasImages = false): Array<{
  model: string;
  timeoutMs: number;
  delayBeforeMs?: number;
}> {
  if (hasImages && ARK_VISION_MODEL) {
    return [
      { model: ARK_VISION_MODEL, timeoutMs: 65000 },
      { model: ARK_VISION_MODEL, timeoutMs: 55000, delayBeforeMs: 600 },
    ];
  }
  if (tier === 'high') {
    return [
      { model: ARK_FALLBACK_MODEL, timeoutMs: 105000 },
      { model: ARK_PRIMARY_MODEL, timeoutMs: 85000, delayBeforeMs: 500 },
    ];
  }
  return [
    { model: ARK_PRIMARY_MODEL, timeoutMs: 50000 },
    { model: ARK_FALLBACK_MODEL, timeoutMs: 70000, delayBeforeMs: 500 },
  ];
}

function isTransientAiError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err);
  const statusMatch =
    (err as { status?: number; statusCode?: number; code?: number })?.status ||
    (err as { status?: number; statusCode?: number; code?: number })?.statusCode ||
    (err as { status?: number; statusCode?: number; code?: number })?.code;

  if (statusMatch === 503 || statusMatch === 500 || statusMatch === 502 || statusMatch === 504) {
    return true;
  }
  return (
    raw.includes('503') ||
    raw.includes('UNAVAILABLE') ||
    raw.includes('Service Unavailable') ||
    raw.includes('high demand') ||
    raw.includes('TIMEOUT_EXCEEDED') ||
    raw.includes('DEADLINE_EXCEEDED') ||
    raw.includes('INTERNAL') ||
    raw.includes('EMPTY_MODEL_RESPONSE') ||
    raw.includes('fetch failed') ||
    raw.includes('ECONNRESET') ||
    raw.includes('ETIMEDOUT')
  );
}

function formatAiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  const isArk = Boolean((err as { isArk?: boolean })?.isArk);
  const statusMatch =
    (err as { status?: number; statusCode?: number; code?: number })?.status ||
    (err as { status?: number; statusCode?: number; code?: number })?.statusCode ||
    (err as { status?: number; statusCode?: number; code?: number })?.code;

  if (
    statusMatch === 503 ||
    raw.includes('503') ||
    raw.includes('UNAVAILABLE') ||
    raw.includes('Service Unavailable') ||
    raw.includes('high demand')
  ) {
    return {
      status: 503,
      message: isArk
        ? '当前火山引擎模型服务访问量较高出现临时拥堵，已自动重试仍暂不可用，请稍等几秒后重试。'
        : '当前 AI 服务访问量较高出现临时拥堵，已自动重试仍暂不可用，请稍等几秒后点击重试。',
    };
  }
  if (raw.includes('TIMEOUT_EXCEEDED') || raw.includes('DEADLINE_EXCEEDED')) {
    return {
      status: 504,
      message: 'AI 响应超时，请点击重试（归档时也可选择直接保存）。',
    };
  }
  if (
    statusMatch === 401 ||
    statusMatch === 403 ||
    raw.includes('PERMISSION_DENIED') ||
    raw.includes('API_KEY_INVALID') ||
    raw.includes('AuthenticationError') ||
    raw.includes('InvalidAuthentication')
  ) {
    return {
      status: statusMatch === 401 ? 401 : 403,
      message: isArk
        ? '火山引擎 API Key 无效或无权限访问，请在 Settings > Secrets 面板检查您的 ARK_API_KEY。'
        : 'API Key 无效或无权限访问，请在 Settings > Secrets 面板检查您的 API Key。',
    };
  }
  if (statusMatch === 429 || raw.includes('RESOURCE_EXHAUSTED') || raw.includes('RateLimit')) {
    return {
      status: 429,
      message: '当前 API 调用频次或配额已达上限，请稍后再试，或检查火山引擎控制台配额设置。',
    };
  }
  if (statusMatch === 404 || raw.includes('NOT_FOUND') || raw.includes('InvalidEndpointOrModel')) {
    return {
      status: 404,
      message: isArk
        ? '请求的火山引擎模型 ID 暂不可用或未在方舟控制台开通，请确认模型名称与开通状态。'
        : '请求的 AI 模型暂不可用，请稍后重试。',
    };
  }

  // Avoid leaking ugly raw JSON error blobs or secrets directly to users
  const trimmed = raw.trim();
  const looksSafeChinese = /[\u4e00-\u9fa5]/.test(trimmed) && !trimmed.startsWith('{') && trimmed.length < 220;
  const safeMessage = looksSafeChinese
    ? trimmed
    : isArk
      ? '与火山引擎模型服务通信时遇到临时异常，请稍后重试。'
      : '与 AI 服务通信时遇到临时异常，请稍后重试。';

  return {
    status: typeof statusMatch === 'number' && statusMatch >= 400 && statusMatch < 600 ? statusMatch : 500,
    message: safeMessage,
  };
}

function validateImages(raw: unknown): IncomingImage[] {
  if (!Array.isArray(raw)) return [];
  const allowedMimes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
  const images: IncomingImage[] = [];
  for (const item of raw.slice(0, 4)) {
    if (!item || typeof item !== 'object') continue;
    const mimeType = (item as { mimeType?: unknown }).mimeType;
    const data = (item as { data?: unknown }).data;
    if (typeof mimeType !== 'string' || typeof data !== 'string') continue;
    if (!allowedMimes.has(mimeType)) continue;
    if (data.length === 0 || data.length > 4 * 1024 * 1024) continue;
    images.push({ mimeType, data });
  }
  return images;
}

function validateMessages(raw: unknown): IncomingMessage[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 100) {
    return null;
  }
  const parsed: IncomingMessage[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') return null;
    const role = (item as { role?: unknown }).role;
    const text = (item as { text?: unknown }).text;
    if ((role !== 'user' && role !== 'model') || typeof text !== 'string') {
      return null;
    }
    const trimmed = text.trim().slice(0, 8000);
    const images = validateImages((item as { images?: unknown }).images);
    if (!trimmed && images.length === 0) continue;
    parsed.push({
      role,
      text: trimmed,
      ...(images.length > 0 ? { images } : {}),
    });
  }
  return parsed.length > 0 ? parsed : null;
}

function sanitizeMemoryCandidates(raw: unknown): Array<{ layer: MemoryLayerType; content: string }> {
  if (!Array.isArray(raw)) return [];
  const validLayers = new Set<MemoryLayerType>(['identity', 'trait', 'preference', 'pattern']);
  const results: Array<{ layer: MemoryLayerType; content: string }> = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const layer = (item as { layer?: unknown }).layer as MemoryLayerType;
    const content = sanitizeText((item as { content?: unknown }).content, 120);
    if (!content || content.length < 6) continue;
    results.push({
      layer: validLayers.has(layer) ? layer : 'pattern',
      content,
    });
  }
  return results;
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('TIMEOUT_EXCEEDED')), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

interface ModelAttempt {
  model: string;
  thinkingLevel: ThinkingLevel;
  timeoutMs: number;
  delayBeforeMs?: number;
}

async function runWithRetryAndFallback<T>(
  attempts: ModelAttempt[],
  executor: (attempt: ModelAttempt) => Promise<T>
): Promise<T> {
  let lastError: unknown;
  for (let i = 0; i < attempts.length; i++) {
    const attempt = attempts[i];
    if (attempt.delayBeforeMs && i > 0) {
      await new Promise((resolve) => setTimeout(resolve, attempt.delayBeforeMs));
    }
    try {
      return await withTimeout(executor(attempt), attempt.timeoutMs);
    } catch (err) {
      lastError = err;
      if (!isTransientAiError(err) || i === attempts.length - 1) {
        throw err;
      }
    }
  }
  throw lastError;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '12mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      provider: hasArkConfig() ? 'volcengine-ark' : hasGeminiConfig() ? 'gemini' : 'unconfigured',
    });
  });

  app.post('/api/chat', async (req: Request, res: Response) => {
    const messages = validateMessages(req.body?.messages);
    if (!messages) {
      res.status(400).json({ error: '请输入文字想法或上传图片。' });
      return;
    }

    const memory =
      req.body?.memory && typeof req.body.memory === 'object'
        ? (req.body.memory as IncomingMemoryContext)
        : undefined;

    const systemInstruction = buildChatSystemInstruction(memory);

    type GeminiPart = { text: string } | { inlineData: { mimeType: string; data: string } };
    const rawContents = messages.map((m) => {
      const parts: GeminiPart[] = [];

      if (m.images && m.images.length > 0) {
        for (const img of m.images) {
          parts.push({
            inlineData: {
              mimeType: img.mimeType,
              data: img.data,
            },
          });
        }
      }

      if (m.text) {
        parts.push({ text: m.text });
      } else if (m.images && m.images.length > 0) {
        parts.push({
          text: '（用户上传了图片作为灵感启发，请直接切入图片背后的视角或提出一针见血的追问。）',
        });
      }

      return {
        role: m.role,
        parts,
      };
    });

    // Merge consecutive messages from the same role (e.g. multiple solo thinking entries before asking AI)
    const contents: Array<{ role: 'user' | 'model'; parts: GeminiPart[] }> = [];
    for (const entry of rawContents) {
      const prev = contents[contents.length - 1];
      if (prev && prev.role === entry.role) {
        prev.parts.push({ text: '\n\n' }, ...entry.parts);
      } else {
        contents.push({ role: entry.role, parts: [...entry.parts] });
      }
    }

    const hasImages = messages.some((m) => Boolean(m.images && m.images.length > 0));

    try {
      const useArk = hasArkConfig();
      if (!useArk && !hasGeminiConfig()) {
        createGenAIClient();
      }

      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();
      res.write(': connected\n\n');

      let fullText = '';
      let fallbackToGemini = !useArk;

      if (useArk) {
        const arkMessages = buildArkMessagesFromIncoming(messages);
        try {
          fullText = await streamArkChat({
            models: getArkModelAttempts('primary', hasImages),
            systemInstruction,
            messages: arkMessages,
            onDelta: (delta) => {
              res.write(`data: ${JSON.stringify({ delta })}\n\n`);
            },
          });
        } catch (arkErr) {
          if (fullText.length === 0 && hasImages && isArkUnsupportedVisionError(arkErr)) {
            if (hasGeminiConfig()) {
              fallbackToGemini = true;
            } else {
              throw Object.assign(
                new Error(
                  '当前火山引擎主力模型暂不支持图片识别，如需发图对话请在 Settings > Secrets 配置 ARK_VISION_MODEL（视觉模型）。'
                ),
                { statusCode: 400, isArk: true }
              );
            }
          } else {
            throw arkErr;
          }
        }
      }

      if (fallbackToGemini) {
        const ai = createGenAIClient();
        const chatAttempts: ModelAttempt[] = [
          { model: PRIMARY_MODEL, thinkingLevel: ThinkingLevel.LOW, timeoutMs: 12000 },
          { model: PRIMARY_MODEL, thinkingLevel: ThinkingLevel.LOW, timeoutMs: 12000, delayBeforeMs: 700 },
          { model: FALLBACK_MODEL, thinkingLevel: ThinkingLevel.LOW, timeoutMs: 18000, delayBeforeMs: 900 },
        ];

        let lastStreamErr: unknown;

        for (let i = 0; i < chatAttempts.length; i++) {
          const attempt = chatAttempts[i];
          if (attempt.delayBeforeMs && i > 0) {
            await new Promise((resolve) => setTimeout(resolve, attempt.delayBeforeMs));
          }
          try {
            const stream = await withTimeout(
              ai.models.generateContentStream({
                model: attempt.model,
                contents,
                config: {
                  systemInstruction,
                  thinkingConfig: {
                    thinkingLevel: attempt.thinkingLevel,
                  },
                },
              }),
              attempt.timeoutMs
            );

            for await (const chunk of stream) {
              const delta = chunk.text ?? '';
              if (delta) {
                fullText += delta;
                res.write(`data: ${JSON.stringify({ delta })}\n\n`);
              }
            }
            lastStreamErr = null;
            break;
          } catch (err) {
            lastStreamErr = err;
            // Only retry/failover if no partial text was emitted yet and error is transient (503/5xx)
            if (fullText.length > 0 || !isTransientAiError(err) || i === chatAttempts.length - 1) {
              throw err;
            }
          }
        }

        if (lastStreamErr) {
          throw lastStreamErr;
        }
      }

      if (!fullText.trim()) {
        res.write(`data: ${JSON.stringify({ error: '模型未返回内容，请重新发送。' })}\n\n`);
      } else {
        res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
      }
      res.end();
    } catch (err) {
      const { status, message } = formatAiError(err);
      if (res.headersSent) {
        res.write(`data: ${JSON.stringify({ error: message })}\n\n`);
        res.end();
      } else {
        res.status(status).json({ error: message });
      }
    }
  });

  app.post('/api/archive', async (req: Request, res: Response) => {
    const messages = validateMessages(req.body?.messages);
    if (!messages) {
      res.status(400).json({ error: '对话内容为空，无法归档。' });
      return;
    }

    const autoLearn = req.body?.autoLearn !== false;
    const existingMemories: string[] = Array.isArray(req.body?.existingMemories)
      ? req.body.existingMemories
          .map((item: unknown) => sanitizeText(item, 120))
          .filter(Boolean)
          .slice(0, 20)
      : [];

    const transcript = messages
      .map((m) => {
        const imgNote =
          m.images && m.images.length > 0 ? ` [附带 ${m.images.length} 张图片]` : '';
        return `${m.role === 'user' ? '我' : '思考伙伴'}${imgNote}：${m.text || '（仅图片）'}`;
      })
      .join('\n\n');

    const promptParts = [`以下是本次灵感对话记录，请快速生成归档信息：\n\n${transcript}`];
    if (autoLearn) {
      promptParts.push(
        existingMemories.length > 0
          ? `记忆学习已开启。已有记忆（勿重复）：\n${existingMemories.map((m) => `- ${m}`).join('\n')}`
          : '记忆学习已开启。若有明确的长期个人特质或偏好，可提炼 0 到 2 条；无则返 []。'
      );
    } else {
      promptParts.push('记忆学习已关闭，请务必将 newMemories 设为 []。');
    }

    // Include up to 2 attached images for archive comprehension without slowing down payload
    const archiveImages: IncomingImage[] = [];
    const archiveParts: Array<
      { text: string } | { inlineData: { mimeType: string; data: string } }
    > = [];
    for (const m of messages) {
      if (!m.images) continue;
      for (const img of m.images) {
        if (archiveImages.length >= 2) break;
        archiveImages.push(img);
        archiveParts.push({ inlineData: { mimeType: img.mimeType, data: img.data } });
      }
      if (archiveImages.length >= 2) break;
    }
    const promptText = promptParts.join('\n\n');
    archiveParts.push({ text: promptText });

    try {
      let rawText = '';

      if (hasArkConfig()) {
        const arkPrompt = `${promptText}\n\n请严格仅输出合法 JSON 对象，结构为：{"title":"string","tags":["string"],"summary":"string","points":[{"theme":"string","claim":"string","context":"string"}],"newMemories":[{"layer":"identity|trait|preference|pattern","content":"string"}]}`;
        try {
          rawText = await runArkChatWithFallback({
            models: getArkModelAttempts('primary', archiveImages.length > 0),
            systemInstruction: ARCHIVE_SYSTEM_INSTRUCTION,
            messages: [buildArkUserMessage(arkPrompt, archiveImages)],
            jsonMode: true,
          });
        } catch (arkErr) {
          if (archiveImages.length > 0 && isArkUnsupportedVisionError(arkErr)) {
            if (hasGeminiConfig()) {
              rawText = '';
            } else {
              // Retry text-only on Ark so archiving still succeeds cleanly
              rawText = await runArkChatWithFallback({
                models: getArkModelAttempts('primary', false),
                systemInstruction: ARCHIVE_SYSTEM_INSTRUCTION,
                messages: [buildArkUserMessage(arkPrompt)],
                jsonMode: true,
              });
            }
          } else {
            throw arkErr;
          }
        }
      }

      if (!rawText) {
        const ai = createGenAIClient();
        const response = await runWithRetryAndFallback(
          [
            { model: PRIMARY_MODEL, thinkingLevel: ThinkingLevel.LOW, timeoutMs: 16000 },
            { model: PRIMARY_MODEL, thinkingLevel: ThinkingLevel.LOW, timeoutMs: 16000, delayBeforeMs: 650 },
            { model: FALLBACK_MODEL, thinkingLevel: ThinkingLevel.LOW, timeoutMs: 18000, delayBeforeMs: 850 },
          ],
          (attempt) =>
            ai.models.generateContent({
              model: attempt.model,
              contents: { parts: archiveParts },
              config: {
                systemInstruction: ARCHIVE_SYSTEM_INSTRUCTION,
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    title: {
                      type: Type.STRING,
                      description: '6到18字的凝练中文标题，末尾不加句号',
                    },
                    tags: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                      description: '1到3个简洁精准的中文分类标签，不含#号',
                    },
                    summary: {
                      type: Type.STRING,
                      description: '40到100字的大白话摘要，概括这次灵感的核心结论',
                    },
                    points: {
                      type: Type.ARRAY,
                      description: '1到6条从本次对话沉淀出的「观点 — 细节解释」列表，按独立思考脉络合并，绝不拆碎或凭空硬凑',
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          theme: {
                            type: Type.STRING,
                            description: '2到8字的直白小标题',
                          },
                          claim: {
                            type: Type.STRING,
                            description: '18到60字的一句话核心观点，直接、白话',
                          },
                          context: {
                            type: Type.STRING,
                            description: '120到320字的大白话详细解释，忠实整合用户的想法、例子与对话推进（可分2个短自然段换行），禁用AI套话',
                          },
                        },
                        required: ['theme', 'claim', 'context'],
                      },
                    },
                    newMemories: {
                      type: Type.ARRAY,
                      description: '0到2条新的长期个人记忆；无则返回空数组',
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          layer: {
                            type: Type.STRING,
                            description: 'identity / trait / preference / pattern 之一',
                          },
                          content: {
                            type: Type.STRING,
                            description: '12到45字的简洁记忆陈述',
                          },
                        },
                        required: ['layer', 'content'],
                      },
                    },
                  },
                  required: ['title', 'tags', 'summary', 'points', 'newMemories'],
                },
                thinkingConfig: {
                  thinkingLevel: attempt.thinkingLevel,
                },
              },
            })
        );
        rawText = (response.text ?? '').trim();
      }

      if (!rawText) {
        res.status(502).json({ error: '归档总结生成为空，请稍后重试。' });
        return;
      }

      const parsed = JSON.parse(extractJsonText(rawText)) as {
        title?: string;
        tags?: string[];
        summary?: string;
        points?: Array<{ theme?: unknown; claim?: unknown; context?: unknown }>;
        newMemories?: unknown;
      };

      const title = (parsed.title || '').trim().replace(/[。！!.]+$/, '') || '未命名灵感';
      const cleanedTags = Array.isArray(parsed.tags)
        ? parsed.tags
            .map((t) => String(t).replace(/^#+/, '').trim())
            .filter(Boolean)
            .slice(0, 3)
        : [];
      const tags = cleanedTags.length > 0 ? cleanedTags : ['随想'];
      const fallbackSummary = messages.find((m) => m.text)?.text.slice(0, 90) || '图文灵感记录';
      const summary = (parsed.summary || '').trim() || fallbackSummary;
      const points = Array.isArray(parsed.points)
        ? parsed.points
            .map((p, idx) => {
              const theme = sanitizeText(p?.theme, 24);
              const claim = sanitizeText(p?.claim, 200);
              const context = sanitizeText(p?.context, 900);
              if (!claim) return null;
              return {
                id: `tp-${Date.now().toString(36)}-${idx + 1}`,
                ...(theme ? { theme } : {}),
                claim,
                context,
              };
            })
            .filter((x): x is { id: string; theme?: string; claim: string; context: string } => Boolean(x))
            .slice(0, 6)
        : [];
      const newMemories = autoLearn ? sanitizeMemoryCandidates(parsed.newMemories).slice(0, 2) : [];

      res.json({ title, tags, summary, points, newMemories });
    } catch (err) {
      const { status, message } = formatAiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/memory/extract', async (req: Request, res: Response) => {
    const rawRecords = req.body?.records;
    if (!Array.isArray(rawRecords) || rawRecords.length === 0) {
      res.status(400).json({ error: '暂无可用于提炼记忆的历史记录。' });
      return;
    }

    const existingMemories: string[] = Array.isArray(req.body?.existingMemories)
      ? req.body.existingMemories
          .map((item: unknown) => sanitizeText(item, 120))
          .filter(Boolean)
          .slice(0, 30)
      : [];

    const digest = rawRecords
      .slice(0, 15)
      .map((r: unknown, idx: number) => {
        if (!r || typeof r !== 'object') return '';
        const rec = r as {
          title?: unknown;
          summary?: unknown;
          tags?: unknown;
          userMessages?: unknown;
        };
        const title = sanitizeText(rec.title, 60);
        const summary = sanitizeText(rec.summary, 160);
        const userMsgs = Array.isArray(rec.userMessages)
          ? rec.userMessages.map((m) => sanitizeText(m, 240)).filter(Boolean).join(' / ')
          : '';
        return `${idx + 1}. 《${title}》\n摘要：${summary}${userMsgs ? `\n原话片段：${userMsgs}` : ''}`;
      })
      .filter(Boolean)
      .join('\n\n');

    const prompt = [
      `以下是用户近期的历史灵感记录：\n\n${digest}`,
      existingMemories.length > 0
        ? `已有记忆（请勿重复）：\n${existingMemories.map((m) => `- ${m}`).join('\n')}`
        : '目前尚无既有动态记忆，请提炼最具长期价值的 1 到 5 条个人记忆。',
    ].join('\n\n');

    try {
      let rawText = '';

      if (hasArkConfig()) {
        const arkPrompt = `${prompt}\n\n请严格仅输出合法 JSON 对象，结构为：{"memories":[{"layer":"identity|trait|preference|pattern","content":"string"}]}`;
        rawText = await runArkChatWithFallback({
          models: getArkModelAttempts('primary'),
          systemInstruction: MEMORY_EXTRACT_INSTRUCTION,
          messages: [buildArkUserMessage(arkPrompt)],
          jsonMode: true,
        });
      } else {
        const ai = createGenAIClient();
        const response = await runWithRetryAndFallback(
          [
            { model: PRIMARY_MODEL, thinkingLevel: ThinkingLevel.MINIMAL, timeoutMs: 10000 },
            { model: PRIMARY_MODEL, thinkingLevel: ThinkingLevel.MINIMAL, timeoutMs: 10000, delayBeforeMs: 650 },
            { model: FALLBACK_MODEL, thinkingLevel: ThinkingLevel.LOW, timeoutMs: 14000, delayBeforeMs: 850 },
          ],
          (attempt) =>
            ai.models.generateContent({
              model: attempt.model,
              contents: prompt,
              config: {
                systemInstruction: MEMORY_EXTRACT_INSTRUCTION,
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    memories: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          layer: {
                            type: Type.STRING,
                            description: '必须是 identity / trait / preference / pattern 之一',
                          },
                          content: {
                            type: Type.STRING,
                            description: '12到45字的简洁长期记忆陈述',
                          },
                        },
                        required: ['layer', 'content'],
                      },
                    },
                  },
                  required: ['memories'],
                },
                thinkingConfig: {
                  thinkingLevel: attempt.thinkingLevel,
                },
              },
            })
        );
        rawText = (response.text ?? '').trim();
      }

      const parsed = rawText ? (JSON.parse(extractJsonText(rawText)) as { memories?: unknown }) : {};
      const memories = sanitizeMemoryCandidates(parsed.memories).slice(0, 5);
      res.json({ memories });
    } catch (err) {
      const { status, message } = formatAiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/voice/polish', async (req: Request, res: Response) => {
    const rawTextInput = sanitizeText(req.body?.rawText, 6000);
    const audioBase64 = typeof req.body?.audioBase64 === 'string' ? req.body.audioBase64.trim() : '';
    const rawMime = typeof req.body?.mimeType === 'string' ? req.body.mimeType.split(';')[0].trim().toLowerCase() : 'audio/wav';
    const sampleRate =
      typeof req.body?.sampleRate === 'number' && Number.isFinite(req.body.sampleRate)
        ? req.body.sampleRate
        : 16000;
    const allowedAudioMimes = new Set([
      'audio/pcm',
      'audio/wav',
      'audio/x-wav',
      'audio/mpeg',
      'audio/mp3',
      'audio/ogg',
      'audio/webm',
      'audio/mp4',
      'audio/aac',
      'audio/x-m4a',
    ]);
    const mimeType = allowedAudioMimes.has(rawMime) ? rawMime : 'audio/wav';

    if (!rawTextInput && !audioBase64) {
      res.status(400).json({ error: '未收到语音内容，请按住说话后再松开。' });
      return;
    }

    if (audioBase64.length > 10 * 1024 * 1024) {
      res.status(400).json({ error: '单段语音过长，建议控制在 2 分钟以内。' });
      return;
    }

    try {
      const useArk = hasArkConfig();
      const hasVolcAsr = Boolean(getVolcAsrApiKey());
      const geminiAi = tryCreateGenAIClient();
      if (!useArk && !hasVolcAsr && !geminiAi) {
        createGenAIClient();
      }

      let transcript = rawTextInput;

      if (!transcript && audioBase64) {
        let volcAsrSucceeded = false;
        let volcAsrError: unknown = null;

        if (hasVolcAsr) {
          try {
            transcript = await transcribeAudioViaVolcRealtime(audioBase64, mimeType, sampleRate);
            volcAsrSucceeded = true;
          } catch (err) {
            volcAsrError = err;
            // Fall through to Gemini audio fallback if available (e.g., before VOLC_SPEECH_API_KEY is configured)
          }
        }

        if (!volcAsrSucceeded && geminiAi && mimeType !== 'audio/pcm') {
          const audioPart = {
            inlineData: {
              mimeType: mimeType === 'audio/x-wav' ? 'audio/wav' : mimeType,
              data: audioBase64,
            },
          };

          try {
            const transcribeRes = await withTimeout(
              geminiAi.models.generateContent({
                model: TRANSCRIBE_MODEL,
                contents: {
                  parts: [
                    audioPart,
                    { text: '请准确逐字转写这段语音（中文或中英夹杂），仅输出转写内容，不要解释。如果没有清晰人声请输出空内容。' },
                  ],
                },
              }),
              10000
            );
            transcript = (transcribeRes.text ?? '').trim();
          } catch {
            // If transcription model is temporarily unavailable, polish directly from audio via flash-lite
            const directPolish = await runWithRetryAndFallback(
              [
                { model: PRIMARY_MODEL, thinkingLevel: ThinkingLevel.MINIMAL, timeoutMs: 10000 },
                { model: FALLBACK_MODEL, thinkingLevel: ThinkingLevel.LOW, timeoutMs: 14000, delayBeforeMs: 600 },
              ],
              (attempt) =>
                geminiAi.models.generateContent({
                  model: attempt.model,
                  contents: {
                    parts: [
                      audioPart,
                      { text: '请先听懂这段语音，再直接输出去除语气词后的规范文字或 Markdown 无序列表要点。若没有清晰人声，请仅返回空字符串。' },
                    ],
                  },
                  config: {
                    systemInstruction: VOICE_POLISH_INSTRUCTION,
                    thinkingConfig: { thinkingLevel: attempt.thinkingLevel },
                  },
                })
            );

            const polishedDirect = (directPolish.text ?? '').trim();
            if (!polishedDirect) {
              res.status(422).json({ error: '未能识别到清晰人声，请靠近麦克风重试。' });
              return;
            }
            res.json({ text: polishedDirect });
            return;
          }
        } else if (!volcAsrSucceeded && hasVolcAsr && volcAsrError) {
          const status = (volcAsrError as { statusCode?: number })?.statusCode;
          if (status === 401 || status === 403) {
            res.status(status).json({
              error:
                '豆包语音实时识别鉴权失败：请在 Settings > Secrets 中配置豆包语音控制台的 VOLC_SPEECH_API_KEY（火山方舟的 ARK_API_KEY 与豆包语音 OpenSpeech API Key 相互独立）。',
            });
            return;
          }
          const { status: errStatus, message } = formatAiError(volcAsrError);
          res.status(errStatus).json({ error: message });
          return;
        }
      }

      if (!transcript) {
        res.status(422).json({ error: '未能识别到清晰人声，请重试。' });
        return;
      }

      let polished = '';
      if (useArk) {
        polished = await runArkChatWithFallback({
          models: getArkModelAttempts('primary'),
          systemInstruction: VOICE_POLISH_INSTRUCTION,
          messages: [buildArkUserMessage(`请整理以下口语化语音转写内容：\n\n${transcript}`)],
        });
      } else {
        const ai = createGenAIClient();
        const polishRes = await runWithRetryAndFallback(
          [
            { model: PRIMARY_MODEL, thinkingLevel: ThinkingLevel.MINIMAL, timeoutMs: 8000 },
            { model: PRIMARY_MODEL, thinkingLevel: ThinkingLevel.MINIMAL, timeoutMs: 8000, delayBeforeMs: 500 },
            { model: FALLBACK_MODEL, thinkingLevel: ThinkingLevel.LOW, timeoutMs: 12000, delayBeforeMs: 700 },
          ],
          (attempt) =>
            ai.models.generateContent({
              model: attempt.model,
              contents: `请整理以下口语化语音转写内容：\n\n${transcript}`,
              config: {
                systemInstruction: VOICE_POLISH_INSTRUCTION,
                thinkingConfig: {
                  thinkingLevel: attempt.thinkingLevel,
                },
              },
            })
        );
        polished = (polishRes.text ?? '').trim();
      }

      res.json({ text: polished || transcript, rawTranscript: transcript });
    } catch (err) {
      const { status, message } = formatAiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/article/extract', async (req: Request, res: Response) => {
    const rawInput = sanitizeText(req.body?.input, 70000);
    let sourceUrl = sanitizeText(req.body?.url, 2000);
    let sourceText = sanitizeText(req.body?.content, MAX_ARTICLE_CHARS);
    const images = validateImages(req.body?.images);
    let fetchedTitle = '';
    let hintTitle = '';

    // Auto-detect bare URLs OR WeChat/Zhihu share copy ("标题 - 知乎 https://...")
    if (!sourceText && rawInput) {
      const detected = extractSmartUrlFromInput(rawInput);
      if (detected) {
        sourceUrl = detected.url;
        hintTitle = detected.hintTitle;
      } else {
        sourceText = rawInput.slice(0, MAX_ARTICLE_CHARS);
      }
    }

    if (sourceUrl && !/^https?:\/\//i.test(sourceUrl)) {
      sourceUrl = '';
    }

    try {
      const useArk = hasArkConfig();
      const geminiAi = tryCreateGenAIClient();
      if (!useArk && !geminiAi) {
        createGenAIClient();
      }

      if (!sourceText && images.length === 0 && sourceUrl) {
        const fetched = await fetchPublicArticleFromUrl(sourceUrl, hintTitle, geminiAi);
        if (!fetched.ok) {
          res.status(422).json({
            code: 'URL_FETCH_FAILED',
            url: sourceUrl,
            error:
              '已依次尝试直连解析、无头渲染与联网检索，但该链接仍被平台登录或人机验证拦截。请直接复制正文粘贴到下方，或直接上传/粘贴文章截图即可拆解。',
          });
          return;
        }
        sourceText = fetched.text;
        fetchedTitle = fetched.title || hintTitle;
        sourceUrl = fetched.finalUrl;
      }

      if (images.length === 0 && (!sourceText || sourceText.length < 20)) {
        res.status(400).json({
          error: '请粘贴至少 20 字的文章正文、粘贴有效链接（支持微信/知乎分享文案），或上传文章截图。',
        });
        return;
      }

      const promptLines = [
        fetchedTitle ? `页面标题参考：${fetchedTitle}` : '',
        sourceText
          ? `以下是完整文章/长文本（共 ${sourceText.length} 字）。请务必通读全文至结尾，将属于同一条论证链条的内容合并为一条完整脉络，全局精简浓缩为不超过 10 条（建议 3 到 7 条）独立核心脉络判断，切勿写满 10 条就忽略后文：\n\n${sourceText}`
          : '请完整阅读以上所有文章截图，先还原核心正文到 extractedBody，再按独立逻辑脉络合并精简为不超过 10 条核心判断（切勿把同一论证链切碎，也不要遗漏后半部分内容）。',
      ].filter(Boolean);

      const combinedPrompt = promptLines.join('\n\n');
      let rawJson = '';

      if (useArk) {
        const schemaHint =
          images.length > 0 && !sourceText
            ? '{"sourceTitle":"string","extractedBody":"string","points":[{"theme":"string","claim":"string","context":"string"}]}'
            : '{"sourceTitle":"string","points":[{"theme":"string","claim":"string","context":"string"}]}';
        const arkPrompt = `${combinedPrompt}\n\n请严格仅输出合法 JSON 对象，结构为：${schemaHint}`;
        try {
          rawJson = await runArkChatWithFallback({
            models: getArkModelAttempts('high', images.length > 0),
            systemInstruction: ARTICLE_EXTRACT_INSTRUCTION,
            messages: [buildArkUserMessage(arkPrompt, images)],
            jsonMode: true,
          });
        } catch (arkErr) {
          if (images.length > 0 && isArkUnsupportedVisionError(arkErr)) {
            if (geminiAi) {
              rawJson = '';
            } else {
              throw Object.assign(
                new Error(
                  '当前火山引擎文本模型暂不支持直接识别文章截图，请改用粘贴文章正文/链接，或在 Settings > Secrets 配置 ARK_VISION_MODEL（视觉模型）。'
                ),
                { statusCode: 400, isArk: true }
              );
            }
          } else {
            throw arkErr;
          }
        }
      }

      if (!rawJson) {
        const ai = createGenAIClient();
        type ExtractPart = { text: string } | { inlineData: { mimeType: string; data: string } };
        const extractParts: ExtractPart[] = [];
        for (const img of images) {
          extractParts.push({ inlineData: { mimeType: img.mimeType, data: img.data } });
        }
        extractParts.push({ text: combinedPrompt });

        const response = await runWithRetryAndFallback(
          [
            { model: PRIMARY_MODEL, thinkingLevel: ThinkingLevel.MEDIUM, timeoutMs: 80000 },
            { model: FALLBACK_MODEL, thinkingLevel: ThinkingLevel.LOW, timeoutMs: 75000, delayBeforeMs: 600 },
          ],
          (attempt) =>
            ai.models.generateContent({
              model: attempt.model,
              contents: { parts: extractParts },
              config: {
                systemInstruction: ARTICLE_EXTRACT_INSTRUCTION,
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    sourceTitle: {
                      type: Type.STRING,
                      description: '8到24字的原文凝练标题',
                    },
                    ...(images.length > 0 && !sourceText
                      ? {
                          extractedBody: {
                            type: Type.STRING,
                            description: '从文章截图中忠实识别整理的原文核心正文（供后续深挖参考）',
                          },
                        }
                      : {}),
                    points: {
                      type: Type.ARRAY,
                      description: '覆盖全文100%内容、按独立逻辑脉络合并精简后的核心判断（通常3到7条，最多不超过10条）',
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          theme: {
                            type: Type.STRING,
                            description: '2到8字的直白主题名，一眼看懂这条在讲什么',
                          },
                          claim: {
                            type: Type.STRING,
                            description: '18到60字的一句话核心判断，直接、白话、不端着',
                          },
                          context: {
                            type: Type.STRING,
                            description: '180到380字的大白话详细展开解释，把痛点背景、因果逻辑、原文关键例子/数据/具体做法讲透（可分2个短自然段换行），禁止晦涩术语和AI套话',
                          },
                        },
                        required: ['theme', 'claim', 'context'],
                      },
                    },
                  },
                  required: ['sourceTitle', 'points'],
                },
                thinkingConfig: {
                  thinkingLevel: attempt.thinkingLevel,
                },
              },
            })
        );
        rawJson = (response.text ?? '').trim();
      }

      if (!rawJson) {
        res.status(502).json({ error: 'AI 提取返回为空，请重试。' });
        return;
      }

      const parsed = JSON.parse(extractJsonText(rawJson)) as {
        sourceTitle?: string;
        extractedBody?: string;
        points?: Array<{ theme?: unknown; claim?: unknown; context?: unknown }>;
      };

      const cleanedPoints = Array.isArray(parsed.points)
        ? parsed.points
            .map((p, idx) => {
              const theme = sanitizeText(p?.theme, 24);
              const claim = sanitizeText(p?.claim, 200);
              const context = sanitizeText(p?.context, 900);
              if (!claim) return null;
              return {
                id: `pt-${Date.now().toString(36)}-${idx + 1}`,
                ...(theme ? { theme } : {}),
                claim,
                context,
              };
            })
            .filter((x): x is { id: string; theme?: string; claim: string; context: string } => Boolean(x))
            .slice(0, 10)
        : [];

      if (cleanedPoints.length === 0) {
        res.status(422).json({ error: '未能从内容中提炼出清晰的观点判断，请补充更完整的正文或清晰截图后重试。' });
        return;
      }

      const finalSourceText =
        sourceText ||
        sanitizeText(parsed.extractedBody, MAX_ARTICLE_CHARS) ||
        cleanedPoints.map((p) => `${p.claim}（${p.context}）`).join('\n');

      const sourceTitle =
        sanitizeText(parsed.sourceTitle, 60).replace(/[。！!.]+$/, '') ||
        fetchedTitle ||
        finalSourceText.slice(0, 20).replace(/\s+/g, ' ');

      res.json({
        sourceTitle,
        ...(sourceUrl ? { sourceUrl } : {}),
        sourceText: finalSourceText,
        points: cleanedPoints,
      });
    } catch (err) {
      const { status, message } = formatAiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/article/synthesize', async (req: Request, res: Response) => {
    const sourceText = sanitizeText(req.body?.sourceText, MAX_ARTICLE_CHARS);
    const sourceTitle = sanitizeText(req.body?.sourceTitle, 80);
    const sourceUrl = sanitizeText(req.body?.sourceUrl, 2000);
    const rawPoints = req.body?.points;

    if (!sourceText || !Array.isArray(rawPoints) || rawPoints.length === 0) {
      res.status(400).json({ error: '缺少原文或已提取的观点卡片，无法生成最终记录。' });
      return;
    }

    const points = rawPoints
      .slice(0, 10)
      .map((item: unknown) => {
        if (!item || typeof item !== 'object') return null;
        const p = item as {
          theme?: unknown;
          claim?: unknown;
          context?: unknown;
          status?: unknown;
          userNote?: unknown;
        };
        const claim = sanitizeText(p.claim, 220);
        if (!claim) return null;
        const status =
          p.status === 'agree' || p.status === 'ignore' ? p.status : 'pending';
        return {
          theme: sanitizeText(p.theme, 30),
          claim,
          context: sanitizeText(p.context, 900),
          status,
          userNote: sanitizeText(p.userNote, 1000),
        };
      })
      .filter(
        (
          x
        ): x is {
          theme: string;
          claim: string;
          context: string;
          status: 'agree' | 'ignore' | 'pending';
          userNote: string;
        } => Boolean(x)
      );

    if (points.length === 0) {
      res.status(400).json({ error: '没有有效的观点数据可供整理。' });
      return;
    }

    const autoLearn = req.body?.autoLearn !== false;
    const existingMemories: string[] = Array.isArray(req.body?.existingMemories)
      ? req.body.existingMemories
          .map((item: unknown) => sanitizeText(item, 120))
          .filter(Boolean)
          .slice(0, 20)
      : [];

    const memory =
      req.body?.memory && typeof req.body.memory === 'object'
        ? (req.body.memory as IncomingMemoryContext)
        : undefined;

    const statusLabelMap = {
      agree: '【用户认同】',
      ignore: '【用户忽略】',
      pending: '【用户未表态】',
    };

    const reviewDigest = points
      .map((p, idx) => {
        const themePrefix = p.theme ? `【${p.theme}】` : '';
        const noteLine = p.userNote ? `\n   用户补充观点：${p.userNote}` : '';
        return `${idx + 1}. ${statusLabelMap[p.status]} ${themePrefix}${p.claim}\n   脉络与依据：${p.context}${noteLine}`;
      })
      .join('\n\n');

    const memoryContextLines: string[] = [];
    if (memory && memory.enabled !== false) {
      const prof = sanitizeText(memory.identity?.profession, 150);
      const focus = sanitizeText(memory.identity?.focusAreas, 200);
      const trait = sanitizeText(memory.identity?.personality, 200);
      if (prof) memoryContextLines.push(`- 职业角色：${prof}`);
      if (trait) memoryContextLines.push(`- 性格特质：${trait}`);
      if (focus) memoryContextLines.push(`- 关注领域：${focus}`);
    }

    const promptSections = [
      sourceTitle ? `【原文标题参考】${sourceTitle}` : '',
      sourceUrl && /^https?:\/\//i.test(sourceUrl) ? `【原文链接】${sourceUrl}` : '',
      `【完整原文】\n${sourceText}`,
      `【用户逐条审核结果与补充观点】\n${reviewDigest}`,
      memoryContextLines.length > 0
        ? `【用户个人背景参考（用于更精准挖掘对用户有价值的深层信息）】\n${memoryContextLines.join('\n')}`
        : '',
      autoLearn
        ? existingMemories.length > 0
          ? `记忆学习已开启。已有记忆（勿重复）：\n${existingMemories.map((m) => `- ${m}`).join('\n')}`
          : '记忆学习已开启。若用户的观点补充明确体现其长期特质或思维习惯，可提炼 0 到 2 条；无则返回 []。'
        : '记忆学习已关闭，请务必将 newMemories 设为 []。',
    ].filter(Boolean);

    try {
      let rawJson = '';
      const promptText = promptSections.join('\n\n');

      if (hasArkConfig()) {
        const arkPrompt = `${promptText}\n\n请严格仅输出合法 JSON 对象，结构为：{"title":"string","tags":["string"],"summary":"string","missedInsights":["string"],"structuredContent":"string","newMemories":[{"layer":"identity|trait|preference|pattern","content":"string"}]}`;
        rawJson = await runArkChatWithFallback({
          models: getArkModelAttempts('primary'),
          systemInstruction: ARTICLE_SYNTHESIZE_INSTRUCTION,
          messages: [buildArkUserMessage(arkPrompt)],
          jsonMode: true,
        });
      } else {
        const ai = createGenAIClient();
        const response = await runWithRetryAndFallback(
          [
            { model: PRIMARY_MODEL, thinkingLevel: ThinkingLevel.LOW, timeoutMs: 16000 },
            { model: PRIMARY_MODEL, thinkingLevel: ThinkingLevel.LOW, timeoutMs: 16000, delayBeforeMs: 700 },
            { model: FALLBACK_MODEL, thinkingLevel: ThinkingLevel.LOW, timeoutMs: 22000, delayBeforeMs: 900 },
          ],
          (attempt) =>
            ai.models.generateContent({
              model: attempt.model,
              contents: promptText,
              config: {
                systemInstruction: ARTICLE_SYNTHESIZE_INSTRUCTION,
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    title: {
                      type: Type.STRING,
                      description: '8到20字的凝练中文标题，末尾不加句号',
                    },
                    tags: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                      description: '1到3个精准中文标签，不含#号',
                    },
                    summary: {
                      type: Type.STRING,
                      description: '50到110字的克制核心摘要',
                    },
                    missedInsights: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                      description: '2到4条初次自动识别时漏掉、结合用户补充观点重新在原文中发现的深层信息',
                    },
                    structuredContent: {
                      type: Type.STRING,
                      description: '完整结构化的中文 Markdown 记录，使用 ## 小节标题与 - 列表项',
                    },
                    newMemories: {
                      type: Type.ARRAY,
                      description: '0到2条新的长期个人记忆；无则返回空数组',
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          layer: {
                            type: Type.STRING,
                            description: 'identity / trait / preference / pattern 之一',
                          },
                          content: {
                            type: Type.STRING,
                            description: '12到45字的简洁记忆陈述',
                          },
                        },
                        required: ['layer', 'content'],
                      },
                    },
                  },
                  required: [
                    'title',
                    'tags',
                    'summary',
                    'missedInsights',
                    'structuredContent',
                    'newMemories',
                  ],
                },
                thinkingConfig: {
                  thinkingLevel: attempt.thinkingLevel,
                },
              },
            })
        );
        rawJson = (response.text ?? '').trim();
      }

      if (!rawJson) {
        res.status(502).json({ error: '最终记录生成为空，请稍后重试。' });
        return;
      }

      const parsed = JSON.parse(extractJsonText(rawJson)) as {
        title?: string;
        tags?: string[];
        summary?: string;
        missedInsights?: unknown;
        structuredContent?: string;
        newMemories?: unknown;
      };

      const title =
        sanitizeText(parsed.title, 48).replace(/[。！!.]+$/, '') ||
        sourceTitle ||
        '文章观点拆解';
      const cleanedTags = Array.isArray(parsed.tags)
        ? parsed.tags
            .map((t) => String(t).replace(/^#+/, '').trim())
            .filter(Boolean)
            .slice(0, 3)
        : [];
      const tags = cleanedTags.length > 0 ? cleanedTags : ['文章拆解'];
      const summary =
        sanitizeText(parsed.summary, 240) ||
        points
          .filter((p) => p.status !== 'ignore')
          .slice(0, 2)
          .map((p) => p.claim)
          .join('；');
      const missedInsights = Array.isArray(parsed.missedInsights)
        ? parsed.missedInsights
            .map((item) => sanitizeText(item, 220))
            .filter(Boolean)
            .slice(0, 4)
        : [];
      const structuredContent =
        sanitizeText(parsed.structuredContent, 12000) || summary;
      const newMemories = autoLearn ? sanitizeMemoryCandidates(parsed.newMemories).slice(0, 2) : [];

      res.json({
        title,
        tags,
        summary,
        missedInsights,
        structuredContent,
        newMemories,
      });
    } catch (err) {
      const { status, message } = formatAiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/article/refine-point', async (req: Request, res: Response) => {
    const sourceText = sanitizeText(req.body?.sourceText, MAX_ARTICLE_CHARS);
    const sourceTitle = sanitizeText(req.body?.sourceTitle, 100);
    const feedback = sanitizeText(req.body?.feedback, 2000);

    if (!feedback) {
      res.status(400).json({ error: '请先输入你的补充观点或调整意见。' });
      return;
    }

    const rawCurrent = req.body?.currentPoint;
    const currentPoint =
      rawCurrent && typeof rawCurrent === 'object' && sanitizeText(rawCurrent.claim, 200)
        ? {
            theme: sanitizeText(rawCurrent.theme, 30),
            claim: sanitizeText(rawCurrent.claim, 200),
            context: sanitizeText(rawCurrent.context, 900),
          }
        : null;

    const history: string[] = Array.isArray(req.body?.history)
      ? req.body.history
          .map((item: unknown) => sanitizeText(item, 400))
          .filter(Boolean)
          .slice(-6)
      : [];

    const promptSections = [
      sourceTitle ? `【原文标题】${sourceTitle}` : '',
      sourceText ? `【完整原文】\n${sourceText}` : '',
      currentPoint
        ? `【当前版本的观点 - 细节解释】\n主题：${currentPoint.theme || '无'}\n观点：${currentPoint.claim}\n细节解释：${currentPoint.context}`
        : '【任务】用户希望基于原文和下面的补充想法，新生成一条独立的「观点 - 细节解释」卡片。',
      history.length > 0
        ? `【此前已提出过的修改意见（按时间顺序）】\n${history.map((h, i) => `${i + 1}. ${h}`).join('\n')}`
        : '',
      `【用户本次最新补充 / 反馈】\n${feedback}`,
    ].filter(Boolean);

    try {
      let rawJson = '';
      const promptText = promptSections.join('\n\n');

      if (hasArkConfig()) {
        const arkPrompt = `${promptText}\n\n请严格仅输出合法 JSON 对象，结构为：{"theme":"string","claim":"string","context":"string"}`;
        rawJson = await runArkChatWithFallback({
          models: getArkModelAttempts('primary'),
          systemInstruction: ARTICLE_REFINE_POINT_INSTRUCTION,
          messages: [buildArkUserMessage(arkPrompt)],
          jsonMode: true,
        });
      } else {
        const ai = createGenAIClient();
        const response = await runWithRetryAndFallback(
          [
            { model: PRIMARY_MODEL, thinkingLevel: ThinkingLevel.LOW, timeoutMs: 18000 },
            { model: PRIMARY_MODEL, thinkingLevel: ThinkingLevel.LOW, timeoutMs: 18000, delayBeforeMs: 600 },
            { model: FALLBACK_MODEL, thinkingLevel: ThinkingLevel.LOW, timeoutMs: 20000, delayBeforeMs: 800 },
          ],
          (attempt) =>
            ai.models.generateContent({
              model: attempt.model,
              contents: promptText,
              config: {
                systemInstruction: ARTICLE_REFINE_POINT_INSTRUCTION,
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    theme: {
                      type: Type.STRING,
                      description: '2到8字的直白主题名',
                    },
                    claim: {
                      type: Type.STRING,
                      description: '18到60字的一句话核心观点，融合用户补充与原文判断',
                    },
                    context: {
                      type: Type.STRING,
                      description: '180到380字的大白话详细解释，融合原文细节与用户观点，可分2个短自然段换行',
                    },
                  },
                  required: ['theme', 'claim', 'context'],
                },
                thinkingConfig: {
                  thinkingLevel: attempt.thinkingLevel,
                },
              },
            })
        );
        rawJson = (response.text ?? '').trim();
      }

      if (!rawJson) {
        res.status(502).json({ error: '重新生成为空，请稍后重试。' });
        return;
      }

      const parsed = JSON.parse(extractJsonText(rawJson)) as {
        theme?: unknown;
        claim?: unknown;
        context?: unknown;
      };

      const theme = sanitizeText(parsed.theme, 24);
      const claim = sanitizeText(parsed.claim, 200);
      const context = sanitizeText(parsed.context, 900);

      if (!claim) {
        res.status(502).json({ error: '未能生成有效观点，请调整反馈后重试。' });
        return;
      }

      res.json({
        ...(theme ? { theme } : {}),
        claim,
        context,
      });
    } catch (err) {
      const { status, message } = formatAiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/article/archive-meta', async (req: Request, res: Response) => {
    const sourceTitle = sanitizeText(req.body?.sourceTitle, 100);
    const rawPoints = req.body?.points;
    if (!Array.isArray(rawPoints) || rawPoints.length === 0) {
      res.status(400).json({ error: '没有可归档的观点。' });
      return;
    }

    const points = rawPoints
      .slice(0, 20)
      .map((item: unknown) => {
        if (!item || typeof item !== 'object') return null;
        const p = item as { theme?: unknown; claim?: unknown; context?: unknown };
        const claim = sanitizeText(p.claim, 200);
        if (!claim) return null;
        return {
          theme: sanitizeText(p.theme, 30),
          claim,
          context: sanitizeText(p.context, 900),
        };
      })
      .filter((x): x is { theme: string; claim: string; context: string } => Boolean(x));

    if (points.length === 0) {
      res.status(400).json({ error: '没有有效的观点可归档。' });
      return;
    }

    const autoLearn = req.body?.autoLearn !== false;
    const existingMemories: string[] = Array.isArray(req.body?.existingMemories)
      ? req.body.existingMemories
          .map((item: unknown) => sanitizeText(item, 120))
          .filter(Boolean)
          .slice(0, 20)
      : [];

    const digest = points
      .map(
        (p, i) =>
          `${i + 1}. ${p.theme ? `【${p.theme}】` : ''}${p.claim}\n   ${p.context.slice(0, 220)}`
      )
      .join('\n\n');

    const promptSections = [
      sourceTitle ? `【原文标题】${sourceTitle}` : '',
      `【用户最终决定归档的观点列表】\n${digest}`,
      autoLearn
        ? existingMemories.length > 0
          ? `记忆学习已开启。已有记忆（勿重复）：\n${existingMemories.map((m) => `- ${m}`).join('\n')}`
          : '记忆学习已开启。若明显体现用户长期特质或思维习惯可提炼 0 到 2 条；无则返回 []。'
        : '记忆学习已关闭，请务必将 newMemories 设为 []。',
    ].filter(Boolean);

    try {
      let rawJson = '';
      const promptText = promptSections.join('\n\n');

      if (hasArkConfig()) {
        const arkPrompt = `${promptText}\n\n请严格仅输出合法 JSON 对象，结构为：{"title":"string","tags":["string"],"summary":"string","newMemories":[{"layer":"identity|trait|preference|pattern","content":"string"}]}`;
        rawJson = await runArkChatWithFallback({
          models: getArkModelAttempts('primary'),
          systemInstruction: ARTICLE_ARCHIVE_META_INSTRUCTION,
          messages: [buildArkUserMessage(arkPrompt)],
          jsonMode: true,
        });
      } else {
        const ai = createGenAIClient();
        const response = await runWithRetryAndFallback(
          [
            { model: FALLBACK_MODEL, thinkingLevel: ThinkingLevel.LOW, timeoutMs: 10000 },
            { model: PRIMARY_MODEL, thinkingLevel: ThinkingLevel.LOW, timeoutMs: 12000, delayBeforeMs: 500 },
          ],
          (attempt) =>
            ai.models.generateContent({
              model: attempt.model,
              contents: promptText,
              config: {
                systemInstruction: ARTICLE_ARCHIVE_META_INSTRUCTION,
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    title: {
                      type: Type.STRING,
                      description: '8到22字简洁中文标题',
                    },
                    tags: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                      description: '1到3个2到5字精准中文标签',
                    },
                    summary: {
                      type: Type.STRING,
                      description: '45到95字大白话简要概括',
                    },
                    newMemories: {
                      type: Type.ARRAY,
                      description: '0到2条新的长期记忆；无则返回空数组',
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          layer: { type: Type.STRING },
                          content: { type: Type.STRING },
                        },
                        required: ['layer', 'content'],
                      },
                    },
                  },
                  required: ['title', 'tags', 'summary', 'newMemories'],
                },
                thinkingConfig: {
                  thinkingLevel: attempt.thinkingLevel,
                },
              },
            })
        );
        rawJson = (response.text ?? '').trim();
      }

      const parsed = rawJson
        ? (JSON.parse(extractJsonText(rawJson)) as {
            title?: string;
            tags?: string[];
            summary?: string;
            newMemories?: unknown;
          })
        : {};

      const title =
        sanitizeText(parsed.title, 48).replace(/[。！!.]+$/, '') ||
        sourceTitle ||
        '文章观点拆解';
      const cleanedTags = Array.isArray(parsed.tags)
        ? parsed.tags
            .map((t) => String(t).replace(/^#+/, '').trim())
            .filter(Boolean)
            .slice(0, 3)
        : [];
      const tags = cleanedTags.length > 0 ? cleanedTags : ['文章拆解'];
      const summary =
        sanitizeText(parsed.summary, 200) ||
        points
          .slice(0, 2)
          .map((p) => p.claim)
          .join('；');
      const newMemories = autoLearn ? sanitizeMemoryCandidates(parsed.newMemories).slice(0, 2) : [];

      res.json({ title, tags, summary, newMemories });
    } catch (err) {
      const { status, message } = formatAiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/library/synthesize', async (req: Request, res: Response) => {
    const mode = req.body?.mode === 'evolve' ? 'evolve' : 'create';
    const tweakInstruction = sanitizeText(req.body?.tweakInstruction, 1000);
    const addedNote = sanitizeText(req.body?.addedNote, 3000);

    interface IncomingRecordDigest {
      title: string;
      summary: string;
      tags: string[];
      content: string;
    }

    const rawRecords: unknown[] = Array.isArray(req.body?.records) ? req.body.records : [];
    const records: IncomingRecordDigest[] = rawRecords
      .slice(0, 30)
      .map((item) => {
        if (!item || typeof item !== 'object') return null;
        const r = item as {
          title?: unknown;
          summary?: unknown;
          tags?: unknown;
          content?: unknown;
        };
        const title = sanitizeText(r.title, 80);
        const summary = sanitizeText(r.summary, 300);
        const content = sanitizeText(r.content, 2400);
        const tags = Array.isArray(r.tags)
          ? r.tags.map((t) => sanitizeText(t, 20)).filter(Boolean).slice(0, 3)
          : [];
        if (!title && !summary && !content) return null;
        return { title: title || '未命名记录', summary, tags, content };
      })
      .filter((x): x is IncomingRecordDigest => Boolean(x));

    const rawCurrentDoc = req.body?.currentDoc;
    interface CleanCurrentDoc {
      version: number;
      title: string;
      tags: string[];
      coreProposition: string;
      reasoningChain: Array<{ label: string; title: string; detail: string }>;
      gapsAndEvolution: string[];
    }

    const currentDoc: CleanCurrentDoc | null =
      mode === 'evolve' && rawCurrentDoc && typeof rawCurrentDoc === 'object'
        ? {
            version: typeof rawCurrentDoc.version === 'number' ? rawCurrentDoc.version : 1,
            title: sanitizeText(rawCurrentDoc.title, 80),
            tags: Array.isArray(rawCurrentDoc.tags)
              ? (rawCurrentDoc.tags as unknown[])
                  .map((t) => sanitizeText(t, 20))
                  .filter(Boolean)
                  .slice(0, 3)
              : [],
            coreProposition: sanitizeText(rawCurrentDoc.coreProposition, 800),
            reasoningChain: Array.isArray(rawCurrentDoc.reasoningChain)
              ? (rawCurrentDoc.reasoningChain as unknown[])
                  .slice(0, 10)
                  .map((s) => {
                    if (!s || typeof s !== 'object') return null;
                    const step = s as { label?: unknown; title?: unknown; detail?: unknown };
                    const stTitle = sanitizeText(step.title, 80);
                    if (!stTitle) return null;
                    return {
                      label: sanitizeText(step.label, 20) || '步骤',
                      title: stTitle,
                      detail: sanitizeText(step.detail, 600),
                    };
                  })
                  .filter(
                    (x): x is { label: string; title: string; detail: string } => Boolean(x)
                  )
              : [],
            gapsAndEvolution: Array.isArray(rawCurrentDoc.gapsAndEvolution)
              ? (rawCurrentDoc.gapsAndEvolution as unknown[])
                  .map((g) => sanitizeText(g, 300))
                  .filter(Boolean)
                  .slice(0, 6)
              : [],
          }
        : null;

    if (mode === 'create' && records.length === 0) {
      res.status(400).json({ error: '请先勾选至少 1 条历史记录。' });
      return;
    }

    if (mode === 'evolve') {
      if (!currentDoc || !currentDoc.coreProposition) {
        res.status(400).json({ error: '缺少当前观点文档内容，无法迭代。' });
        return;
      }
      if (records.length === 0 && !addedNote) {
        res.status(400).json({ error: '请至少勾选一条新记录或输入一段新思考。' });
        return;
      }
    }

    const formattedRecords = records
      .map((r, i) => {
        const tagLine = r.tags.length > 0 ? ` [${r.tags.map((t) => `#${t}`).join(' ')}]` : '';
        return `【记录 ${i + 1}】《${r.title}》${tagLine}\n摘要：${r.summary}\n具体内容：\n${r.content || r.summary}`;
      })
      .join('\n\n---\n\n');

    const promptSections: string[] = [];

    if (mode === 'evolve' && currentDoc) {
      const chainText = currentDoc.reasoningChain
        .map((s, idx) => `${idx + 1}. [${s.label}] ${s.title}\n   ${s.detail}`)
        .join('\n');
      const gapsText = currentDoc.gapsAndEvolution.map((g, idx) => `${idx + 1}. ${g}`).join('\n');

      promptSections.push(
        `【任务模式】基于已认可的 V${currentDoc.version} 正式版本，融合新增想法重新串联，生成待审核的 V${currentDoc.version + 1} 草稿。`,
        `【当前最新正式版本（V${currentDoc.version}）】\n标题：${currentDoc.title}\n核心命题：${currentDoc.coreProposition}\n完整推导链条：\n${chainText}\n逻辑缺口与演进：\n${gapsText}`
      );
      if (formattedRecords) {
        promptSections.push(`【本次追加的零散记录（共 ${records.length} 条）】\n${formattedRecords}`);
      }
      if (addedNote) {
        promptSections.push(`【本次用户手动输入的新思考】\n${addedNote}`);
      }
    } else {
      promptSections.push(
        `【任务模式】初次串联。请打破以下 ${records.length} 条记录原本的时间顺序，重新组织为一份逻辑严密、说人话的思考框架（拟存为 V1）。`,
        formattedRecords
      );
    }

    if (tweakInstruction) {
      promptSections.push(`【用户的微调 / 重生成指令（请重点满足）】\n${tweakInstruction}`);
    }

    try {
      let rawJson = '';
      const promptText = promptSections.join('\n\n');

      if (hasArkConfig()) {
        const arkPrompt = `${promptText}\n\n请严格仅输出合法 JSON 对象，结构为：{"title":"string","tags":["string"],"coreProposition":"string","reasoningChain":[{"stage":"premise|deduction|conclusion","label":"string","title":"string","detail":"string"}],"gapsAndEvolution":["string"],"changeSummary":"string"}`;
        rawJson = await runArkChatWithFallback({
          models: getArkModelAttempts('high'),
          systemInstruction: LIBRARY_SYNTHESIZE_INSTRUCTION,
          messages: [buildArkUserMessage(arkPrompt)],
          jsonMode: true,
        });
      } else {
        const ai = createGenAIClient();
        const response = await runWithRetryAndFallback(
          [
            { model: PRIMARY_MODEL, thinkingLevel: ThinkingLevel.MEDIUM, timeoutMs: 80000 },
            { model: FALLBACK_MODEL, thinkingLevel: ThinkingLevel.LOW, timeoutMs: 75000, delayBeforeMs: 600 },
          ],
          (attempt) =>
            ai.models.generateContent({
              model: attempt.model,
              contents: promptText,
              config: {
                systemInstruction: LIBRARY_SYNTHESIZE_INSTRUCTION,
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    title: {
                      type: Type.STRING,
                      description: '8到22字凝练有力的观点文档标题，末尾不加句号',
                    },
                    tags: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                      description: '1到3个精准中文主题标签，不含#号',
                    },
                    coreProposition: {
                      type: Type.STRING,
                      description: '80到220字的核心命题与大白话阐释，亮明核心主张与反驳的误区',
                    },
                    reasoningChain: {
                      type: Type.ARRAY,
                      description: '3到6步完整推导链条，严格按 premise -> deduction -> conclusion 演进',
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          stage: {
                            type: Type.STRING,
                            description: 'premise / deduction / conclusion 之一',
                          },
                          label: {
                            type: Type.STRING,
                            description: '阶段标签，如 前提 / 观察、逻辑推演、核心结论',
                          },
                          title: {
                            type: Type.STRING,
                            description: '8到24字的直白节点标题',
                          },
                          detail: {
                            type: Type.STRING,
                            description: '100到260字的大白话详细阐述，保留具体依据、例子与推导关系',
                          },
                        },
                        required: ['stage', 'label', 'title', 'detail'],
                      },
                    },
                    gapsAndEvolution: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                      description: '2到4条逻辑缺口、适用边界、反例或下一步可追问的方向',
                    },
                    changeSummary: {
                      type: Type.STRING,
                      description: '18到60字的大白话说明本版本的核心确立或相对上一版的演进点',
                    },
                  },
                  required: [
                    'title',
                    'tags',
                    'coreProposition',
                    'reasoningChain',
                    'gapsAndEvolution',
                    'changeSummary',
                  ],
                },
                thinkingConfig: {
                  thinkingLevel: attempt.thinkingLevel,
                },
              },
            })
        );
        rawJson = (response.text ?? '').trim();
      }

      if (!rawJson) {
        res.status(502).json({ error: '思考框架生成为空，请重试。' });
        return;
      }

      const parsed = JSON.parse(extractJsonText(rawJson)) as {
        title?: unknown;
        tags?: unknown;
        coreProposition?: unknown;
        reasoningChain?: unknown;
        gapsAndEvolution?: unknown;
        changeSummary?: unknown;
      };

      const validStages = new Set(['premise', 'deduction', 'conclusion']);
      const defaultStageLabels: Record<string, string> = {
        premise: '前提 / 观察',
        deduction: '逻辑推演',
        conclusion: '核心结论',
      };

      const title =
        sanitizeText(parsed.title, 60).replace(/[。！!.]+$/, '') ||
        currentDoc?.title ||
        records[0]?.title ||
        '思考框架文档';

      const cleanedTags = Array.isArray(parsed.tags)
        ? parsed.tags
            .map((t) => String(t).replace(/^#+/, '').trim())
            .filter(Boolean)
            .slice(0, 3)
        : [];
      const tags =
        cleanedTags.length > 0
          ? cleanedTags
          : currentDoc?.tags?.length
            ? currentDoc.tags
            : ['观点框架'];

      const coreProposition = sanitizeText(parsed.coreProposition, 1000);
      const reasoningChain = Array.isArray(parsed.reasoningChain)
        ? parsed.reasoningChain
            .slice(0, 8)
            .map((item) => {
              if (!item || typeof item !== 'object') return null;
              const obj = item as {
                stage?: unknown;
                label?: unknown;
                title?: unknown;
                detail?: unknown;
              };
              const stageStr = typeof obj.stage === 'string' && validStages.has(obj.stage)
                ? obj.stage
                : 'deduction';
              const stepTitle = sanitizeText(obj.title, 80);
              const detail = sanitizeText(obj.detail, 700);
              if (!stepTitle) return null;
              return {
                stage: stageStr as 'premise' | 'deduction' | 'conclusion',
                label: sanitizeText(obj.label, 20) || defaultStageLabels[stageStr],
                title: stepTitle,
                detail,
              };
            })
            .filter(
              (
                x
              ): x is {
                stage: 'premise' | 'deduction' | 'conclusion';
                label: string;
                title: string;
                detail: string;
              } => Boolean(x)
            )
        : [];

      const gapsAndEvolution = Array.isArray(parsed.gapsAndEvolution)
        ? parsed.gapsAndEvolution
            .map((g) => sanitizeText(g, 320))
            .filter(Boolean)
            .slice(0, 5)
        : [];

      const changeSummary =
        sanitizeText(parsed.changeSummary, 160) ||
        (mode === 'evolve'
          ? '融合新想法重构了逻辑链条与边界判断'
          : `由 ${records.length} 条记录初次串联成形`);

      if (!coreProposition || reasoningChain.length === 0) {
        res.status(502).json({ error: '未能生成完整的逻辑推导链条，请点击重试。' });
        return;
      }

      res.json({
        title,
        tags,
        coreProposition,
        reasoningChain,
        gapsAndEvolution,
        changeSummary,
      });
    } catch (err) {
      const { status, message } = formatAiError(err);
      res.status(status).json({ error: message });
    }
  });

  const httpServer = http.createServer(app);
  httpServer.requestTimeout = 240000;
  httpServer.keepAliveTimeout = 65000;
  httpServer.headersTimeout = 66000;

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: hmrDisabled ? false : { server: httpServer },
        ...(hmrDisabled ? { ws: false } : {}),
      },
      appType: 'spa',
    });

    if (hmrDisabled) {
      app.get('/@vite/client', (_req: Request, res: Response) => {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function injectQuery(url) {
  return url;
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export class ErrorOverlay extends HTMLElement {}
`);
      });
    }

    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Sixu server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
