# DevOps and observability

How Re:Trace is built, released to two environments, observed with OpenTelemetry, alerted on, and
answered by an AI on-call agent.

```
 push to main ──► CI ──► Deploy to development (auto) ──► app-dev  ─┐
                              │ image sha-<commit>, tag development  │   OTLP    ┌─► Tempo (traces) ──┐
                              ▼                                       ├─────────►│ Collector ─► Prometheus ─► Alertmanager ─► AI on-call agent ─► GitHub issue / Slack
 Actions ▸ Promote to production (manual + approval) ──► app-prod ──┘           └─► Loki (logs) ─────┘        │
         same image re-tagged production, smoke test, auto-rollback                         Grafana dashboard ◄┘
```

## 1. Environments

| | development | production |
|---|---|---|
| Container | `app-dev` (port 3201) | `app-prod` (port 3202) |
| Image tag | `development` (+ `sha-<commit>`) | `production` (+ the same `sha-<commit>`) |
| Config | `deploy/env/development.env` | `deploy/env/production.env` |
| Database | volume `dev-data`, `retrace-development.db` | volume `prod-data`, `retrace-production.db` |
| Demo accounts | seeded (`SEED_DEMO_DATA=true`) | never seeded |
| Fault injection | `CHAOS_ERROR_RATE`, `CHAOS_LATENCY_MS` allowed | forced off in code (`backend/src/config.js`) |
| Log level | debug | info |
| How it changes | automatically after CI passes on `main` | only by the manual promotion workflow |
| GitHub environment | `development` | `production` (add required reviewers) |

Both run the **same image**; `APP_ENV` selects behaviour. Every span, metric and log carries
`deployment.environment.name` and `service.version` (the git sha), so dashboards, alerts and the agent
always know which environment and which build they look at. `GET /healthz` returns both.

## 2. CI/CD

| Workflow | Trigger | What it does |
|---|---|---|
| `ci.yml` | every push / PR | tests (Node 22, 24), OpenAPI validation, frontend build, on-call agent tests, `promtool`/`amtool`/collector/compose validation, Docker build |
| `deploy-dev.yml` | CI succeeded on `main` (or run by hand for any branch) | builds the image once, pushes `ghcr.io/<repo>:sha-<commit>` and `:development`, deploys `app-dev`, smoke-tests `/healthz` for the new version |
| `promote.yml` | **manual** (`workflow_dispatch`) | see below |

### Promote to production (manual)

Actions → **Promote to production** → Run workflow. Inputs:

- `version` — `sha-<commit>`; empty = the image development runs right now.
- `reason` — what is released (goes into the release tag).
- `skip_dev_check` — rollback mode: allow a version development is not running.

Steps: verify the image exists and development is healthy on that exact version → wait for approval on the
`production` environment → re-tag the image `production` (no rebuild: what was tested is what ships) →
deploy `app-prod` → smoke test → on failure, automatically re-tag and redeploy the previous production
image → create release tag `prod-<date>-<sha>`.

**Rollback** = run the same workflow with the previous `sha-…` and `skip_dev_check: true`.

### One-time GitHub setup

1. Settings → Environments → create `development` and `production`. On `production` add **Required reviewers**.
2. In each environment, secrets `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY` and variables `APP_URL`
   (e.g. `http://server:3201` / `http://server:3202`), optionally `DEPLOY_PATH` (default `kaskelen-booking/deploy`).
   Without `DEPLOY_HOST` the workflows still build, push and promote images; they skip only the SSH step.
3. On the server: Docker with Compose, `git clone` of this repository, `cp deploy/.env.example deploy/.env`,
   set `IMAGE=ghcr.io/<owner>/<repo>` and secrets, then `cd deploy && docker compose up -d`.

### Without GitHub (local)

```bash
cd deploy && cp .env.example .env      # leave IMAGE unset to use local images named retrace:*
docker compose up -d --build app-dev otel-collector prometheus alertmanager loki tempo grafana oncall-agent
./promote-local.sh                     # re-tag development -> production and start app-prod
# app: http://localhost:3201 (dev), http://localhost:3202 (prod) · Grafana: http://localhost:3000
```

## 3. OpenTelemetry

`backend/src/telemetry.js` starts the Node SDK before the app (`node --import ./src/telemetry.js src/server.js`):

- **Traces** — automatic HTTP and Express spans, plus one span per domain operation
  (`retrace.createEvidence`, `retrace.risk`, …) with `retrace.case_id`, `enduser.role`, `error.code`.
- **Metrics** — application metrics below, exported every 10–15 s.
- **Logs** — `backend/src/observability/logger.js` writes JSON lines to stdout and emits OpenTelemetry log
  records with the active `trace_id`/`span_id`, so Grafana jumps from a log line to its trace and back.

Export is OTLP/HTTP to `OTEL_EXPORTER_OTLP_ENDPOINT` (the collector). `OTEL_SDK_DISABLED=true` turns it off;
tests and `npm run dev` run without the SDK and the telemetry API is a no-op.
No bodies, headers, emails, passwords or tokens are ever recorded; the collector also scrubs such attributes.

The collector (`deploy/otel-collector/config.yaml`) sends traces to Tempo, metrics to Prometheus (scraped
from `:8889`, resource attributes become labels) and logs to Loki (native OTLP).

## 4. Metrics catalogue

Defined in `backend/src/observability/metrics.js`. The domain layer stays telemetry-free (it is shared with the
frontend mock); the backend wraps the service object instead.

