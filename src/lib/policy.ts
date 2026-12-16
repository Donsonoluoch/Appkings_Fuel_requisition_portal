/**
 * Policy layer - central authorization function
 * Following spec Section 7: deny by default, table-driven, called by Store on every operation
 * Actor comes from session, never from request body
 */

import type {
  User,
  UserRole,
  Action,
  Resource,
  CanResult,
  FuelRequest,
  StaffMember,
} from '@/types';

/**
 * Central authorization function - MUST be called by Store on every operation
 * Hiding a button is never the control; this function is the control.
 */
export function can(
  actor: User | null,
  action: Action,
  resource?: Resource,
  request?: FuelRequest,
  targetStaff?: StaffMember
): CanResult {
  // No actor = no permissions
  if (!actor) {
    return { allowed: false, reason: 'Authentication required' };
  }

  const { role } = actor;

  // ============================================
  // STAFF permissions
  // ============================================
  if (role === 'staff') {
    switch (action) {
      case 'submit_request':
        return { allowed: true };

      case 'view_own_requests':
        return { allowed: true };

      case 'view_all_requests':
        return { allowed: false, reason: 'Staff cannot view all requests' };

      case 'mark_processed':
        return { allowed: false, reason: 'Only Admin can mark requests as Processed' };

      case 'mark_stored':
        return { allowed: false, reason: 'Only Finance Manager can mark requests as Stored' };

      case 'decline_request':
        return { allowed: false, reason: 'Only Admin can decline requests' };

      case 'withdraw_request':
        // Staff can withdraw their own request while it's still Requested
        if (request && request.staffId === actor.id && request.status === 'Requested') {
          return { allowed: true };
        }
        return { allowed: false, reason: 'Can only withdraw own Requested requests' };

      case 'cancel_own_request':
        // Alias for withdraw_request (legacy)
        if (request && request.staffId === actor.id && request.status === 'Requested') {
          return { allowed: true };
        }
        return { allowed: false, reason: 'Can only cancel own Requested requests' };

      case 'revert_status':
        return { allowed: false, reason: 'Staff cannot revert request status' };

      case 'create_staff':
      case 'deactivate_staff':
      case 'rename_staff':
      case 'reset_staff_credential':
        return { allowed: false, reason: 'Staff cannot manage staff accounts' };

      case 'view_fuel_settings':
      case 'manage_fuel_settings':
        return { allowed: false, reason: 'Staff cannot access fuel settings' };

      case 'view_consumption_report':
        return { allowed: false, reason: 'Staff cannot view all-people consumption report' };

      case 'view_staff_tally':
        return { allowed: false, reason: 'Staff cannot view per-staff reports' };

      case 'view_self_consumption':
        return { allowed: true };

      case 'export_csv':
        return { allowed: false, reason: 'Staff cannot export CSV' };

      case 'view_audit_log':
        return { allowed: false, reason: 'Staff cannot view audit log' };

      case 'verify_audit_integrity':
        return { allowed: false, reason: 'Only Finance Manager can verify the audit log' };

      case 'bulk_process':
        return { allowed: false, reason: 'Staff cannot bulk process requests' };

      default:
        return { allowed: false, reason: `Unknown action: ${action}` };
    }
  }

  // ============================================
  // ADMIN permissions
  // ============================================
  if (role === 'admin') {
    switch (action) {
      case 'submit_request':
        return { allowed: true };

      case 'view_own_requests':
        return { allowed: true };

      case 'view_all_requests':
        // Admin sees Requested and Processed (read-only) per Section 4 table (DEFAULT-Q4)
        return { allowed: true };

      case 'mark_processed':
        // Admin can mark Processed, but NOT their own request (separation of duties)
        // Exception: Admin CAN process their own request and FM's request, but system sets selfProcessed
        if (request) {
          const isOwn = request.staffId === actor.id;
          const isFinanceManager = request.raisedByFinance;
          if (isOwn || isFinanceManager) {
            // Allowed but will be marked selfProcessed by system
            return { allowed: true };
          }
        }
        return { allowed: true };

      case 'mark_stored':
        return { allowed: false, reason: 'Only Finance Manager can mark requests as Stored' };

      case 'decline_request':
        // Admin can decline, but NOT their own request (Section 5, control 7)
        if (request && request.staffId === actor.id) {
          return { allowed: false, reason: 'Admin cannot decline their own request. Withdraw instead.' };
        }
        // Can only decline while Requested
        if (request && request.status !== 'Requested') {
          return { allowed: false, reason: 'Can only decline Requested requests' };
        }
        return { allowed: true };

      case 'withdraw_request':
        // Admin can withdraw their own request while Requested
        if (request && request.staffId === actor.id && request.status === 'Requested') {
          return { allowed: true };
        }
        return { allowed: false, reason: 'Can only withdraw own Requested requests' };

      case 'cancel_own_request':
        // Alias for withdraw_request
        if (request && request.staffId === actor.id && request.status === 'Requested') {
          return { allowed: true };
        }
        return { allowed: false, reason: 'Can only cancel own Requested requests' };

      case 'revert_status':
        return { allowed: false, reason: 'Admin cannot revert status' };

      // Staff management - Admin may only manage STAFF accounts (Section 3)
      case 'create_staff':
        if (targetStaff && targetStaff.role === 'staff') {
          return { allowed: true };
        }
        return { allowed: false, reason: 'Admin can only create STAFF accounts' };

      case 'deactivate_staff':
        if (targetStaff && targetStaff.role === 'staff') {
          return { allowed: true };
        }
        return { allowed: false, reason: 'Admin can only deactivate STAFF accounts' };

      case 'rename_staff':
        if (targetStaff && targetStaff.role === 'staff') {
          return { allowed: true };
        }
        return { allowed: false, reason: 'Admin can only rename STAFF accounts' };

      case 'reset_staff_credential':
        if (targetStaff && targetStaff.role === 'staff') {
          return { allowed: true };
        }
        return { allowed: false, reason: 'Admin can only reset STAFF credentials' };

      case 'view_fuel_settings':
        return { allowed: true };

      case 'manage_fuel_settings':
        return { allowed: false, reason: 'Only Finance Manager can change fuel settings' };

      case 'view_consumption_report':
        // DEFAULT-Q15: Admin does NOT see all-people consumption report
        return { allowed: false, reason: 'Admin cannot view all-people consumption report' };

      case 'view_staff_tally':
        return { allowed: false, reason: 'Admin cannot view per-staff consumption totals' };

      case 'view_self_consumption':
        return { allowed: true };

      case 'export_csv':
        return { allowed: false, reason: 'Admin cannot export CSV' };

      case 'view_audit_log':
        // DEFAULT-Q8: Admin sees only their own actions
        return { allowed: true }; // Filtering happens in Store

      case 'verify_audit_integrity':
        return { allowed: false, reason: 'Only Finance Manager can verify the audit log' };

      case 'bulk_process':
        // DEFAULT-Q5: Yes, up to 50, each with own reference+amount, no self-processed
        return { allowed: true };

      default:
        return { allowed: false, reason: `Unknown action: ${action}` };
    }
  }

  // ============================================
  // FINANCE MANAGER permissions
  // ============================================
  if (role === 'finance_manager') {
    switch (action) {
      case 'submit_request':
        return { allowed: true };

      case 'view_own_requests':
        return { allowed: true };

      case 'view_all_requests':
        // FM sees Processed (queue), Stored, weekly tally, CSV export (Section 4 table, DEFAULT-Q4)
        return { allowed: true };

      case 'mark_processed':
        return { allowed: false, reason: 'Only Admin can mark requests as Processed' };

      case 'mark_stored':
        // FM can mark Stored, but NOT their own request (separation of duties)
        // Exception: FM CAN store their own request, but system sets selfStored and requires selfReviewAck
        if (request && request.staffId === actor.id) {
          // Allowed but will be marked selfStored by system, requires acknowledgement
          return { allowed: true };
        }
        // Can only store Processed requests
        if (request && request.status !== 'Processed') {
          return { allowed: false, reason: 'Can only store Processed requests' };
        }
        return { allowed: true };

      case 'decline_request':
        return { allowed: false, reason: 'Only Admin can decline requests' };

      case 'withdraw_request':
        // FM can withdraw their own request while Requested
        if (request && request.staffId === actor.id && request.status === 'Requested') {
          return { allowed: true };
        }
        return { allowed: false, reason: 'Can only withdraw own Requested requests' };

      case 'cancel_own_request':
        // Alias for withdraw_request
        if (request && request.staffId === actor.id && request.status === 'Requested') {
          return { allowed: true };
        }
        return { allowed: false, reason: 'Can only cancel own Requested requests' };

      case 'revert_status':
        return { allowed: false, reason: 'Request status cannot be reverted' };

      case 'create_staff':
      case 'deactivate_staff':
      case 'rename_staff':
      case 'reset_staff_credential':
        // FM does NOT manage staff accounts in this version (Admin does per D-A)
        // Role changes and credential resets for Admin/FM are break-glass only
        return { allowed: false, reason: 'Finance Manager cannot manage staff accounts' };

      case 'view_fuel_settings':
      case 'manage_fuel_settings':
        return { allowed: true };

      case 'view_consumption_report':
        return { allowed: true };

      case 'view_staff_tally':
        return { allowed: true };

      case 'view_self_consumption':
        return { allowed: true };

      case 'export_csv':
        return { allowed: true };

      case 'view_audit_log':
        // DEFAULT-Q8: FM sees all
        return { allowed: true };

      case 'verify_audit_integrity':
        return { allowed: true };

      case 'bulk_process':
        return { allowed: false, reason: 'Only Admin can bulk process requests' };

      default:
        return { allowed: false, reason: `Unknown action: ${action}` };
    }
  }

  // Unknown role - deny by default
  return { allowed: false, reason: `Unknown role: ${role}` };
}

