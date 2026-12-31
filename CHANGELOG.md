# Changelog

All notable changes to Relay are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.7.0] - 2026-12-29

### Added
- **Production readiness controls (`103-things` checklist)**:
  - Deep readiness probe `GET /api/health/ready` (alias `GET /api/status`) verifying live MongoDB and Redis ping latency, feature flags, and uptime.
  - `X-Request-Id` request correlation header echoed across Express responses and structured Pino logs.
  - Resilience utilities (`CircuitBreaker`, `retryWithBackoff`, and runtime kill switches via `KILL_SWITCH_AI`, `KILL_SWITCH_UPLOADS`, `KILL_SWITCH_CALLS`, `KILL_SWITCH_SIGNUPS`, `MAINTENANCE_MODE`).
  - Per-user daily AI character spend caps (`AI_DAILY_CHAR_BUDGET`, `429 AI_BUDGET_EXCEEDED`) and `<user_text>` prompt-injection delimiters across `/api/ai/*`.
  - Self-service GDPR-style account deletion (`DELETE /api/users/me`) with password re-authentication (non-OAuth), `DELETE` confirmation, owned-record cleanup, peer reference scrubbing, and Danger Zone UI in Settings → Security.
  - Web app error boundaries (`error.tsx`, `global-error.tsx`), custom `not-found.tsx`, live `/status` dashboard, `/privacy`, `/terms`, `robots.ts`, `sitemap.ts`, OpenGraph/Twitter metadata, and extra security headers (`X-Content-Type-Options`, `Referrer-Policy`).
  - Operations documentation (`docs/DISASTER_RECOVERY.md`, `docs/PRODUCTION_CHECKLIST_103.md`) and zero-dependency load test CLI (`scripts/load-test.mjs`).

## [1.6.0] - 2026-12-29

### Security
- Fixed private-group Call Link IDOR and upgraded invite code entropy to 96-bit `base64url`.
- Enforced ObjectId and membership validation on Business label assignments.
- Stripped private peer fields (`privacy`, `chatFolders`, `guardianUserId`, `hasTwoStepPin`, `passkeyCount`) via `sanitizePeerUser()`.
- Isolated demo/guest device keys, rejected malformed JWT `sub` claims, removed raw `x-forwarded-for` trust in token issuance, and capped Socket.IO `maxHttpBufferSize` to 128 KB.
- Upgraded Redis rate limiting to `userOrIp` scoping with standard `X-RateLimit-*` headers and a 300 req/min global API baseline.

## [1.5.0] - 2026-12-28

### Added
- **Zero-Leak Vault**: Thumb-Spotlight Peek canvas, dynamic forensic watermark, view budgets, expiry timers, capture alerts with auto-lock, and anytime remote kill switch.
- **allgood? Live Dub**: 15-language bilingual call captions + TTS voice dubbing over `RTCDataChannel`/Socket.IO with Redis-cached translation.
- **Family Scam Shield**: EN + Hinglish Digital Arrest/OTP/UPI/phishing analyzer, unknown-caller screen-share block, and Family Guardian alerts.

## [1.4.0] - 2026-12-28

### Added
- Complete WhatsApp Parity Waves 1 & 2 (44 features): swipe-to-reply, per-chat mute, mentions, multi-select, disappearing messages, draft badges, cross-chat search, chat export, media gallery tabs, reply privately, view-once audio, in-call reactions, raise hand, floating call pill, voice status, granular status privacy, mute status, online counters, silence unknown callers, IP protection, scam banners, broadcasts, video notes, transcripts, document scanning, and channel privacy.
- Refreshed README screenshots and updated `docs/FEATURE_REGISTRY.md`.

## [1.3.0] - 2026-12-28

### Added
- Contacts-only Status/Stories privacy defaults.
- Unified Email/Google and Phone account merging (`POST /api/auth/merge-account`, `POST /api/auth/link-google`).

## [1.2.0] - 2026-12-28

### Added
- Native Android TWA/WebView wrapper APK (`app-debug.apk`) with lock-screen incoming-call activity, foreground ringing service, dedicated call/message audio channels, Share Sheet target, and GitHub Actions APK CI.
- Firebase Cloud Messaging (FCM v1) backend push engine.

## [1.1.0] - 2026-12-27

### Added
- Communities, topic channels, broadcast lists, bots API, sandboxed Mini Apps, Business catalog & appointments, cloud backups, two-step PIN, and WebAuthn passkeys.

## [1.0.0] - 2026-12-26

### Added
- Initial Relay monorepo release: Next.js web app, Express + Socket.IO backend, MongoDB + Redis persistence, WebRTC audio/video calling, E2EE Secret Chats, stories, and interactive demo mode.
