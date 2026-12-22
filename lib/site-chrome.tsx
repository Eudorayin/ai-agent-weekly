import Link from 'next/link';
import { LocaleLink, localizedPath } from '@/components/LocaleLink';
import { stringsFor } from '@/lib/server-locale';
import type { Locale } from '@/lib/locale';

/**
 * Shared header/footer chrome for both static locales. The root layout owns
 * <html>/<body>; this component renders header/main/footer and takes the active
 * locale plus the current base path so the locale toggle links to the
 * equivalent page in the other language.
 */
export function SiteChrome({
  locale,
  basePath,
  children,
}: {
  locale: Locale;
  basePath: string;
  children: React.ReactNode;
}) {
  const { t } = stringsFor(locale);
  const pathFor = (target: Locale) => localizedPath(target, basePath);

  const navItems = [
    { href: '/', label: t.navDashboard, icon: '▦', match: (p: string) => p === '/' || p === '' },
    { href: '/papers', label: t.navPapers, icon: '▤', match: (p: string) => p.startsWith('/papers') },
    { href: '/stories', label: t.navStories, icon: '◈', match: (p: string) => p.startsWith('/stories') },
    { href: '/newsletter', label: t.navNewsletter, icon: '✉', match: (p: string) => p.startsWith('/newsletter') },
  ];

  return (
    <>
      <header className="border-b border-ink-800 bg-ink-950/95 backdrop-blur">
        <div className="mx-auto max-w-content px-6">
          {/* 品牌行：logo + 语言切换 */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-5">
            <Link href={localizedPath(locale, '/')} className="group flex items-baseline gap-3">
              <span className="text-2xl font-semibold tracking-tight text-mist-100 sm:text-[1.7rem]">
                LearnFromGithub
              </span>
              <span className="hidden text-sm text-mist-400 transition-colors group-hover:text-mist-300 md:inline">
                {t.tagline}
              </span>
            </Link>
            <LocaleLink current={locale} pathFor={pathFor} />
          </div>

          {/* 导航标签栏：清晰的四个入口，当前页高亮 */}
          <nav className="-mb-px mt-4 flex flex-wrap gap-1" aria-label={t.navDashboard}>
            {navItems.map((item) => {
              const active = item.match(basePath);
              const showDot = item.href === '/papers';
              return (
                <Link
                  key={item.href}
                  href={localizedPath(locale, item.href)}
                  aria-current={active ? 'page' : undefined}
                  className={`relative inline-flex items-center gap-2 rounded-t-lg border-b-2 px-4 py-2.5 text-[0.9375rem] font-medium transition-colors ${
                    active
                      ? 'border-accent bg-ink-850 text-mist-100'
                      : 'border-transparent text-mist-300 hover:border-ink-600 hover:bg-ink-900 hover:text-mist-100'
                  }`}
                >
                  <span aria-hidden className="text-base leading-none opacity-80">
                    {item.icon}
                  </span>
                  {item.label}
                  {showDot && (
                    <span className="ml-0.5 rounded bg-accent-soft px-1.5 py-0.5 text-[0.65rem] font-semibold text-accent">
                      NEW
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>
        </div>
      </header>

      <main>{children}</main>

      <footer className="mt-24 border-t border-ink-800">
        <div className="mx-auto max-w-content px-6 py-10 text-sm text-mist-400">
          <p>{t.footerDisclaimer}</p>
        </div>
      </footer>
    </>
  );
}
