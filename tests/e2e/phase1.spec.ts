import { expect, test } from '@playwright/test';

const actorCookie = 'prototype_actor_id';

async function switchActor(page: import('@playwright/test').Page, actorId: string) {
  await page.context().addCookies([{
    name: actorCookie,
    value: actorId,
    url: new URL(page.url()).origin,
  }]);
}

// Get the current actor cookie value from browser context
async function getActorCookie(page: import('@playwright/test').Page): Promise<string> {
  const cookies = await page.context().cookies();
  const cookie = cookies.find(c => c.name === actorCookie);
  return cookie?.value ?? 'DEMO-001';
}

// Make API requests with the actor cookie in headers
async function apiGet(page: import('@playwright/test').Page, url: string) {
  const actorId = await getActorCookie(page);
  return page.request.get(url, {
    headers: { 'Cookie': `${actorCookie}=${actorId}` }
  });
}

async function apiPatch(page: import('@playwright/test').Page, url: string, data: unknown) {
  const actorId = await getActorCookie(page);
  return page.request.patch(url, {
    data,
    headers: { 'Cookie': `${actorCookie}=${actorId}` }
  });
}

async function submitRequest(page: import('@playwright/test').Page) {
  await page.getByLabel('From (optional)').fill('Nairobi');
  await page.getByLabel('To (optional)').fill('Naivasha');
  await page.getByLabel('Expected Distance (km) *').fill('90');
  await page.getByLabel('Fuel Requested (L) *').fill('50');
  await page.locator('form').getByRole('button', { name: 'Submit Request' }).click();

  // Use first matching status element (the success message, not the rendering indicator)
  const successMessage = page.getByRole('status').first();
  await expect(successMessage).toContainText('Request submitted successfully!');
  const reference = await successMessage.locator('strong').innerText();
  expect(reference).toMatch(/^FR-\d{8}-\d{3}$/);
  return reference;
}

test.describe('@phase1 @smoke', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await page.waitForURL('**/staff');
    await expect(page.getByRole('heading', { name: 'New Fuel Request' })).toBeVisible();
  });

  test('E2E-01: staff submits, Admin processes, and Finance Manager stores', async ({ page }) => {
    const reference = await submitRequest(page);

    await page.getByRole('button', { name: 'My Requests' }).click();
    const staffRow = page.getByRole('row').filter({ hasText: reference });
    await expect(staffRow).toBeVisible();
    await expect(staffRow).toContainText('Requested');

    const requestResponse = await apiGet(page, '/api/requests');
    expect(requestResponse.ok()).toBeTruthy();
    const requestList = await requestResponse.json();
    const request = requestList.items.find((item: { reference: string }) => item.reference === reference);
    expect(request).toBeDefined();

    await switchActor(page, 'DEMO-009'); // Admin: James Mwangi
    const processedResponse = await apiPatch(page, `/api/requests/${request.id}`, {
      action: 'mark_processed',
      expectedStatus: 'Requested',
      expectedVersion: request.version,
      processingRef: `E2E-${Date.now()}`,
      litresReleased: 48,
    });
    expect(processedResponse.ok()).toBeTruthy();

    await switchActor(page, 'DEMO-010'); // Finance Manager: Kevin Cheruiyot
    await page.goto('/finance');
    await page.getByRole('button', { name: 'Status Board' }).click();
    const financeRow = page.getByRole('row').filter({ hasText: reference });
    await expect(financeRow).toBeVisible();
    await financeRow.getByRole('button', { name: 'Mark Stored' }).click();
    await expect(financeRow).toContainText('Stored');
  });

  test('E2E-02: required and decimal validation messages are shown', async ({ page }) => {
    const form = page.locator('form');
    const submitButton = form.getByRole('button', { name: 'Submit Request' });

    await submitButton.click();
    await expect(page.getByText('This is a required question').first()).toBeVisible();
    await expect(page.getByText('This is a required question')).toHaveCount(2);

    await page.getByLabel('Expected Distance (km) *').fill('90.123');
    await page.getByLabel('Fuel Requested (L) *').fill('50');
    await submitButton.click();
    await expect(page.getByText('Distance must have at most 2 decimal places')).toBeVisible();
  });

  test("E2E-03: users cannot view or process another staff member's request", async ({ page }) => {
    const reference = await submitRequest(page);
    const requestListResponse = await apiGet(page, '/api/requests');
    const requestList = await requestListResponse.json();
    const request = requestList.items.find((item: { reference: string }) => item.reference === reference);
    expect(request).toBeDefined();

    await switchActor(page, 'DEMO-002');
    const hiddenRequestResponse = await apiGet(page, `/api/requests/${request.id}`);
    expect(hiddenRequestResponse.status()).toBe(404);

    await switchActor(page, 'DEMO-010'); // Finance Manager: Kevin Cheruiyot
    const unauthorizedProcessResponse = await apiPatch(page, `/api/requests/${request.id}`, {
      action: 'advance',
      expectedStatus: 'Requested',
      expectedVersion: request.version,
    });
    expect(unauthorizedProcessResponse.status()).toBe(403);
  });
});