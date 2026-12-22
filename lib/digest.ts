/**
 * 翻译层 —— 把各数据源的数据库行，翻译成周刊函数唯一认识的 DigestItem。
 *
 * 这是"数据源"与"写周刊"之间的解耦点，也是所有素材汇入周刊前的唯一收口：
 *   - 周刊函数（writeNewsletterFromDigest）只认 DigestItem[]，不认 repo/paper/story；
 *   - 每种数据源在这里各有一个 toXxxDigest 转换；
 *   - 新增数据源（如 Hacker News）时，只需加一个转换 + 在 toDigestItems
 *     里多拼一段，周刊函数与页面都无需改动。
 *
 * 校验职责（出口兜底 / 防"垃圾出"）：这一层不判断数据"准不准"（那是分析层的事），
 * 只保证形状不畸形——数组过长就截断、单条文本过长就截断。规则全部来自共享模块
 * lib/validate.ts，和抓取层用同一套阈值，改一处即全链路生效。
 */
import type { Repo, Paper, Story } from '@prisma/client';
import type { DigestItem } from './ai';
import { clampList, clampText } from './validate';

/** 拼一条 fact 时顺手限长，避免某个失控字段把整段素材撑爆。 */
function fact(label: string, value: string): string {
  return `${label}: ${clampText(value)}`;
}

/** GitHub 仓库行 → 统一素材。项目可复刻，故 buildable = true。 */
export function repoToDigest(row: Repo): DigestItem {
  return {
    id: row.fullName,
    group: 'Projects',
    headline: clampText(row.fullName),
    url: row.url,
    buildable: true,
    facts: [
      `Stars gained this week: ${row.starsGained}. Language: ${row.language ?? 'unknown'}.`,
      fact('Summary', row.summary),
      fact('Why it matters', row.whyItMatters),
      fact('Learn', `${clampList(row.learnTopics).join(', ')} (${row.difficulty})`),
      fact(
        'Weekend clone',
        `${row.cloneTitle} — ${row.cloneDescription} (${row.cloneTimeEstimate})`,
      ),
    ],
  };
}

/** arXiv 论文行 → 统一素材。论文不可复刻成代码仓库，故 buildable = false。 */
export function paperToDigest(row: Paper): DigestItem {
  return {
    id: row.arxivId,
    group: 'From the lab',
    headline: clampText(`${row.title} (${row.arxivId}, ${row.category})`),
    url: row.url,
    buildable: false,
    facts: [
      fact('Problem', row.summary),
      fact('Why it matters', row.whyItMatters),
      fact('Core idea', row.coreIdea),
      fact('Concepts to know', `${clampList(row.concepts).join(', ')} (${row.difficulty})`),
    ],
  };
}

/** Hacker News 故事行 → 统一素材。资讯/讨论不可复刻成项目，故 buildable = false。 */
export function storyToDigest(row: Story): DigestItem {
  return {
    id: row.objectId,
    group: 'From Hacker News',
    headline: clampText(row.title),
    url: row.url,
    buildable: false,
    facts: [
      `HN discussion: ${row.points} points, ${row.comments} comments (by ${row.author}).`,
      fact('Summary', row.summary),
      fact('Why it matters', row.whyItMatters),
      // 出口兜底：clampList 把偶发的 525 条 takeaways 截到 8 条，
      // 再拼成一个 fact；这一刀保护的是"写周刊"这条路，不影响页面直读数据库。
      fact('Key takeaways', clampList(row.takeaways).join('; ')),
      fact('Community debate', row.discussion),
    ],
  };
}

/**
 * 把本周所有数据源的行汇总成一个统一素材数组。
 * 加新数据源时：在这里多拼一行 `...sourceRows.map(sourceToDigest)` 即可。
 */
export function toDigestItems(
  repos: Repo[],
  papers: Paper[],
  stories: Story[] = [],
): DigestItem[] {
  return [
    ...repos.map(repoToDigest),
    ...papers.map(paperToDigest),
    ...stories.map(storyToDigest),
  ];
}
