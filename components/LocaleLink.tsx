import Link from 'next/link';
import { LOCALES, type Locale } from '@/lib/locale';

const LABELS: Record<Locale, string> = { en: 'EN', zh: '中文' };

/**
 * Static-export safe locale toggle. Instead of a server action writing a
 * cookie, each option is a plain link to that locale's path. The caller passes
 * a function mapping a locale to the equivalent path for the current page.
 */
export function LocaleLink({
  current,
  pathFor,
}: {
  current: Locale;
  pathFor: (locale: Locale) => string;
}) {
  return (
    <div className="flex items-center rounded-lg border border-ink-700 p-0.5">
      {LOCALES.map((locale) => {
        const active = locale === current;
        return (
          <Link
            key={locale}
            href={pathFor(locale)}
            aria-current={active ? 'true' : undefined}
            className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
              active ? 'bg-ink-700 text-mist-100' : 'text-mist-400 hover:text-mist-200'
            }`}
          >
            {LABELS[locale]}
          </Link>
        );
      })}
    </div>
  );
}

/** Prefix a path with /zh for the Chinese locale, leaving English unprefixed. */
export function localizedPath(locale: Locale, base: string): string {
  if (locale === 'en') return base === '/' ? '/' : base;
  return base === '/' ? '/zh' : `/zh${base}`;
}
