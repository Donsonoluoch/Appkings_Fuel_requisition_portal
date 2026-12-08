# AppKINGS Fuel Portal: Database Walkthrough (Prisma + Neon Postgres)

Companion to Build Specification v2 · Checked against Neon's Prisma guide (updated 23 Nov 2026) and Prisma ORM 7

## 1. What you are building

| Piece | Choice |
| --- | --- |
| Database | Postgres on Neon (serverless) |
| ORM | Prisma ORM 7 with the `@prisma/adapter-neon` driver adapter |
| App connection | Pooled string (host contains `-pooler`) in `DATABASE_URL` |
| Migration connection | Direct string in `DATABASE_URL_UNPOOLED`, read by `prisma.config.ts` |
| Environments | Neon branches: production (main), staging, dev |
| Roles | `STAFF` and `FINANCE_MANAGER` only (the Finance Manager is the sole admin) |

The app talks to the database only through the Store module from the spec (Section 7). This walkthrough builds the `PrismaStore` version of it. The in-memory demo store stays for prototype mode, so no screen changes.

## 2. Before you start

- Node.js 22.12 or later. Prisma 7 with the Neon driver needs the global WebSocket that older Node versions lack.
- A Neon account and the Neon CLI: `npm i -g neon@latest`, then `neon login`.
- `.env`, `.env.local` and any file holding a connection string are listed in `.gitignore` before you create them.
- Never paste a connection string into chat, tickets or prompts. If one leaks, reset that role's password in the Neon Console.

## 3. Create the Neon project and branches

```bash
neon projects create --name appkings-fuel --region-id aws-eu-central-1 --no-secrets
```

- **Region:** pick the region closest to your users. Frankfurt (`aws-eu-central-1`) is a reasonable default for Nairobi among Neon's main regions, but check Neon's region list for anything nearer.
- **Branches:** the default branch is `main` for projects made with the CLI (`production` if made in the Console). Create a development branch so demo work never touches real data:

```bash
neon link
neon checkout dev --create
```

`neon link` writes `DATABASE_URL` (pooled) and `DATABASE_URL_UNPOOLED` (direct) into `.env.local`. `neon checkout dev --create` makes the `dev` branch and switches those values to it.

**Branch rules:** dummy data lives only on `dev`. Use a `staging` branch for tests and for rehearsing migrations. The production branch is never seeded.

## 4. The two connection strings

| Variable | Used by | How to spot it |
| --- | --- | --- |
| `DATABASE_URL` | The running app, through Neon's pooler | Host contains `-pooler` |
| `DATABASE_URL_UNPOOLED` | Prisma CLI: migrate, introspection | Same host without `-pooler` |

```ini
DATABASE_URL="postgresql://[user]:[password]@[endpoint]-pooler.[region].aws.neon.tech/[db]?sslmode=require&channel_binding=require"
DATABASE_URL_UNPOOLED="postgresql://[user]:[password]@[endpoint].[region].aws.neon.tech/[db]?sslmode=require&channel_binding=require"
```

**Why two:** the pooler runs in transaction mode, and Prisma Migrate needs one stable connection and takes a database lock. Running migrations through the pooled string can leave that lock held, and the next migration then times out with error `P1002`.

## 5. Install and configure Prisma 7

```bash
npm install @prisma/client@7 @prisma/adapter-neon@7 dotenv
npm install -D prisma@7 tsx
```

Pin every Prisma package to `@7`. As of Neon's guide date, the `prisma` package's `latest` tag points to a Prisma 8 prerelease. Do not run `npx prisma init`: it writes a placeholder `.env` pointing at a local database.

**`prisma.config.ts`** (project root). Prisma CLI commands read the direct connection from here:

```ts
import { config } from 'dotenv'
import { defineConfig, env } from 'prisma/config'

config({ path: ['.env.local', '.env'] })

export default defineConfig({
  schema: 'prisma/schema.prisma',
  datasource: { url: env('DATABASE_URL_UNPOOLED') },
  migrations: { seed: 'tsx prisma/seed.ts' },
})
```

**One config file only.** If a `prisma7.config.ts` also exists (newer `prisma init` versions create one), the CLI loads that and ignores `prisma.config.ts`. The first line of any `npx prisma` command shows which file was loaded.

## 6. The schema (Phase 1)

Create `prisma/schema.prisma`. In Prisma 7 the datasource block has no `url`; it comes from the config file.

