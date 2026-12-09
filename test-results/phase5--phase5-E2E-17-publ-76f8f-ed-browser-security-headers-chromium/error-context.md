# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: phase5.spec.ts >> @phase5 >> E2E-17: public pages expose the required browser security headers
- Location: tests\e2e\phase5.spec.ts:13:3

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: "nosniff"
Received: undefined
```

# Test source

```ts
  1   | import { randomInt } from 'node:crypto';
  2   | import { expect, test } from '@playwright/test';
  3   | import { request as playwrightRequest } from '@playwright/test';
  4   | import {
  5   |   authenticate,
  6   |   createApiClient,
  7   |   loginPage,
  8   |   requireDemoRoles,
  9   |   submitRequest,
  10  | } from './support';
  11  | 
  12  | test.describe('@phase5', () => {
  13  |   test('E2E-17: public pages expose the required browser security headers', async ({ request, baseURL }) => {
  14  |     const response = await request.get(`${baseURL}/login`);
  15  |     const headers = response.headers();
> 16  |     expect(headers['x-content-type-options']).toBe('nosniff');
      |                                               ^ Error: expect(received).toBe(expected) // Object.is equality
  17  |     expect(headers['referrer-policy']).toBeTruthy();
  18  |     expect(headers['content-security-policy']).toMatch(/frame-ancestors/i);
  19  |   });
  20  | 
  21  |   test('E2E-17: untrusted origins are not granted cross-origin API access', async ({ request, baseURL }) => {
  22  |     const response = await request.get(`${baseURL}/api/auth/me`, {
  23  |       headers: { origin: 'https://invalid.example' },
  24  |     });
  25  |     expect(response.headers()['access-control-allow-origin']).not.toBe('https://invalid.example');
  26  |   });
  27  | 
  28  |   test('E2E-17: authentication throttles repeated attempts from one client IP', async ({ baseURL }) => {
  29  |     const api = await playwrightRequest.newContext({
  30  |       baseURL,
  31  |       extraHTTPHeaders: {
  32  |         origin: baseURL ?? 'http://localhost:3000',
  33  |         'x-forwarded-for': `198.18.${randomInt(0, 256)}.${randomInt(1, 255)}`,
  34  |       },
  35  |     });
  36  |     try {
  37  |       let throttledResponse;
  38  |       for (let attempt = 0; attempt < 31; attempt += 1) {
  39  |         throttledResponse = await api.post('/api/auth/login', {
  40  |           data: { payrollNumber: 'PFN ASL - P987', password: 'E2E-unknown-password' },
  41  |         });
  42  |       }
  43  |       expect(throttledResponse?.status()).toBe(429);
  44  |       expect(await throttledResponse?.json()).toEqual({
  45  |         error: 'Payroll number or password not recognised',
  46  |       });
  47  |     } finally {
  48  |       await api.dispose();
  49  |     }
  50  |   });
  51  | 
  52  |   test('E2E-18: production-only demo-data and prototype-switcher checks', async () => {
  53  |     test.skip(
  54  |       true,
  55  |       'Requires a separate production build and bundle-inspection test; not yet implemented'
  56  |     );
  57  |   });
  58  | 
  59  |   test('E2E-19: runtime database role cannot perform destructive writes', async () => {
  60  |     test.skip(
  61  |       true,
  62  |       'Requires a safe, read-only privilege probe against the verified dedicated Neon E2E runtime role'
  63  |     );
  64  |   });
  65  | 
  66  |   test('E2E-20: Staff receive no other-person request, roster, report, or audit data', async ({}, testInfo) => {
  67  |     requireDemoRoles('STAFF', 'OTHER_STAFF', 'ADMIN');
  68  |     const staffApi = await createApiClient(testInfo);
  69  |     const otherStaffApi = await createApiClient(testInfo);
  70  |     const adminApi = await createApiClient(testInfo);
  71  |     try {
  72  |       const staff = await authenticate(staffApi, 'STAFF');
  73  |       const otherStaff = await authenticate(otherStaffApi, 'OTHER_STAFF');
  74  |       const admin = await authenticate(adminApi, 'ADMIN');
  75  |       const request = await submitRequest(staff);
  76  | 
  77  |       const privateRequest = await otherStaff.api.get(`/api/requests/${request.id}`);
  78  |       expect(privateRequest.status()).toBe(404);
  79  |       for (const action of ['consumption', 'audit']) {
  80  |         const restricted = await otherStaff.api.get(`/api/finance?action=${action}`);
  81  |         expect(restricted.status()).toBe(403);
  82  |       }
  83  | 
  84  |       const staffRoster = await otherStaff.api.get('/api/admin');
  85  |       expect(staffRoster.status()).toBe(403);
  86  | 
  87  |       const adminRoster = await admin.api.get('/api/admin');
  88  |       expect(adminRoster.status()).toBe(200);
  89  |       const roster = (await adminRoster.json()).staff as Array<{ role: string }>;
  90  |       expect(roster.length).toBeGreaterThan(0);
  91  |       expect(roster.every(member => member.role === 'staff')).toBe(true);
  92  |     } finally {
  93  |       await Promise.all([staffApi.dispose(), otherStaffApi.dispose(), adminApi.dispose()]);
  94  |     }
  95  |   });
  96  | 
  97  |   test('E2E-21: staff request form works at phone width and remains keyboard accessible', async ({ page }) => {
  98  |     requireDemoRoles('STAFF');
  99  |     await page.setViewportSize({ width: 360, height: 800 });
  100 |     await loginPage(page, 'STAFF');
  101 | 
  102 |     await expect(page.getByRole('heading', { name: 'New Fuel Request' })).toBeVisible();
  103 |     await expect(page.getByLabel('Expected Distance (km) *')).toBeVisible();
  104 |     await expect(page.getByLabel('Fuel Requested (L) *')).toBeVisible();
  105 |     const hasHorizontalOverflow = await page.evaluate(
  106 |       () => document.documentElement.scrollWidth > window.innerWidth
  107 |     );
  108 |     expect(hasHorizontalOverflow).toBe(false);
  109 | 
  110 |     await page.keyboard.press('Tab');
  111 |     await expect(page.locator(':focus')).toBeVisible();
  112 |     await page.keyboard.press('Tab');
  113 |     await expect(page.locator(':focus')).toBeVisible();
  114 |   });
  115 | });
  116 | 
```