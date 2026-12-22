/**
 * Repo-only pipeline: collect trending repos, then write a repo-only newsletter.
 *
 * The collection work lives in lib/collect.ts as a reusable function, so the
 * unified dispatcher (run-weekly.ts) can call it in-process. This script is the
 * thin CLI wrapper for people who want just the repos + a repo-only newsletter.
 *
 * Usage:
 *   npm run pipeline               collect + write newsletter (email dry run)
 *   npm run pipeline:send          same, but email subscribers
 *   npm run pipeline -- --limit 5  analyze 5 repos
 *   npm run pipeline -- --force    re-analyze + rebuild the issue
 */
import { assertCredentials, writeNewsletter, type Analysis } from '../lib/ai';
import { collectRepos } from '../lib/collect';
import { prisma } from '../lib/db';
import { buildEmailHtml, sendIssue } from '../lib/email';
import type { TrendingRepo } from '../lib/github';
import { renderMarkdown } from '../lib/markdown';
import { weekOf } from '../lib/week';

type Options = { limit: number; send: boolean; force: boolean; zh: boolean };

function parseArgs(argv: string[]): Options {
  const opts: Options = { limit: 10, send: false, force: false, zh: true };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--send') opts.send = true;
    else if (arg === '--force') opts.force = true;
    else if (arg === '--no-zh') opts.zh = false;
    else if (arg === '--limit') {
      const n = Number(argv[i + 1]);
      if (!Number.isInteger(n) || n < 1) throw new Error(`--limit needs a positive integer`);
      opts.limit = n;
      i += 1;
    }
  }
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const week = weekOf();

  console.log(`\nLearnFromGithub pipeline — week of ${week}\n`);

  await assertCredentials();

  console.log('1/3  Collecting repositories...');
  await collectRepos(
    { limit: opts.limit, force: opts.force, zh: opts.zh },
    week,
  );

  console.log('\n2/3  Generating the weekly newsletter...');
  const weekRepos = await prisma.repo.findMany({ where: { weekOf: week }, orderBy: { rank: 'asc' } });
  if (weekRepos.length === 0) {
    console.log('     No repos stored for this week — skipping newsletter.');
    return;
  }

  const existingIssue = await prisma.issue.findUnique({ where: { weekOf: week } });
  let issue = existingIssue;

  if (!issue || opts.force) {
    // Re-derive the analysis shape from stored rows so a --force newsletter run
    // does not require re-analyzing every repo.
    const source = weekRepos.map((row) => ({
      repo: {
        fullName: row.fullName,
        owner: row.owner,
        name: row.name,
        url: row.url,
        description: row.description,
        language: row.language,
        stars: row.stars,
        starsGained: row.starsGained,
        forks: row.forks,
        readme: null,
      } as TrendingRepo,
      analysis: {
        summary: row.summary,
        whyItMatters: row.whyItMatters,
        technologies: JSON.parse(row.technologies),
        tags: JSON.parse(row.tags),
        learn: {
          topics: JSON.parse(row.learnTopics),
          difficulty: row.difficulty as Analysis['learn']['difficulty'],
          learningPath: row.learningPath,
        },
        clone: {
          title: row.cloneTitle,
          description: row.cloneDescription,
          features: JSON.parse(row.cloneFeatures),
          stack: JSON.parse(row.cloneStack),
          difficulty: row.cloneDifficulty as Analysis['clone']['difficulty'],
          timeEstimate: row.cloneTimeEstimate,
        },
      } satisfies Analysis,
    }));

    const draft = await writeNewsletter(source, week);
    const featured = weekRepos.find((r) => r.fullName === draft.featuredFullName) ?? weekRepos[0];
    const html = buildEmailHtml({ ...draft, weekOf: week });

    const payload = {
      title: draft.title,
      subtitle: draft.subtitle,
      markdown: draft.markdown,
      html,
      featuredRepoId: featured.id,
    };
    issue = await prisma.issue.upsert({
      where: { weekOf: week },
      create: { slug: week, weekOf: week, ...payload },
      update: payload,
    });
    console.log(`     "${issue.title}"`);
    console.log(`     Weekend Build: ${featured.fullName}`);
  } else {
    console.log(`     Issue for this week already exists — reusing. Pass --force to regenerate.`);
  }

  console.log('\n3/3  Sending to subscribers...');
  if (!opts.send) {
    console.log('     Skipped (pass --send, or run `npm run pipeline:send`).');
  } else {
    const subscribers = await prisma.subscriber.findMany({
      where: { unsubscribedAt: null },
      select: { email: true },
    });
    const result = await sendIssue(issue, subscribers.map((s) => s.email));
    if (result.sent > 0) {
      await prisma.issue.update({
        where: { id: issue.id },
        data: { sentAt: new Date(), recipientCount: result.sent },
      });
      console.log(`     Sent to ${result.sent} subscriber(s).`);
    }
  }

  // Touch the renderer so malformed markdown surfaces here, not in the UI.
  renderMarkdown(issue.markdown);

  console.log('\nDone. Run `npm run dev` to view the dashboard.\n');
}

main()
  .catch((error) => {
    console.error(`\nPipeline failed: ${error.message}\n`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