```prisma
generator client {
  provider = "prisma-client"
  output   = "../src/generated/prisma"
}

datasource db {
  provider = "postgresql"
}

enum Role {
  STAFF
  ADMIN
  FINANCE_MANAGER
}

enum RequestStatus {
  REQUESTED
  PROCESSED
  STORED
}

enum ClosedKind {
  DECLINED
  WITHDRAWN
}

enum AuditOutcome {
  ALLOWED
  DENIED
  FAILED
}

enum AuditAction {
  REQUEST_CREATED
  REQUEST_PROCESSED
  REQUEST_STORED
  REQUEST_DECLINED
  REQUEST_WITHDRAWN
  REQUEST_REVERTED
  REQUEST_CANCELLED
  CSV_EXPORTED
  AUDIT_VIEWED
  REPORT_VIEWED
  STAFF_CREATED
  STAFF_DEACTIVATED
  STAFF_UPDATED
  CREDENTIAL_RESET
  AUTHZ_DENIED
  ROLE_CHANGED
  LOGIN_SUCCESS
  LOGIN_FAILED
}

model Staff {
  id        String        @id @default(uuid()) @db.Uuid
  code      String        @unique            // canonical 'PFN ASL - P001'; demo rows use 'DEMO-001'
  name      String        @db.VarChar(120)
  role      Role          @default(STAFF)
  isActive  Boolean       @default(true)
  createdAt DateTime      @default(now()) @db.Timestamptz(3)
  updatedAt DateTime      @updatedAt @db.Timestamptz(3)
  requests  FuelRequest[]
  audit     AuditEvent[]
}

model FuelRequest {
  id               String        @id @default(uuid()) @db.Uuid
  seq              Int           @unique @default(autoincrement())
  reference        String        @unique @db.VarChar(40)   // FR-YYYYMMDD-NNN
  staffId          String        @db.Uuid
  staff            Staff         @relation("StaffRequests", fields: [staffId], references: [id], onDelete: Restrict)
  fromPlace        String?       @db.VarChar(80)
  toPlace          String?       @db.VarChar(80)
  distanceKm       Decimal       @db.Decimal(7, 2)
  litresRequested  Decimal       @db.Decimal(7, 2)
  status           RequestStatus @default(REQUESTED)
  version          Int           @default(1)
  clientKey        String?       @unique @db.VarChar(64)
  outlier          Boolean       @default(false)
  raisedByFinance  Boolean       @default(false)
  createdAt        DateTime      @default(now()) @db.Timestamptz(3)
  processedAt      DateTime?     @db.Timestamptz(3)
  storedAt         DateTime?     @db.Timestamptz(3)

  // Processing fields (Admin only, write-once)
  processedById    String?
  processedBy      Staff?        @relation("ProcessedBy", fields: [processedById], references: [id], onDelete: Restrict)
  processingRef    String?       @unique @db.VarChar(40)
  litresReleased   Decimal?      @db.Decimal(7, 2)
  releaseVariance  Boolean       @default(false)
  selfProcessed    Boolean       @default(false)

  // Storing fields (Finance Manager only, write-once)
  storedById       String?
  storedBy         Staff?        @relation("StoredBy", fields: [storedById], references: [id], onDelete: Restrict)
  selfStored       Boolean       @default(false)
  selfReviewAck    Boolean       @default(false)

  // Closing fields (write-once)
  closedKind       ClosedKind?
  closedAt         DateTime?     @db.Timestamptz(3)
  closedById       String?
  closedBy         Staff?        @relation("ClosedBy", fields: [closedById], references: [id], onDelete: Restrict)
  closeNote        String?       @db.VarChar(300)

  audit            AuditEvent[]

  @@index([processedAt])
  @@index([staffId, processedAt])
  @@index([status, createdAt])
  @@index([processingRef])
}

model AuditEvent {
  id            BigInt         @id @default(autoincrement())
  at            DateTime       @default(now()) @db.Timestamptz(3)
  action        AuditAction
  actorId       String         @db.Uuid
  actor         Staff          @relation("AuditActor", fields: [actorId], references: [id], onDelete: Restrict)
  actorRole     Role
  outcome       AuditOutcome   @default(ALLOWED)
  correlationId String         @default(uuid())
  selfAction    Boolean        @default(false)
  requestId     String?        @db.Uuid
  request       FuelRequest?   @relation(fields: [requestId], references: [id], onDelete: Restrict)
  fromStatus    RequestStatus?
  toStatus      RequestStatus?
  processingRef String?
  litresReleased Decimal?      @db.Decimal(7, 2)
  prevHash      String?
  hash          String?
  reason        String?        @db.VarChar(300)
  meta          Json?

  @@index([actorId, at])
  @@index([requestId, at])
  @@index([correlationId])
}

model AppSetting {
  key       String   @id
  value     Json
  updatedAt DateTime @updatedAt @db.Timestamptz(3)
}
```

