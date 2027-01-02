# AllGood Horizontal Scaling, Reliability & Operations Blueprint

## 1. Distributed Architecture Overview

AllGood's backend (`apps/server`) is stateless across HTTP, WebSocket, call signaling, and native SSE push streams when connected to shared MongoDB + Redis:

| Subsystem | Shared Store / Mechanism | Failure & Cleanup Guarantee |
| --- | --- | --- |
| Socket.IO rooms & events | `@socket.io/redis-adapter` (dedicated `pubClient` + `subClient`) | Cross-replica room/user broadcast; `connectionStateRecovery` (2m window) |
| Active call state & signaling | Redis JSON (`call:data:{id}`, `call:conv:{cid}` `SET NX EX`, `call:user:{uid}`, `call:pending:{uid}`) + distributed lock (`call:lock:{id}`) | Exact-once history guard (`call:finalize:{id}`), ZSET ring-deadline sweep (`call:ring_deadlines` every 5s), 15s cross-replica disconnect grace window (`call:disconnect:{uid}`) |
| Native SSE push streams | Redis Pub/Sub (`push:native:events`) + cluster stream counts (`push:native:counts`) + pending call replay (`push:pending_call:{uid}`, 45s TTL) | Origin-filtered local fast path; auto-resubscribe on `ready`; shutdown decrements only local replica's stream counts |
| Presence tracking | Redis hash (`presence:counts`) with atomic Lua decrement/subtract | Replica tracks local socket counts and runs `cleanupInstance()` on `SIGTERM`/`SIGINT` without disturbing sibling replicas |
| Background sweeps | Redis leases (`acquireRedisLease`: `sweep:ephemeral`, `sweep:scheduled`, `sweep:reminders`) | Single-leader execution per interval across all replicas |
| Rate limiting | Atomic Lua sliding counter in Redis (`lib/rateLimit.ts`) | Shared across all replicas; standard `X-RateLimit-*` and `Retry-After` headers |
| Operational telemetry | `GET /api/health` (fast liveness) + `GET /api/health/ready` (deep readiness) | Exposes MongoDB ping ms, Redis ping ms, RSS MB, Heap MB, Event-Loop p99 lag ms, Redis status, kill-switch flags |

---

## 2. Deployment Architecture Evaluation (Render vs Alternatives)

**Recommendation: Stay on Vercel (Web) + Render (API/Socket.IO) + MongoDB Atlas + Redis. Do NOT add Kubernetes, ECS, or extra vendors yet.**

### Why Render remains the right backend platform right now
- **Current bottleneck is plan tier (`free`), not platform:** Render `free` sleeps after 15 min idle (~50s cold start), shares minimal CPU/RAM, and allows only 1 instance.
- **Zero-rewrite upgrade path:**
  1. **Immediate production readiness (Single always-on replica):** Upgrade `allgood-server` from Render `free` → **`starter`** (`$7/mo`, 512 MB RAM, 0.5 CPU, zero cold starts). Eliminates the ~50s wake-up penalty immediately.
  2. **Horizontal HA scaling (2+ replicas):** Upgrade to **`standard`** (`$25/mo/instance`, 2 GB RAM, 1 CPU) and set `numInstances: 2` (or autoscaling `2–6` at 70% CPU). Our Stage 1–2 Redis changes already eliminate every single-instance state lock-in.
  3. **When to reconsider Render:** Only if sustained concurrent WebSocket connections exceed ~50k+, multi-region active-active low-latency routing is required, or Render bandwidth/instance unit economics exceed Fly.io / AWS ECS Fargate.