| Prometheus name | Type | Labels | Meaning |
|---|---|---|---|
| `retrace_http_request_duration_seconds` | histogram | `http_route` (template), `http_request_method`, `http_response_status_code` | API latency and traffic (RED) |
| `retrace_cases_created_total` | counter | | cases opened |
| `retrace_case_status_changes_total` | counter | `case_status` | case status transitions |
| `retrace_evidence_added_total` | counter | `evidence_type`, `evidence_verification` | evidence recorded |
| `retrace_entities_created_total` | counter | `entity_type` | entities extracted |
| `retrace_relationships_created_total` | counter | `relationship_type` | relationships linked |
| `retrace_reports_generated_total` | counter | | immutable reports |
| `retrace_risk_assessments_total` | counter | `risk_level` | risk computed (risk tab or report) |
| `retrace_risk_score` | histogram | | distribution of scores 0–100 (an indicator, never proof) |
| `retrace_auth_logins_total` | counter | `result` = success/failure | sign-ins |
| `retrace_users_registered_total` | counter | | new accounts |
| `retrace_business_errors_total` | counter | `error_code`, `retrace_operation` | rejected requests (validation_error, forbidden, case_locked, …) |
| `retrace_cases` | gauge | `case_status` | cases stored now |
| `retrace_users` | gauge | | accounts stored now (also the liveness signal) |

All series also have `deployment_environment_name` and `service_version`.

## 5. Dashboard

Grafana (port 3000) opens on **Re:Trace — Application** (`deploy/grafana/dashboards/retrace.json`, generated by
`deploy/grafana/build-dashboard.py`). Pick the environment at the top.

- Overview: requests/s, 5xx rate, p95 latency, open cases, users, firing alerts.
- Investigations: activity per 5 min (cases, evidence, entities, relationships, reports), risk assessments by
  level, evidence and entities by type, cases by status, risk score heatmap.
- API: requests by route, responses by status, p50/p95/p99.
- Access & security: sign-ins by result, rejected requests by error code, new accounts.
- Logs & traces: errors/warnings from Loki, slow or failed traces from Tempo, all logs.
- Deploy annotations: a marker whenever a new `service_version` starts reporting.

## 6. Alerts

`deploy/prometheus/alerts.yml`; every alert has a runbook in `_docs/runbooks/`.

| Alert | Fires when | Severity |
|---|---|---|
| RetraceDown | production sent no metrics for 3 min | critical |
| RetraceHighErrorRate | > 5% of API requests are 5xx for 3 min | critical |
| RetraceHighLatency | p95 > 1 s for 5 min | warning |
| RetraceLoginFailureSpike | > 50% of sign-ins fail at > 6/min | warning |
| RetraceAccessDeniedSurge | > 20 forbidden in 10 min | warning |
| RetraceValidationErrorSpike | validation errors ×3 versus an hour ago | warning |
| RetraceTrafficDrop | production traffic −80% versus an hour ago | warning |
| RetraceHighRiskSurge | high-risk assessments ×3 versus an hour ago | info |

The last three are change detectors: they compare the current window with the same window an hour earlier
(`offset 1h`). Alertmanager (`deploy/alertmanager/alertmanager.yml`) groups by alert and environment and sends
everything to the on-call agent, including resolutions.

## 7. AI on-call agent

`oncall-agent/` (no npm dependencies). Alertmanager → `POST /alerts` → for each alert group the agent:

1. reads the runbook for the alert;
2. investigates with read-only tools — PromQL (Prometheus), LogQL (Loki), TraceQL search and trace details
   (Tempo), current versions per environment and recent deploy/promotion runs (GitHub Actions);
3. writes an incident report: Summary, Impact, Likely cause (with confidence), Evidence (queries and numbers),
   Recommended actions, Escalation, ending with `ESCALATE: yes|no`;
4. opens a GitHub issue (`incident`, `env:*`, `severity:*`, `needs-human` when escalating) and posts to Slack
   (both optional), and appends the report to `incidents.jsonl` (`GET /incidents`);
5. when Alertmanager reports the alert resolved, comments on the issue and closes it.

It uses Claude through the Messages API (`ANTHROPIC_API_KEY`, model `ANTHROPIC_MODEL`, default
`claude-sonnet-5-5`). Without a key, or if the API fails, it runs a rule-based investigation with the same
queries and report format, so the alert path never goes silent. The agent can only observe: it never restarts,
rolls back or edits anything; it recommends, a human acts (usually via the promotion workflow).

## 8. Rehearsal (end to end, in development)

```bash
node scripts/traffic.mjs --url http://localhost:3201 --minutes 15        # normal load, fills the dashboard
# error-rate drill: set CHAOS_ERROR_RATE=0.3 in deploy/env/development.env, then
docker compose -f deploy/docker-compose.yml up -d app-dev
# within ~5 min: RetraceHighErrorRate (development) fires -> agent report in GitHub/Slack/`docker compose logs oncall-agent`
node scripts/traffic.mjs --scenario login-attack --minutes 5           # RetraceLoginFailureSpike
node scripts/traffic.mjs --scenario forbidden --minutes 5              # RetraceAccessDeniedSurge
# set CHAOS_ERROR_RATE=0 again -> alert resolves -> agent closes the issue
```

Send a sample alert straight to the agent (inside the compose network):
`docker compose exec oncall-agent node -e "fetch('http://localhost:8080/alerts',{method:'POST',headers:{'content-type':'application/json'},body:require('fs').readFileSync('/dev/stdin','utf8')}).then(r=>r.text()).then(console.log)" < ../oncall-agent/test/fixtures/high-error-rate.json`.
