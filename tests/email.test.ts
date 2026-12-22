import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { collectRecipients } from '../lib/email';

describe('collectRecipients — 订阅名单持久化', () => {
  it('合并数据库订阅者与 SUBSCRIBERS 变量', () => {
    assert.deepEqual(collectRecipients(['db@example.com'], 'var@example.com'), [
      'db@example.com',
      'var@example.com',
    ]);
  });

  it('按邮箱去重且不区分大小写，保留首次出现的位置', () => {
    assert.deepEqual(
      collectRecipients(
        ['First@Example.com', 'db@example.com'],
        'first@example.com, OTHER@example.com',
      ),
      ['first@example.com', 'db@example.com', 'other@example.com'],
    );
  });

  it('忽略空项、空白与非法地址', () => {
    assert.deepEqual(
      collectRecipients(['', '  ', 'not-an-email'], ' ,good@example.com, bad@ '),
      ['good@example.com'],
    );
  });

  it('变量未设置或为空时只返回数据库订阅者', () => {
    assert.deepEqual(collectRecipients(['db@example.com'], undefined), ['db@example.com']);
    assert.deepEqual(collectRecipients(['db@example.com'], '   '), ['db@example.com']);
  });

  it('两边都为空时返回空数组', () => {
    assert.deepEqual(collectRecipients([], undefined), []);
  });
});
