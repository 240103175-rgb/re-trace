// OpenTelemetry bootstrap: traces, metrics and logs over OTLP/HTTP to the collector.
// Loaded before the app with `node --import ./src/telemetry.js src/server.js`
// so that http and express are instrumented before they are imported.
//
// Configuration (standard OTel variables):
//   OTEL_EXPORTER_OTLP_ENDPOINT   collector, e.g. http://otel-collector:4318 (default http://localhost:4318)
//   OTEL_SERVICE_NAME             default retrace-api
//   OTEL_METRIC_EXPORT_INTERVAL   ms, default 15000
//   OTEL_SDK_DISABLED=true        turn everything off (the app keeps working, the API is a no-op)
// Resource attributes come from APP_ENV and APP_VERSION, so every signal is tagged with
// deployment.environment.name = development | production.
import { register } from 'node:module';
import { hostname } from 'node:os';

if (process.env.OTEL_SDK_DISABLED === 'true') {
  console.log('[telemetry] disabled (OTEL_SDK_DISABLED=true)');
} else {
  // ESM support for auto-instrumentation (express is an ES import in app.js).
  register('@opentelemetry/instrumentation/hook.mjs', import.meta.url);

  const { NodeSDK } = await import('@opentelemetry/sdk-node');
  const { resourceFromAttributes } = await import('@opentelemetry/resources');
  const { OTLPTraceExporter } = await import('@opentelemetry/exporter-trace-otlp-http');
  const { OTLPMetricExporter } = await import('@opentelemetry/exporter-metrics-otlp-http');
  const { OTLPLogExporter } = await import('@opentelemetry/exporter-logs-otlp-http');
  const { PeriodicExportingMetricReader } = await import('@opentelemetry/sdk-metrics');
  const { BatchLogRecordProcessor } = await import('@opentelemetry/sdk-logs');
  const { HttpInstrumentation } = await import('@opentelemetry/instrumentation-http');
  const { ExpressInstrumentation } = await import('@opentelemetry/instrumentation-express');

  const appEnv = process.env.APP_ENV ?? (process.env.NODE_ENV === 'production' ? 'production' : 'development');
  const resource = resourceFromAttributes({
    'service.name': process.env.OTEL_SERVICE_NAME || 'retrace-api',
    'service.namespace': 'retrace',
    'service.version': process.env.APP_VERSION || 'dev',
    'service.instance.id': process.env.HOSTNAME || hostname(),
    'deployment.environment.name': appEnv,
  });

  const sdk = new NodeSDK({
    resource,
    autoDetectResources: false,
    traceExporter: new OTLPTraceExporter(),
    metricReaders: [
      new PeriodicExportingMetricReader({
        exporter: new OTLPMetricExporter(),
        exportIntervalMillis: Number(process.env.OTEL_METRIC_EXPORT_INTERVAL) || 15_000,
      }),
    ],
    logRecordProcessors: [new BatchLogRecordProcessor(new OTLPLogExporter())],
    instrumentations: [
      new HttpInstrumentation({
        // Health checks and static files are noise in traces.
        ignoreIncomingRequestHook: (req) => req.url === '/healthz' || !req.url?.startsWith('/api/'),
      }),
      new ExpressInstrumentation(),
    ],
  });
  sdk.start();
  console.log(`[telemetry] OpenTelemetry started (env=${appEnv}, endpoint=${process.env.OTEL_EXPORTER_OTLP_ENDPOINT ?? 'http://localhost:4318'})`);

  // Flush buffered spans, metrics and logs on shutdown.
  let stopping = false;
  for (const signal of ['SIGTERM', 'SIGINT']) {
    process.once(signal, async () => {
      if (stopping) return;
      stopping = true;
      try {
        await sdk.shutdown();
      } catch (err) {
        console.error('[telemetry] shutdown failed:', err?.message ?? err);
      } finally {
        process.exit(0);
      }
    });
  }
}
