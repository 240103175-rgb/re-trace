import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { parseEscalation, runAgent } from '../src/agent.js';
import { loadConfig } from '../src/config.js';
import { fallbackTriage } from '../src/fallback.js';
import { incidentFromWebhook } from '../src/incident.js';
import { createAgentServer } from '../src/server.js';
import { createTools } from '../src/tools.js';

const fixture = JSON.parse(await readFile(new URL('./fixtures/high-error-rate.json', import.meta.url), 'utf8'));
const NOW = Date.parse('2026-12-01T12:05:00Z');
const quiet = { log() {}, error() {} };

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** Fake backends: Prometheus, Loki, Tempo, GitHub, Slack, Anthropic. Records every call. */
function fakeWorld({ claude = [] } = {}) {
  const calls = [];
  const claudeQueue = [...claude];
  const fetchFn = async (url, init = {}) => {
    const u = new URL(url);
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ url: u, method: init.method ?? 'GET', headers: init.headers ?? {}, body });
    if (u.pathname === '/v1/messages') {
      const next = claudeQueue.shift();
      if (!next) return json({ error: 'no more scripted responses' }, 400);
      return typeof next === 'function' ? next(body) : json(next);
    }
    if (u.pathname === '/api/v1/query') {
      return json({ status: 'success', data: { resultType: 'vector', result: [{ metric: { deployment_environment_name: 'development', http_route: '/api/v1/cases' }, value: [NOW / 1000, '0.31'] }] } });
    }
    if (u.pathname === '/api/v1/query_range') {
      return json({ status: 'success', data: { resultType: 'matrix', result: [{ metric: { service_version: 'abc1234' }, values: [[1, '1'], [2, '1']] }] } });
    }
    if (u.pathname === '/loki/api/v1/query_range') {
      return json({ status: 'success', data: { resultType: 'streams', result: [{ stream: { severity_text: 'ERROR' }, values: [[`${BigInt(NOW) * 1_000_000n}`, '{"msg":"unhandled error","error.message":"chaos: injected failure"}']] }] } });
    }
    if (u.pathname === '/api/search') return json({ traces: [{ traceID: 'abcdef0123456789', rootServiceName: 'retrace-api', rootTraceName: 'GET /api/v1/cases', durationMs: 12, startTimeUnixNano: String(BigInt(NOW) * 1_000_000n) }] });
    if (u.hostname === 'api.github.com' && u.pathname.endsWith('/issues') && init.method === 'POST') return json({ number: 42 }, 201);
    if (u.hostname === 'api.github.com') return json({ ok: true, workflow_runs: [] });
    if (u.hostname === 'hooks.slack.test') return new Response('ok');
    return json({ error: `unexpected ${url}` }, 404);
  };
  return { fetch: fetchFn, calls };
}

async function testConfig(extra = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'oncall-'));
  return loadConfig({
    PROMETHEUS_URL: 'http://prometheus:9090',
    LOKI_URL: 'http://loki:3100',
    TEMPO_URL: 'http://tempo:3200',
    INCIDENT_LOG: join(dir, 'incidents.jsonl'),
    RUNBOOK_DIR: new URL('../../_docs/runbooks', import.meta.url).pathname,
    ...extra,
  });
}

describe('incident from Alertmanager webhook', () => {
  it('normalises alerts, environment and severity', () => {
    const inc = incidentFromWebhook(fixture, new Date(NOW));
    assert.match(inc.id, /^INC-20261201-[0-9a-f]{8}$/);
    assert.equal(inc.status, 'firing');
    assert.equal(inc.alertname, 'RetraceHighErrorRate');
    assert.equal(inc.environment, 'development');
    assert.equal(inc.severity, 'critical');
    assert.equal(inc.alerts.length, 1);
  });

  it('rejects other payloads', () => {
    assert.equal(incidentFromWebhook({ hello: 'world' }), null);
    assert.equal(incidentFromWebhook({ groupKey: 'x', alerts: [] }), null);
  });
});

