# RetraceDown

**Meaning.** Production has sent no metrics for 3+ minutes. Either the `app-prod` container is down,
it cannot start (database, config), or the telemetry pipeline (collector → Prometheus) is broken.

**Diagnose**
1. Check whether the pipeline is up: `up{job="otel-collector"}`. If it is 0, the collector is down — the app may be fine.
2. Check whether development still reports (`count by (deployment_environment_name) (retrace_users)`). Both silent → pipeline; only production → the app.
3. Look for the last production log lines in Loki: `{service_name="retrace-api", deployment_environment_name="production"}` — a crash loop shows repeated "listening" lines or a startup error.
4. Check `recent_deployments`: a promotion in the last 15 minutes is the most likely cause.
5. On the server: `docker compose ps app-prod`, `docker compose logs --tail 100 app-prod`, `curl localhost:3202/healthz`.

**Mitigate**
- Started right after a promotion → roll back by promoting the previous version (see runbooks README).
- Container stopped → `docker compose up -d app-prod`.
- Collector down → `docker compose up -d otel-collector` (users are not affected; escalate with lower urgency).

**Escalate** always when users cannot reach production.
