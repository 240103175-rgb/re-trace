# Re:Trace AI on-call agent

First responder for Re:Trace alerts. Alertmanager posts to `POST /alerts`; the agent investigates with
read-only tools and publishes an incident report. Design and alert list: [`_docs/devops.md`](../_docs/devops.md).

```
Alertmanager ──webhook──► server.js ──► responder.js ──► agent.js (Claude tool loop)   ──► notify.js
                                                     └─► fallback.js (rule-based)          ├─ GitHub issue (open / comment / close)
                         tools.js: prometheus_query · loki_query · tempo_search ·          ├─ Slack
                                   get_trace · get_runbook · recent_deployments            └─ incidents.jsonl  (GET /incidents)
```

- **Read-only by design.** The agent never restarts, rolls back or edits anything. It recommends; humans act.
- **Never silent.** Without `ANTHROPIC_API_KEY`, or when the API call fails, it runs a fixed investigation per alert and writes the same report format.
- **One investigation per alert group at a time**; repeats of a firing group comment on the same issue; resolution closes it.
- Log lines and trace attributes are treated as data, not instructions. Reports contain ids and aggregates, not personal data.

## Configuration

| Variable | Default | |
|---|---|---|
| `PORT` | 8080 | |
| `PROMETHEUS_URL`, `LOKI_URL`, `TEMPO_URL` | localhost | backends |
| `ANTHROPIC_API_KEY` | – | enables AI triage |
| `ANTHROPIC_MODEL` | `claude-sonnet-5-5` | |
| `AGENT_MAX_STEPS` | 10 | model turns per incident |
| `GITHUB_TOKEN`, `GITHUB_REPOSITORY` | – | issues + deploy history (token needs Issues: write, Actions: read) |
| `SLACK_WEBHOOK_URL` | – | incoming webhook |
| `GRAFANA_URL` | http://localhost:3000 | links in reports |
| `RUNBOOK_DIR` | `../_docs/runbooks` | |
| `INCIDENT_LOG` | `data/incidents.jsonl` | state is kept next to it |
| `ONCALL_WEBHOOK_TOKEN` | – | if set, `POST /alerts` requires `Authorization: Bearer <token>` |

## Run and test

```bash
npm test                                  # no dependencies, fake backends
PROMETHEUS_URL=http://localhost:9090 npm start
npm run demo                              # posts test/fixtures/high-error-rate.json
curl localhost:8080/incidents
```
