import { hasText, safeNumber } from './validate';

export type TrendingRepo = {
  fullName: string;
  owner: string;
  name: string;
  url: string;
  description: string | null;
  language: string | null;
  stars: number;
  starsGained: number;
  forks: number;
  readme: string | null;
};

const UA = 'learn-from-github/0.1 (+https://github.com/viviannnl/learn-from-github)';

function ghHeaders(accept = 'application/vnd.github+json'): HeadersInit {
  const headers: Record<string, string> = {
    Accept: accept,
    'User-Agent': UA,
    'X-GitHub-Api-Version': '2022-11-28',
  };
  const token = process.env.GITHUB_TOKEN;
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

type TrendingEntry = Pick<
  TrendingRepo,
  'fullName' | 'owner' | 'name' | 'url' | 'description' | 'starsGained'
>;

function stripTags(html: string): string {
  return html
    .replace(/<[^>]*>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * GitHub publishes no Trending API, so the weekly list is read out of the HTML
 * page. This parses the small, regular subset of that markup it needs rather
 * than pulling in a DOM library; if GitHub redesigns the page, the patterns
 * below are what to update — a layout change surfaces as a thrown error, not
 * as a silently empty list.
 */
export async function fetchTrending(limit = 25): Promise<TrendingEntry[]> {
  const res = await fetch('https://github.com/trending?since=weekly', {
    headers: { 'User-Agent': UA, Accept: 'text/html' },
  });
  if (!res.ok) throw new Error(`GitHub trending page returned ${res.status}`);

  const html = await res.text();
  const repos: TrendingEntry[] = [];
  const seen = new Set<string>();

  // Each repo is one <article class="Box-row"> block.
  const articles = html.split(/<article\b/).slice(1);

  for (const article of articles) {
    const linkMatch = article.match(/<h2[^>]*>[\s\S]*?<a[^>]*href="\/([^"#?]+)"/);
    if (!linkMatch) continue;

    const fullName = linkMatch[1].replace(/\/$/, '');
    const [owner, name] = fullName.split('/');
    // 入口守门：fullName/owner/name 任一为空则丢弃，不让无主键的脏行进库。
    if (!hasText(fullName) || !hasText(owner) || !hasText(name) || seen.has(fullName)) continue;
    seen.add(fullName);

    const descMatch = article.match(/<p[^>]*class="[^"]*col-9[^"]*"[^>]*>([\s\S]*?)<\/p>/);
    const description = descMatch ? stripTags(descMatch[1]) : '';

    // "1,234 stars this week" lives in the right-floated span at the block's foot.
    const starsMatch = article.match(/([\d,]+)\s*stars\s+(?:this|today)/i);
    const starsGained = safeNumber(starsMatch ? starsMatch[1].replace(/,/g, '') : 0);

    repos.push({
      fullName,
      owner,
      name,
      url: `https://github.com/${fullName}`,
      description: description || null,
      starsGained,
    });
  }

  if (repos.length === 0) {
    throw new Error(
      'Parsed 0 repos from github.com/trending — the page markup likely changed. ' +
        'Update the patterns in fetchTrending() in lib/github.ts.',
    );
  }

  return repos.slice(0, limit);
}

/** Repo metadata + README, used as the AI analysis input. */
export async function enrich(
  repo: Pick<TrendingRepo, 'fullName' | 'owner' | 'name' | 'url' | 'description' | 'starsGained'>,
): Promise<TrendingRepo> {
  const [meta, readme] = await Promise.all([
    fetch(`https://api.github.com/repos/${repo.fullName}`, { headers: ghHeaders() }).then((r) =>
      r.ok ? r.json() : null,
    ),
    fetchReadme(repo.fullName),
  ]);

  return {
    ...repo,
    description: meta?.description ?? repo.description,
    language: meta?.language ?? null,
    stars: safeNumber(meta?.stargazers_count),
    forks: safeNumber(meta?.forks_count),
    readme,
  };
}

async function fetchReadme(fullName: string): Promise<string | null> {
  const res = await fetch(`https://api.github.com/repos/${fullName}/readme`, {
    headers: ghHeaders('application/vnd.github.raw'),
  });
  if (!res.ok) return null;
  const text = await res.text();
  // Trim to keep the analysis prompt within a sane token budget.
  return text.slice(0, 12000);
}
