// Glue: incident in -> investigation (AI or rule-based) -> notifications out.
import { runAgent } from './agent.js';
import { fallbackTriage } from './fallback.js';

export function createResponder({ config, tools, notifier, fetch: doFetch = fetch, log = console }) {
  const inFlight = new Map(); // groupKey -> Promise (one investigation per alert group at a time)

  async function investigate(incident) {
    if (!config.anthropic.apiKey) return fallbackTriage({ incident, tools, reason: 'ANTHROPIC_API_KEY is not set' });
    try {
      return await runAgent({ incident, tools, anthropic: config.anthropic, fetch: doFetch });
    } catch (err) {
      log.error(`[agent] ${incident.id}: AI triage failed, falling back to rules: ${err.message}`);
      return fallbackTriage({ incident, tools, reason: `AI triage failed: ${err.message}` });
    }
  }

  async function handle(incident) {
    if (incident.status === 'resolved') {
      const published = await notifier.resolved(incident);
      log.log(`[agent] ${incident.id} resolved (${incident.alertname}, ${incident.environment})`);
      return { incident, published };
    }
    log.log(`[agent] ${incident.id} firing: ${incident.alertname} (${incident.environment}, ${incident.severity}) — investigating`);
    const triage = await investigate(incident);
    const published = await notifier.opened(incident, triage);
    log.log(`[agent] ${incident.id} triaged by ${triage.model}: escalate=${triage.escalate} issue=${published.issue ?? '-'}${published.errors.length ? ` errors=${published.errors.join('; ')}` : ''}`);
    return { incident, triage, published };
  }

  /** Queues the incident behind any running investigation of the same alert group. */
  function submit(incident) {
    const previous = inFlight.get(incident.groupKey) ?? Promise.resolve();
    const next = previous
      .catch(() => {})
      .then(() => handle(incident))
      .catch((err) => {
        log.error(`[agent] ${incident.id}: ${err.stack ?? err.message}`);
        throw err;
      })
      .finally(() => {
        if (inFlight.get(incident.groupKey) === next) inFlight.delete(incident.groupKey);
      });
    inFlight.set(incident.groupKey, next);
    return next;
  }

  return { submit, handle, investigate };
}
