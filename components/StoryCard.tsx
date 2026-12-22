import type { StoryView } from '@/lib/db';
import type { UIStrings } from '@/lib/locale';
import { MAX_LIST_ITEMS } from '@/lib/validate';

export function StoryCard({ story, t }: { story: StoryView; t: UIStrings }) {
  // 复用共享阈值：页面展示与周刊出口用同一条规则，改一处即全链路生效。
  const shown = story.takeaways.slice(0, MAX_LIST_ITEMS);
  const extra = story.takeaways.length - shown.length;

  return (
    <article className="rounded-xl border border-ink-800 bg-ink-900 transition-colors hover:border-ink-700">
      <div className="border-b border-ink-800 p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <a
                href={story.url}
                target="_blank"
                rel="noreferrer"
                className="font-medium text-mist-100 hover:text-accent"
              >
                {story.title}
              </a>
              {story.isNew && (
                <span className="rounded-md bg-accent-soft px-2 py-0.5 text-xs font-medium text-accent ring-1 ring-inset ring-accent/20">
                  {t.newThisWeek}
                </span>
              )}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-mist-400">
              <span>{t.points(story.points)}</span>
              <span>{t.comments(story.comments)}</span>
              <span>{t.byAuthor(story.author)}</span>
              <a href={story.hnUrl} target="_blank" rel="noreferrer" className="hover:text-accent">
                {t.readDiscussion} ↗
              </a>
            </div>
          </div>
        </div>

        {story.fellBackToEnglish && t.zhUnavailable && (
          <p className="mt-4 rounded-md border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-xs text-amber-300">
            {t.zhUnavailable}
          </p>
        )}

        <p className="mt-4 text-[0.9375rem] leading-relaxed text-mist-200">{story.summary}</p>

        <div className="mt-5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-mist-400">{t.whyItMatters}</h3>
          <p className="mt-2 text-[0.9375rem] leading-relaxed text-mist-200">{story.whyItMatters}</p>
        </div>
      </div>

      <div className="grid gap-px bg-ink-800 md:grid-cols-2">
        <section className="bg-ink-900 p-6">
          <h3 className="text-sm font-semibold text-mist-100">{t.keyTakeaways}</h3>
          <ul className="mt-4 space-y-1.5">
            {shown.map((item, i) => (
              <li key={i} className="flex gap-2 text-sm text-mist-200">
                <span className="text-mist-400">·</span>
                {item}
              </li>
            ))}
            {extra > 0 && (
              <li className="text-xs text-mist-400">+ {extra} …</li>
            )}
          </ul>
        </section>

        <section className="bg-ink-900 p-6">
          <h3 className="text-sm font-semibold text-mist-100">{t.communityDebate}</h3>
          <p className="mt-3 text-sm leading-relaxed text-mist-300">{story.discussion}</p>
          <h3 className="mt-6 text-sm font-semibold text-mist-100">{t.handOnIdea}</h3>
          <p className="mt-2 font-medium text-mist-100">{story.tryTitle}</p>
          <p className="mt-1 text-sm leading-relaxed text-mist-300">{story.tryDescription}</p>
        </section>
      </div>
    </article>
  );
}
