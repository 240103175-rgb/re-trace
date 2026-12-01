import { useEffect, useState } from 'react';

export interface EnvironmentInfo {
  /** "development" | "production" from the server, "demo" for the in-browser mock, null while unknown. */
  name: 'development' | 'production' | 'demo' | null;
  version: string | null;
}

let cached: Promise<EnvironmentInfo> | null = null;

/** Reads GET /healthz once per page load. In mock mode the app runs on demo data only. */
export function useEnvironment(mock: boolean): EnvironmentInfo {
  const [info, setInfo] = useState<EnvironmentInfo>(mock ? { name: 'demo', version: null } : { name: null, version: null });
  useEffect(() => {
    if (mock || typeof fetch !== 'function') return;
    const request = (cached ??= fetch('/healthz')
      .then((r) => (r.ok ? r.json() : null))
      .then((b: { environment?: string; version?: string } | null): EnvironmentInfo => ({
        name: b?.environment === 'production' || b?.environment === 'development' ? b.environment : null,
        version: b?.version ?? null,
      }))
      .catch((): EnvironmentInfo => ({ name: null, version: null })));
    let alive = true;
    void request.then((v) => alive && setInfo(v));
    return () => {
      alive = false;
    };
  }, [mock]);
  return info;
}

export function useOnline(): boolean {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false));
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);
  return online;
}
