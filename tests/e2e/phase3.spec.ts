import { expect, test } from '@playwright/test';
import {
  authenticate,
  createApiClient,
  loginPage,
  processRequest,
  requireDemoRoles,
  submitRequest,
} from './support';

function customPeriod(startDate: Date, endDate: Date): string {
  return new URLSearchParams({
    action: 'consumption',
    periodType: 'custom',
    startDate: startDate.toISOString(),
    endDate: endDate.toISOString(),
  }).toString();
}

test.describe('@phase3', () => {
  test('E2E-09: report uses the inclusive processed-time period', async ({}, testInfo) => {
    requireDemoRoles('STAFF', 'ADMIN', 'FINANCE');
    const staffApi = await createApiClient(testInfo);
    const adminApi = await createApiClient(testInfo);
    const financeApi = await createApiClient(testInfo);
    try {
      const staff = await authenticate(staffApi, 'STAFF');
      const admin = await authenticate(adminApi, 'ADMIN');
      const finance = await authenticate(financeApi, 'FINANCE');
      const request = await submitRequest(staff, { distanceKm: 30, litresRequested: 20 });
      const processed = await processRequest(admin, request, { litresReleased: 18 });
      expect(processed.status()).toBe(200);
      const processedRequest = (await processed.json()).request;
      const processedAt = new Date(processedRequest.processedAt);

      const exactBoundary = await finance.api.get(
        `/api/finance?${customPeriod(processedAt, processedAt)}`
      );
      expect(exactBoundary.status()).toBe(200);
      const exactReport = (await exactBoundary.json()).report;
      expect(exactReport.fleetRow.totalLitresReleased).toBe(18);
      expect(exactReport.fleetRow.totalKm).toBe(30);

      const beforeBoundary = await finance.api.get(
        `/api/finance?${customPeriod(new Date(processedAt.getTime() - 10_000), new Date(processedAt.getTime() - 1))}`
      );
      expect(beforeBoundary.status()).toBe(200);
      expect((await beforeBoundary.json()).report.fleetRow.requests).toBe(0);
    } finally {
      await Promise.all([staffApi.dispose(), adminApi.dispose(), financeApi.dispose()]);
    }
  });

  test('E2E-10: consumption report and weekly tally reflect requested and released quantities', async ({}, testInfo) => {
    requireDemoRoles('STAFF', 'ADMIN', 'FINANCE');
    const staffApi = await createApiClient(testInfo);
    const adminApi = await createApiClient(testInfo);
    const financeApi = await createApiClient(testInfo);
    try {
      const staff = await authenticate(staffApi, 'STAFF');
      const admin = await authenticate(adminApi, 'ADMIN');
      const finance = await authenticate(financeApi, 'FINANCE');
      const start = new Date(Date.now() - 60_000);
      const end = new Date(Date.now() + 60_000);
      const periodQuery = customPeriod(start, end);
      const baselineResponse = await finance.api.get(`/api/finance?${periodQuery}`);
      expect(baselineResponse.status()).toBe(200);
      const baseline = (await baselineResponse.json()).report.fleetRow;
      const week = new Date().toISOString();
      const baselineTallyResponse = await finance.api.get(`/api/finance?action=tally&week=${encodeURIComponent(week)}`);
      expect(baselineTallyResponse.status()).toBe(200);
      const sumTally = (rows: Array<{ totalLitresRequested: number; totalLitresReleased: number }>) =>
        rows.reduce((totals, row) => ({
          requested: totals.requested + row.totalLitresRequested,
          released: totals.released + row.totalLitresReleased,
        }), { requested: 0, released: 0 });
      const baselineTally = sumTally((await baselineTallyResponse.json()).tally);

      const request = await submitRequest(staff, { distanceKm: 60, litresRequested: 27 });
      const processed = await processRequest(admin, request, { litresReleased: 23 });
      expect(processed.status()).toBe(200);

      const reportResponse = await finance.api.get(`/api/finance?${periodQuery}`);
      expect(reportResponse.status()).toBe(200);
      const report = (await reportResponse.json()).report;
      expect(report.fleetRow.totalLitresRequested - baseline.totalLitresRequested).toBe(27);
      expect(report.fleetRow.totalLitresReleased - baseline.totalLitresReleased).toBe(23);
      expect(report.fleetRow.totalKm - baseline.totalKm).toBe(60);
      expect(report.fleetRow.lkm).toBeCloseTo(23 / 60, 8);

      const tallyResponse = await finance.api.get(`/api/finance?action=tally&week=${encodeURIComponent(week)}`);
      expect(tallyResponse.status()).toBe(200);
      const tally = sumTally((await tallyResponse.json()).tally);
      expect(tally.requested - baselineTally.requested).toBe(27);
      expect(tally.released - baselineTally.released).toBe(23);
    } finally {
      await Promise.all([staffApi.dispose(), adminApi.dispose(), financeApi.dispose()]);
    }
  });

  test('E2E-11: CSV export neutralises formulas and records the export in audit', async ({}, testInfo) => {
    requireDemoRoles('STAFF', 'FINANCE');
    const staffApi = await createApiClient(testInfo);
    const financeApi = await createApiClient(testInfo);
    try {
      const staff = await authenticate(staffApi, 'STAFF');
      const finance = await authenticate(financeApi, 'FINANCE');
      const marker = `=E2EFORMULA${Date.now()}`;
      await submitRequest(staff, { from: marker, to: 'E2E-CSV-DEST' });

      const exported = await finance.api.get(`/api/finance?action=export&week=${encodeURIComponent(new Date().toISOString())}`);
      expect(exported.status()).toBe(200);
      const exportBody = await exported.json();
      const csv = exportBody.csv as string;
      expect(csv).toContain(`'${marker}`);
      expect(exportBody.filename).toContain('fuel-requisition');

      const auditResponse = await finance.api.get('/api/finance?action=audit');
      expect(auditResponse.status()).toBe(200);
      const audit = (await auditResponse.json()).audit.items;
      expect(audit.some((entry: { action: string }) => entry.action === 'EXPORT_CSV')).toBe(true);
    } finally {
      await Promise.all([staffApi.dispose(), financeApi.dispose()]);
    }
  });

  test('E2E-12: request locations render markup as text, not executable HTML', async ({ page }) => {
    requireDemoRoles('STAFF');
    await loginPage(page, 'STAFF');
    const payload = '<script>document.body.dataset.e2eXss="executed"</script>';
    await page.route('**/api/geoapify/places**', route => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ places: [] }),
    }));
    await page.getByLabel('From location').fill(payload);
    await page.getByRole('button', { name: 'Use typed location for manual distance' }).click();
    await page.getByLabel('To location').fill('<img src=x onerror="document.body.dataset.e2eXss=\'executed\'">');
    await page.getByRole('button', { name: 'Use typed location for manual distance' }).click();
    await page.getByLabel('Manual distance (km) *').fill('40');
    await page.getByLabel('Reason for manual distance *').fill('Testing safe text rendering.');
    await page.getByLabel('Fuel Requested (L) *').fill('20');
    await page.getByRole('button', { name: 'Submit Requisition' }).click();
    await expect(page.getByText('Requisition submitted successfully!')).toBeVisible();

    await page.reload();
    await page.getByRole('button', { name: 'My Requests' }).click();
    await expect(page.getByRole('row').filter({ hasText: payload })).toBeVisible();
    await expect(page.locator('script').filter({ hasText: 'document.body.dataset.e2eXss' })).toHaveCount(0);
    await expect(page.locator('img[src="x"]')).toHaveCount(0);
    expect(await page.locator('body').getAttribute('data-e2eXss')).toBeNull();
  });

  test('E2E-13: a different staff account cannot retrieve another person’s request', async ({}, testInfo) => {
    requireDemoRoles('STAFF', 'OTHER_STAFF');
    const ownerApi = await createApiClient(testInfo);
    const otherApi = await createApiClient(testInfo);
    try {
      const owner = await authenticate(ownerApi, 'STAFF');
      const other = await authenticate(otherApi, 'OTHER_STAFF');
      const request = await submitRequest(owner);
      const response = await other.api.get(`/api/requests/${request.id}`);
      expect(response.status()).toBe(404);
      expect(await response.text()).not.toContain(request.reference);
    } finally {
      await Promise.all([ownerApi.dispose(), otherApi.dispose()]);
    }
  });

  test('E2E-14: request actions are audited and the audit hash chain verifies', async ({}, testInfo) => {
    requireDemoRoles('STAFF', 'ADMIN', 'FINANCE');
    const staffApi = await createApiClient(testInfo);
    const adminApi = await createApiClient(testInfo);
    const financeApi = await createApiClient(testInfo);
    try {
      const staff = await authenticate(staffApi, 'STAFF');
      const admin = await authenticate(adminApi, 'ADMIN');
      const finance = await authenticate(financeApi, 'FINANCE');
      const request = await submitRequest(staff);
      const processed = await processRequest(admin, request);
      expect(processed.status()).toBe(200);

      const auditResponse = await finance.api.get('/api/finance?action=audit&pageSize=100');
      expect(auditResponse.status()).toBe(200);
      const events = (await auditResponse.json()).audit.items as Array<{
        requestId: string;
        action: string;
        actorId: string;
        actorRole: string;
        outcome: string;
        correlationId: string;
      }>;
      for (const action of ['REQUEST_CREATED', 'REQUEST_PROCESSED']) {
        expect(events.some(event =>
          event.requestId === request.id &&
          event.action === action &&
          event.actorId &&
          event.actorRole &&
          event.outcome === 'ALLOWED' &&
          event.correlationId
        )).toBe(true);
      }

      const verification = await finance.api.get('/api/finance?action=verify-audit');
      expect(verification.status()).toBe(200);
      expect((await verification.json()).valid).toBe(true);
    } finally {
      await Promise.all([staffApi.dispose(), adminApi.dispose(), financeApi.dispose()]);
    }
  });
});
