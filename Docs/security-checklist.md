# Security Checklist — Fuel Requisition Portal v4

**Version:** 4 (three-actor workflow)
**Date:** 2026-12-08
**Reference:** Steering prompt Section 7 (three-layer enforcement), Section 13 (E2E tests), Section 14 (verify gate)

---

## ✅ Authentication & Session (Phase 4)

- [ ] **ID Normalisation**: `pfn asl-p001` → `PFN ASL - P001` (case-insensitive, flexible spacing)
- [ ] **Identical Error**: Unknown ID and wrong secret return same generic message
- [ ] **Lockout**: 5 failed attempts → account locked, `lockedUntil` set
- [ ] **Idle Expiry**: Session expires after configurable idle timeout
- [ ] **Absolute Expiry**: Session expires after configurable absolute timeout
- [ ] **Logout Invalidates**: Server-side session revocation (`revokedAt`)
- [ ] **Temp Credential Forces Change**: `mustChange=true` on first login
- [ ] **Argon2id**: Password hashing with Argon2id (never bcrypt/scrypt/PBKDF2)
- [ ] **Session Token Hashing**: Store SHA-256(token), never raw token
- [ ] **Secure Cookies**: HttpOnly, Secure, SameSite=Strict
- [ ] **CSRF Protection**: Double-submit cookie or header-based token

---

## ✅ Authorization (Three-Layer Enforcement)

### Layer 1: UI (Convenience Only)
- [ ] Buttons/links hidden for unauthorized roles
- [ ] "Viewing as" switcher only in prototype mode

### Layer 2: Application (`can()` function)
- [ ] Single table-driven `can(actor, action, resource)` in `src/lib/policy.ts`
- [ ] Called by Store on **every** operation
- [ ] Actor from session, never request body
- [ ] Dedicated methods (`markProcessed`, `markStored`, `declineRequest`, etc.) — no generic update
- [ ] Deny by default
- [ ] All 20 permission matrix entries enforced (Section 4)

### Layer 3: Database (Triggers + Grants)
- [ ] Transaction sets `app.actor_id` + `app.actor_role` via `set_config()`
- [ ] Trigger rejects Requested→Processed unless ADMIN + `processingRef` + `litresReleased`
- [ ] Trigger rejects Processed→Stored unless FM
- [ ] Trigger allows own-request advance ONLY in Section 5 cases; sets `selfProcessed`/`selfStored`; enforces release cap + ack
- [ ] Trigger rejects changes to `processingRef`, `litresReleased`, `processedById` once Processed (write-once)
- [ ] Trigger rejects `Staff.role` write by ADMIN; rejects non-STAFF creation by ADMIN
- [ ] Trigger rejects processing closed request; enforces Section 6 closing rules
- [ ] Trigger rejects writes missing `app.actor_id`/`app.actor_role` — except migration/owner role
- [ ] Stored = read-only (no UPDATE/DELETE)
- [ ] `AuditEvent` = append-only (no UPDATE/DELETE)
- [ ] Runtime DB role: **no DROP, no DELETE, no DDL**

---

## ✅ Data Integrity & Validation

- [ ] `processingRef`: 3–40 chars, trimmed, **unique** across all requests
- [ ] `litresReleased`: >0, ≤`maxLitres`, max 2 decimals
- [ ] Variance flag at >10% (configurable) — blocks self-processed only
- [ ] `closeNote`: 3–300 chars for DECLINED
- [ ] Distance: >0, ≤2000 km, max 2 decimals
- [ ] Litres requested: >0, ≤500 L, max 2 decimals
- [ ] Location fields: ≤80 chars, sanitized
- [ ] Optimistic locking: `version` checked on every transition
- [ ] Decimal arithmetic for all calculations (no float rounding)

---

## ✅ Audit Trail

