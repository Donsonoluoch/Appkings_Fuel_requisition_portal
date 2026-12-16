-- Baseline schema captured before the Geoapify route-distance migration.
-- Existing databases must mark this migration as applied after verifying schema parity.
CREATE SCHEMA IF NOT EXISTS "public";

CREATE TYPE "Role" AS ENUM ('STAFF', 'ADMIN', 'FINANCE_MANAGER');
CREATE TYPE "RequestStatus" AS ENUM ('Requested', 'Processed', 'Stored');
CREATE TYPE "ClosedKind" AS ENUM ('DECLINED', 'WITHDRAWN');
CREATE TYPE "AuditAction" AS ENUM ('REQUEST_CREATED', 'REQUEST_PROCESSED', 'REQUEST_STORED', 'REQUEST_DECLINED', 'REQUEST_WITHDRAWN', 'REQUEST_REVERTED', 'REQUEST_CANCELLED', 'CSV_EXPORTED', 'AUDIT_VIEWED', 'REPORT_VIEWED', 'STAFF_CREATED', 'STAFF_DEACTIVATED', 'STAFF_UPDATED', 'CREDENTIAL_RESET', 'AUTHZ_DENIED', 'ROLE_CHANGED', 'LOGIN_SUCCESS', 'LOGIN_FAILED', 'LOGOUT', 'ACCOUNT_ACTIVATED', 'ACTIVATION_FAILED', 'ACCOUNT_LOCKED', 'PASSWORD_CHANGED', 'CREDENTIAL_ISSUED', 'SESSION_EXPIRED');
CREATE TYPE "AuditOutcome" AS ENUM ('ALLOWED', 'DENIED', 'FAILED');

CREATE TABLE "Staff" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" "Role" NOT NULL DEFAULT 'STAFF',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Staff_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Credential" (
    "staffId" UUID NOT NULL,
    "passwordHash" TEXT,
    "passwordChangedAt" TIMESTAMPTZ(3),
    "activationHash" TEXT,
    "activationIssuedAt" TIMESTAMPTZ(3),
    "activationExpiresAt" TIMESTAMPTZ(3),
    "activationFailedAttempts" INTEGER NOT NULL DEFAULT 0,
    "activationLockedUntil" TIMESTAMPTZ(3),
    "failedAttempts" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMPTZ(3),
    "lastLoginAt" TIMESTAMPTZ(3),
    "previousLoginAt" TIMESTAMPTZ(3),
    "resetNoticeAt" TIMESTAMPTZ(3),
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "Credential_pkey" PRIMARY KEY ("staffId")
);

CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "staffId" UUID NOT NULL,
    "csrfHash" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "idleExpiresAt" TIMESTAMPTZ(3) NOT NULL,
    "absoluteExpiresAt" TIMESTAMPTZ(3) NOT NULL,
    "revokedAt" TIMESTAMPTZ(3),
    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AuthThrottle" (
    "key" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "windowStart" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "AuthThrottle_pkey" PRIMARY KEY ("key")
);

CREATE TABLE "FuelRequest" (
    "id" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "staffId" UUID NOT NULL,
    "from" TEXT NOT NULL,
    "to" TEXT NOT NULL,
    "distanceKm" DECIMAL(7,2) NOT NULL,
    "litresRequested" DECIMAL(7,2) NOT NULL,
    "status" "RequestStatus" NOT NULL DEFAULT 'Requested',
    "version" INTEGER NOT NULL DEFAULT 1,
    "submittedAt" TIMESTAMP(3) NOT NULL,
    "processedAt" TIMESTAMP(3),
    "storedAt" TIMESTAMP(3),
    "processedById" UUID,
    "processingRef" VARCHAR(40),
    "litresReleased" DECIMAL(7,2),
    "releaseVariance" BOOLEAN NOT NULL DEFAULT false,
    "selfProcessed" BOOLEAN NOT NULL DEFAULT false,
    "storedById" UUID,
    "selfStored" BOOLEAN NOT NULL DEFAULT false,
    "selfReviewAck" BOOLEAN NOT NULL DEFAULT false,
    "closedKind" "ClosedKind",
    "closedAt" TIMESTAMP(3),
    "closedById" UUID,
    "closeNote" VARCHAR(300),
    "outlierFlag" BOOLEAN NOT NULL DEFAULT false,
    "raisedByFinance" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "FuelRequest_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AuditEvent" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "actorId" UUID NOT NULL,
    "actorRole" "Role" NOT NULL,
    "action" "AuditAction" NOT NULL,
    "outcome" "AuditOutcome" NOT NULL DEFAULT 'ALLOWED',
    "correlationId" TEXT NOT NULL,
    "selfAction" BOOLEAN NOT NULL DEFAULT false,
    "fromStatus" "RequestStatus",
    "toStatus" "RequestStatus",
    "processingRef" TEXT,
    "litresReleased" DECIMAL(7,2),
    "prevHash" TEXT,
    "hash" TEXT,
    "meta" JSONB,
    "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fuelRequestId" UUID,
    CONSTRAINT "AuditEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Staff_code_key" ON "Staff"("code");
CREATE INDEX "Staff_role_isActive_idx" ON "Staff"("role", "isActive");
CREATE INDEX "Session_staffId_idx" ON "Session"("staffId");
CREATE INDEX "Session_absoluteExpiresAt_idx" ON "Session"("absoluteExpiresAt");
CREATE UNIQUE INDEX "FuelRequest_reference_key" ON "FuelRequest"("reference");
CREATE UNIQUE INDEX "FuelRequest_processingRef_key" ON "FuelRequest"("processingRef");
CREATE INDEX "FuelRequest_processedAt_idx" ON "FuelRequest"("processedAt");
CREATE INDEX "FuelRequest_staffId_processedAt_idx" ON "FuelRequest"("staffId", "processedAt");
CREATE INDEX "FuelRequest_status_submittedAt_idx" ON "FuelRequest"("status", "submittedAt");
CREATE INDEX "FuelRequest_processingRef_idx" ON "FuelRequest"("processingRef");
CREATE INDEX "AuditEvent_actorId_timestamp_idx" ON "AuditEvent"("actorId", "timestamp");
CREATE INDEX "AuditEvent_requestId_timestamp_idx" ON "AuditEvent"("requestId", "timestamp");
CREATE INDEX "AuditEvent_correlationId_idx" ON "AuditEvent"("correlationId");

ALTER TABLE "Credential" ADD CONSTRAINT "Credential_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Session" ADD CONSTRAINT "Session_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FuelRequest" ADD CONSTRAINT "FuelRequest_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FuelRequest" ADD CONSTRAINT "FuelRequest_processedById_fkey" FOREIGN KEY ("processedById") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FuelRequest" ADD CONSTRAINT "FuelRequest_storedById_fkey" FOREIGN KEY ("storedById") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FuelRequest" ADD CONSTRAINT "FuelRequest_closedById_fkey" FOREIGN KEY ("closedById") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_fuelRequestId_fkey" FOREIGN KEY ("fuelRequestId") REFERENCES "FuelRequest"("id") ON DELETE SET NULL ON UPDATE CASCADE;
