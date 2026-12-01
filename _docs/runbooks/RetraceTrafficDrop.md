# RetraceTrafficDrop

**Meaning.** Production API requests fell by more than 80% versus an hour ago, while there was real traffic.
Users may be unable to load the app or sign in, even though the API itself is healthy.

**Diagnose**
1. Which routes lost traffic: `sum by (http_route) (rate(retrace_http_request_duration_seconds_count{deployment_environment_name="production"}[15m]))` now vs `offset 1h`.
2. Only `/api/v1/auth/login` remains → frontend loads but sign-in fails. Nothing at all → frontend or network.
3. `recent_deployments` — a broken frontend build is promoted together with the API.
4. Rule out the calendar: a drop at night or at the end of a demo is expected.

**Mitigate**
- Broken frontend after a promotion → roll back.

**Escalate** if the drop is not explained by time of day.