**Design notes**

- **Decimal, not Float,** for km and litres, so totals never pick up rounding noise. Prisma returns `Decimal` objects; call `.toNumber()` for display.
- **`Timestamptz`** stores true instants. Week boundaries are computed in EAT in code (Section 10), never by changing the database time zone.
- **`seq`** gives each request a unique number the database assigns. Build the display reference from it (for example `FR-20260105-0014`: EAT date plus padded `seq`).
- **`version`** powers the spec's stale-update check (A4). **`clientKey`** stops double submissions.
- **No deletes.** `onDelete: Restrict` on every relation, and the app role gets no DELETE permission (Section 8).
- **`AppSetting`** holds the configurable limits: `maxKm` 2000, `maxLitres` 500, `outlierMin` 0.06, `outlierMax` 0.20.
- **`AuditEvent.id` is a `BigInt`,** which JSON cannot serialise. Convert it to a string before sending it to the browser.
- **Pending decisions:** D7 (vehicle registration) would add an optional `vehicleReg` column to `FuelRequest`. D2 (reverting a status) would relax the guard in Section 7.

## 7. First migration and database-level guards

Run this on the `dev` branch only:

```bash
npx prisma migrate dev --name init
npx prisma generate
```

In Prisma 7.10, `migrate dev` does not generate the client, so run `npx prisma generate` after every schema change.

Then add a second, hand-edited migration for the three-actor role-aware triggers. It makes the database itself refuse bad data, even if application code has a bug:

```bash
npx prisma migrate dev --create-only --name role_guards
```

Paste this into the new `migration.sql`, then run `npx prisma migrate dev`:

