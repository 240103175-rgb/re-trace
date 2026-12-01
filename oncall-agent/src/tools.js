// Read-only investigation tools the agent can call. None of them changes anything:
// the agent observes, reasons and reports; humans (or the promote workflow) take actions.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const MAX_OUTPUT = 6000;
const clip = (s) => (s.length > MAX_OUTPUT ? `${s.slice(0, MAX_OUTPUT)}\n… (truncated)` : s);
const fmtLabels = (m = {}) =>
  Object.entries(m)
    .filter(([k]) => k !== '__name__')
    .map(([k, v]) => `${k}="${v}"`)
    .join(', ');
const round = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? Number(n.toPrecision(4)) : v;
};

/** Tool schemas, in Anthropic Messages API format. */
export const TOOL_DEFINITIONS = [
  {
    name: 'prometheus_query',
    description:
      'Run a PromQL query against Prometheus. Without range_minutes it is an instant query; with range_minutes it returns min/max/last over that window. ' +
      'Application metrics: retrace_http_request_duration_seconds_{count,bucket,sum} (labels http_route, http_request_method, http_response_status_code), ' +
      'retrace_auth_logins_total{result}, retrace_business_errors_total{error_code,retrace_operation}, retrace_risk_assessments_total{risk_level}, ' +
      'retrace_risk_score_bucket, retrace_cases_created_total, retrace_evidence_added_total{evidence_type}, retrace_entities_created_total{entity_type}, ' +
      'retrace_relationships_created_total, retrace_reports_generated_total, retrace_cases{case_status}, retrace_users. ' +
      'Every series has deployment_environment_name ("development" | "production") and service_version (the deployed git sha).',
    input_schema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'PromQL expression' },
        range_minutes: { type: 'integer', minimum: 1, maximum: 1440, description: 'Optional: look back this many minutes' },
      },
      required: ['query'],
    },
  },
  {
    name: 'loki_query',
    description:
      'Run a LogQL query against Loki and return the newest matching log lines. Application logs: {service_name="retrace-api", deployment_environment_name="production"}. ' +
      'Filter errors with | severity_text="ERROR". Lines are JSON-like records with http.route, http.response.status_code, error.message and trace_id.',
    input_schema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'LogQL query' },
        minutes: { type: 'integer', minimum: 1, maximum: 1440, description: 'Look back window, default 30' },
        limit: { type: 'integer', minimum: 1, maximum: 100, description: 'Max lines, default 30' },
      },
      required: ['query'],
    },
  },
  {
    name: 'tempo_search',
    description:
      'Search traces in Tempo with TraceQL, e.g. { resource.deployment.environment.name = "production" && status = error } or { duration > 1s }. Returns trace ids, root span and duration.',
    input_schema: {
      type: 'object',
      properties: {
        traceql: { type: 'string' },
        minutes: { type: 'integer', minimum: 1, maximum: 1440, description: 'Default 30' },
        limit: { type: 'integer', minimum: 1, maximum: 50, description: 'Default 10' },
      },
      required: ['traceql'],
    },
  },
  {
    name: 'get_trace',
    description: 'Fetch one trace by id and summarise its spans (name, duration, status, key attributes, exception messages).',
    input_schema: { type: 'object', properties: { trace_id: { type: 'string' } }, required: ['trace_id'] },
  },
  {
    name: 'get_runbook',
    description: 'Read the team runbook for an alert (what it means, how to diagnose, safe mitigations, when to escalate).',
    input_schema: { type: 'object', properties: { alertname: { type: 'string' } }, required: ['alertname'] },
  },
  {
    name: 'recent_deployments',
    description:
      'What is deployed where: the version (git sha) each environment reports now, and the latest development deploys and production promotions from GitHub Actions.',
    input_schema: { type: 'object', properties: {} },
  },
];

/**
 * @param {ReturnType<import('./config.js').loadConfig>} config
 * @param {{ fetch?: typeof fetch, now?: () => number }} [deps]
 */
