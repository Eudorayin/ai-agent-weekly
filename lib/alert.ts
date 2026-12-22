import { Resend } from 'resend';
import { type AlertMessage, type Env, type WebhookFormat, webhookPayload } from './observability';

export type AlertDelivery = {
  delivered: boolean;
  channels: string[];
  errors: string[];
  reason?: string;
};

const WEBHOOK_FORMATS: WebhookFormat[] = ['generic', 'feishu', 'dingtalk'];

function parseFormat(value: string | undefined): WebhookFormat {
  return WEBHOOK_FORMATS.includes(value as WebhookFormat) ? (value as WebhookFormat) : 'generic';
}

/**
 * Deliver an anomaly alert via webhook and/or email.
 *
 * Designed to never throw: alerting is the last line of defense, so a broken
 * alert channel must not hide the underlying pipeline failure. With no channel
 * configured it degrades to a warning, matching lib/email.ts's dry-run style.
 */
export async function sendAlert(
  alert: AlertMessage,
  env: Env = process.env,
  fetchImpl: typeof fetch = fetch,
): Promise<AlertDelivery> {
  const result: AlertDelivery = { delivered: false, channels: [], errors: [] };
  const webhookUrl = env.ALERT_WEBHOOK_URL?.trim();
  const recipients = (env.ALERT_EMAIL_TO ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (!webhookUrl && recipients.length === 0) {
    result.reason = 'no alert channel configured (set ALERT_WEBHOOK_URL or ALERT_EMAIL_TO)';
    console.warn(`[alert] ${result.reason}`);
    return result;
  }

  if (webhookUrl) {
    try {
      const response = await fetchImpl(webhookUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(webhookPayload(alert, parseFormat(env.ALERT_WEBHOOK_FORMAT))),
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      result.channels.push('webhook');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      result.errors.push(`webhook: ${message}`);
      console.error(`[alert] webhook failed: ${message}`);
    }
  }

  if (recipients.length > 0) {
    const apiKey = env.RESEND_API_KEY;
    if (!apiKey) {
      result.errors.push('email: RESEND_API_KEY is required when ALERT_EMAIL_TO is set');
      console.error('[alert] email skipped: RESEND_API_KEY is required');
    } else {
      try {
        const resend = new Resend(apiKey);
        const { error } = await resend.emails.send({
          from: env.NEWSLETTER_FROM ?? 'LearnFromGithub <newsletter@example.com>',
          to: recipients,
          subject: alert.subject,
          text: alert.text,
        });
        if (error) throw new Error(error.message);
        result.channels.push('email');
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        result.errors.push(`email: ${message}`);
        console.error(`[alert] email failed: ${message}`);
      }
    }
  }

  result.delivered = result.channels.length > 0;
  return result;
}

/**
 * GitHub Actions error annotation for a dead alert channel (issue #7 B1).
 * Kept pure so tests can assert the exact wire format without running the reporter.
 * GitHub requires %, CR and LF to be percent-encoded inside annotation messages.
 * Returns undefined when delivery succeeded, so callers print nothing on the happy path.
 */
export function deliveryFailureAnnotation(delivery: AlertDelivery): string | undefined {
  if (delivery.delivered) return undefined;
  const detail = delivery.reason || delivery.errors.join('; ') || 'unknown delivery failure';
  const encoded = detail.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
  return `::error::[alert] Alert channel failed: ${encoded}`;
}
