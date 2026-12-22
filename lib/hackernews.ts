/**
 * Hacker News 抓取模块 —— 用 Algolia 的公开 API 抓 front_page 故事。
 *
 * 免密钥、返回 JSON（比 arXiv 的 Atom feed 好解析）。url 可能为空（Ask HN
 * 类帖子没有外链），此时用 HN 自带讨论页兜底，保证每条素材都有可点开的链接。
 * 与 github.ts / arxiv.ts 一致：解析到 0 条抛错，不静默返回空。
 */
import { hasText, safeNumber, safeUrl } from './validate';

export type StoryEntry = {
  objectId: string;
  title: string;
  url: string;
  hnUrl: string;
  author: string;
  points: number;
  comments: number;
  published: string;
  storyText: string;
};

type AlgoliaHit = {
  objectID?: string;
  title?: string;
  url?: string | null;
  author?: string;
  points?: number;
  num_comments?: number;
  created_at?: string;
  story_text?: string | null;
};

/** 抓 front_page 故事；limit 会被 clamp 到 API 允许的 1..50。 */
export async function fetchStories(limit = 10): Promise<StoryEntry[]> {
  const n = Math.max(1, Math.min(50, Math.floor(limit)));
  const url = `https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=${n}`;
  const response = await fetch(url, {
    headers: { 'User-Agent': 'learn-from-github/0.1' },
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) {
    throw new Error(`Hacker News API returned HTTP ${response.status}`);
  }
  const payload = (await response.json()) as { hits?: AlgoliaHit[] };
  const hits = Array.isArray(payload.hits) ? payload.hits : [];
  const stories = hits
    .filter(
      (h): h is AlgoliaHit & { objectID: string; title: string } =>
        hasText(h.objectID) && hasText(h.title),
    )
    .map((h): StoryEntry => {
      const hnUrl = `https://news.ycombinator.com/item?id=${h.objectID}`;
      return {
        objectId: h.objectID,
        title: h.title.trim(),
        // 入口守门：非法/空 URL 一律退回 HN 讨论页，保证每条都有可点链接。
        url: safeUrl(h.url, hnUrl),
        hnUrl,
        author: hasText(h.author) ? h.author : 'unknown',
        points: safeNumber(h.points),
        comments: safeNumber(h.num_comments),
        published: h.created_at ?? '',
        storyText: (h.story_text ?? '').replace(/<[^>]+>/g, '').trim(),
      };
    });

  if (stories.length === 0) {
    throw new Error('Hacker News front_page returned no parseable stories');
  }
  return stories;
}
