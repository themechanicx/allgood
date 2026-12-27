# Phase 1 — Chat Foundation, Try Demo & First Deploy — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A live, deployed chat app with auth, 1:1 + group text chat, presence, typing, delivery/read receipts, and a per-visitor "Try Demo" flow.

**Architecture:** pnpm monorepo. `apps/server` = Express + Socket.IO (Render), `apps/web` = Next.js 15 App Router (Vercel) proxying `/api/*` to the server via rewrites; Socket.IO connects directly to the server. MongoDB (Atlas) for data, Redis (Upstash) for presence + Socket.IO adapter + rate limiting. `packages/shared` holds zod schemas and typed socket event maps used by both apps.

**Tech Stack:** Node 20 LTS, pnpm 9, TypeScript 5 (strict), Express 4, Socket.IO 4 + `@socket.io/redis-adapter`, ioredis, Mongoose 8, zod 3, jsonwebtoken, bcryptjs, helmet, cors, cookie-parser, rate-limiter-flexible, pino; Next.js 15, React 19, Tailwind 4, shadcn/ui, socket.io-client, TanStack Query 5, zustand; Vitest, supertest, mongodb-memory-server, ioredis-mock, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-27-messaging-app-design.md`

**Later phases (separate plans):** 2 Files/R2 · 3 1:1 calls + TURN · 4 Group mesh calls · 5 Web Push, polish, README GIF.

## Global Constraints
- Access JWT 15 min; refresh token 7 days, httpOnly cookie `rt`, `SameSite=Lax`, `Secure` in prod, `Path=/api/auth`; refresh tokens stored hashed (sha256) and rotated on every refresh.
- All REST lives under `/api/*` on the server; web rewrites `/api/:path*` → `${SERVER_URL}/api/:path*`.
- Every REST body and socket payload is validated by a zod schema from `packages/shared`.
- Every socket event touching a conversation checks membership server-side.
- Demo users: `isDemo: true`, `expiresAt = now + 24h`, hidden from search, can only talk within their `demoPairId`. Demo creation rate limit: 5 per IP per hour.
- Group call cap (later phases): 4. File cap (later): 25 MB.
- No secrets in git; each app ships `.env.example`. Server env validated by zod at boot (fail fast).
- Message pagination: cursor by `_id` desc, page size 30.
- Passwords: min 8 chars; bcrypt cost 10.

## Review Focus
1. Same user in two tabs → presence stays "online" until the *last* socket disconnects. (Task 5 test `presence counts multiple sockets`.)
2. Client retries a send after a flaky network → no duplicate message (idempotent on `clientId`). (Task 6 test `send is idempotent on clientId`.)
3. Socket reconnect after Render cold start / drop → client refetches messages newer than last known id; nothing silently missing. (Task 6 `GET /messages?after=` test + Task 9 reconnect handler.)
4. Non-member (or demo user from another pair) emits to a conversation id → rejected, nothing broadcast. (Task 6 test `rejects non-member`; Task 4 test `demo user cannot open chat outside pair`.)
5. Expired access token on an open socket / page reload → silent refresh, not a logout. (Task 3 refresh test + Task 8 `apiFetch retries once after 401`.)

---

### Task 1: Monorepo, shared package, local infra, CI

**Files:**
- Create: `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `.gitignore`, `.editorconfig`, `.prettierrc`, `eslint.config.mjs`
- Create: `docker-compose.yml` (mongo:7 on 27017, redis:7 on 6379; MinIO added in Phase 2)
- Create: `packages/shared/package.json`, `packages/shared/src/index.ts`, `src/schemas.ts`, `src/events.ts`
- Create: `.github/workflows/ci.yml`
- Test: `packages/shared/src/schemas.test.ts`

**Interfaces — Produces (`@chat/shared`):**
- zod: `registerSchema {email, password(min 8), name(1..50)}`, `loginSchema {email,password}`, `createDirectSchema {userId}`, `createGroupSchema {name(1..50), memberIds: string[] (1..49)}`, `sendMessageSchema {conversationId, clientId(uuid), text(1..4000, trimmed)}`, `readSchema {conversationId, messageId}`, `typingSchema {conversationId, isTyping:boolean}`
- Types: `PublicUser {id,name,email,avatarUrl|null,lastSeen|null,isDemo}`, `MessageDTO {id,conversationId,senderId,type:'text'|'system',text,clientId,createdAt,deliveredTo:string[]}`, `ConversationDTO {id,type:'direct'|'group',name|null,members:{user:PublicUser,role:'admin'|'member',lastReadMessageId|null}[],lastMessage:MessageDTO|null,updatedAt,unreadCount}`
- `ClientToServerEvents`, `ServerToClientEvents` (Socket.IO generics):
  - C→S: `message:send(payload, ack:(res:{ok:true,message:MessageDTO}|{ok:false,error:string})=>void)`, `message:delivered({conversationId,messageIds})`, `message:read(readSchema)`, `typing(typingSchema)`
  - S→C: `message:new(MessageDTO)`, `message:delivered({conversationId,messageIds,userId})`, `message:read({conversationId,messageId,userId})`, `typing({conversationId,userId,isTyping})`, `presence({userId,online,lastSeen|null})`, `conversation:new(ConversationDTO)`, `conversation:updated(ConversationDTO)`, `conversation:removed({conversationId})`

- [ ] **Step 1:** Write `schemas.test.ts`: `sendMessageSchema` rejects `text: "   "`, accepts and trims `" hi "` → `"hi"`; `registerSchema` rejects 7-char password; `createGroupSchema` rejects 0 members.
- [ ] **Step 2:** Run `pnpm -F @chat/shared test` → FAIL (module missing).
- [ ] **Step 3:** Implement schemas/events; root scripts `dev`, `build`, `lint`, `typecheck`, `test` (run recursively).
- [ ] **Step 4:** `pnpm -F @chat/shared test` → PASS; `docker compose up -d` → both containers healthy.
- [ ] **Step 5:** CI: on push/PR, Node 20, pnpm install, `pnpm lint && pnpm typecheck && pnpm test`.
- [ ] **Step 6:** `git init`, commit `chore: monorepo scaffold and shared contracts`.

### Task 2: Server bootstrap

**Files:**
- Create: `apps/server/package.json`, `tsconfig.json`, `.env.example`, `src/config.ts`, `src/app.ts`, `src/index.ts`, `src/db.ts`, `src/redis.ts`, `src/lib/errors.ts`, `src/lib/validate.ts`
- Test: `apps/server/test/setup.ts`, `apps/server/test/health.test.ts`

**Interfaces — Produces:**
- `config` (zod-parsed env): `NODE_ENV, PORT(4000), MONGO_URL, REDIS_URL, JWT_ACCESS_SECRET, JWT_REFRESH_SECRET, WEB_ORIGIN, DEMO_BOT_ENABLED(default true)`
- `createApp(deps: {redis: Redis}): express.Express` — helmet, cors({origin: WEB_ORIGIN, credentials:true}), json(100kb), cookie-parser, pino-http, routes, error handler.
- `HttpError(status:number, code:string, message?)`; error handler → `{error:{code,message}}`.
- `validate(schema)` middleware → 400 `VALIDATION_ERROR` with zod issues.
- `test/setup.ts`: starts mongodb-memory-server, connects mongoose, provides `ioredis-mock` instance, clears collections between tests; exports `makeApp()`.

- [ ] **Step 1:** Test `GET /api/health` → 200 `{ok:true}`; unknown route → 404 `{error:{code:'NOT_FOUND'}}`.
- [ ] **Step 2:** Run `pnpm -F server test` → FAIL.
- [ ] **Step 3:** Implement. `index.ts` creates http server, attaches Socket.IO (Task 5), listens, graceful SIGTERM shutdown.
- [ ] **Step 4:** Tests PASS; `pnpm -F server dev` boots against docker compose.
- [ ] **Step 5:** Commit `feat(server): bootstrap express app`.

### Task 3: Auth

**Files:**
- Create: `apps/server/src/modules/users/user.model.ts`, `src/modules/auth/{auth.routes.ts,auth.service.ts,tokens.ts,refreshToken.model.ts,requireAuth.ts}`, `src/lib/rateLimit.ts`
- Test: `apps/server/test/auth.test.ts`

**Interfaces — Produces:**
- `User` model: `email(unique, lowercase), passwordHash, name, avatarKey?, lastSeen?, isDemo(false), demoPairId?, expiresAt?` (TTL index on `expiresAt`), `toPublic(): PublicUser`.
- `signAccess(userId): string`, `verifyAccess(token): {sub:string}`; `issueRefresh(res, userId)`, `rotateRefresh(req,res): userId`.
- `requireAuth` → sets `req.userId`.
- Routes: `POST /api/auth/register` 201 `{user, accessToken}` (409 `EMAIL_TAKEN`), `POST /api/auth/login` 200 `{user, accessToken}` (401 `INVALID_CREDENTIALS`), `POST /api/auth/refresh` 200 `{accessToken}` (401 if missing/reused), `POST /api/auth/logout` 204, `GET /api/auth/me` → `{user}`.
- `rateLimit(key, points, durationSec)` middleware (Redis): login/register 10/min/IP.

- [ ] **Step 1:** Tests: register sets `rt` cookie and returns token; duplicate email 409; wrong password 401; `me` without token 401; refresh rotates (old cookie reused → 401 and all of that user's tokens revoked); logout clears cookie; 11th login in a minute → 429.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(server): jwt auth with rotating refresh tokens`.

### Task 4: Conversations, messages REST, user search, group admin

**Files:**
- Create: `apps/server/src/modules/conversations/{conversation.model.ts,conversation.service.ts,conversation.routes.ts}`, `src/modules/messages/{message.model.ts,message.service.ts,message.routes.ts}`, `src/modules/users/user.routes.ts`
- Test: `apps/server/test/conversations.test.ts`, `test/messages.test.ts`

**Interfaces — Produces:**
- `Conversation` model per spec §8 (`members[{userId, role, lastReadMessageId}]`, `lastMessage` denormalized, `directKey` = sorted user ids joined, unique sparse — makes direct chat idempotent).
- `Message` model per spec §8 with `clientId`; unique index `{senderId, clientId}`; index `{conversationId:1, _id:-1}`.
- `conversationService.assertMember(conversationId, userId): Promise<ConversationDoc>` (404 if not member) — used by sockets.
- `conversationService.canTalk(a: UserDoc, b: UserDoc): boolean` — demo users only within same `demoPairId`; real↔demo forbidden.
- `messageService.create({conversationId, senderId, clientId, text, type}): Promise<{message: MessageDTO, created: boolean}>` — idempotent on `(senderId, clientId)`; updates `lastMessage`, `updatedAt`.
- `messageService.addSystemMessage(conversationId, text)`.
- Routes (all `requireAuth`):
  - `GET /api/users/search?q=` → `PublicUser[]` (max 20; exact email or name prefix, case-insensitive; excludes self and demo users)
  - `POST /api/conversations/direct {userId}` → `ConversationDTO` (same one on repeat)
  - `POST /api/conversations/group {name, memberIds}` → creator admin
  - `GET /api/conversations` → `ConversationDTO[]` sorted by `updatedAt` desc, with `unreadCount`
  - `GET /api/conversations/:id/messages?before=<id>|after=<id>` → `{messages: MessageDTO[], hasMore}` (30, oldest→newest in response)
  - `PATCH /api/conversations/:id {name}` (admin), `POST /:id/members {userIds}` (admin), `DELETE /:id/members/:userId` (admin, or self = leave), `POST /:id/admins/:userId` (admin)
- Leaving rule: last admin leaves → oldest remaining member becomes admin; empty group deleted. Each change posts a system message and emits `conversation:updated` / `conversation:removed` (emitter injected; Task 5 provides `io`).

- [ ] **Step 1:** Tests: direct chat idempotent; group creator is admin; non-admin rename → 403; removed member gets 404 on messages; last admin leaves → successor promoted; pagination `before` returns older 30 and `hasMore`; `after` returns newer; search excludes demo users and self; `demo user cannot open chat outside pair` (403).
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(server): conversations, messages, groups, search`.

### Task 5: Socket server, auth handshake, presence

**Files:**
- Create: `apps/server/src/realtime/{io.ts,presence.ts,emitter.ts}`
- Test: `apps/server/test/realtime.presence.test.ts` (real http server on random port + `socket.io-client`)

**Interfaces — Produces:**
- `createIO(httpServer, {redis, pubClient, subClient}): Server<ClientToServerEvents, ServerToClientEvents>` — CORS `WEB_ORIGIN`; middleware verifies `socket.handshake.auth.token` via `verifyAccess` (reject `UNAUTHORIZED`); Redis adapter when not in test.
- On connect: join room `user:<id>` and `conv:<id>` for each membership.
- `presence.connect(userId): Promise<boolean /*became online*/>` and `presence.disconnect(userId): Promise<boolean /*went offline*/>` using Redis `HINCRBY presence:counts`; `presence.isOnline(ids): Promise<Record<string,boolean>>`. Going offline writes `lastSeen`.
- Presence broadcasts go to `user:<id>` rooms of everyone sharing a conversation.
- `emitter` = thin wrapper over `io` injected into services (`toUser`, `toConversation`, `joinConversation(userIds, convId)`).

- [ ] **Step 1:** Tests: bad token rejected; `presence counts multiple sockets` (A opens 2 sockets, closes 1 → B sees no offline; closes 2nd → B gets `presence {online:false, lastSeen}`).
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat(server): socket auth and presence`.

