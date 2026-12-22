/**
 * AI 畸形输出兜底测试。
 *
 * 分析层刻意不加硬校验（模型输出本就不规整，容易误伤），因此这里的测试
 * 模拟「AI 吐出字段缺失 / 525 条 takeaways / 超长文本」后被序列化进数据库行，
 * 再验证翻译层出口能否把脏数据收敛到安全形状，不把周刊提示词撑爆。
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { storyToDigest, toDigestItems } from '../lib/digest';
import { MAX_LIST_ITEMS, MAX_TEXT_CHARS } from '../lib/validate';
import { makeRepo, makeStory } from './fixtures';

/** 模拟 AI 返回的 JSON 被序列化进 Story.takeaways 字段的过程。 */
function aiTakeawaysToRow(value: unknown) {
  return makeStory({ takeaways: JSON.stringify(value) });
}

function takeawayCount(keyTakeawaysFact: string): number {
  return keyTakeawaysFact.replace(/^Key takeaways: /, '').split('; ').filter(Boolean).length;
}

describe('AI 畸形输出 → 出口截断兜底', () => {
  it('字段缺失：空 summary / discussion / 缺失 takeaways 不导致崩溃', () => {
    const row = makeStory({
      summary: '',
      whyItMatters: '',
      discussion: '',
      takeaways: '',
    });
    const item = storyToDigest(row);

    assert.equal(item.facts.length, 5);
    assert.equal(item.facts[1], 'Summary: ');
    assert.equal(item.facts[3], 'Key takeaways: ');
    assert.equal(item.facts[4], 'Community debate: ');
    assert.equal(takeawayCount(item.facts[3]), 0);
  });

  it('takeaways 爆炸成 525 条 → 出口收敛到 8 条', () => {
    const exploded = Array.from({ length: 525 }, (_, i) => `AI takeaway #${i}`);
    const item = storyToDigest(aiTakeawaysToRow(exploded));
    const keyTakeaways = item.facts.find((f) => f.startsWith('Key takeaways: ')) ?? '';

    assert.equal(takeawayCount(keyTakeaways), MAX_LIST_ITEMS);
    assert.match(keyTakeaways, /AI takeaway #0/);
    assert.match(keyTakeaways, /AI takeaway #7/);
    assert.doesNotMatch(keyTakeaways, /AI takeaway #8/);
  });

  it('单条 AI 输出长达 10000 字 → facts 每条被 clampText 限长', () => {
    const hugeText = 'A'.repeat(10000);
    const row = makeStory({
      summary: hugeText,
      whyItMatters: hugeText,
      discussion: hugeText,
      takeaways: JSON.stringify([hugeText, hugeText]),
    });
    const item = storyToDigest(row);

    for (const fact of item.facts) {
      assert.ok(fact.length <= MAX_TEXT_CHARS + 40, `fact too long: ${fact.length}`);
    }
    const keyTakeaways = item.facts.find((f) => f.startsWith('Key takeaways: ')) ?? '';
    // 两条各 10000 字的 takeaways 拼起来远超 2000 字，clampText 会把整条 fact 截断，
    // 因此可见条数 ≤ 2，且整条 fact 不超过限长 + 前缀余量。
    assert.ok(takeawayCount(keyTakeaways) <= 2);
    assert.ok(keyTakeaways.length <= MAX_TEXT_CHARS + 40);
    assert.ok(keyTakeaways.endsWith('…'));
  });

  it('AI 返回非数组 takeaways（对象/数字/坏 JSON）→ 安全降级为空', () => {
    for (const bad of [{ a: 1 }, 42, 'not json', null, undefined]) {
      const item = storyToDigest(aiTakeawaysToRow(bad));
      assert.equal(takeawayCount(item.facts[3]), 0);
    }
  });

  it('混合批次中一条畸形 Story 不影响其他数据源进入 DigestItem[]', () => {
    const items = toDigestItems(
      [makeRepo()],
      [],
      [aiTakeawaysToRow(Array.from({ length: 525 }, (_, i) => `t${i}`))],
    );
    assert.equal(items.length, 2);
    assert.equal(items[0].id, 'Eudorayin/ai-agent-weekly');
    assert.equal(
      takeawayCount(items[1].facts.find((f) => f.startsWith('Key takeaways: ')) ?? ''),
      MAX_LIST_ITEMS,
    );
  });
});
