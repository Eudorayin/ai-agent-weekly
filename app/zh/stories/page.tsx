import { SiteChrome } from '@/lib/site-chrome';
import { StoriesBody } from '@/lib/page-bodies';

export const metadata = {
  title: 'Hacker News — LearnFromGithub',
  description: '科技热点讨论解读：说了什么、为什么重要、争议在哪。',
};

export default async function StoriesPageZh() {
  return (
    <SiteChrome locale="zh" basePath="/stories">
      <StoriesBody locale="zh" />
    </SiteChrome>
  );
}
