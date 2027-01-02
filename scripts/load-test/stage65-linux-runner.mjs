#!/usr/bin/env node
/**
 * Stage 6.5 Zero-Cost Co-Located Linux Multi-Replica Validation Runner.
 *
 * Runs strictly against isolated local/CI MongoDB + Redis (never production):
 *   1. Independent intra-host MongoDB & Redis ping RTT (2 warmups + 20 samples).
 *   2. Full two-instance Linux soak + POSIX SIGTERM failover (`staging-soak.mjs --spawn-two-local --pairs 6`).
 *   3. Zero-downtime Linux rolling restart (`A+B -> A+B+C -> SIGTERM A -> B+C`) with active call survival.
 *   4. Two-replica round-robin load-balanced concurrency suite (`c = 16, 50, 100`) with `X-AllGood-Instance` distribution.
 */

import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import net from 'node:net';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '../..');
const serverDir = path.resolve(__dirname, '../../apps/server');
const requireFromServer = createRequire(path.join(serverDir, 'package.json'));
const mongoose = requireFromServer('mongoose');
const { Redis } = requireFromServer('ioredis');
const { io: ioClient } = requireFromServer('socket.io-client');

function parseArgs(argv) {
  const args = { outDir: path.join(repoRoot, 'stage65-reports') };
  for (let i = 2; i < argv.length; i += 1) {
    if (argv[i] === '--out-dir' && argv[i + 1]) {
      args.outDir = path.resolve(argv[++i]);
    }
  }
  return args;
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[idx] * 100) / 100;
}

function summarize(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const avg = sorted.length > 0 ? sorted.reduce((s, v) => s + v, 0) / sorted.length : 0;
  return {
    samples: sorted.length,
    avgMs: Math.round(avg * 100) / 100,
    p50Ms: percentile(sorted, 50),
    p95Ms: percentile(sorted, 95),
    p99Ms: percentile(sorted, 99),
    maxMs: sorted.length > 0 ? Math.round(sorted[sorted.length - 1] * 100) / 100 : 0,
  };
}

function assertLocalOnly(mongoUrl, redisUrl) {
  const pm = new URL(mongoUrl);
  const pr = new URL(redisUrl);
  const localHosts = new Set(['127.0.0.1', 'localhost', '::1']);
  if (!localHosts.has(pm.hostname.toLowerCase())) {
    throw new Error(`SAFETY BLOCK: STAGING_MONGO_URL must target localhost/127.0.0.1 in CI runner (got ${pm.hostname}).`);
  }
  if (!localHosts.has(pr.hostname.toLowerCase())) {
    throw new Error(`SAFETY BLOCK: STAGING_REDIS_URL must target localhost/127.0.0.1 in CI runner (got ${pr.hostname}).`);
  }
  const dbName = pm.pathname.replace(/^\/+/, '').trim().toLowerCase();
  if (!/(staging|soak|sandbox|dev)/.test(dbName)) {
    throw new Error(`SAFETY BLOCK: database name "${dbName}" must identify staging/soak/sandbox/dev.`);
  }
}

async function measureIntraHostRtt(mongoUrl, redisUrl) {
  const redis = new Redis(redisUrl, { maxRetriesPerRequest: 2 });
  await mongoose.connect(mongoUrl, { maxPoolSize: 5, serverSelectionTimeoutMS: 5_000 });
  try {
    // 2 warmups each
    for (let i = 0; i < 2; i += 1) {
      await mongoose.connection.db.admin().ping();
      await redis.ping();
    }
    const mongoSamples = [];
    const redisSamples = [];
    for (let i = 0; i < 20; i += 1) {
      const m0 = performance.now();
      await mongoose.connection.db.admin().ping();
      mongoSamples.push(performance.now() - m0);

      const r0 = performance.now();
      await redis.ping();
      redisSamples.push(performance.now() - r0);
    }
    return {
      ok: true,
      mongodb: summarize(mongoSamples),
      redis: summarize(redisSamples),
    };
  } finally {
    await redis.quit().catch(() => undefined);
    await mongoose.disconnect().catch(() => undefined);
  }
}