/**
 * Check if a status transition is valid (forward only, no skipping)
 */
export function isValidTransition(fromStatus: FuelRequest['status'], toStatus: FuelRequest['status']): boolean {
  const validTransitions: Record<FuelRequest['status'], FuelRequest['status'][]> = {
    Requested: ['Processed'],
    Processed: ['Stored'],
    Stored: [],
  };
  return validTransitions[fromStatus]?.includes(toStatus) ?? false;
}

/**
 * Get the next valid status for a given status
 */
export function getNextStatus(currentStatus: FuelRequest['status']): FuelRequest['status'] | null {
  const transitions: Record<FuelRequest['status'], FuelRequest['status']> = {
    Requested: 'Processed',
    Processed: 'Stored',
    Stored: 'Stored', // Stored is terminal
  };
  return transitions[currentStatus] ?? null;
}

/**
 * Check if a request can be closed (only while Requested)
 */
export function canCloseRequest(status: FuelRequest['status']): boolean {
  return status === 'Requested';
}

/**
 * Validate processing reference: 3-40 chars, trimmed
 */
export function validateProcessingRef(ref: string): { valid: boolean; error?: string } {
  const trimmed = ref.trim();
  if (trimmed.length < 3 || trimmed.length > 40) {
    return { valid: false, error: 'Processing reference must be 3-40 characters' };
  }
  return { valid: true };
}

