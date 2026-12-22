import { appendFileSync, writeFileSync } from 'node:fs';
import { weekOf } from './week';

export type PipelineStatus = 'success' | 'failure';

export type PipelineCounts = {
  repos: number;
  papers: number;
  stories: number;
};

export type PipelineMetrics = {
  week: string;
  status: PipelineStatus;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  counts: PipelineCounts;
  anomalies: string[];
  error?: string;
  runUrl?: string;
};

export type AnomalyInput = {
  counts: PipelineCounts;
  sourceFailures?: string[];
  aiAnomalies?: string[];
};

export type AlertMessage = {
  subject: string;
  text: string;
  payload: Record<string, unknown>;
};

export type WebhookFormat = 'generic' | 'feishu' | 'dingtalk';

/** Minimal env shape so helpers accept both process.env and plain test objects. */
export type Env = Record<string, string | undefined>;

/** Anomaly codes are stable strings so logs and alerts can be filtered by code. */
export const ANOMALY = {
  NO_DATA: 'NO_DATA',
  COLLECTION_FAILED: 'COLLECTION_FAILED',
  AI_OUTPUT_ANOMALY: 'AI_OUTPUT_ANOMALY',
  WORKFLOW_FAILURE: 'WORKFLOW_FAILURE',
} as const;

export function totalCount(counts: PipelineCounts): number {
  return counts.repos + counts.papers + counts.stories;
}

export function hasData(counts: PipelineCounts): boolean {
  return totalCount(counts) > 0;
}

export function detectAnomalies(input: AnomalyInput): string[] {
  const anomalies: string[] = [];

  for (const failure of input.sourceFailures ?? []) {
    anomalies.push(`${ANOMALY.COLLECTION_FAILED}: ${failure}`);
  }
  for (const issue of input.aiAnomalies ?? []) {
    anomalies.push(`${ANOMALY.AI_OUTPUT_ANOMALY}: ${issue}`);
  }
  if (!hasData(input.counts)) {
    anomalies.push(`${ANOMALY.NO_DATA}: 0 repos, 0 papers, 0 stories collected`);
  }

  return anomalies;
}

export function emptyMetrics(error?: string): PipelineMetrics {
  const now = new Date().toISOString();
  return {
    week: weekOf(),
    status: error ? 'failure' : 'success',
    startedAt: now,
    finishedAt: now,
    durationMs: 0,
    counts: { repos: 0, papers: 0, stories: 0 },
    anomalies: error ? [`${ANOMALY.WORKFLOW_FAILURE}: ${error}`] : [],
    ...(error ? { error } : {}),
    ...runUrlFromEnv(process.env),
  };
}

export function runUrlFromEnv(env: Env): { runUrl?: string } {
  const { GITHUB_SERVER_URL, GITHUB_REPOSITORY, GITHUB_RUN_ID } = env;
  if (GITHUB_SERVER_URL && GITHUB_REPOSITORY && GITHUB_RUN_ID) {
    return { runUrl: `${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}` };
  }
  return {};
}

export function shouldAlert(metrics: PipelineMetrics): boolean {
  return metrics.status === 'failure' || metrics.anomalies.length > 0;
}

/**
 * Severe AI output defects that must block publishing (issue #7 B4).
 * "宁可不发，也不发坏版本": an empty or near-empty draft must not replace the
 * last good site. Cosmetic issues (too long) are truncated downstream and do
 * not block; only empty/short content is treated as blocking.
 */
const BLOCKING_AI_DEFECTS = [
  'empty title',
  'empty markdown',
  'markdown suspiciously short',
] as const;

export function hasBlockingAnomaly(metrics: PipelineMetrics): boolean {
  const prefix = `${ANOMALY.AI_OUTPUT_ANOMALY}:`;
  return metrics.anomalies.some(
    (anomaly) =>
      anomaly.startsWith(prefix) &&
      BLOCKING_AI_DEFECTS.some((defect) => anomaly.includes(defect)),
  );
}

export function formatSummary(metrics: PipelineMetrics): string {
  const lines = [
    `AI Agent Weekly pipeline — ${metrics.status.toUpperCase()} (${metrics.week})`,
    `Duration: ${metrics.durationMs} ms`,
    `Collected: ${metrics.counts.repos} repos + ${metrics.counts.papers} papers + ${metrics.counts.stories} stories (${totalCount(metrics.counts)} total)`,
    `Anomalies: ${metrics.anomalies.length}`,
  ];
  if (metrics.anomalies.length > 0) {
    for (const anomaly of metrics.anomalies) lines.push(`  - ${anomaly}`);
  }
  if (metrics.error) lines.push(`Error: ${metrics.error}`);
  if (metrics.runUrl) lines.push(`Run: ${metrics.runUrl}`);
  return lines.join('\n');
}

export function toJsonLine(metrics: PipelineMetrics): string {
  return JSON.stringify(metrics);
}

export function buildAlert(metrics: PipelineMetrics): AlertMessage {
  const summary = formatSummary(metrics);
  const firstCode = metrics.anomalies[0]?.split(':')[0] ?? ANOMALY.WORKFLOW_FAILURE;
  return {
    subject: `[AI Agent Weekly] ${metrics.status.toUpperCase()} ${metrics.week} (${firstCode})`,
    text: summary,
    payload: {
      source: 'ai-agent-weekly',
      event: 'pipeline_alert',
      status: metrics.status,
      week: metrics.week,
      startedAt: metrics.startedAt,
      finishedAt: metrics.finishedAt,
      durationMs: metrics.durationMs,
      counts: metrics.counts,
      total: totalCount(metrics.counts),
      anomalyCount: metrics.anomalies.length,
      anomalies: metrics.anomalies,
      ...(metrics.error ? { error: metrics.error } : {}),
      ...(metrics.runUrl ? { runUrl: metrics.runUrl } : {}),
      summary,
    },
  };
}

/** Shape the alert for common Chinese team webhooks without extra dependencies. */
export function webhookPayload(
  alert: AlertMessage,
  format: WebhookFormat = 'generic',
): Record<string, unknown> {
  if (format === 'feishu') {
    return { msg_type: 'text', content: { text: alert.text } };
  }
  if (format === 'dingtalk') {
    return { msgtype: 'text', text: { content: alert.text } };
  }
  return alert.payload;
}

/**
 * Persist metrics for the always-on alert job and the GitHub Actions summary.
 * Both sinks are optional so local runs work without any GitHub context.
 */
export function writeMetrics(metrics: PipelineMetrics, env: Env = process.env): void {
  console.log(`\n--- pipeline metrics ---\n${formatSummary(metrics)}\n---\n`);

  if (env.PIPELINE_METRICS_FILE) {
    writeFileSync(env.PIPELINE_METRICS_FILE, `${toJsonLine(metrics)}\n`, 'utf8');
  }
  if (env.GITHUB_STEP_SUMMARY) {
    appendFileSync(env.GITHUB_STEP_SUMMARY, `\n\`\`\`text\n${formatSummary(metrics)}\n\`\`\`\n`, 'utf8');
  }
}
