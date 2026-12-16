-- CreateEnum
CREATE TYPE "DistanceSource" AS ENUM ('LEGACY_MANUAL', 'GEOAPIFY_ROUTE', 'MANUAL_OVERRIDE');

-- AlterTable
ALTER TABLE "FuelRequest" ADD COLUMN     "distanceOverrideReason" VARCHAR(500),
ADD COLUMN     "distanceSource" "DistanceSource" NOT NULL DEFAULT 'LEGACY_MANUAL',
ADD COLUMN     "fromLat" DECIMAL(9,6),
ADD COLUMN     "fromLon" DECIMAL(9,6),
ADD COLUMN     "fromPlaceId" TEXT,
ADD COLUMN     "routeProfile" VARCHAR(30),
ADD COLUMN     "toLat" DECIMAL(9,6),
ADD COLUMN     "toLon" DECIMAL(9,6),
ADD COLUMN     "toPlaceId" TEXT;
