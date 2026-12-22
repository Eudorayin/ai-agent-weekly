import { SiteChrome } from '@/lib/site-chrome';
import { NewsletterIndexBody } from '@/lib/page-bodies';

export const metadata = {
  title: '周刊 — LearnFromGithub',
  description: '每周五分钟，读懂开源圈发生了什么、能学到什么。',
};

export default async function NewsletterIndexZh() {
  return (
    <SiteChrome locale="zh" basePath="/newsletter">
      <NewsletterIndexBody locale="zh" />
    </SiteChrome>
  );
}