function runNodeScript(scriptPath, scriptArgs, extraEnv = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [scriptPath, ...scriptArgs], {
      cwd: repoRoot,
      env: { ...process.env, ...extraEnv },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => {
      const s = d.toString();
      stdout += s;
      process.stdout.write(s);
    });
    child.stderr.on('data', (d) => {
      const s = d.toString();
      stderr += s;
      process.stderr.write(s);
    });
    child.on('exit', (code) => {
      if (code === 0) resolve({ stdout, stderr, code });
      else reject(new Error(`${path.basename(scriptPath)} exited with code ${code}\n${stderr}`));
    });
  });
}

function spawnReplica(port, mongoUrl, redisUrl, jwtAccessSecret, jwtRefreshSecret) {
  const child = spawn(process.execPath, ['dist/index.js'], {
    cwd: serverDir,
    env: {
      PATH: process.env.PATH ?? '',
      HOME: process.env.HOME ?? '/tmp',
      NODE_ENV: 'production',
      PORT: String(port),
      USE_IN_MEMORY_DB: 'false',
      MONGO_URL: mongoUrl,
      REDIS_URL: redisUrl,
      TRUST_PROXY: '1',
      DEMO_BOT_ENABLED: 'false',
      WEB_ORIGIN: 'http://localhost:3000',
      JWT_ACCESS_SECRET: jwtAccessSecret,
      JWT_REFRESH_SECRET: jwtRefreshSecret,
      UV_THREADPOOL_SIZE: '8',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let tail = '';
  const append = (d) => {
    tail = (tail + d.toString()).slice(-4000);
  };
  child.stdout.on('data', append);
  child.stderr.on('data', append);
  child.getLogs = () => tail;
  return child;
}

async function waitForReady(port, child, timeoutMs = 45_000) {
  const url = `http://127.0.0.1:${port}/api/health/ready`;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Replica on ${port} exited early (${child.exitCode}). Logs:\n${child.getLogs()}`);
    }
    try {
      const res = await fetch(url);
      if (res.ok) {
        const body = await res.json();
        return {
          body,
          instanceHeader: res.headers.get('x-allgood-instance'),
        };
      }
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Replica on ${port} failed to become ready within ${timeoutMs}ms. Logs:\n${child.getLogs()}`);
}

function terminateGracefully(child, timeoutMs = 15_000) {
  return new Promise((resolve) => {
    if (!child || child.exitCode !== null) {
      resolve({ exitCode: child?.exitCode ?? null, signal: child?.signalCode ?? null, ms: 0 });
      return;
    }
    const t0 = performance.now();
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        // ignore
      }
      resolve({
        exitCode: child.exitCode,
        signal: 'SIGKILL-TIMEOUT',
        ms: Math.round((performance.now() - t0) * 100) / 100,
      });
    }, timeoutMs);
    child.once('exit', (code, signal) => {
      clearTimeout(timer);
      resolve({
        exitCode: code,
        signal,
        ms: Math.round((performance.now() - t0) * 100) / 100,
      });
    });
    child.kill('SIGTERM');
  });
}

