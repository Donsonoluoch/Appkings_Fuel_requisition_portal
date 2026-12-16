# AppKINGS Fuel Requisition Portal — Build Specification v4

**Version:** 4 (replaces all prior versions)
**Date:** 2026-12-14
**Based on:** Steering prompt "three-actor workflow, least privilege, audit trail"

---

## 0. Decisions Already Made (from steering prompt)

| ID | Decision |
|----|----------|
| D-A | Admin manages staff register & resets credentials (Section 3 limits) |
| D-B | Exactly **one** Admin |
| D-C | Admin records **both** reference (voucher/receipt) **and** amount released when processing |
| D-D | Admin processes own requests & FM's requests — compensating controls in Section 5 |
| D-E | Weekly tally shows **requested AND released litres side by side** |
| D-F | Decline = note on request (not a status). Statuses stay: Requested → Processed → Stored |
| D-G | Portal includes **consumption report**: fuel received vs distance, any period |
| D-H | End-to-end test suite + single `npm run verify` command |

---

## 1. Actors & Roles

| Role (enum) | Who | Purpose |
|-------------|-----|---------|
| `STAFF` | Employees | Request fuel, track own requests |
| `ADMIN` | Requisition Admin | **Processes** requests, manages STAFF accounts (strict limits) |
| `FINANCE_MANAGER` | Finance Manager | **Stores** processed requisitions; owns weekly tally, CSV export, audit oversight, consumption report |

- One role per person. Roles never chosen by user.
- **Exactly one active Admin** (roster seed enforces; warns of single point of failure).

---

## 2. Workflow

```
Requested → (ADMIN + ref + amount) → Processed → (FINANCE_MANAGER) → Stored
```

- Only ADMIN moves Requested → Processed (with `processingRef` + `litresReleased`).
- Only FINANCE_MANAGER moves Processed → Stored.
- No skipping, no reversing.
- Processed request appears in FM's queue immediately (handoff).
- FM cannot edit reference or amount.
- Stored = read-only.

---

## 3. Admin Account Limits (D-A)

| Admin MAY | Admin MAY NOT |
|-----------|---------------|
| Create/deactivate STAFF accounts | Create/promote/demote ADMIN or FM |
| Reset STAFF credentials | Reset FM's or own credential |
| Edit STAFF display name | Change ANY role, ever |
| Issue one-time temp credential (shown once) | See/read back/choose any credential |

- Role changes & Admin/FM credential resets → **host-run break-glass script only** (writes audit).
- Every account action visible to FM (`STAFF_CREATED`, `STAFF_DEACTIVATED`, `CREDENTIAL_RESET`).
- In-app notice to FM on every `CREDENTIAL_RESET`.

---

## 4. Permissions (Deny by Default)

| Action | Staff | Admin | Finance Manager |
|--------|-------|-------|-----------------|
| Submit own request | ✅ | ✅ | ✅ |
| View own requests | ✅ | ✅ | ✅ |
| Withdraw own while Requested | ✅ | ✅ | ✅ |
| View Requested of others | ❌ | ✅ | ❌ (own only) |
| Mark Processed (ref + amount) | ❌ | ✅ | ❌ |
| Decline (note required) | ❌ | ✅ (not own) | ❌ |
| View Processed of others | ❌ | ✅ (read-only) | ✅ |
| Mark Stored | ❌ | ❌ | ✅ |
| View Stored of others | ❌ | ❌ | ✅ |
| Weekly tally dashboard | ❌ | Requested+Processed counts only | ✅ (all statuses) |
| Export CSV | ❌ | ❌ | ✅ |
| Consumption report (all people) | ❌ | ❌ (DEFAULT-Q15) | ✅ |
| My consumption (own only) | ✅ | ✅ | ✅ |
| Create/deactivate/rename STAFF | ❌ | ✅ | ❌ |
| Reset STAFF credentials | ❌ | ✅ | ❌ |
| Change roles; reset Admin/FM creds | ❌ | ❌ (break-glass) | ❌ (break-glass) |
| View audit log | ❌ | Own actions only (DEFAULT-Q8) | ✅ (all) |

