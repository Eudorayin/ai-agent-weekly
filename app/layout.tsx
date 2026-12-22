import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'LearnFromGithub — turn open-source trends into learning opportunities',
  description:
    'What is trending, what you can learn from it, and what you can build this weekend. AI-generated breakdowns of trending GitHub repositories.',
};

/**
 * Static-export root layout. It no longer reads the locale from a cookie; each
 * page renders <SiteChrome locale=...> itself so header/footer match its
 * language. This layout only owns <html>/<body>.
 */
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen">{children}</body>
    </html>
  );
}
