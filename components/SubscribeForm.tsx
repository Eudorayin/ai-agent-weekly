type Labels = { placeholder: string; button: string; busy: string };

/**
 * Static-export safe subscribe form. The published snapshot has no backend, so
 * the button opens the visitor's mail client with a pre-filled address instead
 * of POSTing to /api/subscribe. The interactive version still lives in the
 * running app (this file is swapped for deploy only).
 */
export function SubscribeForm({ labels }: { labels: Labels }) {
  return (
    <form
      action="mailto:2747659507@qq.com?subject=Subscribe%20LearnFromGithub"
      method="post"
      encType="text/plain"
      className="w-full max-w-md"
    >
      <div className="flex gap-2">
        <label htmlFor="subscribe-email" className="sr-only">
          Email address
        </label>
        <input
          id="subscribe-email"
          name="email"
          type="email"
          required
          placeholder={labels.placeholder}
          className="min-w-0 flex-1 rounded-lg border border-ink-700 bg-ink-850 px-3.5 py-2.5 text-sm text-mist-100 placeholder:text-mist-400 focus:border-accent focus:outline-none"
        />
        <button
          type="submit"
          className="shrink-0 rounded-lg bg-accent px-4 py-2.5 text-sm font-medium text-ink-950 transition-opacity hover:opacity-90"
        >
          {labels.button}
        </button>
      </div>
      <p className="mt-2.5 text-xs text-mist-400">
        {labels.busy === 'Joining…' ? 'Opens your email app to subscribe.' : '将打开邮件应用完成订阅。'}
      </p>
    </form>
  );
}
