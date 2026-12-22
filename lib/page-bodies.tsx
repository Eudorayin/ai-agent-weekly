import Link from 'next/link';
import { notFound } from 'next/navigation';
import { localizedPath } from '@/components/LocaleLink';
import { RepoCard } from '@/components/RepoCard';
import { PaperCard } from '@/components/PaperCard';
import { StoryCard } from '@/components/StoryCard';
import { SubscribeForm } from '@/components/SubscribeForm';
import { prisma, toRepoView, toPaperView, toStoryView } from '@/lib/db';
import { stringsFor } from '@/lib/server-locale';
import { renderMarkdown } from '@/lib/markdown';
import { formatWeek } from '@/lib/week';
import type { Locale } from '@/lib/locale';

/* ---------------- Dashboard ---------------- */
async function latestRepoWeek(): Promise<string | null> {
  const latest = await prisma.repo.findFirst({ orderBy: { weekOf: 'desc' }, select: { weekOf: true } });
  return latest?.weekOf ?? null;
}

export async function DashboardBody({ locale }: { locale: Locale }) {
  const { t } = stringsFor(locale);
  const week = await latestRepoWeek();
  const seenBefore = week
    ? new Set(
        (
          await prisma.repo.findMany({
            where: { weekOf: { lt: week } },
            select: { fullName: true },
          })
        ).map((r) => r.fullName),
      )
    : new Set<string>();
  const repos = week
    ? (
        await prisma.repo.findMany({
          where: { weekOf: week },
          orderBy: { rank: 'asc' },
          include: { locales: true },
        })
      ).map((repo) => toRepoView(repo, locale, !seenBefore.has(repo.fullName)))
    : [];
  const issue = week ? await prisma.issue.findUnique({ where: { weekOf: week } }) : null;

  return (
    <div className="mx-auto max-w-content px-6">
      <section className="border-b border-ink-800 py-16">
        <h1 className="max-w-prose text-5xl font-semibold leading-[1.12] tracking-tight text-mist-100 sm:text-6xl">
          {t.heroTitle}
        </h1>
        <p className="mt-5 max-w-prose text-lg leading-relaxed text-mist-300">{t.heroBody}</p>
        <div className="mt-8">
          <SubscribeForm
            labels={{
              placeholder: t.subscribePlaceholder,
              button: t.subscribeButton,
              busy: t.subscribeBusy,
            }}
          />
        </div>
      </section>

      {/* 板块入口：让「论文 / 资讯 / 周刊」一眼可见 */}
      <section className="border-b border-ink-800 py-10">
        <h2 className="mb-5 text-sm font-semibold uppercase tracking-wider text-mist-400">
          {t.exploreSections}
        </h2>
        <div className="grid gap-4 md:grid-cols-3">
          {[
            { href: '/papers', icon: '▤', label: t.navPapers, desc: t.sectionCards.papers, tone: 'accent' },
            { href: '/stories', icon: '◈', label: t.navStories, desc: t.sectionCards.stories, tone: 'plain' },
            { href: '/newsletter', icon: '✉', label: t.navNewsletter, desc: t.sectionCards.newsletter, tone: 'plain' },
          ].map((card) => (
            <Link
              key={card.href}
              href={localizedPath(locale, card.href)}
              className="group rounded-xl border border-ink-800 bg-ink-900 p-5 transition-all hover:-translate-y-0.5 hover:border-accent/40 hover:bg-ink-850"
            >
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent-soft text-lg text-accent">
                  {card.icon}
                </span>
                <span className="text-lg font-semibold text-mist-100 group-hover:text-accent">
                  {card.label}
                </span>
                <span className="ml-auto text-mist-400 transition-transform group-hover:translate-x-1">→</span>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-mist-300">{card.desc}</p>
            </Link>
          ))}
        </div>
      </section>

      {week ? (
        <>
          <section className="flex flex-wrap items-end justify-between gap-4 py-10">
            <div>
              <h2 className="text-2xl font-semibold tracking-tight text-mist-100">{t.thisWeek}</h2>
              <p className="mt-1.5 text-sm text-mist-400">
                {formatWeek(week)} · {t.projects(repos.length)}
              </p>
            </div>
            {issue && (
              <Link
                href={`${locale === 'zh' ? '/zh' : ''}/newsletter/${issue.slug}`}
                className="text-sm text-accent hover:underline"
              >
                {t.readIssue}
              </Link>
            )}
          </section>

          <div className="space-y-6 pb-8">
            {repos.map((repo) => (
              <RepoCard key={repo.id} repo={repo} t={t} />
            ))}
          </div>
        </>
      ) : (
        <section className="py-20">
          <div className="max-w-prose rounded-xl border border-ink-800 bg-ink-900 p-8">
            <h2 className="text-xl font-semibold text-mist-100">{t.emptyTitle}</h2>
          </div>
        </section>
      )}
    </div>
  );
}