describe('AI agent loop', () => {
  it('calls tools the model asks for, feeds results back, and returns the report', async () => {
    const config = await testConfig({ ANTHROPIC_API_KEY: 'test-key' });
    const world = fakeWorld({
      claude: [
        {
          stop_reason: 'tool_use',
          content: [
            { type: 'text', text: 'Reading the runbook and checking the error ratio.' },
            { type: 'tool_use', id: 'tu_1', name: 'get_runbook', input: { alertname: 'RetraceHighErrorRate' } },
            { type: 'tool_use', id: 'tu_2', name: 'prometheus_query', input: { query: 'sum(rate(x[5m]))' } },
          ],
        },
        (body) => {
          const results = body.messages.at(-1).content;
          assert.equal(results[0].type, 'tool_result');
          assert.equal(results[0].tool_use_id, 'tu_1');
          assert.match(results[0].content, /RetraceHighErrorRate/);
          assert.match(results[1].content, /0\.31/);
          return json({
            stop_reason: 'end_turn',
            content: [{ type: 'text', text: '## Summary\n31% of requests fail in development.\n## Escalation\nDev only.\nESCALATE: no' }],
          });
        },
      ],
    });
    const tools = createTools(config, { fetch: world.fetch, now: () => NOW });
    const out = await runAgent({ incident: incidentFromWebhook(fixture, new Date(NOW)), tools, anthropic: config.anthropic, fetch: world.fetch });

    assert.match(out.report, /31% of requests fail/);
    assert.equal(out.escalate, false);
    assert.deepEqual(out.steps.map((s) => s.tool), ['get_runbook', 'prometheus_query']);
    const first = world.calls.find((c) => c.url.pathname === '/v1/messages');
    assert.equal(first.headers['x-api-key'], 'test-key');
    assert.equal(first.headers['anthropic-version'], '2023-06-01');
    assert.equal(first.body.model, 'claude-sonnet-5-5');
    assert.ok(first.body.tools.some((t) => t.name === 'loki_query'));
  });

  it('withholds tools on the last step so a report is always produced', async () => {
    const config = await testConfig({ ANTHROPIC_API_KEY: 'k', AGENT_MAX_STEPS: '2' });
    const world = fakeWorld({
      claude: [
        { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't', name: 'recent_deployments', input: {} }] },
        (body) => {
          assert.equal(body.tools, undefined);
          return json({ stop_reason: 'end_turn', content: [{ type: 'text', text: '## Summary\nok\nESCALATE: yes' }] });
        },
      ],
    });
    const out = await runAgent({ incident: incidentFromWebhook(fixture), tools: createTools(config, { fetch: world.fetch }), anthropic: config.anthropic, fetch: world.fetch });
    assert.equal(out.escalate, true);
  });

  it('defaults escalation to critical production alerts when the model does not say', () => {
    assert.equal(parseEscalation('no marker', { environment: 'production', severity: 'critical' }), true);
    assert.equal(parseEscalation('no marker', { environment: 'development', severity: 'critical' }), false);
  });
});

describe('rule-based fallback', () => {
  it('investigates with fixed queries and writes the same report sections', async () => {
    const config = await testConfig();
    const world = fakeWorld();
    const incident = incidentFromWebhook(fixture, new Date(NOW));
    const out = await fallbackTriage({ incident, tools: createTools(config, { fetch: world.fetch, now: () => NOW }), reason: 'test' });
    for (const section of ['## Summary', '## Impact', '## Likely cause', '## Evidence', '## Recommended actions', '## Escalation']) {
      assert.ok(out.report.includes(section), section);
    }
    assert.match(out.report, /chaos: injected failure/);
    assert.match(out.report, /CHAOS_ERROR_RATE/);
    assert.match(out.report, /ESCALATE: no/); // development
    assert.equal(out.model, 'rule-based');
  });
});

describe('webhook server', () => {
  async function start(extra) {
    const config = await testConfig({ GITHUB_TOKEN: 'gh-token', GITHUB_REPOSITORY: 'owner/repo', SLACK_WEBHOOK_URL: 'https://hooks.slack.test/x', ...extra });
    const world = fakeWorld();
    const agent = createAgentServer({ config, fetch: world.fetch, log: quiet });
    await new Promise((r) => agent.server.listen(0, r));
    const base = `http://localhost:${agent.server.address().port}`;
    const post = (body, headers = {}) => fetch(`${base}/alerts`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
    return { config, world, agent, base, post, stop: () => agent.server.close() };
  }

  it('opens an issue for a firing alert and closes it when resolved', async () => {
    const t = await start();
    try {
      const res = await t.post(fixture);
      assert.equal(res.status, 202);
      const { accepted } = await res.json();
      await t.agent.responder.submit(incidentFromWebhook(fixture)).catch(() => {}); // wait for the queue
      const created = t.world.calls.find((c) => c.url.hostname === 'api.github.com' && c.method === 'POST' && c.url.pathname === '/repos/owner/repo/issues');
      assert.ok(created, 'issue created');
      assert.match(created.body.title, /RetraceHighErrorRate/);
      assert.ok(created.body.labels.includes('env:development'));
      assert.ok(t.world.calls.some((c) => c.url.hostname === 'hooks.slack.test'));

      await t.post({ ...fixture, status: 'resolved', alerts: fixture.alerts.map((a) => ({ ...a, status: 'resolved' })) });
      await t.agent.responder.submit(incidentFromWebhook({ ...fixture, status: 'resolved' })).catch(() => {});
      assert.ok(t.world.calls.some((c) => c.method === 'PATCH' && c.url.pathname === '/repos/owner/repo/issues/42' && c.body.state === 'closed'));

      const incidents = await (await fetch(`${t.base}/incidents`)).json();
      assert.ok(incidents.some((i) => i.type === 'triage' && i.incident.id === accepted));
    } finally {
      t.stop();
    }
  });

  it('rejects bad payloads and enforces the optional token', async () => {
    const t = await start({ ONCALL_WEBHOOK_TOKEN: 's3cret' });
    try {
      assert.equal((await t.post(fixture)).status, 401);
      assert.equal((await t.post({ nope: true }, { authorization: 'Bearer s3cret' })).status, 400);
      assert.equal((await t.post(fixture, { authorization: 'Bearer s3cret' })).status, 202);
      assert.equal((await fetch(`${t.base}/healthz`)).status, 200);
    } finally {
      t.stop();
    }
  });
});
