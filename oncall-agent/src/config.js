// Configuration of the on-call agent, from environment variables.
export function loadConfig(env = process.env) {
  return {
    port: Number(env.PORT) || 8080,
    prometheusUrl: (env.PROMETHEUS_URL || 'http://localhost:9090').replace(/\/$/, ''),
    lokiUrl: (env.LOKI_URL || 'http://localhost:3100').replace(/\/$/, ''),
    tempoUrl: (env.TEMPO_URL || 'http://localhost:3200').replace(/\/$/, ''),
    grafanaUrl: (env.GRAFANA_URL || 'http://localhost:3000').replace(/\/$/, ''),
    runbookDir: env.RUNBOOK_DIR || new URL('../../_docs/runbooks', import.meta.url).pathname,
    incidentLog: env.INCIDENT_LOG || 'data/incidents.jsonl',
    stateFile: env.STATE_FILE || (env.INCIDENT_LOG ? env.INCIDENT_LOG.replace(/[^/]+$/, 'state.json') : 'data/state.json'),
    // Optional shared secret: if set, POST /alerts must carry "Authorization: Bearer <token>".
    webhookToken: env.ONCALL_WEBHOOK_TOKEN || '',
    anthropic: {
      apiKey: env.ANTHROPIC_API_KEY || '',
      model: env.ANTHROPIC_MODEL || 'claude-sonnet-5-5',
      baseUrl: (env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com').replace(/\/$/, ''),
      maxSteps: Number(env.AGENT_MAX_STEPS) || 10,
    },
    github: { token: env.GITHUB_TOKEN || '', repository: env.GITHUB_REPOSITORY || '' },
    slackWebhookUrl: env.SLACK_WEBHOOK_URL || '',
  };
}