export function createTools(config, { fetch: doFetch = fetch, now = Date.now } = {}) {
  async function getJson(url, init = {}) {
    const res = await doFetch(url, { ...init, signal: AbortSignal.timeout(15_000) });
    const text = await res.text();
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}: ${text.slice(0, 300)}`);
    return text ? JSON.parse(text) : null;
  }

  const tools = {
    async prometheus_query({ query, range_minutes }) {
      const base = config.prometheusUrl;
      if (!range_minutes) {
        const data = await getJson(`${base}/api/v1/query?${new URLSearchParams({ query })}`);
        const result = data.data.result;
        if (data.data.resultType === 'scalar') return `scalar ${round(result[1])}`;
        if (!result.length) return 'No data (empty result).';
        return clip(result.map((r) => `{${fmtLabels(r.metric)}} ${round(r.value[1])}`).join('\n'));
      }
      const end = now() / 1000;
      const start = end - range_minutes * 60;
      const step = Math.max(15, Math.round((range_minutes * 60) / 120));
      const data = await getJson(`${base}/api/v1/query_range?${new URLSearchParams({ query, start, end, step })}`);
      const result = data.data.result;
      if (!result.length) return `No data in the last ${range_minutes} min.`;
      return clip(
        result
          .map((r) => {
            const vals = r.values.map(([, v]) => Number(v)).filter(Number.isFinite);
            const first = vals[0];
            const last = vals.at(-1);
            return `{${fmtLabels(r.metric)}} first=${round(first)} min=${round(Math.min(...vals))} max=${round(Math.max(...vals))} last=${round(last)} (${vals.length} points, step ${step}s)`;
          })
          .join('\n'),
      );
    },

    async loki_query({ query, minutes = 30, limit = 30 }) {
      const endNs = BigInt(Math.round(now())) * 1_000_000n;
      const startNs = endNs - BigInt(minutes) * 60_000_000_000n;
      const params = new URLSearchParams({ query, start: String(startNs), end: String(endNs), limit: String(limit), direction: 'backward' });
      const data = await getJson(`${config.lokiUrl}/loki/api/v1/query_range?${params}`);
      const lines = [];
      for (const stream of data.data.result ?? []) {
        const keep = ['severity_text', 'deployment_environment_name', 'service_version', 'trace_id'];
        const labels = fmtLabels(Object.fromEntries(Object.entries(stream.stream ?? {}).filter(([k]) => keep.includes(k))));
        for (const [ts, line, meta] of stream.values ?? []) {
          const extra = meta && typeof meta === 'object' ? fmtLabels(Object.fromEntries(Object.entries(meta.structuredMetadata ?? meta).filter(([k]) => keep.includes(k)))) : '';
          lines.push({ ts: BigInt(ts), text: `${new Date(Number(BigInt(ts) / 1_000_000n)).toISOString()} ${line} {${[labels, extra].filter(Boolean).join(', ')}}` });
        }
      }
      if (!lines.length) return `No log lines in the last ${minutes} min.`;
      lines.sort((a, b) => (a.ts < b.ts ? 1 : -1));
      return clip(lines.slice(0, limit).map((l) => l.text).join('\n'));
    },

    async tempo_search({ traceql, minutes = 30, limit = 10 }) {
      const end = Math.round(now() / 1000);
      const params = new URLSearchParams({ q: traceql, start: String(end - minutes * 60), end: String(end), limit: String(limit) });
      const data = await getJson(`${config.tempoUrl}/api/search?${params}`);
      const traces = data.traces ?? [];
      if (!traces.length) return `No traces matched in the last ${minutes} min.`;
      return clip(
        traces
          .map((t) => `${t.traceID} ${t.rootServiceName ?? '?'} "${t.rootTraceName ?? '?'}" ${t.durationMs ?? '?'}ms at ${new Date(Number(BigInt(t.startTimeUnixNano ?? 0) / 1_000_000n)).toISOString()}`)
          .join('\n'),
      );
    },

    async get_trace({ trace_id }) {
      if (!/^[0-9a-fA-F]{16,32}$/.test(trace_id)) throw new Error('trace_id must be 16-32 hex characters');
      const data = await getJson(`${config.tempoUrl}/api/traces/${trace_id}`);
      const batches = data.batches ?? data.resourceSpans ?? data.trace?.resourceSpans ?? [];
      const interesting = ['http.route', 'http.response.status_code', 'http.request.method', 'retrace.operation', 'error.code', 'retrace.case_id'];
      const spans = [];
      for (const b of batches) {
        for (const scope of b.scopeSpans ?? b.instrumentationLibrarySpans ?? []) {
          for (const s of scope.spans ?? []) {
            const attrs = Object.fromEntries(
              (s.attributes ?? [])
                .filter((a) => interesting.includes(a.key))
                .map((a) => [a.key, Object.values(a.value ?? {})[0]]),
            );
            const exceptions = (s.events ?? [])
              .filter((e) => e.name === 'exception')
              .map((e) => (e.attributes ?? []).find((a) => a.key === 'exception.message')?.value?.stringValue)
              .filter(Boolean);
            const ms = (Number(BigInt(s.endTimeUnixNano ?? 0) - BigInt(s.startTimeUnixNano ?? 0)) / 1e6).toFixed(1);
            const status = s.status?.code === 2 || s.status?.code === 'STATUS_CODE_ERROR' ? 'ERROR' : 'ok';
            spans.push({ start: BigInt(s.startTimeUnixNano ?? 0), text: `${s.name} ${ms}ms ${status} ${JSON.stringify(attrs)}${exceptions.length ? ` exception: ${exceptions.join(' | ')}` : ''}` });
          }
        }
      }
      if (!spans.length) return 'Trace not found or empty.';
      spans.sort((a, b) => (a.start < b.start ? -1 : 1));
      return clip(spans.map((s) => s.text).join('\n'));
    },

    async get_runbook({ alertname }) {
      if (!/^[A-Za-z0-9_-]+$/.test(alertname)) throw new Error('invalid alert name');
      try {
        return clip(await readFile(join(config.runbookDir, `${alertname}.md`), 'utf8'));
      } catch {
        return `No runbook for ${alertname}. Use general triage: impact, recent change, logs, traces.`;
      }
    },

    async recent_deployments() {
      const out = [];
      try {
        out.push('Versions reporting now (Prometheus):');
        out.push(await tools.prometheus_query({ query: 'count by (deployment_environment_name, service_version) (retrace_users)' }));
        out.push('Version changes in the last 6 h (first seen per version):');
        out.push(await tools.prometheus_query({ query: 'count by (deployment_environment_name, service_version) (retrace_users)', range_minutes: 360 }));
      } catch (err) {
        out.push(`(Prometheus unavailable: ${err.message})`);
      }
      const { token, repository } = config.github;
      if (!token || !repository) {
        out.push('GitHub Actions history: not configured (GITHUB_TOKEN / GITHUB_REPOSITORY).');
        return out.join('\n');
      }
      for (const workflow of ['deploy-dev.yml', 'promote.yml']) {
        try {
          const data = await getJson(`https://api.github.com/repos/${repository}/actions/workflows/${workflow}/runs?per_page=5`, {
            headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'user-agent': 'retrace-oncall-agent' },
          });
          out.push(`${workflow}:`);
          for (const r of data.workflow_runs ?? []) {
            out.push(`  ${r.created_at} ${r.status}/${r.conclusion ?? '-'} sha=${r.head_sha?.slice(0, 7)} by ${r.actor?.login ?? '?'} ${r.html_url}`);
          }
        } catch (err) {
          out.push(`${workflow}: unavailable (${err.message})`);
        }
      }
      return clip(out.join('\n'));
    },
  };

  /** Runs a tool by name; errors become text for the model instead of crashing the loop. */
  async function run(name, input) {
    const fn = tools[name];
    if (!fn) return { ok: false, output: `Unknown tool ${name}` };
    try {
      return { ok: true, output: await fn(input ?? {}) };
    } catch (err) {
      return { ok: false, output: `Tool ${name} failed: ${err.message}` };
    }
  }

  return { run, tools };
}