/**
 * Validate litres released: >0, <= maxLitres, max 2 decimals
 */
export function validateLitresReleased(litres: number, maxLitres: number): { valid: boolean; error?: string } {
  if (typeof litres !== 'number' || !Number.isFinite(litres) || litres <= 0) {
    return { valid: false, error: 'Litres released must be a positive number' };
  }
  if (litres > maxLitres) {
    return { valid: false, error: `Litres released must not exceed ${maxLitres} L` };
  }
  if (!/^\d+(\.\d{1,2})?$/.test(litres.toString())) {
    return { valid: false, error: 'Litres released must have at most 2 decimal places' };
  }
  return { valid: true };
}

/**
 * Validate close note: 3-300 chars for DECLINED, optional for WITHDRAWN
 */
export function validateCloseNote(note: string | undefined, kind: 'DECLINED' | 'WITHDRAWN'): { valid: boolean; error?: string } {
  if (kind === 'DECLINED') {
    if (!note || note.trim().length < 3) {
      return { valid: false, error: 'Decline note must be at least 3 characters' };
    }
    if (note.trim().length > 300) {
      return { valid: false, error: 'Decline note must not exceed 300 characters' };
    }
  }
  return { valid: true };
}

/**
 * Check if litres released variance exceeds threshold (DEFAULT-Q11: 10%)
 */
export function checkReleaseVariance(litresRequested: number, litresReleased: number, thresholdPercent: number = 10): boolean {
  if (litresRequested <= 0) return false;
  const variance = Math.abs(litresReleased - litresRequested) / litresRequested * 100;
  return variance > thresholdPercent;
}