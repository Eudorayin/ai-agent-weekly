/**
 * 论文 tryIt 片段恢复测试 —— 复现 run 51217836916 的故障：模型返回缺
 * timeEstimate 的 try-it JSON，原实现不做校验直接交给 Prisma 必填列，
 * 一篇失败还掐断整批保存（10 篇只存 2 篇）。
 *
 * 这里用 mock fetch 离线验证「缺字段/坏 JSON → 重试 → 占位兜底」，
 * 并验证批量保存逐条隔离：单条失败不拖垮整批，最后汇总抛错不静默。
 */
import { before, describe, it, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import type {
  analyzePaper as AnalyzePaper,
  analyzePaperZh as AnalyzePaperZh,
  missingTryItFields as MissingTryItFields,
} from '../lib/ai';
import type { saveEachOrThrow as SaveEachOrThrow } from '../lib/collect';

let analyzePaper: typeof AnalyzePaper;
let analyzePaperZh: typeof AnalyzePaperZh;
let missingTryItFields: typeof MissingTryItFields;
let saveEachOrThrow: typeof SaveEachOrThrow;

// lib/ai.ts 在模块加载时读取 TOKENHUB_API_KEY，所以先设好环境变量再动态导入。
before(async () => {
  process.env.TOKENHUB_API_KEY = 'test-key';
  process.env.DATABASE_URL ??= 'file:./test-placeholder.db';
  const ai = await import('../lib/ai');
  const collect = await import('../lib/collect');
  analyzePaper = ai.analyzePaper;
  analyzePaperZh = ai.analyzePaperZh;
  missingTryItFields = ai.missingTryItFields;
  saveEachOrThrow = collect.saveEachOrThrow;
});

const PAPER = {
  arxivId: '2612.00001v1',
  title: 'Agentic Reliability',
  abstract: 'We study long-running agents.',
  authors: ['A. Researcher'],
  url: 'https://arxiv.org/abs/2612.00001v1',
  pdfUrl: 'https://arxiv.org/pdf/2612.00001v1',
  category: 'cs.RO',
  published: '2026-12-20T00:00:00Z',
};

const CORE_EN = JSON.stringify({
  summary: 'Two sentences.',
  whyItMatters: 'Because.',
  coreIdea: 'Idea.',
  concepts: ['concept'],
  difficulty: 'Intermediate',
  readingPath: 'Read this first.',
});

const CORE_ZH = JSON.stringify({
  titleZh: '智能体可靠性',
  summary: '两句话。',
  whyItMatters: '因为。',
  coreIdea: '核心方法。',
  concepts: ['概念'],
  readingPath: '先读这个。',
});

const COMPLETE_TRY = JSON.stringify({
  title: 'Run a small experiment',
  description: 'Checks the core claim.',
  steps: ['step 1', 'step 2'],
  timeEstimate: '3-4 hours',
});

/** 复现故障输出：title/description/steps 都有，唯独漏了 timeEstimate。 */
const MISSING_TIME_TRY = JSON.stringify({
  title: 'Run it',
  description: 'Check it',
  steps: ['a'],
});

type ChatCall = { url: string; body: string };

/** 按调用顺序返回预设回复；回复用完后重复最后一条。 */
function mockChat(t: TestContext, replies: string[]): ChatCall[] {
  const calls: ChatCall[] = [];
  t.mock.method(
    globalThis,
    'fetch',
    (async (input: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(input), body: String(init?.body ?? '') });
      const reply = replies[Math.min(calls.length - 1, replies.length - 1)];
      return new Response(
        JSON.stringify({ choices: [{ message: { content: reply }, finish_reason: 'stop' }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as unknown as typeof fetch,
  );
  return calls;
}

describe('论文 tryIt：缺字段校验（missingTryItFields）', () => {
  it('完整输出返回空缺失列表', () => {
    assert.deepEqual(
      missingTryItFields({
        title: 't',
        description: 'd',
        steps: ['s'],
        timeEstimate: '1h',
      }),
      [],
    );
  });

  it('漏 timeEstimate 精确报出该字段', () => {
    assert.deepEqual(missingTryItFields({ title: 't', description: 'd', steps: ['s'] }), [
      'timeEstimate',
    ]);
  });

  it('空字符串 / 非数组 steps / 非对象 都判为不完整', () => {
    assert.deepEqual(
      missingTryItFields({ title: 't', description: ' ', steps: 'nope', timeEstimate: '' }),
      ['description', 'steps', 'timeEstimate'],
    );
    assert.deepEqual(missingTryItFields(null), ['title', 'description', 'steps', 'timeEstimate']);
  });
});

describe('论文 tryIt：缺字段重试与占位兜底', () => {
  it('第一次漏 timeEstimate → 带着缺失字段提示重试一次并拿到完整结果', async (t) => {
    const calls = mockChat(t, [CORE_EN, MISSING_TIME_TRY, COMPLETE_TRY]);
    const analysis = await analyzePaper(PAPER);

    assert.equal(calls.length, 3, 'core + 首次 try-it + 1 次重试');
    assert.match(calls[1].body, /ONLY designing the small .*try it.* verification experiment/);
    assert.ok(
      !calls[1].body.includes('previous response was incomplete'),
      '首次请求不应带重试提示',
    );
    assert.match(calls[2].body, /missing required field\(s\): timeEstimate/);
    assert.deepEqual(analysis.tryIt, JSON.parse(COMPLETE_TRY));
  });

  it('三次都漏 timeEstimate → 保留已有字段，timeEstimate 用占位，不抛错', async (t) => {
    const calls = mockChat(t, [CORE_EN, MISSING_TIME_TRY]);
    const analysis = await analyzePaper(PAPER);

    assert.equal(calls.length, 4, 'core + 最多 3 次 try-it 尝试');
    assert.equal(analysis.tryIt.title, 'Run it');
    assert.equal(analysis.tryIt.description, 'Check it');
    assert.deepEqual(analysis.tryIt.steps, ['a']);
    assert.equal(analysis.tryIt.timeEstimate, 'Not estimated');
  });

  it('try-it 连续返回坏 JSON → 重试耗尽后用完整占位，仍能满足数据库必填', async (t) => {
    const calls = mockChat(t, [CORE_EN, 'not json at all']);
    const analysis = await analyzePaper(PAPER);

    assert.equal(calls.length, 4);
    assert.deepEqual(analysis.tryIt, {
      title: 'Try it',
      description: '',
      steps: [],
      timeEstimate: 'Not estimated',
    });
  });

  it('中文版 try-it 走同一套重试与中文占位', async (t) => {
    const missing = JSON.stringify({ title: '动手', description: '验证', steps: ['a'] });
    const calls = mockChat(t, [CORE_ZH, missing]);
    const zh = await analyzePaperZh(PAPER);

    assert.equal(calls.length, 4);
    assert.match(calls[2].body, /缺少必填字段：timeEstimate/);
    assert.equal(zh.tryIt.title, '动手');
    assert.equal(zh.tryIt.timeEstimate, '待评估');
  });
});

describe('批量保存隔离（saveEachOrThrow）', () => {
  it('单条失败不拖垮整批：其余照存，最后汇总抛错不静默', async () => {
    const saved: string[] = [];
    await assert.rejects(
      () =>
        saveEachOrThrow(['p1', 'p2', 'p3'], (id) => id, 'papers', async (item) => {
          if (item === 'p2') throw new Error('Argument `tryTimeEstimate` is missing');
          saved.push(item);
        }),
      /1\/3 papers failed to save.*p2: Argument `tryTimeEstimate` is missing/,
    );
    assert.deepEqual(saved, ['p1', 'p3'], '第 1、3 条必须仍然保存成功');
  });

  it('全部成功时不抛错，且按原始顺序传入下标', async () => {
    const saved: Array<[string, number]> = [];
    await saveEachOrThrow(['x', 'y'], (id) => id, 'repos', async (item, index) => {
      saved.push([item, index]);
    });
    assert.deepEqual(saved, [
      ['x', 0],
      ['y', 1],
    ]);
  });
});
