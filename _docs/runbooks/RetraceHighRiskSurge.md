# RetraceHighRiskSurge

**Meaning.** High-risk assessments are more than 3x the previous hour. Either investigators are handling a
new scam wave (expected and useful to know), or a change in `backend/src/domain/risk.js` inflated scores.
A risk score is an indicator, never proof.

**Diagnose**
1. Levels now vs an hour ago: `sum by (risk_level) (increase(retrace_risk_assessments_total{deployment_environment_name="<env>"}[1h]))` and the same with `offset 1h`.
2. Score distribution: `histogram_quantile(0.5, sum by (le) (rate(retrace_risk_score_bucket{deployment_environment_name="<env>"}[1h])))`.
3. Evidence mix: `sum by (evidence_type) (increase(retrace_evidence_added_total{deployment_environment_name="<env>"}[1h]))` — many new `link`/`payment` items explain more high scores.
4. `recent_deployments` — a version change with no change in evidence mix points to the risk rules.

**Mitigate**
- Rules regression → roll back and open a bug.
- Real wave → inform the team; no technical action.

**Escalate**: no (informational), unless a rules regression reached production.
