/**
 * Hacker News line: collect front_page discussions into the stories section.
 *
 * Collection lives in lib/collect.ts so the unified dispatcher can call it
 * in-process. This is the thin CLI wrapper for running just the HN line.
 *
 * Usage:
 *   npm run stories                         5 front_page stories
 *   npm run stories -- --limit 10            more stories (max 50)
 *   npm run stories -- --force               re-analyze stories already stored
 *   npm run stories -- --no-zh               skip Chinese editions
 */
import { assertCredentials } from '../lib/ai';
import { collectStories } from '../lib/collect';
import { prisma } from '../lib/db';
import { weekOf } from '../lib/week';

type Options = { limit: number; force: boolean; zh: boolean };

function parseArgs(argv: string[]): Options {
  const opts: Options = { limit: 5, force: false, zh: true };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--force') opts.force = true;
    else if (arg === '--no-zh') opts.zh = false;
    else if (arg === '--limit') {
      const value = argv[i + 1];
      const n = Number(value);
      if (!value || !Number.isInteger(n) || n < 1) {
        throw new Error('--limit needs a positive integer');
      }
      opts.limit = n;
      i += 1;
    } else if (arg.startsWith('--')) {
      throw new Error(`Unknown option: ${arg}`);
    }
  }
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const week = weekOf();

  console.log(`\nLearnFromGithub stories (Hacker News) — week of ${week}\n`);

  await assertCredentials();

  console.log('Collecting stories...');
  const result = await collectStories(
    { limit: opts.limit, force: opts.force, zh: opts.zh },
    week,
  );

  console.log(`\nDone. ${result.analyzed} stories analyzed for week of ${week}.`);
  console.log('Run `npm run dev` and open /stories to view.\n');
}

main()
  .catch((error) => {
    console.error(`\nStories pipeline failed: ${error.message}\n`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
