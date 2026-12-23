/**
 * 共享采集函数（进程内调用）。
 *
 * 这里只做「抓取 → AI 分析 → 存库 → 中文版」这一段，刻意不碰周刊、不发邮件、
 * 不做凭证预检——那些是调用方（run-pipeline.ts / run-weekly.ts）的职责。
 * 把采集从脚本降级为函数后，总调度可以进程内直接 await，省掉子进程开销与
 * 重复的凭证预检；新增数据源时也只是再加一个 collect* 函数。
 *
 * 保留的行为：跳过本周已分析项（--force 覆盖）、rank 从本周最大值续排、
 * 单条失败不中断整批、中文版失败降级为英文 fallback。
 */
import {
  analyzeRepo,
  analyzeRepoZh,
  analyzePaper,
  analyzePaperZh,
  analyzeStory,
  analyzeStoryZh,
  MissingCredentialsError,
  type Analysis,
  type PaperAnalysis,
  type StoryAnalysis,
} from './ai';
import { fetchPapers, type PaperEntry } from './arxiv';
import { prisma } from './db';
import { enrich, fetchTrending, type TrendingRepo } from './github';
import { fetchStories, type StoryEntry } from './hackernews';

export type RepoCollectOptions = { limit: number; force: boolean; zh: boolean };
export type PaperCollectOptions = {
  limit: number;
  category: string;
  force: boolean;
  zh: boolean;
};
export type StoryCollectOptions = { limit: number; force: boolean; zh: boolean };
export type CollectResult = { analyzed: number };

/**
 * 逐条保存、单条失败不拖垮整批：已成功的留在库里，失败项处理完后汇总抛出，
 * 让 collectStage 记进 COLLECTION_FAILED —— 既不把整批已分析结果丢掉，也不静默。
 */
export async function saveEachOrThrow<T>(
  items: T[],
  labelOf: (item: T) => string,
  kind: string,
  save: (item: T, index: number) => Promise<void>,
): Promise<void> {
  const failures: string[] = [];
  for (const [index, item] of items.entries()) {
    try {
      await save(item, index);
    } catch (error) {
      if (error instanceof MissingCredentialsError) throw error;
      const label = labelOf(item);
      const message = error instanceof Error ? error.message : String(error);
      failures.push(`${label}: ${message}`);
      console.error(`     ${label} — save failed: ${message}`);
    }
  }
  if (failures.length > 0) {
    throw new Error(`${failures.length}/${items.length} ${kind} failed to save (${failures.join('; ')})`);
  }
}

/** 抓取 trending → 补全 → 分析 → 存库（含中文版）。 */
export async function collectRepos(
  opts: RepoCollectOptions,
  week: string,
): Promise<CollectResult> {
  const trending = await fetchTrending(opts.limit);
  console.log(`     Found ${trending.length} repos.`);

  console.log('\n     Enriching with GitHub metadata and READMEs...');
  if (!process.env.GITHUB_TOKEN) {
    console.log('     No GITHUB_TOKEN — using unauthenticated API (60 req/hr limit).');
  }
  const enriched: TrendingRepo[] = [];
  for (const repo of trending) {
    try {
      enriched.push(await enrich(repo));
      console.log(`     ${repo.fullName}`);
    } catch (error) {
      console.error(`     Skipped ${repo.fullName}: ${(error as Error).message}`);
    }
  }

  console.log('\n     Analyzing with hy4-flash...');
  const analyzed: Array<{ repo: TrendingRepo; analysis: Analysis }> = [];
  for (const repo of enriched) {
    if (!opts.force) {
      const existing = await prisma.repo.findUnique({
        where: { fullName_weekOf: { fullName: repo.fullName, weekOf: week } },
      });
      if (existing) {
        console.log(`     ${repo.fullName} — already analyzed this week, skipping`);
        continue;
      }
    }
    try {
      const analysis = await analyzeRepo(repo);
      analyzed.push({ repo, analysis });
      console.log(`     ${repo.fullName} — ${analysis.learn.difficulty}, ${analysis.tags.join(', ')}`);
    } catch (error) {
      if (error instanceof MissingCredentialsError) throw error;
      console.error(`     Failed ${repo.fullName}: ${(error as Error).message}`);
    }
  }

  console.log('\n     Saving analyses...');
  // Append after the highest rank already stored this week so an incremental
  // re-run does not collide with ranks written earlier — stable order, no deletes.
  // No cross-source race here: the three collectors in run-weekly.ts's
  // Promise.all write to separate tables (Repo/Paper/Story), each with its own
  // rank space, and Prisma serializes SQLite access on a single connection.
  // A shared "re-rank everything afterwards" pass would be unnecessary and
  // could reorder rows that incremental runs had already pinned.
  const lastRank = await prisma.repo.findFirst({
    where: { weekOf: week },
    orderBy: { rank: 'desc' },
    select: { rank: true },
  });
  const rankBase = (lastRank?.rank ?? -1) + 1;
  const repoIds = new Map<string, string>();
  await saveEachOrThrow(analyzed, ({ repo }) => repo.fullName, 'repos', async ({ repo, analysis }, index) => {
    const data = {
      owner: repo.owner,
      name: repo.name,
      url: repo.url,
      description: repo.description,
      language: repo.language,
      stars: repo.stars,
      starsGained: repo.starsGained,
      forks: repo.forks,
      summary: analysis.summary,
      whyItMatters: analysis.whyItMatters,
      technologies: JSON.stringify(analysis.technologies),
      tags: JSON.stringify(analysis.tags),
      learnTopics: JSON.stringify(analysis.learn.topics),
      difficulty: analysis.learn.difficulty,
      learningPath: analysis.learn.learningPath,
      cloneTitle: analysis.clone.title,
      cloneDescription: analysis.clone.description,
      cloneFeatures: JSON.stringify(analysis.clone.features),
      cloneStack: JSON.stringify(analysis.clone.stack),
      cloneDifficulty: analysis.clone.difficulty,
      cloneTimeEstimate: analysis.clone.timeEstimate,
      rank: rankBase + index,
    };
    const saved = await prisma.repo.upsert({
      where: { fullName_weekOf: { fullName: repo.fullName, weekOf: week } },
      create: { fullName: repo.fullName, weekOf: week, ...data },
      update: data,
    });
    repoIds.set(repo.fullName, saved.id);
  });
  console.log(`     Saved ${repoIds.size} repos.`);

  if (opts.zh && analyzed.length > 0) {
    console.log('\n     Writing Chinese editions...');
    for (const { repo } of analyzed) {
      const repoId = repoIds.get(repo.fullName);
      if (!repoId) continue;
      try {
        const zh = await analyzeRepoZh(repo);
        const payload = {
          summary: zh.summary,
          whyItMatters: zh.whyItMatters,
          learnTopics: JSON.stringify(zh.learn.topics),
          learningPath: zh.learn.learningPath,
          cloneTitle: zh.clone.title,
          cloneDescription: zh.clone.description,
          cloneFeatures: JSON.stringify(zh.clone.features),
          cloneTimeEstimate: zh.clone.timeEstimate,
        };
        await prisma.repoLocale.upsert({
          where: { repoId_locale: { repoId, locale: 'zh' } },
          create: { repoId, locale: 'zh', ...payload },
          update: payload,
        });
        console.log(`     ${repo.fullName} — zh ok`);
      } catch (error) {
        if (error instanceof MissingCredentialsError) throw error;
        // English is already saved and acts as the fallback.
        console.error(`     ${repo.fullName} — zh failed: ${(error as Error).message}`);
      }
    }
  }

  return { analyzed: analyzed.length };
}

