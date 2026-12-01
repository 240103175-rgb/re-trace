# Runbooks

One file per alert in `deploy/prometheus/alerts.yml`. The AI on-call agent reads the matching file
(`get_runbook` tool) before it investigates, so keep the steps concrete and the mitigations safe.

| Alert | Severity | Runbook |
|---|---|---|
| RetraceDown | critical | [RetraceDown.md](RetraceDown.md) |
| RetraceHighErrorRate | critical | [RetraceHighErrorRate.md](RetraceHighErrorRate.md) |
| RetraceHighLatency | warning | [RetraceHighLatency.md](RetraceHighLatency.md) |
| RetraceLoginFailureSpike | warning | [RetraceLoginFailureSpike.md](RetraceLoginFailureSpike.md) |
| RetraceAccessDeniedSurge | warning | [RetraceAccessDeniedSurge.md](RetraceAccessDeniedSurge.md) |
| RetraceValidationErrorSpike | warning | [RetraceValidationErrorSpike.md](RetraceValidationErrorSpike.md) |
| RetraceTrafficDrop | warning | [RetraceTrafficDrop.md](RetraceTrafficDrop.md) |
| RetraceHighRiskSurge | info | [RetraceHighRiskSurge.md](RetraceHighRiskSurge.md) |

Rollback for any environment-specific regression: **Actions → Promote to production → Run workflow**
with `version = sha-<previous good commit>` and `skip_dev_check = true`. The previous production
version is printed in the summary of every promotion run, and release tags are named `prod-<date>-<sha>`.
