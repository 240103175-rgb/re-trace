// Application-specific metrics and domain spans (_docs/devops.md, "Metrics catalogue").
//
// The domain layer (domain/services.js) is shared with the frontend mock, so it stays free of
// telemetry. Instead, the backend wraps the service object: every service call becomes a span,
// and successful/failed calls are turned into business metrics here.
//
// Prometheus names (after the collector's OTLP -> Prometheus translation) are given in comments.
import { metrics, SpanStatusCode, trace } from '@opentelemetry/api';
import { AppError } from '../domain/errors.js';
import { CASE_STATUSES } from '../domain/services.js';

const SECONDS_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];
const SCORE_BUCKETS = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];

/**
 * Creates all instruments on the given meter. Without an SDK the global meter is a no-op.
 * @param {import('@opentelemetry/api').Meter} [meter]
 */
export function createMetrics(meter = metrics.getMeter('retrace-api')) {
  return {
    meter,
    // retrace_http_request_duration_seconds_{bucket,sum,count}{http_request_method,http_route,http_response_status_code}
    httpDuration: meter.createHistogram('retrace.http.request.duration', {
      description: 'API request duration by route template and status code',
      unit: 's',
      advice: { explicitBucketBoundaries: SECONDS_BUCKETS },
    }),
    // retrace_auth_logins_total{result="success"|"failure"}
    logins: meter.createCounter('retrace.auth.logins', { description: 'Sign-in attempts by result' }),
    // retrace_users_registered_total
    registrations: meter.createCounter('retrace.users.registered', { description: 'New accounts' }),
    // retrace_cases_created_total
    casesCreated: meter.createCounter('retrace.cases.created', { description: 'Cases opened' }),
    // retrace_case_status_changes_total{case_status}
    statusChanges: meter.createCounter('retrace.case.status_changes', { description: 'Case status transitions by new status' }),
    // retrace_evidence_added_total{evidence_type,evidence_verification}
    evidenceAdded: meter.createCounter('retrace.evidence.added', { description: 'Evidence items recorded' }),
    // retrace_entities_created_total{entity_type}
    entitiesCreated: meter.createCounter('retrace.entities.created', { description: 'Entities extracted' }),
    // retrace_relationships_created_total{relationship_type}
    relationshipsCreated: meter.createCounter('retrace.relationships.created', { description: 'Relationships linked' }),
    // retrace_reports_generated_total
    reportsGenerated: meter.createCounter('retrace.reports.generated', { description: 'Immutable reports generated' }),
    // retrace_risk_assessments_total{risk_level="low"|"medium"|"high"}
    riskAssessments: meter.createCounter('retrace.risk.assessments', { description: 'Risk assessments computed, by level' }),
    // retrace_risk_score_{bucket,sum,count}
    riskScore: meter.createHistogram('retrace.risk.score', {
      description: 'Distribution of computed risk scores (0-100). An indicator, never proof.',
      advice: { explicitBucketBoundaries: SCORE_BUCKETS },
    }),
    // retrace_business_errors_total{error_code,retrace_operation}
    businessErrors: meter.createCounter('retrace.business.errors', {
      description: 'Rejected requests by stable error code (validation_error, forbidden, case_locked, ...)',
    }),
  };
}

/**
 * Observable gauges read from storage on every collection cycle.
 * retrace_cases{case_status}, retrace_users
 */
export function registerStateGauges(m, repo) {
  const cases = m.meter.createObservableGauge('retrace.cases', { description: 'Cases currently stored, by status' });
  const users = m.meter.createObservableGauge('retrace.users', { description: 'Accounts currently stored' });
  m.meter.addBatchObservableCallback(
    async (result) => {
      try {
        const [allCases, allUsers] = await Promise.all([repo.listCases({}), repo.listUsers()]);
        for (const status of CASE_STATUSES) {
          result.observe(cases, allCases.filter((c) => c.status === status).length, { 'case.status': status });
        }
        result.observe(users, allUsers.length);
      } catch {
        // Storage unavailable: skip this cycle; the error is visible through the health check and logs.
      }
    },
    [cases, users],
  );
}

