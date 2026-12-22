import { SiteChrome } from '@/lib/site-chrome';
import { NewsletterIndexBody } from '@/lib/page-bodies';

export const metadata = {
  title: 'Newsletter — LearnFromGithub',
  description: 'A weekly five-minute read on what shipped in open source and what to learn from it.',
};

export default async function NewsletterIndex() {
  return (
    <SiteChrome locale="en" basePath="/newsletter">
      <NewsletterIndexBody locale="en" />
    </SiteChrome>
  );
}
