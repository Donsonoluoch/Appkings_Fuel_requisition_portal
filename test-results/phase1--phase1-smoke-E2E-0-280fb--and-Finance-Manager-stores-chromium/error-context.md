# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: phase1.spec.ts >> @phase1 @smoke >> E2E-01: staff submits, Admin processes, and Finance Manager stores
- Location: tests\e2e\phase1.spec.ts:65:3

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByRole('heading', { name: 'New Fuel Requisition' })
Expected: visible
Timeout: 5000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" getByRole('heading', { name: 'New Fuel Requisition' }) with timeout 5000ms
  - waiting for getByRole('heading', { name: 'New Fuel Requisition' })

```

```yaml
- img
- heading "This page couldn’t load" [level=1]
- paragraph: A server error occurred. Reload to try again.
- button "Reload"
- paragraph: ERROR 2185712545
```

# Test source

```ts
  1   | import { expect, test } from '@playwright/test';
  2   | 
  3   | const actorCookie = 'prototype_actor_id';
  4   | 
  5   | async function switchActor(page: import('@playwright/test').Page, actorId: string) {
  6   |   await page.context().addCookies([{
  7   |     name: actorCookie,
  8   |     value: actorId,
  9   |     url: new URL(page.url()).origin,
  10  |   }]);
  11  | }
  12  | 
  13  | // Get the current actor cookie value from browser context
  14  | async function getActorCookie(page: import('@playwright/test').Page): Promise<string> {
  15  |   const cookies = await page.context().cookies();
  16  |   const cookie = cookies.find(c => c.name === actorCookie);
  17  |   return cookie?.value ?? 'DEMO-001';
  18  | }
  19  | 
  20  | // Make API requests with the actor cookie in headers
  21  | async function apiGet(page: import('@playwright/test').Page, url: string) {
  22  |   const actorId = await getActorCookie(page);
  23  |   return page.request.get(url, {
  24  |     headers: { 'Cookie': `${actorCookie}=${actorId}` }
  25  |   });
  26  | }
  27  | 
  28  | async function apiPatch(page: import('@playwright/test').Page, url: string, data: unknown) {
  29  |   const actorId = await getActorCookie(page);
  30  |   return page.request.patch(url, {
  31  |     data,
  32  |     headers: { 'Cookie': `${actorCookie}=${actorId}` }
  33  |   });
  34  | }
  35  | 
  36  | async function submitRequest(page: import('@playwright/test').Page) {
  37  |   await page.route('**/api/geoapify/places**', route => route.fulfill({
  38  |     status: 200,
  39  |     contentType: 'application/json',
  40  |     body: JSON.stringify({ places: [] }),
  41  |   }));
  42  |   await page.getByLabel('From location').fill('Nairobi test origin');
  43  |   await page.getByRole('button', { name: 'Use typed location for manual distance' }).click();
  44  |   await page.getByLabel('To location').fill('Naivasha test destination');
  45  |   await page.getByRole('button', { name: 'Use typed location for manual distance' }).click();
  46  |   await page.getByLabel('Manual distance (km) *').fill('90');
  47  |   await page.getByLabel('Reason for manual distance *').fill('E2E request uses manual routing.');
  48  |   await page.getByLabel('Fuel Requested (L) *').fill('50');
  49  |   await page.locator('form').getByRole('button', { name: 'Submit Requisition' }).click();
  50  | 
  51  |   const successMessage = page.getByRole('status').filter({ hasText: 'Requisition submitted successfully!' });
  52  |   await expect(successMessage).toBeVisible();
  53  |   const reference = await successMessage.locator('strong').innerText();
  54  |   expect(reference).toMatch(/^FR-\d{8}-[A-Z0-9]{8}$/);
  55  |   return reference;
  56  | }
  57  | 
  58  | test.describe('@phase1 @smoke', () => {
  59  |   test.beforeEach(async ({ page }) => {
  60  |     await page.goto('/');
  61  |     await page.waitForURL('**/staff');
> 62  |     await expect(page.getByRole('heading', { name: 'New Fuel Requisition' })).toBeVisible();
      |                                                                               ^ Error: expect(locator).toBeVisible() failed
  63  |   });
  64  | 
  65  |   test('E2E-01: staff submits, Admin processes, and Finance Manager stores', async ({ page }) => {
  66  |     const reference = await submitRequest(page);
  67  | 
  68  |     await page.getByRole('button', { name: 'My Requests' }).click();
  69  |     const staffRow = page.getByRole('row').filter({ hasText: reference });
  70  |     await expect(staffRow).toBeVisible();
  71  |     await expect(staffRow).toContainText('Requested');
  72  | 
  73  |     const requestResponse = await apiGet(page, '/api/requests');
  74  |     expect(requestResponse.ok()).toBeTruthy();
  75  |     const requestList = await requestResponse.json();
  76  |     const request = requestList.items.find((item: { reference: string }) => item.reference === reference);
  77  |     expect(request).toBeDefined();
  78  | 
  79  |     await switchActor(page, 'DEMO-009'); // Admin: James Mwangi
  80  |     const processedResponse = await apiPatch(page, `/api/requests/${request.id}`, {
  81  |       action: 'mark_processed',
  82  |       expectedStatus: 'Requested',
  83  |       expectedVersion: request.version,
  84  |       processingRef: `E2E-${Date.now()}`,
  85  |       litresReleased: 48,
  86  |     });
  87  |     expect(processedResponse.ok()).toBeTruthy();
  88  | 
  89  |     await switchActor(page, 'DEMO-010'); // Finance Manager: Kevin Cheruiyot
  90  |     await page.goto('/finance');
  91  |     await page.getByRole('button', { name: 'Status Board' }).click();
  92  |     const financeRow = page.getByRole('row').filter({ hasText: reference });
  93  |     await expect(financeRow).toBeVisible();
  94  |     await financeRow.getByRole('button', { name: 'Mark Stored' }).click();
  95  |     await expect(financeRow).toContainText('Stored');
  96  |   });
  97  | 
  98  |   test('E2E-02: required and decimal validation messages are shown', async ({ page }) => {
  99  |     const form = page.locator('form');
  100 |     const submitButton = form.getByRole('button', { name: 'Submit Requisition' });
  101 | 
  102 |     await submitButton.click();
  103 |     await expect(page.getByText('Select or enter both route locations')).toBeVisible();
  104 |     await expect(page.getByText('Calculate a route or enter a manual distance')).toBeVisible();
  105 |     await expect(page.getByText('This is a required question')).toBeVisible();
  106 | 
  107 |     await page.route('**/api/geoapify/places**', route => route.fulfill({
  108 |       status: 200,
  109 |       contentType: 'application/json',
  110 |       body: JSON.stringify({ places: [] }),
  111 |     }));
  112 |     await page.getByLabel('From location').fill('Test origin');
  113 |     await page.getByRole('button', { name: 'Use typed location for manual distance' }).click();
  114 |     await page.getByLabel('To location').fill('Test destination');
  115 |     await page.getByRole('button', { name: 'Use typed location for manual distance' }).click();
  116 |     await page.getByLabel('Manual distance (km) *').fill('90.123');
  117 |     await page.getByLabel('Reason for manual distance *').fill('Testing decimal validation.');
  118 |     await page.getByLabel('Fuel Requested (L) *').fill('50');
  119 |     await submitButton.click();
  120 |     await expect(page.getByText('Distance must have at most 2 decimal places')).toBeVisible();
  121 |   });
  122 | 
  123 |   test("E2E-03: users cannot view or process another staff member's request", async ({ page }) => {
  124 |     const reference = await submitRequest(page);
  125 |     const requestListResponse = await apiGet(page, '/api/requests');
  126 |     const requestList = await requestListResponse.json();
  127 |     const request = requestList.items.find((item: { reference: string }) => item.reference === reference);
  128 |     expect(request).toBeDefined();
  129 | 
  130 |     await switchActor(page, 'DEMO-002');
  131 |     const hiddenRequestResponse = await apiGet(page, `/api/requests/${request.id}`);
  132 |     expect(hiddenRequestResponse.status()).toBe(404);
  133 | 
  134 |     await switchActor(page, 'DEMO-010'); // Finance Manager: Kevin Cheruiyot
  135 |     const unauthorizedProcessResponse = await apiPatch(page, `/api/requests/${request.id}`, {
  136 |       action: 'advance',
  137 |       expectedStatus: 'Requested',
  138 |       expectedVersion: request.version,
  139 |     });
  140 |     expect(unauthorizedProcessResponse.status()).toBe(403);
  141 |   });
  142 | });
```