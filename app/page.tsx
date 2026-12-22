import { SiteChrome } from '@/lib/site-chrome';
import { DashboardBody } from '@/lib/page-bodies';

export default async function DashboardPage() {
  return (
    <SiteChrome locale="en" basePath="/">
      <DashboardBody locale="en" />
    </SiteChrome>
  );
}
