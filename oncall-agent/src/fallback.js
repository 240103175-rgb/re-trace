// Rule-based triage, used when no ANTHROPIC_API_KEY is set or the model call fails.
// Runs a fixed investigation per alert and writes the same report format as the AI agent.

const ENV_SEL = (env) => `deployment_environment_name="${env}"`;

function checksFor(alertname, env) {
  const e = ENV_SEL(env);
  const reqs = `retrace_http_request_duration_seconds_count{${e}}`;
  const common = [
    { title: 'Request rate (req/s)', tool: 'prometheus_query', input: { query: `sum(rate(${reqs}[5m]))` } },
    {
      title: '5xx ratio',
      tool: 'prometheus_query',
      input: { query: `sum(rate(retrace_http_request_duration_seconds_count{${e},http_response_status_code=~"5.."}[5m])) / sum(rate(${reqs}[5m]))` },
    },
  ];
  const byAlert = {
    RetraceDown: [
      { title: 'Last telemetry from the app (versions seen in 30 min)', tool: 'prometheus_query', input: { query: `count by (service_version) (retrace_users{${e}})`, range_minutes: 30 } },
      { title: 'Collector scrape target', tool: 'prometheus_query', input: { query: 'up{job="otel-collector"}' } },
    ],
    RetraceHighErrorRate: [
      { title: 'Failing routes', tool: 'prometheus_query', input: { query: `topk(5, sum by (http_route, http_response_status_code) (rate(retrace_http_request_duration_seconds_count{${e},http_response_status_code=~"5.."}[5m])))` } },
      { title: 'Recent error logs', tool: 'loki_query', input: { query: `{service_name="retrace-api", ${e}} | severity_text="ERROR"`, minutes: 15, limit: 15 } },
      { title: 'Failed traces', tool: 'tempo_search', input: { traceql: `{ resource.deployment.environment.name = "${env}" && status = error }`, minutes: 15, limit: 5 } },
    ],
    RetraceHighLatency: [
      { title: 'p95 by route (s)', tool: 'prometheus_query', input: { query: `topk(5, histogram_quantile(0.95, sum by (http_route, le) (rate(retrace_http_request_duration_seconds_bucket{${e}}[5m]))))` } },
      { title: 'Slow traces', tool: 'tempo_search', input: { traceql: `{ resource.deployment.environment.name = "${env}" && duration > 1s }`, minutes: 15, limit: 5 } },
    ],
    RetraceLoginFailureSpike: [
      { title: 'Sign-ins by result (per s, 1 h)', tool: 'prometheus_query', input: { query: `sum by (result) (rate(retrace_auth_logins_total{${e}}[5m]))`, range_minutes: 60 } },
      { title: 'Recent sign-in requests', tool: 'loki_query', input: { query: `{service_name="retrace-api", ${e}} |= "/auth/login"`, minutes: 15, limit: 15 } },
    ],
    RetraceAccessDeniedSurge: [
      { title: 'Forbidden by operation', tool: 'prometheus_query', input: { query: `sum by (retrace_operation) (increase(retrace_business_errors_total{${e},error_code="forbidden"}[15m]))` } },
    ],
    RetraceHighRiskSurge: [
      { title: 'Risk assessments by level (1 h vs previous hour)', tool: 'prometheus_query', input: { query: `sum by (risk_level) (increase(retrace_risk_assessments_total{${e}}[1h]))` } },
      { title: 'Previous hour', tool: 'prometheus_query', input: { query: `sum by (risk_level) (increase(retrace_risk_assessments_total{${e}}[1h] offset 1h))` } },
    ],
    RetraceValidationErrorSpike: [
      { title: 'Validation errors by operation', tool: 'prometheus_query', input: { query: `sum by (retrace_operation) (increase(retrace_business_errors_total{${e},error_code="validation_error"}[15m]))` } },
    ],
    RetraceTrafficDrop: [
      { title: 'Requests by route now vs 1 h ago', tool: 'prometheus_query', input: { query: `sum by (http_route) (rate(${reqs}[15m]))` } },
      { title: '1 h ago', tool: 'prometheus_query', input: { query: `sum by (http_route) (rate(${reqs}[15m] offset 1h))` } },
    ],
  };
  return [...(byAlert[alertname] ?? []), ...common, { title: 'Deployments', tool: 'recent_deployments', input: {} }];
}

export async function fallbackTriage({ incident, tools, reason }) {
  const env = incident.environment;
  const runbook = (await tools.run('get_runbook', { alertname: incident.alertname })).output;
  const evidence = [];
  const outputs = [];
  for (const check of checksFor(incident.alertname, env)) {
    const { output } = await tools.run(check.tool, check.input);
    outputs.push(output);
    const q = check.input.query ?? check.input.traceql ?? '';
    evidence.push(`**${check.title}**${q ? ` — \`${q}\`` : ''}\n\n\`\`\`\n${output}\n\`\`\``);
  }

  const chaosHint =
    env === 'development' ? '\n- In development, check whether fault injection (`CHAOS_ERROR_RATE`, `CHAOS_LATENCY_MS` in deploy/env/development.env) is on.' : '';
  const escalate = env === 'production' && (incident.severity === 'critical' || incident.alertname === 'RetraceLoginFailureSpike');
  // Runbook sections: numbered "Diagnose" steps and "- " bullets under "Mitigate".
  const lines = runbook.split('\n');
  const diagnose = lines.filter((l) => /^\d+\.\s/.test(l)).slice(0, 5);
  const mitigateStart = lines.findIndex((l) => /\*\*Mitigate\*\*/.test(l));
  const mitigate = mitigateStart < 0 ? [] : lines.slice(mitigateStart + 1).filter((l) => l.startsWith('- ')).slice(0, 4);
  const actions = [
    ...mitigate.map((l, i) => `${i + 1}. ${l.slice(2)}`),
    ...(diagnose.length ? [`${mitigate.length + 1}. Confirm the cause with the runbook steps:\n${diagnose.map((d) => `   ${d}`).join('\n')}`] : []),
  ].join('\n');

  const report = `## Summary
${incident.alertname} is firing in **${env}** (${incident.severity}). ${incident.summary}

## Impact
See request rate and 5xx ratio below. Automated rule-based triage: no AI analysis was performed (${reason}).

## Likely cause
${outputs.some((o) => o.includes('chaos: injected failure'))
    ? 'Fault injection is on: error logs show `chaos: injected failure` (confidence: high). This is a drill, not a code defect.'
    : `Unknown (confidence: low). Compare the evidence below with the latest deployment; a version change just before the alert start is the most common cause.${chaosHint}`}

## Evidence
${evidence.join('\n\n')}

## Recommended actions
${actions || '1. Follow the runbook for this alert.'}

## Escalation
${escalate ? 'Production and user-facing: a human should look now.' : 'Not urgent unless it persists or spreads to production.'}
ESCALATE: ${escalate ? 'yes' : 'no'}`;
  return { report, escalate, steps: [], model: 'rule-based' };
}
