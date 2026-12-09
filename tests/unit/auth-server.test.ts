import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getCurrentActor } = vi.hoisted(() => ({
  getCurrentActor: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({
  getCurrentActor,
}));

import { ProductionAuthProviderServer } from '@/lib/auth-server';

describe('ProductionAuthProviderServer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns the authenticated database actor', async () => {
    const actor = {
      id: '00000000-0000-4000-8000-000000000001',
      name: 'Staff One',
      role: 'staff' as const,
    };
    getCurrentActor.mockResolvedValue(actor);

    await expect(new ProductionAuthProviderServer().currentActor()).resolves.toEqual(actor);
  });

  it('returns null when there is no valid database session', async () => {
    getCurrentActor.mockResolvedValue(null);

    await expect(new ProductionAuthProviderServer().currentActor()).resolves.toBeNull();
  });
});