/* ---------------- Papers ---------------- */
async function latestPaperWeek(): Promise<string | null> {
  const latest = await prisma.paper.findFirst({ orderBy: { weekOf: 'desc' }, select: { weekOf: true } });
  return latest?.weekOf ?? null;
}

export async function PapersBody({ locale }: { locale: Locale }) {
  const { t } = stringsFor(locale);
  const week = await latestPaperWeek();
  const seenBefore = week
    ? new Set(
        (
          await prisma.paper.findMany({
            where: { weekOf: { lt: week } },
            select: { arxivId: true },
          })
        ).map((p) => p.arxivId),
      )
    : new Set<string>();
  const papers = week
    ? (
        await prisma.paper.findMany({
          where: { weekOf: week },
          orderBy: { rank: 'asc' },
          include: { locales: true },
        })
      ).map((paper) => toPaperView(paper, locale, !seenBefore.has(paper.arxivId)))
    : [];

  return (
    <div className="mx-auto max-w-content px-6 py-16">
      <section className="border-b border-ink-800 pb-10">
        <h1 className="max-w-prose text-5xl font-semibold leading-[1.12] tracking-tight text-mist-100 sm:text-6xl">
          {t.navPapers}
        </h1>
        <p className="mt-5 max-w-prose text-lg leading-relaxed text-mist-300">{t.heroBody}</p>
      </section>

      {week ? (
        <>
          <section className="flex flex-wrap items-end justify-between gap-4 py-10">
            <div>
              <h2 className="text-2xl font-semibold tracking-tight text-mist-100">{t.thisWeek}</h2>
              <p className="mt-1.5 text-sm text-mist-400">
                {formatWeek(week)} · {t.projects(papers.length)}
              </p>
            </div>
            <a
              href="https://arxiv.org/list/cs.RO/recent"
              target="_blank"
              rel="noreferrer"
              className="text-sm text-accent hover:underline"
            >
              arXiv cs.RO ↗
            </a>
          </section>

          <div className="space-y-6 pb-8">
            {papers.map((paper) => (
              <PaperCard key={paper.id} paper={paper} t={t} />
            ))}
          </div>
        </>
      ) : (
        <section className="py-20">
          <p className="text-mist-400">{t.emptyPapers}</p>
        </section>
      )}
    </div>
  );
}

/* ---------------- Stories ---------------- */
async function latestStoryWeek(): Promise<string | null> {
  const latest = await prisma.story.findFirst({ orderBy: { weekOf: 'desc' }, select: { weekOf: true } });
  return latest?.weekOf ?? null;
}

export async function StoriesBody({ locale }: { locale: Locale }) {
  const { t } = stringsFor(locale);
  const week = await latestStoryWeek();
  const seen = week
    ? new Set(
        (
          await prisma.story.findMany({
            where: { weekOf: { lt: week } },
            select: { objectId: true },
          })
        ).map((s) => s.objectId),
      )
    : new Set<string>();
  const stories = week
    ? (
        await prisma.story.findMany({
          where: { weekOf: week },
          orderBy: { rank: 'asc' },
          include: { locales: true },
        })
      ).map((story) => toStoryView(story, locale, !seen.has(story.objectId)))
    : [];

  return (
    <div className="mx-auto max-w-content px-6 py-16">
      <section className="border-b border-ink-800 pb-10">
        <h1 className="max-w-prose text-5xl font-semibold leading-[1.12] tracking-tight text-mist-100 sm:text-6xl">
          {t.navStories}
        </h1>
        <p className="mt-5 max-w-prose text-lg leading-relaxed text-mist-300">{t.heroBody}</p>
      </section>

      {week ? (
        <>
          <section className="flex flex-wrap items-end justify-between gap-4 py-10">
            <div>
              <h2 className="text-2xl font-semibold tracking-tight text-mist-100">{t.thisWeek}</h2>
              <p className="mt-1.5 text-sm text-mist-400">
                {formatWeek(week)} · {t.projects(stories.length)}
              </p>
            </div>
            <a
              href="https://news.ycombinator.com/"
              target="_blank"
              rel="noreferrer"
              className="text-sm text-accent hover:underline"
            >
              Hacker News ↗
            </a>
          </section>

          <div className="space-y-6 pb-8">
            {stories.map((story) => (
              <StoryCard key={story.id} story={story} t={t} />
            ))}
          </div>
        </>
      ) : (
        <section className="py-20">
          <p className="text-mist-400">{t.emptyStories}</p>
        </section>
      )}
    </div>
  );
}

