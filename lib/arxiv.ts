import { hasText, safeUrl } from './validate';

export type PaperEntry = {
  arxivId: string;
  title: string;
  abstract: string;
  authors: string[];
  url: string;
  pdfUrl: string;
  category: string;
  published: string;
};

const UA = 'learn-from-github/0.1 (+https://github.com/viviannnl/learn-from-github)';

function decodeEntities(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function tag(body: string, name: string): string | null {
  const m = body.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`));
  return m ? decodeEntities(m[1]) : null;
}

/**
 * arXiv exposes no JSON API for search — the query endpoint returns an Atom
 * feed. We parse the small, regular subset we need with plain regex, matching
 * the approach in lib/github.ts: a markup change throws loudly rather than
 * returning an empty list that looks like "no papers this week".
 */
export async function fetchPapers(
  limit = 10,
  category = 'cs.RO',
): Promise<PaperEntry[]> {
  const query = encodeURIComponent(`cat:${category}`);
  const url =
    `https://export.arxiv.org/api/query?search_query=${query}` +
    `&start=0&max_results=${limit}&sortBy=submittedDate&sortOrder=descending`;
  const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/atom+xml' } });
  if (!res.ok) throw new Error(`arXiv API returned ${res.status}`);

  const xml = await res.text();
  const entries = xml.split(/<entry>/).slice(1);
  const papers: PaperEntry[] = [];
  const seen = new Set<string>();

  for (const raw of entries) {
    const body = raw.split('</entry>')[0];

    const idRaw = tag(body, 'id');
    if (!idRaw) continue;
    // "http://arxiv.org/abs/2612.25825v1" → keep the versioned id for stability.
    const arxivId = idRaw.split('/abs/')[1] ?? idRaw;
    if (!arxivId || seen.has(arxivId)) continue;
    seen.add(arxivId);

    const title = tag(body, 'title') ?? '';
    const abstract = tag(body, 'summary') ?? '';
    // 入口守门：标题/摘要为空的条目直接丢弃。
    if (!hasText(title) || !hasText(abstract)) continue;

    const authors = Array.from(
      body.matchAll(/<author>\s*<name>([\s\S]*?)<\/name>\s*<\/author>/g),
    ).map((m) => decodeEntities(m[1]));

    const pdfMatch = body.match(/<link[^>]*href="([^"]*\/pdf\/[^"]*)"/);
    const primaryMatch = body.match(/<arxiv:primary_category[^>]*term="([^"]+)"/);
    const categoryMatch = body.match(/<category[^>]*term="([^"]+)"/);
    const published = tag(body, 'published') ?? '';

    const absUrl = idRaw.replace(/^http:\/\//, 'https://');
    papers.push({
      arxivId,
      title,
      abstract,
      authors,
      // 入口守门：arXiv 的链接理论上可靠，但仍过一遍协议校验，别处复用同一规则。
      url: safeUrl(absUrl, `https://arxiv.org/abs/${arxivId}`),
      pdfUrl: safeUrl(pdfMatch ? pdfMatch[1].replace(/^http:\/\//, 'https://') : '', ''),
      category: primaryMatch?.[1] ?? categoryMatch?.[1] ?? category,
      published,
    });
  }

  if (papers.length === 0) {
    throw new Error(
      `Parsed 0 papers from arXiv (category ${category}) — the Atom feed markup likely changed. ` +
        'Update the patterns in fetchPapers() in lib/arxiv.ts.',
    );
  }

  return papers;
}
