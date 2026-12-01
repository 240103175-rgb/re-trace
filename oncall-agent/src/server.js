// AI on-call agent: receives Alertmanager webhooks and responds to each alert.
//   POST /alerts      Alertmanager webhook (202 immediately, investigation runs in the background)
//   GET  /incidents   recent triage reports (JSON)
//   GET  /healthz
import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { loadConfig } from './config.js';
import { incidentFromWebhook } from './incident.js';
import { createNotifier } from './notify.js';
import { createResponder } from './responder.js';
import { createTools } from './tools.js';

const MAX_BODY = 1024 * 1024;

export function createAgentServer({ config = loadConfig(), fetch: doFetch = fetch, log = console } = {}) {
  const tools = createTools(config, { fetch: doFetch });
  const notifier = createNotifier(config, { fetch: doFetch });
  const responder = createResponder({ config, tools, notifier, fetch: doFetch, log });

  const authorized = (req) => {
    if (!config.webhookToken) return true;
    const got = Buffer.from(req.headers.authorization ?? '');
    const want = Buffer.from(`Bearer ${config.webhookToken}`);
    return got.length === want.length && timingSafeEqual(got, want);
  };

  const send = (res, status, body) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };

  const server = createServer(async (req, res) => {
    try {
      if (req.method === 'GET' && req.url === '/healthz') {
        return send(res, 200, { status: 'ok', mode: config.anthropic.apiKey ? `ai (${config.anthropic.model})` : 'rule-based' });
      }
      if (req.method === 'GET' && req.url?.startsWith('/incidents')) return send(res, 200, await notifier.recent());
      if (req.method === 'POST' && req.url === '/alerts') {
        if (!authorized(req)) return send(res, 401, { error: 'unauthorized' });
        let size = 0;
        const chunks = [];
        for await (const chunk of req) {
          size += chunk.length;
          if (size > MAX_BODY) return send(res, 413, { error: 'payload too large' });
          chunks.push(chunk);
        }
        let payload;
        try {
          payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        } catch {
          return send(res, 400, { error: 'invalid JSON' });
        }
        const incident = incidentFromWebhook(payload);
        if (!incident) return send(res, 400, { error: 'not an Alertmanager webhook payload' });
        responder.submit(incident).catch(() => {}); // errors are logged by the responder
        return send(res, 202, { accepted: incident.id, status: incident.status });
      }
      send(res, 404, { error: 'not found' });
    } catch (err) {
      log.error(`[agent] ${req.method} ${req.url}: ${err.message}`);
      send(res, 500, { error: 'internal error' });
    }
  });
  return { server, responder, tools, notifier };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const config = loadConfig();
  const { server } = createAgentServer({ config });
  server.listen(config.port, () => {
    console.log(`[agent] on-call agent listening on :${config.port} — mode: ${config.anthropic.apiKey ? `AI (${config.anthropic.model})` : 'rule-based (no ANTHROPIC_API_KEY)'}`);
  });
  process.once('SIGTERM', () => server.close(() => process.exit(0)));
}