---

## 5. Self-Raised Requests: Compensating Controls (D-D)

| Raised by | Processed by | Stored by | Independent Step |
|-----------|--------------|-----------|------------------|
| Admin | Admin (self) | FM | Storing |
| FM | Admin | FM (self) | Processing |
| Staff | Admin | FM | Both |

**Controls (must apply):**
1. System (not client) sets `selfProcessed` / `selfStored` — cannot be sent from client.
2. Self-processed excluded from bulk actions.
3. `litresReleased` on self-processed ≤ `litresRequested`. **Any variance flagged.**
4. FM must tick explicit acknowledgement ("I have reviewed this self-processed request") before storing self-processed. Recorded in audit.
5. When FM stores own request → acknowledgement required, marked `selfStored`.
6. Self-raised appear in **Self-raised panel** on FM dashboard + CSV column.
7. Admin may **not decline** own request. May **withdraw** it.

---

## 6. Declining as a Note, Not a Status (D-F)

- Add to `FuelRequest`: `closedKind` (`DECLINED`/`WITHDRAWN`, nullable), `closedAt`, `closedById`, `closeNote` (3–300 chars, required for DECLINED). All write-once.
- Closed request **excluded** from weekly requested-litre totals & carry-over. Shown in own "Declined or withdrawn" count. Visible in CSV & history.
- Can close only while status = Requested. Closed cannot be processed. Retry = new request.
- `DECLINED` requires ADMIN + actor ≠ owner. `WITHDRAWN` requires actor = owner.
- Staff sees decline note on their request.

---

## 7. Three-Layer Enforcement

1. **UI:** Hide what role cannot do (convenience only).
2. **Application:** One table-driven `can(actor, action, resource)` in `src/lib/policy.ts` called by Store on every op. Actor from session, never request body. Dedicated methods (`markProcessed`, `markStored`, `declineRequest`, `withdrawRequest`, `createStaff`, `resetStaffCredential`) — not generic update.
3. **Database:** Trigger rejects unless actor role matches. At transaction start: `set_config('app.actor_id', $1, true), set_config('app.actor_role', $2, true)`. Trigger must:
   - Reject Requested→Processed unless ADMIN + `processingRef` + `litresReleased` present
   - Reject Processed→Stored unless FM
   - Allow own-request advance **only** in two Section 5 cases; set `selfProcessed`/`selfStored` itself; enforce release cap & acknowledgement
   - Reject any change to `processingRef`, `litresReleased`, `processedById` once Processed (write-once)
   - Reject `Staff.role` write by ADMIN; reject creation of non-STAFF by ADMIN
   - Reject processing closed request; enforce Section 6 closing rules
   - Reject writes missing the two settings — **except** migration/owner role (roster seed, break-glass). Never exempt app role.
   - Keep existing: positive limits, no skip/backward, Stored read-only, `AuditEvent` append-only, runtime role no DELETE/DDL.

**Field-level limits:**
- Processing may set ONLY: `status`, `processedAt`, `processedById`, `processingRef`, `litresReleased`, `selfProcessed`, `releaseVariance`, `version`
- Storing may set ONLY: `status`, `storedAt`, `storedById`, `selfStored`, `selfReviewAck`, `version`
- Closing may set ONLY: `closedKind`, `closedAt`, `closedById`, `closeNote`

---

## 8. Processing Record (D-C)

- `processingRef`: required text, trimmed, 3–40 chars, **unique** across all requests.
- `litresReleased`: required, >0, ≤2 decimals, never above `maxLitres` (500).
- Variance flag: if `litresReleased` differs from `litresRequested` by > configurable % (DEFAULT-Q11: 10%), set `releaseVariance`, show marker to FM. Never blocks — **except** self-processed (Section 5 control 3).
- Audit event for processing records reference + amount released.