### Infrastructure Sizing Guardrails for Multi-Instance
- **MongoDB Atlas:** Each replica uses `maxPoolSize: 25` (`apps/server/src/db.ts`). Ensure Atlas tier connection limit exceeds `(numInstances × 25) + 50` overhead (M0 free = 500 max connections → comfortably supports up to 10 replicas; move to **M10+** for production continuous backups and dedicated IOPS).
- **Redis:** Each replica opens **4 persistent connections** (`main`, Socket.IO `pub`, Socket.IO `sub`, Push SSE `sub`). For `N` replicas, budget `4N` persistent connections plus burst headroom. Use a persistent TCP Redis endpoint (Render Key Value or Upstash with TCP TLS) rather than REST-only Redis.
- **WebSockets on Render:** Render's proxy natively supports WebSockets and HTTP/2. Because AllGood's Socket.IO client prefers `transports: ['websocket']` (`apps/web/src/lib/socket.ts`), replicas work without sticky sessions; if HTTP long-polling fallback is needed behind multiple replicas, enable sticky cookies on the load balancer.
- **Next known CPU bottleneck (observed in Stage 4 load tests):** Pure-JS `bcryptjs` (cost 12) runs on the main Node.js event loop (`p50 ~14–16s` and `eventLoopLagP99Ms ~2.9s` under 30 simultaneous registrations/logins on a single laptop core). Before scaling past 50+ simultaneous auth bursts/sec, offload password hashing to a worker thread pool or native `bcrypt` / async `crypto.scrypt` (libuv threadpool) with transparent hash upgrade on login.

---

## 3. Backup, Recovery & Incident Runbook

### Database Backups (MongoDB Atlas)
1. **Automated Snapshots:** Enable Cloud Backup daily snapshots (7-day retention minimum) + Continuous Point-in-Time Recovery (PITR) on Atlas M10+.
2. **Quarterly Restore Drill:** Restore latest snapshot to a staging Atlas cluster, point a staging server at it, and verify `/api/health/ready`, user login, conversation history, and DPDP `SecurityAudit` log continuity.
3. **User-Level Encrypted Backup:** Users can export/restore their own encrypted backup via `/api/users/me/backup` and `/api/users/me/backup/restore` (verified by `test/backup-persistence.test.ts`).

### Redis Failure & Recovery
- **Graceful Degradation:** Redis holds ephemeral state (rate limits, presence counts, active call state, SSE pub/sub, sweep leases). Persistent user accounts, messages, E2EE device keys, DPDP consent records, and security audit logs live in MongoDB.
- **Reconnection:** `ioredis` uses exponential backoff (`apps/server/src/redis.ts`), `@socket.io/redis-adapter` automatically resumes pub/sub, and `PushService` re-subscribes to `push:native:events` on `ready`.
- **Alerting:** Monitor `GET /api/health/ready` every 30s; trigger alert on non-200 (`checks.mongodb.ok === false` or `checks.redis.ok === false`) or `runtime.eventLoopLagP99Ms > 250` or `runtime.rssMb > 0.8 * containerLimit`.

### Emergency Kill Switches (Zero-Deploy Mitigation)
Set in Render Environment Variables to shed load or isolate incidents immediately:
- `MAINTENANCE_MODE=true` — returns `503 FEATURE_DISABLED` with `Retry-After: 60` on feature routes and marks `/api/health/ready` degraded.
- `KILL_SWITCH_AI=true` — disables AI/translation endpoints.
- `KILL_SWITCH_UPLOADS=true` — disables binary uploads.
- `KILL_SWITCH_CALLS=true` — disables call routes.
- `KILL_SWITCH_SIGNUPS=true` — halts new account registrations during abuse spikes.
- `DPDP_BREACH_NOTICE="..."` — surfaces live breach banner across web and mobile clients (India DPDP Rules 2025 Rule 7).

---

## 4. Running the Controlled Load-Test Suite

Never run load tests against real production user accounts or real private messages.

```bash
# Against a local server instance (safe default):
node scripts/load-test/run-suite.mjs --url http://127.0.0.1:4100 --steps 6,16,30 --out load-report.json

# Against an authorized staging environment (requires explicit opt-in):
LOAD_TEST_ALLOW_REMOTE=1 node scripts/load-test/run-suite.mjs --url https://staging.example.com --steps 6,16 --out staging-report.json
```

All synthetic test users use `loadtest-<runId>-*@example.test` and are deleted via `DELETE /api/users/me` (`confirmText: 'DELETE'`) at the end of every step.
