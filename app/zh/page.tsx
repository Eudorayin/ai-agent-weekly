import { SiteChrome } from '@/lib/site-chrome';
import { DashboardBody } from '@/lib/page-bodies';

export default async function DashboardPageZh() {
  return (
    <SiteChrome locale="zh" basePath="/">
      <DashboardBody locale="zh" />
    </SiteChrome>
  );
}
