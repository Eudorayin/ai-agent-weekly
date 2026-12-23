/**
 * AI 适配层 —— 已从 Anthropic SDK 改为 OpenAI 兼容协议（腾讯云 TokenHub / hy4-flash）。
 *
 * 设计原则：本文件导出的函数签名与类型保持不变，因此调用方
 * （run-pipeline.ts、backfill-locale.ts）无需任何改动。
 * 换"大脑"只是换了这一个文件的内脏。
 *
 * 环境变量（见 .env.example）：
 *   TOKENHUB_API_KEY  必填，腾讯云 TokenHub 的 API key
 *   TOKENHUB_BASE_URL 可选，默认 https://tokenhub.tencentmaas.com/v1
 *   TOKENHUB_MODEL    可选，默认 hy4-flash
 */

import type { TrendingRepo } from './github';
import type { PaperEntry } from './arxiv';
import type { StoryEntry } from './hackernews';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { hasText } from './validate';

/**
 * 统一素材单元 —— 周刊函数只认识这一种形状，不认识"项目"或"论文"。
 *
 * 新增数据源时（如 HuggingFace 模型），只需在 lib/digest.ts 里把该源的行
 * 翻译成 DigestItem，周刊函数一个字都不用改。这就是"数据源与写周刊解耦"。
 */
export type DigestItem = {
  id: string;           // 稳定标识：repo 用 fullName，paper 用 arxivId
  group: string;        // 板块归属，如 'Projects' / 'From the lab'
  headline: string;     // 一条素材的标题行
  url: string;
  facts: string[];      // 已整理好的要点，每个元素一行
  buildable: boolean;   // 能否作为 Weekend Build 候选（论文不可复刻 → false）
};

/**
 * 脚本用 tsx 直接运行时不会自动加载 .env（只有 Next.js 网页才会）。
 * 这里做一次轻量兜底：把项目根目录 .env 里尚未设置的 KEY=VALUE 读进 process.env。
 * 不覆盖已存在的环境变量，也不引入新依赖。
 */
function loadEnvFile(): void {
  try {
    const text = readFileSync(resolve(process.cwd(), '.env'), 'utf8');
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq < 0) continue;
      const key = line.slice(0, eq).trim();
      let value = line.slice(eq + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (key && process.env[key] === undefined) process.env[key] = value;
    }
  } catch {
    // .env 不存在时静默跳过，交给调用方报错提示。
  }
}

loadEnvFile();

const BASE_URL = (process.env.TOKENHUB_BASE_URL ?? 'https://tokenhub.tencentmaas.com/v1').replace(/\/$/, '');
const API_KEY = process.env.TOKENHUB_API_KEY ?? '';
const MODEL = process.env.TOKENHUB_MODEL ?? 'hy4-flash';

/**
 * 凭证缺失或被拒绝时抛出。调用方（run-pipeline）会捕获它并停止整条流水线，
 * 避免对每个仓库重试同一个坏 key。
 */
export class MissingCredentialsError extends Error {
  constructor(rejected = false) {
    super(
      rejected
        ? 'TokenHub 拒绝了密钥（401）。请检查 .env 里的 TOKENHUB_API_KEY 是否正确、是否已实名认证。'
        : '未找到 TokenHub 密钥。请在 .env 里设置 TOKENHUB_API_KEY（在腾讯云 TokenHub 控制台创建）。',
    );
    this.name = 'MissingCredentialsError';
  }
}

type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };

/**
 * 调用 OpenAI 兼容的 chat/completions。
 * 结构化输出用 response_format=json_object（各家兼容端点支持最广），
 * schema 要求写进 system prompt；若端点不支持 response_format 导致 400，
 * 自动重试一次不带该字段的版本，靠 prompt + 解析兜底。
 */
async function chat(messages: ChatMessage[], maxTokens: number, label: string): Promise<string> {
  if (!API_KEY) throw new MissingCredentialsError(false);

  const basePayload = {
    model: MODEL,
    messages,
    max_tokens: maxTokens,
    temperature: 0.3,
    // hy4-flash 默认"深度思考"，会把 token 耗尽在 reasoning 上导致正文为空。
    // 关掉思考，让输出直接是 JSON 正文（实测 no_think 有效）。
    reasoning_effort: 'no_think',
  };

  const send = async (withJsonMode: boolean): Promise<Response> => {
    const payload = withJsonMode
      ? { ...basePayload, response_format: { type: 'json_object' } }
      : basePayload;
    return fetch(`${BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
  };

  let res = await send(true);
  if (res.status === 401 || res.status === 403) throw new MissingCredentialsError(true);
  // 有些兼容端点不接受 response_format，降级重试一次
  if (res.status === 400) res = await send(false);

  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`模型请求失败（${label}）：HTTP ${res.status} ${detail.slice(0, 300)}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string; refusal?: string | null }; finish_reason?: string }>;
  };
  const choice = data.choices?.[0];
  if (choice?.message?.refusal) {
    throw new Error(`模型拒绝了请求（${label}）：${choice.message.refusal}`);
  }
  const text = choice?.message?.content;
  if (typeof text !== 'string' || !text.trim()) {
    throw new Error(`模型返回为空（${label}）。`);
  }
  if (choice?.finish_reason === 'length') {
    throw new Error(`模型输出达到 max_tokens 上限，结果不完整（${label}）。`);
  }
  return text;
}

/** 在 system 末尾附上"只返回符合 schema 的 JSON"的硬要求 */
function withSchema(system: string, schema: object): string {
  return `${system}\n\nReturn ONLY a single JSON object. It must strictly match this JSON Schema:\n${JSON.stringify(schema)}\nNo markdown, no commentary, no code fences.`;
}