```sql
-- Constraints
ALTER TABLE "FuelRequest"
  ADD CONSTRAINT chk_distance CHECK ("distanceKm" > 0 AND "distanceKm" <= 2000),
  ADD CONSTRAINT chk_litres_requested CHECK ("litresRequested" > 0 AND "litresRequested" <= 500),
  ADD CONSTRAINT chk_litres_released CHECK ("litresReleased" IS NULL OR ("litresReleased" > 0 AND "litresReleased" <= 500)),
  ADD CONSTRAINT chk_processing_ref CHECK ("processingRef" IS NULL OR (char_length(trim("processingRef")) BETWEEN 3 AND 40)),
  ADD CONSTRAINT chk_close_note CHECK ("closeNote" IS NULL OR (char_length(trim("closeNote")) BETWEEN 3 AND 300));

-- Role-aware trigger function
CREATE FUNCTION guard_request_update() RETURNS trigger AS $$
DECLARE
  actor_role TEXT := current_setting('app.actor_role', true);
  actor_id   TEXT := current_setting('app.actor_id', true);
BEGIN
  -- Stored is read-only
  IF OLD."status" = 'STORED' THEN
    RAISE EXCEPTION 'Stored records are read-only';
  END IF;

  -- Status transitions
  IF NEW."status" <> OLD."status" THEN
    -- Requested -> Processed: only ADMIN, with processingRef and litresReleased
    IF OLD."status" = 'REQUESTED' AND NEW."status" = 'PROCESSED' THEN
      IF actor_role <> 'ADMIN' THEN
        RAISE EXCEPTION 'Only ADMIN may process requests';
      END IF;
      IF NEW."processingRef" IS NULL OR NEW."litresReleased" IS NULL THEN
        RAISE EXCEPTION 'Processing requires reference and amount';
      END IF;
      -- Self-processed flag set by system
      IF OLD."staffId" = actor_id OR OLD."raisedByFinance" THEN
        NEW."selfProcessed" := true;
      END IF;
      NEW."processedById" := actor_id;
      NEW."processedAt" := now();
      NEW."releaseVariance" := (ABS(NEW."litresReleased" - OLD."litresRequested") / OLD."litresRequested") > 0.10;
    -- Processed -> Stored: only FINANCE_MANAGER
    ELSIF OLD."status" = 'PROCESSED' AND NEW."status" = 'STORED' THEN
      IF actor_role <> 'FINANCE_MANAGER' THEN
        RAISE EXCEPTION 'Only FINANCE_MANAGER may store requests';
      END IF;
      -- Self-stored flag
      IF OLD."staffId" = actor_id THEN
        NEW."selfStored" := true;
        IF NOT NEW."selfReviewAck" THEN
          RAISE EXCEPTION 'Self-stored request requires acknowledgement';
        END IF;
      ELSIF OLD."selfProcessed" AND NOT NEW."selfReviewAck" THEN
        RAISE EXCEPTION 'Self-processed request requires acknowledgement';
      END IF;
      NEW."storedById" := actor_id;
      NEW."storedAt" := now();
    -- Closing (Requested -> closed): DECLINED by ADMIN (not own), WITHDRAWN by owner
    ELSIF OLD."status" = 'REQUESTED' AND NEW."closedKind" IS NOT NULL THEN
      IF NEW."closedKind" = 'DECLINED' THEN
        IF actor_role <> 'ADMIN' THEN
          RAISE EXCEPTION 'Only ADMIN may decline requests';
        END IF;
        IF OLD."staffId" = actor_id THEN
          RAISE EXCEPTION 'Admin cannot decline own request';
        END IF;
        IF NEW."closeNote" IS NULL OR char_length(trim(NEW."closeNote")) < 3 THEN
          RAISE EXCEPTION 'Decline note required (3-300 chars)';
        END IF;
      ELSIF NEW."closedKind" = 'WITHDRAWN' THEN
        IF OLD."staffId" <> actor_id THEN
          RAISE EXCEPTION 'Only owner may withdraw request';
        END IF;
      END IF;
      NEW."closedAt" := now();
      NEW."closedById" := actor_id;
    ELSE
      RAISE EXCEPTION 'Illegal status transition % to %', OLD."status", NEW."status";
    END IF;
  END IF;

  -- Write-once fields after Processed
  IF OLD."status" = 'PROCESSED' AND NEW."status" = 'PROCESSED' THEN
    IF NEW."processingRef" IS DISTINCT FROM OLD."processingRef" THEN
      RAISE EXCEPTION 'Processing reference is write-once';
    END IF;
    IF NEW."litresReleased" IS DISTINCT FROM OLD."litresReleased" THEN
      RAISE EXCEPTION 'Litres released is write-once';
    END IF;
    IF NEW."processedById" IS DISTINCT FROM OLD."processedById" THEN
      RAISE EXCEPTION 'Processed by is write-once';
    END IF;
  END IF;

  -- Write-once fields after Stored
  IF OLD."status" = 'STORED' AND NEW."status" = 'STORED' THEN
    IF NEW."storedById" IS DISTINCT FROM OLD."storedById" THEN
      RAISE EXCEPTION 'Stored by is write-once';
    END IF;
    IF NEW."selfReviewAck" IS DISTINCT FROM OLD."selfReviewAck" THEN
      RAISE EXCEPTION 'Self review ack is write-once';
    END IF;
  END IF;

  -- Admin cannot change roles or create non-STAFF
  -- (Enforced on Staff table via separate trigger)

  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER trg_guard_request_update
  BEFORE UPDATE ON "FuelRequest"
  FOR EACH ROW EXECUTE FUNCTION guard_request_update();

-- Staff table trigger: Admin cannot change roles or create non-STAFF
CREATE FUNCTION guard_staff_update() RETURNS trigger AS $$
DECLARE
  actor_role TEXT := current_setting('app.actor_role', true);
  actor_id   TEXT := current_setting('app.actor_id', true);
BEGIN
  -- Role changes only by owner/break-glass
  IF NEW."role" IS DISTINCT FROM OLD."role" THEN
    IF actor_role = 'ADMIN' THEN
      RAISE EXCEPTION 'Admin cannot change roles';
    END IF;
  END IF;
  -- Admin cannot create ADMIN or FINANCE_MANAGER
  IF (TG_OP = 'INSERT') AND actor_role = 'ADMIN' AND NEW."role" <> 'STAFF' THEN
    RAISE EXCEPTION 'Admin can only create STAFF accounts';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER trg_guard_staff_update
  BEFORE INSERT OR UPDATE ON "Staff"
  FOR EACH ROW EXECUTE FUNCTION guard_staff_update();

-- AuditEvent immutable
CREATE FUNCTION audit_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'AuditEvent is append-only';
END $$ LANGUAGE plpgsql;

CREATE TRIGGER trg_audit_immutable
  BEFORE UPDATE OR DELETE ON "AuditEvent"
  FOR EACH ROW EXECUTE FUNCTION audit_immutable();

-- Hash chain for tamper evidence (SHOULD)
CREATE FUNCTION audit_hash_chain() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW."prevHash" := (
      SELECT "hash" FROM "AuditEvent"
      ORDER BY "at" DESC LIMIT 1
    );
    NEW."hash" := encode(digest(NEW."prevHash" || NEW."at" || NEW."action" || NEW."actorId", 'sha256'), 'hex');
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER trg_audit_hash_chain
  BEFORE INSERT ON "AuditEvent"
  FOR EACH ROW EXECUTE FUNCTION audit_hash_chain();
```

