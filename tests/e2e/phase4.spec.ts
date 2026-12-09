import { expect, test } from '@playwright/test';
import {
  createApiClient,
  getDemoCredentials,
  requireDemoRoles,
} from './support';

function sessionCookie(response: { headers(): Record<string, string> }): string {
  const setCookie = response.headers()['set-cookie'] ?? '';
  return setCookie.match(/(?:^|,\s*)__Host-session=([^;]+)/)?.[1] ?? '';
}

test.describe('@phase4', () => {
  test('AUTH-01: accepted payroll-number spellings resolve to the same account', async ({}, testInfo) => {
    requireDemoRoles('STAFF');
    const credentials = getDemoCredentials('STAFF');
    if (!credentials) return;
    const match = credentials.payrollNumber.match(/^PFN\s*ASL\s*-?\s*P(\d{3})$/i);
    if (!match) {
      throw new Error('Demo payroll number must follow the documented format');
    }
    const suffix = match[1];
    const variants = [`pfn asl-p${suffix}`, `PFN ASL - P${suffix}`, `PFN ASL P${suffix}`];

    for (const payrollNumber of variants) {
      const api = await createApiClient(testInfo);
      try {
        const response = await api.post('/api/auth/login', {
          data: { payrollNumber, password: credentials.password },
        });
        expect(response.status()).toBe(200);
      } finally {
        await api.dispose();
      }
    }
  });

  test('AUTH-02: invalid, unknown, and wrong-password logins use one generic response', async ({}, testInfo) => {
    requireDemoRoles('STAFF');
    const credentials = getDemoCredentials('STAFF');
    if (!credentials) return;
    const attempts = [
      { payrollNumber: 'not-a-payroll-number', password: 'E2E-invalid-password' },
      { payrollNumber: 'PFN ASL - P000', password: 'E2E-unknown-password' },
      { payrollNumber: credentials.payrollNumber, password: 'E2E-wrong-password' },
    ];
    const responses: Array<{ status: number; body: unknown }> = [];
    for (const attempt of attempts) {
      const api = await createApiClient(testInfo);
      try {
        const response = await api.post('/api/auth/login', { data: attempt });
        responses.push({ status: response.status(), body: await response.json() });
      } finally {
        await api.dispose();
      }
    }
    expect(responses[0]).toEqual(responses[1]);
    expect(responses[1]).toEqual(responses[2]);
    expect(responses[0]).toEqual({
      status: 401,
      body: { error: 'Payroll number or password not recognised' },
    });
  });

  test('AUTH-08: session cookie is host-only, HttpOnly, Secure and absent from JSON', async ({}, testInfo) => {
    requireDemoRoles('STAFF');
    const credentials = getDemoCredentials('STAFF');
    if (!credentials) return;
    const api = await createApiClient(testInfo);
    try {
      const response = await api.post('/api/auth/login', { data: credentials });
      expect(response.status()).toBe(200);
      const cookieHeader = response.headers()['set-cookie'] ?? '';
      expect(cookieHeader).toMatch(/__Host-session=/);
      expect(cookieHeader).toMatch(/;\s*HttpOnly/i);
      expect(cookieHeader).toMatch(/;\s*Secure/i);
      expect(cookieHeader).toMatch(/;\s*SameSite=Strict/i);
      expect(cookieHeader).not.toMatch(/;\s*Domain=/i);

      const token = sessionCookie(response);
      expect(token).not.toBe('');
      expect(await response.text()).not.toContain(token);
      const me = await api.get('/api/auth/me');
      expect(me.status()).toBe(200);
      expect(await me.text()).not.toContain(token);
    } finally {
      await api.dispose();
    }
  });

  test('AUTH-09: password changes reject missing CSRF tokens and untrusted origins', async ({}, testInfo) => {
    requireDemoRoles('STAFF');
    const credentials = getDemoCredentials('STAFF');
    if (!credentials) return;
    const api = await createApiClient(testInfo);
    try {
      const login = await api.post('/api/auth/login', { data: credentials });
      expect(login.status()).toBe(200);
      const body = await login.json() as { csrfToken?: unknown };
      if (typeof body.csrfToken !== 'string') {
        throw new Error('Successful login response is missing its CSRF token');
      }

      const missingCsrf = await api.post('/api/auth/password', {
        data: { currentPassword: 'not-the-current-password', newPassword: 'E2E-next-password' },
      });
      expect(missingCsrf.status()).toBe(403);

      const wrongOrigin = await api.post('/api/auth/password', {
        headers: {
          'X-CSRF-Token': body.csrfToken,
          origin: 'https://invalid.example',
        },
        data: { currentPassword: 'not-the-current-password', newPassword: 'E2E-next-password' },
      });
      expect(wrongOrigin.status()).toBe(403);
    } finally {
      await api.dispose();
    }
  });

  test('AUTH-11: a successful sign-in rotates the session token', async ({}, testInfo) => {
    requireDemoRoles('STAFF');
    const credentials = getDemoCredentials('STAFF');
    if (!credentials) return;
    const api = await createApiClient(testInfo);
    try {
      const firstLogin = await api.post('/api/auth/login', { data: credentials });
      expect(firstLogin.status()).toBe(200);
      const firstToken = sessionCookie(firstLogin);
      const secondLogin = await api.post('/api/auth/login', { data: credentials });
      expect(secondLogin.status()).toBe(200);
      const secondToken = sessionCookie(secondLogin);
      expect(firstToken).not.toBe('');
      expect(secondToken).not.toBe('');
      expect(secondToken).not.toBe(firstToken);
    } finally {
      await api.dispose();
    }
  });

  test('E2E-15: Admin roster and credential operations are restricted to STAFF accounts', async ({}, testInfo) => {
    requireDemoRoles('ADMIN', 'FINANCE');
    const adminApi = await createApiClient(testInfo);
    const financeApi = await createApiClient(testInfo);
    try {
      const adminLogin = await adminApi.post('/api/auth/login', {
        data: getDemoCredentials('ADMIN'),
      });
      expect(adminLogin.status()).toBe(200);
      const financeLogin = await financeApi.post('/api/auth/login', {
        data: getDemoCredentials('FINANCE'),
      });
      expect(financeLogin.status()).toBe(200);

      const rosterResponse = await adminApi.get('/api/admin');
      expect(rosterResponse.status()).toBe(200);
      const roster = (await rosterResponse.json()).staff as Array<{ role: string }>;
      expect(roster.every(member => member.role === 'staff')).toBe(true);

      const [adminMeResponse, financeMeResponse] = await Promise.all([
        adminApi.get('/api/auth/me'),
        financeApi.get('/api/auth/me'),
      ]);
      const adminMe = await adminMeResponse.json() as { id: string };
      const financeMe = await financeMeResponse.json() as { id: string };
      for (const staffId of [adminMe.id, financeMe.id]) {
        const reset = await adminApi.post('/api/admin', {
          data: { action: 'reset-credential', staffId },
        });
        expect(reset.status()).toBe(403);
      }
    } finally {
      await Promise.all([adminApi.dispose(), financeApi.dispose()]);
    }
  });

  test('E2E-16: logout invalidates the current authenticated session', async ({}, testInfo) => {
    requireDemoRoles('STAFF');
    const credentials = getDemoCredentials('STAFF');
    if (!credentials) return;
    const api = await createApiClient(testInfo);
    try {
      const login = await api.post('/api/auth/login', { data: credentials });
      expect(login.status()).toBe(200);
      const body = await login.json() as { csrfToken?: unknown };
      if (typeof body.csrfToken !== 'string') {
        throw new Error('Successful login response is missing its CSRF token');
      }

      expect((await api.get('/api/auth/me')).status()).toBe(200);
      const logout = await api.post('/api/auth/logout', {
        headers: { 'X-CSRF-Token': body.csrfToken },
      });
      expect(logout.status()).toBe(200);
      expect((await api.get('/api/auth/me')).status()).toBe(401);
    } finally {
      await api.dispose();
    }
  });
});
