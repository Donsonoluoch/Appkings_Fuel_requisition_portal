# T1: Schema and Migration Review

**Date:** 2025-12-15
**Status:** ✅ COMPLETE — No issues found, migration is safe to apply

---

## Summary

Compared `Prisma/schema.prisma` against the three existing migration files in `prisma/migrations/` using `prisma validate` and manual inspection. All migrations are accounted for in the current schema.

---

## Migration Files Reviewed

| Migration | Description |
|-----------|-------------|
| `20261214090000_initial_schema` | Baseline: Staff, Credential, Session, AuthThrottle, FuelRequest, AuditEvent, enums (Role, RequestStatus, ClosedKind, AuditAction, AuditOutcome) |
| `20261214103000_geoapify_route_distance` | Adds DistanceSource enum + geo fields to FuelRequest (fromLat, fromLon, toLat, toLon, fromPlaceId, toPlaceId, routeProfile, distanceSource, distanceOverrideReason) |
| `20261214193000_route_validation_and_fuel_estimate` | Adds TripType, RouteResultSource, VarianceStatus enums; AppSetting model; extends FuelRequest with 14 new columns for route validation & fuel estimate snapshot; makes AuditEvent.requestId nullable; adds 4 CHECK constraints |

---

## Schema Parity Check

✅ `prisma validate` passes — schema is valid
✅ `prisma generate` succeeds — client generated without errors
✅ All enums, models, fields, indexes, and constraints from all three migrations are present in `schema.prisma`
✅ No drift detected

---

## Migration Safety on Existing Rows

**All new columns are nullable or have defaults** — no `NOT NULL` columns added without defaults:

| Table | New Columns | Safety |
|-------|-------------|--------|
| `AppSetting` | New table with `DEFAULT` values and `CHECK` constraints | ✅ Safe — singleton row inserted with `id=1` |
| `AuditAction` | `SETTING_CHANGED` enum value added | ✅ Safe — additive enum value |
| `FuelRequest` | 14 columns: `tripType`, `baseDistanceKm`, `routeResultSource`, `distanceVerifiedAt`, `appliedKmPerLitre`, `appliedBufferPercent`, `appliedMaxOverridePercent`, `appliedMaxTankLitres`, `recommendedLitres`, `variancePercent`, `varianceStatus`, `justificationNote`, `releaseNote` | ✅ All nullable — existing rows unaffected |
| `AuditEvent` | `requestId` made nullable (`DROP NOT NULL`) | ✅ Safe — relaxes constraint |

**CHECK Constraints** (all handle NULLs correctly):
- `recommendedLitres_positive_check` — `IS NULL OR > 0`
- `requestedLitres_tank_check` — `appliedMaxTankLitres IS NULL OR litresRequested <= appliedMaxTankLitres`
- `highVariance_justification_check` — uses `IS DISTINCT FROM 'HIGH_VARIANCE'` (NULL-safe)
- `estimate_snapshot_complete_check` — only enforces completeness when `recommendedLitres IS NOT NULL`

---

## Triggers & Grants

❌ **No triggers** defined in any migration
❌ **No GRANT/REVOKE** statements in any migration

---

## Verdict

**Migration `20261214193000_route_validation_and_fuel_estimate` is safe to apply to production.** No data loss risk, no blocking operations, all constraints are NULL-aware.

> **Note:** Per handoff rules, do NOT apply the migration — this review is for documentation only. Owner will apply when ready.