### Task 6: Messaging events

**Files:**
- Create: `apps/server/src/realtime/handlers/{message.handlers.ts,typing.handlers.ts}`
- Test: `apps/server/test/realtime.messages.test.ts`

**Interfaces — Consumes:** `assertMember`, `messageService.create`, `emitter`.

Behavior:
- `message:send` → validate → assertMember → create → ack `{ok:true,message}` → emit `message:new` to `conv:<id>` **only if `created`** → if a bot member exists (demo), schedule bot reply (Task 7 hook `onMessage`).
- `message:delivered` → `$addToSet deliveredTo` → emit to sender's `user:` room.
- `message:read` → set member `lastReadMessageId` only if newer → emit `message:read` to conv.
- `typing` → broadcast to conv except sender; server auto-expires (client must resend every 3 s; receivers clear after 5 s).
- Per-user rate limit on `message:send`: 20 per 10 s → ack `{ok:false,error:'RATE_LIMITED'}`.

- [ ] **Step 1:** Tests: two clients in a direct chat: send → recipient gets `message:new`, sender ack has real id; `send is idempotent on clientId` (same clientId twice → one DB row, one broadcast, both acks same id); `rejects non-member` (ack `ok:false`, no broadcast); read receipt reaches sender; typing not echoed to sender.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat(server): realtime messaging, receipts, typing`.

### Task 7: Try Demo

**Files:**
- Create: `apps/server/src/modules/demo/{demo.routes.ts,demo.service.ts,bot.ts,cleanup.ts}`
- Test: `apps/server/test/demo.test.ts`

**Interfaces — Produces:**
- `POST /api/demo` (rate limit 5/h/IP) → creates pair `You (demo)` + `Demo Friend` + bot `Echo Bot`, all `isDemo`, same `demoPairId`, `expiresAt=+24h`, random emails `demo-<pairId>-<n>@demo.local`, random passwords; creates direct chat You↔Friend with 3 seeded messages, and group "Demo Team" (You, Friend, Bot). Logs in as You (sets refresh cookie) → `{user, accessToken, friendLoginUrl}`.
- `friendLoginUrl = ${WEB_ORIGIN}/demo/join?t=<token>`; token = random 32 bytes stored in Redis `demo:login:<token>` → friendId, TTL 24h, **single use**.
- `POST /api/demo/join {token}` → logs in as Friend (cookie + accessToken); 410 if used/expired.
- `bot.onMessage(conversationId, message)` — if conversation has the bot and sender isn't the bot, reply after 1.2 s with a canned reply rotating through a short list (and typing on/off around it). Disabled when `DEMO_BOT_ENABLED=false`.
- `runCleanup(now)`: deletes conversations/messages whose members include expired demo users, then users (TTL index is backup). Scheduled hourly with `setInterval` in `index.ts`. (Phase 2 extends it to delete R2 objects.)

- [ ] **Step 1:** Tests: `POST /api/demo` returns token + friendLoginUrl and seeded conversations visible to You; join token works once then 410; `runCleanup` with `now = +25h` removes all pair data and leaves real users untouched; 6th demo in an hour from same IP → 429.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat(server): try-demo pairs with bot and cleanup`.

