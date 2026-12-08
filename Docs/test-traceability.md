# Test Traceability Matrix

**Purpose:** Maps every acceptance test (Section 11) and hardening checklist item to at least one E2E scenario ID (Section 13).

**Generated:** 2026-12-08
**Spec Version:** v4 (three-actor workflow)

---

## Acceptance Tests → E2E Scenarios

| # | Acceptance Test (Section 11) | E2E Scenario(s) | Notes |
|---|------------------------------|-----------------|-------|
| 1 | Admin cannot mark Stored; FM cannot mark Processed; Staff can do neither. Tested via UI and direct Store calls. | E2E-03, E2E-04 | Covers both UI and API layers |
| 2 | Bypass test: with app check removed, DB trigger still rejects wrong-role transition. | E2E-04 | Integration layer, DB trigger verification |
| 3 | Staff can never advance own request. Admin can process own & FM's, marks `selfProcessed`. | E2E-03, E2E-05 | Self-raised flow |
| 4 | Self-processed request cannot be bulk-processed; cannot exceed requested litres. | E2E-05 | Bulk exclusion + release cap |
| 5 | FM cannot store self-processed or own request without acknowledgement; both recorded. | E2E-05 | `selfReviewAck` enforcement |
| 6 | Request cannot go Requested → Stored directly. | E2E-04, E2E-03 | Transition guard |
| 7 | Processing without ref/amount rejected. Reused ref rejected. Ref & amount immutable after processing. | E2E-07 | Write-once fields |
| 8 | Admin cannot create/change ADMIN or FM account, change roles, or reset protected credentials. Each attempt → `AUTHZ_DENIED`. | E2E-15 | Admin limits + audit |
| 9 | Credential reset shows secret once, forces change at first login, appears in FM's account activity. | E2E-16 | Phase 4 login |
| 10 | Declined request stays Requested in status list but excluded from totals/carry-over, cannot be processed, shows note. Admin cannot decline own. | E2E-06 | Decline-as-note |
| 11 | Weekly tally: requested & released columns correct; L/km uses only Processed+Stored; zero km safe. | E2E-10, E2E-09 | Golden numbers + boundaries |
| 12 | Every allowed/denied attempt produces audit event with actor, role, outcome, correlation ID. | E2E-14, E2E-03 | Audit completeness |
| 13 | `AuditEvent` rows cannot be updated/deleted even by runtime role. Hash chain passes on clean log, detects first break after owner-role alteration. | E2E-14 | Tamper evidence |
| 14 | Staff cannot read other people's requests or audit log. | E2E-13, E2E-03 | Privacy enforcement |
| 15 | Two simultaneous "Mark Processed" on one request: exactly one succeeds, other gets stale-version message. | E2E-08 | Optimistic locking |
| 16 | Consumption report figures match independent calculation from fixture (litres released, km, L/km, shares, previous-period change). | E2E-10 | Golden numbers |
| 17 | Requested & closed requests do not appear in consumption report. Period by `processedAt` in EAT, including Sunday 23:59 / Monday 00:00 boundary. | E2E-17 | Period boundaries |
| 18 | Per-person rows add up to fleet row; zero km does not break any figure. | E2E-10, E2E-18 | Aggregation integrity |
| 19 | Staff sees only own consumption. Admin denied all-people report. Denial recorded as `AUTHZ_DENIED`. | E2E-19, E2E-03 | Role-based report access |
| 20 | Consumption export formula-safe, writes `EXPORT_CSV`; opening report & drill-down write `REPORT_VIEWED`. | E2E-11, E2E-14 | Export audit trail |

---

## Hardening Checklist → E2E Scenarios

| # | Hardening Item | E2E Scenario(s) | Notes |
|---|----------------|-----------------|-------|
| H1 | TypeScript strict mode, no `any` in production code | Typecheck step in `npm run verify` | Build gate |
| H2 | ESLint passes with zero warnings | Lint step in `npm run verify` | Build gate |
| H3 | Unit tests cover: permissions table, week/period boundaries, validation, CSV neutralising, hash chain | `npm run test:unit` | Unit layer |
| H4 | Integration tests cover: transitions, role checks, DB triggers, grants, audit | `npm run test:integration` | Neon `e2e` branch |
| H5 | Browser E2E covers full stack (web + API + Neon `e2e`), one context per role | `npm run test:e2e` | Playwright |
| H6 | Accessibility scan (axe) on main pages: staff form, queues, dashboard | E2E-21 | A11y |
| H7 | Phone-width layout (360px) works | E2E-21 | Responsive |
| H8 | Keyboard navigation works on all interactive elements | E2E-21 | A11y |
| H9 | Security headers: CSP, nosniff, frame-ancestors, referrer-policy | E2E-17 | API layer |
| H10 | Cookie flags: HttpOnly, Secure, SameSite=Strict | E2E-16, E2E-17 | Auth |
| H11 | CORS allow-list configured | E2E-17 | API |
| H12 | Rate limits return 429 | E2E-17 | API |
| H13 | Production build refuses to start with demo data | E2E-18 | Build gate |
| H14 | Production web bundle has no "Viewing as" switcher, no `DEMO-` data | E2E-18 | Build gate |
| H15 | App DB role cannot DROP, DELETE requests, UPDATE/DELETE audit rows | E2E-19 | Least privilege |
| H16 | Staff & Admin never receive roster, all-people report, audit log in API responses | E2E-20 | Privacy |
| H17 | Fixed clock (`E2E_NOW`) only honoured when `APP_MODE=test`; production build lacks it | E2E-09, Build gate | Test isolation |
| H18 | Reset script refuses unless `APP_MODE=test` and host matches `E2E_ALLOWED_HOST` | Test infra | Safety |
| H19 | Test credentials from `.env.e2e` (gitignored) | Test infra | Safety |
| H20 | Screenshots/traces/downloads to gitignored folder | Test infra | Safety |
| H21 | Stable `data-testid` selectors used throughout | All UI tests | Maintainability |
| H22 | Dependency audit (`npm audit --audit-level=high`) passes | `npm run verify` | Supply chain |

---

## E2E Scenarios → Acceptance Tests (Reverse Index)

| E2E Scenario | Primary Acceptance Tests Covered |
|--------------|----------------------------------|
| E2E-01 | 1, 6, 11, 12 |
| E2E-02 | 11 (validation) |
| E2E-03 | 1, 3, 8, 12, 14, 19 |
| E2E-04 | 2, 6, 13 (DB layer) |
| E2E-05 | 3, 4, 5 |
| E2E-06 | 10 |
| E2E-07 | 7 |
| E2E-08 | 15 |
| E2E-09 | 11, 17 |
| E2E-10 | 11, 16, 18 |
| E2E-11 | 20 |
| E2E-12 | (XSS - implied by validation) |
| E2E-13 | 14 |
| E2E-14 | 12, 13, 20 |
| E2E-15 | 8 |
| E2E-16 | 9 |
| E2E-17 | H9, H10, H11, H12 |
| E2E-18 | H13, H14 |
| E2E-19 | H15 |
| E2E-20 | H16 |
| E2E-21 | H6, H7, H8 |

---

## Coverage Summary

- **All 20 acceptance tests** → mapped to ≥1 scenario ✅
- **All 22 hardening items** → mapped to ≥1 scenario or build gate ✅
- **All 21 E2E scenarios** → have traceability ✅

---

## Maintenance

Update this file when:
- Adding new acceptance tests
- Adding new E2E scenarios
- Changing hardening checklist
- Running `npm run verify` and finding gaps

Run traceability check: `npm run check:traceability` (to be implemented)