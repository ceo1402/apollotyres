'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Sidebar from './Sidebar';
import { HealthProvider, OfflineBanner, ConnectionStatus } from '@/hooks/useHealth';

interface DashboardLayoutProps {
  children: React.ReactNode;
}

export default function DashboardLayout({ children }: DashboardLayoutProps) {
  const router = useRouter();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    const isAuth = sessionStorage.getItem('apollo_auth');
    if (!isAuth) {
      router.push('/');
    }
  }, [router]);

  const handleLogout = () => {
    sessionStorage.removeItem('apollo_auth');
    router.push('/');
  };

  if (!mounted) {
    return (
      <div className="flex h-screen bg-[#0a0a0a] items-center justify-center">
        <div className="text-center">
          <div className="w-12 h-12 border-4 border-[#e31837] border-t-transparent rounded-full animate-spin mx-auto mb-4" />
          <p className="text-gray-400">Loading...</p>
        </div>
      </div>
    );
  }

  return (
    <HealthProvider>
      <div className="flex h-screen bg-[#0a0a0a] overflow-hidden">
        <OfflineBanner />
        <Sidebar onLogout={handleLogout} />
        <main className="flex-1 overflow-hidden pt-0">
          {children}
        </main>
      </div>
    </HealthProvider>
  );
}
