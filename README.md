# Relay

**Real-time messaging, built for clarity.**

A full-stack WhatsApp/Discord-inspired messaging platform built with TypeScript across a pnpm monorepo — featuring instant 1:1 and group chat, live presence, typing indicators, delivery/read receipts, and a zero-signup interactive two-tab demo.

> **Live Demo:** `[Live Demo — deploy pending]` *(see [docs/DEPLOY.md](docs/DEPLOY.md) for free-tier deployment steps)*

---

## Features (Phase 1)

- **Instant 1:1 & group messaging** over Socket.IO with cursor-paginated MongoDB history
- **Delivery & read receipts** — pending clock, sent tick, delivered double-tick, and sky-blue read double-tick
- **Online/offline presence & "last seen"** backed by Redis socket reference counting across tabs
- **Live typing indicators** with client-side throttling and automatic idle expiry
- **Group management** — create groups, add/remove members, promote admins, rename, leave with oldest-member admin handoff, and system messages
- **Authentication** — bcrypt email/password signup & login, short-lived JWT access tokens (15 min), and rotating httpOnly refresh cookies (7 days) with reuse detection
- **Recruiter-friendly Try Interactive Demo** — one click provisions an isolated pair (`You (demo)` + `Demo Friend`), a direct chat, a `Demo Team` group with scripted `Echo Bot`, a single-use friend invite link, and automatic 24-hour cleanup
- **Responsive UI** — minimal light/dark theme (`next-themes` + Tailwind v4 + Radix primitives), two-pane desktop layout, and single-pane mobile navigation

---

## Architecture

```mermaid
flowchart LR
  subgraph Client["Browser (Desktop & Mobile)"]
    WebUI["Next.js 15 App<br/>(Vercel)"]
  end

  subgraph Backend["API & Realtime Server (Render)"]
    API["Express REST API<br/>(/api/*)"]
    WS["Socket.IO Server<br/>(Redis Adapter)"]
  end

  subgraph Data["Managed Data Stores"]
    Mongo[("MongoDB Atlas<br/>(Users, Chats, Messages, Tokens)")]
    Redis[("Upstash Redis<br/>(Presence, Adapter, Rate Limits, Demo Tokens)")]
  end

  subgraph Future["Planned (Phases 2–3)"]
    R2[("Cloudflare R2<br/>(Presigned Uploads)")]
    TURN["WebRTC P2P /<br/>Metered.ca TURN"]
  end

  WebUI -- "HTTPS /api/*<br/>(Next.js rewrite — first-party cookies)" --> API
  WebUI -- "WSS + Access Token<br/>(Socket.IO handshake auth)" --> WS
  API --> Mongo
  API --> Redis
  WS --> Mongo
  WS --> Redis
  WebUI -. "Phase 2: PUT/GET presigned URL" .-> R2
  WebUI -. "Phase 3: P2P media / relay" .-> TURN
```

---

## Roadmap

| Phase | Scope | Status |
|-------|-------|--------|
| **Phase 1** | Foundation, auth, 1:1 & group text chat, presence, typing, receipts, Try Demo, E2E tests | **Complete** |
| **Phase 2** | Image & file sharing (direct-to-bucket presigned uploads via Cloudflare R2, 25 MB cap) | Planned |
| **Phase 3** | 1:1 audio & video calls (WebRTC signaling + Metered.ca TURN relay) | Planned |
| **Phase 4** | Group mesh video calls (capped at 4 participants) | Planned |
| **Phase 5** | Web Push notifications (VAPID service worker), polish, GIF walkthrough | Planned |

---

## Engineering & Interview Talking Points

- **Why a separate Socket.IO server instead of Vercel serverless routes?**
  Vercel serverless functions are stateless and short-lived, so they cannot hold persistent WebSocket connections. Splitting `apps/web` (Vercel edge/SSR) from `apps/server` (long-running Express + Socket.IO on Render) mirrors production realtime architectures and keeps scaling concerns independent.
- **Why `/api/*` Next.js rewrites for REST?**
  Serving REST through Next.js rewrites makes the `rt` httpOnly refresh-token cookie **first-party** (`SameSite=Lax`) on the frontend origin. That eliminates third-party cookie blocking in Safari and modern browsers without needing a custom domain. Only the Socket.IO connection hits the backend origin directly, authenticated with the short-lived access token in the handshake `auth` payload.
- **Why wire the Socket.IO Redis adapter on day one?**
  Even on a single free-tier instance, using `@socket.io/redis-adapter` decouples room broadcasts from process memory so adding horizontal server instances later requires zero changes to event handlers.
