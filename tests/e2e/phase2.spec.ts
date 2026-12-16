import { expect, test } from '@playwright/test';
import {
  authenticate,
  createApiClient,
  csrfHeaders,
  processRequest,
  requireDemoRoles,
  submitRequest,
} from './support';

test.describe('@phase2', () => {
  test('E2E-04: wrong-role and skipped transitions are refused by the API', async ({}, testInfo) => {
    requireDemoRoles('STAFF', 'FINANCE');
    const staffApi = await createApiClient(testInfo);
    const financeApi = await createApiClient(testInfo);
    try {
      const staff = await authenticate(staffApi, 'STAFF');
      const finance = await authenticate(financeApi, 'FINANCE');
      const request = await submitRequest(staff);
      expect(request.distanceSource).toBe('MANUAL_OVERRIDE');
      expect(request.distanceOverrideReason).toBe('E2E test uses an unmapped manual route.');

      const directStore = await finance.api.patch(`/api/requests/${request.id}`, {
        headers: csrfHeaders(finance.csrfToken),
        data: {
          action: 'mark_stored',
          expectedStatus: 'Requested',
          expectedVersion: request.version,
        },
      });
      expect(directStore.ok()).toBe(false);
      const unchanged = await staff.api.get(`/api/requests/${request.id}`);
      expect((await unchanged.json()).request.status).toBe('Requested');
    } finally {
      await Promise.all([staffApi.dispose(), financeApi.dispose()]);
    }
  });

  test('E2E-05: self-processed requests require Finance Manager acknowledgement and stay out of bulk processing', async ({}, testInfo) => {
    requireDemoRoles('ADMIN', 'FINANCE');
    const adminApi = await createApiClient(testInfo);
    const financeApi = await createApiClient(testInfo);
    try {
      const admin = await authenticate(adminApi, 'ADMIN');
      const finance = await authenticate(financeApi, 'FINANCE');
      const ownRequest = await submitRequest(finance, { distanceKm: 80, litresRequested: 30 });

      const processedResponse = await processRequest(admin, ownRequest, { litresReleased: 30 });
      expect(processedResponse.status()).toBe(200);
      const processedBody = await processedResponse.json();
      expect(processedBody.request.selfProcessed).toBe(true);

      const missingAck = await finance.api.patch(`/api/requests/${ownRequest.id}`, {
        headers: csrfHeaders(finance.csrfToken),
        data: {
          action: 'mark_stored',
          expectedStatus: 'Processed',
          expectedVersion: processedBody.request.version,
          selfReviewAck: false,
        },
      });
      expect(missingAck.ok()).toBe(false);

      const stored = await finance.api.patch(`/api/requests/${ownRequest.id}`, {
        headers: csrfHeaders(finance.csrfToken),
        data: {
          action: 'mark_stored',
          expectedStatus: 'Processed',
          expectedVersion: processedBody.request.version,
          selfReviewAck: true,
        },
      });
      expect(stored.status()).toBe(200);
      expect((await stored.json()).request.selfReviewAck).toBe(true);

      const adminOwnRequest = await submitRequest(admin, { litresRequested: 25 });
      const bulkResponse = await admin.api.post('/api/requests', {
        headers: csrfHeaders(admin.csrfToken),
        data: {
          action: 'bulk_process',
          items: [{
            requestId: adminOwnRequest.id,
            expectedVersion: adminOwnRequest.version,
            processingRef: `E2E-BULK-${Date.now()}`,
            litresReleased: 25,
          }],
        },
      });
      expect(bulkResponse.ok()).toBe(true);
      expect((await bulkResponse.json()).errors[adminOwnRequest.id]).toContain('self');
    } finally {
      await Promise.all([adminApi.dispose(), financeApi.dispose()]);
    }
  });

  test('E2E-06: decline and withdrawal close requests without making them processable', async ({}, testInfo) => {
    requireDemoRoles('STAFF', 'ADMIN');
    const staffApi = await createApiClient(testInfo);
    const adminApi = await createApiClient(testInfo);
    try {
      const staff = await authenticate(staffApi, 'STAFF');
      const admin = await authenticate(adminApi, 'ADMIN');
      const declinedRequest = await submitRequest(staff);

      const adminOwnRequest = await submitRequest(admin);
      const selfDecline = await admin.api.patch(`/api/requests/${adminOwnRequest.id}`, {
        headers: csrfHeaders(admin.csrfToken),
        data: {
          action: 'decline',
          expectedStatus: 'Requested',
          expectedVersion: adminOwnRequest.version,
          closeNote: 'Admin cannot decline own request',
        },
      });
      expect(selfDecline.ok()).toBe(false);

      const decline = await admin.api.patch(`/api/requests/${declinedRequest.id}`, {
        headers: csrfHeaders(admin.csrfToken),
        data: {
          action: 'decline',
          expectedStatus: 'Requested',
          expectedVersion: declinedRequest.version,
          closeNote: 'Test request declined',
        },
      });
      expect(decline.status()).toBe(200);
      expect((await decline.json()).request.closeNote).toBe('Test request declined');

      const closedProcessAttempt = await processRequest(admin, declinedRequest);
      expect(closedProcessAttempt.ok()).toBe(false);
      const visibleToOwner = await staff.api.get(`/api/requests/${declinedRequest.id}`);
      expect((await visibleToOwner.json()).request.closedKind).toBe('DECLINED');

      const withdrawnRequest = await submitRequest(staff);
      const withdrawal = await staff.api.patch(`/api/requests/${withdrawnRequest.id}`, {
        headers: csrfHeaders(staff.csrfToken),
        data: {
          action: 'withdraw',
          expectedStatus: 'Requested',
          expectedVersion: withdrawnRequest.version,
          closeNote: 'Test trip cancelled',
        },
      });
      expect(withdrawal.status()).toBe(200);
      expect((await withdrawal.json()).request.closedKind).toBe('WITHDRAWN');
    } finally {
      await Promise.all([staffApi.dispose(), adminApi.dispose()]);
    }
  });

  test('E2E-07: processing references are unique and cannot be overwritten', async ({}, testInfo) => {
    requireDemoRoles('STAFF', 'ADMIN');
    const staffApi = await createApiClient(testInfo);
    const adminApi = await createApiClient(testInfo);
    try {
      const staff = await authenticate(staffApi, 'STAFF');
      const admin = await authenticate(adminApi, 'ADMIN');
      const first = await submitRequest(staff);
      const second = await submitRequest(staff);
      const processingRef = `E2E-UNIQUE-${Date.now()}`;

      const overRelease = await processRequest(admin, first, {
        processingRef: `${processingRef}-OVER`,
        litresReleased: first.litresRequested + 1,
      });
      expect(overRelease.ok()).toBe(false);

      const firstProcessed = await processRequest(admin, first, { processingRef });
      expect(firstProcessed.status()).toBe(200);

      const duplicateRef = await processRequest(admin, second, { processingRef });
      expect(duplicateRef.ok()).toBe(false);

      const overwriteAttempt = await admin.api.patch(`/api/requests/${first.id}`, {
        headers: csrfHeaders(admin.csrfToken),
        data: {
          action: 'mark_processed',
          expectedStatus: 'Processed',
          expectedVersion: first.version + 1,
          processingRef: `${processingRef}-CHANGED`,
          litresReleased: first.litresRequested - 1,
        },
      });
      expect(overwriteAttempt.ok()).toBe(false);
      const unchanged = await staff.api.get(`/api/requests/${first.id}`);
      expect((await unchanged.json()).request.processingRef).toBe(processingRef);
    } finally {
      await Promise.all([staffApi.dispose(), adminApi.dispose()]);
    }
  });

  test('E2E-08: concurrent processing accepts exactly one current-version update', async ({}, testInfo) => {
    requireDemoRoles('STAFF', 'ADMIN');
    const staffApi = await createApiClient(testInfo);
    const adminApi = await createApiClient(testInfo);
    try {
      const staff = await authenticate(staffApi, 'STAFF');
      const admin = await authenticate(adminApi, 'ADMIN');
      const request = await submitRequest(staff);

      const results = await Promise.all([
        processRequest(admin, request, { processingRef: `E2E-RACE-A-${Date.now()}` }),
        processRequest(admin, request, { processingRef: `E2E-RACE-B-${Date.now()}` }),
      ]);
      expect(results.filter(result => result.status() === 200)).toHaveLength(1);
      expect(results.filter(result => !result.ok())).toHaveLength(1);
    } finally {
      await Promise.all([staffApi.dispose(), adminApi.dispose()]);
    }
  });
});
