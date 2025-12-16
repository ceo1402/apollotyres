'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

export default function DashboardPage() {
  const router = useRouter();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    const isAuth = sessionStorage.getItem('apollo_auth');
    if (!isAuth) {
      router.push('/');
    } else {
      // Redirect to monitor as the default landing page
      router.push('/dashboard/monitor');
    }
  }, [router]);

  if (!mounted) return null;

  return (
    <div className="flex h-screen bg-[#0a0a0a] items-center justify-center">
      <div className="text-center">
        <div className="w-12 h-12 border-4 border-[#e31837] border-t-transparent rounded-full animate-spin mx-auto mb-4" />
        <p className="text-gray-400">Loading dashboard...</p>
      </div>
    </div>
  );
}