function createRoundRobinProxy(listenPort, initialPorts) {
  let backends = [...initialPorts];
  let idx = 0;
  let httpInstanceHits = {};
  let wsUpgradeCounts = {};
  const agents = new Map();

  function getAgent(port) {
    if (!agents.has(port)) {
      agents.set(port, new http.Agent({ keepAlive: true, maxSockets: 256 }));
    }
    return agents.get(port);
  }

  function pickBackend() {
    if (backends.length === 0) return null;
    const port = backends[idx % backends.length];
    idx = (idx + 1) % 1_000_000_000;
    return port;
  }

  const server = http.createServer((req, res) => {
    const port = pickBackend();
    if (!port) {
      res.writeHead(503);
      res.end('No backends available');
      return;
    }
    const proxyReq = http.request(
      {
        host: '127.0.0.1',
        port,
        method: req.method,
        path: req.url,
        headers: { ...req.headers, host: `127.0.0.1:${port}` },
        agent: getAgent(port),
      },
      (proxyRes) => {
        const inst = proxyRes.headers['x-allgood-instance'];
        if (typeof inst === 'string' && inst.length > 0) {
          httpInstanceHits[inst] = (httpInstanceHits[inst] ?? 0) + 1;
        }
        res.writeHead(proxyRes.statusCode ?? 502, proxyRes.headers);
        proxyRes.pipe(res);
      },
    );
    proxyReq.on('error', () => {
      if (!res.headersSent) {
        res.writeHead(502);
        res.end('Bad gateway');
      } else {
        res.destroy();
      }
    });
    req.pipe(proxyReq);
  });

  server.on('upgrade', (req, clientSock, head) => {
    const port = pickBackend();
    if (!port) {
      clientSock.destroy();
      return;
    }
    wsUpgradeCounts[String(port)] = (wsUpgradeCounts[String(port)] ?? 0) + 1;
    const upstream = net.connect(port, '127.0.0.1', () => {
      const headerLines = [`${req.method} ${req.url} HTTP/${req.httpVersion}`];
      for (let i = 0; i < req.rawHeaders.length; i += 2) {
        const k = req.rawHeaders[i];
        const v = k.toLowerCase() === 'host' ? `127.0.0.1:${port}` : req.rawHeaders[i + 1];
        headerLines.push(`${k}: ${v}`);
      }
      upstream.write(`${headerLines.join('\r\n')}\r\n\r\n`);
      if (head && head.length > 0) upstream.write(head);
      clientSock.pipe(upstream);
      upstream.pipe(clientSock);
    });
    const cleanup = () => {
      clientSock.destroy();
      upstream.destroy();
    };
    upstream.on('error', cleanup);
    clientSock.on('error', cleanup);
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(listenPort, '127.0.0.1', () => {
      resolve({
        url: `http://127.0.0.1:${listenPort}`,
        setBackends(nextPorts) {
          backends = [...nextPorts];
        },
        resetStats() {
          httpInstanceHits = {};
          wsUpgradeCounts = {};
        },
        getStats() {
          return {
            backends: [...backends],
            httpInstanceHits: { ...httpInstanceHits },
            wsUpgradeCounts: { ...wsUpgradeCounts },
          };
        },
        async close() {
          for (const agent of agents.values()) agent.destroy();
          await new Promise((res) => server.close(() => res()));
        },
      });
    });
  });
}

async function apiJson(baseUrl, route, opts = {}) {
  const headers = { ...(opts.headers ?? {}) };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.clientIp) headers['X-Forwarded-For'] = opts.clientIp;
  const res = await fetch(`${baseUrl}${route}`, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return {
    ok: res.ok,
    status: res.status,
    json,
    instanceHeader: res.headers.get('x-allgood-instance'),
  };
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
      reject(new Error('Socket connect timeout'));
    }, 8_000);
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

