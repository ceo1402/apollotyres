'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import DashboardLayout from '@/components/ui/DashboardLayout';

// Types for PLC Integration - Updated for Allen Bradley CompactLogix 5380
interface PLCStatus {
  enabled: boolean;
  connected: boolean;
  simulation_mode: boolean;
  ip_address: string;
  slot: number;
  output_state: {
    ready: boolean;
    busy: boolean;
    result: number;
    error_code: number;
    heartbeat: boolean;
    marks_detected: number;
    quality_score: number;
  };
  current_instruction: PLCInstruction | null;
}

interface PLCInstruction {
  tyre_id: string;
  solid_yellow: boolean;  // Changed to BOOL per Allen Bradley spec
  solid_red: boolean;     // Changed to BOOL per Allen Bradley spec
  donut_yellow: boolean;  // Changed to BOOL per Allen Bradley spec
  donut_red: boolean;     // Changed to BOOL per Allen Bradley spec
  channel: number;        // Channel/Line identifier
  mark_angle: number;     // Marking angle in degrees
  mark_time: number;      // Mark time in milliseconds
  timestamp: string;
}

interface DetectedMark {
  id: string;
  mark_type: 'solid' | 'donut';
  color: 'red' | 'yellow';
  circularity: number;
  fill_percent: number;
  edge_sharpness: number;
  size_variance: number;
  x: number;
  y: number;
  diameter_mm: number;
  status: 'pass' | 'fail';
  defects: string[];
}

interface QualityMetrics {
  avg_circularity: number;
  avg_fill_percent: number;
  avg_edge_sharpness: number;
  avg_size_variance: number;
  total_defects: number;
}

interface InspectionResult {
  id?: string;
  timestamp: string;
  plc_instruction?: {
    solid_yellow: number;
    solid_red: number;
    donut_yellow: number;
    donut_red: number;
    tyre_id: string;
  };
  plc_input?: {
    solid_yellow: boolean;
    solid_red: boolean;
    donut_yellow: boolean;
    donut_red: boolean;
    channel: number;
    mark_angle: number;
  };
  detected_marks: DetectedMark[];
  expected_counts: { solid_yellow: number; solid_red: number; donut_yellow: number; donut_red: number };
  actual_counts: { solid_yellow: number; solid_red: number; donut_yellow: number; donut_red: number };
  quality_metrics: QualityMetrics;
  count_match: boolean;
  quality_pass: boolean;
  overall_result: 'ACCEPT' | 'REJECT';
  reject_reasons: string[];
  processing_time_ms: number;
  test_mode?: boolean;
  logged_to_db?: boolean;
  calibration_profile?: string;
}

interface CalibrationProfile {
  id: string;
  name: string;
  isActive: boolean;
  paintMark: {
    circularityThreshold: number;
    fillCompletenessPercent: number;
    diameterMm: number;
  };
  quality: {
    edgeSharpnessMin: number;
    sizeVariancePercent: number;
  };
}

interface SystemStatus {
  camera: { active: boolean; resolution: string; fps: number };
  plc: {
    enabled: boolean;
    ip_address: string;
    slot: number;
    status: PLCStatus | null;
  };
  calibration: { active_profile: string | null; loaded: boolean };
}

// Mark type icons
const MarkIcon = ({ type, color, size = 24 }: { type: 'solid' | 'donut'; color: 'red' | 'yellow'; size?: number }) => {
  const fillColor = color === 'red' ? '#ef4444' : '#eab308';
  
  if (type === 'donut') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24">
        <circle cx="12" cy="12" r="10" fill="none" stroke={fillColor} strokeWidth="4" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24">
      <circle cx="12" cy="12" r="10" fill={fillColor} />
    </svg>
  );
};

// Status badge component
const StatusBadge = ({ status, size = 'md' }: { status: 'ACCEPT' | 'REJECT' | 'PENDING' | 'PROCESSING'; size?: 'sm' | 'md' | 'lg' }) => {
  const colors = {
    ACCEPT: 'bg-green-500/20 text-green-400 border-green-500/30',
    REJECT: 'bg-red-500/20 text-red-400 border-red-500/30',
    PENDING: 'bg-gray-500/20 text-gray-400 border-gray-500/30',
    PROCESSING: 'bg-yellow-500/20 text-yellow-400 border-yellow-500/30'
  };
  
  const sizes = {
    sm: 'px-2 py-0.5 text-xs',
    md: 'px-3 py-1 text-sm',
    lg: 'px-4 py-2 text-lg font-bold'
  };
  
  return (
    <span className={`inline-flex items-center rounded-full border ${colors[status]} ${sizes[size]}`}>
      {status === 'PROCESSING' && (
        <span className="w-2 h-2 mr-2 bg-yellow-400 rounded-full animate-pulse" />
      )}
      {status}
    </span>
  );
};

// Metric card component
const MetricCard = ({ label, value, unit, threshold, isPass }: { 
  label: string; value: number; unit: string; threshold?: number; isPass?: boolean;
}) => {
  const getStatusColor = () => {
    if (isPass === undefined) return 'text-gray-400';
    return isPass ? 'text-green-400' : 'text-red-400';
  };
  
  return (
    <div className="bg-[#1a1a1a] border border-[#333] rounded-lg p-4">
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs text-gray-500 uppercase tracking-wider">{label}</span>
      </div>
      <div className="flex items-baseline gap-1">
        <span className={`text-2xl font-bold ${getStatusColor()}`}>
          {typeof value === 'number' ? value.toFixed(2) : value}
        </span>
        <span className="text-sm text-gray-500">{unit}</span>
      </div>
      {threshold !== undefined && (
        <div className="mt-1 text-xs text-gray-600">Threshold: {threshold}{unit}</div>
      )}
    </div>
  );
};