/** 解析模型返回的 JSON，容忍偶尔出现的 ```json 代码围栏 */
function parseJsonResponse<T>(text: string, label: string): T {
  let cleaned = text.trim();
  const fence = cleaned.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fence) cleaned = fence[1].trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch (error) {
    throw new Error(`无法解析模型返回的 JSON（${label}）：${(error as Error).message}。原文：${cleaned.slice(0, 300)}`);
  }
}

/**
 * 在流水线开始抓 GitHub 之前，用最便宜的调用确认凭证可用。
 * OpenAI 兼容端点用 GET /models 验证（几乎不耗 token）。
 * 网络抖动等非 401 问题不阻断运行，交给真正请求自行处理。
 */
export async function assertCredentials(): Promise<void> {
  if (!API_KEY) throw new MissingCredentialsError(false);
  try {
    const res = await fetch(`${BASE_URL}/models`, {
      headers: { Authorization: `Bearer ${API_KEY}` },
    });
    if (res.status === 401 || res.status === 403) throw new MissingCredentialsError(true);
    if (!res.ok) {
      const message = await res.text().catch(() => '');
      console.warn(`     凭证预检未通过（HTTP ${res.status}），仍继续：${message.slice(0, 200)}`);
    }
  } catch (error) {
    if (error instanceof MissingCredentialsError) throw error;
    const message = error instanceof Error ? error.message : String(error);
    console.warn(`     无法预检凭证（网络问题？）：${message}`);
  }
}

export type Analysis = {
  summary: string;
  whyItMatters: string;
  technologies: string[];
  tags: string[];
  learn: {
    topics: string[];
    difficulty: 'Beginner' | 'Intermediate' | 'Advanced';
    learningPath: string;
  };
  clone: {
    title: string;
    description: string;
    features: string[];
    stack: string[];
    difficulty: 'Beginner' | 'Intermediate' | 'Advanced';
    timeEstimate: string;
  };
};

const DIFFICULTY = ['Beginner', 'Intermediate', 'Advanced'];

const ANALYSIS_SCHEMA = {
  type: 'object',
  properties: {
    summary: {
      type: 'string',
      description: 'Two sentences on what this project is, in plain language a student would follow.',
    },
    whyItMatters: {
      type: 'string',
      description:
        'One short paragraph on why this project is significant right now — the problem it solves or the shift it signals. Not a feature list.',
    },
    technologies: {
      type: 'array',
      items: { type: 'string' },
      description: 'Main languages, frameworks, and notable libraries. 3-6 entries.',
    },
    tags: {
      type: 'array',
      items: { type: 'string' },
      description:
        'Category tags such as AI Agent, Browser Automation, RAG, MCP, DevTools, Infrastructure. 2-4 entries.',
    },
    learn: {
      type: 'object',
      properties: {
        topics: {
          type: 'array',
          items: { type: 'string' },
          description:
            'Concepts and skills a developer needs in order to understand or rebuild this. Concepts, not features. 3-6 entries.',
        },
        difficulty: { type: 'string', enum: DIFFICULTY },
        learningPath: {
          type: 'string',
          description:
            'One short paragraph describing an effective order to learn these topics, and what to build along the way.',
        },
      },
      required: ['topics', 'difficulty', 'learningPath'],
      additionalProperties: false,
    },
    clone: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Name for the simplified weekend version.' },
        description: {
          type: 'string',
          description: 'Two sentences describing a scoped-down MVP that is genuinely achievable in a weekend.',
        },
        features: {
          type: 'array',
          items: { type: 'string' },
          description: 'Core features only — the minimum that still demonstrates the idea. 3-5 entries.',
        },
        stack: {
          type: 'array',
          items: { type: 'string' },
          description: 'Suggested tech stack for the weekend build. 3-6 entries.',
        },
        difficulty: { type: 'string', enum: DIFFICULTY },
        timeEstimate: {
          type: 'string',
          description: 'Realistic build time, e.g. "4-6 hours" or "1 weekend".',
        },
      },
      required: ['title', 'description', 'features', 'stack', 'difficulty', 'timeEstimate'],
      additionalProperties: false,
    },
  },
  required: ['summary', 'whyItMatters', 'technologies', 'tags', 'learn', 'clone'],
  additionalProperties: false,
} as const;

const SYSTEM = `You write for LearnFromGithub, which turns trending open-source projects into learning material and side-project ideas.

Your readers are CS students, engineers preparing for interviews, and developers hunting for something to build. They can already read a README. What they cannot easily do is judge why a project matters, work out which concepts underpin it, or scope a version they could actually finish.

So: explain significance, not features. Name the concepts a developer would have to learn, not the repo's own module names. Make every "clone this idea" genuinely buildable in a weekend by one person — if the real project needs a cluster, the weekend version runs on a laptop.

Be concrete and specific. Skip marketing language, and never claim a capability the README does not support.`;

function repoBrief(repo: TrendingRepo): string {
  return [
    `Repository: ${repo.fullName}`,
    `URL: ${repo.url}`,
    `Description: ${repo.description ?? '(none)'}`,
    `Primary language: ${repo.language ?? 'unknown'}`,
    `Stars: ${repo.stars} (${repo.starsGained} gained this week)`,
    '',
    'README (may be truncated):',
    repo.readme ?? '(README unavailable)',
  ].join('\n');
}

/** 模型偶尔会漏掉 schema 里的整个大字段（实测 clone 约 1/3 概率缺失），
 * 这里做最小结构校验；缺关键字段就再要一次，最多重试 2 次。 */
function analysisComplete(a: Analysis): boolean {
  return (
    !!a &&
    typeof a.summary === 'string' &&
    !!a.learn &&
    Array.isArray(a.learn.topics) &&
    !!a.clone &&
    typeof a.clone.title === 'string' &&
    Array.isArray(a.clone.features)
  );
}

