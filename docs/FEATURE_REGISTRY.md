# allgood? — Complete Messaging Platform Feature Registry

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
| allgood? Rooms (zero-signup expiring rooms + passcode), Whisper (burn-after-read), Silent Send | `VERIFIED` | Server-side Whisper redaction + 5s burn sweep |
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

## Power & Background-Call Upgrade Pack

| Feature | State | Notes |
| --- | --- | --- |
| Always-on high-priority Web Push call alerts (`urgency: 'high'`, 60s ring timeout, viewer-aware caller name) | `VERIFIED` | Sends high-priority push even if Socket.IO presence looks online; missed-call tag replacement & VAPID key-rotation resync (`push.service.ts`, `call.service.ts`, `push.ts`) |
| Service Worker Decline (`POST /api/calls/:callId/reject-push` HMAC token) & Answer (`?incomingCall=...&autoAnswer=1`) | `VERIFIED` | Unauthenticated short-lived HMAC `timingSafeEqual` endpoint for SW Decline; skips duplicate OS banner when Relay tab is focused (`sw.js`, `call.routes.ts`, `power-features.test.ts`) |
| Delete Chat (`DELETE /api/conversations/:id`), Clear Chat (`POST .../clear`), Unsend for everyone & Delete for me (`DELETE .../for-me`) | `VERIFIED` | Direct deletes hide+clear for actor only (auto-unhide on new message); group deletes leave group (`conversation.service.ts`, `message.service.ts`, E2E #11) |
| Custom Chat Folders (`PUT /api/users/me/folders`), Pin Chat, Swipe/Menu Archive & collapsible `Archived (N)` drawer | `VERIFIED` | `PATCH /api/conversations/:id/meta`, pinned-first sorting, swipe-left archive (`ConversationList.tsx`, E2E #11) |
| Local Chat Lock (PBKDF2-SHA256 PIN + WebAuthn biometrics) | `VERIFIED` | Gates `useMessages`, delivered/read receipts until unlocked; clears on sign-out (`chatLock.ts`, `ChatLockGate.tsx`, `chatLock.test.ts`, E2E #11) |
| Collaborative Checklists, View-Once Photo/Video (`410 ALREADY_VIEWED`, forward blocked) & Message Reminders | `VERIFIED` | Atomic `findOneAndUpdate` checklists, single-open view-once w/ Esc/backdrop close, 15s reminder sweep + high-priority push + Saved tab (`ChecklistCard.tsx`, `reminder.model.ts`, `power-features.test.ts`, E2E #11) |
| SSRF-safe DNS-pinned Link Previews (`/api/link-preview`) | `VERIFIED` | Blocks private/IPv4/IPv6/NAT64/CGNAT/loopback hosts, DNS-pinned `http`/`https` `lookup` prevents rebinding TOCTOU, Redis cache, 200 KB cap (`linkPreview.routes.ts`, `LinkPreviewCard.tsx`, `power-features.test.ts`) |
| 8 Offline Chat Wallpapers, Voice-to-Text Dictation (`SpeechRecognition`) & On-Device Zero-Key AI Bar | `VERIFIED` | CSS wallpapers (light/dark), `resultIndex` dictation, extractive summary/action items/English+Hinglish smart replies/draft polish/Chrome AI check (`localAi.ts`, `ChatAiBar.tsx`, `localAi.test.ts`, E2E #11) |
| Nearby Drop (Sound-Wave FSK, Offline P2P DataChannel w/ QR & Web NFC Tag tab) | `VERIFIED` | Pure Web Audio FSK codec (`acousticModem.test.ts`), zero-STUN/TURN LAN WebRTC (`offlineP2p.ts`, strict offer/answer validation + copy-paste hint), honest NFC tag-only note noting Motorola Edge 60 Fusion India omits NFC (`NearbyDropDialog.tsx`, E2E #11) |
| Typed `GOOGLE_CLIENT_ID` config passthrough for Google Sign-In | `VERIFIED` | Wired in `config.ts` & `bootstrap.ts`; live button remains honestly gated (`503 GOOGLE_AUTH_NOT_CONFIGURED`) until free OAuth Web Client ID is set on Render |
| WhatsApp-style Video, Audio & Incoming Call UI Redesign | `IMPLEMENTED` | Full-bleed video + portrait corner self-PiP + translucent top bar + floating dark pill dock (`More`, `Camera`, `Flip`, `Mute`, `End`), atmospheric audio call screen w/ E2EE label & speaker toggle, responsive incoming call screen (`CallOverlay.tsx`, `IncomingCallModal.tsx`) |
| Android Back Camera Fix & 1-Tap Flip Camera | `IMPLEMENTED` | Stops active camera track before opening alternate camera (Camera2 HAL fix), `facingMode: 'user' <-> 'environment'` state, rollback on failure, un-mirrored rear preview (`webrtc.ts`, `useCallStore.ts`) |
| Always-On Closed-App Push for Calls & Messages + Diagnostics | `IMPLEMENTED` | Always sends high-priority push even during Socket.IO disconnect window; `sw.js` `skipWaiting`/`clients.claim` + exact-chat duplicate suppression; `GET /api/push/status`, `POST /api/push/test` & Settings **Test alert** button |
| Installed PWA / WebAPK Auto-Update & Cloud Keep-Alive | `VERIFIED` | `/web-version` build check, `no-cache` `/sw.js` headers, `updateViaCache: 'none'`, call-safe `PwaUpdateWatcher`, and `.github/workflows/keep-alive.yml` (`*/10` cloud ping to Render) |
| Original Signature Relay Sounds (Call Ringtone & Notification Chime) | `IMPLEMENTED` | Synthesized 44.1 kHz PCM WAV tones (`scripts/generate-sounds.mjs`): warm D-major nostalgic ringtone + crisp G5→C6 bubble chime; iOS-safe singleton unlocker + Settings preview buttons (`ringtone.ts`, `useRealtime.ts`) |
| System Share Sheet ("Share to Relay") | `IMPLEMENTED` | Web Share Target (`manifest.ts`, `sw.js` POST cache, `/share-target` fallback, `ShareTargetDialog.tsx`) + Android `ACTION_SEND`/`ACTION_SEND_MULTIPLE` receiver for links, photos, videos & PDFs |
| Full Bug Audit Hardening (Screen Sharing, `(workspace)` Layout, HTTP Range 206, E2EE, Static Mini Apps & 20+ Fixes) | `IMPLEMENTED` | Screen sharing in audio/video/pre-connect calls + mobile error detection; persistent `(workspace)` layout preserving active calls; HTTP `206` Range media streaming; static sandboxed Mini Apps; E2EE concurrency/edit/forward guards; ICE restart + 15s disconnect grace; backup `5mb` restore; `/room/[code]` auth hydration; public community join; Story viewer tap/inline fixes; acoustic modem timing fix |
| Native Android APK (`apps/android`) & Backend FCM HTTP v1 Push Engine | `IMPLEMENTED` | Kotlin APK (`com.relay.messenger`) with `IncomingCallActivity` lock-screen takeover, looping custom ringtone, separate `relay_calls_v1`/`relay_messages_v1` channels, Share Sheet & `RelayNative` bridge; backend RS256 FCM v1 client (`fcm.ts`, `/api/push/fcm-token`) awaiting Firebase credentials for live closed-app wakeups |

---

## WhatsApp Parity Wave 1

| Feature | State | Notes |
| --- | --- | --- |
| Contacts-only Status/Stories privacy + Email/Phone account merge (`6614846`) | `VERIFIED` | Default `privacy: 'contacts'`, `POST /api/auth/merge-account`, `POST /api/auth/link-google`, `ProfileSettingsDialog` merge card |
| Per-chat Mute (`8h` / `1w` / `Always`), Favorites chip & Draft badges | `IMPLEMENTED` | `PATCH /api/conversations/:id/meta`, push & chime suppression while muted, `localStorage` draft badge |
| Chat-wide Disappearing Messages timer (`24h` / `7d` / `90d` / `Off`) | `IMPLEMENTED` | `PATCH /api/conversations/:id/disappearing`, auto-applies `ephemeral` expiration + countdown label |
| Global cross-chat search (`GET /api/conversations/search-all`) & Media/Docs/Links gallery | `IMPLEMENTED` | `GlobalSearchDialog.tsx`, `ChatMediaGalleryDialog.tsx` (`GET /api/conversations/:id/media`) |
| Swipe-to-reply, multi-select bulk actions (Copy/Star/Delete), Reply privately, Export chat `.txt`, Group `@mentions` & live online counter | `IMPLEMENTED` | `MessageBubble.tsx`, `ChatWorkspace.tsx`, `ChatHeader.tsx`, `Composer.tsx`, `RichText.tsx` |
| Recording audio indicator, view-once voice notes, unknown-contact safety banner | `IMPLEMENTED` | `typing` `mode: 'recording'`, `viewOnce` allowed on `'audio'` + `<audio controls>` viewer |
| Voice Status (30s), granular Status audience (`contacts_except` / `only_share_with`) & Status Mute | `IMPLEMENTED` | `CreateStoryDialog.tsx`, `StoryViewerModal.tsx`, `StoriesBar.tsx`, `POST/DELETE /api/stories/mute/:userId` |
| In-call Reactions, Raise Hand & Minimize floating call pill | `IMPLEMENTED` | `call:collab` `reaction`/`hand` events + `CallOverlay.tsx` + `useCallStore.ts` |
| Expanded Privacy controls, Privacy Checkup, Contact QR, Appearance & Clear cache | `IMPLEMENTED` | `profilePhoto`/`about`/`groupAdd`/`silenceUnknownCallers`/`relayCallsOnly`/`disableLinkPreviews`/`hideMessagePreview`, QR deep-link `?addUser=`, font size & 5 bubble themes |

---

## WhatsApp Parity Wave 2

| Feature | State | Notes |
| --- | --- | --- |
| "Message Yourself" self-chat (`POST /api/conversations/self`) & Highlights-only group alerts | `IMPLEMENTED` | 1-member direct chat, `notifyMode: 'highlights'` push + chime filtering (`bootstrap.ts`, `useRealtime.ts`) |
| Broadcast Lists (`GET/POST/DELETE /api/broadcasts`, `POST /:id/send`) | `IMPLEMENTED` | 1-to-many private DM blasts via `BroadcastListDialog.tsx` |
| Per-chat Bubble Themes, HTML Chat Export & Bulk Forward | `IMPLEMENTED` | `perChatThemes` in `preferences.ts`, `.html` export + multi-select forward in `ChatWorkspace.tsx` |
| Photo Editor (Rotate, Crop, Draw, Blur/Redact, HD toggle) | `IMPLEMENTED` | Pure `<canvas>` editor in `MediaEditorDialog.tsx` |
| Document Scanner to PDF & Circular 60s Video Notes | `IMPLEMENTED` | Zero-dep `pdfWriter.ts` (`%PDF-1.4`) + `DocumentScannerDialog.tsx` + `VideoNoteRecorderDialog.tsx` |
| Pause/Resume Voice Recording + Live Optional Transcript | `IMPLEMENTED` | `MediaRecorder.pause/resume`, parallel `SpeechRecognition`, expandable transcript toggle |
| Animated Stickers, Custom Photo-to-Sticker & Optional GIF Search | `IMPLEMENTED` | `StickerPicker.tsx` + `/api/gifs/search` (honestly returns `configured: false` unless `TENOR_API_KEY` set) |
| Call Waiting banner, Drop-in Voice Lounge, Scheduled Call Links (`.ics`), Video Filters & Noise Suppression | `IMPLEMENTED` | `IncomingCallModal.tsx`, `CallLinksDialog.tsx`, `/api/calls/links`, `call:invite` `lounge: true`, `<canvas>` filters |
| Status 2–4 Photo Collage, Web Audio Music Clips, Private `@mentions` & Reshare | `IMPLEMENTED` | `CreateStoryDialog.tsx`, `StoryViewerModal.tsx`, `story.service.ts` DM ping |
| Group Member Search, Custom Role Tags, Media Visibility & Expanded Events (`endsAt`, `+1` guests, Pin) | `IMPLEMENTED` | `GroupInfoSheet.tsx`, `PATCH /:id/members/:userId/tag`, `MessageBubble.tsx` |
| Channel Categories, Voice Note Updates & Post Forwarding | `IMPLEMENTED` | `ChannelsSidebar.tsx`, `ChannelWorkspace.tsx`, `CreateChannelDialog.tsx` |
| Two-Step 6-Digit PIN, WebAuthn Passkeys, Secret Code for Hidden Locked Chats, Storage Manager & Default E2EE Toggle | `IMPLEMENTED` | `auth.service.ts` (Redis + Node crypto SPKI verify), `user.routes.ts` `/me/storage`, `/me/two-step`, `login/page.tsx` |

*Note:* Multi-device group E2EE Sender Keys, >4-participant SFU group calling (needs paid LiveKit/mediasoup), automated SMS OTP (needs Twilio/provider), and cloud GIF search (`TENOR_API_KEY`) remain transparently gated/future.

---

## King Feature Trio (Signature Flagship Capabilities)

| Feature | State | Details |
| --- | --- | --- |
| **Zero-Leak Vault** (Thumb-Spotlight Peek, Dynamic Forensic Watermark, View Budget, Expiry, Anytime Remote Kill Switch & Capture Alerts) | `IMPLEMENTED` | `message.model.ts`, `message.service.ts` (`openVaultMedia`, `revokeVaultMedia`, `reportVaultCaptureAttempt`, storage key deletion), `message.routes.ts` `/vault/*`, `ZeroLeakVaultViewer.tsx`, `Composer.tsx`, `MessageBubble.tsx` |
| **allgood? Live Dub** (Live bilingual call captions & optional TTS voice dubbing + per-chat auto-translate & 1-tap message/transcript translate) | `IMPLEMENTED` | `ai.routes.ts` (`POST /api/ai/translate` w/ Redis cache + Gemini → LibreTranslate → zero-key MyMemory fallback), `callCollabSchema` `'caption'`, `useCallStore.ts`, `webrtc.ts`, `CallOverlay.tsx`, `ChatHeader.tsx`, `lib/translate.ts` |
| **Family Scam Shield** (Digital Arrest / OTP / Remote-Access / UPI / APK analyzer in EN + Hinglish, unknown-caller screen-share lock, call & chat banners, Family Guardian alerts) | `IMPLEMENTED` | `packages/shared/src/scamShield.ts`, `safety.routes.ts` (`POST /api/safety/scam-alert`), `user.routes.ts` (`PATCH /api/users/me/guardian`), `safety:scam-alert` socket event, `ProfileSettingsDialog.tsx`, `CallOverlay.tsx`, `MessageBubble.tsx` |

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
