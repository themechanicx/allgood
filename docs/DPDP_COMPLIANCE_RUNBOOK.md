# India DPDP Rules 2025 — Founder Compliance Runbook

> **Educational & Operational Summary — Not Legal Advice.**
> Reviewed against the DPDP Rules 2025 phased schedule (Nov 2025 initial provisions, Nov 2026 Rule 4 Consent Manager, May 2027 remaining 15 rules). **Note on penalties:** *the provision for imposing a penalty of up to Rs 250 crore is not in force yet* under the reviewed commencement schedule.

---

## Complete 23-Rule Mapping

| Rule | Topic | Commencement | Status in Relay | Notes / Action |
|---|---|---|---|---|
| 1 | Short title & commencement | Nov 2025 | Documented | Phased dates reflected in `/privacy` & this runbook |
| 2 | Definitions | Nov 2025 | Documented | Aligned across UI notice, consent ledger & privacy policy |
| 3 | Notice to the user | May 2027 | **Implemented** | Itemized Data Notice + explicit unchecked consent on `/signup` (`dpdp-2025-v1`) |
| 4 | Consent Manager | Nov 2026 | **Process ready** | Not a cookie banner; process external registered CM requests via Grievance Desk |
| 5 | Govt. benefits & services | May 2027 | N/A | allgood? does not deliver government subsidies/benefits |
| 6 | Reasonable security safeguards | May 2027 | **Implemented** | RBAC/IDOR checks, CSP/HSTS/SRI, SSRF pinning, bcrypt/PBKDF2, AuditLog, backups; sign vendor DPAs before launch |
| 7 | Personal data breach notice | May 2027 | **Implemented + SOP** | Live `DPDP_BREACH_NOTICE` banner in `ChatShell`, `/api/status`, `/api/dpdp/policy`; see 72h SOP below |
| 8 | Retention & erasure | May 2027 | **Implemented + SOP** | `AuditLog` retained 365 days via TTL (Rule 6(1)(e) & 8(3)); `lastActiveAt` indexed for 3y/48h inactivity SOP |
| 9 | Contact information | May 2027 | **Implemented** | Configurable Privacy & Grievance Officer shown on `/privacy`, `/api/dpdp/policy`, & Settings |
| 10 | Children's personal data | May 2027 | **Implemented (18+ gate)** | Self-signup requires 18+ confirmation until verifiable parental consent is integrated |
| 11 | Disability & lawful guardians | May 2027 | **Documented** | Clarified Family Scam Shield Guardian is not a Rule 11 verified legal guardian |
| 12 | Exemptions for children's data | May 2027 | N/A | Do not assume exemptions apply without counsel review |
| 13 | Significant Data Fiduciary (SDF) | May 2027 | N/A (monitor) | Re-assess if notified by Central Govt (triggers DPO, DPIA, independent audits) |
| 14 | User rights & grievances | May 2027 | **Implemented** | `GET/PATCH /api/dpdp/consent`, `PUT /api/dpdp/nominee`, `POST/GET /api/dpdp/requests`, Export, Delete |
| 15 | Personal data outside India | May 2027 | **Disclosed** | Subprocessor table published on `/privacy` & `/api/dpdp/policy`; monitor Govt notifications |
| 16 | Research, archiving & statistics | May 2027 | N/A | allgood? does not operate exempt research datasets |
| 17 | Appointment of Board members | Nov 2025 | Govt/Board | Internal Data Protection Board rule |
| 18 | Board salaries & conditions | Nov 2025 | Govt/Board | Internal Data Protection Board rule |
| 19 | Board meetings & procedure | Nov 2025 | Govt/Board | Applies only if a case reaches the Board |
| 20 | Board as a digital office | Nov 2025 | Govt/Board | Online Board proceedings |
| 21 | Board officers & employees | Nov 2025 | Govt/Board | Internal Data Protection Board rule |
| 22 | Appeal | May 2027 | **SOP below** | Process for appealing Board orders to the Appellate Tribunal |
| 23 | Govt call for information | May 2027 | **SOP below** | Procedure for verifying & answering valid Central Govt demands |

---

## Required Environment Variables (Before Commercial Launch)

**Render (`relay-server`):**
- `PRIVACY_CONTACT_NAME` — Legal name / officer title (e.g., `Mohid — Relay Grievance Officer`)
- `PRIVACY_CONTACT_EMAIL` — Real monitored inbox (replaces placeholder `privacy@allgood-app.example`)
- `DPDP_BREACH_NOTICE` — Leave blank normally; set to incident summary to instantly trigger emergency banners across Web, Desktop, Android, and `/api/status`

**Vercel (`relay`):**
- `NEXT_PUBLIC_PRIVACY_CONTACT_NAME` — Matches Render contact name
- `NEXT_PUBLIC_PRIVACY_CONTACT_EMAIL` — Matches Render contact email

---

## Rule 7 — Personal Data Breach Response SOP (72-Hour Timeline)
1. **T + 0h (Contain & Assess):** Rotate affected secrets (`JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, API keys, DB credentials), preserve `AuditLog` snapshots, and determine affected data categories and user count.
2. **Without Delay (User Notification):** Set `DPDP_BREACH_NOTICE` on Render (displays immediately on `/api/status`, `/privacy`, and inside `ChatShell`), and email/notify affected users with plain-language steps they should take.
3. **Within 72 Hours (Data Protection Board Update):** Submit the detailed incident update to the Data Protection Board of India (nature, extent, timing, root cause, mitigation, and user remediation), requesting an allowed extension in writing if investigation is ongoing.

## Rule 8 — 3-Year Inactivity & 48-Hour Pre-Erasure Procedure
- `User.lastActiveAt` is updated on signup, login, and token refresh and indexed in MongoDB.
- Before erasing any inactive account (>3 years since `lastActiveAt`), send a **48-hour warning notice** to the registered email/phone; if no login occurs, execute the standard account erasure flow while keeping 365-day `AuditLog` records.
- Do **not** purge `AuditLog` immediately on account deletion: MongoDB's TTL index on `expiresAt` automatically removes records exactly **365 days** after creation (Rules 6(1)(e) & 8(3)).

## Rule 15 — Vendor DPA Checklist (Sign Before Commercial Launch)
Review data processing agreements (DPAs) and India/global data transfer terms with:
- Vercel, Render, MongoDB Atlas, Redis Cloud/Upstash, Cloudflare (R2), Google (OAuth, FCM, Gemini), MyMemory, Tenor.

## Rules 22 & 23 — Regulatory Orders & Appeals
- **Rule 23 (Government Call for Information):** Verify legal authority in writing via legal counsel before disclosing any non-E2EE records; log the request reference and minimize disclosed fields strictly to what is legally ordered. (Secret Chats are client-side E2EE and unreadable to the server.)
- **Rule 22 (Appeal):** Preserve Board order, evidence bundle, and `AuditLog` exports; consult Indian privacy counsel immediately for Appellate Tribunal filing deadlines.
