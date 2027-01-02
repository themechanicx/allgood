#!/usr/bin/env node
/**
 * Controlled real-application load-testing suite for AllGood.
 *
 * Safety guarantees:
 *  - Targets localhost by default; refuses non-localhost unless LOAD_TEST_ALLOW_REMOTE=1.
 *  - Creates dedicated synthetic `@example.test` accounts per run and deletes them on teardown.
 *  - Never touches real production users or private messages.
 *  - Separates 2xx/success operations from 4xx/5xx/rate-limited/network failures (never counts
 *    rejected responses as successful throughput).
 *
 * Usage:
 *   node scripts/load-test/run-suite.mjs --url http://127.0.0.1:4100 --steps 5,10,20 --out report.json
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const requireFromServer = createRequire(
  path.resolve(__dirname, '../../apps/server/package.json'),
);
const { io: ioClient } = requireFromServer('socket.io-client');

function parseArgs(argv) {
  const args = {
    url: 'http://127.0.0.1:4100',
    steps: [5, 10, 20],
    out: null,
    syntheticIps: true,
    keepData: false,
  };
  for (let i = 2; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--url' && argv[i + 1]) {
      args.url = argv[++i].replace(/\/$/, '');
    } else if (a === '--steps' && argv[i + 1]) {
      args.steps = argv[++i]
        .split(',')
        .map((n) => Number.parseInt(n.trim(), 10))
        .filter((n) => Number.isFinite(n) && n > 0);
    } else if (a === '--out' && argv[i + 1]) {
      args.out = argv[++i];
    } else if (a === '--no-synthetic-ips') {
      args.syntheticIps = false;
    } else if (a === '--keep-data') {
      args.keepData = true;
    }
  }
  return args;
}

const BLOCKED_PRODUCTION_HOSTS = new Set([
  'relay-server-dq37.onrender.com',
  'allgood-chat.vercel.app',
  'allgood.chat',
  'www.allgood.chat',
]);

function assertSafeTarget(targetUrl) {
  const parsed = new URL(targetUrl);
  const host = parsed.hostname.toLowerCase();
  if (BLOCKED_PRODUCTION_HOSTS.has(host)) {
    throw new Error(
      `SAFETY BLOCK: Refusing to run load test against production host "${host}". ` +
        `Use a dedicated staging service or localhost.`,
    );
  }
  const isLocal = host === '127.0.0.1' || host === 'localhost' || host === '::1';
  if (!isLocal && process.env.LOAD_TEST_ALLOW_REMOTE !== '1') {
    throw new Error(
      `Refusing to run load test against non-localhost target "${targetUrl}". ` +
        `Set LOAD_TEST_ALLOW_REMOTE=1 explicitly if authorized against a dedicated staging environment.`,
    );
  }
  return isLocal ? 'local' : 'staging-remote';
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[idx] * 100) / 100;
}

function summarizeTimings(results, durationMs) {
  const statusCodes = {};
  const okLatencies = [];
  let succeeded = 0;
  let failed = 0;
  for (const r of results) {
    const key = String(r.status ?? 'ERR');
    statusCodes[key] = (statusCodes[key] ?? 0) + 1;
    if (r.ok) {
      succeeded += 1;
      okLatencies.push(r.ms);
    } else {
      failed += 1;
    }
  }
  okLatencies.sort((a, b) => a - b);
  const avgMs =
    okLatencies.length > 0
      ? Math.round((okLatencies.reduce((s, v) => s + v, 0) / okLatencies.length) * 100) / 100
      : 0;
  const throughputOkPerSec =
    durationMs > 0 ? Math.round((succeeded / (durationMs / 1000)) * 100) / 100 : 0;

  return {
    attempts: results.length,
    succeeded,
    failed,
    statusCodes,
    durationMs: Math.round(durationMs * 100) / 100,
    throughputOkPerSec,
    latencyMs: {
      avg: avgMs,
      p50: percentile(okLatencies, 50),
      p95: percentile(okLatencies, 95),
      p99: percentile(okLatencies, 99),
      max: okLatencies.length > 0 ? Math.round(okLatencies[okLatencies.length - 1] * 100) / 100 : 0,
    },
  };
}

async function apiJson(baseUrl, route, options = {}) {
  const headers = { ...(options.headers ?? {}) };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  if (options.clientIp) {
    headers['X-Forwarded-For'] = options.clientIp;
  }

  const t0 = performance.now();
  try {
    const res = await fetch(`${baseUrl}${route}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return {
      ok: res.ok,
      status: res.status,
      ms: performance.now() - t0,
      json,
      cookies: res.headers.getSetCookie ? res.headers.getSetCookie() : [],
    };
  } catch (err) {
    return {
      ok: false,
      status: 'NET_ERR',
      ms: performance.now() - t0,
      error: err instanceof Error ? err.message : String(err),
      json: null,
      cookies: [],
    };
  }
}

async function sampleTelemetry(baseUrl) {
  const res = await apiJson(baseUrl, '/api/health/ready');
  if (!res.ok || !res.json) {
    return { ok: false, status: res.status };
  }
  return {
    ok: Boolean(res.json.ok),
    status: res.status,
    mongodbLatencyMs: res.json.checks?.mongodb?.latencyMs ?? null,
    redisLatencyMs: res.json.checks?.redis?.latencyMs ?? null,
    runtime: res.json.runtime ?? null,
  };
}

function connectSocket(baseUrl, token, clientIp) {
  const t0 = performance.now();
  return new Promise((resolve) => {
    const sock = ioClient(baseUrl, {
      auth: { token },
      transports: ['websocket'],
      reconnection: false,
      extraHeaders: clientIp ? { 'X-Forwarded-For': clientIp } : undefined,
    });
    const timer = setTimeout(() => {
      sock.disconnect();
      resolve({ ok: false, status: 'WS_TIMEOUT', ms: performance.now() - t0, socket: null });
    }, 8_000);
    sock.once('connect', () => {
      clearTimeout(timer);
      resolve({ ok: true, status: 'WS_OPEN', ms: performance.now() - t0, socket: sock });
    });
    sock.once('connect_error', (err) => {
      clearTimeout(timer);
      sock.disconnect();
      resolve({
        ok: false,
        status: `WS_ERR:${err.message || 'unknown'}`,
        ms: performance.now() - t0,
        socket: null,
      });
    });
  });
}

function waitSocketEvent(socket, event, timeoutMs = 6_000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`timeout:${event}`));
    }, timeoutMs);
    const handler = (payload) => {
      clearTimeout(timer);
      resolve(payload);
    };
    socket.once(event, handler);
  });
}

async function runStep(baseUrl, concurrency, runId, syntheticIps) {
  const userCount = Math.max(2, concurrency);
  const password = 'LoadTest!Password123';
  const users = [];

  const ipFor = (idx) =>
    syntheticIps ? `198.51.100.${(idx % 250) + 1}` : undefined;

  const stepStartWall = performance.now();
  const telemetryBefore = await sampleTelemetry(baseUrl);

  // 1. Register synthetic accounts
  const regStart = performance.now();
  const regResults = await Promise.all(
    Array.from({ length: userCount }, async (_, idx) => {
      const email = `loadtest-${runId}-c${concurrency}-u${idx}@example.test`;
      const clientIp = ipFor(idx);
      const r = await apiJson(baseUrl, '/api/auth/register', {
        method: 'POST',
        clientIp,
        body: {
          email,
          name: `LT User ${idx}`,
          password,
          dpdpConsentAccepted: true,
          ageConfirmed18Plus: true,
        },
      });
      if (r.ok && r.json?.accessToken && r.json?.user?.id) {
        users.push({
          idx,
          email,
          password,
          clientIp,
          id: r.json.user.id,
          token: r.json.accessToken,
        });
      }
      return r;
    }),
  );
  const regSummary = summarizeTimings(regResults, performance.now() - regStart);

  // 2. Concurrent login verification
  const loginStart = performance.now();
  const loginResults = await Promise.all(
    users.map(async (u) => {
      const r = await apiJson(baseUrl, '/api/auth/login', {
        method: 'POST',
        clientIp: u.clientIp,
        body: { email: u.email, password: u.password },
      });
      if (r.ok && r.json?.accessToken) {
        u.token = r.json.accessToken;
      }
      return r;
    }),
  );
  const loginSummary = summarizeTimings(loginResults, performance.now() - loginStart);

  // Pair users for conversations, messaging, WS fanout, and call signaling
  const pairs = [];
  for (let i = 0; i + 1 < users.length; i += 2) {
    pairs.push({ a: users[i], b: users[i + 1], convId: null });
  }

  // Create direct conversations for each pair
  await Promise.all(
    pairs.map(async (p) => {
      const r = await apiJson(baseUrl, '/api/conversations/direct', {
        method: 'POST',
        token: p.a.token,
        clientIp: p.a.clientIp,
        body: { userId: p.b.id },
      });
      if (r.ok && r.json?.id) {
        p.convId = r.json.id;
      }
    }),
  );
  const activePairs = pairs.filter((p) => Boolean(p.convId));

  // 3. Concurrent WebSocket connections
  const wsConnStart = performance.now();
  const wsResults = await Promise.all(
    users.map(async (u) => {
      const res = await connectSocket(baseUrl, u.token, u.clientIp);
      u.socket = res.socket;
      return res;
    }),
  );
  const wsConnSummary = summarizeTimings(wsResults, performance.now() - wsConnStart);

  // 4. Concurrent message sending via Socket.IO (2 messages per pair concurrently)
  const fanoutPairs = activePairs.filter((p) => p.a.socket && p.b.socket);
  const sendStart = performance.now();
  const sendResults = await Promise.all(
    fanoutPairs.flatMap((p, idx) =>
      [
        { sock: p.a.socket, text: `loadtest-msg-a-${idx}-${runId}` },
        { sock: p.b.socket, text: `loadtest-msg-b-${idx}-${runId}` },
      ].map(async ({ sock, text }) => {
        const t0 = performance.now();
        try {
          const ack = await new Promise((resolve) => {
            sock.emit(
              'message:send',
              { conversationId: p.convId, clientId: crypto.randomUUID(), text },
              resolve,
            );
          });
          return ack?.ok
            ? { ok: true, status: 'MSG_SENT', ms: performance.now() - t0 }
            : { ok: false, status: `MSG_FAIL:${ack?.error ?? 'ERR'}`, ms: performance.now() - t0 };
        } catch (err) {
          return {
            ok: false,
            status: err instanceof Error ? err.message : 'MSG_ERR',
            ms: performance.now() - t0,
          };
        }
      }),
    ),
  );
  const sendSummary = summarizeTimings(sendResults, performance.now() - sendStart);

  // 5. Real-time WebSocket message fanout latency (A emits -> B receives message:new)
  const fanoutStart = performance.now();
  const fanoutResults = await Promise.all(
    fanoutPairs.map(async (p, idx) => {
      const t0 = performance.now();
      try {
        const receivedP = waitSocketEvent(p.b.socket, 'message:new', 6_000);
        const ack = await new Promise((resolve) => {
          p.a.socket.emit(
            'message:send',
            {
              conversationId: p.convId,
              clientId: crypto.randomUUID(),
              text: `ws-fanout-${idx}-${runId}`,
            },
            resolve,
          );
        });
        if (!ack?.ok) {
          return { ok: false, status: 'WS_ACK_FAIL', ms: performance.now() - t0 };
        }
        await receivedP;
        return { ok: true, status: 'WS_DELIVERED', ms: performance.now() - t0 };
      } catch (err) {
        return {
          ok: false,
          status: err instanceof Error ? err.message : 'WS_FANOUT_ERR',
          ms: performance.now() - t0,
        };
      }
    }),
  );
  const fanoutSummary = summarizeTimings(fanoutResults, performance.now() - fanoutStart);

  // 6. Conversation listing (after messages exist)
  const listStart = performance.now();
  const listResults = await Promise.all(
    users.map((u) =>
      apiJson(baseUrl, '/api/conversations', {
        token: u.token,
        clientIp: u.clientIp,
      }),
    ),
  );
  const listSummary = summarizeTimings(listResults, performance.now() - listStart);

  // 7. Message history retrieval
  const histStart = performance.now();
  const histResults = await Promise.all(
    activePairs.flatMap((p) => [
      apiJson(baseUrl, `/api/conversations/${p.convId}/messages`, {
        token: p.a.token,
        clientIp: p.a.clientIp,
      }),
      apiJson(baseUrl, `/api/conversations/${p.convId}/messages`, {
        token: p.b.token,
        clientIp: p.b.clientIp,
      }),
    ]),
  );
  const histSummary = summarizeTimings(histResults, performance.now() - histStart);

  // 8. Concurrent call signaling (invite -> incoming -> accept -> end)
  const callStart = performance.now();
  const callResults = await Promise.all(
    fanoutPairs.map(async (p) => {
      const t0 = performance.now();
      try {
        const incomingP = waitSocketEvent(p.b.socket, 'call:incoming', 6_000);
        const inv = await new Promise((resolve) => {
          p.a.socket.emit('call:invite', { conversationId: p.convId, kind: 'audio' }, resolve);
        });
        if (!inv?.ok || !inv.call?.callId) {
          return { ok: false, status: `CALL_INV_FAIL:${inv?.error?.code ?? 'ERR'}`, ms: performance.now() - t0 };
        }
        const callId = inv.call.callId;
        await incomingP;
        const acc = await new Promise((resolve) => {
          p.b.socket.emit('call:accept', { callId }, resolve);
        });
        if (!acc?.ok) {
          return { ok: false, status: 'CALL_ACC_FAIL', ms: performance.now() - t0 };
        }
        const endedP = waitSocketEvent(p.b.socket, 'call:ended', 6_000);
        p.a.socket.emit('call:end', { callId });
        await endedP;
        return { ok: true, status: 'CALL_CYCLE_OK', ms: performance.now() - t0 };
      } catch (err) {
        return {
          ok: false,
          status: err instanceof Error ? err.message : 'CALL_ERR',
          ms: performance.now() - t0,
        };
      }
    }),
  );
  const callSummary = summarizeTimings(callResults, performance.now() - callStart);

  // 9. SSE push notification streams (mint native stream token -> open Bearer SSE -> POST /api/push/test -> verify data frame)
  const sseUsers = users.slice(0, Math.min(users.length, 10));
  const sseStart = performance.now();
  const sseResults = await Promise.all(
    sseUsers.map(async (u) => {
      const t0 = performance.now();
      const tokRes = await apiJson(baseUrl, '/api/push/native-stream-token', {
        method: 'POST',
        token: u.token,
        clientIp: u.clientIp,
      });
      if (!tokRes.ok || !tokRes.json?.streamToken) {
        return { ok: false, status: `SSE_TOK_${tokRes.status}`, ms: performance.now() - t0 };
      }

      const ac = new AbortController();
      const timeout = setTimeout(() => ac.abort(), 6_000);
      try {
        const headers = { Authorization: `Bearer ${tokRes.json.streamToken}` };
        if (u.clientIp) headers['X-Forwarded-For'] = u.clientIp;
        const streamRes = await fetch(`${baseUrl}/api/push/stream`, {
          headers,
          signal: ac.signal,
        });
        if (!streamRes.ok || !streamRes.body) {
          return { ok: false, status: `SSE_HTTP_${streamRes.status}`, ms: performance.now() - t0 };
        }

        const reader = streamRes.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let triggered = false;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          if (!triggered && buffer.includes(': connected')) {
            triggered = true;
            void apiJson(baseUrl, '/api/push/test', {
              method: 'POST',
              token: u.token,
              clientIp: u.clientIp,
            });
          }
          if (buffer.includes('data: ') && buffer.includes('"type":"test"')) {
            ac.abort();
            return { ok: true, status: 'SSE_PUSH_OK', ms: performance.now() - t0 };
          }
        }
        return { ok: false, status: 'SSE_EOF_BEFORE_PUSH', ms: performance.now() - t0 };
      } catch (err) {
        if (ac.signal.aborted) {
          return { ok: false, status: 'SSE_TIMEOUT', ms: performance.now() - t0 };
        }
        return {
          ok: false,
          status: err instanceof Error ? err.message : 'SSE_ERR',
          ms: performance.now() - t0,
        };
      } finally {
        clearTimeout(timeout);
        ac.abort();
      }
    }),
  );
  const sseSummary = summarizeTimings(sseResults, performance.now() - sseStart);

  // Disconnect all sockets
  for (const u of users) {
    try {
      u.socket?.disconnect();
    } catch {
      // ignore
    }
  }

  const telemetryAfter = await sampleTelemetry(baseUrl);
  const stepWallMs = performance.now() - stepStartWall;
  let cpuPctEstimate = null;
  if (
    typeof telemetryBefore.runtime?.cpuUserMs === 'number' &&
    typeof telemetryAfter.runtime?.cpuUserMs === 'number' &&
    stepWallMs > 0
  ) {
    const cpuDeltaMs =
      telemetryAfter.runtime.cpuUserMs -
      telemetryBefore.runtime.cpuUserMs +
      (telemetryAfter.runtime.cpuSystemMs - telemetryBefore.runtime.cpuSystemMs);
    cpuPctEstimate = Math.round((cpuDeltaMs / stepWallMs) * 1000) / 10;
  }

  // Cleanup synthetic accounts so zero test users remain
  let deletedAccounts = 0;
  let cleanupErrors = 0;
  if (!args.keepData) {
    await Promise.all(
      users.map(async (u) => {
        const del = await apiJson(baseUrl, '/api/users/me', {
          method: 'DELETE',
          token: u.token,
          clientIp: u.clientIp,
          body: { currentPassword: u.password, confirmText: 'DELETE' },
        });
        if (del.ok) deletedAccounts += 1;
        else cleanupErrors += 1;
      }),
    );
  }

  return {
    concurrency,
    syntheticUsers: users.length,
    activePairs: activePairs.length,
    stepWallMs: Math.round(stepWallMs),
    cpuPctEstimate,
    telemetryBefore,
    telemetryAfter,
    operations: {
      authRegister: regSummary,
      authLogin: loginSummary,
      messageSendRest: sendSummary,
      conversationList: listSummary,
      messageHistory: histSummary,
      websocketConnect: wsConnSummary,
      websocketFanout: fanoutSummary,
      callSignalingCycle: callSummary,
      ssePushDelivery: sseSummary,
    },
    cleanup: { deletedAccounts, cleanupErrors },
  };
}

const args = parseArgs(process.argv);

async function main() {
  const environment = assertSafeTarget(args.url);
  const runId = crypto.randomBytes(4).toString('hex');
  const startedAt = new Date().toISOString();

  const health = await apiJson(args.url, '/api/health');
  if (!health.ok) {
    throw new Error(`Target server ${args.url}/api/health is not healthy (status=${health.status})`);
  }

  const steps = [];
  for (const c of args.steps) {
    console.log(`[load-test] Running stepped concurrency c=${c} (runId=${runId})...`);
    const result = await runStep(args.url, c, runId, args.syntheticIps);
    steps.push(result);
    console.log(
      `[load-test] c=${c} done | register=${result.operations.authRegister.succeeded}/${result.operations.authRegister.attempts} ` +
        `send=${result.operations.messageSendRest.succeeded}/${result.operations.messageSendRest.attempts} ` +
        `wsFanout=${result.operations.websocketFanout.succeeded}/${result.operations.websocketFanout.attempts} ` +
        `calls=${result.operations.callSignalingCycle.succeeded}/${result.operations.callSignalingCycle.attempts} ` +
        `sse=${result.operations.ssePushDelivery.succeeded}/${result.operations.ssePushDelivery.attempts} ` +
        `rss=${result.telemetryAfter.runtime?.rssMb ?? '?'}MB`,
    );
  }

  const report = {
    runId,
    environment,
    targetUrl: args.url,
    startedAt,
    completedAt: new Date().toISOString(),
    steps,
  };

  if (args.out) {
    fs.mkdirSync(path.dirname(path.resolve(args.out)), { recursive: true });
    fs.writeFileSync(args.out, JSON.stringify(report, null, 2), 'utf8');
    console.log(`[load-test] Report saved to ${args.out}`);
  } else {
    console.log(JSON.stringify(report, null, 2));
  }
}

main().catch((err) => {
  console.error('[load-test] Fatal error:', err);
  process.exit(1);
});
