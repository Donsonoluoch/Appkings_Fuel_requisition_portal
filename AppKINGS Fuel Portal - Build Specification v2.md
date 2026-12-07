# AppKINGS Solutions: Fuel Requisition & Weekly Tally Portal

Build specification v2 · Prototype first, login last, hardening included

## 0. How to read this spec

- **Priority tags:** MUST = required for the phase to be accepted. SHOULD = expected unless there is a stated reason. COULD = optional.
- **Modes:** the app runs in `APP_MODE=prototype` (dummy data, 'Viewing as' switcher, reset control) or `APP_MODE=production` (none of those exist; real login, real database). Anything marked PROTOTYPE ONLY must be removed or hard-disabled in production.
- **Credentials:** the real `PFN ASL - PXXX` credentials have not been shared. No real ID or secret may appear in code, seed data, tests, logs or documentation.
- **Open decisions** are listed in Section 13 with a recommended default. Where a decision is still open, build to the default and keep it easy to change.

## 1. Purpose and scope

Replace the legacy Google Form with a portal where staff request fuel, and give the Finance Manager a weekly tally and processing workspace.

**In scope:** staff request form, My Requests, Finance dashboard (weekly totals, per-staff tally, status board, carry-over list, CSV export), role-based access, audit trail, login (final functional phase), hardening.

**Out of scope for this version:** cost or KES totals, payment or fuel-card integration, vehicle telematics, importing old Google Form responses (planned as a later phase).

The Google Form is retired. The portal has no live connection to it, and nothing submitted in either place reaches the other.

## 2. Brand and visual system

The hex values below were estimated from a low-resolution logo image. Treat them as design tokens and verify them against the original logo file or brand guide before production.

| Token | Value | Use |
| --- | --- | --- |
| charcoal-900 | #1E2023 | header, navigation, text on light surfaces |
| charcoal-700 | #26292D | secondary dark surfaces |
| surface | #F9F8F6 | page background |
| card | #FFFFFF | cards and tables |
| terracotta | #C8522E | brand mark, accents, large icons |
| terracotta-strong | #B5441F | buttons, links, active tab (white text about 5.5:1) |
| mustard | #E6B81E | Requested badge fill |
| cerulean | #2B90D9 | Processed badge fill |
| olive | #8BB82D | Stored badge fill |

Rules:

- **MUST:** do not set normal-size white text on #C8522E (about 4.4:1, just under the 4.5:1 AA minimum). Use terracotta-strong for buttons and links.
- **MUST:** mustard, olive and cerulean are too light for text or thin lines on white (roughly 1.9:1, 2.3:1 and 3.5:1). Use them only as badge fills with charcoal-900 text (all above 4.5:1) or as decoration.
- **MUST:** never show status by colour alone. Every badge carries its text label ('Requested', 'Processed', 'Stored') and an icon.
- **MUST:** visible keyboard focus, touch targets of at least 44 px, and a layout that works at 360 px width, because staff will use phones.
- **SHOULD:** dark-mode variants of the same tokens.
- **Brand mark:** use the supplied logo asset (terracotta crown with diamond jewel, bold charcoal 'AppKINGS', four-segment bar in mustard, terracotta, olive and cerulean, tracked uppercase 'SOLUTIONS', italic tagline 'Viable enterprise solutions'). Do not redraw it.

## 3. Roles and permissions

| Capability | Staff | Finance Manager | Administrator |
| --- | --- | --- | --- |
| Submit own request | yes | yes | no |
| View own requests | yes | yes | no |
| View all requests | no | yes | read-only |
| Advance status | no | yes, never on own requests | no |
| Export CSV | no | yes | no |
| Manage staff register and reset credentials | no | no | yes |
| View audit log | no | yes | yes |

- **MUST:** separation of duties. A request raised by a Finance Manager is advanced by a different user who holds the Finance Manager role (a deputy), see D6.
- **MUST:** every permission is enforced by one function, `can(actor, action, resource)`, at the data layer from Phase 1. Hiding a button is never the control.

