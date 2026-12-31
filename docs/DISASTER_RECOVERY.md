# Disaster Recovery, Rollback & Incident Runbook

## 1. Architecture & Critical Endpoints
- **Frontend (Vercel):** `https://relay-two-woad.vercel.app` (project `prj_yHOSxwDar8lZMePSAoeRpa9dIUdo`)
- **Backend (Render):** `https://relay-server-dq37.onrender.com` (service `relay-server`)
- **Public Readiness Probe:** `GET https://relay-server-dq37.onrender.com/api/health/ready` (also aliased at `/api/status`)
- **Web Status Page:** `https://relay-two-woad.vercel.app/status`

## 2. Emergency Kill Switches (Zero-Deploy Mitigation)
Set any of the following environment variables on Render to immediately pause a degraded or abused subsystem without redeploying code. All disabled routes return HTTP `503 FEATURE_DISABLED` with `Retry-After: 60`.

| Environment Variable | Effect |
| --- | --- |
| `KILL_SWITCH_AI=true` | Disables `/api/ai/*` (summarize, translate, assist). |
| `KILL_SWITCH_UPLOADS=true` | Disables `/api/uploads/*` binary/presigned uploads. |
| `KILL_SWITCH_CALLS=true` | Disables `/api/calls/*` call creation and signaling APIs. |
| `KILL_SWITCH_SIGNUPS=true` | Disables `POST /api/auth/register` new account creation. |
| `MAINTENANCE_MODE=true` | Pauses all kill-switch-guarded subsystems and marks `/api/health/ready` as `503 degraded`. |

For runaway AI spend, lower `AI_DAILY_CHAR_BUDGET` (default `50,000` chars/user/day for generate, `150,000` for translate).

## 3. One-Click Rollbacks
### Frontend (Vercel)
1. Open Vercel Dashboard → **allgood?** → **Deployments**.
2. Locate the last known `READY` production deployment.
3. Click **⋯ → Promote to Production** (instant edge rollback, zero rebuild).

### Backend (Render)
1. Open Render Dashboard → **relay-server** → **Events**.
2. Find the last healthy deploy commit SHA.
3. Click **Rollback to this deploy**, or revert on `main` via `git revert <bad-sha> && git push origin main`.

## 4. Database Backup & Restore Drill (MongoDB Atlas)
- **Automated backups:** Enable continuous cloud backups / scheduled daily snapshots inside MongoDB Atlas (M10+ for continuous PITR; M0/M2 use scheduled `mongodump` to encrypted object storage).
- **Quarterly restore drill:**
  1. Export a snapshot or run `mongodump --uri="$MONGO_URI" --archive=relay-$(date +%F).gz --gzip`.
  2. Restore into an isolated staging database: `mongorestore --uri="$STAGING_MONGO_URI" --archive=relay-YYYY-MM-DD.gz --gzip --nsFrom="relay.*" --nsTo="relay_drill.*"`.
  3. Verify document counts for `users`, `conversations`, `messages`, and `stories`, plus index integrity (`db.messages.getIndexes()`).
  4. Record restore duration (RTO target: < 30 min) and snapshot age (RPO target: < 24 h).
- **User-level backups:** Users can also self-export/restore JSON backups from **Settings → Storage & Backup** (`/api/users/me/backup/export` and `/api/users/me/backup/restore`).

## 5. Secret Rotation Procedure
Rotate secrets immediately if leakage is suspected:
1. **`JWT_ACCESS_SECRET` & `JWT_REFRESH_SECRET`:** Generate two fresh 64-byte random hex strings (`openssl rand -hex 64`), update in Render environment settings, and redeploy (forces re-authentication of all active sessions).
2. **`REDIS_URL` / `MONGO_URI`:** Create a new database credential with least privilege, update Render env vars, redeploy, verify `GET /api/health/ready` returns `200`, then revoke the old credential.
3. **`GEMINI_API_KEY` / `TENOR_API_KEY` / `FIREBASE_SERVICE_ACCOUNT_JSON`:** Issue replacement keys in the respective console, update Render env vars, redeploy, and delete the old key.
4. **Never commit `.env*`, `google-services.json`, or service-account JSON files** to git.

## 6. Blameless Postmortem Template
```markdown
## Incident Title (YYYY-MM-DD)
- **Severity:** SEV-1 / SEV-2 / SEV-3
- **Duration:** HH:MM UTC – HH:MM UTC (total: XX min)
- **Request ID(s):** (from `X-Request-Id` header)
- **Customer Impact:** Who was affected and what degraded?
- **Detection:** How was it discovered?
- **Timeline:**
  - HH:MM — Event
- **Root Cause:** Underlying technical/process cause
- **Mitigation:** Immediate fix / rollback / kill switch used
- **Action Items:**
  - [ ] Preventive fix (Owner, Due date)
```