- [ ] Every state change logged: actor, actorRole, action, requestRef, fromStatus, toStatus, outcome, timestamp (UTC), correlationId, processingRef, litresReleased
- [ ] `selfAction` flag on Section 5 cases (prominently shown)
- [ ] Denied attempts → `AUTHZ_DENIED` with actor, role, action, reason
- [ ] Sensitive reads logged: CSV export (`EXPORT_CSV`), audit view (`AUDIT_VIEWED`), report view (`REPORT_VIEWED`)
- [ ] Append-only enforced by trigger + grants
- [ ] **Tamper Evidence (SHOULD)**: `prevHash` + `hash` chain (SHA-256)
- [ ] Verification routine: reports first broken link; FM can run it
- [ ] History view per request: timeline with role+time (Staff sees role, not names)
- [ ] Off-db copy (SHOULD): scheduled export to storage app role cannot write

---

## ✅ Privacy & Data Minimization

- [ ] No real staff names, IDs, routes, credentials in source, seeds, tests, docs, screenshots, logs, prompts, published pages
- [ ] Real data enters ONLY via local `roster-tools/` → Neon DB
- [ ] Never ask user to paste real data into chat
- [ ] `private/` and `.env*` in `.gitignore`
- [ ] Production branch never seeded with demo data; dev branch never receives real data
- [ ] Browser never receives full roster
- [ ] Staff sees only own record
- [ ] Admin sees only Requested + Processed (read-only)
- [ ] FM sees only what Section 4 allows
- [ ] API responses never include roster, all-people report, or audit log for Staff/Admin

---

## ✅ Network & Transport Security

- [ ] TLS 1.2+ enforced (Neon requires SSL)
- [ ] CSP header: restrictive, no `unsafe-inline`/`unsafe-eval`
- [ ] `X-Content-Type-Options: nosniff`
- [ ] `X-Frame-Options: DENY` or `frame-ancestors 'none'`
- [ ] `Referrer-Policy: strict-origin-when-cross-origin`
- [ ] CORS allow-list (explicit origins only)
- [ ] Rate limiting: 429 on auth endpoints, API endpoints
- [ ] HSTS in production

---

## ✅ Input Sanitization & XSS Prevention