## 4. Domain rules

### 4.1 Status lifecycle

`Requested` → `Processed` → `Stored`

- **Requested:** set automatically when staff submit.
- **Processed:** Finance has approved the request and the fuel is released or paid for.
- **Stored:** the record is filed or archived after payment.
- **MUST:** one-click forward movement only. The data layer rejects skipped or backward transitions, whatever the UI does.
- **MUST:** each transition carries the expected current status and a version number. A stale request is rejected with 'This request was changed by someone else. Refresh.' so two people cannot advance the same record at once.
- **MUST:** Stored records are read-only.
- **SHOULD (D2):** a correction path where a Finance Manager can revert one step with a mandatory reason, written to the audit trail. Without this decision there are no backward moves at all.
- **COULD (D3):** staff may cancel their own request while it is still Requested.

### 4.2 Weeks, time and references

- A tally week runs **Monday 00:00 to Sunday 23:59:59, Africa/Nairobi (EAT, UTC+3)**. Store timestamps in UTC and compute week boundaries in EAT.
- A request belongs to the week in which it was submitted.
- **MUST:** a carry-over panel on the Finance dashboard lists requests from earlier weeks that are still Requested or Processed, so nothing disappears when the week changes.
- Each request gets a unique, server-generated reference (for example `FR-20260105-014`).

### 4.3 Units and validation (enforced on the server as well as in the form)

- **Distance (km):** number greater than 0, at most 2 decimals, upper limit 2,000 (configurable).
- **Litres (L):** number greater than 0, at most 2 decimals, upper limit 500 (configurable).
- **From and To:** optional text, trimmed, at most 80 characters, always rendered as plain text.
- **L/km outlier flag:** default band 0.06 to 0.20 L/km (configurable). Outliers are flagged for finance review and never block submission.
- **SHOULD:** warn when the same staff member submits the same route within 24 hours.
- Totals are litres, km, request counts and L/km only. No cost fields anywhere.

## 5. Staff views

| Field | Required | Rule |
| --- | --- | --- |
| Staff | yes | locked to the signed-in staff member; selectable only in prototype mode |
| From | no | text, up to 80 characters |
| To | no | text, up to 80 characters |
| Expected distance in kilometers | yes | number greater than 0 |
| Fuel requested in litres | yes | number greater than 0 |

- **MUST:** an empty or invalid distance or litres field shows 'This is a required question' directly under that field.
- **MUST:** timestamp, status, reference and staff identity are set by the system. The client never supplies them.
- **MUST:** the submit button is disabled while sending (no double submissions), and success shows the reference.
- **My Requests:** the staff member's own requests, newest first, each with its status badge. Include an empty state and paging after 50 records.

## 6. Finance Manager views

- **Week picker:** Previous Week, Next Week and This Week, with the Monday to Sunday range shown.
- **Weekly totals:** total litres, total km, number of requests and overall L/km.
- **Per-staff table:** requests, km, litres, L/km, status counts and an outlier marker for each staff member with activity, plus a Totals footer. L/km must handle zero km without error.
- **Status board:** three columns (Requested, Processed, Stored) for the selected week, with 'Mark Processed' and 'Mark Stored' buttons.
- **Carry-over panel:** see 4.2.
- **CSV export:** the selected week, with columns Ref, Date (EAT), Staff, From, To, Distance km, Litres, Status.
  - **MUST:** neutralise spreadsheet formulas. Any cell starting with `=`, `+`, `-` or `@` is prefixed with a single quote, and every field is quoted and escaped.
  - **MUST:** each export is written to the audit log.

## 7. Architecture