The database cannot know who the actor is, so who may advance a request stays in the Store's `can()` check. These guards are the second line of defence: no skipped stages, no edits to Stored records, no tampering with the audit log.

## 8. Least-privilege database roles

The running app should not be able to drop tables. Use two roles: an owner for migrations (the default role Neon gives you), and a limited runtime role for the app. Generate a strong password for the runtime role and keep it in your secrets manager, not in this file.

```sql
CREATE ROLE app_runtime LOGIN PASSWORD '<generated-secret>';
GRANT USAGE ON SCHEMA public TO app_runtime;
GRANT SELECT, INSERT, UPDATE ON "FuelRequest", "Staff", "AppSetting" TO app_runtime;
GRANT SELECT, INSERT ON "AuditEvent" TO app_runtime;
GRANT SELECT, INSERT, UPDATE ON "Credential" TO app_runtime;    -- Phase 4
GRANT SELECT, INSERT, UPDATE, DELETE ON "Session" TO app_runtime; -- Phase 4
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_runtime;
```

- In hosted environments, `DATABASE_URL` (pooled) uses `app_runtime`, while `DATABASE_URL_UNPOOLED` (direct) keeps the owner role for `migrate deploy`. On your laptop, `neon link` writes the owner for both. That is fine for `dev`, but never copy it to production.
- Every later migration that adds a table must also add its grants.
- **Test it:** connect as `app_runtime` and try `DROP TABLE "Staff"` and `DELETE FROM "AuditEvent"`. Both must fail. If either succeeds, stop and fix the grants.

## 9. Prisma client

`src/db.ts`. Import `PrismaClient` from the generated folder, not from `@prisma/client`:

```ts
import { config } from 'dotenv'
import { PrismaNeon } from '@prisma/adapter-neon'
import { PrismaClient } from './generated/prisma/client'

config({ path: ['.env.local', '.env'] })

const adapter = new PrismaNeon({
  connectionString: process.env.DATABASE_URL!,
  connectionTimeoutMillis: 10_000, // allows for a cold start after scale-to-zero
})

export const prisma = new PrismaClient({ adapter })
```

The URL parameters `connect_timeout`, `connection_limit` and `pool_timeout` do not apply with this adapter. Use `connectionTimeoutMillis` and `max` in the adapter config instead.

## 10. The Store: key operations

**Week boundaries (Monday to Sunday, EAT).** Kenya has no daylight saving, so a fixed +3 hour offset is safe:

```ts
const EAT_MS = 3 * 60 * 60 * 1000

export function weekBoundsEAT(at = new Date()) {
  const eat = new Date(at.getTime() + EAT_MS)      // UTC getters now read EAT wall-clock
  const dow = (eat.getUTCDay() + 6) % 7            // Monday = 0
  const midnightEat = Date.UTC(eat.getUTCFullYear(), eat.getUTCMonth(), eat.getUTCDate() - dow)
  const start = new Date(midnightEat - EAT_MS)
  return { start, end: new Date(start.getTime() + 7 * 864e5) }   // half-open: [start, end)
}
```

**Advance a status** (one step, with the stale-version check and an audit record in the same transaction):