---

## 9. Weekly Tally (D-E)

**Per-staff columns:** Requests, Km, **Litres requested**, **Litres released**, Difference, **L/km**.

- Closed requests excluded from all figures; shown as own count.
- Litres released & difference count only Processed + Stored.
- **L/km** = litres released ÷ km of **same** requests (Processed + Stored only). Unprocessed never distort it. Basis stated in header/footnote (DEFAULT-Q12).
- Weekly totals & Totals row follow same rules. Zero km handled without error.
- CSV export includes: requested litres, released litres, reference, status, `selfProcessed`, `selfStored`, closed kind.

---

## 9b. Consumption Report (D-G)

**Purpose:** Fuel received vs distance, any period.

**Basis (defaults):**
- Fuel counted = `litresReleased` on **Processed + Stored**. Requested & closed excluded.
- Period by `processedAt` (fuel release) in EAT. Differs from weekly tally (submission time). Basis stated in header (DEFAULT-Q14).
- Periods: week (Mon–Sun), calendar month, custom (≤366 days). Prev/next controls. Default = current month.
- Km = staff-entered **expected distance** (not odometer). Footnote: "Efficiency uses expected distance" (DEFAULT-Q16).
- Per-person columns: person, requests, km, litres requested, litres released, difference, avg L/request, largest release, L/km (km/L toggle, DEFAULT-Q17), share of total L, change vs previous period, flags (outside L/km band, variance count, self-processed count).
- **Fleet row:** totals + median L/km. Each person's L/km vs median as plain %. No ranking/shaming. Sortable by any column.
- Drill-down: requests in period (ref, date, route, km, requested, released, L/km, status, processing ref, flags) + weekly trend.
- Outliers panel: people & requests outside configured L/km band.
- Access: FM sees all. Each person sees own under "My consumption". Admin NO access (DEFAULT-Q15).
- Export: CSV of screen, formula-neutralised, audited (`EXPORT_CSV` with report type + period). Opening report & drill-down write `REPORT_VIEWED`.

**Implementation:**
- Server-side aggregates (`groupBy`), never sum raw rows in browser. Decimal arithmetic. Zero km safe.
- Indexes on `processedAt` and `(staffId, processedAt)`.
- `Cache-Control: no-store` on report responses (personal data).
- Design for future vehicle dimension (decision D7).

---

## 10. Schema Changes

- `Role`: add `ADMIN`
- `ClosedKind` enum: `DECLINED`, `WITHDRAWN`
- `FuelRequest`: add nullable `processedById`, `storedById` (FK to Staff, own relation, `onDelete: Restrict`); `processingRef` (VarChar(40), unique, nullable until processed); `litresReleased` (Decimal(7,2), nullable until processed); `releaseVariance`, `selfProcessed`, `selfStored`, `selfReviewAck` (Boolean, default false); `closedKind`, `closedAt`, `closedById`, `closeNote`
- `AuditAction`: add `REQUEST_PROCESSED`, `REQUEST_STORED`, `REQUEST_DECLINED`, `REQUEST_WITHDRAWN`, `AUTHZ_DENIED`, `ROLE_CHANGED`, `AUDIT_VIEWED`, `REPORT_VIEWED`, `LOGIN_SUCCESS`, `LOGIN_FAILED`, `LOGOUT`, `ACCOUNT_ACTIVATED`, `ACTIVATION_FAILED`, `ACCOUNT_LOCKED`, `PASSWORD_CHANGED`, `CREDENTIAL_ISSUED`, `SESSION_EXPIRED`
- `AuditEvent`: add `actorRole` (role at that moment), `outcome` (`ALLOWED`/`DENIED`/`FAILED`), `correlationId` (UUID), `selfAction` (Boolean), `prevHash`, `hash` (tamper evidence), `fuelRequestId` (FK to FuelRequest)
- `Credential` model: `staffId` (PK), `passwordHash`, `passwordChangedAt`, `activationHash`, `activationIssuedAt`, `activationExpiresAt`, `activationFailedAttempts`, `activationLockedUntil`, `failedAttempts`, `lockedUntil`, `lastLoginAt`, `previousLoginAt`, `resetNoticeAt`, `updatedAt`
- `Session` model: `id` (SHA-256 of session token), `staffId`, `csrfHash`, `createdAt`, `lastSeenAt`, `idleExpiresAt`, `absoluteExpiresAt`, `revokedAt`
- `AuthThrottle` model: `key`, `count`, `windowStart`
- Indexes: `@@index([processedAt])`, `@@index([staffId, processedAt])` on `FuelRequest`; `@@index([actorId, timestamp])`, `@@index([requestId, timestamp])`, `@@index([correlationId])` on `AuditEvent`
- Migration for role-aware triggers + grants for new tables/columns

