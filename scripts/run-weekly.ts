/**
 * Unified weekly dispatcher — the single owner of newsletter generation.
 *
 * It calls the shared collection functions in-process, then reads this week's
 * rows from the database, translates every source into a unified DigestItem[]
 * (lib/digest.ts), and asks ONE generic writer for a single newsletter. The
 * writer knows no source types — adding a third source only needs one more
 * conversion in lib/digest.ts. "Who writes the issue" stays unambiguous.
 *
 * Usage:
 *   npm run weekly                          collect repos + papers + stories, write the issue
 *   npm run weekly -- --limit 10 --papers 5 --stories 5   how many of each to collect
 *   npm run weekly -- --category cs.AI      arXiv category for the paper line
 *   npm run weekly -- --force               re-analyze + rebuild the issue even if it exists
 *   npm run weekly -- --rebuild-issue       rebuild only the issue from data already stored
 *   npm run weekly -- --no-zh               skip Chinese editions on all lines
 *   npm run weekly:send                     also email the issue to subscribers
 */
import { assertCredentials, writeNewsletterFromDigest } from '../lib/ai';
import { collectPapers, collectRepos, collectStories } from '../lib/collect';
import { prisma } from '../lib/db';
import { toDigestItems } from '../lib/digest';
import { buildEmailHtml, collectRecipients, sendIssue } from '../lib/email';
import { renderMarkdown } from '../lib/markdown';
import {
  ANOMALY,
  detectAnomalies,
  runUrlFromEnv,
  writeMetrics,
  type PipelineCounts,
  type PipelineMetrics,
} from '../lib/observability';
import { weekOf } from '../lib/week';

type Options = {
  limit: number;
  papers: number;
  stories: number;
  category: string;
  force: boolean;
  rebuildIssue: boolean;
  zh: boolean;
  send: boolean;
};

function parseArgs(argv: string[]): Options {
  const opts: Options = {
    limit: 10,
    papers: 10,
    stories: 5,
    category: 'cs.RO',
    force: false,
    rebuildIssue: false,
    zh: true,
    send: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--force') opts.force = true;
    else if (arg === '--rebuild-issue') opts.rebuildIssue = true;
    else if (arg === '--no-zh') opts.zh = false;
    else if (arg === '--send') opts.send = true;
    else if (arg === '--limit' || arg === '--papers' || arg === '--stories' || arg === '--category') {
      const value = argv[i + 1];
      if (!value) throw new Error(`${arg} needs a value`);
      if (arg === '--category') {
        opts.category = value;
      } else {
        const n = Number(value);
        if (!Number.isInteger(n) || n < 1) {
          throw new Error(`${arg} needs a positive integer, got "${value}"`);
        }
        if (arg === '--limit') opts.limit = n;
        else if (arg === '--papers') opts.papers = n;
        else opts.stories = n;
      }
      i += 1;
    } else if (arg.startsWith('--')) {
      throw new Error(`Unknown option: ${arg}`);
    }
  }
  return opts;
}

const startedAt = new Date();
const startedMs = Date.now();
const sourceFailures: string[] = [];
const aiAnomalies: string[] = [];
let counts: PipelineCounts = { repos: 0, papers: 0, stories: 0 };
let fatalError: string | undefined;

function currentMetrics(): PipelineMetrics {
  const finishedAt = new Date();
  const anomalies = detectAnomalies({ counts, sourceFailures, aiAnomalies });
  if (fatalError) anomalies.unshift(`${ANOMALY.WORKFLOW_FAILURE}: ${fatalError}`);
  return {
    week: weekOf(),
    status: fatalError || anomalies.length > 0 ? 'failure' : 'success',
    startedAt: startedAt.toISOString(),
    finishedAt: finishedAt.toISOString(),
    durationMs: finishedAt.getTime() - startedMs,
    counts,
    anomalies,
    ...(fatalError ? { error: fatalError } : {}),
    ...runUrlFromEnv(process.env),
  };
}