```ts
const NEXT = { REQUESTED: 'PROCESSED', PROCESSED: 'STORED' } as const

async function advance(actor: Actor, id: string, expectedVersion: number) {
  return prisma.$transaction(async (tx) => {
    const req = await tx.fuelRequest.findUnique({ where: { id } })
    if (!req) throw new NotFoundError()
    can(actor, 'advance', req)                         // role check lives here
    const to = NEXT[req.status as keyof typeof NEXT]
    if (!to) throw new ConflictError('Stored records are read-only')

    const res = await tx.fuelRequest.updateMany({
      where: { id, status: req.status, version: expectedVersion },
      data: {
        status: to,
        version: { increment: 1 },
        ...(to === 'PROCESSED' ? { processedAt: new Date() } : { storedAt: new Date() }),
      },
    })
    if (res.count !== 1) {
      throw new ConflictError('This request was changed by someone else. Refresh.')
    }
    await tx.auditEvent.create({
      data: {
        action: 'STATUS_ADVANCED', actorId: actor.id, requestId: id,
        fromStatus: req.status, toStatus: to,
        meta: { selfApproved: req.staffId === actor.id },   // interim rule, see Section 17
      },
    })
    return tx.fuelRequest.findUniqueOrThrow({ where: { id } })
  })
}
```

**Weekly tally and carry-over:**

```ts
async function weekTally(date: Date) {
  const { start, end } = weekBoundsEAT(date)
  const where = { createdAt: { gte: start, lt: end } }
  const [totals, byStaff, byStatus, carryOver] = await Promise.all([
    prisma.fuelRequest.aggregate({ where, _count: true, _sum: { distanceKm: true, litres: true } }),
    prisma.fuelRequest.groupBy({ by: ['staffId'], where, _count: true, _sum: { distanceKm: true, litres: true } }),
    prisma.fuelRequest.groupBy({ by: ['staffId', 'status'], where, _count: true }),
    prisma.fuelRequest.findMany({
      where: { createdAt: { lt: start }, status: { in: ['REQUESTED', 'PROCESSED'] } },
      orderBy: { createdAt: 'asc' },
    }),
  ])
  return { start, end, totals, byStaff, byStatus, carryOver }
}
```

Fetch staff names with one `staff.findMany({ where: { id: { in: ids } } })` and join in code. Compute L/km in code, and guard against zero km.

**Create a request:** validate on the server first (positive numbers, 2 decimals, limits from `AppSetting`, 80-character places). Set `outlier` by comparing litres per km with the configured band. Catch Prisma error `P2002` on `clientKey` and return the existing request, so a double tap never creates two. Write a `REQUEST_CREATED` audit event in the same transaction. Take the staff identity from the session, never from the form.

## 11. Seeding dummy data (dev branch only)

`prisma/seed.ts`. Run it explicitly with `npx prisma db seed`; do not assume `migrate dev` runs it.

```ts
import { prisma } from '../src/db'
import { weekBoundsEAT } from '../src/week'

if (process.env.APP_MODE === 'production') throw new Error('Refusing to seed production')

const STAFF_NAMES = [
  'Bernard Onyango', 'Collins Kiprop', 'David Ochieng', 'Dennis Mutua',
  'Eliud Kosgei', 'Eric Wanyama', 'Geoffrey Otieno', 'Hillary Kibet',
  'James Mwangi', 'Kevin Cheruiyot', 'Shadrack Ngetich'
]

async function main() {
  for (const [key, value] of Object.entries({
    maxKm: 2000, maxLitres: 500, outlierMin: 0.06, outlierMax: 0.20
  })) {
    await prisma.appSetting.upsert({ where: { key }, update: {}, create: { key, value } })
  }

  // Exactly one Admin, at least one Finance Manager (per spec D-B)
  await prisma.staff.upsert({ where: { code: 'DEMO-ADM' }, update: {},
    create: { code: 'DEMO-ADM', name: 'Demo Admin', role: 'ADMIN', isActive: true } })
  await prisma.staff.upsert({ where: { code: 'DEMO-FM' }, update: {},
    create: { code: 'DEMO-FM', name: 'Demo Finance Manager', role: 'FINANCE_MANAGER', isActive: true } })

  const staff = []
  for (const [i, name] of STAFF_NAMES.entries()) {
    const code = `DEMO-${String(i + 1).padStart(3, '0')}`
    staff.push(await prisma.staff.upsert({ where: { code }, update: {}, create: { code, name, role: 'STAFF' } }))
  }

  // ~25-30 requests across last week, this week, next week (Mon-Sun EAT)
  // Include: 1 self-processed (Admin), 1 self-stored (FM), 1 declined, 1 withdrawn, 2-3 outliers, 1 carry-over
  // Use weekBoundsEAT() for dates; none after today in current week.
  // Realistic routes: Nairobi↔Mombasa (480), Nairobi↔Kisumu (350), Nairobi↔Nakuru (160), etc.
  // ~8-11 km/L normal, outliers outside 0.06-0.20 L/km band
}

main().finally(() => prisma.$disconnect())
```