- **Store (repository) module:** every read and write goes through it (list, create, advance, export, staff register). Screens never touch storage directly, so swapping in a real database changes only this module.
- **AuthProvider interface:** `currentActor()` returns `{id, name, role}` or nothing. The prototype provider is the 'Viewing as' switcher. The production provider is the real login. Swapping providers changes no screen.
- **Policy layer:** `can()` from Section 3, called by the Store on every operation.
- **Audit trail:** an append-only record of `{requestId, actorId, action, fromStatus, toStatus, time}` written by the Store.
- **Hosting (D4):** several hardening controls in Section 10 need a server (session cookies, rate limiting, database permissions, response headers). A browser-only page cannot enforce them, so a browser-only deployment is a prototype or internal demo only.

## 8. Build phases and exit checks

1. **Data layer and dummy data.** Store, `can()`, audit trail, seed data and reset all work. Input validation and output encoding start here.
2. **Core views.** Staff form, My Requests, Finance dashboard, status board, tally, carry-over, CSV export. Exit: acceptance tests A1 to A9 pass.
3. **Role switching (prototype).** 'Viewing as' switcher through the AuthProvider interface. Exit: each role sees only its screens, and forbidden actions are rejected by `can()`, not just hidden.
4. **Login (last functional step).** Section 9. Exit: A10 passes.
5. **Hardening and go-live gate.** Section 10 checklist complete, prototype-only items removed, A11 passes.

## 9. Login (Phase 4)

- **ID format:** `PFN ASL - PXXX` with three digits, for example `PFN ASL - P001`. Input is case-insensitive and whitespace-tolerant ('pfn asl-p001'). Pattern: `^PFN\s*ASL\s*-?\s*P(\d{3})$` (case-insensitive). The stored canonical form is `PFN ASL - P001`.
- **Second credential (D5):** an ID is an identifier, not a secret, so anyone who knows it can type it. Pair it with a per-user PIN or passphrase, or a one-time code sent to a registered phone or email. Finance Manager and Administrator accounts SHOULD use a stronger second factor.
- **Issuing credentials:** the Administrator issues them out-of-band. First login forces a change. Resets go through the Administrator with an identity check. A credential never appears in code, the repository, logs, screenshots, tickets or chat.
- **Storage:** hash secrets with Argon2id (or bcrypt with cost 12 or higher) and a unique salt. Compare in constant time.
- **Failure handling:** use one generic message ('ID or credential not recognised') for both an unknown ID and a wrong secret, with similar response time. Lock an ID for 15 minutes after 5 failed attempts, slow repeated attempts per IP, and notify the Administrator of repeated lockouts.
- **Sessions:** server-side sessions in a cookie that is HttpOnly, Secure and SameSite=Strict. Rotate the session on login. Idle timeout 20 minutes, absolute limit 12 hours. Logout destroys the session. Never keep tokens in localStorage. Send a CSRF token with every state-changing request.
- **Binding:** the session decides which requests a staff member can see and submit. Staff ID and name are never taken from form fields.

## 10. Hardening checklist (Phase 5)

Items marked 'from Phase 1' are built early, not left to the end.

**Access control**

- Deny by default. Check permissions on the server for every call, from Phase 1.
- Staff can fetch only their own records, so changing an ID in a request returns nothing.
- Finance actions are not reachable by staff, even by calling the endpoint directly.

**Input and output (from Phase 1)**

- Validate type, range and length on the server. Reject unknown fields and oversized requests.
- Encode all output. Write user text as plain text, never as HTML.
- Neutralise CSV formulas (Section 6).

**Transport and browser**

- HTTPS only, TLS 1.2 or higher, HSTS.
- Content-Security-Policy with no inline script and an allow-list of sources; `X-Content-Type-Options: nosniff`; `frame-ancestors 'none'`; `Referrer-Policy: no-referrer`; a minimal Permissions-Policy.
- CORS allow-list. Subresource integrity and pinned versions for any script loaded from a CDN.

**Data**

- Least-privilege database account. Encryption at rest. Encrypted backups with a tested restore.
- Append-only audit table. A defined retention period (D8). No secrets in client code.