/** clone 单独用精简 schema 请求——短输出实测稳定，避开长 schema 偶发漏字段的问题。 */
const CLONE_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string', description: 'Name for the simplified weekend version.' },
    description: { type: 'string', description: 'Two sentences on a weekend-achievable MVP.' },
    features: { type: 'array', items: { type: 'string' }, description: '3-5 core features.' },
    stack: { type: 'array', items: { type: 'string' }, description: '3-6 suggested technologies.' },
    difficulty: { type: 'string', enum: DIFFICULTY },
    timeEstimate: { type: 'string', description: 'e.g. "4-6 hours" or "1 weekend".' },
  },
  required: ['title', 'description', 'features', 'stack', 'difficulty', 'timeEstimate'],
  additionalProperties: false,
} as const;

async function fetchClone(repo: TrendingRepo): Promise<Analysis['clone']> {
  const text = await chat(
    [
      {
        role: 'system',
        content: withSchema(
          `${SYSTEM}\n\nYou are now ONLY designing the simplified weekend clone idea for the project the user will describe.`,
          CLONE_SCHEMA,
        ),
      },
      { role: 'user', content: repoBrief(repo) },
    ],
    2500,
    `${repo.fullName} (clone)`,
  );
  return parseJsonResponse<Analysis['clone']>(text, `${repo.fullName} (clone)`);
}

export async function analyzeRepo(repo: TrendingRepo): Promise<Analysis> {
  // 主体 schema 去掉 clone，让单次输出更短、更稳。
  const coreSchema: Record<string, unknown> = { ...ANALYSIS_SCHEMA };
  delete (coreSchema as { properties?: Record<string, unknown> }).properties?.clone;
  const required = (coreSchema as { required?: string[] }).required;
  if (Array.isArray(required)) {
    (coreSchema as { required: string[] }).required = required.filter((k) => k !== 'clone');
  }
  const messages: ChatMessage[] = [
    { role: 'system', content: withSchema(SYSTEM, coreSchema) },
    { role: 'user', content: repoBrief(repo) },
  ];
  const text = await chat(messages, 6000, repo.fullName);
  const parsed = parseJsonResponse<Omit<Analysis, 'clone'>>(text, repo.fullName);

  // clone 独立请求，拿到后合并；若主体意外带了完整 clone 就用主体的，省一次调用。
  const clone =
    (parsed as Analysis).clone && typeof (parsed as Analysis).clone?.title === 'string'
      ? (parsed as Analysis).clone
      : await fetchClone(repo);

  return { ...parsed, clone } as Analysis;
}

/** The locale-specific subset of an analysis. Tags, technologies, difficulty,
 * and stack are deliberately excluded — they are proper nouns and enum values
 * that read better untranslated. */
export type LocalizedAnalysis = {
  summary: string;
  whyItMatters: string;
  learn: { topics: string[]; learningPath: string };
  clone: { title: string; description: string; features: string[]; timeEstimate: string };
};

const LOCALIZED_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string', description: '两句话说明这个项目是什么。' },
    whyItMatters: { type: 'string', description: '一小段说明它为什么现在值得关注。不要罗列功能。' },
    learn: {
      type: 'object',
      properties: {
        topics: {
          type: 'array',
          items: { type: 'string' },
          description: '想读懂或重写这个项目需要掌握的概念与技能，3-6 条。',
        },
        learningPath: { type: 'string', description: '一小段说明按什么顺序学、边学边做什么。' },
      },
      required: ['topics', 'learningPath'],
      additionalProperties: false,
    },
    clone: {
      type: 'object',
      properties: {
        title: { type: 'string', description: '周末简化版的名字。' },
        description: { type: 'string', description: '两句话描述一个周末真能做完的最小版本。' },
        features: {
          type: 'array',
          items: { type: 'string' },
          description: '只保留核心功能，3-5 条。',
        },
        timeEstimate: { type: 'string', description: '实际耗时，例如「4-6 小时」或「一个周末」。' },
      },
      required: ['title', 'description', 'features', 'timeEstimate'],
      additionalProperties: false,
    },
  },
  required: ['summary', 'whyItMatters', 'learn', 'clone'],
  additionalProperties: false,
} as const;

/**
 * 直接用中文从 README 写内容，而不是翻译英文分析——翻译腔的句式节奏即便
 * 词汇正确也很别扭。
 */
const SYSTEM_ZH = `你在为 LearnFromGithub 写中文内容。这个产品把 GitHub 上正在流行的开源项目变成学习材料和练手项目。

读者是中文开发者：计算机专业的学生、准备面试的工程师、想找点东西做的人。他们自己会读 README。他们难做到的是判断一个项目为什么重要、看出背后有哪些值得掌握的概念、以及把它裁剪成一个自己真能做完的版本。

所以：讲清楚意义，不要罗列功能。点出开发者需要学的概念，而不是仓库自己的模块名。每个「周末复刻」都要是一个人一个周末真能做完的——如果原项目需要一个集群，那周末版就得能跑在一台笔记本上。

写作风格要求（这部分很重要）：
- 你是在用中文写作，不是在翻译。直接从 README 里的信息组织中文句子，句式、节奏、连接词都按中文的习惯来。不要出现「这使得」「值得注意的是」「总的来说」这类翻译腔。
- 技术名词保留英文，这才是中文开发者真实的写法：写「用 tool calling 驱动 agent loop」，不要写「用工具调用驱动智能体循环」。框架名、协议名、API 名、库名一律保持英文原样。
- 语气参考掘金、少数派上写得好的技术文章：专业、直接、有判断，但不端着，也不用营销词。
- 该用「你」就用「你」，不要用「我们」假装集体。
- 具体、克制。不要吹，README 里没有的能力不要写。`;

