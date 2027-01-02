#!/usr/bin/env node
/**
 * Two-instance staging soak & failover validation harness for AllGood.
 *
 * Modes:
 *  1. Remote staging dual-instance:
 *     LOAD_TEST_ALLOW_REMOTE=1 node scripts/load-test/staging-soak.mjs \
 *       --node-a https://staging-a.example.com --node-b https://staging-b.example.com --out staging-soak.json
 *
 *  2. Local real-infrastructure dual-process (real MongoDB Atlas + real Redis):
 *     STAGING_MONGO_URL="mongodb+srv://..." STAGING_REDIS_URL="rediss://..." \
 *       node scripts/load-test/staging-soak.mjs --spawn-two-local --out staging-soak.json
 *
 * Safety:
 *  - Hard-blocks production hosts even if LOAD_TEST_ALLOW_REMOTE=1 is set.
 *  - Uses ONLY synthetic `soak-<runId>-*@example.test` accounts and deletes all of them on exit.
 *  - Never touches real user accounts or real private messages.
 */

import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const serverDir = path.resolve(__dirname, '../../apps/server');
const requireFromServer = createRequire(path.join(serverDir, 'package.json'));
const { io: ioClient } = requireFromServer('socket.io-client');

const BLOCKED_PRODUCTION_HOSTS = new Set([
  'relay-server-dq37.onrender.com',
  'allgood-chat.vercel.app',
  'allgood.chat',
  'www.allgood.chat',
]);

function parseArgs(argv) {
  const args = {
    nodeA: null,
    nodeB: null,
    spawnTwoLocal: false,
    pairs: 6,
    out: null,
  };
  for (let i = 2; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--node-a' && argv[i + 1]) args.nodeA = argv[++i].replace(/\/$/, '');
    else if (a === '--node-b' && argv[i + 1]) args.nodeB = argv[++i].replace(/\/$/, '');
    else if (a === '--spawn-two-local') args.spawnTwoLocal = true;
    else if (a === '--pairs' && argv[i + 1]) args.pairs = Math.max(2, Number.parseInt(argv[++i], 10) || 6);
    else if (a === '--out' && argv[i + 1]) args.out = argv[++i];
  }
  return args;
}

function assertSafeUrl(rawUrl) {
  const parsed = new URL(rawUrl);
  const host = parsed.hostname.toLowerCase();
  if (BLOCKED_PRODUCTION_HOSTS.has(host)) {
    throw new Error(`SAFETY BLOCK: Refusing to run staging soak against production host "${host}".`);
  }
  const isLocal = host === '127.0.0.1' || host === 'localhost' || host === '::1';
  if (!isLocal && process.env.LOAD_TEST_ALLOW_REMOTE !== '1') {
    throw new Error(
      `Refusing to target remote host "${host}" without LOAD_TEST_ALLOW_REMOTE=1.`,
    );
  }
}

async function apiJson(baseUrl, route, opts = {}) {
  const headers = { ...(opts.headers ?? {}) };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.clientIp) headers['X-Forwarded-For'] = opts.clientIp;
  const t0 = performance.now();
  const res = await fetch(`${baseUrl}${route}`, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { ok: res.ok, status: res.status, ms: performance.now() - t0, json };
}

function connectSocket(baseUrl, token, clientIp) {
  return new Promise((resolve, reject) => {
    const sock = ioClient(baseUrl, {
      auth: { token },
      transports: ['websocket'],
      reconnection: false,
      extraHeaders: clientIp ? { 'X-Forwarded-For': clientIp } : undefined,
    });
    const timer = setTimeout(() => {
      sock.disconnect();
      reject(new Error(`Socket connect timeout to ${baseUrl}`));
    }, 10_000);
    sock.once('connect', () => {
      clearTimeout(timer);
      resolve(sock);
    });
    sock.once('connect_error', (err) => {
      clearTimeout(timer);
      sock.disconnect();
      reject(err);
    });
  });
}

function waitEvent(sock, event, timeoutMs = 8_000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      sock.off(event, handler);
      reject(new Error(`Timed out waiting for ${event}`));
    }, timeoutMs);
    const handler = (payload) => {
      clearTimeout(timer);
      resolve(payload);
    };
    sock.once(event, handler);
  });
}

