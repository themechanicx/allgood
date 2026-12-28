# Relay — Complete Messaging Platform Feature Registry

Tracks every requirement from the **Complete Messaging Platform — Engineering Specification** adapted to Relay's production stack (`Next.js 15 + Express + Socket.IO + MongoDB Atlas + Upstash Redis + WebRTC + Metered TURN + Web Push`).
*Excluded per owner instruction:* Vanilla JS rewrite premise and separate standalone whiteboard project rewrite. Relay's existing in-call Whiteboard/Code Pad stays intact.

States: `NOT_STARTED` | `IN_PROGRESS` | `IMPLEMENTED` | `TESTING` | `VERIFIED` | `BLOCKED`

---

## Existing Live Baseline (Phases 1–5 Deployed)

| Feature | State | Notes |
| --- | --- | --- |
| Auth: register, login, logout, rotating JWT refresh w/ reuse detection | `VERIFIED` | First-party `/api/*` rewrite cookie |
| 1:1 & group conversations, admin roles (rename, add/remove, promote, leave) | `VERIFIED` | Auto-promotes oldest member when last admin leaves |
| Realtime Socket.IO messaging, Redis adapter, idempotent `clientId` | `VERIFIED` | Cursor pagination (`before` / `after`) |
| Delivery & read receipts, typing indicators, multi-tab presence + last seen | `VERIFIED` | Redis Lua `presence:counts` hash |
| Rich text (`*bold*`, `_italic_`, `~strike~`, `` `code` ``, auto-links) | `VERIFIED` | Safe React rendering |
| Images, PDF/docs, voice notes (1×/1.5×/2×), profile & group avatars | `VERIFIED` | R2 presigned + HMAC-signed Mongo fallback (10 MB) |
| Reply quotes + jump-to-message, reactions, edit (15m), delete for everyone | `VERIFIED` | Realtime broadcast |
| Polls (single/multi), pin, star, in-chat search, scheduled messages | `VERIFIED` | 10s worker sweep |
| Relay Rooms (zero-signup expiring rooms + passcode), Whisper (burn-after-read), Silent Send | `VERIFIED` | Server-side Whisper redaction + 5s burn sweep |
| Try Demo (isolated 2-tab pair + Echo Bot + 24h cleanup) | `VERIFIED` | Single-use Redis Lua invite token |
| 1:1 & group mesh WebRTC calls (≤4), screen share, call history, Metered TURN | `VERIFIED` | `hasTurn: true`, WAV ringtones, audio/video isolation |
| Web Push (VAPID service worker) w/ vibration & Answer/Dismiss actions | `VERIFIED` | Live `enabled: true` on Render |
| Minimal responsive PC/tablet/mobile UI, dark/light mode, PWA manifest | `VERIFIED` | CI + Playwright E2E green |

---

## Milestone 1 — Messaging Parity, Rich Media, Offline-First Sync, Safety, Multi-Device & Call Controls

| Feature | State | Notes |
| --- | --- | --- |
| Message forwarding (up to 5 conversations, `forwarded: true`) | `VERIFIED` | `POST /api/conversations/:id/messages/:messageId/forward` + Playwright E2E |
| Mark conversation as unread / read toggle | `VERIFIED` | `PATCH /api/conversations/:id/unread` + unit/integration test |
| Copy message text action | `VERIFIED` | Dropdown action |
| Video messages (inline playback, mp4/webm/mov upload) | `VERIFIED` | Storage MIME + `<video controls>` |
| Location share cards (coordinates + OpenStreetMap link) | `VERIFIED` | Geolocation + manual fallback + integration test |
| Contact card sharing (1-click Message) | `VERIFIED` | Picker from existing chats + integration test |
| Sticker picker (local packs, zero external CDNs) | `VERIFIED` | 16 built-in stickers across 2 packs + Playwright E2E |
| User bio & privacy settings (`showLastSeen`, `sendReadReceipts`) | `VERIFIED` | Profile & Privacy tabs + integration test |
| Block / unblock users (enforced on DMs, messages, calls, forwards) | `VERIFIED` | `/api/users/me/blocks` + integration test |
| Safety reports (`POST /api/reports`, `GET /api/reports/mine`) | `VERIFIED` | Rate-limited Mongo persistence + integration test |
| Multi-device session manager (`GET/DELETE /api/auth/sessions`) | `VERIFIED` | Devices tab + revoke one / others + Playwright E2E |
| IndexedDB offline cache, drafts & outbox queue w/ auto-sync | `VERIFIED` | `relay-offline-v1` + online/reconnect flush + unit test |
| Call active speaker & network quality badge (`RTCPeerConnection.getStats`) | `VERIFIED` | Zero `AudioContext` |
| Call device switcher (mic, camera, speaker `setSinkId`) | `VERIFIED` | `replaceTrack` |
| Consent-gated local call recording (`.webm` download) | `VERIFIED` | Explicit confirmation + peer notice |

