/**
 * 只读校验验证器 —— 证明两层校验按预期工作，不写库、不调 AI、不发邮件。
 *
 *   npx tsx scripts/verify-validation.ts
 *
 * 检查三件事：
 *   1. 共享纯函数的边界行为（空标题/非法数值/非法 URL/超长数组/超长文本）；
 *   2. 真实数据库里那条曾经 525 条 takeaways 的 Story，经翻译层后是否收敛到 8 条；
 *   3. DigestItem 的每条文本是否都在限长之内。
 */
import { prisma } from '../lib/db';
import { storyToDigest } from '../lib/digest';
import {
  clampList,
  clampText,
  hasText,
  MAX_LIST_ITEMS,
  MAX_TEXT_CHARS,
  safeNumber,
  safeUrl,
} from '../lib/validate';

let failures = 0;
function check(name: string, ok: boolean, detail = '') {
  const mark = ok ? 'PASS' : 'FAIL';
  if (!ok) failures += 1;
  console.log(`  [${mark}] ${name}${detail ? ` — ${detail}` : ''}`);
}

async function main() {
console.log('\n== 1. 共享纯函数边界行为 ==');
check('hasText 拒绝空/空白', !hasText('') && !hasText('   ') && hasText(' ok '));
check(
  'safeNumber 归零非法值',
  safeNumber('abc') === 0 && safeNumber(-5) === 0 && safeNumber(NaN) === 0 && safeNumber('42') === 42,
);
const hnUrl = 'https://news.ycombinator.com/item?id=1';
check(
  'safeUrl 只放行 http(s) 并兜底',
  safeUrl('javascript:alert(1)', hnUrl) === hnUrl &&
    safeUrl('', hnUrl) === hnUrl &&
    safeUrl('https://a.com/x', hnUrl) === 'https://a.com/x',
);
const huge = JSON.stringify(Array.from({ length: 525 }, (_, i) => `takeaway ${i}`));
check('clampList 截到 8 条', clampList(huge).length === MAX_LIST_ITEMS);
check('clampList 坏 JSON 返回空', clampList('not json').length === 0 && clampList('{}').length === 0);
check(
  'clampText 超长截断',
  clampText('x'.repeat(MAX_TEXT_CHARS + 100)).length === MAX_TEXT_CHARS + 1,
);

console.log('\n== 2. 真实数据：翻译层出口兜底 ==');
const stories = await prisma.story.findMany({ orderBy: { rank: 'asc' } });
let worst = 0;
let worstId = '';
for (const s of stories) {
  const digest = storyToDigest(s);
  const tk = digest.facts.find((f) => f.startsWith('Key takeaways')) ?? '';
  const count = tk ? tk.replace(/^Key takeaways: /, '').split('; ').filter(Boolean).length : 0;
  if (count > worst) {
    worst = count;
    worstId = s.objectId;
  }
  const allWithinLimit = digest.facts.every((f) => f.length <= MAX_TEXT_CHARS + 40);
  check(`story ${s.objectId} 文本限长内`, allWithinLimit);
}
console.log(`  -> 库中最大 takeaways 经翻译层后 = ${worst} 条 (story ${worstId}), 上限 ${MAX_LIST_ITEMS}`);
check('翻译层把所有 takeaways 收敛到 ≤8 条', worst <= MAX_LIST_ITEMS, `max=${worst}`);

await prisma.$disconnect();
console.log(`\n结果: ${failures === 0 ? '全部通过' : `${failures} 项失败`}\n`);
if (failures > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(`验证失败: ${error.message}`);
  process.exitCode = 1;
});
