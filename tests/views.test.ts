/**
 * NEW 标记与视图层回退测试。
 *
 * NEW 标记的计算在 lib/page-bodies.tsx（「历史任一Earlier week 是否出现过」），
 * 计算结果通过 toRepoView / toPaperView / toStoryView 的 isNew 参数透传给卡片。
 * 这里验证三类视图都如实保留 isNew，且语言版本缺失时回退到英文。
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { toPaperView, toRepoView, toStoryView } from '../lib/db';
import { makePaper, makeRepo, makeStory } from './fixtures';

describe('NEW 标记透传', () => {
  it('toRepoView 保留 isNew 并解析 JSON 列表字段', () => {
    const repo = makeRepo();
    const fresh = toRepoView(repo, 'en', true);
    const returning = toRepoView(repo, 'en', false);

    assert.equal(fresh.isNew, true);
    assert.equal(returning.isNew, false);
    assert.deepEqual(fresh.learnTopics, ['node:test', 'Prisma', 'Next.js']);
    assert.deepEqual(fresh.technologies, ['Next.js', 'Prisma']);
  });

  it('toPaperView 保留 isNew', () => {
    assert.equal(toPaperView(makePaper(), 'en', true).isNew, true);
    assert.equal(toPaperView(makePaper(), 'en', false).isNew, false);
  });

  it('toStoryView 保留 isNew 并解析 takeaways', () => {
    const view = toStoryView(makeStory(), 'en', true);
    assert.equal(view.isNew, true);
    assert.deepEqual(view.takeaways, ['small is fast', 'local first', 'inspect every step']);
  });
});

describe('语言版本缺失回退', () => {
  it('repo 无 zh 版本时回退英文并标记 fellBackToEnglish', () => {
    const view = toRepoView(makeRepo(), 'zh', true);
    assert.equal(view.fellBackToEnglish, true);
    assert.equal(view.summary, 'A bilingual weekly digest generated from three sources.');
    assert.equal(view.isNew, true);
  });

  it('repo 有 zh 版本时优先使用本地化内容', () => {
    const repo = makeRepo({
      locales: [
        {
          locale: 'zh',
          summary: '中文摘要',
          whyItMatters: '中文意义',
          learningPath: '中文路径',
          cloneTitle: '中文复刻',
          cloneDescription: '中文描述',
          cloneTimeEstimate: '两小时',
          learnTopics: '["单元测试","Prisma"]',
        },
      ],
    } as never);
    const view = toRepoView(repo, 'zh', false);

    assert.equal(view.fellBackToEnglish, false);
    assert.equal(view.summary, '中文摘要');
    assert.deepEqual(view.learnTopics, ['单元测试', 'Prisma']);
    assert.equal(view.isNew, false);
  });
});
