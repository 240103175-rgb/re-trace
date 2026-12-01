// Turns an Alertmanager webhook payload into an incident the agent works on.
import { createHash } from 'node:crypto';

const SEVERITY_ORDER = ['info', 'warning', 'critical'];

/** @returns {object|null} null when the payload is not an Alertmanager webhook */
export function incidentFromWebhook(payload, now = new Date()) {
  if (!payload || typeof payload !== 'object' || !Array.isArray(payload.alerts) || !payload.groupKey) return null;
  const alerts = payload.alerts
    .filter((a) => a && typeof a.labels === 'object')
    .map((a) => ({
      status: a.status === 'resolved' ? 'resolved' : 'firing',
      labels: stringMap(a.labels),
      annotations: stringMap(a.annotations ?? {}),
      startsAt: a.startsAt ?? null,
      endsAt: a.endsAt ?? null,
      generatorURL: a.generatorURL ?? null,
      fingerprint: a.fingerprint ?? null,
    }));
  if (!alerts.length) return null;

  const common = stringMap(payload.commonLabels ?? {});
  const severity = alerts
    .map((a) => a.labels.severity)
    .filter(Boolean)
    .sort((a, b) => SEVERITY_ORDER.indexOf(b) - SEVERITY_ORDER.indexOf(a))[0] ?? 'warning';
  const hash = createHash('sha256').update(String(payload.groupKey)).digest('hex').slice(0, 8);
  const day = now.toISOString().slice(0, 10).replaceAll('-', '');

  return {
    id: `INC-${day}-${hash}`,
    groupKey: String(payload.groupKey),
    status: payload.status === 'resolved' ? 'resolved' : 'firing',
    alertname: common.alertname ?? alerts[0].labels.alertname ?? 'UnknownAlert',
    environment: common.deployment_environment_name ?? alerts[0].labels.deployment_environment_name ?? 'unknown',
    severity,
    summary: payload.commonAnnotations?.summary ?? alerts[0].annotations.summary ?? '',
    alerts,
    receivedAt: now.toISOString(),
  };
}

function stringMap(obj) {
  return Object.fromEntries(
    Object.entries(obj)
      .filter(([, v]) => v != null)
      .map(([k, v]) => [String(k).slice(0, 100), String(v).slice(0, 1000)]),
  );
}
