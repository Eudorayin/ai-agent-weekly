/**
 * 共享校验层（lib/validate.ts）的边界行为测试。
 * 这层是「入口抓垃圾 + 出口防垃圾」的唯一规则来源，阈值一漂移，全链路都会受影响。
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  clampList,
  clampText,
  hasText,
  MAX_LIST_ITEMS,
  MAX_TEXT_CHARS,
  safeNumber,
  safeUrl,
} from '../lib/validate';

const FALLBACK = 'https://news.ycombinator.com/item?id=1';

describe('validate.ts 阈值常量', () => {
  it('单一真相源保持 8 条 / 2000 字', () => {
    assert.equal(MAX_LIST_ITEMS, 8);
    assert.equal(MAX_TEXT_CHARS, 2000);
  });
});

describe('hasText —— 空标题拦截', () => {
  it('拒绝空串、纯空白、null 与 undefined', () => {
    assert.equal(hasText(''), false);
    assert.equal(hasText('   \t\n '), false);
    assert.equal(hasText(null), false);
    assert.equal(hasText(undefined), false);
  });

  it('接受去空白后非空的字符串', () => {
    assert.equal(hasText(' ok '), true);
    assert.equal(hasText('a'), true);
  });
});

describe('safeNumber —— 非数值 points 归零', () => {
  it('非数字、NaN、Infinity、负数一律归 0', () => {
    for (const bad of ['abc', NaN, Infinity, -Infinity, -5, '-1', null, undefined, {}, []]) {
      assert.equal(safeNumber(bad), 0, `expected 0 for ${String(bad)}`);
    }
  });

  it('合法非负数值与数字字符串正常透传', () => {
    assert.equal(safeNumber(0), 0);
    assert.equal(safeNumber(42), 42);
    assert.equal(safeNumber('42'), 42);
    assert.equal(safeNumber('3.5'), 3.5);
  });
});

describe('safeUrl —— 非法 URL 兜底', () => {
  it('只放行 http(s) 协议', () => {
    assert.equal(safeUrl('https://a.com/x', FALLBACK), 'https://a.com/x');
    assert.equal(safeUrl('http://a.com/x', FALLBACK), 'http://a.com/x');
  });

  it('拒绝 javascript:/data:/相对路径/空值并退回 fallback', () => {
    for (const bad of ['javascript:alert(1)', 'data:text/html,<script>', 'ftp://a.com', '/local/path', 'not a url', '', '   ', null, undefined]) {
      assert.equal(safeUrl(bad, FALLBACK), FALLBACK, `expected fallback for ${String(bad)}`);
    }
  });
});

describe('clampList —— 数组出口截断', () => {
  it('把 525 条 takeaways 截到 8 条', () => {
    const huge = JSON.stringify(Array.from({ length: 525 }, (_, i) => `takeaway ${i}`));
    const result = clampList(huge);
    assert.equal(result.length, MAX_LIST_ITEMS);
    assert.equal(result[0], 'takeaway 0');
    assert.equal(result[7], 'takeaway 7');
  });

  it('保留顺序并过滤空串、纯空白与非字符串项', () => {
    const raw = JSON.stringify(['first', '', '   ', 42, null, { a: 1 }, 'second']);
    assert.deepEqual(clampList(raw), ['first', 'second']);
  });

  it('坏 JSON / 非数组 / 空值返回空数组', () => {
    assert.deepEqual(clampList(null), []);
    assert.deepEqual(clampList(''), []);
    assert.deepEqual(clampList('not json'), []);
    assert.deepEqual(clampList('{}'), []);
    assert.deepEqual(clampList('"a string"'), []);
  });

  it('支持自定义 max 上限', () => {
    assert.equal(clampList(JSON.stringify(['a', 'b', 'c']), 2).length, 2);
  });
});

describe('clampText —— 单条文本 2000 字限长', () => {
  it('不超过上限时原样返回', () => {
    assert.equal(clampText('hello'), 'hello');
    assert.equal(clampText('x'.repeat(MAX_TEXT_CHARS)).length, MAX_TEXT_CHARS);
  });

  it('超长时截断并附加省略号，总长 max + 1', () => {
    const overlong = 'x'.repeat(MAX_TEXT_CHARS + 500);
    const result = clampText(overlong);
    assert.equal(result.length, MAX_TEXT_CHARS + 1);
    assert.ok(result.endsWith('…'));
    assert.equal(result.slice(0, MAX_TEXT_CHARS), 'x'.repeat(MAX_TEXT_CHARS));
  });

  it('空值/纯空白返回空串', () => {
    assert.equal(clampText(null), '');
    assert.equal(clampText(undefined), '');
    assert.equal(clampText('   '), '');
  });
});
