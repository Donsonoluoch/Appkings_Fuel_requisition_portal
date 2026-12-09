import { randomInt } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { request as playwrightRequest } from '@playwright/test';
import {
  authenticate,
  createApiClient,
  loginPage,
  requireDemoRoles,
  submitRequest,
} from './support';

test.describe('@phase5', () => {
  test('E2E-17: public pages expose the required browser security headers', async ({ request, baseURL }) => {
    const response = await request.get(`${baseURL}/login`);
    const headers = response.headers();
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['referrer-policy']).toBeTruthy();
    expect(headers['content-security-policy']).toMatch(/frame-ancestors/i);
  });

  test('E2E-17: untrusted origins are not granted cross-origin API access', async ({ request, baseURL }) => {
    const response = await request.get(`${baseURL}/api/auth/me`, {
      headers: { origin: 'https://invalid.example' },
    });
    expect(response.headers()['access-control-allow-origin']).not.toBe('https://invalid.example');
  });

  test('E2E-17: authentication throttles repeated attempts from one client IP', async ({ baseURL }) => {
    const api = await playwrightRequest.newContext({
      baseURL,
      extraHTTPHeaders: {
        origin: baseURL ?? 'http://localhost:3000',
        'x-forwarded-for': `198.18.${randomInt(0, 256)}.${randomInt(1, 255)}`,
      },
    });
    try {
      let throttledResponse;
      for (let attempt = 0; attempt < 31; attempt += 1) {
        throttledResponse = await api.post('/api/auth/login', {
          data: { payrollNumber: 'PFN ASL - P987', password: 'E2E-unknown-password' },
        });
      }
      expect(throttledResponse?.status()).toBe(429);
      expect(await throttledResponse?.json()).toEqual({
        error: 'Payroll number or password not recognised',
      });
    } finally {
      await api.dispose();
    }
  });

  test('E2E-18: production-only demo-data and prototype-switcher checks', async () => {
    test.skip(
      true,
      'Requires a separate production build and bundle-inspection test; not yet implemented'
    );
  });

  test('E2E-19: runtime database role cannot perform destructive writes', async () => {
    test.skip(
      true,
      'Requires a safe, read-only privilege probe against the verified dedicated Neon E2E runtime role'
    );
  });

  test('E2E-20: Staff receive no other-person request, roster, report, or audit data', async ({}, testInfo) => {
    requireDemoRoles('STAFF', 'OTHER_STAFF', 'ADMIN');
    const staffApi = await createApiClient(testInfo);
    const otherStaffApi = await createApiClient(testInfo);
    const adminApi = await createApiClient(testInfo);
    try {
      const staff = await authenticate(staffApi, 'STAFF');
      const otherStaff = await authenticate(otherStaffApi, 'OTHER_STAFF');
      const admin = await authenticate(adminApi, 'ADMIN');
      const request = await submitRequest(staff);

      const privateRequest = await otherStaff.api.get(`/api/requests/${request.id}`);
      expect(privateRequest.status()).toBe(404);
      for (const action of ['consumption', 'audit']) {
        const restricted = await otherStaff.api.get(`/api/finance?action=${action}`);
        expect(restricted.status()).toBe(403);
      }

      const staffRoster = await otherStaff.api.get('/api/admin');
      expect(staffRoster.status()).toBe(403);

      const adminRoster = await admin.api.get('/api/admin');
      expect(adminRoster.status()).toBe(200);
      const roster = (await adminRoster.json()).staff as Array<{ role: string }>;
      expect(roster.length).toBeGreaterThan(0);
      expect(roster.every(member => member.role === 'staff')).toBe(true);
    } finally {
      await Promise.all([staffApi.dispose(), otherStaffApi.dispose(), adminApi.dispose()]);
    }
  });

  test('E2E-21: staff request form works at phone width and remains keyboard accessible', async ({ page }) => {
    requireDemoRoles('STAFF');
    await page.setViewportSize({ width: 360, height: 800 });
    await loginPage(page, 'STAFF');

    await expect(page.getByRole('heading', { name: 'New Fuel Request' })).toBeVisible();
    await expect(page.getByLabel('Expected Distance (km) *')).toBeVisible();
    await expect(page.getByLabel('Fuel Requested (L) *')).toBeVisible();
    const hasHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(hasHorizontalOverflow).toBe(false);

    await page.keyboard.press('Tab');
    await expect(page.locator(':focus')).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(page.locator(':focus')).toBeVisible();
  });
});
