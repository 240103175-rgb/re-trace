// Structured logger. Every record goes to:
//   - stdout as one JSON line (docker logs, local dev), with trace_id/span_id for correlation;
//   - the OpenTelemetry Logs API, which the SDK (telemetry.js) exports over OTLP to Loki.
// Without the SDK the OTel call is a no-op, so tests and `STORAGE=memory npm start` work unchanged.
//
// Never pass request bodies, headers, passwords, hashes or tokens as attributes.
// The Logs API lives in @opentelemetry/api since 1.10 (the old api-logs package was removed).
// A namespace import keeps this module loadable even if `logs` is absent.
import * as otel from '@opentelemetry/api';

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40, silent: 99 };
// OpenTelemetry SeverityNumber values.
const SEVERITY = { debug: 5, info: 9, warn: 13, error: 17 };

// node --test sets NODE_TEST_CONTEXT in test processes: keep test output quiet by default.
const defaultLevel = process.env.NODE_TEST_CONTEXT ? 'warn' : 'info';
const threshold = LEVELS[process.env.LOG_LEVEL] ?? LEVELS[defaultLevel];

function emit(level, message, attributes = {}) {
  if (LEVELS[level] < threshold) return;
  const spanContext = otel.trace.getActiveSpan()?.spanContext();
  const record = {
    time: new Date().toISOString(),
    level,
    msg: message,
    ...attributes,
    ...(spanContext ? { trace_id: spanContext.traceId, span_id: spanContext.spanId } : {}),
  };
  (level === 'error' || level === 'warn' ? process.stderr : process.stdout).write(`${JSON.stringify(record)}\n`);

  // The SDK attaches the active trace context to the log record automatically.
  otel.logs?.getLogger('retrace-api').emit({
    severityNumber: SEVERITY[level],
    severityText: level.toUpperCase(),
    body: message,
    attributes,
  });
}

export const log = {
  debug: (msg, attrs) => emit('debug', msg, attrs),
  info: (msg, attrs) => emit('info', msg, attrs),
  warn: (msg, attrs) => emit('warn', msg, attrs),
  error: (msg, attrs) => emit('error', msg, attrs),
};
