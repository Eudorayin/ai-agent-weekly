/**
 * 测试样本工厂 —— 只构造内存对象，不连数据库、不调 AI。
 * 用 as unknown as T 断言，避免测试依赖 Prisma Client 的生成类型细节。
 */
import type { Repo, Paper, Story } from '@prisma/client';

export function makeRepo(overrides: Partial<Repo> = {}): Repo {
  return {
    id: 'repo-1',
    fullName: 'Eudorayin/ai-agent-weekly',
    owner: 'Eudorayin',
    name: 'ai-agent-weekly',
    url: 'https://github.com/Eudorayin/ai-agent-weekly',
    weekOf: '2026-12-21',
    description: 'AI Agent Weekly pipeline',
    language: 'TypeScript',
    stars: 120,
    starsGained: 42,
    forks: 7,
    summary: 'A bilingual weekly digest generated from three sources.',
    whyItMatters: 'Shows how to wire a small data pipeline end to end.',
    technologies: '["Next.js","Prisma"]',
    tags: '["ai","agent"]',
    learnTopics: '["node:test","Prisma","Next.js"]',
    difficulty: 'Intermediate',
    learningPath: 'Start with validate.ts, then digest.ts.',
    cloneTitle: 'Mini Digest',
    cloneDescription: 'Fetch one source and summarize it.',
    cloneFeatures: '["fetch","summarize"]',
    cloneStack: 'TypeScript + SQLite',
    cloneDifficulty: 'Easy',
    cloneTimeEstimate: '2 hours',
    rank: 1,
    createdAt: new Date('2026-12-21T00:00:00Z'),
    ...overrides,
  } as unknown as Repo;
}

export function makePaper(overrides: Partial<Paper> = {}): Paper {
  return {
    id: 'paper-1',
    arxivId: '2512.00001',
    title: 'Agentic Workflows for Weekly Research',
    authors: '["Ada Lovelace","Alan Turing"]',
    url: 'https://arxiv.org/abs/2512.00001',
    pdfUrl: 'https://arxiv.org/pdf/2512.00001',
    category: 'cs.AI',
    published: '2026-12-20',
    weekOf: '2026-12-21',
    summary: 'A study of multi-step research agents.',
    whyItMatters: 'Demonstrates reliable tool use over long runs.',
    coreIdea: 'Decompose research into verifiable steps.',
    concepts: '["tool use","evaluation","planning"]',
    difficulty: 'Intermediate',
    readingPath: 'Read the intro, then section 3.',
    tryTitle: 'Reproduce the eval harness',
    tryDescription: 'Run three prompts and compare outputs.',
    trySteps: '["pick prompts","score outputs"]',
    tryTimeEstimate: '1 hour',
    rank: 1,
    createdAt: new Date('2026-12-21T00:00:00Z'),
    ...overrides,
  } as unknown as Paper;
}

export function makeStory(overrides: Partial<Story> = {}): Story {
  return {
    id: 'story-1',
    objectId: '41234567',
    title: 'Show HN: A tiny local agent runtime',
    url: 'https://example.com/tiny-agent',
    hnUrl: 'https://news.ycombinator.com/item?id=41234567',
    author: 'someone',
    points: 321,
    comments: 88,
    published: '2026-12-20',
    weekOf: '2026-12-21',
    summary: 'A small runtime for running tool-using agents locally.',
    whyItMatters: 'Keeps the feedback loop fast and private.',
    takeaways: '["small is fast","local first","inspect every step"]',
    discussion: 'Whether local models are good enough for tool calling.',
    tryTitle: 'Run one tool-call loop',
    tryDescription: 'Wire a single tool and time the round trip.',
    rank: 1,
    createdAt: new Date('2026-12-21T00:00:00Z'),
    ...overrides,
  } as unknown as Story;
}