const CLONE_SCHEMA_ZH = {
  type: 'object',
  properties: {
    title: { type: 'string', description: '周末简化版的名字。' },
    description: { type: 'string', description: '两句话描述一个周末真能做完的最小版本。' },
    features: { type: 'array', items: { type: 'string' }, description: '只保留核心功能，3-5 条。' },
    timeEstimate: { type: 'string', description: '实际耗时，例如「4-6 小时」。' },
  },
  required: ['title', 'description', 'features', 'timeEstimate'],
  additionalProperties: false,
} as const;

export async function analyzeRepoZh(repo: TrendingRepo): Promise<LocalizedAnalysis> {
  const coreSchema: Record<string, unknown> = { ...LOCALIZED_SCHEMA };
  const props = (coreSchema as { properties?: Record<string, unknown> }).properties;
  if (props) delete props.clone;
  const required = (coreSchema as { required?: string[] }).required;
  if (Array.isArray(required)) {
    (coreSchema as { required: string[] }).required = required.filter((k) => k !== 'clone');
  }

  const text = await chat(
    [
      { role: 'system', content: withSchema(SYSTEM_ZH, coreSchema) },
      { role: 'user', content: repoBrief(repo) },
    ],
    6000,
    `${repo.fullName} (zh)`,
  );
  const parsed = parseJsonResponse<Omit<LocalizedAnalysis, 'clone'>>(text, `${repo.fullName} (zh)`);

  let clone: LocalizedAnalysis['clone'];
  if ((parsed as LocalizedAnalysis).clone && typeof (parsed as LocalizedAnalysis).clone?.title === 'string') {
    clone = (parsed as LocalizedAnalysis).clone;
  } else {
    const cloneText = await chat(
      [
        {
          role: 'system',
          content: withSchema(
            `${SYSTEM_ZH}\n\n现在你只需要给出「周末复刻」这一个部分。`,
            CLONE_SCHEMA_ZH,
          ),
        },
        { role: 'user', content: repoBrief(repo) },
      ],
      2500,
      `${repo.fullName} (zh-clone)`,
    );
    clone = parseJsonResponse<LocalizedAnalysis['clone']>(cloneText, `${repo.fullName} (zh-clone)`);
  }

  return { ...parsed, clone } as LocalizedAnalysis;
}

export type NewsletterDraft = {
  title: string;
  subtitle: string;
  markdown: string;
  featuredFullName: string;
};

const NEWSLETTER_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string', description: 'Issue title. Specific to this week, under 60 characters.' },
    subtitle: { type: 'string', description: 'One line setting up the issue.' },
    featuredFullName: {
      type: 'string',
      description: 'The owner/name of the repo chosen for the Weekend Build section. Must be one of the supplied repos.',
    },
    markdown: {
      type: 'string',
      description:
        'The newsletter body in Markdown. Around a five-minute read. Open with a short paragraph on the through-line of the week. Then cover the most interesting projects — for each, why it matters and what a reader can learn, in prose, not bullet dumps. End with a "Weekend Build" section pitching one project to clone, scoped to a weekend. Use ## for section headings. Do not include the title, the subtitle, or a sign-off link.',
    },
  },
  required: ['title', 'subtitle', 'featuredFullName', 'markdown'],
  additionalProperties: false,
} as const;

export async function writeNewsletter(
  repos: Array<{ repo: TrendingRepo; analysis: Analysis }>,
  week: string,
): Promise<NewsletterDraft> {
  const digest = repos
    .map(({ repo, analysis }, i) =>
      [
        `${i + 1}. ${repo.fullName} — ${repo.url}`,
        `   Stars gained this week: ${repo.starsGained}. Language: ${repo.language ?? 'unknown'}.`,
        `   Summary: ${analysis.summary}`,
        `   Why it matters: ${analysis.whyItMatters}`,
        `   Learn: ${analysis.learn.topics.join(', ')} (${analysis.learn.difficulty})`,
        `   Weekend clone: ${analysis.clone.title} — ${analysis.clone.description} (${analysis.clone.timeEstimate})`,
      ].join('\n'),
    )
    .join('\n\n');

  const newsletterSystem = `${SYSTEM}

You are now writing the weekly newsletter. It should be a pleasure to read — a knowledgeable friend telling the reader what happened in open source this week and what to do about it. Around a five-minute read.

Pick the handful of projects that are genuinely interesting and connect them into a story about where the ecosystem is moving. Do not list every repo you were given; a ranked inventory is what the reader is already avoiding by reading you. Close by pitching exactly one project as this week's Weekend Build.`;

  const text = await chat(
    [
      { role: 'system', content: withSchema(newsletterSystem, NEWSLETTER_SCHEMA) },
      {
        role: 'user',
        content: `Week of ${week}. Analyzed trending repositories:\n\n${digest}`,
      },
    ],
    16000,
    'newsletter',
  );
  return parseJsonResponse<NewsletterDraft>(text, 'newsletter');
}

// ---------------------------------------------------------------------------
// Paper analysis (arXiv)
// ---------------------------------------------------------------------------

export type PaperAnalysis = {
  summary: string;
  whyItMatters: string;
  coreIdea: string;
  concepts: string[];
  difficulty: 'Beginner' | 'Intermediate' | 'Advanced';
  readingPath: string;
  tryIt: {
    title: string;
    description: string;
    steps: string[];
    timeEstimate: string;
  };
};

