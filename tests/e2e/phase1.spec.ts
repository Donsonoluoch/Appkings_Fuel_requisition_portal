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
  await page.route('**/api/geoapify/places**', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ places: [] }),
  }));
  await page.getByLabel('From location').fill('Nairobi test origin');
  await page.getByRole('button', { name: 'Use typed location for manual distance' }).click();
  await page.getByLabel('To location').fill('Naivasha test destination');
  await page.getByRole('button', { name: 'Use typed location for manual distance' }).click();
  await page.getByLabel('Manual distance (km) *').fill('90');
  await page.getByLabel('Reason for manual distance *').fill('E2E request uses manual routing.');
  await page.getByLabel('Fuel Requested (L) *').fill('50');
  await page.locator('form').getByRole('button', { name: 'Submit Requisition' }).click();

  const successMessage = page.getByRole('status').filter({ hasText: 'Requisition submitted successfully!' });
  await expect(successMessage).toBeVisible();
  const reference = await successMessage.locator('strong').innerText();
  expect(reference).toMatch(/^FR-\d{8}-[A-Z0-9]{8}$/);
  return reference;
}

test.describe('@phase1 @smoke', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await page.waitForURL('**/staff');
    await expect(page.getByRole('heading', { name: 'New Fuel Requisition' })).toBeVisible();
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
    const submitButton = form.getByRole('button', { name: 'Submit Requisition' });

    await submitButton.click();
    await expect(page.getByText('Select or enter both route locations')).toBeVisible();
    await expect(page.getByText('Calculate a route or enter a manual distance')).toBeVisible();
    await expect(page.getByText('This is a required question')).toBeVisible();

    await page.route('**/api/geoapify/places**', route => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ places: [] }),
    }));
    await page.getByLabel('From location').fill('Test origin');
    await page.getByRole('button', { name: 'Use typed location for manual distance' }).click();
    await page.getByLabel('To location').fill('Test destination');
    await page.getByRole('button', { name: 'Use typed location for manual distance' }).click();
    await page.getByLabel('Manual distance (km) *').fill('90.123');
    await page.getByLabel('Reason for manual distance *').fill('Testing decimal validation.');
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