### Task 8: Web foundation — auth, API client, socket client

**Files:**
- Create: `apps/web` via `create-next-app` (TS, App Router, Tailwind, ESLint, `src/`), then shadcn init (button, input, dialog, avatar, scroll-area, dropdown-menu, sonner, tooltip, badge).
- Create: `apps/web/next.config.ts` (rewrites `/api/:path*` → `${process.env.SERVER_URL}/api/:path*`), `.env.example` (`SERVER_URL`, `NEXT_PUBLIC_SOCKET_URL`)
- Create: `src/lib/api.ts`, `src/lib/socket.ts`, `src/stores/auth.ts`, `src/app/(auth)/login/page.tsx`, `src/app/(auth)/signup/page.tsx`, `src/components/AuthGuard.tsx`, `src/components/ServerWaking.tsx`
- Test: `apps/web/src/lib/api.test.ts` (Vitest + mocked fetch)

**Interfaces — Produces:**
- `apiFetch<T>(path, init?): Promise<T>` — adds Bearer from auth store, `credentials:'include'`; on 401 calls `/api/auth/refresh` once (single-flight), retries; on refresh failure clears auth and redirects to `/login`. Throws `ApiError{status, code}`.
- `useAuth` (zustand): `{user, accessToken, setSession, clear}`; boot: call refresh → me.
- `getSocket(): Socket<ServerToClientEvents, ClientToServerEvents>` — singleton, `auth: cb => cb({token: current access token})` so reconnects use fresh tokens; on `connect_error UNAUTHORIZED` → refresh then reconnect.
- `ServerWaking`: if `/api/health` hasn't answered in 3 s, show "Waking up the server (free hosting, ~30-50 s)…".

