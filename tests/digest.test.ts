/**
 * 翻译层（lib/digest.ts）的转换测试。
 * 三类数据源各一条样本，验证 DigestItem 字段映射与出口截断。
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { paperToDigest, repoToDigest, storyToDigest, toDigestItems } from '../lib/digest';
import { MAX_LIST_ITEMS, MAX_TEXT_CHARS } from '../lib/validate';
import { makePaper, makeRepo, makeStory } from './fixtures';

describe('repoToDigest —— GitHub 仓库行 → 统一素材', () => {
  it('映射 id/group/headline/url/buildable 与 facts', () => {
    const item = repoToDigest(makeRepo());
    assert.equal(item.id, 'Eudorayin/ai-agent-weekly');
    assert.equal(item.group, 'Projects');
    assert.equal(item.headline, 'Eudorayin/ai-agent-weekly');
    assert.equal(item.url, 'https://github.com/Eudorayin/ai-agent-weekly');
    assert.equal(item.buildable, true);
    assert.equal(item.facts.length, 5);
    assert.match(item.facts[0], /Stars gained this week: 42\. Language: TypeScript\./);
    assert.match(item.facts[1], /^Summary: /);
    assert.match(item.facts[3], /Learn: node:test, Prisma, Next\.js \(Intermediate\)/);
    assert.match(item.facts[4], /^Weekend clone: Mini Digest — /);
  });

  it('language 缺失时兜底为 unknown', () => {
    const item = repoToDigest(makeRepo({ language: null }));
    assert.match(item.facts[0], /Language: unknown\./);
  });
});

describe('paperToDigest —— arXiv 论文行 → 统一素材', () => {
  it('映射 id/group/headline/url/buildable 与 facts', () => {
    const item = paperToDigest(makePaper());
    assert.equal(item.id, '2512.00001');
    assert.equal(item.group, 'From the lab');
    assert.equal(item.headline, 'Agentic Workflows for Weekly Research (2512.00001, cs.AI)');
    assert.equal(item.url, 'https://arxiv.org/abs/2512.00001');
    assert.equal(item.buildable, false);
    assert.equal(item.facts.length, 4);
    assert.match(item.facts[0], /^Problem: /);
    assert.match(item.facts[3], /Concepts to know: tool use, evaluation, planning \(Intermediate\)/);
  });
});

describe('storyToDigest —— HN 故事行 → 统一素材', () => {
  it('映射 id/group/headline/url/buildable 与 facts', () => {
    const item = storyToDigest(makeStory());
    assert.equal(item.id, '41234567');
    assert.equal(item.group, 'From Hacker News');
    assert.equal(item.headline, 'Show HN: A tiny local agent runtime');
    assert.equal(item.url, 'https://example.com/tiny-agent');
    assert.equal(item.buildable, false);
    assert.equal(item.facts.length, 5);
    assert.match(item.facts[0], /HN discussion: 321 points, 88 comments \(by someone\)\./);
    assert.equal(
      item.facts[3],
      'Key takeaways: small is fast; local first; inspect every step',
    );
  });
});

describe('toDigestItems —— 多源汇总与出口兜底', () => {
  it('三类数据源各一条，按 repo → paper → story 顺序汇总', () => {
    const repo = makeRepo();
    const paper = makePaper();
    const story = makeStory();
    const items = toDigestItems([repo], [paper], [story]);

    assert.deepEqual(
      items.map((i) => [i.id, i.group, i.buildable]),
      [
        ['Eudorayin/ai-agent-weekly', 'Projects', true],
        ['2512.00001', 'From the lab', false],
        ['41234567', 'From Hacker News', false],
      ],
    );
  });

  it('stories 参数可省略，保持向后兼容', () => {
    assert.equal(toDigestItems([makeRepo()], [makePaper()]).length, 2);
  });

  it('出口兜底：超长 headline 与 facts 被限长，takeaways 被截到 8 条', () => {
    const takeaways = JSON.stringify(Array.from({ length: 525 }, (_, i) => `point ${i}`));
    const story = makeStory({
      title: 'T'.repeat(MAX_TEXT_CHARS + 300),
      takeaways,
      summary: 'S'.repeat(MAX_TEXT_CHARS + 100),
    });
    const item = storyToDigest(story);

    assert.equal(item.headline.length, MAX_TEXT_CHARS + 1);
    assert.ok(item.facts.every((f) => f.length <= MAX_TEXT_CHARS + 40));

    const keyTakeaways = item.facts.find((f) => f.startsWith('Key takeaways: ')) ?? '';
    const count = keyTakeaways.replace(/^Key takeaways: /, '').split('; ').filter(Boolean).length;
    assert.equal(count, MAX_LIST_ITEMS);
  });

  it('出口兜底：坏 JSON 数组字段不会让翻译崩溃', () => {
    const story = makeStory({ takeaways: 'not json' });
    const item = storyToDigest(story);
    assert.ok(item.facts.includes('Key takeaways: '));
  });
});