---

## 11. Audit Trail, UI, Roster, Tests

### Audit Trail
- Log every state change: actor, actor role, action, request ref, from/to status, outcome, time (UTC, shown EAT), correlation ID, processing ref + amount. Mark `selfAction` on Section 5 cases, show prominently.
- Log denied attempts (`AUTHZ_DENIED`): wrong-role transitions, other's requests, Admin trying to change role/reset protected.
- Log sensitive reads: CSV exports, audit-log views, report views.
- Append-only (trigger + grants). **Tamper evidence (SHOULD):** hash of previous event; verification routine reports first broken link; FM can run it.
- History view per request: timeline of who did what when. Staff sees role+time (e.g., "Processed by Admin, 14 Jan 09:12"), not names.
- Off-db copy (SHOULD): scheduled export to storage app role cannot write. Retention: Q10.

### UI
- Prototype "Viewing as" switcher: Staff, Admin, FM.
- **Admin screen:** week's Requested queue + carry-over. "Mark Processed" form requires ref + amount. Bulk allowed (DEFAULT-Q5) but each needs own ref+amount; self-processed excluded. "Decline" requires note. Separate **Staff accounts** screen for Admin's permitted actions.
- **FM screen:** Processed queue (ref, amount, variance/self-processed markers), "Mark Stored" (ack where required), weekly tally, carry-over, **Self-raised panel**, CSV export, **Account activity** panel, Consumption report.
- **Staff screen:** My Requests with status, role+time line, decline note.
- **Login/Activation:** Payroll number (ASL-PF001 format normalization), password, CSRF protection, session management, throttle limits.

### Roster & Seeding
- Roster CSV has `role` column. Seed requires exactly 1 active Admin + ≥1 active FM. Warns single Admin = point of failure. Creates staff only, never credentials. Real roster stays out of git.
- Demo data: `DEMO-ADM`, `DEMO-FM`, eleven `DEMO-00x` staff, including 1 self-processed, 1 declined, 1 withdrawn.

### Acceptance Tests to Add (20)
1. Admin cannot mark Stored; FM cannot mark Processed; Staff neither. UI + Store.
2. Bypass test: DB trigger rejects wrong-role transition without app check.
3. Staff never advances own. Admin processes own & FM's → `selfProcessed` set by system.
4. Self-processed not bulk-processed; cannot exceed requested litres.
5. FM cannot store self-processed/own without ack. Both recorded.
6. Request cannot go Requested→Stored directly.
7. Processing without ref/amount rejected. Reused ref rejected. Ref+amount immutable after processing.
8. Admin cannot create/change ADMIN/FM, change roles, reset protected creds. Rejected at DB + `AUTHZ_DENIED`.
9. Credential reset shows secret once, forces change at first login, appears in FM account activity.
10. Declined stays Requested in status list but excluded from totals/carry-over, cannot be processed, shows note. Admin cannot decline own.
11. Weekly tally: requested & released correct; L/km uses Processed+Stored only; zero km safe.
12. Every allowed/denied attempt → audit event with actor, role, outcome, correlation ID.
13. `AuditEvent` rows immutable even by runtime role. Hash chain passes clean, detects first break after owner alteration.
14. Staff cannot read others' requests or audit log.
15. Two simultaneous "Mark Processed" on one request: exactly one succeeds, other gets stale-version.
16. Consumption report figures match independent calc from fixture (litres released, km, L/km, shares, prev-period change).
17. Requested & closed excluded from consumption. Period by `processedAt` EAT, incl. Sun 23:59/Mon 00:00 boundary.
18. Per-person rows sum to fleet row; zero km safe.
19. Staff sees only own consumption. Admin denied all-people. Denial = `AUTHZ_DENIED`.
20. Consumption export formula-safe, writes `EXPORT_CSV`; opening report + drill-down write `REPORT_VIEWED`.