/** Business metrics derived from a successful service call. */
function recordSuccess(m, operation, args, result) {
  switch (operation) {
    case 'login':
      m.logins.add(1, { result: 'success' });
      break;
    case 'register':
      m.registrations.add(1);
      break;
    case 'createCase':
      m.casesCreated.add(1);
      break;
    case 'updateCase': {
      const status = args[2]?.status;
      if (status) m.statusChanges.add(1, { 'case.status': status });
      break;
    }
    case 'createEvidence':
      m.evidenceAdded.add(1, { 'evidence.type': result.type, 'evidence.verification': result.verification });
      break;
    case 'createEntity':
      m.entitiesCreated.add(1, { 'entity.type': result.type });
      break;
    case 'createRelationship':
      m.relationshipsCreated.add(1, { 'relationship.type': result.type });
      break;
    case 'createReport':
      m.reportsGenerated.add(1);
      m.riskAssessments.add(1, { 'risk.level': result.snapshot.risk.level });
      m.riskScore.record(result.snapshot.risk.score);
      break;
    case 'risk':
      m.riskAssessments.add(1, { 'risk.level': result.level });
      m.riskScore.record(result.score);
      break;
    default:
  }
}

/**
 * Wraps every service method: one internal span per call plus business metrics.
 * Behaviour (results and thrown errors) is unchanged.
 */
export function instrumentServices(svc, m, tracer = trace.getTracer('retrace-api')) {
  const wrapped = {};
  for (const [operation, fn] of Object.entries(svc)) {
    if (typeof fn !== 'function') {
      wrapped[operation] = fn;
      continue;
    }
    wrapped[operation] = (...args) =>
      tracer.startActiveSpan(`retrace.${operation}`, async (span) => {
        span.setAttribute('retrace.operation', operation);
        if (args[0]?.id != null && args[0]?.role) {
          span.setAttribute('enduser.role', args[0].role); // role only — no emails or names in telemetry
        }
        const caseId = !operation.startsWith('admin') && typeof args[1] !== 'object' ? Number(args[1]) : NaN;
        if (Number.isInteger(caseId)) span.setAttribute('retrace.case_id', caseId);
        try {
          const result = await fn(...args);
          recordSuccess(m, operation, args, result);
          return result;
        } catch (err) {
          if (err instanceof AppError) {
            span.setAttribute('error.code', err.code);
            m.businessErrors.add(1, { 'error.code': err.code, 'retrace.operation': operation });
            if (operation === 'login' && err.code === 'invalid_credentials') m.logins.add(1, { result: 'failure' });
          } else {
            span.recordException(err);
            span.setStatus({ code: SpanStatusCode.ERROR, message: err?.message });
          }
          throw err;
        } finally {
          span.end();
        }
      });
  }
  return wrapped;
}

/** Route template for metrics: never the raw URL (ids would explode cardinality). */
export function routeOf(req) {
  if (req.route && typeof req.route.path === 'string' && req.originalUrl.startsWith('/api/v1')) return `/api/v1${req.route.path}`;
  if (req.originalUrl.startsWith('/api/')) return 'unmatched';
  return 'static';
}

/** Express middleware recording request duration for API calls. */
export function httpMetrics(m) {
  return (req, res, next) => {
    if (!req.originalUrl.startsWith('/api/')) return next();
    const start = process.hrtime.bigint();
    res.once('finish', () => {
      const seconds = Number(process.hrtime.bigint() - start) / 1e9;
      m.httpDuration.record(seconds, {
        'http.request.method': req.method,
        'http.route': routeOf(req),
        'http.response.status_code': res.statusCode,
      });
    });
    next();
  };
}