---

## Milestone 2 — Stories, Broadcast Channels, Communities & Core Messaging Upgrades

| Feature | State | Notes |
| --- | --- | --- |
| 24h Stories / Status (text, image, video, custom expiry, viewers, reactions, DM reply, Close Friends, privacy, albums, scheduled publish) | `VERIFIED` | `/api/stories` + `StoriesBar` / `StoryViewerModal` + Playwright E2E |
| Broadcast Channels (distinct entity, discover/search, follow, admin posts, polls, views, reactions, comments, analytics, live room) | `VERIFIED` | `/api/channels` + `/channels/[id]` + Playwright E2E |
| Communities (container entity, Announcements + topic sub-chats, invite links, admin approval queue) | `VERIFIED` | `/api/communities` + `/communities/[id]` + Playwright E2E |
| Event messages w/ Going / Maybe / Declined RSVP | `VERIFIED` | `POST /api/conversations/:id/messages/:messageId/rsvp` + integration test |
| Live expiring location sharing (`liveMinutes` 15m/60m + updates) | `VERIFIED` | `PATCH /api/conversations/:id/messages/:messageId/location` + integration test |
| Monotonic message `sequence` (partial unique index) & edit `revisions` history | `VERIFIED` | `message.service.ts` + integration test |
| Group invite codes, approval queue & `onlyAdminsCanPost` enforcement | `VERIFIED` | `GroupInfoSheet` + `/api/conversations/:id/settings` + integration test |
| `@username` handles, Contacts list & Close Friends privacy list | `VERIFIED` | `/api/contacts` + `/api/users/me/close-friends` + integration test |

---

## Milestone 3 — End-to-End Encryption (Secret Chats) & Audit Log

| Feature | State | Notes |
| --- | --- | --- |
| Web Crypto ECDH P-256 + HKDF-SHA256 + AES-256-GCM Secret Chats (ciphertext-only DB) | `VERIFIED` | `packages/shared/src/crypto.ts` + `/api/conversations/secret` + `e2eeStore.ts` + Playwright E2E |
| Safety number verification (60-digit), per-device public key registration, key rotation & revocation | `VERIFIED` | `/api/keys/devices` + `SafetyNumberDialog` + Security tab + rejects private `d` |
| Security Audit Log (`GET /api/users/me/audit-log`) | `VERIFIED` | Logs `key_registered`, `key_revoked`, `secret_chat_created` |
| Cryptographic test vectors & tamper/AAD rejection tests + PBKDF2 key backup helpers | `VERIFIED` | `packages/shared/src/crypto.test.ts` (4/4) + `milestone3-e2ee.test.ts` |

---

## Milestone 4 — Bots, Mini Apps, Business, OpenAPI & Optional AI Hooks

| Feature | State | Notes |
| --- | --- | --- |
| Developer Bot API (hashed tokens, `/api/bot/v1/getMe`, `/getUpdates`, `/sendMessage`, SSRF-safe HMAC webhooks, slash commands, inline buttons, marketplace) | `VERIFIED` | `modules/bots/` + `PlatformHubDialog` + `milestone4-platform.test.ts` + Playwright E2E |
| Sandboxed Mini Apps (`iframe sandbox="allow-scripts allow-forms"`, HMAC signed launch params, registry, built-in Bill Split & Focus Timer) | `VERIFIED` | `modules/miniapps/` + `/mini-apps/*` + Playwright E2E |
| Business Profiles, Product Catalogs, Cart Order Inquiries, Customer Labels, Appointments, Greeting/Away Auto-Replies (12h Redis cooldown) | `VERIFIED` | `modules/business/` + `BusinessStorefrontDrawer` + Playwright E2E |
| OpenAPI 3.0.3 API specification (`GET /api/docs`) | `VERIFIED` | `modules/docs/openapi.ts` + integration test |
| Optional AI helper hooks (`GET /api/ai/status`, summarize, translate, assist via `GEMINI_API_KEY`) | `VERIFIED` | Honestly returns `503 AI_NOT_CONFIGURED` when key unset (zero fake AI) |

