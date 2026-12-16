import { randomInt } from 'node:crypto';
import {
  expect,
  request,
  test,
  type APIRequestContext,
  type APIResponse,
  type Page,
  type TestInfo,
} from '@playwright/test';

export type DemoRole = 'STAFF' | 'OTHER_STAFF' | 'ADMIN' | 'FINANCE';

export interface DemoCredentials {
  payrollNumber: string;
  password: string;
}

export interface AuthenticatedClient {
  api: APIRequestContext;
  csrfToken: string;
}

export interface RequestRecord {
  id: string;
  reference: string;
  staffId: string;
  status: 'Requested' | 'Processed' | 'Stored';
  version: number;
  litresRequested: number;
  litresReleased?: number;
  distanceSource?: 'GEOAPIFY_ROUTE' | 'MANUAL_OVERRIDE' | 'LEGACY_MANUAL';
  distanceOverrideReason?: string;
}

const credentialVariables: Record<DemoRole, [string, string]> = {
  STAFF: ['E2E_DEMO_PAYROLL', 'E2E_DEMO_PASSWORD'],
  OTHER_STAFF: ['E2E_DEMO_OTHER_PAYROLL', 'E2E_DEMO_OTHER_PASSWORD'],
  ADMIN: ['E2E_DEMO_ADMIN_PAYROLL', 'E2E_DEMO_ADMIN_PASSWORD'],
  FINANCE: ['E2E_DEMO_FINANCE_PAYROLL', 'E2E_DEMO_FINANCE_PASSWORD'],
};

export function getDemoCredentials(role: DemoRole): DemoCredentials | null {
  const [payrollVariable, passwordVariable] = credentialVariables[role];
  const payrollNumber = process.env[payrollVariable];
  const password = process.env[passwordVariable];
  return payrollNumber && password ? { payrollNumber, password } : null;
}

export function requireDemoRoles(...roles: DemoRole[]): void {
  const missing = roles
    .map(role => ({ role, variables: credentialVariables[role] }))
    .filter(({ role }) => !getDemoCredentials(role))
    .flatMap(({ variables }) => variables);
  if (missing.length > 0) {
    test.skip(true, `Configure demo credentials: ${missing.join(', ')}`);
  }
}

export async function createApiClient(testInfo: TestInfo): Promise<APIRequestContext> {
  const baseURL = testInfo.project.use.baseURL as string | undefined
    ?? process.env.E2E_BASE_URL
    ?? 'http://localhost:3000';

  return request.newContext({
    baseURL,
    extraHTTPHeaders: {
      origin: baseURL,
      'x-forwarded-for': `198.51.100.${randomInt(1, 255)}`,
    },
  });
}

export async function authenticate(
  api: APIRequestContext,
  role: DemoRole
): Promise<AuthenticatedClient> {
  const credentials = getDemoCredentials(role);
  if (!credentials) {
    const [payrollVariable, passwordVariable] = credentialVariables[role];
    test.skip(true, `Configure ${payrollVariable} and ${passwordVariable} for this role`);
    return { api, csrfToken: '' };
  }

  const response = await api.post('/api/auth/login', {
    data: credentials,
  });
  expect(response.status(), `Demo ${role} login must succeed`).toBe(200);
  const body = await response.json() as { csrfToken?: unknown };
  expect(typeof body.csrfToken).toBe('string');
  if (typeof body.csrfToken !== 'string') {
    throw new Error('Successful login response is missing its CSRF token');
  }
  return { api, csrfToken: body.csrfToken };
}

export async function loginPage(page: Page, role: DemoRole): Promise<void> {
  const credentials = getDemoCredentials(role);
  if (!credentials) {
    const [payrollVariable, passwordVariable] = credentialVariables[role];
    test.skip(true, `Configure ${payrollVariable} and ${passwordVariable} for this role`);
    return;
  }

  await page.goto('/login');
  await page.getByLabel('Payroll Number').fill(credentials.payrollNumber);
  await page.getByLabel('Password').fill(credentials.password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await page.waitForURL(role === 'FINANCE' ? '**/finance' : '**/staff');
}

export function csrfHeaders(csrfToken: string): Record<string, string> {
  return { 'X-CSRF-Token': csrfToken };
}

export function uniqueRoute(prefix = 'E2E'): { from: string; to: string } {
  const suffix = `${Date.now()}-${randomInt(1000, 100000)}`;
  return {
    from: `${prefix}-${suffix}`,
    to: `DEST-${suffix}`,
  };
}

export async function submitRequest(
  client: AuthenticatedClient,
  input: Partial<Pick<RequestRecord, 'litresRequested'>> & { from?: string; to?: string; distanceKm?: number } = {}
): Promise<RequestRecord> {
  const route = uniqueRoute();
  const response = await client.api.post('/api/requests', {
    headers: csrfHeaders(client.csrfToken),
    data: {
      from: input.from ?? route.from,
      to: input.to ?? route.to,
      distanceKm: input.distanceKm ?? 100,
      distanceSource: 'MANUAL_OVERRIDE',
      distanceOverrideReason: 'E2E test uses an unmapped manual route.',
      litresRequested: input.litresRequested ?? 40,
    },
  });
  expect(response.status(), 'Request submission should succeed').toBe(201);
  const body = await response.json() as { request: RequestRecord };
  return body.request;
}

export async function processRequest(
  client: AuthenticatedClient,
  requestRecord: RequestRecord,
  options: { processingRef?: string; litresReleased?: number } = {}
): Promise<APIResponse> {
  return client.api.patch(`/api/requests/${requestRecord.id}`, {
    headers: csrfHeaders(client.csrfToken),
    data: {
      action: 'mark_processed',
      expectedStatus: 'Requested',
      expectedVersion: requestRecord.version,
      processingRef: options.processingRef ?? `E2E-${Date.now()}-${randomInt(1000, 100000)}`,
      litresReleased: options.litresReleased ?? requestRecord.litresRequested,
    },
  });
}
