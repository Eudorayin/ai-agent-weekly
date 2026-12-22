import { SiteChrome } from '@/lib/site-chrome';
import { IssueBody, allIssueSlugs } from '@/lib/page-bodies';

type Props = { params: Promise<{ slug: string }> };

/** Tell static export which issue pages to pre-render. */
export async function generateStaticParams() {
  const slugs = await allIssueSlugs();
  return slugs.map((slug) => ({ slug }));
}

export const dynamicParams = false;

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  return { title: `${slug} — LearnFromGithub` };
}

export default async function IssuePage({ params }: Props) {
  const { slug } = await params;
  return (
    <SiteChrome locale="en" basePath={`/newsletter/${slug}`}>
      <IssueBody slug={slug} locale="en" />
    </SiteChrome>
  );
}