- [ ] **Step 1:** Tests: `apiFetch retries once after 401` (refresh succeeds → original retried with new token); concurrent 401s trigger one refresh; failed refresh clears auth.
- [ ] **Step 2–4:** FAIL → implement → PASS. Manual: signup → lands on `/chat`; reload keeps session.
- [ ] **Step 5:** Commit `feat(web): auth, api client, socket client`.

### Task 9: Web chat UI

**Files:**
- Create: `apps/web/src/app/chat/layout.tsx`, `chat/page.tsx`, `chat/[id]/page.tsx`
- Create: `src/features/chat/{ConversationList.tsx,ChatHeader.tsx,MessageList.tsx,MessageBubble.tsx,Composer.tsx,TypingIndicator.tsx,NewChatDialog.tsx,NewGroupDialog.tsx,GroupInfoSheet.tsx,useConversations.ts,useMessages.ts,useRealtime.ts,ticks.ts}`
- Test: `apps/web/src/features/chat/ticks.test.ts`

**Interfaces — Consumes:** `apiFetch`, `getSocket`, shared DTOs.
- `messageStatus(msg, conv, meId): 'pending'|'sent'|'delivered'|'read'` in `ticks.ts` — read if every other member's `lastReadMessageId >= msg.id`; delivered if `deliveredTo` covers every other member; pending if no server id yet.
- `useMessages(convId)` — TanStack infinite query (`before` cursor), optimistic insert with `clientId` (uuid) as pending, replaced by ack; failed acks show retry button (resend same clientId).
- `useRealtime()` — mounted once in chat layout: handles all S→C events into the query cache; on socket `connect` after a disconnect, refetch `after=<lastId>` for open conversation and invalidate list.
- Auto-emit `message:delivered` on receive, `message:read` when chat is open and window focused.
- UI per spec §9 sketch: two-pane desktop, single-pane mobile with back button; dark mode via `next-themes`; online dot + "last seen" in header; unread badges; system messages centered and muted; date separators.

