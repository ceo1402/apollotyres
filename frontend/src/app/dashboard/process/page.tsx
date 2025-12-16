"use client";

import { useEffect, useState, Suspense } from "react";
import { useRouter } from "next/navigation";
import dynamic from 'next/dynamic';
import Sidebar from "@/components/ui/Sidebar";
import PLCControlPanel from "@/components/ui/PLCControlPanel";
import ProcessStatus from "@/components/ui/ProcessStatus";
import ActivityLog from "@/components/ui/ActivityLog";
import StatsCards from "@/components/ui/StatsCards";
import { useProcessSimulation } from "@/hooks/useProcessSimulation";
import { Canvas } from "@react-three/fiber";

// Dynamic import for R3F scene to avoid SSR issues
const ProcessScene = dynamic(() => import('@/components/three/ProcessScene'), { ssr: false });

export default function DashboardPage() {
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const { state, logs, stats, startProcess, proceedTyre, clearAlert, reset } = useProcessSimulation();

  useEffect(() => {
    setMounted(true);
    const isAuth = sessionStorage.getItem("apollo_auth");
    if (!isAuth) {
      router.push("/");
    }
  }, [router]);

  const handleLogout = () => {
    sessionStorage.removeItem("apollo_auth");
    sessionStorage.removeItem("apollo_user");
    router.push("/");
  };

  if (!mounted) return null;

  const isProcessing = state.stage !== 'idle';

  return (
    <div className="flex h-screen bg-[#0a0a0a] overflow-hidden">
      {/* Sidebar */}
      <Sidebar onLogout={handleLogout} />

      {/* Main Content */}
      <main className="flex-1 flex flex-col overflow-hidden">
        {/* Header */}
        <header className="h-12 border-b border-gray-800 flex items-center justify-between px-6 bg-[#0f0f0f]">
          <div className="flex items-center gap-3">
            <h1 className="text-white font-semibold">Process Simulation</h1>
            <span className="px-2 py-0.5 text-[10px] bg-green-500/20 text-green-400 rounded-full">INTERACTIVE</span>
          </div>
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2">
              <div className={`w-2 h-2 rounded-full ${state.alertActive ? 'bg-red-500 animate-pulse' : 'bg-green-500'}`} />
              <span className="text-xs text-gray-400">
                {state.alertActive ? 'ALERT' : 'Ready'}
              </span>
            </div>
            <button
              onClick={reset}
              disabled={state.stage === 'idle'}
              className="px-3 py-1 text-xs bg-gray-800 text-gray-400 rounded hover:bg-gray-700 hover:text-white transition-colors disabled:opacity-50"
            >
              Reset
            </button>
          </div>
        </header>

        {/* Content */}
        <div className="flex-1 p-4 overflow-hidden">
          <div className="h-full grid grid-cols-12 gap-4">
            
            {/* Left Panel - Controls */}
            <div className="col-span-3 flex flex-col gap-3 overflow-y-auto custom-scrollbar">
              {/* How It Works - Compact */}
              <div className="bg-[#1a1a1a] rounded-xl border border-gray-800 p-3">
                <h3 className="text-white font-semibold text-xs mb-2 flex items-center gap-2">
                  <span className="text-[#e31837]">⚡</span> Process Flow
                </h3>
                <div className="text-[10px] text-gray-400 space-y-1">
                  <p><span className="text-blue-400">1.</span> Configure dots → Start</p>
                  <p><span className="text-purple-400">2.</span> Allen Bradley PLC detects tyre</p>
                  <p><span className="text-yellow-400">3.</span> Robotic arm stamps dots</p>
                  <p><span className="text-cyan-400">4.</span> Camera inspects via ML</p>
                  <p><span className="text-green-400">5.</span> Accept/Reject → PLC signal</p>
                </div>
              </div>

              <PLCControlPanel
                onSendInstruction={startProcess}
                disabled={isProcessing}
              />
              
              <ProcessStatus
                state={state}
                onProceed={proceedTyre}
                onClearAlert={clearAlert}
              />
            </div>

            {/* Center - 3D Viewer */}
            <div className="col-span-6 flex flex-col gap-3">
              <StatsCards stats={stats} />
              
              {/* 3D Scene */}
              <div className="flex-1 bg-[#1a1a1a] rounded-xl border border-gray-800 overflow-hidden relative min-h-[400px]">
                {/* Alert Overlay */}
                {state.alertActive && (
                  <div className="absolute inset-0 z-20 bg-red-500/10 border-2 border-red-500 rounded-xl pointer-events-none flex items-center justify-center">
                    <div className="text-center animate-pulse">
                      <p className="text-red-500 text-2xl font-bold">⚠️ DEFECT DETECTED</p>
                      <p className="text-red-400 text-xs mt-1">Clear alert to continue</p>
                    </div>
                  </div>
                )}

                {/* Controls hint */}
                <div className="absolute bottom-3 left-3 z-10 bg-black/60 backdrop-blur-sm rounded px-2 py-1">
                  <p className="text-[10px] text-gray-400">
                    🖱️ Drag to rotate • Scroll to zoom
                  </p>
                </div>

                <Canvas
                  shadows
                  camera={{ position: [0, 6, 10], fov: 50 }}
                  className="w-full h-full"
                >
                  <Suspense fallback={null}>
                    <ProcessScene
                      stage={state.stage}
                      dots={state.currentInstruction?.dots || []}
                    />
                  </Suspense>
                </Canvas>
              </div>
            </div>

            {/* Right Panel - Activity Log */}
            <div className="col-span-3 overflow-hidden">
              <ActivityLog logs={logs} />
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
