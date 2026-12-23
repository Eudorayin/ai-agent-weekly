/**
 * P2 可观测性与告警测试。
 *
 * 覆盖三类异常判定（采集失败 / AI 输出异常 / 数据量为 0）、指标格式化、
 * webhook 适配，以及无配置与通道失败时的优雅降级（告警绝不阻断主流程）。
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deliveryFailureAnnotation, sendAlert } from '../lib/alert';
import {
  ANOMALY,
  buildAlert,
  detectAnomalies,
  emptyMetrics,
  formatSummary,
  hasBlockingAnomaly,
  hasData,
  HEARTBEAT_MAX_AGE_DAYS,
  heartbeatStatus,
  shouldAlert,
  toJsonLine,
  totalCount,
  webhookPayload,
  writeMetrics,
  type PipelineMetrics,
} from '../lib/observability';

const healthy: PipelineMetrics = {
  week: '2026-W51',
  status: 'success',
  startedAt: '2026-12-21T13:00:00.000Z',
  finishedAt: '2026-12-21T13:04:00.000Z',
  durationMs: 240_000,
  counts: { repos: 10, papers: 10, stories: 5 },
  anomalies: [],
};

describe('指标与异常判定', () => {
  it('totalCount 与 hasData 汇总三类数据源', () => {
    assert.equal(totalCount(healthy.counts), 25);
    assert.equal(hasData(healthy.counts), true);
    assert.equal(totalCount({ repos: 0, papers: 0, stories: 0 }), 0);
    assert.equal(hasData({ repos: 0, papers: 0, stories: 0 }), false);
  });

  it('健康数据不产生异常，也不需要告警', () => {
    assert.deepEqual(detectAnomalies({ counts: healthy.counts }), []);
    assert.equal(shouldAlert(healthy), false);
  });

  it('数据量为 0 触发 NO_DATA 并需要告警', () => {
    const anomalies = detectAnomalies({ counts: { repos: 0, papers: 0, stories: 0 } });
    assert.equal(anomalies.length, 1);
    assert.match(anomalies[0], new RegExp(`^${ANOMALY.NO_DATA}:`));
    assert.equal(shouldAlert({ ...healthy, status: 'failure', anomalies }), true);
  });

  it('采集失败与 AI 输出异常各自带来源信息', () => {
    const anomalies = detectAnomalies({
      counts: { repos: 3, papers: 0, stories: 0 },
      sourceFailures: ['papers: arXiv 503'],
      aiAnomalies: ['empty markdown'],
    });
    assert.equal(anomalies.length, 2);
    assert.match(anomalies[0], /^COLLECTION_FAILED: papers: arXiv 503$/);
    assert.match(anomalies[1], /^AI_OUTPUT_ANOMALY: empty markdown$/);
  });

  it('三类异常可同时出现且 code 稳定', () => {
    const anomalies = detectAnomalies({
      counts: { repos: 0, papers: 0, stories: 0 },
      sourceFailures: ['repos: timeout'],
      aiAnomalies: ['title too long (300)'],
    });
    assert.equal(anomalies.length, 3);
    assert.ok(anomalies.some((a) => a.startsWith(ANOMALY.COLLECTION_FAILED)));
    assert.ok(anomalies.some((a) => a.startsWith(ANOMALY.AI_OUTPUT_ANOMALY)));
    assert.ok(anomalies.some((a) => a.startsWith(ANOMALY.NO_DATA)));
  });

  it('formatSummary 与 toJsonLine 包含条数、耗时与异常数', () => {
    const summary = formatSummary({ ...healthy, anomalies: [`${ANOMALY.NO_DATA}: none`] });
    assert.match(summary, /SUCCESS \(2026-W51\)/);
    assert.match(summary, /Duration: 240000 ms/);
    assert.match(summary, /10 repos \+ 10 papers \+ 5 stories \(25 total\)/);
    assert.match(summary, /Anomalies: 1/);
    assert.match(summary, /NO_DATA: none/);

    const parsed = JSON.parse(toJsonLine(healthy));
    assert.equal(parsed.durationMs, 240_000);
    assert.deepEqual(parsed.counts, healthy.counts);
  });

  it('buildAlert 使用首个异常码作为标题标识并输出结构化 payload', () => {
    const metrics: PipelineMetrics = {
      ...healthy,
      status: 'failure',
      anomalies: [`${ANOMALY.COLLECTION_FAILED}: papers: 503`, `${ANOMALY.NO_DATA}: none`],
      runUrl: 'https://github.com/org/repo/actions/runs/1',
    };
    const alert = buildAlert(metrics);
    assert.match(alert.subject, /FAILURE 2026-W51 \(COLLECTION_FAILED\)/);
    assert.equal(alert.payload.anomalyCount, 2);
    assert.equal(alert.payload.total, 25);
    assert.equal(alert.payload.runUrl, metrics.runUrl);
    assert.match(alert.text, /Anomalies: 2/);
  });

  it('webhookPayload 支持通用、飞书与钉钉格式', () => {
    const alert = buildAlert(healthy);
    assert.equal(webhookPayload(alert, 'generic').event, 'pipeline_alert');
    assert.deepEqual(webhookPayload(alert, 'feishu'), {
      msg_type: 'text',
      content: { text: alert.text },
    });
    assert.deepEqual(webhookPayload(alert, 'dingtalk'), {
      msgtype: 'text',
      text: { content: alert.text },
    });
  });

  it('空标题/空正文/过短 markdown 判定为阻断发布', () => {
    for (const defect of [
      'empty title',
      'empty markdown',
      'markdown suspiciously short (42 chars)',
    ]) {
      const metrics = { ...healthy, anomalies: [`${ANOMALY.AI_OUTPUT_ANOMALY}: ${defect}`] };
      assert.equal(hasBlockingAnomaly(metrics), true, defect);
    }
  });

  it('过长类异常有下游截断兜底，不阻断发布', () => {
    const metrics = {
      ...healthy,
      anomalies: [
        `${ANOMALY.AI_OUTPUT_ANOMALY}: title too long (300)`,
        `${ANOMALY.AI_OUTPUT_ANOMALY}: markdown suspiciously long (60000 chars)`,
      ],
    };
    assert.equal(hasBlockingAnomaly(metrics), false);
  });

  it('非 AI 异常与健康指标不触发发布阻断', () => {
    assert.equal(hasBlockingAnomaly(healthy), false);
    assert.equal(
      hasBlockingAnomaly({ ...healthy, anomalies: [`${ANOMALY.NO_DATA}: none`] }),
      false,
    );
  });

  it('emptyMetrics 在缺少指标文件时给出 WORKFLOW_FAILURE', () => {
    const metrics = emptyMetrics('setup failed');
    assert.equal(metrics.status, 'failure');
    assert.ok(metrics.anomalies[0].startsWith(ANOMALY.WORKFLOW_FAILURE));
    assert.equal(shouldAlert(metrics), true);
  });
});

describe('告警投递与指标落盘', () => {
  it('未配置任何通道时降级为 warning，不抛错', async () => {
    const delivery = await sendAlert(buildAlert(healthy), {});
    assert.equal(delivery.delivered, false);
    assert.deepEqual(delivery.channels, []);
    assert.match(delivery.reason ?? '', /no alert channel configured/);
  });

  it('配置 webhook 时按指定格式 POST 并报告成功', async () => {
    const calls: Array<{ url: string; body: string }> = [];
    const stub = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), body: String(init?.body ?? '') });
      return new Response('ok', { status: 200 });
    }) as unknown as typeof fetch;

    const delivery = await sendAlert(
      buildAlert(healthy),
      {
        ALERT_WEBHOOK_URL: 'https://hooks.example.test/alert',
        ALERT_WEBHOOK_FORMAT: 'feishu',
      },
      stub,
    );
    assert.equal(delivery.delivered, true);
    assert.deepEqual(delivery.channels, ['webhook']);
    assert.equal(calls[0].url, 'https://hooks.example.test/alert');
    assert.equal(JSON.parse(calls[0].body).msg_type, 'text');
  });

  it('webhook 返回错误时记录失败而不抛出', async () => {
    const stub = (async () => new Response('bad', { status: 503 })) as unknown as typeof fetch;
    const delivery = await sendAlert(
      buildAlert(healthy),
      { ALERT_WEBHOOK_URL: 'https://hooks.example.test/alert' },
      stub,
    );
    assert.equal(delivery.delivered, false);
    assert.match(delivery.errors[0], /HTTP 503/);
  });

  it('真实 HTTP 投递到本地 webhook 并收到结构化 JSON', async () => {
    let received: { method?: string; body: Record<string, unknown> } | undefined;
    const server = createServer((req, res) => {
      let body = '';
      req.on('data', (chunk: Buffer) => {
        body += chunk.toString('utf8');
      });
      req.on('end', () => {
        received = { method: req.method, body: JSON.parse(body) as Record<string, unknown> };
        res.writeHead(200, { 'content-type': 'text/plain' });
        res.end('ok');
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('no listening port');

    try {
      const delivery = await sendAlert(buildAlert(healthy), {
        ALERT_WEBHOOK_URL: `http://127.0.0.1:${address.port}/alert`,
      });
      assert.equal(delivery.delivered, true);
      assert.deepEqual(delivery.channels, ['webhook']);
      assert.equal(received?.method, 'POST');
      assert.equal(received?.body.event, 'pipeline_alert');
      assert.equal(received?.body.total, 25);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });

  it('投递失败时生成 ::error:: 注解，让 Actions 页面标红告警通道故障', async () => {
    const stub = (async () => new Response('bad', { status: 503 })) as unknown as typeof fetch;
    const delivery = await sendAlert(
      buildAlert(healthy),
      { ALERT_WEBHOOK_URL: 'https://hooks.example.test/alert' },
      stub,
    );
    const annotation = deliveryFailureAnnotation(delivery);
    assert.ok(annotation, 'failed delivery must produce an annotation');
    assert.match(annotation, /^::error::/);
    assert.match(annotation, /Alert channel failed: webhook: HTTP 503/);
  });

  it('无通道配置时同样标红，注解携带 reason', async () => {
    const delivery = await sendAlert(buildAlert(healthy), {});
    const annotation = deliveryFailureAnnotation(delivery);
    assert.ok(annotation);
    assert.match(annotation, /::error::.*no alert channel configured/);
  });

  it('投递成功时不产生注解，避免噪声遮盖主流程', async () => {
    const stub = (async () => new Response('ok', { status: 200 })) as unknown as typeof fetch;
    const delivery = await sendAlert(
      buildAlert(healthy),
      { ALERT_WEBHOOK_URL: 'https://hooks.example.test/alert' },
      stub,
    );
    assert.equal(deliveryFailureAnnotation(delivery), undefined);
  });

  it('注解对 % CR LF 做百分号编码，保证单行注解不被注入', () => {
    const annotation = deliveryFailureAnnotation({
      delivered: false,
      channels: [],
      errors: ['webhook: bad\nsecond line 100%'],
    });
    assert.ok(annotation);
    assert.match(annotation, /%0A/);
    assert.match(annotation, /100%25/);
    assert.ok(!annotation?.includes('\n'), 'annotation must stay on one line');
  });

  it('writeMetrics 同时写入指标文件与 GitHub step summary', () => {
    const dir = mkdtempSync(join(tmpdir(), 'weekly-metrics-'));
    try {
      const metricsFile = join(dir, '.pipeline-metrics.json');
      const summaryFile = join(dir, 'summary.md');
      writeMetrics(healthy, {
        PIPELINE_METRICS_FILE: metricsFile,
        GITHUB_STEP_SUMMARY: summaryFile,
      });
      assert.deepEqual(JSON.parse(readFileSync(metricsFile, 'utf8')), healthy);
      assert.match(readFileSync(summaryFile, 'utf8'), /25 total/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('心跳新鲜度自检（B2）', () => {
  const now = new Date('2026-12-22T13:00:00.000Z');

  it('默认阈值容忍一次漏跑：7 天前成功仍判健康，超过 10 天判停摆', () => {
    assert.equal(HEARTBEAT_MAX_AGE_DAYS, 10);
    assert.equal(heartbeatStatus('2026-12-15T13:00:00.000Z', now).ok, true);
    assert.equal(heartbeatStatus('2026-12-12T13:00:00.000Z', now).ok, true);
    const stale = heartbeatStatus('2026-12-11T13:00:00.000Z', now);
    assert.equal(stale.ok, false);
    assert.equal(stale.ageDays, 11);
    assert.match(stale.reason, /11 days ago/);
  });

  it('从未成功运行或时间戳损坏时按停摆处理，不伪装成健康', () => {
    for (const value of [null, undefined, '', 'not-a-date']) {
      const status = heartbeatStatus(value, now);
      assert.equal(status.ok, false);
      assert.equal(status.ageDays, null);
    }
  });

  it('支持外部拨测自定义阈值，且未来时间戳不算停摆', () => {
    assert.equal(heartbeatStatus('2026-12-20T13:00:00.000Z', now, 3).ok, true);
    assert.equal(heartbeatStatus('2026-12-18T13:00:00.000Z', now, 3).ok, false);
    assert.equal(heartbeatStatus('2026-12-20T13:00:00.000Z', now, 3).ageDays, 2);
    assert.equal(heartbeatStatus('2026-12-23T13:00:00.000Z', now).ok, true);
  });
});