- [ ] All user inputs sanitized server-side
- [ ] HTML/script in From, To, decline note displayed as text (E2E-12)
- [ ] CSV formula neutralisation: prefix `' if starts with `=`, `+`, `-`, `@`
- [ ] Output encoding in React (auto-escaped by default)

---

## ✅ Secrets Management

- [ ] Database credentials: Neon pooled (app) + direct (migrate) — separate roles
- [ ] Runtime role: `app_runtime` with minimal grants
- [ ] Owner role: only for migrations, break-glass, roster seed
- [ ] `.env*`, `private/` never committed
- [ ] Test credentials from `.env.e2e` (gitignored)
- [ ] Production secrets in host secret manager, not repo

---

## ✅ Production Safety (E2E-18)

- [ ] API refuses to start in production with demo data (`DEMO-` prefix check)
- [ ] Production web bundle: no "Viewing as" switcher, no `DEMO-` data
- [ ] `APP_MODE=production` required for prod start
- [ ] `assertProductionSafe()` runs at startup

---

## ✅ Least Privilege (E2E-19)

- [ ] App DB role cannot DROP tables
- [ ] App DB role cannot DELETE requests
- [ ] App DB role cannot UPDATE/DELETE `AuditEvent`
- [ ] App DB role cannot GRANT/REVOKE
- [ ] Migration runs as owner role only

---

## ✅ Dependency & Supply Chain

- [ ] `npm audit --audit-level=high` passes in `npm run verify`
- [ ] Pinned dependencies (no `^`/`~` in production lockfile)
- [ ] No known vulnerabilities in production dependencies
- [ ] `package-lock.json` committed

---

## ✅ Testing Security Coverage

| E2E Scenario | Security Aspect |
|--------------|-----------------|
| E2E-03 | All cross-role authorization denials |
| E2E-04 | DB trigger enforcement without app check |
| E2E-05 | Self-raised compensating controls |
| E2E-06 | Decline note enforcement |
| E2E-07 | Write-once field immutability |
| E2E-08 | Optimistic locking / race condition |
| E2E-12 | XSS prevention |
| E2E-13 | Privacy: no cross-user data access |
| E2E-14 | Audit completeness + tamper evidence |
| E2E-15 | Admin account limits |
| E2E-16 | Auth hardening |
| E2E-17 | Security headers, cookies, CORS, rate limits |
| E2E-18 | Production safety |
| E2E-19 | Least privilege DB roles |
| E2E-20 | Privacy: no roster/audit leakage |

---

## ✅ Verification Gate (`npm run verify`)

- [ ] Typecheck passes
- [ ] Lint passes (zero warnings)
- [ ] Unit tests pass
- [ ] Integration tests pass (Neon `e2e` branch)
- [ ] Full E2E suite passes (all 21 scenarios)
- [ ] Audit hash-chain check passes
- [ ] Production-safety check passes
- [ ] Dependency audit passes
- [ ] Outputs `reports/final-verification.md` with PASS/FAIL/SKIPPED per scenario + acceptance test
- [ ] Refuses to run against production or non-`e2e` branch

---

## ✅ Residual Risk (Section 9 — Accepted with Mitigations)

| Risk | Likelihood | Impact | Mitigation | Acceptance |
|------|------------|--------|------------|------------|
| **Session fixation** (no rotation on login) | Low | Medium | Short idle timeout (20 min), absolute cap (12 h), max 3 concurrent sessions | ✅ Accepted |
| **CSRF via subdomain** | Low | Medium | `SameSite=Strict`, `__Host-` prefix, Origin header check | ✅ Accepted |
| **Argon2id timing side-channel** | Low | Low | Dummy verify for unknown accounts; constant-time compare for hashes | ✅ Accepted |
| **Activation code shoulder-surfing** | Low | Medium | 12-char Crockford (~60 bits), single-use, 7-day bulk / 48-h reissue expiry | ✅ Accepted |
| **Throttle bypass via IP rotation** | Medium | Low | Per-account lockout (5 failures), per-activation throttle (5/15 min) | ✅ Accepted |
| **Audit chain tampering by DB owner** | Very Low | High | Off-db copy (post-launch), hash-chain verification routine, FM review | ✅ Accepted |
| **Break-glass abuse** | Very Low | Critical | Two-person auth (2 ADMIN/FM), 48-h expiry, dual audit log, reason required | ✅ Accepted |
| **Prototype switcher in production** | Very Low | Critical | `APP_MODE=production` gate, `assertProductionSafe()` at startup, bundle check | ✅ Accepted |
| **Self-processed variance manipulation** | Low | Medium | 10% cap enforced by DB trigger, `selfProcessed` flag prominent in UI/audit | ✅ Accepted |
| **CSV injection** | Low | Low | Formula neutralisation (`'` prefix) on all exports | ✅ Accepted |
| **Staff enumeration via error messages** | Low | Low | Identical generic error for unknown ID / wrong secret | ✅ Accepted |
| **Session token in URL/logs** | Very Low | Medium | HttpOnly cookie, never in localStorage, never in request body | ✅ Accepted |
| **Replay of activation code** | Very Low | Medium | Single-use, SHA-256 stored, deleted on use, dummy verify on missing | ✅ Accepted |
| **Password spray across accounts** | Medium | Low | Per-IP throttle (30/15 min), per-account lockout (5/15 min), identical errors | ✅ Accepted |

---

## 🔴 Open Security Items (Post-Launch)

- [ ] **Off-db audit copy**: Scheduled export to immutable storage (retention per Finance/Legal)
- [ ] **Break-glass procedure**: Documented, tested, owner-run script for Admin/FM credential reset
- [ ] **Penetration test**: Annual third-party review
- [ ] **Incident response**: Runbook for audit tampering detection
- [ ] **Key rotation**: Argon2id parameters, session signing keys
- [ ] **Backup restore test**: Quarterly pg_dump restore verification

---

## 📋 Sign-Off

| Role | Name | Date | Signature |
|------|------|------|-----------|
| Developer | | | |
| Security Review | | | |
| Finance Manager | | | |
| Release Manager | | | |

---

*This checklist is part of the `npm run verify` gate. All items must be ✅ before release.*