# Deploying Relay (Free Tiers)

This guide walks through deploying **allgood?** (Phase 1) to public HTTPS URLs on free tiers:

- **Database:** MongoDB Atlas M0 (512 MB free forever)
- **Cache / PubSub / Rate Limits:** Upstash Redis (free tier)
- **API & Socket.IO Server:** Render Web Service (free tier)
- **Frontend (Next.js):** Vercel (Hobby free tier)

> **Security rule:** Never commit API keys, database URLs, or JWT secrets to git, and never paste secrets into chat tools. Every secret goes **only** into the Render / Vercel dashboard.

---

## 1. MongoDB Atlas M0

1. Create a free account at [mongodb.com/atlas](https://www.mongodb.com/atlas).
2. Create a new **M0 Free** cluster (choose a region close to your Render region, e.g., Oregon / `us-west-2`).
3. Under **Database Access**, add a database user with a strong generated password and **Read and write to any database** permission.
4. Under **Network Access**, add `0.0.0.0/0` (Render free tier uses dynamic outbound IPs).
5. Click **Connect → Drivers → Node.js** and copy the connection string. Insert your password and set the database name to `/relay`, for example:
   ```text
   mongodb+srv://<user>:<password>@<cluster>.mongodb.net/relay?retryWrites=true&w=majority
   ```
   Save this temporarily for Step 3 (`MONGO_URL`).

---

## 2. Upstash Redis

1. Create a free account at [upstash.com](https://upstash.com).
2. Create a **Redis** database in a region near your Render service.
3. Open the database details and copy the **TLS** connection URL (it starts with `rediss://`, not `redis://`):
   ```text
   rediss://default:<password>@<endpoint>.upstash.io:6379
   ```
   Save this temporarily for Step 3 (`REDIS_URL`).

---

## 3. Generate JWT Secrets

Run this command **twice** locally to generate two distinct 96-character hex secrets (one for `JWT_ACCESS_SECRET`, one for `JWT_REFRESH_SECRET`):

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

---

## 4. Deploy Backend on Render (Blueprint)

1. Push this repository to GitHub (make sure `render.yaml` is at the repo root).
2. Sign in to [render.com](https://render.com) → **New → Blueprint**.
3. Connect your GitHub repository — Render reads `render.yaml` automatically (`relay-server` web service).
   - `rootDir` is intentionally `.` (the repo root) so pnpm can resolve `pnpm-lock.yaml` and the `@chat/shared` workspace package before building `apps/server`.
   - `healthCheckPath` is `/api/health`.
4. Fill in the prompted environment variables in the Render dashboard:

   | Key | Value |
   |-----|-------|
   | `MONGO_URL` | Your Atlas `mongodb+srv://.../relay?...` URL from Step 1 |
   | `REDIS_URL` | Your Upstash `rediss://...` URL from Step 2 |
   | `JWT_ACCESS_SECRET` | First random hex string from Step 3 |
   | `JWT_REFRESH_SECRET` | Second (different) random hex string from Step 3 |
   | `WEB_ORIGIN` | Temporary placeholder `http://localhost:3000` (updated in Step 6) |

   `NODE_ENV=production`, `USE_IN_MEMORY_DB=false`, `DEMO_BOT_ENABLED=true`, and `TRUST_PROXY=1` are already set by `render.yaml` (Render assigns `PORT` dynamically at runtime; local dev defaults to `4000` in `apps/server/src/config.ts`).
5. Deploy and copy your Render service URL, e.g. `https://relay-server-xxxx.onrender.com` (**no trailing slash**).
6. Verify health: open `https://relay-server-xxxx.onrender.com/api/health` and confirm `{"ok":true}`.

> **Cold starts on Render Free:** Free web services spin down after 15 minutes of inactivity and take ~50 seconds to wake up on the first request. Relay's frontend displays `"Waking up the server (free hosting, ~30–50 s)…"` while it boots. If you want zero cold starts later, upgrading the backend to **Railway (~$5/mo)** or Render Starter removes sleep with no code changes.

> **Reverse proxy rate-limit note (`TRUST_PROXY`):** Express parses `TRUST_PROXY` as a non-negative integer hop count (default `0` locally, mapped to `false`; blind `true` is rejected) and passes it to `app.set('trust proxy', ...)`. `render.yaml` sets `TRUST_PROXY=1` — once deployed, verify `req.ip` reflects the real visitor IP and confirm the exact hop count (`1` for direct Render traffic, or `2` if proxied through the Vercel `/api/*` rewrite) before tuning strict per-IP rate limits.

---

## 5. Deploy Frontend on Vercel

1. Sign in to [vercel.com](https://vercel.com) → **Add New → Project** and import the same GitHub repository.
2. Set **Root Directory** to `apps/web`.
3. Add these environment variables (both **without** a trailing slash):

   | Key | Value |
   |-----|-------|
   | `SERVER_URL` | `https://relay-server-xxxx.onrender.com` |
   | `NEXT_PUBLIC_SOCKET_URL` | `https://relay-server-xxxx.onrender.com` |

   - **Why `SERVER_URL` matters:** Next.js rewrites `/api/:path*` on your Vercel origin to `${SERVER_URL}/api/:path*`. That makes the httpOnly `rt` refresh-token cookie **first-party** (`SameSite=Lax`) on the Vercel domain, so authentication works reliably in Safari and browsers that block third-party cookies — no custom domain required.
   - Only Socket.IO connects directly to `NEXT_PUBLIC_SOCKET_URL`, authenticating with the short-lived access token in the handshake `auth` payload.
4. Click **Deploy** and copy your production Vercel URL, e.g. `https://your-relay.vercel.app` (**no trailing slash**).

---

## 6. Wire `WEB_ORIGIN` on Render & Redeploy

1. Return to Render → `relay-server` → **Environment**.
2. Update `WEB_ORIGIN` to your exact Vercel production URL (e.g., `https://your-relay.vercel.app`, **no trailing slash**).
3. Save changes and trigger **Manual Deploy** (or allow Render to redeploy automatically) so CORS and generated demo friend links point at your live Vercel URL.

---

## 7. Live Smoke-Test Checklist

Run this quick end-to-end check on your live URLs:

- [ ] Open your Vercel URL and confirm the landing page loads cleanly in light and dark mode.
- [ ] Click **Try Interactive Demo** (first request after idle may show the waking state for ~50 s).
- [ ] Confirm you land on `/chat` with the emerald Demo Banner showing **Open Friend in New Tab** and **Copy Link**.
- [ ] Click **Copy Link**, open an **Incognito / Private** window, and paste the link.
- [ ] Confirm the incognito window joins as **Demo Friend** and lands on `/chat`.
- [ ] Open the **Demo Friend** / **You (demo)** direct chat in both windows and send a message from window A.
- [ ] Confirm the message appears instantly in window B and window A's outgoing tick turns **blue (Read)**.
- [ ] Open the **Demo Team** group chat, send a message, and confirm **Echo Bot** replies automatically.
- [ ] Paste the same **Demo Friend** link into a third tab/incognito window and confirm it shows **"This demo link was already used or expired"**.

---

## 8. Continuous Deploys & Future Phases

Once linked, pushing commits to your default branch on GitHub automatically redeploys **Vercel** and **Render** (and runs GitHub Actions lint, typecheck, unit/integration tests, and Playwright E2E against real Mongo + Redis containers).

Optional environment variables for Phases 2–5 (all optional — the app boots and degrades gracefully without them):
- **Phase 2 (Cloudflare R2, 25 MB uploads):** `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_PUBLIC_URL` (optional). Without R2, Relay automatically uses HMAC-signed MongoDB blob storage (10 MB cap).
- **Phase 3–4 (TURN relay for strict NATs):** `METERED_APP_NAME`, `METERED_API_KEY` (or static `TURN_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL`). Without TURN, allgood? uses public Google STUN servers.
- **Phase 5 (Web Push notifications):** `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (`mailto:you@example.com`). Generate keys via `npx web-push generate-vapid-keys`.
