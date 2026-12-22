import { SiteChrome } from '@/lib/site-chrome';
import { StoriesBody } from '@/lib/page-bodies';

export const metadata = {
  title: 'Hacker News — LearnFromGithub',
  description: 'Front-page tech discussions, explained: what they say, why they matter, and what people argue about.',
};

export default async function StoriesPage() {
  return (
    <SiteChrome locale="en" basePath="/stories">
      <StoriesBody locale="en" />
    </SiteChrome>
  );
}
