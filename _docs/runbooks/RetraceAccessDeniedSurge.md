# RetraceAccessDeniedSurge

**Meaning.** More than 20 `forbidden` (403) responses in 10 minutes. Access control is enforced in backend
services: someone is trying to edit other people's cases or use admin endpoints, or a deploy broke a rule.

**Diagnose**
1. Which operations: `sum by (retrace_operation) (increase(retrace_business_errors_total{deployment_environment_name="<env>",error_code="forbidden"}[15m]))`.
2. `admin*` operations → a non-admin probing admin endpoints. `create*/update*/delete*` on cases → users acting on cases they do not own.
3. Compare with `recent_deployments`; if the frontend now shows buttons the API refuses, it is a UI bug.

**Mitigate**
- Probing: a human reviews the audit log (Admin → Audit) for the actor and decides on the account.
- Regression: roll back and open a bug.

**Escalate** in production if the pattern looks like probing.
