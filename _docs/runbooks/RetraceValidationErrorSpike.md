# RetraceValidationErrorSpike

**Meaning.** `validation_error` (400) responses tripled versus an hour ago. Typical cause: frontend and API
disagree about a field after a deploy (contract drift from `openapi.yml`), or a script sends bad data.

**Diagnose**
1. Which operations: `sum by (retrace_operation) (increase(retrace_business_errors_total{deployment_environment_name="<env>",error_code="validation_error"}[15m]))`.
2. `recent_deployments`: did development/production get a new version right before?
3. Development: compare with the CI run for that commit (`npm run validate:api`, contract tests).

**Mitigate**
- Contract drift in production → roll back to the previous version.

**Escalate** only if real users are blocked from saving evidence or cases.
