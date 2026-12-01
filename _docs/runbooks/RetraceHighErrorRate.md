# RetraceHighErrorRate

**Meaning.** More than 5% of API requests return 5xx for 3 minutes. Business errors (400/403/404/409) are not counted — only server faults.

**Diagnose**
1. Find which routes fail: `topk(5, sum by (http_route, http_response_status_code) (rate(retrace_http_request_duration_seconds_count{deployment_environment_name="<env>",http_response_status_code=~"5.."}[5m])))`.
2. Read the error logs: `{service_name="retrace-api", deployment_environment_name="<env>"} | severity_text="ERROR"` — the `error.message` field names the failure (database locked, disk full, injected chaos, bug).
3. Open one failed trace: TraceQL `{ resource.deployment.environment.name = "<env>" && status = error }` → `get_trace`. The failing span shows which service operation (`retrace.operation`) threw.
4. Compare the alert start with `recent_deployments` (did `service_version` change just before?).
5. Development only: errors with message `chaos: injected failure` mean fault injection is on (`CHAOS_ERROR_RATE` in `deploy/env/development.env`). That is a drill, not a bug.

**Mitigate**
- Regression after a deploy → roll back (promote the previous version) and open a bug with the failing route and trace id.
- SQLite `SQLITE_BUSY` / disk errors → check free disk space and the `prod-data` volume on the server.
- Chaos drill in development → set `CHAOS_ERROR_RATE=0` and `docker compose up -d app-dev`.

**Escalate** in production when the error rate stays above 5% or any write route (`POST /cases…`) fails.