const PAPER_SYSTEM = `You write for LearnFromGithub's research section. You turn fresh arXiv papers into reading material for CS students and engineers who want to understand a paper fast and decide whether it is worth their time.

Readers can open the PDF themselves. What they cannot easily do is judge, in two minutes, what problem the paper actually solves, what the core idea is in plain language, which concepts they must already know, and what they could build to verify the idea themselves.

So: explain the idea, not the experiment table. Name the real concepts behind it, not the paper's own section names. Make every "try it" a small, honest experiment a single person can run — not "reproduce the full paper". Be concrete and skeptical; never claim results beyond what the abstract states.`;

function paperBrief(paper: PaperEntry): string {
  return [
    `Title: ${paper.title}`,
    `arXiv ID: ${paper.arxivId}`,
    `Primary category: ${paper.category}`,
    `Authors: ${paper.authors.join(', ')}`,
    `Published: ${paper.published}`,
    `URL: ${paper.url}`,
    '',
    'Abstract:',
    paper.abstract,
  ].join('\n');
}

const PAPER_CORE_SCHEMA = {
  type: 'object',
  properties: {
    summary: {
      type: 'string',
      description: 'Two sentences on what problem this paper solves, in plain language.',
    },
    whyItMatters: {
      type: 'string',
      description: 'One short paragraph on why this matters now — the gap it closes or the shift it signals. Not a result dump.',
    },
    coreIdea: {
      type: 'string',
      description: 'The central method or insight, explained so a student could repeat it verbally. One short paragraph.',
    },
    concepts: {
      type: 'array',
      items: { type: 'string' },
      description: 'Concepts a reader must understand before this paper makes sense. 3-6 entries.',
    },
    difficulty: { type: 'string', enum: DIFFICULTY },
    readingPath: {
      type: 'string',
      description: 'A short paragraph: what to read or learn first, and in what order, to approach this paper.',
    },
  },
  required: ['summary', 'whyItMatters', 'coreIdea', 'concepts', 'difficulty', 'readingPath'],
  additionalProperties: false,
} as const;

const PAPER_TRY_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string', description: 'Name for a small verification experiment.' },
    description: {
      type: 'string',
      description: 'Two sentences on what this experiment checks and why it is a fair test of the core idea.',
    },
    steps: { type: 'array', items: { type: 'string' }, description: 'Concrete steps. 3-5 entries.' },
    timeEstimate: { type: 'string', description: 'Realistic time, e.g. "3-4 hours" or "1 weekend".' },
  },
  required: ['title', 'description', 'steps', 'timeEstimate'],
  additionalProperties: false,
} as const;

type PaperTryIt = PaperAnalysis['tryIt'];

const TRY_IT_MAX_ATTEMPTS = 3;
const TRY_IT_REQUIRED_FIELDS = ['title', 'description', 'steps', 'timeEstimate'] as const;

/**
 * 论文「动手验证」片段的完整性检查。模型实测会漏字段（尤其 timeEstimate），
 * 而 Paper/PaperLocale 表的这四个字段都是必填 String——漏一个，upsert 就抛错，
 * 连累同一批里后面已分析好的论文一起丢失。所以解析后先过这里，缺字段就重试。
 */
export function missingTryItFields(value: unknown): string[] {
  const tryIt = (value && typeof value === 'object' ? value : {}) as Partial<PaperTryIt>;
  const missing: string[] = [];
  if (!hasText(tryIt.title)) missing.push('title');
  if (!hasText(tryIt.description)) missing.push('description');
  if (!Array.isArray(tryIt.steps) || tryIt.steps.some((step) => typeof step !== 'string')) {
    missing.push('steps');
  }
  if (!hasText(tryIt.timeEstimate)) missing.push('timeEstimate');
  return missing;
}

/** 重试仍不完整时的安全占位：填能通过数据库必填约束的值，不让整篇论文丢掉。 */
function fallbackTryIt(value: unknown, locale: 'en' | 'zh'): PaperTryIt {
  const partial = (value && typeof value === 'object' ? value : {}) as Partial<PaperTryIt>;
  const zh = locale === 'zh';
  return {
    title: hasText(partial.title) ? partial.title : (zh ? '动手验证' : 'Try it'),
    description: hasText(partial.description) ? partial.description : '',
    steps: Array.isArray(partial.steps)
      ? partial.steps.filter((step): step is string => typeof step === 'string')
      : [],
    timeEstimate: hasText(partial.timeEstimate) ? partial.timeEstimate : (zh ? '待评估' : 'Not estimated'),
  };
}

type PaperTryItRequest = {
  label: string;
  locale: 'en' | 'zh';
  system: string;
  schema: object;
  userContent: string;
  maxTokens: number;
};

/**
 * 请求 try-it 片段：校验 → 缺字段/坏 JSON 就指明缺了什么再要一次（最多 3 次尝试）→
 * 仍不完整则用占位补齐并打 warning。网络/凭证错误照旧向上抛，调用方按原逻辑处理。
 */
async function requestPaperTryIt(req: PaperTryItRequest): Promise<PaperTryIt> {
  const retryHint =
    req.locale === 'zh'
      ? (missing: string[]) =>
          `\n\n上一次输出不完整，缺少必填字段：${missing.join('、')}。请重新输出完整 JSON，必须包含 title、description、steps、timeEstimate。`
      : (missing: string[]) =>
          `\n\nYour previous response was incomplete — missing required field(s): ${missing.join(', ')}. Return the complete JSON object including title, description, steps and timeEstimate.`;

  let partial: unknown = null;
  let missing: string[] = [...TRY_IT_REQUIRED_FIELDS];
  for (let attempt = 0; attempt < TRY_IT_MAX_ATTEMPTS; attempt++) {
    const note = attempt === 0 ? '' : retryHint(missing);
    const text = await chat(
      [
        { role: 'system', content: withSchema(req.system + note, req.schema) },
        { role: 'user', content: req.userContent },
      ],
      req.maxTokens,
      `${req.label} (try-it)`,
    );
    try {
      partial = parseJsonResponse<unknown>(text, `${req.label} (try-it)`);
      missing = missingTryItFields(partial);
    } catch {
      partial = null;
      missing = [...TRY_IT_REQUIRED_FIELDS];
    }
    if (missing.length === 0) return partial as PaperTryIt;
  }
  console.warn(
    `     ${req.label} — try-it incomplete after ${TRY_IT_MAX_ATTEMPTS} attempts (missing: ${missing.join(', ')}); saving with placeholder values`,
  );
  return fallbackTryIt(partial, req.locale);
}