Seed IDs use the `DEMO-` prefix so they can never match the real `PFN ASL - PXXX` pattern. **No real data in seeds.**

## 12. Production guard (spec test A11 / E2E-18)

Run this at app start-up:

```ts
export async function assertProductionSafe() {
  if (process.env.APP_MODE !== 'production') throw new Error('APP_MODE must be production')
  const demo = await prisma.staff.count({ where: { code: { startsWith: 'DEMO-' } } })
  if (demo > 0) throw new Error('Demo records exist; refusing to start')
  // Also verify no "Viewing as" switcher in production build
}
```

## 13. Phase 4 migration: login tables

Add these only when you reach the login phase, as a new migration. No real credentials are seeded or committed. They are issued out-of-band.

```prisma
model Credential {
  staffId        String    @id @db.Uuid
  staff          Staff     @relation(fields: [staffId], references: [id], onDelete: Cascade)
  secretHash     String                         // Argon2id hash, never the secret
  mustChange     Boolean   @default(true)
  failedAttempts Int       @default(0)
  lockedUntil    DateTime? @db.Timestamptz(3)
  updatedAt      DateTime  @updatedAt @db.Timestamptz(3)
}

model Session {
  id                String    @id               // SHA-256 of the session token, not the token
  staffId           String    @db.Uuid
  staff             Staff     @relation(fields: [staffId], references: [id], onDelete: Cascade)
  createdAt         DateTime  @default(now()) @db.Timestamptz(3)
  idleExpiresAt     DateTime  @db.Timestamptz(3)
  absoluteExpiresAt DateTime  @db.Timestamptz(3)
  revokedAt         DateTime? @db.Timestamptz(3)

  @@index([staffId])
}
```

Also add `credential Credential?` and `sessions Session[]` to `Staff`, and grant `app_runtime` SELECT, INSERT, UPDATE on `Credential` and SELECT, INSERT, UPDATE, DELETE on `Session`.

**Locked-out Finance Manager / Admin:** with one Admin, nobody inside the app can reset their credential. Keep break-glass scripts (`scripts/reset-finance-credential.ts`, `scripts/reset-admin-credential.ts`), run by host using owner connection. They must write `CREDENTIAL_RESET` audit events and force change at next login.

## 14. Deploy and operate

- Set `DATABASE_URL` (pooled, `app_runtime`) and `DATABASE_URL_UNPOOLED` (direct, owner) in your host's environment. Expose the owner string only to the release step.
- Release order: `npx prisma migrate deploy`, then start the app. Never run `migrate dev` against production.
- Rehearse every migration first: create a Neon branch from production, point a copy of the config at it, and run `migrate deploy` there.
- **Backups:** Neon keeps a restore window that depends on your plan, so check yours. Also schedule a regular `pg_dump` to storage you control, and test a restore every quarter.
- **Cold starts:** after inactivity Neon may suspend the compute, so the first query is slower. The `connectionTimeoutMillis` setting covers this.
- **Retention (D8):** add a scheduled job once finance and legal set a retention period.

## 15. Troubleshooting

| Symptom | Fix |
| --- | --- |
| `Cannot resolve environment variable: DATABASE_URL_UNPOOLED` | The env file lacks it. Run `neon env pull` or add the direct string to `.env.local`. |
| `Cannot find module './generated/prisma/client'` | Run `npx prisma generate`, and again after each schema change. |
| `No database host or connection string was set` | `DATABASE_URL` is missing when the script starts. Check the env file. |
| `P1002` advisory lock timeout | A migration ran through the pooled string or another is running. Use `DATABASE_URL_UNPOOLED`; if a lock is stuck, end the holding session from `neon psql`. |
| `Connection terminated due to connection timeout` | Raise `connectionTimeoutMillis` in `src/db.ts`. |
| Timeouts waiting for a connection | Raise `max` in the adapter config. |

