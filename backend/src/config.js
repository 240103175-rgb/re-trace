// Runtime configuration from environment variables. One image, two environments:
// the same build runs as `development` and `production`; only the environment differs.
import { hostname } from 'node:os';

export const ENVIRONMENTS = ['development', 'production'];

/**
 * @param {NodeJS.ProcessEnv} env
 */
export function loadConfig(env = process.env) {
  const appEnv = env.APP_ENV ?? (env.NODE_ENV === 'production' ? 'production' : 'development');
  if (!ENVIRONMENTS.includes(appEnv)) throw new Error(`APP_ENV must be one of ${ENVIRONMENTS.join(', ')}, got "${appEnv}"`);
  const isProduction = appEnv === 'production';
  const flag = (value, fallback) => (value == null || value === '' ? fallback : value === 'true' || value === '1');

  // Fault injection exists only to demo alerts in development; it is forced off in production.
  const chaosErrorRate = isProduction ? 0 : Math.min(Math.max(Number(env.CHAOS_ERROR_RATE) || 0, 0), 1);
  const chaosLatencyMs = isProduction ? 0 : Math.max(Number(env.CHAOS_LATENCY_MS) || 0, 0);

  return {
    appEnv,
    isProduction,
    port: Number(env.PORT) || 3200,
    version: env.APP_VERSION || 'dev',
    instance: env.HOSTNAME || hostname(),
    // Synthetic demo accounts are seeded in development only, unless explicitly set.
    seedDemoData: flag(env.SEED_DEMO_DATA, !isProduction),
    storage: env.STORAGE === 'memory' ? 'memory' : 'sql',
    chaosErrorRate,
    chaosLatencyMs,
  };
}
