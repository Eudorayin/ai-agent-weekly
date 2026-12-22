import { SiteChrome } from '@/lib/site-chrome';
import { IssueBody, allIssueSlugs } from '@/lib/page-bodies';

type Props = { params: Promise<{ slug: string }> };

export async function generateStaticParams() {
  const slugs = await allIssueSlugs();
  return slugs.map((slug) => ({ slug }));
}

export const dynamicParams = false;

export default async function IssuePageZh({ params }: Props) {
  const { slug } = await params;
  return (
    <SiteChrome locale="zh" basePath={`/newsletter/${slug}`}>
      <IssueBody slug={slug} locale="zh" />
    </SiteChrome>
  );
}
