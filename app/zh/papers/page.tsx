import { SiteChrome } from '@/lib/site-chrome';
import { PapersBody } from '@/lib/page-bodies';

export const metadata = {
  title: '论文速读 — LearnFromGithub',
  description: '最新 arXiv 论文解读：核心思路、读前要懂、动手验证。',
};

export default async function PapersPageZh() {
  return (
    <SiteChrome locale="zh" basePath="/papers">
      <PapersBody locale="zh" />
    </SiteChrome>
  );
}