export async function analyzePaper(paper: PaperEntry): Promise<PaperAnalysis> {
  const label = paper.arxivId;
  const coreText = await chat(
    [
      { role: 'system', content: withSchema(PAPER_SYSTEM, PAPER_CORE_SCHEMA) },
      { role: 'user', content: paperBrief(paper) },
    ],
    5000,
    `${label} (core)`,
  );
  const core = parseJsonResponse<Omit<PaperAnalysis, 'tryIt'>>(coreText, `${label} (core)`);

  const tryIt = await requestPaperTryIt({
    label,
    locale: 'en',
    system: `${PAPER_SYSTEM}\n\nYou are now ONLY designing the small "try it" verification experiment for the paper the user will describe.`,
    schema: PAPER_TRY_SCHEMA,
    userContent: paperBrief(paper),
    maxTokens: 2200,
  });

  return { ...core, tryIt } as PaperAnalysis;
}

// 中文版沿用与项目一致的原则：直接写中文而非翻译英文，技术名词保留英文。
export type LocalizedPaperAnalysis = {
  titleZh: string;
  summary: string;
  whyItMatters: string;
  coreIdea: string;
  concepts: string[];
  readingPath: string;
  tryIt: { title: string; description: string; steps: string[]; timeEstimate: string };
};

const PAPER_LOCALIZED_SCHEMA = {
  type: 'object',
  properties: {
    titleZh: { type: 'string', description: '把英文论文标题翻译成中文译名，保留模型/数据集等专有名词原文，简洁通顺。' },
    summary: { type: 'string', description: '两句话讲清这篇论文解决什么问题。' },
    whyItMatters: { type: 'string', description: '一小段说明它为什么值得关注，不要堆实验结果。' },
    coreIdea: { type: 'string', description: '用大白话讲清核心方法或洞见，一小段。' },
    concepts: {
      type: 'array',
      items: { type: 'string' },
      description: '读懂这篇论文前需要掌握的概念，3-6 条。',
    },
    readingPath: {
      type: 'string',
      description: '一小段：按什么顺序读或先学什么，才能读懂这篇论文。',
    },
  },
  required: ['titleZh', 'summary', 'whyItMatters', 'coreIdea', 'concepts', 'readingPath'],
  additionalProperties: false,
} as const;

const PAPER_TRY_SCHEMA_ZH = {
  type: 'object',
  properties: {
    title: { type: 'string', description: '一个小型验证实验的名字。' },
    description: { type: 'string', description: '两句话说明这个实验验证什么、为什么是对核心思想的公平检验。' },
    steps: { type: 'array', items: { type: 'string' }, description: '具体步骤，3-5 条。' },
    timeEstimate: { type: 'string', description: '实际耗时，例如「3-4 小时」。' },
  },
  required: ['title', 'description', 'steps', 'timeEstimate'],
  additionalProperties: false,
} as const;

const PAPER_SYSTEM_ZH = `你在为 LearnFromGithub 的研究板块写中文内容，把最新的 arXiv 论文变成中文开发者能快速读懂的材料。

读者是计算机专业学生和工程师：他们自己会打开 PDF，难做到的是两分钟内判断这篇论文到底解决什么问题、核心思想是什么、需要哪些前置概念、以及能做个什么小实验验证它。

写作风格要求（很重要）：
- 你是在用中文写作，不是在翻译。直接按摘要信息组织中文句子，不要出现「这使得」「值得注意的是」「总的来说」这类翻译腔。
- 技术名词保留英文：写「用 homography augmentation 做视角增强」，不要硬翻成「单应性增强」。方法名、概念名、数据集名一律保持英文原样。
- 语气参考掘金、少数派上写得好的技术文章：专业、直接、有判断，不端着，也不用营销词。
- 讲思想，不要抄实验表格；不要吹，摘要里没有的结论不要写。`;

export async function analyzePaperZh(paper: PaperEntry): Promise<LocalizedPaperAnalysis> {
  const label = `${paper.arxivId} (zh)`;
  const coreText = await chat(
    [
      { role: 'system', content: withSchema(PAPER_SYSTEM_ZH, PAPER_LOCALIZED_SCHEMA) },
      { role: 'user', content: paperBrief(paper) },
    ],
    5000,
    label,
  );
  const core = parseJsonResponse<Omit<LocalizedPaperAnalysis, 'tryIt'>>(coreText, label);

  const tryIt = await requestPaperTryIt({
    label,
    locale: 'zh',
    system: `${PAPER_SYSTEM_ZH}\n\n现在你只需要设计「动手验证」这一个部分。`,
    schema: PAPER_TRY_SCHEMA_ZH,
    userContent: paperBrief(paper),
    maxTokens: 2200,
  });

  return { ...core, tryIt } as LocalizedPaperAnalysis;
}

// ---------------------------------------------------------------------------
// Generic newsletter from unified digest items — the ONLY newsletter writer for
// multi-source issues. It knows nothing about "repo" or "paper"; it only sees
// DigestItem[]. Adding a third data source never touches this function.
// ---------------------------------------------------------------------------