async function main() {
  const { outDir } = parseArgs(process.argv);
  fs.mkdirSync(outDir, { recursive: true });

  const mongoUrl = process.env.STAGING_MONGO_URL || 'mongodb://127.0.0.1:27017/allgood_staging';
  const redisUrl = process.env.STAGING_REDIS_URL || 'redis://127.0.0.1:6379';
  assertLocalOnly(mongoUrl, redisUrl);

  const jwtAccessSecret = crypto.randomBytes(32).toString('hex');
  const jwtRefreshSecret = crypto.randomBytes(32).toString('hex');
  const runId = crypto.randomBytes(4).toString('hex');

  console.log(`\n=== [Stage 6.5 Linux] Run ${runId} starting (platform=${process.platform}, node=${process.version}) ===`);

  // 1. Independent intra-host MongoDB & Redis RTT
  console.log('\n--- Test 1: Independent intra-host MongoDB & Redis RTT ---');
  const rttReport = await measureIntraHostRtt(mongoUrl, redisUrl);
  fs.writeFileSync(path.join(outDir, 'stage65-linux-rtt.json'), JSON.stringify(rttReport, null, 2));
  console.log(JSON.stringify(rttReport, null, 2));

  // 2. Full two-instance soak & POSIX SIGTERM failover (continue to Tests 3 & 4 even if soak fails, to collect complete evidence)
  console.log('\n--- Test 2: Full two-instance soak & POSIX SIGTERM failover ---');
  const soakPath = path.join(outDir, 'stage65-linux-soak.json');
  let soakReport = { allPassed: false, error: null };
  try {
    await runNodeScript(
      path.join(__dirname, 'staging-soak.mjs'),
      ['--spawn-two-local', '--pairs', '6', '--out', soakPath],
      {
        STAGING_MONGO_URL: mongoUrl,
        STAGING_REDIS_URL: redisUrl,
        STAGING_JWT_ACCESS_SECRET: jwtAccessSecret,
        STAGING_JWT_REFRESH_SECRET: jwtRefreshSecret,
      },
    );
    soakReport = JSON.parse(fs.readFileSync(soakPath, 'utf8'));
  } catch (err) {
    soakReport = { allPassed: false, error: err instanceof Error ? err.message : String(err) };
    fs.writeFileSync(soakPath, JSON.stringify(soakReport, null, 2));
    console.error('[Test 2 failed, continuing to Tests 3 & 4 for diagnostics]:', soakReport.error.split('\n')[0]);
  }

  // 3. Zero-downtime Linux rolling restart (A+B -> A+B+C -> SIGTERM A -> B+C)
  console.log('\n--- Test 3: Zero-downtime Linux rolling restart + LB check ---');
  const proxy = await createRoundRobinProxy(4210, [4211, 4212]);
  let repA = spawnReplica(4211, mongoUrl, redisUrl, jwtAccessSecret, jwtRefreshSecret);
  let repB = spawnReplica(4212, mongoUrl, redisUrl, jwtAccessSecret, jwtRefreshSecret);
  let repC = null;
  const sockets = [];
  let rollingReport;
  let loadReport;

  try {
    const [readyA, readyB] = await Promise.all([waitForReady(4211, repA), waitForReady(4212, repB)]);
    const idA = readyA.instanceHeader;
    const idB = readyB.instanceHeader;

    const preProbes = [];
    for (let i = 0; i < 10; i += 1) {
      const p = await apiJson(proxy.url, '/api/health');
      preProbes.push(p.instanceHeader);
    }
    const preDistinct = Array.from(new Set(preProbes.filter(Boolean)));

    // Register 2 synthetic users & start an active call pinned across A & B
    const password = `Roll!${crypto.randomBytes(8).toString('hex')}`;
    const regA = await apiJson(proxy.url, '/api/auth/register', {
      method: 'POST',
      clientIp: '198.51.100.11',
      body: {
        email: `rolling-${runId}-a@example.test`,
        name: 'Rolling Alice',
        password,
        dpdpConsentAccepted: true,
        ageConfirmed18Plus: true,
      },
    });
    const regB = await apiJson(proxy.url, '/api/auth/register', {
      method: 'POST',
      clientIp: '198.51.100.12',
      body: {
        email: `rolling-${runId}-b@example.test`,
        name: 'Rolling Bob',
        password,
        dpdpConsentAccepted: true,
        ageConfirmed18Plus: true,
      },
    });
    if (!regA.ok || !regB.ok) throw new Error('Rolling synthetic registration failed');

    const convRes = await apiJson(proxy.url, '/api/conversations/direct', {
      method: 'POST',
      token: regA.json.accessToken,
      clientIp: '198.51.100.11',
      body: { userId: regB.json.user.id },
    });
    const convId = convRes.json.id;

    // Debug Redis pubsub channels across replicas
    const dbgRedis = new Redis(redisUrl, { maxRetriesPerRequest: 2 });
    try {
      const ch = await dbgRedis.pubsub('CHANNELS');
      const numpat = await dbgRedis.pubsub('NUMPAT');
      console.log('[Debug Redis PubSub]', { channels: ch, numpat });
    } finally {
      await dbgRedis.quit().catch(() => undefined);
    }

    // Pin Alice to A (4211) and Bob to B (4212) explicitly so SIGTERM on A exercises live cross-replica call survival
    const sockA = await connectSocket('http://127.0.0.1:4211', regA.json.accessToken, '198.51.100.11');
    const sockB = await connectSocket('http://127.0.0.1:4212', regB.json.accessToken, '198.51.100.12');
    sockets.push(sockA, sockB);
    await new Promise((r) => setTimeout(r, 400));

    const inv = await new Promise((resolve) => {
      sockA.emit('call:invite', { conversationId: convId, kind: 'audio' }, resolve);
    });
    if (!inv?.ok) throw new Error('Rolling call invite failed');
    const callId = inv.call.callId;
    const acc = await new Promise((resolve) => {
      sockB.emit('call:accept', { callId }, resolve);
    });
    if (!acc?.ok) throw new Error('Rolling call accept failed');

    // Bring up Replica C, add to proxy pool, drain & SIGTERM Replica A
    repC = spawnReplica(4213, mongoUrl, redisUrl, jwtAccessSecret, jwtRefreshSecret);
    const readyC = await waitForReady(4213, repC);
    const idC = readyC.instanceHeader;
    proxy.setBackends([4212, 4213]);

    const termA = await terminateGracefully(repA);
    repA = null;

    // Reconnect Alice through proxy (lands on B or C) within grace window
    const sockAReconn = await connectSocket(proxy.url, regA.json.accessToken, '198.51.100.11');
    sockets.push(sockAReconn);
    await new Promise((r) => setTimeout(r, 400));

    const activeAfter = await apiJson(proxy.url, `/api/calls/active/${convId}`, {
      token: regB.json.accessToken,
      clientIp: '198.51.100.12',
    });

    // Cross-replica message after rolling restart — assert exactly 1 delivery
    const msgCid = crypto.randomUUID();
    let msgCount = 0;
    const seenEvents = [];
    sockB.onAny((ev, payload) => {
      seenEvents.push({ ev, hasCid: Boolean(payload?.clientId), cid: payload?.clientId ?? null });
    });
    const deliveredP = new Promise((resolve, reject) => {
      const t = setTimeout(
        () =>
          reject(
            new Error(
              `Rolling post-cutover message timeout (sockAConn=${sockAReconn.connected}, sockBConn=${sockB.connected}, seen=${JSON.stringify(seenEvents)})`,
            ),
          ),
        8_000,
      );
      sockB.on('message:new', (msg) => {
        if (msg?.clientId === msgCid) {
          msgCount += 1;
          if (msgCount === 1) {
            clearTimeout(t);
            resolve(true);
          }
        }
      });
    });
    await new Promise((resolve) => {
      sockAReconn.emit(
        'message:send',
        { conversationId: convId, clientId: msgCid, text: 'after-rolling-restart' },
        resolve,
      );
    });
    await deliveredP;
    await new Promise((r) => setTimeout(r, 200));

    const postProbes = [];
    for (let i = 0; i < 10; i += 1) {
      const p = await apiJson(proxy.url, '/api/health');
      postProbes.push(p.instanceHeader);
    }
    const postDistinct = Array.from(new Set(postProbes.filter(Boolean)));

    // End call & assert exact-once call history entry
    sockAReconn.emit('call:end', { callId });
    await new Promise((r) => setTimeout(r, 400));
    const hist = await apiJson(proxy.url, `/api/conversations/${convId}/messages`, {
      token: regB.json.accessToken,
      clientIp: '198.51.100.12',
    });
    const callHistoryEntries = (hist.json?.messages ?? []).filter(
      (m) => m.type === 'call' && m.callInfo?.callId === callId,
    );

    // Cleanup synthetic rolling users
    for (const s of sockets) {
      try {
        s.disconnect();
      } catch {
        // ignore
      }
    }
    sockets.length = 0;
    const delA = await apiJson(proxy.url, '/api/users/me', {
      method: 'DELETE',
      token: regA.json.accessToken,
      clientIp: '198.51.100.11',
      body: { currentPassword: password, confirmText: 'DELETE' },
    });
    const delB = await apiJson(proxy.url, '/api/users/me', {
      method: 'DELETE',
      token: regB.json.accessToken,
      clientIp: '198.51.100.12',
      body: { currentPassword: password, confirmText: 'DELETE' },
    });
    const probe401 = await apiJson(proxy.url, '/api/auth/login', {
      method: 'POST',
      clientIp: '198.51.100.11',
      body: { email: `rolling-${runId}-a@example.test`, password },
    });

    rollingReport = {
      ok:
        preDistinct.length === 2 &&
        termA.exitCode === 0 &&
        activeAfter.json?.call?.callId === callId &&
        msgCount === 1 &&
        postDistinct.length === 2 &&
        !postDistinct.includes(idA) &&
        callHistoryEntries.length === 1 &&
        delA.ok &&
        delB.ok &&
        probe401.status === 401,
      replicaIds: { a: idA, b: idB, c: idC },
      preRestartDistinctInstances: preDistinct,
      postRestartDistinctInstances: postDistinct,
      replicaATermExitCode: termA.exitCode,
      replicaATermSignal: termA.signal,
      replicaATermShutdownMs: termA.ms,
      activeCallSurvivedRollingRestart: activeAfter.json?.call?.callId === callId,
      postRestartMessageDeliveries: msgCount,
      callHistoryEntries: callHistoryEntries.length,
      syntheticCleanupOk: delA.ok && delB.ok && probe401.status === 401,
    };
    fs.writeFileSync(path.join(outDir, 'stage65-linux-rolling.json'), JSON.stringify(rollingReport, null, 2));
    console.log(JSON.stringify(rollingReport, null, 2));

    // 4. High-concurrency 2-replica load suite (c = 16, 50, 100) behind round-robin proxy (B + C)
    console.log('\n--- Test 4: Co-located Linux 2-replica load test (c=16, 50, 100) ---');
    proxy.resetStats();
    const [preB, preC] = await Promise.all([waitForReady(4212, repB), waitForReady(4213, repC)]);
    const loadPath = path.join(outDir, 'stage65-linux-load.json');
    await runNodeScript(
      path.join(__dirname, 'run-suite.mjs'),
      ['--url', proxy.url, '--steps', '16,50,100', '--out', loadPath],
    );
    const [postB, postC] = await Promise.all([waitForReady(4212, repB), waitForReady(4213, repC)]);
    const proxyStats = proxy.getStats();
    loadReport = JSON.parse(fs.readFileSync(loadPath, 'utf8'));
    loadReport.proxyDistribution = proxyStats;
    loadReport.replicaTelemetry = {
      replicaB: { before: preB.body?.runtime ?? null, after: postB.body?.runtime ?? null },
      replicaC: { before: preC.body?.runtime ?? null, after: postC.body?.runtime ?? null },
    };
    fs.writeFileSync(loadPath, JSON.stringify(loadReport, null, 2));
  } finally {
    for (const s of sockets) {
      try {
        s.disconnect();
      } catch {
        // ignore
      }
    }
    const [tA, tB, tC] = await Promise.all([
      terminateGracefully(repA),
      terminateGracefully(repB),
      terminateGracefully(repC),
    ]);
    await proxy.close();
    console.log('Replica shutdown summary:', { tA, tB, tC });
  }

  const allLoadOk = (loadReport?.steps ?? []).every((step) =>
    Object.values(step.operations ?? {}).every((op) => op.failed === 0),
  );
  const summary = {
    runId,
    completedAt: new Date().toISOString(),
    environment: 'github-actions-ubuntu-latest-colocated',
    nodeVersion: process.version,
    allPassed: Boolean(rttReport?.ok && soakReport?.allPassed && rollingReport?.ok && allLoadOk),
    rtt: rttReport,
    soakAllPassed: Boolean(soakReport?.allPassed),
    soakTermination: soakReport?.checks?.replicaRestartAndFailover ?? null,
    rolling: rollingReport,
    loadProxyDistribution: loadReport?.proxyDistribution ?? null,
    loadStepsAllZeroFailures: allLoadOk,
  };
  fs.writeFileSync(path.join(outDir, 'stage65-linux-summary.json'), JSON.stringify(summary, null, 2));
  console.log('\n=== STAGE 6.5 LINUX SUMMARY ===');
  console.log(JSON.stringify(summary, null, 2));
  if (!summary.allPassed) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('[stage65-linux-runner] Fatal:', err);
  process.exit(1);
});
