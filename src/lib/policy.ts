/**
 * Policy layer - central authorization function
 * Following spec Section 3 and Section 10 (deny by default, check on server)
 * Updated: Finance Manager is the ONLY admin role (no separate Administrator)
 */

import type { User, UserRole, Action, Resource, CanResult, FuelRequest } from '@/types';

/**
 * Central authorization function - MUST be called by Store on every operation
 * Hiding a button is never the control; this function is the control.
 */
export function can(actor: User | null, action: Action, resource?: Resource, request?: FuelRequest): CanResult {
  // No actor = no permissions
  if (!actor) {
    return { allowed: false, reason: 'Authentication required' };
  }

  const { role } = actor;

  // Staff permissions
  if (role === 'staff') {
    switch (action) {
      case 'submit_request':
        return { allowed: true };
      case 'view_own_requests':
        return { allowed: true };
      case 'view_all_requests':
        return { allowed: false, reason: 'Staff cannot view all requests' };
      case 'advance_status':
        return { allowed: false, reason: 'Staff cannot advance request status' };
      case 'revert_status':
        return { allowed: false, reason: 'Staff cannot revert request status' };
      case 'cancel_own_request':
        // Staff can cancel their own request while it's still Requested
        if (request && request.staffId === actor.id && request.status === 'Requested') {
          return { allowed: true };
        }
        return { allowed: false, reason: 'Can only cancel own Requested requests' };
      case 'export_csv':
        return { allowed: false, reason: 'Staff cannot export CSV' };
      case 'manage_staff':
        return { allowed: false, reason: 'Staff cannot manage staff register' };
      case 'view_audit_log':
        return { allowed: false, reason: 'Staff cannot view audit log' };
      default:
        return { allowed: false, reason: `Unknown action: ${action}` };
    }
  }

  // Finance Manager permissions (also acts as administrator)
  if (role === 'finance_manager') {
    switch (action) {
      case 'submit_request':
        return { allowed: true };
      case 'view_own_requests':
        return { allowed: true };
      case 'view_all_requests':
        return { allowed: true };
      case 'advance_status':
        // Finance Manager can advance, but NOT their own requests (separation of duties)
        // Interim rule: requests raised by finance are marked and recorded in audit trail
        if (request && request.staffId === actor.id) {
          return { allowed: false, reason: 'Cannot advance own request - separation of duties' };
        }
        return { allowed: true };
      case 'revert_status':
        // Finance Manager can revert one step with reason (D2)
        if (request && request.staffId === actor.id) {
          return { allowed: false, reason: 'Cannot revert own request - separation of duties' };
        }
        return { allowed: true };
      case 'cancel_own_request':
        // Finance Manager can cancel their own request while Requested
        if (request && request.staffId === actor.id && request.status === 'Requested') {
          return { allowed: true };
        }
        return { allowed: false, reason: 'Can only cancel own Requested requests' };
      case 'export_csv':
        return { allowed: true };
      case 'manage_staff':
        // Finance Manager manages staff register and credential resets
        return { allowed: true };
      case 'view_audit_log':
        return { allowed: true };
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