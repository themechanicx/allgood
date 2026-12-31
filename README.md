# allgood?

**Real-time messaging, built for clarity.**

A full-stack WhatsApp/Discord-inspired messaging platform built with TypeScript across a pnpm monorepo — featuring instant 1:1 and group chat, live presence, typing indicators, delivery/read receipts, and a zero-signup interactive two-tab demo.

> **Live Demo:** https://allgood-chat.vercel.app *(Legacy alias: https://relay-two-woad.vercel.app · API: https://relay-server-dq37.onrender.com)*

---

## Features

### Core Messaging & WhatsApp Parity
- **Instant 1:1 & group messaging** over Socket.IO with cursor-paginated MongoDB history, **Message Yourself** space, **Broadcast Lists**, and **global cross-chat search**
- **Rich messaging UX** — swipe-to-reply, reply quotes with jump-to-message, `@mentions`, emoji reactions (with tappable reaction echoes), message editing (15-min window), bulk multi-select & forward, pinned messages, starred messages, scheduled messages, **draft badges**, **per-chat disappearing messages**, **per-chat mute / favorites / Highlights-only alerts**, **custom per-chat themes**, **HTML/TXT chat export**, and **Media / Docs / Links gallery tabs**
- **Media, voice & productivity** — in-app **photo editor** + **custom sticker creator** (plus optional `TENOR_API_KEY` GIF search), multi-page **PDF document scanner**, **instant 60s video notes**, **pause/resume voice notes** with optional live **on-device transcripts** & **1× / 1.5× / 2×** playback, **view-once photo/video/audio**, collaborative **checklists**, interactive **polls**, **events** (end times + `+1` guest RSVPs), live location, and **group member role tags** with member search
- **Delivery & read receipts**, **online/offline presence & "last seen"**, **live typing indicators**, and **group admin management**

### Calls & Collaboration
- **1:1 & group mesh WebRTC audio/video calls** (up to 4 participants), **screen sharing** (desktop), **scheduled call links**, **drop-in group Voice Lounges**, **call waiting**, **in-call emoji reactions**, **raise hand**, **floating call pill**, **video filters & noise suppression**, **front/rear camera flip**, call history logs with Call Back, and Metered.ca/static TURN support
- **Live P2P Whiteboard & Code/Notes Pad** inside calls (synced via `RTCDataChannel` with Socket.IO fallback) — save whiteboard snapshots or code snippets straight into chat

### Stories, Channels & Communities
- **Contacts-only Status / Stories** with granular privacy (`contacts`, `contacts_except`, `only_share_with`, close friends), **voice statuses**, **2–4 photo collages**, synthesized **music clips**, **private `@mentions`**, **status mute**, and reshare
- **Categorized Broadcast Channels** with voice update posts, polls, comments, analytics, forwarding, and live broadcast rooms
- **Communities** with Announcements, topics, join approval, live online member counters, and invite links

### Native Android, Push & Security
- **Native Android wrapper APK** (GitHub Actions CI) with lock-screen full-screen incoming calls, looping **signature allgood? ringtone** & separate alert channel, wake-lock handling, Web Share Target (`allgood?` appears in the system share sheet), and optional **Firebase Cloud Messaging (FCM v1)** push engine for closed-app ringing
- **Unified account linking & merge** — seamlessly combine duplicate Email/Google and Phone logins into one chat history
- **Privacy & account security** — **Two-Step 6-digit PIN**, **WebAuthn Passkeys**, **Chat Lock** (PBKDF2-SHA256 PIN + biometrics + **secret-code hidden locked chats**), opt-in **E2EE Secret Chats** (with default-Secret-Chat toggle), **silence unknown callers**, call IP-relay protection, **scam warning banners**, granular `profilePhoto`/`about`/`groupAdd` privacy, and **Storage & Data Usage** manager