- [ ] **Step 1:** Tests for `messageStatus` (pending/sent/delivered/read, group with 3 members where only one has read → delivered).
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Manual check with two browsers: send, receive, ticks progress, typing, presence, create group, rename, remove member (removed user's chat disappears live), kill server & restart → messages sent meanwhile appear after reconnect.
- [ ] **Step 6:** Commit `feat(web): chat ui with receipts, typing, presence, groups`.

### Task 10: Landing page + Try Demo flow

**Files:**
- Create: `apps/web/src/app/page.tsx` (landing), `src/app/demo/join/page.tsx`, `src/features/demo/DemoBanner.tsx`

Behavior: landing has hero, feature list, tech stack badges, GitHub link, buttons **Try Demo** (primary), Sign up, Log in. Try Demo → `POST /api/demo` → session → `/chat` with `DemoBanner`: "You're in a demo. Open Demo Friend in a new tab to chat with yourself →" (opens `friendLoginUrl`, copy-link button too) + "Demo data is deleted after 24 h". `/demo/join?t=` → `POST /api/demo/join` → `/chat`; 410 → friendly "link already used" page with Try Demo button.

- [ ] **Step 1:** Manual: Try Demo in Chrome, open friend link in incognito, chat both ways; bot replies in Demo Team group; reuse friend link → "already used".
- [ ] **Step 2:** Commit `feat(web): landing page and try-demo flow`.

### Task 11: E2E, deployment config, docs → first live deploy

**Files:**
- Create: `apps/web/e2e/chat.spec.ts`, `apps/web/playwright.config.ts`
- Create: `render.yaml` (web service: rootDir `apps/server`, build `pnpm i --frozen-lockfile && pnpm -F server build`, start `node dist/index.js`, healthCheckPath `/api/health`)
- Create: `docs/DEPLOY.md`, `README.md`

- [ ] **Step 1:** Playwright: two browser contexts → Try Demo in A, open friend link in B, A sends "hello" → B sees it, B's open chat makes A's tick "read". Runs against local dev in CI (services: mongo, redis).
- [ ] **Step 2:** `pnpm test:e2e` → PASS.
- [ ] **Step 3:** `DEPLOY.md`: step-by-step for owner — Atlas M0 (network access 0.0.0.0/0, user, connection string), Upstash Redis (TLS `rediss://` URL), Render (Blueprint from `render.yaml`, env vars, note on cold start), Vercel (root `apps/web`, `SERVER_URL`, `NEXT_PUBLIC_SOCKET_URL`), set `WEB_ORIGIN` on Render to the Vercel URL, generate JWT secrets (`node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`). Keys go only into dashboards.
- [ ] **Step 4:** `README.md`: what it is, live link placeholder, architecture diagram (mermaid), features by phase, local setup (`docker compose up -d`, `pnpm i`, `pnpm dev`), tech decisions (why separate socket server, why Redis adapter, idempotent sends, refresh rotation).
- [ ] **Step 5:** Commit `chore: e2e, deploy config, docs`. Owner deploys following DEPLOY.md; smoke-test Try Demo on live URLs.
