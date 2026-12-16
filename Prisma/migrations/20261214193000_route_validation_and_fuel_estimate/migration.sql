CREATE TYPE "TripType" AS ENUM ('ONE_WAY', 'ROUND_TRIP');
CREATE TYPE "RouteResultSource" AS ENUM ('ROUTING_API', 'CACHE');
CREATE TYPE "VarianceStatus" AS ENUM ('STANDARD', 'WITHIN_ALLOWANCE', 'HIGH_VARIANCE');

ALTER TYPE "AuditAction" ADD VALUE 'SETTING_CHANGED';

CREATE TABLE "AppSetting" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "standardKmPerLitre" DECIMAL(4,1) NOT NULL DEFAULT 11.0,
    "bufferPercent" DECIMAL(5,2) NOT NULL DEFAULT 10,
    "maxOverridePercent" DECIMAL(5,2) NOT NULL DEFAULT 15,
    "maxTankLitres" DECIMAL(5,1) NOT NULL DEFAULT 65,
    "minTripKm" DECIMAL(5,1) NOT NULL DEFAULT 1.0,
    "maxKm" DECIMAL(7,2) NOT NULL DEFAULT 2000,
    "samePlaceRadiusMeters" INTEGER NOT NULL DEFAULT 200,
    "allowSuburbs" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AppSetting_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "AppSetting_singleton_id_check" CHECK ("id" = 1),
    CONSTRAINT "AppSetting_standardKmPerLitre_check" CHECK ("standardKmPerLitre" BETWEEN 3 AND 30),
    CONSTRAINT "AppSetting_bufferPercent_check" CHECK ("bufferPercent" BETWEEN 0 AND 50),
    CONSTRAINT "AppSetting_maxOverridePercent_check" CHECK ("maxOverridePercent" BETWEEN 0 AND 100),
    CONSTRAINT "AppSetting_maxTankLitres_check" CHECK ("maxTankLitres" BETWEEN 10 AND 200),
    CONSTRAINT "AppSetting_minTripKm_check" CHECK ("minTripKm" BETWEEN 0.1 AND 50),
    CONSTRAINT "AppSetting_maxKm_check" CHECK ("maxKm" BETWEEN 50 AND 5000),
    CONSTRAINT "AppSetting_samePlaceRadiusMeters_check" CHECK ("samePlaceRadiusMeters" BETWEEN 0 AND 2000)
);

INSERT INTO "AppSetting" ("id") VALUES (1);

ALTER TABLE "FuelRequest"
    ADD COLUMN "tripType" "TripType",
    ADD COLUMN "baseDistanceKm" DECIMAL(7,2),
    ADD COLUMN "routeResultSource" "RouteResultSource",
    ADD COLUMN "distanceVerifiedAt" TIMESTAMPTZ(3),
    ADD COLUMN "appliedKmPerLitre" DECIMAL(4,1),
    ADD COLUMN "appliedBufferPercent" DECIMAL(5,2),
    ADD COLUMN "appliedMaxOverridePercent" DECIMAL(5,2),
    ADD COLUMN "appliedMaxTankLitres" DECIMAL(5,1),
    ADD COLUMN "recommendedLitres" DECIMAL(7,1),
    ADD COLUMN "variancePercent" DECIMAL(6,1),
    ADD COLUMN "varianceStatus" "VarianceStatus",
    ADD COLUMN "justificationNote" VARCHAR(300),
    ADD COLUMN "releaseNote" VARCHAR(300);

ALTER TABLE "AuditEvent" ALTER COLUMN "requestId" DROP NOT NULL;

ALTER TABLE "FuelRequest"
    ADD CONSTRAINT "FuelRequest_recommendedLitres_positive_check"
        CHECK ("recommendedLitres" IS NULL OR "recommendedLitres" > 0),
    ADD CONSTRAINT "FuelRequest_requestedLitres_tank_check"
        CHECK ("appliedMaxTankLitres" IS NULL OR "litresRequested" <= "appliedMaxTankLitres"),
    ADD CONSTRAINT "FuelRequest_highVariance_justification_check"
        CHECK (
            "varianceStatus" IS DISTINCT FROM 'HIGH_VARIANCE'
            OR char_length(btrim("justificationNote")) BETWEEN 10 AND 300
        ),
    ADD CONSTRAINT "FuelRequest_estimate_snapshot_complete_check"
        CHECK (
            "recommendedLitres" IS NULL
            OR (
                "tripType" IS NOT NULL
                AND "baseDistanceKm" IS NOT NULL
                AND "appliedKmPerLitre" IS NOT NULL
                AND "appliedBufferPercent" IS NOT NULL
                AND "appliedMaxOverridePercent" IS NOT NULL
                AND "appliedMaxTankLitres" IS NOT NULL
                AND "variancePercent" IS NOT NULL
                AND "varianceStatus" IS NOT NULL
            )
        );