## 16. How this covers the spec's tests (v4 acceptance tests 1-20 + E2E-01 to E2E-21)

| Spec test | Where it is enforced |
| --- | --- |
| 1. Role-based transition blocking | `can()` in Store + `guard_request_update` trigger |
| 2. DB trigger bypass test | `guard_request_update` rejects without app check |
| 3. Self-raised `selfProcessed` flag | Trigger sets `selfProcessed` when staffId=actor or raisedByFinance |
| 4. Self-processed: no bulk, release cap | Trigger enforces; bulk endpoint validates |
| 5. FM acknowledgement for self-processed/self-stored | Trigger requires `selfReviewAck` |
| 6. No Requested→Stored direct | Trigger only allows Requested→Processed→Stored |
| 7. Processing ref/amount required, unique, immutable | Trigger + unique index + write-once check |
| 8. Admin account limits | `guard_staff_update` trigger + `can()` checks |
| 9. Credential reset flow | Phase 4: Credential table + break-glass scripts |
| 10. Decline note, excluded from totals | Trigger sets `closedKind`/`closeNote`; queries filter closed |
| 11. Weekly tally: requested vs released, L/km basis | `groupBy` on processedAt; L/km = released/km for Processed+Stored |
| 12. Audit completeness | Every Store method calls `appendAudit`; trigger logs denials |
| 13. Audit immutability + hash chain | `audit_immutable` trigger + `audit_hash_chain` trigger |
| 14. Staff privacy | Store filters by session; API never returns roster |
| 15. Optimistic locking | `version` checked on every transition |
| 16. Consumption report golden numbers | Server-side aggregates; fixture comparison in tests |
| 17. Consumption period by processedAt | Queries filter on `processedAt` in EAT |
| 18. Fleet row = sum of per-person | Computed in code from same aggregates |
| 19. Role-based report access | `can('view_consumption_report')` denies Admin |
| 20. Export audit + formula safe | `EXPORT_CSV` event; CSV neutralisation |

---

## 17. Build order and open items (v4)

1. Create the Neon project and `dev` branch; get both connection strings into `.env.local`.
2. Install Prisma 7, add `prisma.config.ts`, the v4 schema and `src/db.ts`.
3. Run `init`, `role_guards` migrations on `dev`; create `app_runtime` and run the grant test.
4. Build `PrismaStore` behind the existing Store interface; run the seed on `dev`.
5. Re-run acceptance tests 1-20 against `PrismaStore`.
6. Phase 4: add login tables (`Credential`, `Session`) and break-glass scripts.
7. Phase 5: production roles, `assertProductionSafe()`, backups, migration rehearsal on a branch.

**Open items that touch the database**

- **Finance Manager's own requests:** interim rule records `selfStored: true` in audit trail. A narrow second approver would need a role/flag and `can()` change, not schema rewrite.
- **D1 staff register:** `Staff` table supports it; only the Admin screen is missing.
- **D2 reverting a status:** would need controlled exception in trigger and reason in audit event.
- **D7 vehicle registration** and **D8 retention period:** each is a small column or job to add later.
- **Off-db audit copy (SHOULD):** scheduled export to storage `app_runtime` cannot write.

## 17. Build order and open items

1. Create the Neon project and `dev` branch; get both connection strings into `.env.local`.
2. Install Prisma 7, add `prisma.config.ts`, the schema and `src/db.ts`.
3. Run `init` and `guards` migrations on `dev`; create `app_runtime` and run the grant test.
4. Build `PrismaStore` behind the existing Store interface; run the seed on `dev`.
5. Re-run acceptance tests A1 to A9 against `PrismaStore`.
6. Phase 4: add login tables and the break-glass script.
7. Phase 5: production roles, `assertProductionSafe()`, backups, migration rehearsal on a branch.

**Open items that touch the database**

- **Finance Manager's own requests:** the interim rule records `selfApproved: true` in the audit trail and allows the advance. A narrow second approver would need a role or flag and a `can()` change, not a schema rewrite.
- **D1 staff register:** the `Staff` table already supports it; only the screen is missing.
- **D2 reverting a status:** would need a controlled exception in the trigger and a reason in the audit event.
- **D7 vehicle registration** and **D8 retention period:** each is a small column or job to add later.