---

## 12. Open Questions (All Answered with Defaults)

| # | Question | Default |
|---|----------|---------|
| Q4 | Role visibility | Section 4 table |
| Q5 | Admin bulk process | Yes, ≤50, each with ref+amount; no self-processed |
| Q7 | Decline: note or status | Note only |
| Q8 | Audit log viewers | FM=all, Admin=own, Staff=none |
| Q9 | FM notify on Processed | In-app counter only |
| Q10 | Audit retention & hash chain | Finance/legal decides; hash chain YES |
| Q11 | Variance threshold | 10% |
| Q12 | L/km basis | Released L / km for Processed+Stored |
| Q13 | Temp credential delivery | Decide at login phase; in-app FM notice for now |
| Q14 | Consumption period basis | Release date (`processedAt`) in EAT |
| Q15 | Admin sees all-people consumption | No |
| Q16 | Actual odometer field | Not yet; keep footnote |
| Q17 | L/km or km/L | L/km with km/L toggle |
| Q18 | Per-person/vehicle benchmarks | No; one global band |

---

## 13. End-to-End Testing (D-H)

**Goal:** One command (`npm run verify`) proves portal works & role/audit/privacy rules hold.

### Layers & Tools
- **Unit** (Vitest): permissions table, week/period boundaries, validation, CSV neutralising, hash chain
- **API + DB Integration** (Vitest vs real Postgres on Neon `e2e` branch): transitions, role checks, triggers, grants, audit
- **Browser E2E** (Playwright): full stack, one browser context per role. Axe scan on main pages.

### Safety Rules
- Demo data only (`DEMO-` IDs, invented names). Never real data, never real connection string in test files.
- Reset script (`apps/api/scripts/e2e-reset.ts`) truncates + re-seeds fixture. Refuses unless `APP_MODE=test` + host matches `E2E_ALLOWED_HOST`. Never runs against production.
- Runner refuses unless `E2E_BASE_URL` = localhost or listed staging host.
- Fixed clock (`E2E_NOW`) honoured ONLY when `APP_MODE=test`. Production build must not contain it. Test fails if it does.
- Test creds from `.env.e2e` (gitignored). Screenshots/traces/downloads to gitignored folder.
- Stable `data-testid` selectors (see list in steering prompt).

### 21 Scenarios (tagged @phase1–@phase5)
E2E-01 through E2E-21 (see steering prompt Section 13 table).

### Traceability
Every acceptance test + hardening item → ≥1 scenario ID. Kept in `docs/test-traceability.md`.

---

## 14. Final Verification Gate

**Single command:** `npm run verify`

Runs in order, stops on failure (non-zero exit):
1. Typecheck
2. Lint
3. Unit tests
4. Integration tests
5. Full E2E suite (all phases enabled)
6. Audit hash-chain check
7. Production-safety check
8. Dependency audit

**Outputs:** `reports/final-verification.md` listing each scenario + acceptance test as PASS/FAIL/SKIPPED, with build commit & date.

**Refuses** to run against production or non-`e2e` branch.

**Also:** `npm run test:e2e:smoke` (E2E-01, 02, 03 only) for quick dev checks.

**Do not mark project complete while any scenario fails or is skipped.**