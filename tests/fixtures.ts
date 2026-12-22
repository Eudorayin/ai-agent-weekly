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

/**
 * 三源采集的离线原始响应样本 —— 不联网即可真跑 lib/github.ts、
 * lib/arxiv.ts、lib/hackernews.ts 的解析逻辑。结构按各站点实际返回的
 * 最小必要子集构造；站点改版时这些样本就是回归对照。
 */
export const TRENDING_HTML = `<!doctype html><html><body>
<article class="Box-row">
  <h2 class="h3 lh-condensed"><a href="/octocat/agent-kit" data-hydro-click="{}">octocat / agent-kit</a></h2>
  <p class="col-9 color-fg-muted my-1 pr-4">A tiny &amp; fast &lt;agent&gt; toolkit &quot;for&quot; daily work</p>
  <span class="d-inline-block float-sm-right">1,234 stars this week</span>
</article>
<article class="Box-row">
  <h2 class="h3 lh-condensed"><a href="/acme/flow-engine/">acme / flow-engine</a></h2>
  <p class="col-9 color-fg-muted my-1 pr-4">Durable workflows</p>
  <span class="d-inline-block float-sm-right">98 stars today</span>
</article>
<article class="Box-row">
  <h2 class="h3 lh-condensed"><a href="/octocat/agent-kit">duplicate entry</a></h2>
  <span>12 stars this week</span>
</article>
</body></html>`;

export const ARXIV_ATOM = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:arxiv="http://arxiv.org/schemas/atom">
  <entry>
    <id>http://arxiv.org/abs/2612.00001v1</id>
    <published>2026-12-20T10:00:00Z</published>
    <title>Agentic &amp; Reliable Workflows</title>
    <summary>We study &lt;tool use&gt; in long-running agents.</summary>
    <author><name>Ada Lovelace</name></author>
    <author><name>Alan Turing</name></author>
    <link href="http://arxiv.org/pdf/2612.00001v1" rel="alternate" type="application/pdf"/>
    <arxiv:primary_category term="cs.RO"/>
    <category term="cs.AI"/>
  </entry>
  <entry>
    <id>http://arxiv.org/abs/2612.00002v2</id>
    <published>2026-12-21T08:00:00Z</published>
    <title>   </title>
    <summary>Blank title must be dropped by the entry gate.</summary>
  </entry>
</feed>`;

export const HN_ALGOLIA_JSON = JSON.stringify({
  hits: [
    {
      objectID: '41234567',
      title: 'Show HN: A tiny local agent runtime',
      url: 'https://example.com/tiny-agent',
      author: 'someone',
      points: 321,
      num_comments: 88,
      created_at: '2026-12-20T12:00:00Z',
      story_text: '<p>Local first &amp; fast</p>',
    },
    {
      objectID: '41234568',
      title: 'Ask HN: How do you monitor scheduled jobs?',
      url: null,
      author: 'opsdev',
      points: 45,
      num_comments: null,
      created_at: '2026-12-20T13:00:00Z',
      story_text: null,
    },
    {
      objectID: '41234569',
      title: 'Blocked scheme should fall back',
      url: 'javascript:alert(1)',
      author: null,
      points: null,
      created_at: '2026-12-20T14:00:00Z',
    },
    { objectID: '41234570', title: '   ' },
  ],
});

export const EMAIL_ISSUE = {
  title: 'AI Agent Weekly — 2026-W51',
  subtitle: 'Three sources, one reliable digest',
  weekOf: '2026-12-21',
  markdown: '## Highlights\n\n- **Fast** local agent\n\n[Link](https://example.com)',
};
