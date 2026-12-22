import { PrismaClient } from '@prisma/client';
import type { Locale } from './locale';

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({ log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'] });

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;

/** Fields persisted as JSON strings for SQLite/Postgres portability. */
const JSON_FIELDS = ['technologies', 'tags', 'learnTopics', 'cloneFeatures', 'cloneStack'] as const;

export type RepoRecord = Awaited<ReturnType<typeof prisma.repo.findFirst>>;
type LocaleRecord = Awaited<ReturnType<typeof prisma.repoLocale.findFirst>>;

export type RepoView = Omit<NonNullable<RepoRecord>, (typeof JSON_FIELDS)[number]> & {
  technologies: string[];
  tags: string[];
  learnTopics: string[];
  cloneFeatures: string[];
  cloneStack: string[];
  /** True when the requested locale had no edition and English is shown instead. */
  fellBackToEnglish: boolean;
  /** True when this repo has never appeared in any earlier week. */
  isNew: boolean;
};

function parseList(value: string): string[] {
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

/**
 * Merges a repo with its locale edition when one exists. English content lives
 * on Repo itself and is the fallback, so a missing edition degrades to English
 * rather than to empty fields.
 */
export function toRepoView(
  repo: NonNullable<RepoRecord> & { locales?: NonNullable<LocaleRecord>[] },
  locale: Locale = 'en',
  isNew = false,
): RepoView {
  const edition = locale === 'en' ? null : repo.locales?.find((l) => l.locale === locale);

  return {
    ...repo,
    summary: edition?.summary ?? repo.summary,
    whyItMatters: edition?.whyItMatters ?? repo.whyItMatters,
    learningPath: edition?.learningPath ?? repo.learningPath,
    cloneTitle: edition?.cloneTitle ?? repo.cloneTitle,
    cloneDescription: edition?.cloneDescription ?? repo.cloneDescription,
    cloneTimeEstimate: edition?.cloneTimeEstimate ?? repo.cloneTimeEstimate,
    learnTopics: parseList(edition?.learnTopics ?? repo.learnTopics),
    cloneFeatures: parseList(edition?.cloneFeatures ?? repo.cloneFeatures),
    // Untranslated by design: proper nouns and enum values.
    technologies: parseList(repo.technologies),
    tags: parseList(repo.tags),
    cloneStack: parseList(repo.cloneStack),
    fellBackToEnglish: locale !== 'en' && !edition,
    isNew,
  };
}

// --- Papers ---------------------------------------------------------------

const PAPER_JSON_FIELDS = ['authors', 'concepts', 'trySteps'] as const;

export type PaperRecord = Awaited<ReturnType<typeof prisma.paper.findFirst>>;
type PaperLocaleRecord = Awaited<ReturnType<typeof prisma.paperLocale.findFirst>>;

export type PaperView = Omit<NonNullable<PaperRecord>, (typeof PAPER_JSON_FIELDS)[number]> & {
  authors: string[];
  concepts: string[];
  trySteps: string[];
  titleZh: string | null;
  fellBackToEnglish: boolean;
  isNew: boolean;
};

/** Mirrors toRepoView: English is the fallback, Chinese comes from PaperLocale. */
export function toPaperView(
  paper: NonNullable<PaperRecord> & { locales?: NonNullable<PaperLocaleRecord>[] },
  locale: Locale = 'en',
  isNew = false,
): PaperView {
  const edition = locale === 'en' ? null : paper.locales?.find((l) => l.locale === locale);

  return {
    ...paper,
    titleZh: edition?.titleZh ?? null,
    summary: edition?.summary ?? paper.summary,
    whyItMatters: edition?.whyItMatters ?? paper.whyItMatters,
    coreIdea: edition?.coreIdea ?? paper.coreIdea,
    readingPath: edition?.readingPath ?? paper.readingPath,
    tryTitle: edition?.tryTitle ?? paper.tryTitle,
    tryDescription: edition?.tryDescription ?? paper.tryDescription,
    tryTimeEstimate: edition?.tryTimeEstimate ?? paper.tryTimeEstimate,
    concepts: parseList(edition?.concepts ?? paper.concepts),
    authors: parseList(paper.authors),
    trySteps: parseList(paper.trySteps),
    fellBackToEnglish: locale !== 'en' && !edition,
    isNew,
  };
}

// --- Stories (Hacker News) -------------------------------------------------

const STORY_JSON_FIELDS = ['takeaways'] as const;

export type StoryRecord = Awaited<ReturnType<typeof prisma.story.findFirst>>;
type StoryLocaleRecord = Awaited<ReturnType<typeof prisma.storyLocale.findFirst>>;

export type StoryView = Omit<NonNullable<StoryRecord>, (typeof STORY_JSON_FIELDS)[number]> & {
  takeaways: string[];
  fellBackToEnglish: boolean;
  isNew: boolean;
};

/** Mirrors toPaperView: English is the fallback, Chinese comes from StoryLocale. */
export function toStoryView(
  story: NonNullable<StoryRecord> & { locales?: NonNullable<StoryLocaleRecord>[] },
  locale: Locale = 'en',
  isNew = false,
): StoryView {
  const edition = locale === 'en' ? null : story.locales?.find((l) => l.locale === locale);

  return {
    ...story,
    summary: edition?.summary ?? story.summary,
    whyItMatters: edition?.whyItMatters ?? story.whyItMatters,
    discussion: edition?.discussion ?? story.discussion,
    tryTitle: edition?.tryTitle ?? story.tryTitle,
    tryDescription: edition?.tryDescription ?? story.tryDescription,
    takeaways: parseList(edition?.takeaways ?? story.takeaways),
    fellBackToEnglish: locale !== 'en' && !edition,
    isNew,
  };
}