// Progress ring for quality score
const QualityRing = ({ value, label, color = '#e31837' }: { value: number; label: string; color?: string }) => {
  const circumference = 2 * Math.PI * 45;
  const strokeDashoffset = circumference - (value / 100) * circumference;
  
  return (
    <div className="relative w-28 h-28 flex items-center justify-center">
      <svg className="absolute w-full h-full -rotate-90">
        <circle cx="56" cy="56" r="45" fill="none" stroke="#333" strokeWidth="8" />
        <circle cx="56" cy="56" r="45" fill="none" stroke={color} strokeWidth="8"
          strokeDasharray={circumference} strokeDashoffset={strokeDashoffset}
          strokeLinecap="round" className="transition-all duration-500" />
      </svg>
      <div className="text-center z-10">
        <div className="text-2xl font-bold text-white">{Math.round(value)}%</div>
        <div className="text-xs text-gray-500">{label}</div>
      </div>
    </div>
  );
};

export default function MonitorPage() {
  const [systemStatus, setSystemStatus] = useState<SystemStatus | null>(null);
  const [plcStatus, setPLCStatus] = useState<PLCStatus | null>(null);
  const [activeProfile, setActiveProfile] = useState<CalibrationProfile | null>(null);
  const [currentResult, setCurrentResult] = useState<InspectionResult | null>(null);
  const [inspectionHistory, setInspectionHistory] = useState<InspectionResult[]>([]);
  const [stats, setStats] = useState({ total: 0, accepted: 0, rejected: 0, avgProcessingTime: 0 });
  const [isPolling, setIsPolling] = useState(true);
  const [lastHeartbeat, setLastHeartbeat] = useState<boolean | null>(null);
  const [heartbeatMissed, setHeartbeatMissed] = useState(0);
  
  // Manual test mode state - Updated for BOOL types and image upload
  const [showTestPanel, setShowTestPanel] = useState(false);
  const [testMode, setTestMode] = useState<'simulate' | 'upload'>('simulate');
  const [testInstruction, setTestInstruction] = useState({
    tyre_id: '', 
    solid_yellow: false, 
    solid_red: false, 
    donut_yellow: false, 
    donut_red: false,
    channel: 1,
    mark_angle: 0
  });
  const [isTestRunning, setIsTestRunning] = useState(false);
  const [testImage, setTestImage] = useState<File | null>(null);
  const [testImagePreview, setTestImagePreview] = useState<string | null>(null);
  const [testModeResult, setTestModeResult] = useState<InspectionResult | null>(null);
  
  const pollingRef = useRef<NodeJS.Timeout | null>(null);
  const lastResultIdRef = useRef<string | null>(null);
  
  // Fetch system status
  const fetchSystemStatus = useCallback(async () => {
    try {
      const response = await fetch('http://localhost:8000/api/status');
      if (response.ok) setSystemStatus(await response.json());
    } catch { /* ignore */ }
  }, []);
  
  // Fetch PLC status with heartbeat monitoring
  const fetchPLCStatus = useCallback(async () => {
    try {
      const response = await fetch('http://localhost:8000/api/plc/status');
      if (response.ok) {
        const data = await response.json();
        setPLCStatus(data);
        if (data.output_state) {
          const newHeartbeat = data.output_state.heartbeat;
          if (lastHeartbeat !== null && newHeartbeat === lastHeartbeat) {
            setHeartbeatMissed(prev => prev + 1);
          } else {
            setHeartbeatMissed(0);
          }
          setLastHeartbeat(newHeartbeat);
        }
      }
    } catch { /* ignore */ }
  }, [lastHeartbeat]);
  
  // Fetch active calibration profile
  const fetchActiveProfile = useCallback(async () => {
    try {
      const response = await fetch('http://localhost:8000/api/calibration/active');
      if (response.ok) setActiveProfile(await response.json());
    } catch { /* ignore */ }
  }, []);
  
  // Fetch latest inspection result
  const fetchLatestInspection = useCallback(async () => {
    try {
      const response = await fetch('http://localhost:8000/api/inspect/latest');
      if (response.ok) {
        const data = await response.json();
        if (data.full_result) {
          const result = data.full_result;
          if (lastResultIdRef.current !== result.id) {
            lastResultIdRef.current = result.id;
            setCurrentResult(result);
            setInspectionHistory(prev => [result, ...prev.slice(0, 49)]);
            setStats(prev => ({
              total: prev.total + 1,
              accepted: result.overall_result === 'ACCEPT' ? prev.accepted + 1 : prev.accepted,
              rejected: result.overall_result === 'REJECT' ? prev.rejected + 1 : prev.rejected,
              avgProcessingTime: ((prev.avgProcessingTime * prev.total) + result.processing_time_ms) / (prev.total + 1)
            }));
          }
        }
      }
    } catch { /* ignore */ }
  }, []);
  
  // Fetch inspection stats
  const fetchStats = useCallback(async () => {
    try {
      const response = await fetch('http://localhost:8000/api/inspect/stats?hours=24');
      if (response.ok) {
        const data = await response.json();
        setStats({
          total: data.total || 0, accepted: data.accepted || 0,
          rejected: data.rejected || 0, avgProcessingTime: data.avg_processing_time || 0
        });
      }
    } catch { /* ignore */ }
  }, []);
  
  // Simulate PLC trigger (logs to database)
  const runTestInspection = async () => {
    setIsTestRunning(true);
    try {
      const response = await fetch('http://localhost:8000/api/plc/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tyre_id: testInstruction.tyre_id || `TEST-${Date.now()}`,
          solid_yellow: testInstruction.solid_yellow,
          solid_red: testInstruction.solid_red,
          donut_yellow: testInstruction.donut_yellow,
          donut_red: testInstruction.donut_red,
          channel: testInstruction.channel,
          mark_angle: testInstruction.mark_angle,
          mark_time: 100
        })
      });
      if (response.ok) {
        await new Promise(resolve => setTimeout(resolve, 1000));
        await fetchLatestInspection();
      }
    } catch (error) {
      console.error('Failed to run test:', error);
    } finally {
      setIsTestRunning(false);
    }
  };
  
  // Test mode with image upload (does NOT log to database)
  const runTestModeInspection = async () => {
    if (!testImage) return;
    
    setIsTestRunning(true);
    setTestModeResult(null);
    
    try {
      const formData = new FormData();
      formData.append('file', testImage);
      formData.append('solid_yellow', testInstruction.solid_yellow.toString());
      formData.append('solid_red', testInstruction.solid_red.toString());
      formData.append('donut_yellow', testInstruction.donut_yellow.toString());
      formData.append('donut_red', testInstruction.donut_red.toString());
      formData.append('channel', testInstruction.channel.toString());
      formData.append('mark_angle', testInstruction.mark_angle.toString());
      
      const response = await fetch('http://localhost:8000/api/test-mode/inspect', {
        method: 'POST',
        body: formData
      });
      
      if (response.ok) {
        const result = await response.json();
        setTestModeResult(result);
      }
    } catch (error) {
      console.error('Failed to run test mode inspection:', error);
    } finally {
      setIsTestRunning(false);
    }
  };
  
  // Handle image selection for test mode
  const handleImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setTestImage(file);
      const reader = new FileReader();
      reader.onload = () => setTestImagePreview(reader.result as string);
      reader.readAsDataURL(file);
    }
  };
  
  // Reconnect to PLC
  const reconnectPLC = async () => {
    try {
      await fetch('http://localhost:8000/api/plc/reconnect', { method: 'POST' });
      await fetchPLCStatus();
    } catch { /* ignore */ }
  };
  
  // Polling loop
  useEffect(() => {
    if (isPolling) {
      fetchSystemStatus(); fetchPLCStatus(); fetchActiveProfile(); fetchLatestInspection(); fetchStats();
      
      pollingRef.current = setInterval(() => {
        fetchPLCStatus(); fetchLatestInspection();
      }, 500);
      
      const slowPoll = setInterval(() => {
        fetchSystemStatus(); fetchStats();
      }, 5000);
      
      return () => {
        if (pollingRef.current) clearInterval(pollingRef.current);
        clearInterval(slowPoll);
      };
    }
  }, [isPolling, fetchSystemStatus, fetchPLCStatus, fetchActiveProfile, fetchLatestInspection, fetchStats]);
  
  const getProcessingStatus = () => {
    if (plcStatus?.output_state?.busy) return 'PROCESSING';
    if (currentResult) return currentResult.overall_result;
    return 'PENDING';
  };
  
  const isPLCHealthy = plcStatus?.enabled && (plcStatus?.connected || plcStatus?.simulation_mode) && heartbeatMissed < 3;
  
  return (
    <DashboardLayout>
      <div className="h-full flex flex-col gap-4 p-4 overflow-auto">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-white">Live Monitoring</h1>
            <p className="text-sm text-gray-500">Real-time tyre mark inspection control center</p>
          </div>
          
          <div className="flex items-center gap-4">
            {/* Status Indicators */}
            <div className="flex items-center gap-3 px-4 py-2 bg-[#1a1a1a] border border-[#333] rounded-lg">
              <div className="flex items-center gap-2">
                <span className={`w-2 h-2 rounded-full ${systemStatus?.camera?.active ? 'bg-green-500' : 'bg-red-500'}`} />
                <span className="text-xs text-gray-400">Camera</span>
              </div>
              <div className="w-px h-4 bg-[#333]" />
              <div className="flex items-center gap-2">
                <span className={`w-2 h-2 rounded-full ${
                  isPLCHealthy ? plcStatus?.simulation_mode ? 'bg-yellow-500' : 'bg-green-500' : 'bg-red-500 animate-pulse'
                }`} />
                <span className="text-xs text-gray-400">PLC {plcStatus?.simulation_mode ? '(Sim)' : ''}</span>
              </div>
              <div className="w-px h-4 bg-[#333]" />
              <div className="flex items-center gap-2">
                <span className={`w-2 h-2 rounded-full ${activeProfile ? 'bg-green-500' : 'bg-red-500'}`} />
                <span className="text-xs text-gray-400">Calibration</span>
              </div>
            </div>
            
            <button onClick={() => setShowTestPanel(!showTestPanel)}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                showTestPanel ? 'bg-purple-600 text-white' : 'bg-[#1a1a1a] border border-[#333] text-gray-400 hover:text-white'
              }`}>
              🧪 Test Mode
            </button>
            
            <button onClick={() => setIsPolling(!isPolling)}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                isPolling ? 'bg-green-600 text-white' : 'bg-[#1a1a1a] border border-[#333] text-gray-400'
              }`}>
              {isPolling ? '● Live' : '○ Paused'}
            </button>
          </div>
        </div>
        
        {/* Test Panel */}
        {showTestPanel && (
          <div className="bg-purple-900/20 border border-purple-500/30 rounded-xl p-4">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-semibold text-purple-400">🧪 Test Mode - Allen Bradley CompactLogix 5380</h3>
              <div className="flex items-center gap-2">
                <button onClick={() => setTestMode('simulate')}
                  className={`px-3 py-1 rounded text-xs font-medium ${
                    testMode === 'simulate' ? 'bg-purple-600 text-white' : 'bg-[#1a1a1a] text-gray-400'
                  }`}>
                  Simulate PLC
                </button>
                <button onClick={() => setTestMode('upload')}
                  className={`px-3 py-1 rounded text-xs font-medium ${
                    testMode === 'upload' ? 'bg-purple-600 text-white' : 'bg-[#1a1a1a] text-gray-400'
                  }`}>
                  Upload Image
                </button>
                <span className="text-xs text-purple-400/60 ml-2">
                  {testMode === 'upload' ? '(No DB logging)' : '(Logs to DB)'}
                </span>
              </div>
            </div>
            
            <div className="grid grid-cols-12 gap-4">
              {/* PLC Input Configuration */}
              <div className="col-span-7 space-y-4">
                <div className="grid grid-cols-5 gap-4">
                  <div>
                    <label className="block text-xs text-gray-500 mb-1">Channel</label>
                    <input type="number" min={1} max={10} value={testInstruction.channel}
                      onChange={e => setTestInstruction(prev => ({ ...prev, channel: parseInt(e.target.value) || 1 }))}
                      className="w-full bg-[#111] border border-[#333] rounded px-3 py-2 text-sm text-white" />
                  </div>
                  <div>
                    <label className="block text-xs text-gray-500 mb-1">Mark Angle (°)</label>
                    <input type="number" min={0} max={360} value={testInstruction.mark_angle}
                      onChange={e => setTestInstruction(prev => ({ ...prev, mark_angle: parseFloat(e.target.value) || 0 }))}
                      className="w-full bg-[#111] border border-[#333] rounded px-3 py-2 text-sm text-white" />
                  </div>
                  {testMode === 'simulate' && (
                    <div className="col-span-3">
                      <label className="block text-xs text-gray-500 mb-1">Tyre ID</label>
                      <input type="text" value={testInstruction.tyre_id}
                        onChange={e => setTestInstruction(prev => ({ ...prev, tyre_id: e.target.value }))}
                        placeholder="Auto-generate" className="w-full bg-[#111] border border-[#333] rounded px-3 py-2 text-sm text-white" />
                    </div>
                  )}
                </div>
                
                {/* Mark Type Checkboxes (BOOL values) */}
                <div className="grid grid-cols-4 gap-3">
                  {[
                    { key: 'solid_yellow', label: 'Solid Yellow', color: 'yellow', type: 'solid' },
                    { key: 'solid_red', label: 'Solid Red', color: 'red', type: 'solid' },
                    { key: 'donut_yellow', label: 'Donut Yellow', color: 'yellow', type: 'donut' },
                    { key: 'donut_red', label: 'Donut Red', color: 'red', type: 'donut' }
                  ].map(item => (
                    <label key={item.key} 
                      className={`flex items-center gap-2 p-3 rounded-lg cursor-pointer transition-all ${
                        testInstruction[item.key as keyof typeof testInstruction] 
                          ? item.color === 'yellow' ? 'bg-yellow-900/30 border border-yellow-500/50' : 'bg-red-900/30 border border-red-500/50'
                          : 'bg-[#111] border border-[#333]'
                      }`}>
                      <input type="checkbox"
                        checked={testInstruction[item.key as keyof typeof testInstruction] as boolean}
                        onChange={e => setTestInstruction(prev => ({ ...prev, [item.key]: e.target.checked }))}
                        className="sr-only" />
                      <MarkIcon type={item.type as 'solid' | 'donut'} color={item.color as 'red' | 'yellow'} size={20} />
                      <span className={`text-xs ${testInstruction[item.key as keyof typeof testInstruction] ? 'text-white' : 'text-gray-500'}`}>
                        {item.label}
                      </span>
                      <span className={`ml-auto text-xs font-medium ${
                        testInstruction[item.key as keyof typeof testInstruction] 
                          ? item.color === 'yellow' ? 'text-yellow-400' : 'text-red-400'
                          : 'text-gray-600'
                      }`}>
                        {testInstruction[item.key as keyof typeof testInstruction] ? '✓' : '○'}
                      </span>
                    </label>
                  ))}
                </div>
              </div>
              
              {/* Image Upload (Test Mode only) */}
              <div className="col-span-3">
                {testMode === 'upload' ? (
                  <div className="h-full">
                    <label className="block text-xs text-gray-500 mb-1">Tyre Image</label>
                    <div className="relative h-28 bg-[#111] border border-dashed border-[#444] rounded-lg overflow-hidden cursor-pointer hover:border-purple-500/50 transition-all"
                      onClick={() => document.getElementById('testImageInput')?.click()}>
                      {testImagePreview ? (
                        <img src={testImagePreview} alt="Test" className="w-full h-full object-contain" />
                      ) : (
                        <div className="absolute inset-0 flex flex-col items-center justify-center text-gray-500">
                          <svg className="w-8 h-8 mb-1" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                          </svg>
                          <span className="text-xs">Click to upload</span>
                        </div>
                      )}
                      <input id="testImageInput" type="file" accept="image/*" onChange={handleImageSelect} className="hidden" />
                    </div>
                  </div>
                ) : (
                  <div className="h-full flex flex-col justify-center text-center p-4 bg-[#111] rounded-lg">
                    <p className="text-xs text-gray-500 mb-2">Simulation Mode</p>
                    <p className="text-[10px] text-gray-600">Uses live camera feed</p>
                    <p className="text-[10px] text-gray-600 mt-1">Results logged to database</p>
                  </div>
                )}
              </div>
              
              {/* Run Button */}
              <div className="col-span-2 flex items-end">
                <button 
                  onClick={testMode === 'upload' ? runTestModeInspection : runTestInspection} 
                  disabled={isTestRunning || (testMode === 'upload' && !testImage)}
                  className={`w-full px-4 py-3 rounded-lg font-medium transition-all ${
                    isTestRunning || (testMode === 'upload' && !testImage)
                      ? 'bg-gray-600 text-gray-400 cursor-not-allowed' 
                      : 'bg-purple-600 hover:bg-purple-700 text-white'
                  }`}>
                  {isTestRunning ? '⏳ Running...' : '▶ Run Test'}
                </button>
              </div>
            </div>
            
            {/* Test Mode Result (for upload mode) */}
            {testModeResult && testMode === 'upload' && (
              <div className={`mt-4 p-4 rounded-lg ${
                testModeResult.overall_result === 'ACCEPT' ? 'bg-green-900/20 border border-green-500/30' : 'bg-red-900/20 border border-red-500/30'
              }`}>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-sm font-medium text-white">Test Result (Not Logged)</span>
                  <StatusBadge status={testModeResult.overall_result as 'ACCEPT' | 'REJECT'} size="md" />
                </div>
                <div className="grid grid-cols-4 gap-4 text-xs">
                  <div>
                    <span className="text-gray-500">Processing:</span>
                    <span className="ml-1 text-white">{testModeResult.processing_time_ms}ms</span>
                  </div>
                  <div>
                    <span className="text-gray-500">Marks Detected:</span>
                    <span className="ml-1 text-white">{testModeResult.detected_marks?.length || 0}</span>
                  </div>
                  <div>
                    <span className="text-gray-500">Count Match:</span>
                    <span className={`ml-1 ${testModeResult.count_match ? 'text-green-400' : 'text-red-400'}`}>
                      {testModeResult.count_match ? '✓' : '✗'}
                    </span>
                  </div>
                  <div>
                    <span className="text-gray-500">Quality Pass:</span>
                    <span className={`ml-1 ${testModeResult.quality_pass ? 'text-green-400' : 'text-red-400'}`}>
                      {testModeResult.quality_pass ? '✓' : '✗'}
                    </span>
                  </div>
                </div>
                {testModeResult.reject_reasons && testModeResult.reject_reasons.length > 0 && (
                  <div className="mt-2 pt-2 border-t border-red-500/30">
                    <span className="text-xs text-red-400">Reasons: </span>
                    <span className="text-xs text-red-300">{testModeResult.reject_reasons.join(', ')}</span>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
        
        {/* Main Content Grid */}
        <div className="flex-1 grid grid-cols-12 gap-4 min-h-0">
          {/* Left Column - Camera Feed & PLC */}
          <div className="col-span-5 flex flex-col gap-4">
            {/* Live Camera Feed */}
            <div className="flex-1 bg-[#1a1a1a] border border-[#333] rounded-xl overflow-hidden">
              <div className="flex items-center justify-between px-4 py-2 border-b border-[#333]">
                <div className="flex items-center gap-2">
                  <span className={`w-2 h-2 rounded-full ${plcStatus?.output_state?.busy ? 'bg-red-500 animate-pulse' : 'bg-gray-500'}`} />
                  <span className="text-sm font-medium text-white">Live Camera Feed</span>
                </div>
                <span className="text-xs text-gray-500">Logitech C922 Pro • 1920×1080</span>
              </div>
              <div className="relative aspect-video bg-black flex items-center justify-center">
                {systemStatus?.camera?.active ? (
                  <img src="http://localhost:8000/api/video/stream" alt="Live Feed" className="w-full h-full object-contain" />
                ) : (
                  <div className="text-center">
                    <svg className="w-16 h-16 mx-auto text-gray-700 mb-2" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
                    </svg>
                    <p className="text-gray-600 text-sm">Camera not connected</p>
                  </div>
                )}
                {currentResult?.detected_marks && (
                  <div className="absolute inset-0 pointer-events-none">
                    {currentResult.detected_marks.map((mark, idx) => (
                      <div key={mark.id}
                        className={`absolute w-8 h-8 border-2 rounded-full ${mark.status === 'pass' ? 'border-green-500' : 'border-red-500'}`}
                        style={{ left: `${(mark.x / 1920) * 100}%`, top: `${(mark.y / 1080) * 100}%`, transform: 'translate(-50%, -50%)' }}>
                        <span className={`absolute -top-5 left-1/2 -translate-x-1/2 text-[10px] px-1 rounded ${mark.status === 'pass' ? 'bg-green-500' : 'bg-red-500'} text-white`}>
                          {idx + 1}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
            
            {/* PLC Status Panel */}
            <div className="bg-[#1a1a1a] border border-[#333] rounded-xl p-4">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                  <svg className="w-4 h-4 text-blue-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 3v2m6-2v2M9 19v2m6-2v2M5 9H3m2 6H3m18-6h-2m2 6h-2M7 19h10a2 2 0 002-2V7a2 2 0 00-2-2H7a2 2 0 00-2 2v10a2 2 0 002 2zM9 9h6v6H9V9z" />
                  </svg>
                  Allen Bradley CompactLogix 5380
                </h3>
                <div className="flex items-center gap-2">
                  <span className={`text-xs px-2 py-0.5 rounded ${
                    plcStatus?.connected ? 'bg-green-500/20 text-green-400' : plcStatus?.simulation_mode ? 'bg-yellow-500/20 text-yellow-400' : 'bg-red-500/20 text-red-400'
                  }`}>
                    {plcStatus?.connected ? 'Connected' : plcStatus?.simulation_mode ? 'Simulation' : 'Disconnected'}
                  </span>
                  {!plcStatus?.connected && !plcStatus?.simulation_mode && (
                    <button onClick={reconnectPLC} className="text-xs text-blue-400 hover:text-blue-300">Reconnect</button>
                  )}
                </div>
              </div>
              
              {/* PLC Output State */}
              <div className="grid grid-cols-4 gap-2 mb-4">
                <div className="bg-[#111] rounded-lg p-2 text-center">
                  <div className={`text-lg font-bold ${plcStatus?.output_state?.ready ? 'text-green-400' : 'text-gray-600'}`}>
                    {plcStatus?.output_state?.ready ? '✓' : '○'}
                  </div>
                  <div className="text-[10px] text-gray-600">Ready</div>
                </div>
                <div className="bg-[#111] rounded-lg p-2 text-center">
                  <div className={`text-lg font-bold ${plcStatus?.output_state?.busy ? 'text-yellow-400 animate-pulse' : 'text-gray-600'}`}>
                    {plcStatus?.output_state?.busy ? '⚙' : '○'}
                  </div>
                  <div className="text-[10px] text-gray-600">Busy</div>
                </div>
                <div className="bg-[#111] rounded-lg p-2 text-center">
                  <div className={`text-lg font-bold ${
                    plcStatus?.output_state?.result === 1 ? 'text-green-400' : plcStatus?.output_state?.result === 2 ? 'text-red-400' : 'text-gray-600'
                  }`}>
                    {plcStatus?.output_state?.result === 1 ? '✓' : plcStatus?.output_state?.result === 2 ? '✗' : '○'}
                  </div>
                  <div className="text-[10px] text-gray-600">Result</div>
                </div>
                <div className="bg-[#111] rounded-lg p-2 text-center">
                  <div className={`text-lg font-bold ${plcStatus?.output_state?.heartbeat ? 'text-blue-400' : 'text-gray-700'}`}>♥</div>
                  <div className="text-[10px] text-gray-600">Heartbeat</div>
                </div>
              </div>
              
              {plcStatus?.current_instruction ? (
                <div className="space-y-3">
                  <div className="text-xs text-gray-500">Current Instruction:</div>
                  <div className="grid grid-cols-4 gap-2">
                    {[
                      { type: 'solid', color: 'yellow', enabled: plcStatus.current_instruction.solid_yellow, label: 'Solid Yellow' },
                      { type: 'solid', color: 'red', enabled: plcStatus.current_instruction.solid_red, label: 'Solid Red' },
                      { type: 'donut', color: 'yellow', enabled: plcStatus.current_instruction.donut_yellow, label: 'Donut Yellow' },
                      { type: 'donut', color: 'red', enabled: plcStatus.current_instruction.donut_red, label: 'Donut Red' }
                    ].map(item => (
                      <div key={item.label} className={`bg-[#111] rounded-lg p-2 text-center ${item.enabled ? 'ring-1 ring-opacity-50 ' + (item.color === 'yellow' ? 'ring-yellow-500' : 'ring-red-500') : ''}`}>
                        <MarkIcon type={item.type as 'solid' | 'donut'} color={item.color as 'red' | 'yellow'} size={16} />
                        <div className={`text-lg font-bold ${item.enabled ? (item.color === 'yellow' ? 'text-yellow-500' : 'text-red-500') : 'text-gray-600'}`}>
                          {item.enabled ? '✓' : '○'}
                        </div>
                        <div className="text-[10px] text-gray-600">{item.label}</div>
                      </div>
                    ))}
                  </div>
                  <div className="text-xs text-gray-500 pt-2 border-t border-[#333] space-y-1">
                    <div>Tyre ID: <span className="text-white">{plcStatus.current_instruction.tyre_id}</span></div>
                    <div>Channel: <span className="text-white">{plcStatus.current_instruction.channel || 1}</span></div>
                  </div>
                </div>
              ) : (
                <div className="text-center py-4 text-gray-600">
                  <p className="text-sm">Waiting for PLC instruction...</p>
                  <p className="text-xs mt-1">Monitoring VisionSystem_MarkingDone tag</p>
                </div>
              )}
            </div>
          </div>
          
          {/* Center Column - Analysis Results */}
          <div className="col-span-4 flex flex-col gap-4">
            {/* Current Status */}
            <div className={`p-4 rounded-xl border ${
              currentResult?.overall_result === 'ACCEPT' ? 'bg-green-900/20 border-green-500/30' :
              currentResult?.overall_result === 'REJECT' ? 'bg-red-900/20 border-red-500/30' : 'bg-[#1a1a1a] border-[#333]'
            }`}>
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs text-gray-500 mb-1">INSPECTION RESULT</p>
                  <StatusBadge status={getProcessingStatus()} size="lg" />
                </div>
                <div className="text-right">
                  <p className="text-xs text-gray-500">Processing Time</p>
                  <p className="text-lg font-mono text-white">{currentResult ? `${currentResult.processing_time_ms.toFixed(0)}ms` : '--'}</p>
                </div>
              </div>
              
              {currentResult?.reject_reasons && currentResult.reject_reasons.length > 0 && (
                <div className="mt-3 pt-3 border-t border-red-500/30">
                  <p className="text-xs text-red-400 font-medium mb-1">Rejection Reasons:</p>
                  <ul className="text-xs text-red-300 space-y-0.5">
                    {currentResult.reject_reasons.slice(0, 3).map((reason, idx) => (
                      <li key={idx}>• {reason}</li>
                    ))}
                    {currentResult.reject_reasons.length > 3 && (
                      <li className="text-red-400">+{currentResult.reject_reasons.length - 3} more...</li>
                    )}
                  </ul>
                </div>
              )}
            </div>
            
            {/* Mark Count Comparison */}
            <div className="bg-[#1a1a1a] border border-[#333] rounded-xl p-4">
              <h3 className="text-sm font-semibold text-white mb-3 flex items-center gap-2">
                <svg className="w-4 h-4 text-purple-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                </svg>
                Mark Count Verification
              </h3>
              
              <div className="space-y-2">
                {['solid_yellow', 'solid_red', 'donut_yellow', 'donut_red'].map((markType) => {
                  const expected = currentResult?.expected_counts?.[markType as keyof typeof currentResult.expected_counts] || 0;
                  const actual = currentResult?.actual_counts?.[markType as keyof typeof currentResult.actual_counts] || 0;
                  const match = expected === actual;
                  const type = markType.includes('solid') ? 'solid' : 'donut';
                  const color = markType.includes('yellow') ? 'yellow' : 'red';
                  const label = markType.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
                  
                  return (
                    <div key={markType} className="flex items-center justify-between py-2 px-3 bg-[#111] rounded-lg">
                      <div className="flex items-center gap-2">
                        <MarkIcon type={type as 'solid' | 'donut'} color={color as 'red' | 'yellow'} size={16} />
                        <span className="text-xs text-gray-400">{label}</span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-xs text-gray-500">Expected: <span className="text-white font-medium">{expected}</span></span>
                        <span className="text-xs text-gray-500">Detected: <span className={`font-medium ${match ? 'text-green-400' : 'text-red-400'}`}>{actual}</span></span>
                        {currentResult && (
                          <span className={`w-4 h-4 rounded-full flex items-center justify-center ${match ? 'bg-green-500/20' : 'bg-red-500/20'}`}>
                            {match ? <span className="text-green-400 text-xs">✓</span> : <span className="text-red-400 text-xs">✗</span>}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
              
              {currentResult && (
                <div className="mt-3 pt-3 border-t border-[#333] flex items-center justify-between">
                  <span className="text-xs text-gray-500">Count Match Status</span>
                  <span className={`text-xs font-medium ${currentResult.count_match ? 'text-green-400' : 'text-red-400'}`}>
                    {currentResult.count_match ? '✓ All counts match' : '✗ Count mismatch detected'}
                  </span>
                </div>
              )}
            </div>
            
            {/* Quality Metrics */}
            <div className="bg-[#1a1a1a] border border-[#333] rounded-xl p-4 flex-1">
              <h3 className="text-sm font-semibold text-white mb-3 flex items-center gap-2">
                <svg className="w-4 h-4 text-cyan-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                </svg>
                Quality Metrics
              </h3>
              
              <div className="grid grid-cols-2 gap-3">
                <MetricCard label="Circularity" value={currentResult?.quality_metrics?.avg_circularity || 0} unit=""
                  threshold={activeProfile?.paintMark?.circularityThreshold}
                  isPass={currentResult ? (currentResult.quality_metrics?.avg_circularity || 0) >= (activeProfile?.paintMark?.circularityThreshold || 0.85) : undefined} />
                <MetricCard label="Fill %" value={currentResult?.quality_metrics?.avg_fill_percent || 0} unit="%"
                  threshold={activeProfile?.paintMark?.fillCompletenessPercent}
                  isPass={currentResult ? (currentResult.quality_metrics?.avg_fill_percent || 0) >= (activeProfile?.paintMark?.fillCompletenessPercent || 90) : undefined} />
                <MetricCard label="Edge Sharpness" value={currentResult?.quality_metrics?.avg_edge_sharpness || 0} unit=""
                  threshold={activeProfile?.quality?.edgeSharpnessMin}
                  isPass={currentResult ? (currentResult.quality_metrics?.avg_edge_sharpness || 0) >= (activeProfile?.quality?.edgeSharpnessMin || 0.7) : undefined} />
                <MetricCard label="Size Variance" value={currentResult?.quality_metrics?.avg_size_variance || 0} unit="%"
                  threshold={activeProfile?.quality?.sizeVariancePercent}
                  isPass={currentResult ? (currentResult.quality_metrics?.avg_size_variance || 0) <= (activeProfile?.quality?.sizeVariancePercent || 15) : undefined} />
              </div>
            </div>
          </div>
          
          {/* Right Column - Stats */}
          <div className="col-span-3 flex flex-col gap-4">
            {/* Session Statistics */}
            <div className="bg-[#1a1a1a] border border-[#333] rounded-xl p-4">
              <h3 className="text-sm font-semibold text-white mb-4">Session Statistics (24h)</h3>
              
              <div className="flex justify-center mb-4">
                <QualityRing 
                  value={stats.total > 0 ? (stats.accepted / stats.total) * 100 : 0}
                  label="Pass Rate"
                  color={stats.total > 0 && (stats.accepted / stats.total) >= 0.95 ? '#22c55e' : '#e31837'} />
              </div>
              
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="bg-[#111] rounded-lg p-2">
                  <div className="text-lg font-bold text-white">{stats.total}</div>
                  <div className="text-[10px] text-gray-500">Total</div>
                </div>
                <div className="bg-[#111] rounded-lg p-2">
                  <div className="text-lg font-bold text-green-400">{stats.accepted}</div>
                  <div className="text-[10px] text-gray-500">Accepted</div>
                </div>
                <div className="bg-[#111] rounded-lg p-2">
                  <div className="text-lg font-bold text-red-400">{stats.rejected}</div>
                  <div className="text-[10px] text-gray-500">Rejected</div>
                </div>
              </div>
              
              <div className="mt-3 pt-3 border-t border-[#333] text-center">
                <p className="text-xs text-gray-500">Avg. Processing Time</p>
                <p className="text-lg font-mono text-white">{stats.avgProcessingTime.toFixed(0)}ms</p>
              </div>
            </div>
            
            {/* Active Calibration */}
            <div className="bg-[#1a1a1a] border border-[#333] rounded-xl p-4">
              <h3 className="text-sm font-semibold text-white mb-2">Active Calibration</h3>
              {activeProfile ? (
                <div className="space-y-2">
                  <p className="text-sm text-[#e31837] font-medium">{activeProfile.name}</p>
                  <div className="text-xs text-gray-500 space-y-1">
                    <p>Circularity: ≥{activeProfile.paintMark?.circularityThreshold || 0.85}</p>
                    <p>Fill: ≥{activeProfile.paintMark?.fillCompletenessPercent || 90}%</p>
                    <p>Mark Size: {activeProfile.paintMark?.diameterMm || 12}mm</p>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-red-400">No calibration profile active</p>
              )}
            </div>
            
            {/* Recent History */}
            <div className="bg-[#1a1a1a] border border-[#333] rounded-xl p-4 flex-1 overflow-hidden flex flex-col">
              <h3 className="text-sm font-semibold text-white mb-3">Recent Inspections</h3>
              
              <div className="flex-1 overflow-y-auto space-y-2 min-h-0">
                {inspectionHistory.length > 0 ? (
                  inspectionHistory.slice(0, 10).map((result) => (
                    <div key={result.id}
                      className={`flex items-center justify-between p-2 rounded-lg ${result.overall_result === 'ACCEPT' ? 'bg-green-900/10' : 'bg-red-900/10'}`}>
                      <div className="flex items-center gap-2">
                        <span className={`w-2 h-2 rounded-full ${result.overall_result === 'ACCEPT' ? 'bg-green-500' : 'bg-red-500'}`} />
                        <span className="text-xs text-gray-400">{new Date(result.timestamp).toLocaleTimeString()}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-gray-500">{result.detected_marks?.length || 0} marks</span>
                        <StatusBadge status={result.overall_result} size="sm" />
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="text-center py-8 text-gray-600">
                    <p className="text-sm">No inspections yet</p>
                    <p className="text-xs mt-1">Waiting for PLC triggers</p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
        
        {/* Footer */}
        <div className="flex items-center justify-between px-4 py-2 bg-[#111] border border-[#333] rounded-lg text-xs text-gray-500">
          <div className="flex items-center gap-4">
            <span>PLC: Allen Bradley CompactLogix 5380 ({plcStatus?.ip_address || 'N/A'})</span>
            <span>•</span>
            <span>Camera: Logitech C922 Pro</span>
            <span>•</span>
            <span>Resolution: 1920×1080 @ 30fps</span>
          </div>
          <div className="flex items-center gap-4">
            <span>Active Profile: {activeProfile?.name || 'None'}</span>
            <span>•</span>
            <span>© 2025 Apollo Tyres | BU4 Vision System</span>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
