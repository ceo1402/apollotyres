'use client';

import { useState, useEffect, useCallback } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';

interface SystemStatusData {
  camera: boolean;
  plc: boolean;
  plcSimulation: boolean;
  calibration: boolean;
}

const menuItems = [
  {
    id: 'monitor',
    label: 'Live Monitoring',
    icon: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
      </svg>
    ),
    href: '/dashboard/monitor',
    badge: 'LIVE',
  },
  {
    id: 'calibration',
    label: 'Calibration',
    icon: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4" />
      </svg>
    ),
    href: '/dashboard/calibration',
  },
  {
    id: 'plc-config',
    label: 'PLC Configuration',
    icon: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 3v2m6-2v2M9 19v2m6-2v2M5 9H3m2 6H3m18-6h-2m2 6h-2M7 19h10a2 2 0 002-2V7a2 2 0 00-2-2H7a2 2 0 00-2 2v10a2 2 0 002 2zM9 9h6v6H9V9z" />
      </svg>
    ),
    href: '/dashboard/plc-config',
  },
  {
    id: 'process-flow',
    label: 'Process Simulation',
    icon: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z" />
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
      </svg>
    ),
    href: '/dashboard/process',
  },
  {
    id: 'analytics',
    label: 'Analytics',
    icon: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
      </svg>
    ),
    href: '/dashboard/analytics',
  },
  {
    id: 'defects',
    label: 'Defect Log',
    icon: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
      </svg>
    ),
    href: '/dashboard/defects',
  },
  {
    id: 'settings',
    label: 'Settings',
    icon: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
      </svg>
    ),
    href: '/dashboard/settings',
  },
];

interface SidebarProps {
  onLogout: () => void;
}

export default function Sidebar({ onLogout }: SidebarProps) {
  const pathname = usePathname();
  const [systemStatus, setSystemStatus] = useState<SystemStatusData>({
    camera: false,
    plc: false,
    plcSimulation: true,
    calibration: false
  });

  const fetchStatus = useCallback(async () => {
    try {
      const response = await fetch('http://localhost:8000/api/status');
      if (response.ok) {
        const data = await response.json();
        setSystemStatus({
          camera: data.camera?.active || false,
          plc: data.plc?.status?.connected || false,
          plcSimulation: data.plc?.status?.simulation_mode || true,
          calibration: data.calibration?.loaded || false
        });
      }
    } catch {
      // Backend not available
    }
  }, []);

  useEffect(() => {
    fetchStatus();
    const interval = setInterval(fetchStatus, 5000);
    return () => clearInterval(interval);
  }, [fetchStatus]);

  return (
    <aside className="w-64 bg-[#0f0f0f] border-r border-gray-800 flex flex-col h-screen">
      {/* Logo */}
      <div className="p-4 border-b border-gray-800">
        <Image
          src="/apollo-logo.png"
          alt="Apollo Tyres"
          width={150}
          height={45}
          priority
        />
        <p className="text-[10px] text-gray-500 mt-1">Vision QC System v1.0</p>
      </div>

      {/* Menu Items */}
      <nav className="flex-1 p-3 space-y-1">
        {menuItems.map((item) => {
          const isActive = pathname === item.href;
          return (
            <Link
              key={item.id}
              href={item.href}
              className={`flex items-center gap-3 px-3 py-2.5 rounded-lg transition-all group ${
                isActive
                  ? 'bg-[#e31837]/20 text-[#e31837] border border-[#e31837]/30'
                  : 'text-gray-400 hover:bg-gray-800/50 hover:text-white'
              }`}
            >
              <span className={isActive ? 'text-[#e31837]' : 'text-gray-500 group-hover:text-[#e31837]'}>
                {item.icon}
              </span>
              <span className="text-sm font-medium">{item.label}</span>
              {item.badge && (
                <span className="ml-auto px-1.5 py-0.5 text-[10px] bg-green-500/20 text-green-500 rounded-full font-semibold">
                  {item.badge}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      {/* System Status */}
      <div className="p-3 border-t border-gray-800">
        <div className="bg-[#1a1a1a] rounded-lg p-3">
          <div className="flex items-center gap-2 mb-2">
            <div className={`w-2 h-2 rounded-full ${
              systemStatus.camera && (systemStatus.plc || systemStatus.plcSimulation) && systemStatus.calibration
                ? 'bg-green-500 animate-pulse'
                : 'bg-yellow-500 animate-pulse'
            }`} />
            <span className="text-xs text-gray-400">System Status</span>
          </div>
          <div className="grid grid-cols-2 gap-2 text-[10px]">
            <div className="text-gray-500">Camera</div>
            <div className={`text-right ${systemStatus.camera ? 'text-green-400' : 'text-red-400'}`}>
              {systemStatus.camera ? 'Online' : 'Offline'}
            </div>
            <div className="text-gray-500">PLC Link</div>
            <div className={`text-right ${
              systemStatus.plc ? 'text-green-400' : 
              systemStatus.plcSimulation ? 'text-yellow-400' : 'text-red-400'
            }`}>
              {systemStatus.plc ? 'Connected' : systemStatus.plcSimulation ? 'Simulation' : 'Offline'}
            </div>
            <div className="text-gray-500">Calibration</div>
            <div className={`text-right ${systemStatus.calibration ? 'text-green-400' : 'text-yellow-400'}`}>
              {systemStatus.calibration ? 'Loaded' : 'Not Set'}
            </div>
          </div>
        </div>
      </div>

      {/* User & Logout */}
      <div className="p-3 border-t border-gray-800">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-full bg-[#e31837]/20 flex items-center justify-center">
            <span className="text-[#e31837] text-sm font-bold">B</span>
          </div>
          <div className="flex-1">
            <p className="text-sm text-white font-medium">BU4Apollo</p>
            <p className="text-[10px] text-gray-500">Administrator</p>
          </div>
          <button
            onClick={onLogout}
            className="p-2 text-gray-500 hover:text-red-500 hover:bg-red-500/10 rounded-lg transition-colors"
            title="Logout"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
            </svg>
          </button>
        </div>
      </div>
    </aside>
  );
}