### What Makes allgood? Unique (Flagship King Trio)
- **Zero-Leak Vault — Own What You Send, Even After Sending** — send sensitive IDs, quotes, or photos with **Thumb-Spotlight Peek** (anti-camera blur keyhole following your finger), a **dynamic forensic watermark** (`Name • ID • UTC timestamp`), **view budgets & expiry**, **capture-attempt alerts + auto-lock**, and an **anytime remote Kill Switch** that permanently revokes access and deletes the backing blob
- **allgood? Live Dub — Real-Time Translated Calls & Chats** — live bilingual subtitles and optional spoken voice dubbing across 15 languages (English, Hindi, Tamil, Telugu, Bengali, Marathi, Gujarati, Punjabi, Spanish, French, German, Japanese, Korean, Arabic, Chinese) over WebRTC `RTCDataChannel` with Socket.IO fallback, plus 1-tap & per-chat auto-translation powered by Redis-cached zero-key translation (`GEMINI_API_KEY` / `LIBRETRANSLATE_URL` / MyMemory fallback)
- **Family Scam Shield — Live "Digital Arrest", OTP & Phishing Guard** — on-device English + Hindi/Hinglish analyzer flags suspicious calls and messages in real time, blocks screen-sharing to unknown callers, offers 1-tap **End Call & Block**, and instantly alerts a designated **Family Guardian** via chat message, socket toast, and high-priority push
- **allgood? Rooms (Zero-Signup Self-Destructing Links)** — create an expiring 1h / 24h room (optional passcode) and let anyone join chat, file drop, and 4-person video calls without signing up or sharing a phone number; rooms and guest data auto-delete on expiry
- **Whisper (Burn-After-Read) & Silent Send** — send blurred messages/photos that self-destruct 30 s or 5 m after reveal, or deliver messages quietly without ringing notifications
- **Interactive Try Demo** — one click provisions an isolated pair (`You (demo)` + `Demo Friend` + `Echo Bot`) with a single-use friend invite link and 24-hour cleanup