/** 抓取 arXiv → 分析 → 存库（含中文版）。 */
export async function collectPapers(
  opts: PaperCollectOptions,
  week: string,
): Promise<CollectResult> {
  const papers = await fetchPapers(opts.limit, opts.category);
  console.log(`     Found ${papers.length} papers.`);

  console.log('\n     Analyzing papers with hy4-flash...');
  const analyzed: Array<{ paper: PaperEntry; analysis: PaperAnalysis }> = [];
  for (const paper of papers) {
    if (!opts.force) {
      const existing = await prisma.paper.findUnique({
        where: { arxivId_weekOf: { arxivId: paper.arxivId, weekOf: week } },
      });
      if (existing) {
        console.log(`     ${paper.arxivId} — already analyzed this week, skipping`);
        continue;
      }
    }
    try {
      const analysis = await analyzePaper(paper);
      analyzed.push({ paper, analysis });
      console.log(`     ${paper.arxivId} — ${analysis.difficulty}, ${analysis.concepts.length} concepts`);
    } catch (error) {
      if (error instanceof MissingCredentialsError) throw error;
      console.error(`     Failed ${paper.arxivId}: ${(error as Error).message}`);
    }
  }

  console.log('\n     Saving analyses...');
  // Rank is per-table and per-week (see collectRepos): parallel paper/story
  // collection cannot collide with repo ranks.
  const lastRank = await prisma.paper.findFirst({
    where: { weekOf: week },
    orderBy: { rank: 'desc' },
    select: { rank: true },
  });
  const rankBase = (lastRank?.rank ?? -1) + 1;
  const paperIds = new Map<string, string>();
  await saveEachOrThrow(analyzed, ({ paper }) => paper.arxivId, 'papers', async ({ paper, analysis }, index) => {
    const data = {
      title: paper.title,
      authors: JSON.stringify(paper.authors),
      url: paper.url,
      pdfUrl: paper.pdfUrl,
      category: paper.category,
      published: paper.published,
      summary: analysis.summary,
      whyItMatters: analysis.whyItMatters,
      coreIdea: analysis.coreIdea,
      concepts: JSON.stringify(analysis.concepts),
      difficulty: analysis.difficulty,
      readingPath: analysis.readingPath,
      tryTitle: analysis.tryIt.title,
      tryDescription: analysis.tryIt.description,
      trySteps: JSON.stringify(analysis.tryIt.steps),
      tryTimeEstimate: analysis.tryIt.timeEstimate,
      rank: rankBase + index,
    };
    const saved = await prisma.paper.upsert({
      where: { arxivId_weekOf: { arxivId: paper.arxivId, weekOf: week } },
      create: { arxivId: paper.arxivId, weekOf: week, ...data },
      update: data,
    });
    paperIds.set(paper.arxivId, saved.id);
  });
  console.log(`     Saved ${paperIds.size} papers.`);

  if (opts.zh && analyzed.length > 0) {
    console.log('\n     Writing Chinese editions...');
    for (const { paper } of analyzed) {
      const paperId = paperIds.get(paper.arxivId);
      if (!paperId) continue;
      try {
        const zh = await analyzePaperZh(paper);
        const payload = {
          titleZh: zh.titleZh,
          summary: zh.summary,
          whyItMatters: zh.whyItMatters,
          coreIdea: zh.coreIdea,
          concepts: JSON.stringify(zh.concepts),
          readingPath: zh.readingPath,
          tryTitle: zh.tryIt.title,
          tryDescription: zh.tryIt.description,
          trySteps: JSON.stringify(zh.tryIt.steps),
          tryTimeEstimate: zh.tryIt.timeEstimate,
        };
        await prisma.paperLocale.upsert({
          where: { paperId_locale: { paperId, locale: 'zh' } },
          create: { paperId, locale: 'zh', ...payload },
          update: payload,
        });
        console.log(`     ${paper.arxivId} — zh ok`);
      } catch (error) {
        if (error instanceof MissingCredentialsError) throw error;
        console.error(`     ${paper.arxivId} — zh failed: ${(error as Error).message}`);
      }
    }
  }

  return { analyzed: analyzed.length };
}