const DIGEST_NEWSLETTER_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string', description: 'Issue title. Specific to this week, under 60 characters.' },
    subtitle: { type: 'string', description: 'One line setting up the issue.' },
    featuredId: {
      type: 'string',
      description:
        'The id of ONE item marked BUILDABLE, chosen for the Weekend Build section. Must be an id from the supplied material that is marked buildable.',
    },
    markdown: {
      type: 'string',
      description:
        'The newsletter body in Markdown, around a six-minute read. Group the supplied material by its GROUP label into "## <group>" sections, in the order the groups first appear. Cover only the genuinely interesting items — not a ranked inventory. Open with a short paragraph tying the groups into one story about where the field is moving. End with a "## Weekend Build" section pitching exactly one BUILDABLE item, scoped to a weekend. Do not include the title, subtitle, or a sign-off link.',
    },
  },
  required: ['title', 'subtitle', 'featuredId', 'markdown'],
  additionalProperties: false,
} as const;

/**
 * 通用周刊函数：只认识 DigestItem[]，不认识任何具体数据源。
 *
 * 板块由素材的 group 决定，Weekend Build 从 buildable 项里挑。新增数据源时
 * 只要在 lib/digest.ts 里多产出一种 DigestItem，本函数无需改动。
 * 返回 featuredId（被选中的 buildable 项 id）；调用方自行映射到数据库记录。
 */
export async function writeNewsletterFromDigest(
  items: DigestItem[],
  week: string,
): Promise<Omit<NewsletterDraft, 'featuredFullName'> & { featuredId: string }> {
  const digest = items
    .map((item, i) =>
      [
        `${i + 1}. [GROUP: ${item.group}] ${item.headline} — ${item.url}`,
        `   ID: ${item.id}. Buildable: ${item.buildable ? 'yes' : 'no'}.`,
        ...item.facts.map((fact) => `   ${fact}`),
      ].join('\n'),
    )
    .join('\n\n');

  const system = `${SYSTEM}

You are writing a weekly newsletter from a mixed batch of material grouped by a GROUP label. It should read like a knowledgeable friend, around a six-minute read. Connect the groups into one story — don't present them as unrelated lists. Pick only the genuinely interesting items. Close by pitching exactly one BUILDABLE item as this week's Weekend Build.`;

  const userContent = [
    `Week of ${week}.`,
    '',
    'MATERIAL (grouped by GROUP label; use the group names as your ## section headings):',
    digest || '(no material this week)',
  ].join('\n');

  const text = await chat(
    [
      { role: 'system', content: withSchema(system, DIGEST_NEWSLETTER_SCHEMA) },
      { role: 'user', content: userContent },
    ],
    18000,
    'digest-newsletter',
  );
  return parseJsonResponse<Omit<NewsletterDraft, 'featuredFullName'> & { featuredId: string }>(
    text,
    'digest-newsletter',
  );
}

/**
 * 兼容旧接口：把两条采集线的结果翻成统一素材，再交给通用函数。
 * 保留 featuredFullName 字段名（映射到选中的 repo id），供旧调用方使用。
 */
export async function writeCombinedNewsletter(
  repos: Array<{ repo: TrendingRepo; analysis: Analysis }>,
  papers: Array<{ paper: PaperEntry; analysis: PaperAnalysis }>,
  week: string,
): Promise<NewsletterDraft> {
  const items: DigestItem[] = [
    ...repos.map(
      ({ repo, analysis }): DigestItem => ({
        id: repo.fullName,
        group: 'Projects',
        headline: repo.fullName,
        url: repo.url,
        buildable: true,
        facts: [
          `Stars gained this week: ${repo.starsGained}. Language: ${repo.language ?? 'unknown'}.`,
          `Summary: ${analysis.summary}`,
          `Why it matters: ${analysis.whyItMatters}`,
          `Learn: ${analysis.learn.topics.join(', ')} (${analysis.learn.difficulty})`,
          `Weekend clone: ${analysis.clone.title} — ${analysis.clone.description} (${analysis.clone.timeEstimate})`,
        ],
      }),
    ),
    ...papers.map(
      ({ paper, analysis }): DigestItem => ({
        id: paper.arxivId,
        group: 'From the lab',
        headline: `${paper.title} (${paper.arxivId}, ${paper.category})`,
        url: paper.url,
        buildable: false,
        facts: [
          `Problem: ${analysis.summary}`,
          `Why it matters: ${analysis.whyItMatters}`,
          `Core idea: ${analysis.coreIdea}`,
          `Concepts to know: ${analysis.concepts.join(', ')} (${analysis.difficulty})`,
        ],
      }),
    ),
  ];

  const draft = await writeNewsletterFromDigest(items, week);
  return { ...draft, featuredFullName: draft.featuredId };
}

// ---------------------------------------------------------------------------
// Hacker News story analysis — third data source
// ---------------------------------------------------------------------------

export type StoryAnalysis = {
  summary: string;
  whyItMatters: string;
  takeaways: string[];
  discussion: string;
  tryIt: { title: string; description: string };
};

const STORY_SYSTEM = `You write for LearnFromGithub's "From Hacker News" section. You turn a front-page HN story into a two-minute brief for a CS student deciding whether it is worth their attention.

The reader can open the link and the comment thread themselves. What they cannot easily get is: what the story is actually about, why it matters right now, the two or three things worth taking away, and what the community is arguing about. So give them that — compressed, concrete, and skeptical. Do not just restate the headline. If the story has a real "try it" angle (a tool to use, a claim to test, a small project to build), say so; otherwise design a small, honest experiment that probes the story's central claim. Never invent facts beyond the supplied title and text.`;