---

## Brand Redesign, Phone-First Auth & Contact Discovery

| Feature | State | Notes |
| --- | --- | --- |
| Relay brand palette (`#075E54`, `#25D366`, `#E8F5EC`, `#FAFFFB`), `#DCF8C6` bubbles, wallpaper & Globe+Plane+Orbit+Sparkle logo | `VERIFIED` | Exact match to uploaded mobile & desktop mockups; dark mode contrast verified on Playwright screenshots |
| 3-column desktop rail (`Chats`, `Calls`, `Communities`, `Channels`, `Apps`, `Saved`, `Settings`, `Profile`), mobile tabs (`Chats|Calls|Updates`) & bottom nav | `VERIFIED` | `DesktopNavRail.tsx`, `CallsPanel`, `UpdatesPanel`, `AppsPanel`, `SavedMessagesPanel`, `SettingsPanel`, `ProfilePanel` + Playwright E2E |
| Phone-number-first signup/login (`+91` default country code selector + email toggle) & prefilled `?phone=` invites | `VERIFIED` | `normalizePhone`, placeholder email masking in `User.toPublic()`, `409 PHONE_TAKEN` + unit/integration & Playwright E2E |
| Phone contact search, system phone contacts import (`navigator.contacts.select` + `.vcf` fallback) & non-user pending invite auto-connect | `VERIFIED` | `POST /api/contacts/by-phone`, `POST /api/contacts/lookup-phones`, `GET /api/contacts/invites` + Playwright E2E (Case 1 + Case 2) |
| Google Sign-In endpoint (`GET /api/auth/providers`, `POST /api/auth/google`) | `VERIFIED` | Verifies `oauth2.googleapis.com/tokeninfo` (tested w/ mock); honestly returns `503 GOOGLE_AUTH_NOT_CONFIGURED` until `GOOGLE_CLIENT_ID` is set on Render |
| Call history API & panel (`GET /api/calls/history`) | `VERIFIED` | Hydrates latest 50 call records with direction, duration & 1-click callback + integration test |
| Mobile/PWA Back navigation guard & deep-link safe return to `/chat` | `VERIFIED` | `ChatHeader.tsx` smart back + `ChatShell.tsx` `popstate` guard & double-back exit toast + Playwright E2E |
| Auto-saved contacts on DM, sign-out offline cache reset & Saved Contacts section | `VERIFIED` | `conversation.service.ts` `$addToSet` both peers + `clearOfflineCache()` + `NewChatDialog.tsx` + `backup-persistence.test.ts` & E2E |
| Cloud & encrypted local Chat Backup / Restore (`AES-256-GCM` PBKDF2 optional passphrase) | `VERIFIED` | `userBackup.model.ts`, `/api/users/me/backup/*`, `BackupDialog.tsx` + `backup-persistence.test.ts` & E2E |
| Upgraded Status / Stories composer & viewer (media preview, fonts, 6s auto-advance, pause, cross-group advance) | `VERIFIED` | `StoriesBar.tsx`, `UpdatesPanel.tsx`, `CreateStoryDialog.tsx`, `StoryViewerModal.tsx` + Playwright E2E |

---

## Externally Gated / Out-of-Free-Tier Scope

| Feature | State | Blocker |
| --- | --- | --- |
| Live Google OAuth button sign-in | `BLOCKED` | Needs `GOOGLE_CLIENT_ID` env var set on Render (backend & UI wired cleanly) |
| Automated server-side SMS invite delivery | `BLOCKED` | Needs Twilio/SMS provider credentials (honest `sms:` / Web Share / WhatsApp / copyable link live) |
| Real RBI/NPCI/UPI/card payment checkout & paid subscriptions | `BLOCKED` | Requires merchant KYC + Razorpay/Stripe production credentials |
| Managed >4-person SFU group video server (LiveKit / mediasoup) | `BLOCKED` | Requires dedicated paid SFU host/account (mesh ≤4 is live) |
| Server-side antivirus malware scanning | `BLOCKED` | Requires external ClamAV/cloud scanner service |
| Managed OpenTelemetry APM collector | `BLOCKED` | Requires external OTLP collector endpoint (structured Pino logs are live) |