/** 抓取 Hacker News front_page → 分析 → 存库（含中文版）。 */
export async function collectStories(
  opts: StoryCollectOptions,
  week: string,
): Promise<CollectResult> {
  const stories = await fetchStories(opts.limit);
  console.log(`     Found ${stories.length} stories.`);

  console.log('\n     Analyzing stories with hy4-flash...');
  const analyzed: Array<{ story: StoryEntry; analysis: StoryAnalysis }> = [];
  for (const story of stories) {
    if (!opts.force) {
      const existing = await prisma.story.findUnique({
        where: { objectId_weekOf: { objectId: story.objectId, weekOf: week } },
      });
      if (existing) {
        console.log(`     ${story.objectId} — already analyzed this week, skipping`);
        continue;
      }
    }
    try {
      const analysis = await analyzeStory(story);
      analyzed.push({ story, analysis });
      console.log(`     ${story.objectId} — ${analysis.takeaways.length} takeaways`);
    } catch (error) {
      if (error instanceof MissingCredentialsError) throw error;
      console.error(`     Failed ${story.objectId}: ${(error as Error).message}`);
    }
  }

  console.log('\n     Saving analyses...');
  // Rank is per-table and per-week (see collectRepos): parallel story/repo
  // collection cannot collide with other sources' ranks.
  const lastRank = await prisma.story.findFirst({
    where: { weekOf: week },
    orderBy: { rank: 'desc' },
    select: { rank: true },
  });
  const rankBase = (lastRank?.rank ?? -1) + 1;
  const storyIds = new Map<string, string>();
  await saveEachOrThrow(analyzed, ({ story }) => story.objectId, 'stories', async ({ story, analysis }, index) => {
    const data = {
      title: story.title,
      url: story.url,
      hnUrl: story.hnUrl,
      author: story.author,
      points: story.points,
      comments: story.comments,
      published: story.published,
      summary: analysis.summary,
      whyItMatters: analysis.whyItMatters,
      takeaways: JSON.stringify(analysis.takeaways),
      discussion: analysis.discussion,
      tryTitle: analysis.tryIt.title,
      tryDescription: analysis.tryIt.description,
      rank: rankBase + index,
    };
    const saved = await prisma.story.upsert({
      where: { objectId_weekOf: { objectId: story.objectId, weekOf: week } },
      create: { objectId: story.objectId, weekOf: week, ...data },
      update: data,
    });
    storyIds.set(story.objectId, saved.id);
  });
  console.log(`     Saved ${storyIds.size} stories.`);

  if (opts.zh && analyzed.length > 0) {
    console.log('\n     Writing Chinese editions...');
    for (const { story } of analyzed) {
      const storyId = storyIds.get(story.objectId);
      if (!storyId) continue;
      try {
        const zh = await analyzeStoryZh(story);
        const payload = {
          summary: zh.summary,
          whyItMatters: zh.whyItMatters,
          takeaways: JSON.stringify(zh.takeaways),
          discussion: zh.discussion,
          tryTitle: zh.tryIt.title,
          tryDescription: zh.tryIt.description,
        };
        await prisma.storyLocale.upsert({
          where: { storyId_locale: { storyId, locale: 'zh' } },
          create: { storyId, locale: 'zh', ...payload },
          update: payload,
        });
        console.log(`     ${story.objectId} — zh ok`);
      } catch (error) {
        if (error instanceof MissingCredentialsError) throw error;
        console.error(`     ${story.objectId} — zh failed: ${(error as Error).message}`);
      }
    }
  }

  return { analyzed: analyzed.length };
}
