import { SiteChrome } from '@/lib/site-chrome';
import { PapersBody } from '@/lib/page-bodies';

export const metadata = {
  title: 'Papers — LearnFromGithub',
  description: 'Fresh arXiv papers, explained: the core idea, what to know first, and one experiment to try.',
};

export default async function PapersPage() {
  return (
    <SiteChrome locale="en" basePath="/papers">
      <PapersBody locale="en" />
    </SiteChrome>
  );
}
