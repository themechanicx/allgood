# Real-Time Messaging App with Video Calling — Design

Date: 2026-12-27 · Status: Approved by owner 2026-12-27

## 1. Intent / Why
A resume portfolio project (Project #2 from "15 Best Software Engineering Projects"): a simplified WhatsApp/Discord. It must be **live-deployed** so a recruiter can open a link and try it, and the code must be clean enough that the owner can explain the architecture (sockets, WebRTC signaling, presence, scaling) in interviews.

## 2. Goals
- 1:1 and group messaging delivered in real time
- Message history persisted and paginated
- Typing indicators, delivery + read receipts (sent / delivered / read ticks)
- Online/offline presence with "last seen"
- Media/file sharing (images, docs; size cap 25 MB) via direct-to-bucket uploads
- 1:1 audio and video calls; group video calls (mesh, up to 4 participants)
- Call signaling, ringing/accept/reject/hang-up, call history entries in chat
- Push notifications (Web Push) when the tab is closed/backgrounded
- Live on public URLs, on free tiers wherever possible

## 3. Non-goals (for v1)
- End-to-end encryption
- Native mobile apps
- SFU-based large group calls (>4) — possible later via mediasoup
- Message editing/reactions/threads (nice-to-have, after v1)
- Phone-number/OTP signup (email + password only)

## 4. Anti-goals (failure even if it "works")
- Outsourcing the core to managed realtime services (Pusher/Ably/LiveKit/Stream) — kills resume value
- Calls that only work on the same Wi-Fi (TURN must be configured)
- Secrets committed to git
- A demo that needs the owner present to explain how to use it — a recruiter should be able to sign up (or use demo accounts) in under a minute

## 5. Constraints
- Vercel cannot hold WebSocket connections → socket server must be a separate long-running process
- Render free tier sleeps after 15 min idle (~50 s cold start). Mitigation: frontend shows a "waking server…" state; optional keep-alive ping. Railway (~$5/mo) is the documented upgrade path.
- Free tiers: MongoDB Atlas M0 (512 MB), Upstash Redis (free), Cloudflare R2 (10 GB, no card), Metered.ca TURN (free tier ~20 GB/mo per their site — enough for a demo; most calls connect P2P via STUN and never touch TURN)
- Windows dev machine; local dev via Docker Compose (Mongo, Redis, MinIO) so no cloud accounts are needed to develop

## 6. Approaches considered
| # | Approach | Trade-off | Decision |
|---|----------|-----------|----------|
| 1 | Next.js on Vercel + separate Express/Socket.IO server on Render; Atlas, Upstash, R2, Metered TURN | Two deploys; Render cold starts. Industry-standard split, best to explain in interviews | **Chosen by owner** |
| 2 | Single Next.js custom server + Socket.IO on Render | One deploy, simpler; loses Vercel edge, looks less scalable | Rejected |
| 3 | Managed realtime (Pusher/Ably + LiveKit) | Fastest; but the hard parts are done by third parties | Rejected (anti-goal) |

## 7. Architecture
```
Browser (Next.js app on Vercel)
  ├── REST (HTTPS)  ──►  API server (Express, Render)  ──► MongoDB Atlas
  ├── Socket.IO (WSS) ─►  same process                  ──► Upstash Redis (presence, socket adapter, rate limits)
  ├── PUT presigned URL ──────────────────────────────────► Cloudflare R2
  └── WebRTC media (P2P, via STUN / Metered TURN fallback)
```
- **Monorepo** (pnpm workspaces): `apps/web` (Next.js 15, App Router, TypeScript, Tailwind, shadcn/ui), `apps/server` (Express + Socket.IO, TypeScript), `packages/shared` (zod schemas + socket event type definitions shared by both).
- **Auth:** email + password (bcrypt), JWT access token (15 min) + refresh token (httpOnly cookie, 7 days). **REST goes through Next.js rewrites** (`/api/*` on the Vercel domain → Render), so the refresh cookie is first-party (`SameSite=Lax`) and works in Safari / third-party-cookie-blocking browsers without a custom domain. Only the Socket.IO connection goes directly to Render, authenticated with the access token in the handshake `auth` field. A custom domain (app.x.com / api.x.com) is an optional later upgrade.
- **No email verification or forgot-password in v1** (would need a transactional email provider). Abuse is limited by rate limits and the demo design below.
- **Socket.IO Redis adapter** wired in from day one so the server can scale horizontally (talking point), even though one instance runs on free tier.
- **Presence:** Redis set of online user IDs + per-user socket count (multiple tabs). Offline → `lastSeen` written to Mongo.
- **Message flow:** client emits `message:send` with a client-generated temp ID → server validates, persists, acks with real ID (status `sent`) → broadcasts to conversation room → recipient clients emit `message:delivered`; on view, `message:read` (batched up to the latest read message per conversation).
- **Files:** client asks server for a presigned PUT URL (type + size validated) → uploads directly to R2 → sends message with the object key. Downloads via short-lived presigned GET URLs.
- **Calls:** Socket.IO used as signaling channel (`call:invite`, `call:accept`, `call:reject`, `call:offer`, `call:answer`, `call:ice`, `call:end`). TURN credentials fetched per call from the server (Metered API) so they're never in frontend code. Group calls = full mesh, hard cap 4.
- **Try Demo (recruiter flow):** landing page has a "Try Demo" button. One click creates a linked throwaway pair — "You" and "Demo Friend" — with a pre-seeded direct chat and a small group (plus a scripted bot member that replies, so chat feels alive in a single tab). The visitor is logged in as "You" and shown a one-click "Open Demo Friend in new tab" link (one-time login token) to test chat and calls between two tabs. Demo users are flagged `isDemo` with `expiresAt` = 24 h; a TTL index + hourly cleanup job deletes their users, conversations, messages and R2 objects. Demo users are invisible to user search and can only talk within their own pair. Demo creation is rate-limited per IP.
- **User discovery (real accounts):** search by exact email or by name prefix among non-demo users; start a chat from results.
- **Groups:** creator is `admin`. Admins can add/remove members, rename, change avatar, and promote others to admin. Any member can leave; if the last admin leaves, the oldest member becomes admin. Removed/left members lose access to the conversation entirely (it disappears from their list). System messages are posted for joins/leaves/renames.
- **Group calls in groups with >4 members:** everyone online is rung; the first 3 to accept join the caller (4 total); later joiners see "call is full".
- **Push:** Web Push (VAPID) via service worker for new messages and incoming calls when no active socket.
- **Security:** helmet, CORS allow-list (Vercel domain), zod validation on every REST body and socket payload, Redis-backed rate limiting on auth and message send, conversation-membership check on every socket event.

## 8. Data model (MongoDB)
- `users`: email, passwordHash, name, avatarKey, lastSeen, pushSubscriptions[], isDemo, demoPairId, expiresAt
- `conversations`: type (`direct`|`group`), members[{userId, role, lastReadMessageId}], name, avatarKey, lastMessage (denormalized for chat list), updatedAt
- `messages`: conversationId, senderId, type (`text`|`image`|`file`|`call`), text, attachment{key, name, size, mime}, deliveredTo[], createdAt — index `{conversationId, _id:-1}` for cursor pagination
- `refreshTokens`: userId, hash, expiresAt (TTL index)

## 9. UI (desktop-first, responsive to mobile)
```
┌──────────────┬────────────────────────────────────┐
│ 🔍 Search    │  Riya  ● online        📞  🎥      │
│──────────────│────────────────────────────────────│
│ Riya    10:4 │        hey!                        │
│ Dev Team  ●3 │                    hi, call?  ✓✓   │
│ Aman         │  Riya is typing…                   │
│              │────────────────────────────────────│
│ + New chat   │ 📎 [ type a message…        ] ➤    │
└──────────────┴────────────────────────────────────┘
```
Screens: login/signup, chat list + chat view, new chat / new group dialog, incoming-call modal, in-call view (grid for group), profile settings. Dark mode.

### Brand & Visual Direction (Relay)
- **Brand name:** **Relay** (minimal geometric SVG brand mark + clean wordmark).
- **Aesthetic:** minimal, aesthetic, branded, professional, WhatsApp Web-inspired (and cleaner), **zero clutter**.
- **No dead/placeholder buttons:** omit audio/video call & attachment buttons in Phase 1 until Phases 2–3 wire them; no marketing badge soup, no heavy chrome.
- **Color palette:** calm neutral light/dark surfaces with deep emerald/teal brand accent (`#0F766E` light / `#0F5C53` dark outgoing bubbles; crisp white / `#1A252B` incoming bubbles; sky-blue read ticks `#0284C7` / `#38BDF8`), WCAG ≥ 4.5:1 text contrast & ≥ 3:1 UI borders, non-color indicators (icons/labels) alongside status colors.
- **Modern Web Guidance conventions:** `<meta name="color-scheme" content="light dark">`, `:root { color-scheme: light dark; }`, `scrollbar-width: thin` + `scrollbar-color` with `@supports not (scrollbar-color: auto)` WebKit fallback (never animate `scrollbar-color`), Forced Colors Mode safe borders.

## 10. Quality & delivery
- Tests: Vitest unit tests for server services; integration tests for REST + socket events (socket.io-client against an in-memory Mongo); one Playwright happy-path (two browsers chat).
- GitHub Actions CI: lint, typecheck, test.
- README with architecture diagram, setup, screenshots/GIF, live link, and **two seeded demo accounts** so recruiters can try chat + call in two tabs.
- `docker compose up` for local dev; `.env.example` files for both apps.

## 10b. Delivery phases (each ends deployed)
1. Foundation + auth + 1:1/group text chat, presence, typing, receipts → **first live deploy**
2. File/image sharing (R2)
3. 1:1 audio/video calls with TURN
4. Group mesh calls
5. Web Push, polish, README/GIF, E2E test
If time runs short, cut from the bottom up.

## 11. Decided by owner
- Live deployment (option B)
- Per-visitor "Try Demo" pair, auto-deleted after 24 h
- No fixed deadline; owner delegated all remaining calls to the builder ("jo best hai karo")
- Approach 1 (Vercel + Render split)
- Minimal, aesthetic, branded, professional WhatsApp-inspired UI with zero clutter

## 12. Builder's calls (proposed, correctable)
- Cloudflare R2 instead of AWS S3 (S3-compatible SDK, swap via env)
- Mesh group calls capped at 4
- Email/password auth, no OAuth in v1
- pnpm monorepo, TypeScript everywhere, Tailwind + shadcn/ui
- Web Push for notifications
- 25 MB file cap

## 13. Left to the builder
Component structure, folder layout inside apps, exact socket event payloads, styling details, test granularity.

## 14. Owner's setup tasks (when deploying)
Create free accounts: GitHub, Vercel, Render, MongoDB Atlas, Upstash, Cloudflare (R2), Metered.ca. Builder provides a step-by-step guide; owner pastes keys into the hosting dashboards (never into chat).