async function waitForReady(baseUrl, timeoutMs = 45_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const r = await apiJson(baseUrl, '/api/health/ready');
      if (r.ok && r.json?.ok) return r.json;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Instance at ${baseUrl} did not become ready within ${timeoutMs}ms`);
}

function spawnCompiledReplica(port, mongoUrl, redisUrl) {
  const child = spawn(process.execPath, ['dist/index.js'], {
    cwd: serverDir,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(port),
      USE_IN_MEMORY_DB: 'false',
      MONGO_URL: mongoUrl,
      REDIS_URL: redisUrl,
      TRUST_PROXY: '1',
      DEMO_BOT_ENABLED: 'false',
      WEB_ORIGIN: 'http://localhost:3000',
      JWT_ACCESS_SECRET: process.env.STAGING_JWT_ACCESS_SECRET || 'staging-soak-access-secret-at-least-32-chars!!',
      JWT_REFRESH_SECRET: process.env.STAGING_JWT_REFRESH_SECRET || 'staging-soak-refresh-secret-at-least-32-chars!!',
      UV_THREADPOOL_SIZE: '8',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return child;
}

async function main() {
  const args = parseArgs(process.argv);
  const runId = crypto.randomBytes(4).toString('hex');
  const password = 'StagingSoak!Password123';
  const spawnedChildren = [];

  let nodeA = args.nodeA;
  let nodeB = args.nodeB;
  let environment = 'staging-remote-two-instance';

  if (args.spawnTwoLocal) {
    const mongoUrl = process.env.STAGING_MONGO_URL;
    const redisUrl = process.env.STAGING_REDIS_URL;
    if (!mongoUrl || !redisUrl) {
      throw new Error(
        'STAGING_MONGO_URL and STAGING_REDIS_URL environment variables are required for --spawn-two-local against real MongoDB Atlas + real Redis.',
      );
    }
    environment = 'staging-real-infra-dual-local-process';
    nodeA = 'http://127.0.0.1:4201';
    nodeB = 'http://127.0.0.1:4202';
    spawnedChildren.push(spawnCompiledReplica(4201, mongoUrl, redisUrl));
    spawnedChildren.push(spawnCompiledReplica(4202, mongoUrl, redisUrl));
  } else {
    if (!nodeA || !nodeB) {
      throw new Error('Provide --node-a and --node-b (or --spawn-two-local with STAGING_MONGO_URL & STAGING_REDIS_URL).');
    }
    assertSafeUrl(nodeA);
    assertSafeUrl(nodeB);
  }

  const createdUsers = [];
  const sockets = [];
  const checks = {};

  try {
    const [readyA, readyB] = await Promise.all([waitForReady(nodeA), waitForReady(nodeB)]);
    checks.initialReadiness = {
      ok: Boolean(readyA.ok && readyB.ok),
      nodeA: { mongoMs: readyA.checks?.mongodb?.latencyMs, redisMs: readyA.checks?.redis?.latencyMs, runtime: readyA.runtime },
      nodeB: { mongoMs: readyB.checks?.mongodb?.latencyMs, redisMs: readyB.checks?.redis?.latencyMs, runtime: readyB.runtime },
    };

    // Provision synthetic user pairs across Node A and Node B
    const pairs = [];
    for (let i = 0; i < args.pairs; i += 1) {
      const ipA = `198.51.100.${(i * 2 + 10) % 250}`;
      const ipB = `198.51.100.${(i * 2 + 11) % 250}`;
      const [regA, regB] = await Promise.all([
        apiJson(nodeA, '/api/auth/register', {
          method: 'POST',
          clientIp: ipA,
          body: {
            email: `soak-${runId}-a${i}@example.test`,
            name: `SoakA ${i}`,
            password,
            dpdpConsentAccepted: true,
            ageConfirmed18Plus: true,
          },
        }),
        apiJson(nodeB, '/api/auth/register', {
          method: 'POST',
          clientIp: ipB,
          body: {
            email: `soak-${runId}-b${i}@example.test`,
            name: `SoakB ${i}`,
            password,
            dpdpConsentAccepted: true,
            ageConfirmed18Plus: true,
          },
        }),
      ]);
      if (!regA.ok || !regB.ok) {
        throw new Error(`Registration failed on pair ${i}: A=${regA.status} B=${regB.status}`);
      }
      const userA = { id: regA.json.user.id, token: regA.json.accessToken, ip: ipA, node: nodeA };
      const userB = { id: regB.json.user.id, token: regB.json.accessToken, ip: ipB, node: nodeB };
      createdUsers.push(userA, userB);

      const conv = await apiJson(nodeA, '/api/conversations/direct', {
        method: 'POST',
        token: userA.token,
        clientIp: userA.ip,
        body: { userId: userB.id },
      });
      if (!conv.ok) throw new Error(`Conversation creation failed: ${conv.status}`);
      pairs.push({ a: userA, b: userB, convId: conv.json.id });
    }

    // 1. Cross-instance WebSocket connections + message fanout + zero-duplicate verification
    const fanoutLatencies = [];
    let duplicateMessages = 0;
    for (const p of pairs) {
      p.sockA = await connectSocket(nodeA, p.a.token, p.a.ip);
      p.sockB = await connectSocket(nodeB, p.b.token, p.b.ip);
      sockets.push(p.sockA, p.sockB);
    }

    await Promise.all(
      pairs.map(async (p, idx) => {
        let count = 0;
        const clientId = crypto.randomUUID();
        const t0 = performance.now();
        const firstDelivery = new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('cross-node message timeout')), 8_000);
          p.sockB.on('message:new', (msg) => {
            if (msg?.clientId === clientId) {
              count += 1;
              if (count === 1) {
                clearTimeout(timer);
                resolve(performance.now() - t0);
              }
            }
          });
        });
        const ack = await new Promise((resolve) => {
          p.sockA.emit(
            'message:send',
            { conversationId: p.convId, clientId, text: `soak-xnode-${idx}-${runId}` },
            resolve,
          );
        });
        if (!ack?.ok) throw new Error(`message:send ack failed on pair ${idx}`);
        fanoutLatencies.push(await firstDelivery);
        await new Promise((r) => setTimeout(r, 150));
        if (count > 1) duplicateMessages += count - 1;
      }),
    );
    fanoutLatencies.sort((a, b) => a - b);
    checks.crossInstanceMessaging = {
      ok: fanoutLatencies.length === pairs.length && duplicateMessages === 0,
      delivered: fanoutLatencies.length,
      expected: pairs.length,
      duplicateMessages,
      p50Ms: Math.round(fanoutLatencies[Math.floor(fanoutLatencies.length * 0.5)] * 100) / 100,
      maxMs: Math.round(fanoutLatencies[fanoutLatencies.length - 1] * 100) / 100,
    };

    // 2. Cross-instance Call Signaling + Exact-once Call History
    const callPair = pairs[0];
    const incomingP = waitEvent(callPair.sockB, 'call:incoming');
    const inv = await new Promise((resolve) => {
      callPair.sockA.emit('call:invite', { conversationId: callPair.convId, kind: 'audio' }, resolve);
    });
    if (!inv?.ok) throw new Error('Cross-instance call invite failed');
    const callId = inv.call.callId;
    await incomingP;

    const activeOnB = await apiJson(nodeB, `/api/calls/active/${callPair.convId}`, {
      token: callPair.b.token,
      clientIp: callPair.b.ip,
    });
    const acc = await new Promise((resolve) => {
      callPair.sockB.emit('call:accept', { callId }, resolve);
    });
    if (!acc?.ok) throw new Error('Cross-instance call accept failed');

    const endA = waitEvent(callPair.sockA, 'call:ended');
    const endB = waitEvent(callPair.sockB, 'call:ended');
    callPair.sockA.emit('call:end', { callId });
    callPair.sockB.emit('call:end', { callId });
    await Promise.all([endA, endB]);
    await new Promise((r) => setTimeout(r, 300));

    const hist = await apiJson(nodeB, `/api/conversations/${callPair.convId}/messages`, {
      token: callPair.b.token,
      clientIp: callPair.b.ip,
    });
    const callHistoryEntries = (hist.json?.messages ?? []).filter(
      (m) => m.type === 'call' && m.callInfo?.callId === callId,
    );
    checks.crossInstanceCallSignaling = {
      ok: activeOnB.json?.call?.callId === callId && callHistoryEntries.length === 1,
      activeSeenOnNodeB: activeOnB.json?.call?.callId === callId,
      callHistoryEntries: callHistoryEntries.length,
    };

    // 3. Cross-instance SSE Push Routing (open SSE on Node B, trigger POST /api/push/test on Node A)
    const sseUser = pairs[1].b;
    const tokRes = await apiJson(nodeB, '/api/push/native-stream-token', {
      method: 'POST',
      token: sseUser.token,
      clientIp: sseUser.ip,
    });
    let sseCrossDelivered = false;
    const sseStart = performance.now();
    const ac = new AbortController();
    const sseTimeout = setTimeout(() => ac.abort(), 8_000);
    try {
      const streamRes = await fetch(`${nodeB}/api/push/stream`, {
        headers: {
          Authorization: `Bearer ${tokRes.json.streamToken}`,
          'X-Forwarded-For': sseUser.ip,
        },
        signal: ac.signal,
      });
      const reader = streamRes.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      let triggered = false;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        if (!triggered && buf.includes(': connected')) {
          triggered = true;
          // Trigger push on NODE A while SSE stream lives on NODE B!
          void apiJson(nodeA, '/api/push/test', {
            method: 'POST',
            token: sseUser.token,
            clientIp: sseUser.ip,
          });
        }
        if (buf.includes('data: ') && buf.includes('"type":"test"')) {
          sseCrossDelivered = true;
          ac.abort();
          break;
        }
      }
    } catch {
      // aborted cleanly on delivery or timeout
    } finally {
      clearTimeout(sseTimeout);
    }
    checks.crossInstanceSsePush = {
      ok: sseCrossDelivered,
      latencyMs: Math.round((performance.now() - sseStart) * 100) / 100,
    };

    // 4. Controlled Replica Failover & Call Survival (only when we own local spawned replicas)
    if (args.spawnTwoLocal && spawnedChildren.length === 2) {
      const failPair = pairs[1];
      const inv2 = await new Promise((resolve) => {
        failPair.sockA.emit('call:invite', { conversationId: failPair.convId, kind: 'audio' }, resolve);
      });
      const failoverCallId = inv2.call.callId;
      await new Promise((resolve) => {
        failPair.sockB.emit('call:accept', { callId: failoverCallId }, resolve);
      });

      // Gracefully terminate Node A (simulating rolling deploy / replica failure)
      const childA = spawnedChildren[0];
      const exitPromise = new Promise((resolve) => childA.once('exit', (code) => resolve(code)));
      childA.kill('SIGTERM');
      const exitCode = await Promise.race([
        exitPromise,
        new Promise((resolve) => setTimeout(() => resolve('TIMEOUT'), 10_000)),
      ]);

      // Reconnect User A to surviving Node B within the 15s disconnect grace window
      const sockAFailover = await connectSocket(nodeB, failPair.a.token, failPair.a.ip);
      sockets.push(sockAFailover);
      await new Promise((r) => setTimeout(r, 250));

      const survivingCall = await apiJson(nodeB, `/api/calls/active/${failPair.convId}`, {
        token: failPair.b.token,
        clientIp: failPair.b.ip,
      });
      sockAFailover.emit('call:end', { callId: failoverCallId });

      checks.replicaFailoverAndCallSurvival = {
        ok: survivingCall.json?.call?.callId === failoverCallId,
        nodeAGracefulExitCode: exitCode,
        activeCallPreservedOnNodeB: survivingCall.json?.call?.callId === failoverCallId,
      };
    }

    const finalReadyB = await apiJson(nodeB, '/api/health/ready');
    checks.finalReadinessNodeB = {
      ok: Boolean(finalReadyB.ok && finalReadyB.json?.ok),
      runtime: finalReadyB.json?.runtime ?? null,
    };

    const report = {
      runId,
      environment,
      nodeA,
      nodeB,
      completedAt: new Date().toISOString(),
      allPassed: Object.values(checks).every((c) => c.ok),
      checks,
    };

    if (args.out) {
      fs.mkdirSync(path.dirname(path.resolve(args.out)), { recursive: true });
      fs.writeFileSync(args.out, JSON.stringify(report, null, 2), 'utf8');
    }
    console.log(JSON.stringify(report, null, 2));
    if (!report.allPassed) process.exitCode = 1;
  } finally {
    for (const s of sockets) {
      try {
        s.disconnect();
      } catch {
        // ignore
      }
    }
    // Always delete synthetic accounts using surviving Node B
    await Promise.allSettled(
      createdUsers.map((u) =>
        apiJson(nodeB, '/api/users/me', {
          method: 'DELETE',
          token: u.token,
          clientIp: u.ip,
          body: { currentPassword: password, confirmText: 'DELETE' },
        }),
      ),
    );
    for (const child of spawnedChildren) {
      if (child && !child.killed) {
        try {
          child.kill('SIGTERM');
        } catch {
          // ignore
        }
      }
    }
  }
}

main().catch((err) => {
  console.error('[staging-soak] Fatal error:', err);
  process.exit(1);
});