- **Idempotent message sends (`clientId`):**
  Every outgoing message carries a client-generated UUID (`clientId`). Unique indexing lets retries and reconnect races return the existing persisted document instead of creating duplicates, while optimistic bubbles cleanly transition from `pending` → `sent` → `delivered` → `read`.
- **Rotating refresh tokens with reuse detection:**
  Refresh tokens are stored hashed in MongoDB with TTL expiry and rotated on every refresh. Presenting an already-rotated token signals possible theft and revokes the user's active refresh tokens.
- **Atomic single-use demo invite links & 24h cleanup:**
  Demo friend join tokens are consumed via an atomic Redis Lua script (`GET` + `DEL`) so concurrent requests can never redeem the same link twice (returning HTTP 410 `"already used or expired"` on reuse). Demo records carry `expiresAt`: an hourly `runCleanup(now)` job is the primary 24-hour cleanup (deleting conversations, messages, refresh tokens, and users), while a MongoDB TTL index (`expireAfterSeconds: 86400`, a +24h buffer) acts as a backup safety net.
- **Multi-tab presence counting:**
  Redis tracks per-user socket connection counts in a single `presence:counts` hash (`HINCRBY`, `HDEL` at zero via Lua, and `HMGET` — no separate online user set). Closing one tab decrements the count without falsely marking the user offline; `lastSeen` is written to MongoDB only when the final socket disconnects.

---

## Repository Structure

```text
chat-app/
├── apps/
│   ├── server/          # Express + Socket.IO + Mongoose + ioredis API & realtime server
│   └── web/             # Next.js 15 App Router frontend + Playwright E2E tests
├── packages/
│   └── shared/          # Shared Zod schemas, DTO types, and Socket.IO event contracts
├── docs/
│   └── DEPLOY.md        # Step-by-step free-tier deployment guide
├── docker-compose.yml   # Local MongoDB 7 + Redis 7 containers
└── render.yaml          # Render Blueprint for apps/server
```

---

## Local Setup

### Prerequisites

- **Node.js 20+** (CI runs Node 22 LTS)
- **pnpm 10** (`corepack enable` or `npm install -g pnpm`)

### 1. Install dependencies & configure env files

```bash
pnpm install
```

Copy both example env files:

```bash
cp apps/server/.env.example apps/server/.env
cp apps/web/.env.example apps/web/.env.local
```

*(On Windows PowerShell, use `Copy-Item` instead of `cp`.)*

### 2. Choose your backing services

#### Option A — Zero-Docker (in-memory MongoDB + Redis)

Great for quick local testing without Docker installed. In `apps/server/.env`, set:

```env
USE_IN_MEMORY_DB=true
```

*(Strictly rejected when `NODE_ENV=production`.)*

#### Option B — Docker Compose (real MongoDB 7 + Redis 7)

```bash
docker compose up -d
```

Leave `USE_IN_MEMORY_DB=false` in `apps/server/.env` (the default `MONGO_URL` and `REDIS_URL` already match `docker-compose.yml`).

### 3. Run the dev servers

```bash
pnpm dev
```

- Web app: `http://localhost:3000`
- API & Socket.IO server: `http://localhost:4000` (health check: `/api/health`)

---

## Scripts & Testing

| Command | Description |
|---------|-------------|
| `pnpm dev` | Start server and web app in parallel |
| `pnpm build` | Build `@chat/shared`, `server`, and `web` |
| `pnpm lint` | Run ESLint across all workspace packages |
| `pnpm typecheck` | Run TypeScript type checks across all packages |
| `pnpm test` | Run Vitest unit & integration tests |
| `pnpm test:e2e` | Run Playwright E2E tests (two isolated browser contexts, live receipts, demo link reuse, Echo Bot) |
| `pnpm format:check` | Check Prettier formatting |

**Note on E2E without Docker:** When `MONGO_URL` and `REDIS_URL` are unset, `apps/web/playwright.config.ts` boots the built server automatically with `USE_IN_MEMORY_DB=true`. When those variables are set (as in GitHub Actions CI), it connects to the real MongoDB and Redis services. Run `pnpm build` before `pnpm test:e2e` (on Windows PowerShell where `.ps1` shims may be restricted, invoke `pnpm.cmd` instead of `pnpm`).

---

## Customizing the Brand

To rename **Relay**, update:
- `APP_NAME` and the SVG mark in [apps/web/src/components/BrandMark.tsx](apps/web/src/components/BrandMark.tsx)
- Web app manifest metadata in [apps/web/src/app/manifest.ts](apps/web/src/app/manifest.ts)
- Static icons in `apps/web/public/`
