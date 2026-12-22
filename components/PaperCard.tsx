import type { PaperView } from '@/lib/db';
import type { UIStrings } from '@/lib/locale';

const DIFFICULTY_STYLES: Record<string, string> = {
  Beginner: 'bg-emerald-500/10 text-emerald-300 ring-emerald-500/20',
  Intermediate: 'bg-amber-500/10 text-amber-300 ring-amber-500/20',
  Advanced: 'bg-rose-500/10 text-rose-300 ring-rose-500/20',
};

function Difficulty({ level, t }: { level: string; t: UIStrings }) {
  const style = DIFFICULTY_STYLES[level] ?? 'bg-ink-800 text-mist-300 ring-ink-600';
  const label = t.difficulty[level as keyof typeof t.difficulty] ?? level;
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${style}`}
    >
      {label}
    </span>
  );
}

export function PaperCard({ paper, t }: { paper: PaperView; t: UIStrings }) {
  return (
    <article className="rounded-xl border border-ink-800 bg-ink-900 transition-colors hover:border-ink-700">
      <div className="border-b border-ink-800 p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <a
                href={paper.url}
                target="_blank"
                rel="noreferrer"
                className="font-semibold text-mist-100 hover:text-accent"
              >
                {paper.titleZh && paper.titleZh !== paper.title ? paper.titleZh : paper.title}
              </a>
              {paper.isNew && (
                <span className="rounded-md bg-accent-soft px-2 py-0.5 text-xs font-medium text-accent ring-1 ring-inset ring-accent/20">
                  {t.newThisWeek}
                </span>
              )}
            </div>
            {paper.titleZh && paper.titleZh !== paper.title && (
              <p className="mt-1 font-mono text-xs leading-relaxed text-mist-400">{paper.title}</p>
            )}
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-mist-400">
              <span className="font-mono">{paper.category}</span>
              <span>{t.byAuthors(paper.authors.slice(0, 3).join(', ') + (paper.authors.length > 3 ? ' et al.' : ''))}</span>
              <a href={paper.pdfUrl} target="_blank" rel="noreferrer" className="hover:text-accent">
                {t.pdf} ↗
              </a>
            </div>
          </div>
          <Difficulty level={paper.difficulty} t={t} />
        </div>

        {paper.fellBackToEnglish && t.zhUnavailable && (
          <p className="mt-4 rounded-md border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-xs text-amber-300">
            {t.zhUnavailable}
          </p>
        )}

        <p className="mt-4 text-[0.9375rem] leading-relaxed text-mist-200">{paper.summary}</p>

        <div className="mt-5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-mist-400">{t.coreIdea}</h3>
          <p className="mt-2 text-[0.9375rem] leading-relaxed text-mist-200">{paper.coreIdea}</p>
        </div>
      </div>

      <div className="grid gap-px bg-ink-800 md:grid-cols-2">
        <section className="bg-ink-900 p-6">
          <h3 className="text-sm font-semibold text-mist-100">{t.concepts}</h3>
          <ul className="mt-4 space-y-1.5">
            {paper.concepts.map((concept) => (
              <li key={concept} className="flex gap-2 text-sm text-mist-200">
                <span className="text-mist-400">·</span>
                {concept}
              </li>
            ))}
          </ul>
          <h3 className="mt-6 text-sm font-semibold text-mist-100">{t.readingPath}</h3>
          <p className="mt-2 text-sm leading-relaxed text-mist-300">{paper.readingPath}</p>
        </section>

        <section className="bg-ink-900 p-6">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-sm font-semibold text-mist-100">{t.tryIt}</h3>
            <span className="text-xs text-mist-400">{paper.tryTimeEstimate}</span>
          </div>
          <p className="mt-3 font-medium text-mist-100">{paper.tryTitle}</p>
          <p className="mt-2 text-sm leading-relaxed text-mist-300">{paper.tryDescription}</p>
          <ul className="mt-4 space-y-1.5">
            {paper.trySteps.map((step, i) => (
              <li key={i} className="flex gap-2 text-sm text-mist-200">
                <span className="text-mist-400">{i + 1}.</span>
                {step}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </article>
  );
}
