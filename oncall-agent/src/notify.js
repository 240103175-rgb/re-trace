// Where incident reports go: an append-only JSONL log (always), a GitHub issue per incident and
// Slack (both optional). Resolved alerts comment on and close the incident's issue.
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

export function createNotifier(config, { fetch: doFetch = fetch } = {}) {
  const gh = config.github.token && config.github.repository ? config.github : null;
  let state = { open: {} }; // groupKey -> { id, issueNumber, startedAt }
  let loaded = false;

  async function loadState() {
    if (loaded) return;
    loaded = true;
    try {
      state = JSON.parse(await readFile(config.stateFile, 'utf8'));
    } catch {
      /* first run */
    }
  }
  async function saveState() {
    await mkdir(dirname(config.stateFile), { recursive: true });
    await writeFile(config.stateFile, JSON.stringify(state, null, 2));
  }

  async function github(method, path, body) {
    const res = await doFetch(`https://api.github.com/repos/${gh.repository}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${gh.token}`,
        accept: 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28',
        'user-agent': 'retrace-oncall-agent',
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`GitHub ${method} ${path}: ${res.status} ${(await res.text()).slice(0, 200)}`);
    return res.json();
  }

  async function slack(text) {
    if (!config.slackWebhookUrl) return;
    const res = await doFetch(config.slackWebhookUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`Slack: ${res.status}`);
  }

  const dashboardUrl = (env) => `${config.grafanaUrl}/d/retrace-app?var-env=${encodeURIComponent(env)}`;

  async function record(entry) {
    await mkdir(dirname(config.incidentLog), { recursive: true });
    await appendFile(config.incidentLog, `${JSON.stringify(entry)}\n`);
  }

  return {
    /** A firing incident was triaged. Returns where it was published. */
    async opened(incident, triage) {
      await loadState();
      const published = { issue: null, slack: false, errors: [] };
      const existing = state.open[incident.groupKey];
      const header = `**${incident.alertname}** · ${incident.environment} · ${incident.severity} · triaged by ${triage.model}\n` +
        `Dashboard: ${dashboardUrl(incident.environment)}\n\n`;
      const steps = triage.steps.length
        ? `\n\n<details><summary>Agent investigation (${triage.steps.length} tool calls)</summary>\n\n${triage.steps
            .map((s) => `- \`${s.tool}\` ${JSON.stringify(s.input)}${s.ok ? '' : ' (failed)'}`)
            .join('\n')}\n</details>`
        : '';

      if (gh) {
        try {
          if (existing?.issueNumber) {
            await github('POST', `/issues/${existing.issueNumber}/comments`, { body: `Alert fired again — new triage:\n\n${header}${triage.report}${steps}` });
            published.issue = existing.issueNumber;
          } else {
            const labels = ['incident', `env:${incident.environment}`, `severity:${incident.severity}`, ...(triage.escalate ? ['needs-human'] : [])];
            const issue = await github('POST', '/issues', {
              title: `[${incident.id}] ${incident.environment}: ${incident.alertname}`,
              body: `${header}${triage.report}${steps}\n\n---\n_Opened by the AI on-call agent. It only observes; actions are for humans._`,
              labels,
            });
            published.issue = issue.number;
          }
        } catch (err) {
          published.errors.push(err.message);
        }
      }

      try {
        const firstLine = triage.report.split('\n').find((l) => l.trim() && !l.startsWith('#')) ?? '';
        await slack(
          `${triage.escalate ? ':rotating_light: *Human needed* — ' : ':mag: '}${incident.id} *${incident.alertname}* (${incident.environment}, ${incident.severity})\n${firstLine}` +
            `${published.issue ? `\nIssue: https://github.com/${gh.repository}/issues/${published.issue}` : ''}\nDashboard: ${dashboardUrl(incident.environment)}`,
        );
        published.slack = Boolean(config.slackWebhookUrl);
      } catch (err) {
        published.errors.push(err.message);
      }

      state.open[incident.groupKey] = { id: existing?.id ?? incident.id, issueNumber: published.issue ?? existing?.issueNumber ?? null, startedAt: existing?.startedAt ?? incident.receivedAt };
      await saveState();
      await record({ type: 'triage', at: incident.receivedAt, incident: { ...incident, id: state.open[incident.groupKey].id }, triage, published });
      return published;
    },

    /** All alerts of the group resolved. */
    async resolved(incident) {
      await loadState();
      const open = state.open[incident.groupKey];
      const published = { issue: open?.issueNumber ?? null, slack: false, errors: [] };
      const minutes = open ? Math.round((Date.parse(incident.receivedAt) - Date.parse(open.startedAt)) / 60000) : null;
      const text = `Resolved: ${incident.alertname} in ${incident.environment}${minutes != null ? ` after ~${minutes} min` : ''}.`;
      if (gh && open?.issueNumber) {
        try {
          await github('POST', `/issues/${open.issueNumber}/comments`, { body: `${text} Alertmanager reports the condition is no longer true. Close-out: check the follow-up actions above.` });
          await github('PATCH', `/issues/${open.issueNumber}`, { state: 'closed', state_reason: 'completed' });
        } catch (err) {
          published.errors.push(err.message);
        }
      }
      try {
        await slack(`:white_check_mark: ${open?.id ?? incident.id} ${text}`);
        published.slack = Boolean(config.slackWebhookUrl);
      } catch (err) {
        published.errors.push(err.message);
      }
      delete state.open[incident.groupKey];
      await saveState();
      await record({ type: 'resolved', at: incident.receivedAt, incident: { ...incident, id: open?.id ?? incident.id }, published });
      return published;
    },

    async recent(limit = 50) {
      try {
        const lines = (await readFile(config.incidentLog, 'utf8')).trim().split('\n').filter(Boolean);
        return lines.slice(-limit).map((l) => JSON.parse(l)).reverse();
      } catch {
        return [];
      }
    },
  };
}