/* ---------------- Newsletter index ---------------- */
export async function NewsletterIndexBody({ locale }: { locale: Locale }) {
  const { t } = stringsFor(locale);
  const issues = await prisma.issue.findMany({ orderBy: { weekOf: 'desc' } });
  const base = locale === 'zh' ? '/zh' : '';
  return (
    <div className="mx-auto max-w-prose px-6 py-16">
      <h1 className="text-3xl font-semibold tracking-tight text-mist-100">{t.navNewsletter}</h1>
      <p className="mt-4 text-[1.0625rem] leading-relaxed text-mist-300">{t.heroBody}</p>

      <div className="mt-8">
        <SubscribeForm
          labels={{
            placeholder: t.subscribePlaceholder,
            button: t.subscribeButton,
            busy: t.subscribeBusy,
          }}
        />
      </div>

      <div className="mt-14">
        {issues.length === 0 ? (
          <p className="text-mist-400">{t.emptyTitle}</p>
        ) : (
          <ul className="divide-y divide-ink-800">
            {issues.map((issue) => (
              <li key={issue.id} className="py-5">
                <Link href={`${base}/newsletter/${issue.slug}`} className="group block">
                  <p className="text-xs uppercase tracking-wider text-mist-400">
                    {formatWeek(issue.weekOf)}
                  </p>
                  <h2 className="mt-1.5 text-lg font-medium text-mist-100 group-hover:text-accent">
                    {issue.title}
                  </h2>
                  <p className="mt-1 text-sm text-mist-300">{issue.subtitle}</p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/* ---------------- Newsletter issue ---------------- */
export async function IssueBody({ slug, locale }: { slug: string; locale: Locale }) {
  const issue = await prisma.issue.findUnique({
    where: { slug },
    include: { featuredRepo: true },
  });
  if (!issue) notFound();
  const base = locale === 'zh' ? '/zh' : '';
  return (
    <article className="mx-auto max-w-prose px-6 py-16">
      <Link href={`${base}/newsletter`} className="text-sm text-mist-400 hover:text-mist-200">
        &larr; {locale === 'zh' ? '所有周刊' : 'All issues'}
      </Link>

      <p className="mt-8 text-xs uppercase tracking-wider text-mist-400">{formatWeek(issue.weekOf)}</p>
      <h1 className="mt-2 text-3xl font-semibold leading-tight tracking-tight text-mist-100">
        {issue.title}
      </h1>
      <p className="mt-3 text-lg text-mist-300">{issue.subtitle}</p>

      <div
        className="prose-issue mt-10"
        dangerouslySetInnerHTML={{ __html: renderMarkdown(issue.markdown) }}
      />

      {issue.featuredRepo && (
        <aside className="mt-12 rounded-xl border border-accent/20 bg-accent-soft/30 p-6">
          <p className="text-xs font-semibold uppercase tracking-wider text-accent">
            {locale === 'zh' ? '本周末动手做' : "This week's Weekend Build"}
          </p>
          <h2 className="mt-2 text-lg font-medium text-mist-100">{issue.featuredRepo.cloneTitle}</h2>
          <p className="mt-2 text-[0.9375rem] leading-relaxed text-mist-200">
            {issue.featuredRepo.cloneDescription}
          </p>
          <p className="mt-4 text-sm text-mist-400">
            {locale === 'zh' ? '灵感来自' : 'Inspired by'}{' '}
            <a
              href={issue.featuredRepo.url}
              target="_blank"
              rel="noreferrer"
              className="font-mono text-accent hover:underline"
            >
              {issue.featuredRepo.fullName}
            </a>{' '}
            · {issue.featuredRepo.cloneTimeEstimate}
          </p>
        </aside>
      )}

      <div className="mt-12 border-t border-ink-800 pt-8">
        <Link href={`${base}/`} className="text-sm text-accent hover:underline">
          {locale === 'zh' ? '浏览主页所有项目 →' : 'Explore every project on the dashboard →'}
        </Link>
      </div>
    </article>
  );
}

/** All issue slugs, used by generateStaticParams for the [slug] route. */
export async function allIssueSlugs(): Promise<string[]> {
  const issues = await prisma.issue.findMany({ select: { slug: true } });
  return issues.map((i) => i.slug);
}
