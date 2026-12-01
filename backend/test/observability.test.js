// Telemetry wiring: config per environment, domain metrics, route templates, health check.
// Uses a recording fake meter, so it runs without an OpenTelemetry SDK or collector.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createMetrics, instrumentServices, routeOf } from '../src/observability/metrics.js';
import { DEMO_PASSWORD } from '../src/domain/seedData.js';
import { NOW, setup } from './helpers.js';

function fakeMeter() {
  const points = [];
  const instrument = (name) => ({
    add: (value, attrs = {}) => points.push({ name, value, attrs }),
    record: (value, attrs = {}) => points.push({ name, value, attrs }),
  });
  return {
    points,
    find: (name) => points.filter((p) => p.name === name),
    createCounter: instrument,
    createHistogram: instrument,
    createObservableGauge: (name) => ({ name }),
    addBatchObservableCallback: () => {},
  };
}

describe('config', () => {
  it('defaults to development with demo data and no fault injection', () => {
    const c = loadConfig({});
    assert.equal(c.appEnv, 'development');
    assert.equal(c.seedDemoData, true);
    assert.equal(c.chaosErrorRate, 0);
  });

  it('production never seeds by default and ignores fault injection', () => {
    const c = loadConfig({ APP_ENV: 'production', CHAOS_ERROR_RATE: '0.5', CHAOS_LATENCY_MS: '900' });
    assert.equal(c.isProduction, true);
    assert.equal(c.seedDemoData, false);
    assert.equal(c.chaosErrorRate, 0);
    assert.equal(c.chaosLatencyMs, 0);
  });

  it('NODE_ENV=production maps to the production environment', () => {
    assert.equal(loadConfig({ NODE_ENV: 'production' }).appEnv, 'production');
  });

  it('rejects unknown environments', () => {
    assert.throws(() => loadConfig({ APP_ENV: 'staging' }), /APP_ENV/);
  });
});

describe('domain metrics', () => {
  let ctx, meter, svc;
  before(async () => {
    ctx = await setup();
    meter = fakeMeter();
    svc = instrumentServices(ctx.svc, createMetrics(meter));
  });
  after(() => ctx.repo.close());

  it('counts successful and failed sign-ins without changing behaviour', async () => {
    const ok = await svc.login({ email: 'aigerim@retrace.test', password: DEMO_PASSWORD });
    assert.ok(ok.token);
    await assert.rejects(svc.login({ email: 'aigerim@retrace.test', password: 'wrong-password' }), { code: 'invalid_credentials' });
    const logins = meter.find('retrace.auth.logins').map((p) => p.attrs.result);
    assert.deepEqual(logins, ['success', 'failure']);
    assert.deepEqual(meter.find('retrace.business.errors').at(-1).attrs, { 'error.code': 'invalid_credentials', 'retrace.operation': 'login' });
  });

  it('labels evidence by type and risk by level', async () => {
    const created = await svc.createEvidence(ctx.users.aigerim, ctx.job.id, { type: 'link', content: 'https://example.test/offer' });
    assert.equal(created.type, 'link');
    assert.deepEqual(meter.find('retrace.evidence.added').at(-1).attrs, { 'evidence.type': 'link', 'evidence.verification': 'unverified' });

    const risk = await svc.risk(ctx.users.aigerim, ctx.job.id);
    assert.deepEqual(meter.find('retrace.risk.assessments').at(-1).attrs, { 'risk.level': risk.level });
    assert.equal(meter.find('retrace.risk.score').at(-1).value, risk.score);
  });

  it('counts access denials by error code', async () => {
    await assert.rejects(svc.createCase(ctx.users.daniyar, {}), { code: 'validation_error' });
    await assert.rejects(svc.adminStats(ctx.users.daniyar), { code: 'forbidden' });
    const codes = meter.find('retrace.business.errors').map((p) => p.attrs['error.code']);
    assert.ok(codes.includes('validation_error'));
    assert.ok(codes.includes('forbidden'));
  });
});

describe('route templates', () => {
  it('never uses raw ids', () => {
    assert.equal(routeOf({ route: { path: '/cases/:caseId' }, originalUrl: '/api/v1/cases/17' }), '/api/v1/cases/:caseId');
    assert.equal(routeOf({ originalUrl: '/api/v1/nope/42' }), 'unmatched');
    assert.equal(routeOf({ originalUrl: '/cases/17' }), 'static');
  });
});

describe('HTTP telemetry and health', () => {
  let ctx, server, base, meter;
  before(async () => {
    ctx = await setup();
    meter = fakeMeter();
    const app = createApp({ repo: ctx.repo, now: () => NOW, meter, config: loadConfig({ APP_ENV: 'development', APP_VERSION: 'test-sha' }) });
    await new Promise((resolve) => (server = app.listen(0, resolve)));
    base = `http://localhost:${server.address().port}`;
  });
  after(async () => {
    server.close();
    await ctx.repo.close();
  });

  it('reports environment and version on /healthz', async () => {
    const res = await fetch(`${base}/healthz`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'ok');
    assert.equal(body.environment, 'development');
    assert.equal(body.version, 'test-sha');
  });

  it('records request duration by route template and status', async () => {
    const { token } = await (await fetch(`${base}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'aigerim@retrace.test', password: DEMO_PASSWORD }),
    })).json();
    await fetch(`${base}/api/v1/cases/${ctx.job.id}`, { headers: { authorization: `Bearer ${token}` } });
    await fetch(`${base}/api/v1/cases/${ctx.job.id}`); // 401
    await new Promise((r) => setTimeout(r, 20)); // 'finish' fires after the response is flushed

    const points = meter.find('retrace.http.request.duration');
    const caseCalls = points.filter((p) => p.attrs['http.route'] === '/api/v1/cases/:caseId');
    assert.ok(caseCalls.some((p) => p.attrs['http.response.status_code'] === 200));
    assert.ok(points.some((p) => p.attrs['http.response.status_code'] === 401));
    assert.ok(points.every((p) => !String(p.attrs['http.route']).match(/\/\d+/)), 'no raw ids in route labels');
    assert.ok(points.every((p) => p.value >= 0));
  });
});
