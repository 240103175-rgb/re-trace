# AGENTS.md

Context for any AI agent working in this repository. Read it every time.

## Project

**Re:Trace** — organise an investigation of a suspected online scam: cases, evidence, entities, relationships graph, explainable risk assessment, reports, admin and audit. Full spec: `_docs/plan.md`.

Stack: React + TypeScript + Vite (`frontend/`), Node.js ≥ 22.15 + Express 5 (`backend/`), Sequelize ORM over SQLite, OpenAPI 3.1 contract (`openapi.yml`).

## Commands

```bash
npm install            # install both workspaces
npm run dev            # API on :3200 + Vite on :5174
npm run build          # build the React app
npm start              # API + built app on http://localhost:3200 (SQLite)
npm test               # backend + frontend tests
npm run validate:api   # validate openapi.yml
```

Demo accounts (synthetic, see `backend/src/seedData.js`): investigator `aigerim@retrace.test`, admin `admin@retrace.test`, password `demo-password`.

## Where things are

| Path | What |
|---|---|
| `openapi.yml` | API contract — change it first, then the code |
| `backend/src/domain/services.js` | Business rules and access control (also used by the frontend mock) |
| `backend/src/domain/risk.js` | Risk rules |
| `backend/src/repositories/` | `memory.js` and `sql.js` (Sequelize) — same interface |
| `backend/src/app.js` | Routes and JSON errors |
| `frontend/src/services/` | `RetraceApi`, `mockService`, `httpService` |
| `frontend/src/pages/`, `components/` | Screens |
| `frontend/src/lib/text.ts` | All UI text (Russian) |
| `frontend/src/components/Shell.tsx`, `ui.tsx`, `icons.tsx` | App shell, command palette, shared UI kit, icon set |
| `frontend/src/lib/` | `prefs` (theme/density), `hotkeys`, `confirm` (dialogs), `toast`, `extract` (entities from text), `workspace` (pins, recent, notes), `download` (CSV/JSON/clipboard/SHA-256) |
| `backend/src/config.js` | `APP_ENV` (development / production) and runtime flags |
| `backend/src/telemetry.js`, `backend/src/observability/` | OpenTelemetry SDK, structured logger, application metrics |
| `deploy/` | Dockerfile targets, compose for both environments, collector, Prometheus alerts, Grafana dashboard |
| `.github/workflows/` | `ci.yml`, `deploy-dev.yml` (auto), `promote.yml` (manual promotion to production) |
| `oncall-agent/` | AI on-call responder for alerts (no npm dependencies) |
| `_docs/runbooks/` | Runbook per alert |

## Docs

- `_docs/plan.md` — goals, scope, business rules (§4 is the source of truth).
- `_docs/process.md` — how issues move: groom → test cases → implement → QA engineer verifies and closes.
- `_docs/task-template.md` — the issue format.
- `_docs/design-system.md` — design references and tokens.
- `_docs/architecture.md`, `_docs/test-plan.md` — layers, data model, tests.
- `_docs/devops.md` — environments, CI/CD, observability, alerts, on-call agent.
- `_docs/team/pm.md`, `_docs/team/qa.md`, `_docs/team/software-engineer.md`, `_docs/team/qa-engineer.md` — role instructions.

If you were not told your role, ask before doing anything.

## Rules

- GitHub issues are the backlog. Work on one issue at a time.
- Do not add dependencies without asking.
- Do not push to `main`; changes go through a pull request.
- Change `openapi.yml` first, then the code.
- Access control is enforced in backend services for every request, never only by hiding UI.
- Never log or return passwords, password hashes or tokens (except the token from sign-in). This includes span attributes, metric labels and log attributes.
- Metric labels use route templates and enums only — never ids, emails or free text (cardinality and privacy).
- New alerts need a runbook in `_docs/runbooks/<AlertName>.md`.
- Production changes only through the "Promote to production" workflow.
- A risk score is an indicator, never proof — keep that wording in the UI and reports.
- Demo data is synthetic. Never commit real personal data, secrets, `.env` or the `data/` folder.
- Keep code, comments, commits and docs in English; UI text in Russian.
- Use `useConfirm()` for destructive actions (never `window.confirm`), theme tokens for colours (both themes), and keep single-key shortcuts inert while typing.
