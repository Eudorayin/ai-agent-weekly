/**
 * Always-on alert reporter for the weekly pipeline.
 *
 * Runs in a job with `if: always()`, so it also fires when the collection,
 * build or deploy step died before run-weekly.ts could write its metrics file.
 * Exits 0 on purpose: a failed alert channel must not mask the real failure.
 */
import { readFileSync } from 'node:fs';
import { deliveryFailureAnnotation, sendAlert } from '../lib/alert';
import {
  ANOMALY,
  buildAlert,
  emptyMetrics,
  formatSummary,
  shouldAlert,
  type PipelineMetrics,
} from '../lib/observability';

function loadMetrics(file: string | undefined): PipelineMetrics | undefined {
  if (!file) return undefined;
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as PipelineMetrics;
    if (typeof parsed.status !== 'string' || !Array.isArray(parsed.anomalies)) return undefined;
    return parsed;
  } catch {
    return undefined;
  }
}

async function main() {
  const metrics = loadMetrics(process.env.PIPELINE_METRICS_FILE) ?? emptyMetrics();
  const jobResults = (process.env.PIPELINE_JOB_RESULTS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const badResult = jobResults.find((r) => r === 'failure' || r === 'cancelled');

  if (badResult) {
    metrics.status = 'failure';
    // run-weekly.ts may already have logged the same workflow failure.
    if (!metrics.anomalies.some((a) => a.startsWith(`${ANOMALY.WORKFLOW_FAILURE}:`))) {
      metrics.anomalies.push(`${ANOMALY.WORKFLOW_FAILURE}: pipeline job ended with ${badResult}`);
    }
  }

  console.log(formatSummary(metrics));

  if (!shouldAlert(metrics)) {
    console.log('[alert] Pipeline succeeded with no anomalies — no alert sent.');
    return;
  }

  const delivery = await sendAlert(buildAlert(metrics), process.env);
  if (delivery.delivered) {
    console.log(`[alert] Delivered via ${delivery.channels.join(', ')}.`);
  } else {
    // Surface the dead channel on the Actions page without failing the job:
    // the reporter must not mask the pipeline's own success/failure verdict.
    const annotation = deliveryFailureAnnotation(delivery);
    if (annotation) console.log(annotation);
  }
}

main().catch((error) => {
  // Never fail the workflow because of the reporter itself.
  console.error(`[alert] Reporter error: ${error instanceof Error ? error.message : String(error)}`);
});
