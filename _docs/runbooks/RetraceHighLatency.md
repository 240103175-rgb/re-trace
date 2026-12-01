# RetraceHighLatency

**Meaning.** p95 API latency is above 1 s for 5 minutes.

**Diagnose**
1. Which routes are slow: `topk(5, histogram_quantile(0.95, sum by (http_route, le) (rate(retrace_http_request_duration_seconds_bucket{deployment_environment_name="<env>"}[5m]))))`.
2. Slow traces: `{ resource.deployment.environment.name = "<env>" && duration > 1s }` → `get_trace` to see which span takes the time. List endpoints (`GET /cases`, `/admin/cases`, `/admin/stats`) compute a risk summary per case, so they grow with the number of cases.
3. Check load: request rate now vs one hour ago. A traffic spike with flat latency per request is capacity, not a bug.
4. Development: `CHAOS_LATENCY_MS` adds random delay — check the startup log line "fault injection enabled".

**Mitigate**
- Regression after deploy → roll back.
- Growth of `/admin/*` latency with case count → create an issue for pagination/caching; not an emergency.

**Escalate** in production if p95 > 3 s or users report timeouts.
