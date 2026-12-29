#!/usr/bin/env node
/**
 * Zero-dependency HTTP load test CLI for Relay endpoints (Node 20+).
 * Usage:
 *   node scripts/load-test.mjs --url https://relay-server-dq37.onrender.com/api/health --concurrency 10 --requests 100
 */

function parseArgs(argv) {
  const out = {
    url: 'http://localhost:4000/api/health',
    concurrency: 10,
    requests: 100,
    timeoutMs: 10_000,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === '--url' && next) {
      out.url = next;
      i += 1;
    } else if ((arg === '--concurrency' || arg === '-c') && next) {
      out.concurrency = Math.max(1, Number.parseInt(next, 10) || 10);
      i += 1;
    } else if ((arg === '--requests' || arg === '-n') && next) {
      out.requests = Math.max(1, Number.parseInt(next, 10) || 100);
      i += 1;
    } else if (arg === '--timeout' && next) {
      out.timeoutMs = Math.max(500, Number.parseInt(next, 10) || 10_000);
      i += 1;
    }
  }
  return out;
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)];
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const latencies = [];
  const statusCounts = new Map();
  let errors = 0;
  let launched = 0;

  const startedAt = performance.now();

  async function worker() {
    while (true) {
      const idx = launched;
      if (idx >= opts.requests) return;
      launched += 1;

      const t0 = performance.now();
      try {
        const resp = await fetch(opts.url, {
          signal: AbortSignal.timeout(opts.timeoutMs),
          headers: { 'X-Request-Id': `loadtest-${idx}-${Date.now()}` },
        });
        await resp.arrayBuffer();
        const ms = performance.now() - t0;
        latencies.push(ms);
        statusCounts.set(resp.status, (statusCounts.get(resp.status) ?? 0) + 1);
      } catch {
        errors += 1;
        latencies.push(performance.now() - t0);
      }
    }
  }

  const workers = Array.from({ length: Math.min(opts.concurrency, opts.requests) }, () => worker());
  await Promise.all(workers);

  const totalMs = Math.max(1, performance.now() - startedAt);
  latencies.sort((a, b) => a - b);
  const rps = (opts.requests / (totalMs / 1000)).toFixed(2);
  const statuses = Object.fromEntries(Array.from(statusCounts.entries()).sort((a, b) => a[0] - b[0]));

  console.log(
    JSON.stringify(
      {
        url: opts.url,
        requests: opts.requests,
        concurrency: opts.concurrency,
        durationMs: Math.round(totalMs),
        rps: Number(rps),
        errors,
        statuses,
        latencyMs: {
          min: Math.round(latencies[0] ?? 0),
          p50: Math.round(percentile(latencies, 50)),
          p95: Math.round(percentile(latencies, 95)),
          p99: Math.round(percentile(latencies, 99)),
          max: Math.round(latencies[latencies.length - 1] ?? 0),
        },
      },
      null,
      2,
    ),
  );

  if (errors > 0) {
    process.exitCode = 1;
  }
}

void main();
