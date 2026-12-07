/**
 * Core domain types for the Fuel Requisition Portal
 * Following the specification v2
 */

export type UserRole = 'staff' | 'finance_manager';

export interface User {
  id: string;
  name: string;
  role: UserRole;
}

export type RequestStatus = 'Requested' | 'Processed' | 'Stored';

export interface FuelRequest {
  id: string;
  reference: string;
  staffId: string;
  staffName: string;
  from: string;
  to: string;
  distanceKm: number;
  litres: number;
  status: RequestStatus;
  version: number;
  submittedAt: string; // ISO 8601 UTC
  processedAt?: string; // ISO 8601 UTC
  storedAt?: string; // ISO 8601 UTC
  outlierFlag?: boolean;
  raisedByFinance?: boolean; // Interim rule: mark requests raised by Finance Manager
}

export interface AuditEntry {
  id: string;
  requestId: string;
  actorId: string;
  actorName: string;
  action: 'created' | 'advanced' | 'reverted' | 'cancelled' | 'exported';
  fromStatus?: RequestStatus;
  toStatus: RequestStatus;
  reason?: string;
  timestamp: string; // ISO 8601 UTC
}

export interface StaffMember {
  id: string;
  name: string;
  role: UserRole;
}

export interface WeeklyTotals {
  weekStart: string; // ISO 8601 UTC Monday 00:00 EAT
  weekEnd: string; // ISO 8601 UTC Sunday 23:59:59 EAT
  totalLitres: number;
  totalKm: number;
  requestCount: number;
  overallLkm: number;
}

export interface StaffTally {
  staffId: string;
  staffName: string;
  requests: number;
  totalKm: number;
  totalLitres: number;
  lkm: number;
  statusCounts: Record<RequestStatus, number>;
  outlierFlag: boolean;
}

export interface StatusBoardColumn {
  status: RequestStatus;
  requests: FuelRequest[];
}

export interface CarryOverRequest extends FuelRequest {
  weeksOverdue: number;
}

export interface CanResult {
  allowed: boolean;
  reason?: string;
}

export type Action =
  | 'submit_request'
  | 'view_own_requests'
  | 'view_all_requests'
  | 'advance_status'
  | 'revert_status'
  | 'cancel_own_request'
  | 'export_csv'
  | 'manage_staff'
  | 'view_audit_log';

export type Resource = 'request' | 'staff' | 'audit' | 'export';

export interface ValidationError {
  field: string;
  message: string;
}

export interface SubmitRequestInput {
  from: string;
  to: string;
  distanceKm: number;
  litres: number;
}

export interface AdvanceStatusInput {
  requestId: string;
  expectedStatus: RequestStatus;
  expectedVersion: number;
}

export interface RevertStatusInput {
  requestId: string;
  expectedStatus: RequestStatus;
  expectedVersion: number;
  reason: string;
}

export interface CancelRequestInput {
  requestId: string;
  expectedStatus: RequestStatus;
  expectedVersion: number;
}

export interface ExportCsvInput {
  weekStart: string; // ISO 8601 UTC
}

export interface PaginationParams {
  page: number;
  pageSize: number;
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

// Configuration constants
export const CONFIG = {
  MAX_DISTANCE_KM: 2000,
  MAX_LITRES: 500,
  MAX_LOCATION_LENGTH: 80,
  LKM_BAND_MIN: 0.06,
  LKM_BAND_MAX: 0.20,
  PAGE_SIZE: 50,
  WEEK_START_DAY: 1, // Monday
  TIMEZONE: 'Africa/Nairobi',
} as const;

// Status transition rules
export const STATUS_TRANSITIONS: Record<RequestStatus, RequestStatus[]> = {
  Requested: ['Processed'],
  Processed: ['Stored'],
  Stored: [],
};

// Badge configuration
export const STATUS_BADGE_CONFIG: Record<RequestStatus, {
  fill: string;
  text: string;
  icon: string;
  label: string;
}> = {
  Requested: {
    fill: '#E6B81E', // mustard
    text: '#1E2023', // charcoal-900
    icon: '⏳',
    label: 'Requested',
  },
  Processed: {
    fill: '#2B90D9', // cerulean
    text: '#1E2023', // charcoal-900
    icon: '✅',
    label: 'Processed',
  },
  Stored: {
    fill: '#8BB82D', // olive
    text: '#1E2023', // charcoal-900
    icon: '📦',
    label: 'Stored',
  },
};