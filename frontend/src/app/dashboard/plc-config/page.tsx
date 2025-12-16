'use client';

import { useState, useEffect } from 'react';
import DashboardLayout from '@/components/ui/DashboardLayout';

interface TagDefinition {
  name: string;
  type: string;
  description: string;
}

interface PLCTagConfig {
  protocol: string;
  plc_model: string;
  port: number;
  input_tags: {
    description: string;
    tags: TagDefinition[];
  };
  output_tags: {
    description: string;
    tags: TagDefinition[];
  };
  error_codes: Record<number, string>;
  result_codes: Record<number, string>;
}

export default function PLCConfigPage() {
  const [tagConfig, setTagConfig] = useState<PLCTagConfig | null>(null);
  const [plcStatus, setPlcStatus] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [tagsRes, statusRes] = await Promise.all([
          fetch('http://localhost:8000/api/plc/tags'),
          fetch('http://localhost:8000/api/plc/status')
        ]);
        
        if (tagsRes.ok) setTagConfig(await tagsRes.json());
        if (statusRes.ok) setPlcStatus(await statusRes.json());
      } catch (error) {
        console.error('Failed to fetch PLC config:', error);
      } finally {
        setLoading(false);
      }
    };
    
    fetchData();
  }, []);

  if (loading) {
    return (
      <DashboardLayout>
        <div className="flex items-center justify-center h-full">
          <div className="animate-spin w-8 h-8 border-2 border-[#e31837] border-t-transparent rounded-full" />
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout>
      <div className="h-full overflow-auto p-6">
        <div className="max-w-6xl mx-auto space-y-8">
          {/* Header */}
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-2xl font-bold text-white">PLC Configuration Guide</h1>
              <p className="text-sm text-gray-500 mt-1">
                Allen Bradley CompactLogix 5380 integration documentation
              </p>
            </div>
            <div className={`px-4 py-2 rounded-lg text-sm font-medium ${
              plcStatus?.connected ? 'bg-green-500/20 text-green-400' :
              plcStatus?.simulation_mode ? 'bg-yellow-500/20 text-yellow-400' :
              'bg-red-500/20 text-red-400'
            }`}>
              {plcStatus?.connected ? '● Connected' : plcStatus?.simulation_mode ? '● Simulation Mode' : '○ Disconnected'}
            </div>
          </div>

          {/* Connection Info */}
          <div className="bg-[#1a1a1a] border border-[#333] rounded-xl p-6">
            <h2 className="text-lg font-semibold text-white mb-4">Connection Settings</h2>
            <div className="grid grid-cols-4 gap-4">
              <div className="bg-[#111] rounded-lg p-4">
                <p className="text-xs text-gray-500 mb-1">Protocol</p>
                <p className="text-white font-medium">{tagConfig?.protocol || 'Ethernet/IP (CIP)'}</p>
              </div>
              <div className="bg-[#111] rounded-lg p-4">
                <p className="text-xs text-gray-500 mb-1">PLC Model</p>
                <p className="text-white font-medium">{tagConfig?.plc_model || 'CompactLogix 5380'}</p>
              </div>
              <div className="bg-[#111] rounded-lg p-4">
                <p className="text-xs text-gray-500 mb-1">Port</p>
                <p className="text-white font-medium">{tagConfig?.port || 44818}</p>
              </div>
              <div className="bg-[#111] rounded-lg p-4">
                <p className="text-xs text-gray-500 mb-1">IP Address</p>
                <p className="text-white font-medium">{plcStatus?.ip_address || '192.168.1.100'}</p>
              </div>
            </div>
          </div>

          {/* Input Tags */}
          <div className="bg-[#1a1a1a] border border-[#333] rounded-xl p-6">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-lg bg-blue-500/20 flex items-center justify-center">
                <svg className="w-5 h-5 text-blue-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14 5l7 7m0 0l-7 7m7-7H3" />
                </svg>
              </div>
              <div>
                <h2 className="text-lg font-semibold text-white">Input Tags (PLC → Vision System)</h2>
                <p className="text-xs text-gray-500">{tagConfig?.input_tags?.description}</p>
              </div>
            </div>
            
            <div className="overflow-hidden rounded-lg border border-[#333]">
              <table className="w-full">
                <thead className="bg-[#111]">
                  <tr>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-400 uppercase">Tag Name</th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-400 uppercase">Data Type</th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-400 uppercase">Description</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#333]">
                  {tagConfig?.input_tags?.tags.map((tag) => (
                    <tr key={tag.name} className="hover:bg-[#111]/50">
                      <td className="px-4 py-3">
                        <code className="text-blue-400 bg-blue-500/10 px-2 py-1 rounded text-sm">{tag.name}</code>
                      </td>
                      <td className="px-4 py-3">
                        <span className="text-yellow-400 text-sm">{tag.type}</span>
                      </td>
                      <td className="px-4 py-3 text-gray-400 text-sm">{tag.description}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Output Tags */}
          <div className="bg-[#1a1a1a] border border-[#333] rounded-xl p-6">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-lg bg-green-500/20 flex items-center justify-center">
                <svg className="w-5 h-5 text-green-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
                </svg>
              </div>
              <div>
                <h2 className="text-lg font-semibold text-white">Output Tags (Vision System → PLC)</h2>
                <p className="text-xs text-gray-500">{tagConfig?.output_tags?.description}</p>
              </div>
            </div>
            
            <div className="overflow-hidden rounded-lg border border-[#333]">
              <table className="w-full">
                <thead className="bg-[#111]">
                  <tr>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-400 uppercase">Tag Name</th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-400 uppercase">Data Type</th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-400 uppercase">Description</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#333]">
                  {tagConfig?.output_tags?.tags.map((tag) => (
                    <tr key={tag.name} className="hover:bg-[#111]/50">
                      <td className="px-4 py-3">
                        <code className="text-green-400 bg-green-500/10 px-2 py-1 rounded text-sm">{tag.name}</code>
                      </td>
                      <td className="px-4 py-3">
                        <span className="text-yellow-400 text-sm">{tag.type}</span>
                      </td>
                      <td className="px-4 py-3 text-gray-400 text-sm">{tag.description}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Result and Error Codes */}
          <div className="grid grid-cols-2 gap-6">
            {/* Result Codes */}
            <div className="bg-[#1a1a1a] border border-[#333] rounded-xl p-6">
              <h2 className="text-lg font-semibold text-white mb-4">Result Codes (VisionSystem_Result)</h2>
              <div className="space-y-2">
                {tagConfig?.result_codes && Object.entries(tagConfig.result_codes).map(([code, desc]) => (
                  <div key={code} className="flex items-center gap-3 p-3 bg-[#111] rounded-lg">
                    <span className={`w-8 h-8 rounded-lg flex items-center justify-center text-sm font-bold ${
                      code === '0' ? 'bg-gray-500/20 text-gray-400' :
                      code === '1' ? 'bg-green-500/20 text-green-400' :
                      'bg-red-500/20 text-red-400'
                    }`}>
                      {code}
                    </span>
                    <span className="text-gray-300 text-sm">{desc}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Error Codes */}
            <div className="bg-[#1a1a1a] border border-[#333] rounded-xl p-6">
              <h2 className="text-lg font-semibold text-white mb-4">Error Codes (VisionSystem_ErrorCode)</h2>
              <div className="space-y-2">
                {tagConfig?.error_codes && Object.entries(tagConfig.error_codes).map(([code, desc]) => (
                  <div key={code} className="flex items-center gap-3 p-3 bg-[#111] rounded-lg">
                    <span className={`w-8 h-8 rounded-lg flex items-center justify-center text-sm font-bold ${
                      code === '0' ? 'bg-green-500/20 text-green-400' : 'bg-orange-500/20 text-orange-400'
                    }`}>
                      {code}
                    </span>
                    <span className="text-gray-300 text-sm">{desc}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Timing Diagram */}
          <div className="bg-[#1a1a1a] border border-[#333] rounded-xl p-6">
            <h2 className="text-lg font-semibold text-white mb-4">Communication Sequence</h2>
            <div className="bg-[#111] rounded-lg p-6 font-mono text-sm">
              <pre className="text-gray-400 overflow-x-auto">
{`PLC:      |--Set Marking Data--|--Set MarkingDone=1--|----Wait----|--Check Result--|
Vision:   |-------Idle---------|--Capture & Analyze--|--Send Res--|-----Idle-------|
Busy:     |__________|¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯|____________|
Result:   |____0_____|__________0___________|__1 or 2__|____________|

Steps:
1. PLC sets marking data (TyreID, SolidYellow, SolidRed, DonutYellow, DonutRed)
2. Robotic arm completes marking
3. PLC sets VisionSystem_MarkingDone = 1 (rising edge)
4. Vision System sets Busy = 1, captures camera frame
5. CV analysis runs, detects and validates paint marks
6. Vision System sets Result (1=Accept, 2=Reject), Busy = 0
7. PLC reads Result and controls conveyor accordingly
8. PLC resets MarkingDone when Busy goes low`}
              </pre>
            </div>
          </div>

          {/* Ladder Logic Example */}
          <div className="bg-[#1a1a1a] border border-[#333] rounded-xl p-6">
            <h2 className="text-lg font-semibold text-white mb-4">Example Ladder Logic (Studio 5000)</h2>
            <div className="bg-[#111] rounded-lg p-6 font-mono text-sm">
              <pre className="text-gray-400 overflow-x-auto">
{`// Rung 1: Check vision system ready before starting marking
XIC  VisionSystem_Ready
XIO  VisionSystem_Busy
OTE  StartMarkingAllowed

// Rung 2: After marking complete, trigger vision inspection
AFI  (After marking sequence complete)
OTE  VisionSystem_MarkingDone

// Rung 3: Wait for vision result
XIC  VisionSystem_MarkingDone
XIC  VisionSystem_Busy
OTE  WaitingForInspection

// Rung 4: Check inspection result - ACCEPT
XIC  VisionSystem_MarkingDone
XIO  VisionSystem_Busy
EQU  VisionSystem_Result  1
OTE  TyreAccepted

// Rung 5: Check inspection result - REJECT (STOP CONVEYOR!)
XIC  VisionSystem_MarkingDone
XIO  VisionSystem_Busy
EQU  VisionSystem_Result  2
OTE  TyreRejected
OTE  ConveyorStop

// Rung 6: Heartbeat monitoring (3 second timeout)
TON  HeartbeatTimer  T4:0  3000ms
XIC  VisionSystem_Heartbeat
RES  T4:0
XIC  T4:0/DN
OTE  VisionSystemCommLoss

// Rung 7: Reset marking done after vision busy
XIC  VisionSystem_Busy
OTU  VisionSystem_MarkingDone`}
              </pre>
            </div>
          </div>

          {/* Important Notes */}
          <div className="bg-red-900/20 border border-red-500/30 rounded-xl p-6">
            <h2 className="text-lg font-semibold text-red-400 mb-4">⚠️ Important Notes</h2>
            <ul className="space-y-3 text-sm text-gray-300">
              <li className="flex items-start gap-2">
                <span className="text-red-400">•</span>
                <span><strong>Result = 2 means REJECT</strong> - The conveyor MUST stop immediately when Result = 2</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-red-400">•</span>
                <span><strong>Monitor heartbeat</strong> - If VisionSystem_Heartbeat doesn&apos;t toggle for 3 seconds, communication is lost</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-red-400">•</span>
                <span><strong>Set marking data BEFORE MarkingDone</strong> - All tag values must be set before the rising edge of MarkingDone</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-red-400">•</span>
                <span><strong>Tag names are case-sensitive</strong> - Ensure exact spelling matches</span>
              </li>
            </ul>
          </div>

          {/* Footer */}
          <div className="text-center text-xs text-gray-600 py-4">
            © 2025 Apollo Tyres | BU4 Vision System | Contact system administrator for support
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
