/**
 * B6 离线 fixture 测试 —— 用 tests/fixtures.ts 里的原始响应样本真跑三源解析，
 * 并覆盖 report-alert.ts 的 job 结果判定与邮件模板渲染。全程不联网、不连库、不调 AI。
 */
import { describe, it, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchTrending } from '../lib/github';
import { fetchPapers } from '../lib/arxiv';
import { fetchStories } from '../lib/hackernews';
import { buildEmailHtml } from '../lib/email';
import { ARXIV_ATOM, EMAIL_ISSUE, HN_ALGOLIA_JSON, TRENDING_HTML } from './fixtures';

function stubFetch(t: TestContext, body: string, status = 200): string[] {
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', (async (input: string | URL | Request) => {
    calls.push(String(input));
    return new Response(body, { status });
  }) as unknown as typeof fetch);
  return calls;
}

const ROOT = fileURLToPath(new URL('..', import.meta.url));

function runReporter(jobResults?: string) {
  const env: NodeJS.ProcessEnv = { ...process.env };
  // 清空所有真实告警通道与指标输入，保证离线且不误发。
  for (const key of [
    'ALERT_WEBHOOK_URL',
    'ALERT_EMAIL_TO',
    'RESEND_API_KEY',
    'PIPELINE_METRICS_FILE',
    'PIPELINE_JOB_RESULTS',
    'GITHUB_STEP_SUMMARY',
  ]) {
    delete env[key];
  }
  if (jobResults !== undefined) env.PIPELINE_JOB_RESULTS = jobResults;
  return spawnSync(join(ROOT, 'node_modules', '.bin', 'tsx'), ['scripts/report-alert.ts'], {
    cwd: ROOT,
    env,
    encoding: 'utf8',
    shell: true,
    timeout: 30_000,
  });
}

describe('离线 fixture：三源采集响应解析', () => {
  it('GitHub trending HTML 解析出仓库、描述与周增星，并去重', async (t) => {
    const calls = stubFetch(t, TRENDING_HTML);
    const repos = await fetchTrending(10);
    assert.match(calls[0], /github\.com\/trending\?since=weekly/);
    assert.equal(repos.length, 2, 'duplicate repo must be dropped');
    assert.deepEqual(
      {
        fullName: repos[0].fullName,
        owner: repos[0].owner,
        name: repos[0].name,
        url: repos[0].url,
        description: repos[0].description,
        starsGained: repos[0].starsGained,
      },
      {
        fullName: 'octocat/agent-kit',
        owner: 'octocat',
        name: 'agent-kit',
        url: 'https://github.com/octocat/agent-kit',
        description: 'A tiny & fast <agent> toolkit "for" daily work',
        starsGained: 1234,
      },
    );
    assert.equal(repos[1].fullName, 'acme/flow-engine');
    assert.equal(repos[1].starsGained, 98);
  });

  it('GitHub trending 页面改版导致 0 条时抛错，不静默返回空列表', async (t) => {
    stubFetch(t, '<html><body>page redesigned</body></html>');
    await assert.rejects(() => fetchTrending(), /Parsed 0 repos/);
  });

  it('arXiv Atom 解析出 ID/标题/摘要/作者/PDF/分类并丢弃空标题', async (t) => {
    const calls = stubFetch(t, ARXIV_ATOM);
    const papers = await fetchPapers(10, 'cs.RO');
    assert.match(calls[0], /export\.arxiv\.org\/api\/query/);
    assert.equal(papers.length, 1, 'blank title entry must be dropped');
    assert.equal(papers[0].arxivId, '2612.00001v1');
    assert.equal(papers[0].title, 'Agentic & Reliable Workflows');
    assert.equal(papers[0].abstract, 'We study <tool use> in long-running agents.');
    assert.deepEqual(papers[0].authors, ['Ada Lovelace', 'Alan Turing']);
    assert.equal(papers[0].url, 'https://arxiv.org/abs/2612.00001v1');
    assert.equal(papers[0].pdfUrl, 'https://arxiv.org/pdf/2612.00001v1');
    assert.equal(papers[0].category, 'cs.RO');
    assert.equal(papers[0].published, '2026-12-20T10:00:00Z');
  });

  it('arXiv 空 feed 抛错，不把改版误判成"本周无论文"', async (t) => {
    stubFetch(t, '<feed></feed>');
    await assert.rejects(() => fetchPapers(), /Parsed 0 papers/);
  });

  it('HN Algolia JSON 解析并清洗 HTML，非法或空 URL 回退讨论页', async (t) => {
    const calls = stubFetch(t, HN_ALGOLIA_JSON);
    const stories = await fetchStories(10);
    assert.match(calls[0], /hn\.algolia\.com\/api\/v1\/search/);
    assert.equal(stories.length, 3, 'blank title entry must be dropped');
    assert.equal(stories[0].objectId, '41234567');
    assert.equal(stories[0].url, 'https://example.com/tiny-agent');
    assert.equal(stories[0].hnUrl, 'https://news.ycombinator.com/item?id=41234567');
    assert.equal(stories[0].points, 321);
    assert.equal(stories[0].comments, 88);
    // 实现只剥离 HTML 标签、不解码实体，保留 &amp; 原样。
    assert.equal(stories[0].storyText, 'Local first &amp; fast');
    assert.equal(stories[1].url, stories[1].hnUrl, 'Ask HN null url falls back to discussion');
    assert.equal(stories[1].comments, 0);
    assert.equal(stories[1].author, 'opsdev');
    assert.equal(stories[2].url, stories[2].hnUrl, 'unsafe scheme falls back to discussion');
    assert.equal(stories[2].author, 'unknown');
  });

  it('HN 无可解析故事时抛错', async (t) => {
    stubFetch(t, JSON.stringify({ hits: [] }));
    await assert.rejects(() => fetchStories(), /no parseable stories/);
  });
});

describe('离线 fixture：report-alert.ts job 结果判定', () => {
  // CI 传入格式为 needs.<job>.result 的逗号列表，如 "failure,success"。
  it('所有 job 成功且无异常时不发告警', () => {
    const res = runReporter('success,success');
    assert.equal(res.status, 0);
    assert.match(res.stdout, /no alert sent/);
    assert.ok(!res.stdout.includes('::error::'));
  });

  it('任一 job failure 时标红告警通道故障，且 exit 0 不掩盖主结论', () => {
    const res = runReporter('failure,success');
    assert.equal(res.status, 0);
    assert.match(res.stdout, /WORKFLOW_FAILURE/);
    assert.match(res.stdout, /::error::\[alert\] Alert channel failed:/);
  });

  it('任一 job cancelled 时同样告警', () => {
    const res = runReporter('success,cancelled');
    assert.equal(res.status, 0);
    assert.match(res.stdout, /pipeline job ended with cancelled/);
    assert.match(res.stdout, /::error::/);
  });
});

describe('离线 fixture：邮件模板渲染', () => {
  it('buildEmailHtml 渲染标题、周次、正文 Markdown 与站点链接', () => {
    const html = buildEmailHtml(EMAIL_ISSUE);
    assert.match(html, /<!doctype html>/);
    assert.match(html, /AI Agent Weekly — 2026-W51/);
    assert.match(html, /Dec 21 – Dec 27, 2026/);
    assert.match(html, /Three sources, one reliable digest/);
    assert.match(html, /<strong>Fast<\/strong>/);
    assert.match(html, /<a href="https:\/\/example\.com">Link<\/a>/);
    assert.match(html, /href="http:\/\/localhost:3000"/);
  });
});