### Notifications, Privacy & Power Upgrades
- **Always-on background call Web Push (VAPID service worker)** with `urgency: 'high'`, 60 s ring timeout, HMAC-authenticated **Decline** (`POST /api/calls/:callId/reject-push`), **Answer** auto-answer deep links, missed-call replacement, and VAPID rotation resync
- **Chat management & privacy:** **Delete Chat** (1:1 hide+clear with auto-unhide / group leave), **Clear Chat**, **Unsend for everyone**, **Delete for me**, custom **Chat Folders**, **Pin Chat**, **Swipe/Menu Archive**, and local **Chat Lock** (PBKDF2-SHA256 PIN + WebAuthn biometrics)
- **Smart productivity & zero-key tools:** **Collaborative Checklists**, **View-Once Photo/Video** (atomic single-open), **Message Reminders** (15 s sweep + push), SSRF-safe DNS-pinned **Link Previews**, **8 Offline Chat Wallpapers**, browser **Voice-to-Text Dictation**, and an **On-Device Zero-Key AI Bar** (extractive summary, action items, English/Hinglish smart replies, draft polish, Chrome Built-in AI detection)
- **Nearby Drop (Offline Share):** Web Audio FSK **Sound-Wave** contact/note sharing, zero-STUN/TURN same-Wi-Fi **Offline P2P** chat with QR handshake, and an honest **Web NFC Tag** tab (noting India's Motorola Edge 60 Fusion omits NFC and Web NFC is tag-only)
- **Minimal light/dark UI** with zero clutter, PC/tablet/mobile responsive layout, and PWA installability

---

## Screenshots

| Landing (Light) | Desktop Chat (Light) |
| :---: | :---: |
| ![allgood? landing page](docs/screenshots/landing-light.png) | ![Desktop chat light mode](docs/screenshots/chat-light.png) |

| Desktop Chat (Dark) | Mobile Chat |
| :---: | :---: |
| ![Desktop chat dark mode](docs/screenshots/chat-dark.png) | ![Mobile responsive chat](docs/screenshots/chat-mobile.png) |

| Outgoing Call Ringing | Connected Video Call & Live P2P Whiteboard |
| :---: | :---: |
| ![Outgoing call ringing screen](docs/screenshots/call-ringing.png) | ![Video call with live P2P whiteboard](docs/screenshots/call-whiteboard.png) |

---

## Architecture

```mermaid
flowchart LR
  subgraph Client["Browser (Desktop & Mobile)"]
    WebUI["Next.js 15 App<br/>(Vercel)"]
    SW["Service Worker<br/>(Web Push)"]
  end

  subgraph Backend["API & Realtime Server (Render)"]
    API["Express REST API<br/>(/api/*)"]
    WS["Socket.IO Server<br/>(Redis Adapter)"]
  end

  subgraph Data["Managed Data Stores"]
    Mongo[("MongoDB Atlas<br/>(Users, Chats, Messages, Tokens)")]
    Redis[("Upstash Redis<br/>(Presence, Adapter, Rate Limits, Demo Tokens)")]
  end

  subgraph Integrations["Media, Calls & Push"]
    Storage[("Cloudflare R2 /<br/>Signed Mongo Fallback")]
    TURN["WebRTC P2P /<br/>STUN & Metered TURN"]
    Push["Web Push<br/>(VAPID Service Worker)"]
  end

  WebUI -- "HTTPS /api/*<br/>(Next.js rewrite — first-party cookies)" --> API
  WebUI -- "WSS + Access Token<br/>(Socket.IO handshake auth)" --> WS
  API --> Mongo
  API --> Redis
  WS --> Mongo
  WS --> Redis
  WebUI -- "PUT/GET presigned URL" --> Storage
  API -- "Sign / serve fallback" --> Storage
  WebUI -- "P2P media / relay" --> TURN
  API -- "VAPID alerts" --> Push
  Push --> SW
```

---

## Roadmap

| Phase | Scope | Status |
|-------|-------|--------|
| **Phase 1** | Foundation, auth, 1:1 & group text chat, presence, typing, receipts, Try Demo, E2E tests | **Complete & Live** |
| **Phase 2** | Image/file/voice sharing, avatars (R2 + signed fallback), reactions, replies, edits, polls, search, pin, star, scheduled messages | **Complete & Live** |
| **Phase 3** | 1:1 audio & video calls (WebRTC signaling + TURN) + live P2P Whiteboard / Code Pad | **Complete & Live** |
| **Phase 4** | Group mesh video calls (capped at 4) + screen sharing + call history logs | **Complete & Live** |
| **Phase 5** | allgood? Rooms (zero-signup), Whisper & Silent Send, Web Push (VAPID), polish, README screenshots & E2E | **Complete & Live** |
| **Phase 6** | Native Android APK (lock-screen calls, signature ringtones, Share Target), FCM v1 engine, contacts-only Status & account merge | **Complete & Live** *(FCM env-gated)* |
| **Phase 7** | WhatsApp Parity Waves 1 & 2 (44 features: messaging, media editor/scanner, video notes, transcripts, broadcasts, call links, lounges, stories, categorized channels, Two-Step PIN, Passkeys, storage manager) | **Complete & Live** |
| **Phase 8** | Flagship King Trio: **Zero-Leak Vault**, **allgood? Live Dub**, and **Family Scam Shield** + Family Guardian | **Complete & Live** |

> **Optional zero-code cloud upgrades (Render env vars only):** set `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` to activate background Web Push alerts, `FIREBASE_SERVICE_ACCOUNT_JSON` (plus `apps/android/app/google-services.json`) for closed-app native Android FCM ringing, `METERED_APP_NAME` / `METERED_API_KEY` for strict-NAT TURN relay across mobile networks, `GOOGLE_CLIENT_ID` (free Google Cloud OAuth 2.0 Web Client ID) to enable **Continue with Google**, `TENOR_API_KEY` to activate cloud GIF search, and `R2_*` credentials to lift the upload limit from the 10 MB signed fallback to 25 MB direct-to-R2 (10 GB free). See [docs/DEPLOY.md](docs/DEPLOY.md). *(Note: >4-person SFU group calling, automated SMS OTP, and multi-device group E2EE Sender Keys require external infrastructure/providers and are documented in [docs/FEATURE_REGISTRY.md](docs/FEATURE_REGISTRY.md).)*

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
- **WebRTC mesh (≤4), `RTCDataChannel` collaboration & mobile AEC isolation:**
  Deterministic offerer selection prevents SDP glare across 2–4 peers, `acceptCall` primes `activeCall` before ack so early offers/ICE are never dropped, and Whiteboard/Code Pad frames travel peer-to-peer over `RTCDataChannel` (with Socket.IO fallback). Video tiles strip audio tracks (`muted`, `volume = 0`) and ringtones use WAV `<audio>` elements instead of `AudioContext`, keeping Android Chrome in hardware acoustic echo cancellation mode (`MODE_IN_COMMUNICATION`).
- **Direct-to-R2 presigned uploads with HMAC-signed fallback:**
  MIME type and size are validated server-side before issuing owner-scoped upload keys. With Cloudflare R2 configured, clients upload up to 25 MB directly to the bucket; when unset, the server falls back seamlessly to HMAC-signed MongoDB `UploadBlob` storage (up to 10 MB) with orphan cleanup so the full app works out of the box.
- **Zero-signup allgood? Rooms & server-side Whisper burn redaction:**
  allgood? Rooms issue scoped, expiring guest sessions (with optional passcode lockout) so users can chat, drop files, and join calls with zero account creation. Whisper messages withhold plaintext until reveal (`message:reveal`), start the burn timer server-side, and are purged automatically by a 5-second burn sweep alongside room expiry cleanup.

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

To rename **allgood?**, update:
- `APP_NAME` and the SVG mark in [apps/web/src/components/BrandMark.tsx](apps/web/src/components/BrandMark.tsx)
- Web app manifest metadata in [apps/web/src/app/manifest.ts](apps/web/src/app/manifest.ts)
- Static icons in `apps/web/public/`
