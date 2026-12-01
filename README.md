# Re:Trace

[![CI](https://github.com/240103175-rgb/kaskelen-booking/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/240103175-rgb/kaskelen-booking/actions/workflows/ci.yml)

**Re:Trace** helps organise an investigation of a suspected online scam — a fake job offer, a "safe delivery" link, a call "from the bank" — so that every conclusion can be traced back to the evidence behind it.

Open a **case**, record **evidence** (messages, links, accounts, payments, observations), extract the **entities** (people, accounts, phones, links, cards, wallets), connect them with **relationships** backed by evidence, see them as a **graph**, get an **explainable risk assessment**, and produce an immutable **report**. Admins see statistics, all cases, roles and an audit log.

> Re:Trace does not prove guilt, does not access anyone's accounts and does not verify the data entered. A risk score is an indicator, never proof.

Issues and the full development history (PM → QA → engineer → QA engineer) live in the original repository: https://github.com/240103175-rgb/retrace

**Stack:** React + TypeScript + Vite · Node.js + Express · Sequelize ORM + SQLite · OpenAPI 3.1 · Vitest, node:test · GitHub Actions · Docker · OpenTelemetry → Prometheus, Loki, Tempo, Grafana · AI on-call agent (Claude).

## Run

Requires Node.js 22.15+.

```bash
npm install
npm run build
npm start          # http://localhost:3200 — API + app, SQLite in backend/data/retrace.db, synthetic demo data on first start
```

Development with hot reload (API :3200, Vite :5174 with a proxy):

```bash
npm run dev
```

| Mode | Command |
|---|---|
| Frontend only, in-browser demo data | `VITE_API_MODE=mock npm run dev -w frontend` |
| API with in-memory storage | `STORAGE=memory npm start` |
| Another database (driver installed) | `DATABASE_URL=postgres://… npm start` |

### Demo accounts (synthetic)

| Email | Role | Password |
|---|---|---|
| `aigerim@retrace.test` | investigator (2 cases) | `demo-password` |
| `daniyar@retrace.test` | investigator (1 case) | `demo-password` |
| `admin@retrace.test` | admin | `demo-password` |

## Environments, CI/CD and observability

Two environments from one image: **development** (deployed automatically after CI passes on `main`) and
**production** (only via the manual **Actions → Promote to production** workflow, which re-tags the tested image,
waits for approval, smoke-tests and rolls back on failure). OpenTelemetry sends traces, metrics and logs to a
collector → Tempo, Prometheus, Loki; Grafana shows the **Re:Trace — Application** dashboard; Prometheus alerts go
to an AI on-call agent that investigates and opens an incident issue. Details: [`_docs/devops.md`](_docs/devops.md).

```bash
cd deploy && cp .env.example .env
docker compose up -d --build app-dev otel-collector prometheus alertmanager loki tempo grafana oncall-agent
./promote-local.sh                                   # development -> production
node ../scripts/traffic.mjs --url http://localhost:3201   # synthetic load for the dashboard
```

| URL | |
|---|---|
| http://localhost:3201 | development (demo accounts) |
| http://localhost:3202 | production (no demo data) |
| http://localhost:3000 | Grafana (admin / value from `.env`) |
| `/healthz` | environment, version, storage |

## Test

```bash
npm test                # backend (memory + SQLite, API contract, access, persistence) and frontend
npm run validate:api    # openapi.yml
```

## Docs

| File | What |
|---|---|
| `chat-brainstorm.md` | Real brainstorm history |
| `_docs/plan.md` | Goals, scope, business rules, risk rules |
| `_docs/architecture.md` | Layers, data model, access rules |
| `_docs/design-system.md` | Design references and tokens |
| `_docs/test-plan.md` | Test levels and the manual session |
| `_docs/process.md`, `_docs/task-template.md`, `_docs/team/*.md` | How issues move: PM → QA → engineer → QA engineer |
| `openapi.yml` | API contract |
| `_docs/devops.md` | Environments, CI/CD promotion, OpenTelemetry, metrics, dashboard, alerts, AI on-call |
| `_docs/runbooks/` | One runbook per alert (also read by the on-call agent) |
| `AGENTS.md` | Context for coding agents |
