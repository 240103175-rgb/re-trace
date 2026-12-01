# RetraceLoginFailureSpike

**Meaning.** More than half of sign-in attempts fail, at more than 6 failures per minute. Usually credential
stuffing or brute force; sometimes a broken frontend or password hashing after a deploy.

**Diagnose**
1. Trend: `sum by (result) (rate(retrace_auth_logins_total{deployment_environment_name="<env>"}[5m]))` over the last hour. Successes dropping to zero too → probably our bug, not an attack.
2. Sign-in requests in logs: `{service_name="retrace-api", deployment_environment_name="<env>"} |= "/auth/login"` — look at the rate and status codes (401 = wrong credentials).
3. `recent_deployments`: a change in auth or crypto code just before the spike points to a regression.

**Mitigate**
- Attack: there is no rate limiting in the app yet. A human can block the source at the reverse proxy / firewall. Do not disable sign-in.
- Regression: roll back.

**Escalate** in production — security events always get a human. Never paste emails or tokens into the incident.