/** One flaky source must not stop the other two, but it must be reported. */
async function collectStage(name: string, run: () => Promise<unknown>): Promise<void> {
  console.log(`     [${name}] starting...`);
  try {
    await run();
    console.log(`     [${name}] done.`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    sourceFailures.push(`${name}: ${message}`);
    console.error(`     [${name}] collection failed: ${message}`);
  }
}

function checkDraftAnomalies(draft: {
  title: string;
  subtitle: string;
  markdown: string;
}): string[] {
  const issues: string[] = [];
  if (!draft.title?.trim()) issues.push('empty title');
  if (!draft.markdown?.trim()) issues.push('empty markdown');
  if (draft.title && draft.title.length > 200) issues.push(`title too long (${draft.title.length})`);
  if (draft.markdown && draft.markdown.length < 100) {
    issues.push(`markdown suspiciously short (${draft.markdown.length} chars)`);
  }
  if (draft.markdown && draft.markdown.length > 50_000) {
    issues.push(`markdown suspiciously long (${draft.markdown.length} chars)`);
  }
  return issues;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const week = weekOf();

  console.log(`\n============================================================`);
  console.log(`LearnFromGithub weekly dispatcher — week of ${week}`);
  console.log(`============================================================\n`);

  // One credential check up front — both collection functions share this process.
  await assertCredentials();

  // --rebuild-issue means "rewrite the issue from stored rows only" — it must
  // NOT hit the network to collect. Otherwise a flaky GitHub trending page
  // would break a pure text regeneration that needs no new data at all.
  if (!opts.rebuildIssue) {
    // ---- Stages 1-3: collect all three sources in parallel. Each collector
    // writes to its own tables and catches its own errors via collectStage, so
    // a flaky source neither stops the others nor escapes Promise.all.
    console.log(
      `[1-3/4] Collecting in parallel: repos (${opts.limit}), papers (${opts.papers} from ${opts.category}), stories (${opts.stories})...\n`,
    );
    await Promise.all([
      collectStage('repos', () =>
        collectRepos({ limit: opts.limit, force: opts.force, zh: opts.zh }, week),
      ),
      collectStage('papers', () =>
        collectPapers(
          { limit: opts.papers, category: opts.category, force: opts.force, zh: opts.zh },
          week,
        ),
      ),
      collectStage('stories', () =>
        collectStories({ limit: opts.stories, force: opts.force, zh: opts.zh }, week),
      ),
    ]);
  } else {
    console.log('[1-3/4] --rebuild-issue: skipping collection, using stored rows only.');
  }

  // ---- Stage 4: read back this week's rows and write ONE combined issue
  console.log(`\n[4/4] Writing the newsletter from unified digest with hy4-flash...`);
  const weekRepos = await prisma.repo.findMany({
    where: { weekOf: week },
    orderBy: { rank: 'asc' },
  });
  const weekPapers = await prisma.paper.findMany({
    where: { weekOf: week },
    orderBy: { rank: 'asc' },
  });
  const weekStories = await prisma.story.findMany({
    where: { weekOf: week },
    orderBy: { rank: 'asc' },
  });
  counts = {
    repos: weekRepos.length,
    papers: weekPapers.length,
    stories: weekStories.length,
  };

  if (weekRepos.length === 0 && weekPapers.length === 0 && weekStories.length === 0) {
    console.log('     No repos, papers or stories stored for this week — skipping newsletter.');
    return;
  }
  console.log(
    `     Read back ${weekRepos.length} repos + ${weekPapers.length} papers + ${weekStories.length} stories.`,
  );

  // Translate every source's rows into ONE unified material shape. Adding a
  // data source means one more conversion in lib/digest.ts — this file
  // and the newsletter writer never need to change.
  const items = toDigestItems(weekRepos, weekPapers, weekStories);

  const existingIssue = await prisma.issue.findUnique({ where: { weekOf: week } });
  if (existingIssue && !opts.force && !opts.rebuildIssue) {
    console.log(`     Issue for this week already exists — reusing. Pass --force to rebuild.`);
    const html = buildEmailHtml({ ...existingIssue, weekOf: week });
    if (opts.send) {
      await deliver(existingIssue, html);
    }
    renderMarkdown(existingIssue.markdown);
    console.log('\nDone.\n');
    return;
  }

  const draft = await writeNewsletterFromDigest(items, week);
  aiAnomalies.push(...checkDraftAnomalies(draft));
  // Weekend Build must point at a real repo; fall back to the first one if the
  // model returns a non-buildable id (e.g. a paper) or a hallucinated name.
  const featured =
    weekRepos.find((r) => r.fullName === draft.featuredId) ?? weekRepos[0] ?? null;
  const html = buildEmailHtml({ ...draft, weekOf: week });

  const payload = {
    title: draft.title,
    subtitle: draft.subtitle,
    markdown: draft.markdown,
    html,
    featuredRepoId: featured?.id ?? null,
  };
  const issue = await prisma.issue.upsert({
    where: { weekOf: week },
    create: { slug: week, weekOf: week, ...payload },
    update: payload,
  });
  console.log(`     "${issue.title}"`);
  console.log(`     Weekend Build: ${featured?.fullName ?? '(no repos this week)'}`);

  if (opts.send) {
    await deliver(issue, html);
  }

  // Touch the renderer so malformed markdown surfaces here, not in the UI.
  renderMarkdown(issue.markdown);

  console.log('\nDone. Run `npm run dev` and open /newsletter to read the issue.\n');
}

async function deliver(
  issue: { title: string; subtitle: string; id: string },
  html: string,
): Promise<void> {
  const subscribers = await prisma.subscriber.findMany({
    where: { unsubscribedAt: null },
    select: { email: true },
  });
  const recipients = collectRecipients(
    subscribers.map((s) => s.email),
    process.env.SUBSCRIBERS,
  );
  const result = await sendIssue(
    { title: issue.title, subtitle: issue.subtitle, html },
    recipients,
  );
  if (result.sent > 0) {
    await prisma.issue.update({
      where: { id: issue.id },
      data: { sentAt: new Date(), recipientCount: result.sent },
    });
    console.log(`     Sent to ${result.sent} subscriber(s).`);
  }
}

main()
  .catch((error) => {
    fatalError = error instanceof Error ? error.message : String(error);
    console.error(`\nWeekly dispatcher failed: ${fatalError}\n`);
    process.exitCode = 1;
  })
  .finally(() => {
    writeMetrics(currentMetrics(), process.env);
    return prisma.$disconnect();
  });