**Secrets and configuration**

- Keep secrets in the environment or a secret manager, with separate development, staging and production setups.
- Production start-up refuses to run if `APP_MODE=prototype` or if any demo record exists (A11).

**Abuse and availability**

- Rate limits on login (Section 9), submit (for example 10 per minute per user) and export.
- An idempotency key on submit. Paging on every list. Error pages that never show stack traces.

**Logging and monitoring**

- Log logins, failures, status changes, exports and role or credential changes, with actor, time and request reference.
- Never log secrets or full request bodies. Alert on repeated failures and on bulk exports.

**Dependencies**

- Pin versions, keep the package list minimal, and run a dependency audit before each release.

**Privacy**

- Names, staff IDs and travel routes are personal data. Give access on a need-to-know basis, set a retention period, and confirm obligations under the Kenya Data Protection Act, 2019 with legal counsel.

**Verification before go-live**

- Review against OWASP ASVS (Level 1 as a minimum, Level 2 for login and finance functions) and the OWASP Top 10.
- Negative tests: staff calling finance actions, skipping a status, replaying a stale version, typing HTML or a formula into From or To.
- SHOULD: an independent penetration test.

**Remove or disable in production (PROTOTYPE ONLY)**

- The 'Viewing as' switcher, the Reset Demo Data control, all seeded records and any hard-coded IDs.

## 11. Dummy data rules (Phase 1)

- About 25 to 30 requests spread across last week, this week and optionally next week, using Monday to Sunday boundaries in EAT. In the current week, none dated after today.
- Realistic routes, with km and litres giving roughly 8 to 11 km per litre, and a mix of all three statuses.
- Include two or three L/km outliers and at least one carry-over request, so those features can be tested.
- Staff names from the old form, Bernard Onyango through Shadrack Ngetich.
- Use a clearly fake ID namespace such as `DEMO-001` to `DEMO-011`, which can never match the production pattern. Do not use `P001` to `P011`, in case real IDs overlap later.
- A Reset Demo Data control (PROTOTYPE ONLY).

## 12. Acceptance tests

| # | Test |
| --- | --- |
| A1 | A request at Sunday 23:59 EAT is in that week; one at Monday 00:00 EAT is in the next. |
| A2 | 'This is a required question' appears under distance and litres when empty, zero or negative. |
| A3 | A status cannot skip a stage or move backward, through the UI or a direct call. |
| A4 | A transition with a stale version is rejected. |
| A5 | A staff member cannot see others' requests or call finance actions. |
| A6 | A Finance Manager cannot advance their own request. |
| A7 | A formula such as `=1+1` typed into From does not execute when the CSV is opened in a spreadsheet. |
| A8 | HTML typed into From or To is displayed as text. |
| A9 | The Totals footer equals the sum of the rows, and zero km does not break L/km. |
| A10 | The 6th failed login attempt is locked, the error text is identical for an unknown ID and a wrong secret, and a session expires after the idle timeout. |
| A11 | Starting in production mode fails if demo data or the prototype switcher is present. |

## 13. Decisions needed

| # | Decision | Recommended default |
| --- | --- | --- |
| D1 | Staff roster and IDs | An Administrator staff register backed by the database, not hard-coded |
| D2 | Backward correction | One step back by a Finance Manager, with a reason, logged |
| D3 | Staff cancel while Requested | Yes |
| D4 | Hosting and authentication backend | A server with a database and its own session handling |
| D5 | Second credential | PIN or one-time code, stronger for Finance Manager and Administrator |
| D6 | Who advances a Finance Manager's own requests | A deputy with the Finance Manager role |
| D7 | Optional vehicle registration field (not on the old form) | Yes |
| D8 | Retention period for records and audit log | Set by Finance and legal counsel |
| D9 | L/km band and optional weekly litre cap per staff | Default band above, cap optional |
| D10 | Importing historical Google Form CSV | Later phase |
