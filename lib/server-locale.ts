import { UI, type Locale, type UIStrings } from './locale';

/**
 * Static-export safe locale helper.
 *
 * The previous version read the locale from a cookie via next/headers, which
 * needs a per-request server and breaks static export. For the published
 * snapshot the locale comes from the route (/ = en, /zh = zh), so we resolve
 * strings from an explicit locale argument instead.
 */
export function stringsFor(locale: Locale): { locale: Locale; t: UIStrings } {
  return { locale, t: UI[locale] };
}
