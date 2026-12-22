/**
 * Paper-only pipeline: collect fresh arXiv papers into the research section.
 *
 * Collection lives in lib/collect.ts so the unified dispatcher can call it
 * in-process. This is the thin CLI wrapper for running just the paper line.
 *
 * Usage:
 *   npm run papers                         10 papers from cs.RO (robotics)
 *   npm run papers -- --limit 5             fewer papers
 *   npm run papers -- --category cs.AI      a different arXiv category
 *   npm run papers -- --force               re-analyze papers already stored
 *   npm run papers -- --no-zh               skip Chinese editions
 */
import { assertCredentials } from '../lib/ai';
import { collectPapers } from '../lib/collect';
import { prisma } from '../lib/db';
import { weekOf } from '../lib/week';

type Options = { limit: number; category: string; force: boolean; zh: boolean };

function parseArgs(argv: string[]): Options {
  const opts: Options = { limit: 10, category: 'cs.RO', force: false, zh: true };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--force') opts.force = true;
    else if (arg === '--no-zh') opts.zh = false;
    else if (arg === '--limit' || arg === '--category') {
      const value = argv[i + 1];
      if (!value) throw new Error(`${arg} needs a value`);
      if (arg === '--limit') {
        const n = Number(value);
        if (!Number.isInteger(n) || n < 1) throw new Error(`--limit needs a positive integer`);
        opts.limit = n;
      } else {
        opts.category = value;
      }
      i += 1;
    }
  }
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const week = weekOf();

  console.log(`\nLearnFromGithub papers — week of ${week} (${opts.category})\n`);

  await assertCredentials();

  console.log('Collecting papers...');
  const result = await collectPapers(
    { limit: opts.limit, category: opts.category, force: opts.force, zh: opts.zh },
    week,
  );

  console.log(`\nDone. ${result.analyzed} papers analyzed for week of ${week}.`);
  console.log('Run `npm run dev` and open /papers to view.\n');
}

main()
  .catch((error) => {
    console.error(`\nPaper pipeline failed: ${error.message}\n`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