function storyBrief(story: StoryEntry): string {
  return [
    `Title: ${story.title}`,
    `URL: ${story.url}`,
    `Discussion: ${story.hnUrl}`,
    `Author: ${story.author}`,
    `Points: ${story.points}. Comments: ${story.comments}.`,
    `Published: ${story.published}`,
    '',
    'Story text (Ask HN posts only):',
    story.storyText || '(none — link story)',
  ].join('\n');
}

const STORY_CORE_SCHEMA = {
  type: 'object',
  properties: {
    summary: {
      type: 'string',
      description: 'Two sentences on what this story is about, in plain language.',
    },
    whyItMatters: {
      type: 'string',
      description: 'One short paragraph on why this is worth attention now — the shift or question it surfaces.',
    },
    takeaways: {
      type: 'array',
      items: { type: 'string' },
      description: 'Two or three concrete things a reader should take away. 2-3 entries.',
    },
    discussion: {
      type: 'string',
      description: 'What the community is debating or divided about. One short paragraph. Be skeptical, not sensational.',
    },
  },
  required: ['summary', 'whyItMatters', 'takeaways', 'discussion'],
  additionalProperties: false,
} as const;

const STORY_TRY_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string', description: 'Name for a small, honest hands-on angle on this story.' },
    description: {
      type: 'string',
      description: 'Two sentences on what to actually do or test, and why it is a fair probe of the story\'s claim.',
    },
  },
  required: ['title', 'description'],
  additionalProperties: false,
} as const;

/** 英文分析：核心四字段一次请求，动手点拆第二次，沿用稳定性套路。 */
export async function analyzeStory(story: StoryEntry): Promise<StoryAnalysis> {
  const label = story.objectId;
  const coreText = await chat(
    [
      { role: 'system', content: withSchema(STORY_SYSTEM, STORY_CORE_SCHEMA) },
      { role: 'user', content: storyBrief(story) },
    ],
    4200,
    `${label} (core)`,
  );
  const core = parseJsonResponse<Omit<StoryAnalysis, 'tryIt'>>(coreText, `${label} (core)`);

  const tryText = await chat(
    [
      {
        role: 'system',
        content: withSchema(
          `${STORY_SYSTEM}\n\nYou are now ONLY designing the small hands-on angle for this story.`,
          STORY_TRY_SCHEMA,
        ),
      },
      { role: 'user', content: storyBrief(story) },
    ],
    1800,
    `${label} (try-it)`,
  );
  const tryIt = parseJsonResponse<StoryAnalysis['tryIt']>(tryText, `${label} (try-it)`);
  return { ...core, tryIt } as StoryAnalysis;
}

// 中文版直接写中文，不翻译英文；技术名词保留英文。
const STORY_SYSTEM_ZH = `你在为 LearnFromGithub 的「Hacker News 速读」板块写中文内容。你把一条 HN 首页讨论，压缩成两分钟的速读，帮 CS 学生判断它值不值得关注。

读者自己会点开链接和评论区。他们真正缺的是：这条讨论到底在讲什么、为什么此刻值得关注、有哪两三点值得带走、社区在争论什么。所以你要给这些——精炼、具体、带批判性，不要复述标题。如果这条讨论有真实的动手点（一个能用的工具、一个能验证的说法、一个能做的小项目）就写出来；否则设计一个诚实的小实验去探它的核心主张。不要编造标题和正文之外的信息。`;

const STORY_CORE_SCHEMA_ZH = {
  type: 'object',
  properties: {
    summary: { type: 'string', description: '两句话讲清这条讨论在说什么，用大白话。' },
    whyItMatters: { type: 'string', description: '一小段：为什么此刻值得关注，它折射出什么变化或问题。' },
    takeaways: {
      type: 'array',
      items: { type: 'string' },
      description: '两到三个值得带走的具体要点。2-3 条。',
    },
    discussion: { type: 'string', description: '社区在争论或分歧什么。一小段，保持批判而非耸动。' },
  },
  required: ['summary', 'whyItMatters', 'takeaways', 'discussion'],
  additionalProperties: false,
} as const;

const STORY_TRY_SCHEMA_ZH = {
  type: 'object',
  properties: {
    title: { type: 'string', description: '给这条讨论的一个小而诚实的动手角度起个名字。' },
    description: { type: 'string', description: '两句话讲清具体做什么、为什么它是对核心主张的公平检验。' },
  },
  required: ['title', 'description'],
  additionalProperties: false,
} as const;

/** 中文分析：直接写中文，技术名词保留英文。 */
export async function analyzeStoryZh(story: StoryEntry): Promise<StoryAnalysis> {
  const label = `${story.objectId} (zh)`;
  const coreText = await chat(
    [
      { role: 'system', content: withSchema(STORY_SYSTEM_ZH, STORY_CORE_SCHEMA_ZH) },
      { role: 'user', content: storyBrief(story) },
    ],
    4200,
    `${label} (core)`,
  );
  const core = parseJsonResponse<Omit<StoryAnalysis, 'tryIt'>>(coreText, `${label} (core)`);

  const tryText = await chat(
    [
      {
        role: 'system',
        content: withSchema(
          `${STORY_SYSTEM_ZH}\n\n你现在只需要为这条讨论设计那个动手角度。`,
          STORY_TRY_SCHEMA_ZH,
        ),
      },
      { role: 'user', content: storyBrief(story) },
    ],
    1800,
    `${label} (try-it)`,
  );
  const tryIt = parseJsonResponse<StoryAnalysis['tryIt']>(tryText, `${label} (try-it)`);
  return { ...core, tryIt } as StoryAnalysis;
}
