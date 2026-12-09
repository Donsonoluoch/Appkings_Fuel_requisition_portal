import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProductionAuthProviderClient } from '@/lib/auth-client';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ProductionAuthProviderClient', () => {
  it('loads the signed-in actor from the current-session endpoint', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      staffId: '00000000-0000-4000-8000-000000000001',
      id: '00000000-0000-4000-8000-000000000001',
      name: 'Finance User',
      role: 'finance_manager',
      csrfToken: 'csrf-token',
    }), { status: 200 })));

    await expect(new ProductionAuthProviderClient().currentActor()).resolves.toEqual({
      id: '00000000-0000-4000-8000-000000000001',
      name: 'Finance User',
      role: 'finance_manager',
    });
  });

  it('returns null when the user has no valid session', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 401 })));

    await expect(new ProductionAuthProviderClient().currentActor()).resolves.toBeNull();
  });
});
