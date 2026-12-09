'use client';

import { useEffect, useState } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { Button } from '@/components/ui/Button';
import { Card, CardContent } from '@/components/ui/Card';
import { getClientAuthProvider } from '@/lib/auth-client';
import type { User } from '@/types';

export default function HomePage() {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<User | null>(null);
  const [availableUsers, setAvailableUsers] = useState<User[]>([]);
  const [isPrototype, setIsPrototype] = useState(false);
  const [loading, setLoading] = useState(true);
  const [currentUserId, setCurrentUserId] = useState<string>('');
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    async function init() {
      try {
        const provider = getClientAuthProvider();
        const isProto = provider.isPrototypeMode();
        setIsPrototype(isProto);

        const actor = await provider.currentActor();
        setUser(actor);
        if (actor) setCurrentUserId(actor.id);

        if (isProto && provider.getAvailableActors) {
          const actors = await provider.getAvailableActors();
          setAvailableUsers(actors);
          if (!actor && actors.length > 0 && provider.switchActor) {
            await provider.switchActor(actors[0].id);
            const newActor = await provider.currentActor();
            setUser(newActor);
            if (newActor) setCurrentUserId(newActor.id);
          }
        }

        // Redirect after auth is initialized
        if (pathname === '/') {
          if (actor?.role === 'finance_manager') {
            router.push('/finance');
          } else if (actor?.role === 'admin') {
            router.push('/admin');
          } else if (actor) {
            router.push('/staff');
          } else if (!isProto) {
            router.replace('/login');
          }
        }
      } catch (error) {
        console.error('Auth init error:', error);
        setAuthError(error instanceof Error ? error.message : 'Could not initialize your session');
      } finally {
        setLoading(false);
      }
    }
    init();
  }, [pathname, router]);

  const handleSwitchUser = async (userId: string) => {
    try {
      const provider = getClientAuthProvider();
      if (provider.switchActor) {
        await provider.switchActor(userId);
        const actor = await provider.currentActor();
        setUser(actor);
        if (actor) setCurrentUserId(actor.id);

        // Redirect based on role
        if (actor?.role === 'finance_manager') {
          router.push('/finance');
        } else {
          router.push('/staff');
        }
      }
    } catch (error) {
      console.error('Switch user error:', error);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F9F8F6] dark:bg-[#1E2023] flex items-center justify-center">
        <div className="animate-spin rounded-full h-8 w-8 border-2 border-[#B5441F] border-t-transparent" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-[#F9F8F6] dark:bg-[#1E2023] flex items-center justify-center px-4">
        <Card className="w-full max-w-md">
          <CardContent className="p-8 text-center">
            <div className="w-16 h-16 mx-auto mb-4 rounded-xl bg-[#C8522E] flex items-center justify-center">
              <span className="text-white text-2xl">♔</span>
            </div>
            <h1 className="text-2xl font-bold text-[#1E2023] dark:text-white mb-2">AppKINGS Fuel Portal</h1>
            <p className="text-[#888] dark:text-[#666] mb-6">
              {authError ?? 'Redirecting to sign in...'}
            </p>
            {authError ? (
              <Button onClick={() => router.replace('/login')}>Go to sign in</Button>
            ) : (
              <div className="animate-spin rounded-full h-8 w-8 border-2 border-[#B5441F] border-t-transparent mx-auto" />
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  return null; // Will redirect via useEffect
}