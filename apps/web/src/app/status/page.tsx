'use client';

import { Activity, CheckCircle2, RefreshCw, ShieldAlert, XCircle } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';

interface DependencyCheck {
  ok: boolean;
  latencyMs: number;
}

interface ReadinessPayload {
  ok: boolean;
  status: 'operational' | 'degraded';
  checks: {
    mongodb: DependencyCheck;
    redis: DependencyCheck;
  };
  flags: Record<string, boolean>;
  uptimeSec: number;
  timestamp: string;
}

function formatUptime(totalSec: number): string {
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m ${totalSec % 60}s`;
}

export default function StatusPage() {
  const [data, setData] = useState<ReadinessPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [requestId, setRequestId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const resp = await fetch('/api/health/ready', { cache: 'no-store' });
      setRequestId(resp.headers.get('x-request-id'));
      const json = (await resp.json()) as ReadinessPayload;
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach allgood? status endpoint');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const operational = Boolean(data?.ok);

  return (
    <main className="min-h-dvh bg-background px-6 py-12 text-foreground">
      <div className="mx-auto max-w-2xl space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <Link href="/" className="text-xs font-semibold text-primary hover:underline">
              ← Back to allgood?
            </Link>
            <h1 className="mt-2 flex items-center gap-2 text-2xl font-bold tracking-tight">
              <Activity className="size-6 text-primary" aria-hidden="true" />
              System Status
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Live readiness of allgood?&apos;s API, MongoDB, Redis, and operator feature flags.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="inline-flex h-9 items-center gap-2 rounded-lg border border-border bg-card px-3 text-xs font-medium transition hover:bg-muted disabled:opacity-60"
          >
            <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            Refresh
          </button>
        </header>

        <section
          className={`flex items-center gap-3 rounded-2xl border p-4 ${
            error
              ? 'border-destructive/40 bg-destructive/10 text-destructive'
              : data
                ? operational
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                : 'border-border bg-card text-muted-foreground'
          }`}
        >
          {error ? (
            <XCircle className="size-6 shrink-0" aria-hidden="true" />
          ) : data ? (
            operational ? (
              <CheckCircle2 className="size-6 shrink-0" aria-hidden="true" />
            ) : (
              <ShieldAlert className="size-6 shrink-0" aria-hidden="true" />
            )
          ) : (
            <RefreshCw className="size-5 shrink-0 animate-spin" aria-hidden="true" />
          )}
          <div>
            <p className="text-sm font-bold">
              {error
                ? 'Status check failed'
                : !data
                  ? 'Checking live services…'
                  : operational
                    ? 'All systems operational'
                    : 'Partial outage or maintenance active'}
            </p>
            <p className="text-xs opacity-90">
              {error
                ? error
                : data
                  ? `Last checked ${new Date(data.timestamp).toLocaleString()} · Uptime ${formatUptime(data.uptimeSec)}`
                  : 'Querying /api/health/ready'}
            </p>
          </div>
        </section>

        {data ? (
          <>
            <section className="grid gap-3 sm:grid-cols-2">
              {(
                [
                  { label: 'MongoDB Database', check: data.checks.mongodb },
                  { label: 'Redis Realtime & Rate Limits', check: data.checks.redis },
                ] as const
              ).map(({ label, check }) => (
                <div key={label} className="rounded-xl border border-border bg-card p-4">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold">{label}</p>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        check.ok
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : 'bg-destructive/15 text-destructive'
                      }`}
                    >
                      {check.ok ? 'Healthy' : 'Down'}
                    </span>
                  </div>
                  <p className="mt-2 font-mono text-xs text-muted-foreground">
                    Ping latency: {check.latencyMs} ms
                  </p>
                </div>
              ))}
            </section>

            <section className="rounded-xl border border-border bg-card p-4">
              <h2 className="text-sm font-semibold">Feature Controls</h2>
              <div className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">
                {Object.entries(data.flags).map(([name, value]) => {
                  const isMaint = name === 'maintenance';
                  const good = isMaint ? !value : value;
                  return (
                    <div
                      key={name}
                      className="flex items-center justify-between rounded-lg border border-border/70 px-3 py-2"
                    >
                      <span className="font-medium capitalize">{name}</span>
                      <span
                        className={`font-semibold ${
                          good
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {isMaint ? (value ? 'Active' : 'Off') : value ? 'On' : 'Paused'}
                      </span>
                    </div>
                  );
                })}
              </div>
              {requestId ? (
                <p className="mt-3 font-mono text-[11px] text-muted-foreground">
                  Request ID: {requestId}
                </p>
              ) : null}
            </section>
          </>
        ) : null}
      </div>
    </main>
  );
}
