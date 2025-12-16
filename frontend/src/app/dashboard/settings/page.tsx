'use client';

import { useState, useEffect, useCallback } from 'react';
import DashboardLayout from '@/components/ui/DashboardLayout';

interface SystemSettings {
  [key: string]: {
    value: string;
    description: string;
  };
}

interface SystemStatus {
  timestamp: string;
  platform: string;
  cpu_usage_percent: number | null;
  memory: {
    total_mb: number;
    used_mb: number;
    available_mb: number;
    usage_percent: number;
  } | null;
  cpu_temperature_c: number | null;
  camera: {
    active: boolean;
    has_frame: boolean;
  };
  plc: {
    connected: boolean;
    simulation_mode: boolean;
    ready: boolean;
    busy: boolean;
  } | null;
  recent_inspections_1h: number | null;
}

interface PLCTagInfo {
  protocol: string;
  plc_model: string;
  port: number;
  input_tags: {
    description: string;
    tags: { name: string; type: string; description: string }[];
  };
  output_tags: {
    description: string;
    tags: { name: string; type: string; description: string }[];
  };
  error_codes: Record<string, string>;
  result_codes: Record<string, string>;
}

// Toggle Switch Component
const ToggleSwitch = ({ enabled, onChange, disabled }: { enabled: boolean; onChange: (value: boolean) => void; disabled?: boolean }) => (
  <button
    onClick={() => !disabled && onChange(!enabled)}
    className={`relative w-12 h-6 rounded-full transition-colors ${
      enabled ? 'bg-green-500' : 'bg-gray-600'
    } ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
  >
    <span className={`absolute top-1 w-4 h-4 bg-white rounded-full transition-transform ${
      enabled ? 'translate-x-7' : 'translate-x-1'
    }`} />
  </button>
);

// Setting Row Component
const SettingRow = ({ 
  label, description, value, type, options, onChange, disabled 
}: { 
  label: string; 
  description: string; 
  value: string; 
  type: 'text' | 'number' | 'toggle' | 'select';
  options?: { value: string; label: string }[];
  onChange: (value: string) => void;
  disabled?: boolean;
}) => (
  <div className="flex items-center justify-between py-4 border-b border-[#222]">
    <div className="flex-1">
      <p className="text-sm text-white font-medium">{label}</p>
      <p className="text-xs text-gray-500 mt-0.5">{description}</p>
    </div>
    <div className="ml-4">
      {type === 'toggle' ? (
        <ToggleSwitch 
          enabled={value === 'true'} 
          onChange={v => onChange(v ? 'true' : 'false')}
          disabled={disabled}
        />
      ) : type === 'select' && options ? (
        <select
          value={value}
          onChange={e => onChange(e.target.value)}
          disabled={disabled}
          className="bg-[#111] border border-[#333] rounded-lg px-3 py-2 text-sm text-white disabled:opacity-50"
        >
          {options.map(opt => (
            <option key={opt.value} value={opt.value}>{opt.label}</option>
          ))}
        </select>
      ) : type === 'number' ? (
        <input
          type="number"
          value={value}
          onChange={e => onChange(e.target.value)}
          disabled={disabled}
          className="w-24 bg-[#111] border border-[#333] rounded-lg px-3 py-2 text-sm text-white text-right disabled:opacity-50"
        />
      ) : (
        <input
          type="text"
          value={value}
          onChange={e => onChange(e.target.value)}
          disabled={disabled}
          className="w-64 bg-[#111] border border-[#333] rounded-lg px-3 py-2 text-sm text-white disabled:opacity-50"
        />
      )}
    </div>
  </div>
);

// System Status Card
const StatusCard = ({ label, value, status, unit }: { label: string; value: string | number | null; status: 'good' | 'warn' | 'error' | 'neutral'; unit?: string }) => {
  const colors = {
    good: 'text-green-400',
    warn: 'text-yellow-400',
    error: 'text-red-400',
    neutral: 'text-gray-400'
  };
  
  return (
    <div className="bg-[#111] rounded-lg p-3">
      <p className="text-xs text-gray-500">{label}</p>
      <p className={`text-lg font-bold ${colors[status]}`}>
        {value !== null ? value : '--'}{unit && <span className="text-xs text-gray-500 ml-1">{unit}</span>}
      </p>
    </div>
  );
};

export default function SettingsPage() {
  const [settings, setSettings] = useState<SystemSettings>({});
  const [originalSettings, setOriginalSettings] = useState<SystemSettings>({});
  const [systemStatus, setSystemStatus] = useState<SystemStatus | null>(null);
  const [plcTags, setPLCTags] = useState<PLCTagInfo | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [hasChanges, setHasChanges] = useState(false);
  const [activeTab, setActiveTab] = useState<'general' | 'system' | 'plc'>('general');
  const [statusPolling, setStatusPolling] = useState(true);

  const fetchSettings = useCallback(async () => {
    try {
      const response = await fetch('http://localhost:8000/api/settings');
      if (response.ok) {
        const data = await response.json();
        setSettings(data);
        setOriginalSettings(data);
      }
    } catch (error) {
      console.error('Failed to fetch settings:', error);
    }
  }, []);

  const fetchSystemStatus = useCallback(async () => {
    try {
      const response = await fetch('http://localhost:8000/api/system/status/realtime');
      if (response.ok) {
        setSystemStatus(await response.json());
      }
    } catch (error) {
      console.error('Failed to fetch system status:', error);
    }
  }, []);

  const fetchPLCTags = useCallback(async () => {
    try {
      const response = await fetch('http://localhost:8000/api/plc/tags');
      if (response.ok) {
        setPLCTags(await response.json());
      }
    } catch (error) {
      console.error('Failed to fetch PLC tags:', error);
    }
  }, []);

  useEffect(() => {
    const loadData = async () => {
      setIsLoading(true);
      await Promise.all([fetchSettings(), fetchSystemStatus(), fetchPLCTags()]);
      setIsLoading(false);
    };
    loadData();
  }, [fetchSettings, fetchSystemStatus, fetchPLCTags]);

  // Status polling
  useEffect(() => {
    if (statusPolling && activeTab === 'system') {
      const interval = setInterval(fetchSystemStatus, 2000);
      return () => clearInterval(interval);
    }
  }, [statusPolling, activeTab, fetchSystemStatus]);

  // Track changes
  useEffect(() => {
    const changed = Object.keys(settings).some(
      key => settings[key]?.value !== originalSettings[key]?.value
    );
    setHasChanges(changed);
  }, [settings, originalSettings]);

  const updateSetting = (key: string, value: string) => {
    setSettings(prev => ({
      ...prev,
      [key]: { ...prev[key], value }
    }));
  };

  const saveSettings = async () => {
    setIsSaving(true);
    try {
      for (const key of Object.keys(settings)) {
        if (settings[key]?.value !== originalSettings[key]?.value) {
          await fetch(`http://localhost:8000/api/settings/${key}?value=${encodeURIComponent(settings[key].value)}`, {
            method: 'PUT'
          });
        }
      }
      await fetchSettings();
      setHasChanges(false);
    } catch (error) {
      console.error('Failed to save settings:', error);
    } finally {
      setIsSaving(false);
    }
  };

  const resetSettings = async () => {
    if (!confirm('Reset all settings to defaults?')) return;
    try {
      await fetch('http://localhost:8000/api/settings/reset', { method: 'POST' });
      await fetchSettings();
    } catch (error) {
      console.error('Failed to reset settings:', error);
    }
  };

  const discardChanges = () => {
    setSettings(originalSettings);
    setHasChanges(false);
  };

  if (isLoading) {
    return (
      <DashboardLayout>
        <div className="flex items-center justify-center h-full">
          <div className="w-12 h-12 border-4 border-[#e31837] border-t-transparent rounded-full animate-spin" />
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout>
      <div className="h-full flex flex-col p-4 overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between mb-4">
          <div>
            <h1 className="text-2xl font-bold text-white">Settings</h1>
            <p className="text-sm text-gray-500">System configuration and monitoring</p>
          </div>
          
          <div className="flex items-center gap-3">
            {hasChanges && (
              <>
                <button
                  onClick={discardChanges}
                  className="px-4 py-2 bg-[#1a1a1a] border border-[#333] rounded-lg text-sm text-gray-400 hover:text-white"
                >
                  Discard
                </button>
                <button
                  onClick={saveSettings}
                  disabled={isSaving}
                  className="px-4 py-2 bg-[#e31837] text-white rounded-lg text-sm hover:bg-[#c41530] disabled:opacity-50"
                >
                  {isSaving ? 'Saving...' : 'Save Changes'}
                </button>
              </>
            )}
            <button
              onClick={resetSettings}
              className="px-4 py-2 bg-[#1a1a1a] border border-[#333] rounded-lg text-sm text-gray-400 hover:text-white"
            >
              Reset Defaults
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex gap-2 mb-4">
          {[
            { id: 'general', label: 'General', icon: '⚙️' },
            { id: 'system', label: 'System Status', icon: '📊' },
            { id: 'plc', label: 'PLC Reference', icon: '🔌' },
          ].map(tab => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as typeof activeTab)}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                activeTab === tab.id
                  ? 'bg-[#e31837] text-white'
                  : 'bg-[#1a1a1a] border border-[#333] text-gray-400 hover:text-white'
              }`}
            >
              {tab.icon} {tab.label}
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-auto">
          {activeTab === 'general' && (
            <div className="grid grid-cols-2 gap-6">
              {/* Storage Settings */}
              <div className="bg-[#1a1a1a] border border-[#333] rounded-xl p-4">
                <h3 className="text-sm font-semibold text-white mb-4 flex items-center gap-2">
                  💾 Storage Management
                </h3>
                
                <SettingRow
                  label="Auto Delete Enabled"
                  description="Automatically delete old data when storage threshold is exceeded"
                  value={settings.auto_delete_enabled?.value || 'false'}
                  type="toggle"
                  onChange={v => updateSetting('auto_delete_enabled', v)}
                />
                
                <SettingRow
                  label="Storage Threshold"
                  description="Trigger auto-delete when storage usage exceeds this amount (GB)"
                  value={settings.auto_delete_threshold_gb?.value || '200'}
                  type="number"
                  onChange={v => updateSetting('auto_delete_threshold_gb', v)}
                />
                
                <SettingRow
                  label="Data Retention Period"
                  description="Days of data to keep when auto-deleting"
                  value={settings.auto_delete_days_to_keep?.value || '30'}
                  type="number"
                  onChange={v => updateSetting('auto_delete_days_to_keep', v)}
                />
                
                <SettingRow
                  label="Log Retention Period"
                  description="Days to retain system logs"
                  value={settings.log_retention_days?.value || '90'}
                  type="number"
                  onChange={v => updateSetting('log_retention_days', v)}
                />
              </div>

              {/* Communication Settings */}
              <div className="bg-[#1a1a1a] border border-[#333] rounded-xl p-4">
                <h3 className="text-sm font-semibold text-white mb-4 flex items-center gap-2">
                  🔗 Communication
                </h3>
                
                <SettingRow
                  label="PLC Timeout"
                  description="Seconds to wait for PLC response before timeout"
                  value={settings.plc_timeout_seconds?.value || '5'}
                  type="number"
                  onChange={v => updateSetting('plc_timeout_seconds', v)}
                />
                
                <SettingRow
                  label="Heartbeat Timeout"
                  description="Seconds before alerting on heartbeat loss"
                  value={settings.heartbeat_timeout_seconds?.value || '3'}
                  type="number"
                  onChange={v => updateSetting('heartbeat_timeout_seconds', v)}
                />
                
                <SettingRow
                  label="Notification Email"
                  description="Email address for system alerts (leave empty to disable)"
                  value={settings.notification_email?.value || ''}
                  type="text"
                  onChange={v => updateSetting('notification_email', v)}
                />
              </div>

              {/* Camera Settings */}
              <div className="bg-[#1a1a1a] border border-[#333] rounded-xl p-4">
                <h3 className="text-sm font-semibold text-white mb-4 flex items-center gap-2">
                  📷 Camera Settings
                </h3>
                
                <SettingRow
                  label="Warmup Frames"
                  description="Frames to skip on camera startup for stabilization"
                  value={settings.camera_warmup_frames?.value || '10'}
                  type="number"
                  onChange={v => updateSetting('camera_warmup_frames', v)}
                />
                
                <SettingRow
                  label="Inspection Retry Count"
                  description="Number of retries on inspection failure"
                  value={settings.inspection_retry_count?.value || '2'}
                  type="number"
                  onChange={v => updateSetting('inspection_retry_count', v)}
                />
              </div>

              {/* Export Settings */}
              <div className="bg-[#1a1a1a] border border-[#333] rounded-xl p-4">
                <h3 className="text-sm font-semibold text-white mb-4 flex items-center gap-2">
                  📤 Export Settings
                </h3>
                
                <SettingRow
                  label="Default Export Format"
                  description="Default format for data exports"
                  value={settings.export_format?.value || 'csv'}
                  type="select"
                  options={[
                    { value: 'csv', label: 'CSV' },
                    { value: 'json', label: 'JSON' }
                  ]}
                  onChange={v => updateSetting('export_format', v)}
                />
              </div>
            </div>
          )}

          {activeTab === 'system' && systemStatus && (
            <div className="space-y-4">
              {/* Real-time Status */}
              <div className="bg-[#1a1a1a] border border-[#333] rounded-xl p-4">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                    📊 Real-time System Status
                  </h3>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-gray-500">Auto-refresh</span>
                    <ToggleSwitch enabled={statusPolling} onChange={setStatusPolling} />
                  </div>
                </div>
                
                <div className="grid grid-cols-6 gap-4">
                  <StatusCard 
                    label="Platform" 
                    value={systemStatus.platform} 
                    status="neutral" 
                  />
                  <StatusCard 
                    label="CPU Usage" 
                    value={systemStatus.cpu_usage_percent?.toFixed(1) || null} 
                    status={
                      systemStatus.cpu_usage_percent === null ? 'neutral' :
                      systemStatus.cpu_usage_percent > 80 ? 'error' :
                      systemStatus.cpu_usage_percent > 60 ? 'warn' : 'good'
                    }
                    unit="%"
                  />
                  <StatusCard 
                    label="CPU Temp" 
                    value={systemStatus.cpu_temperature_c?.toFixed(1) || null} 
                    status={
                      systemStatus.cpu_temperature_c === null ? 'neutral' :
                      systemStatus.cpu_temperature_c > 80 ? 'error' :
                      systemStatus.cpu_temperature_c > 70 ? 'warn' : 'good'
                    }
                    unit="°C"
                  />
                  <StatusCard 
                    label="Memory" 
                    value={systemStatus.memory?.usage_percent?.toFixed(1) || null} 
                    status={
                      systemStatus.memory === null ? 'neutral' :
                      systemStatus.memory.usage_percent > 85 ? 'error' :
                      systemStatus.memory.usage_percent > 70 ? 'warn' : 'good'
                    }
                    unit="%"
                  />
                  <StatusCard 
                    label="Camera" 
                    value={systemStatus.camera?.active ? 'Active' : 'Inactive'} 
                    status={systemStatus.camera?.active ? 'good' : 'error'} 
                  />
                  <StatusCard 
                    label="PLC" 
                    value={
                      systemStatus.plc?.connected ? 'Connected' :
                      systemStatus.plc?.simulation_mode ? 'Simulation' : 'Disconnected'
                    }
                    status={
                      systemStatus.plc?.connected ? 'good' :
                      systemStatus.plc?.simulation_mode ? 'warn' : 'error'
                    }
                  />
                </div>
                
                {systemStatus.memory && (
                  <div className="mt-4 pt-4 border-t border-[#333]">
                    <p className="text-xs text-gray-500 mb-2">Memory Usage</p>
                    <div className="h-2 bg-[#333] rounded-full overflow-hidden">
                      <div 
                        className={`h-full transition-all ${
                          systemStatus.memory.usage_percent > 85 ? 'bg-red-500' :
                          systemStatus.memory.usage_percent > 70 ? 'bg-yellow-500' : 'bg-green-500'
                        }`}
                        style={{ width: `${systemStatus.memory.usage_percent}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-xs text-gray-500 mt-1">
                      <span>Used: {(systemStatus.memory.used_mb / 1024).toFixed(1)} GB</span>
                      <span>Available: {(systemStatus.memory.available_mb / 1024).toFixed(1)} GB</span>
                      <span>Total: {(systemStatus.memory.total_mb / 1024).toFixed(1)} GB</span>
                    </div>
                  </div>
                )}
                
                <div className="mt-4 pt-4 border-t border-[#333] flex items-center justify-between">
                  <span className="text-xs text-gray-500">
                    Last inspections (1h): <span className="text-white font-bold">{systemStatus.recent_inspections_1h || 0}</span>
                  </span>
                  <span className="text-xs text-gray-500">
                    Updated: {new Date(systemStatus.timestamp).toLocaleTimeString()}
                  </span>
                </div>
              </div>

              {/* System Info */}
              <div className="grid grid-cols-2 gap-4">
                <div className="bg-[#1a1a1a] border border-[#333] rounded-xl p-4">
                  <h3 className="text-sm font-semibold text-white mb-4">🖥️ Hardware</h3>
                  <div className="space-y-2 text-sm">
                    <div className="flex justify-between">
                      <span className="text-gray-500">Platform</span>
                      <span className="text-white">Raspberry Pi 5</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-gray-500">RAM</span>
                      <span className="text-white">8 GB</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-gray-500">Storage</span>
                      <span className="text-white">256 GB SD Card</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-gray-500">OS</span>
                      <span className="text-white">Raspberry Pi OS 64-bit</span>
                    </div>
                  </div>
                </div>
                
                <div className="bg-[#1a1a1a] border border-[#333] rounded-xl p-4">
                  <h3 className="text-sm font-semibold text-white mb-4">📷 Camera</h3>
                  <div className="space-y-2 text-sm">
                    <div className="flex justify-between">
                      <span className="text-gray-500">Model</span>
                      <span className="text-white">Logitech C922 Pro</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-gray-500">Resolution</span>
                      <span className="text-white">1920 × 1080</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-gray-500">Frame Rate</span>
                      <span className="text-white">30 FPS</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-gray-500">Connection</span>
                      <span className="text-white">USB 3.0</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'plc' && plcTags && (
            <div className="space-y-4">
              {/* PLC Overview */}
              <div className="bg-[#1a1a1a] border border-[#333] rounded-xl p-4">
                <h3 className="text-sm font-semibold text-white mb-4">🔌 PLC Configuration Reference</h3>
                <div className="grid grid-cols-4 gap-4">
                  <div className="bg-[#111] rounded-lg p-3">
                    <p className="text-xs text-gray-500">Model</p>
                    <p className="text-sm font-bold text-white">{plcTags.plc_model}</p>
                  </div>
                  <div className="bg-[#111] rounded-lg p-3">
                    <p className="text-xs text-gray-500">Protocol</p>
                    <p className="text-sm font-bold text-white">{plcTags.protocol}</p>
                  </div>
                  <div className="bg-[#111] rounded-lg p-3">
                    <p className="text-xs text-gray-500">Port</p>
                    <p className="text-sm font-bold text-white">{plcTags.port}</p>
                  </div>
                  <div className="bg-[#111] rounded-lg p-3">
                    <p className="text-xs text-gray-500">Connection</p>
                    <p className="text-sm font-bold text-white">Ethernet/IP</p>
                  </div>
                </div>
              </div>

              {/* Input Tags */}
              <div className="bg-[#1a1a1a] border border-[#333] rounded-xl p-4">
                <h3 className="text-sm font-semibold text-white mb-2">📥 Input Tags (PLC → Vision System)</h3>
                <p className="text-xs text-gray-500 mb-4">{plcTags.input_tags.description}</p>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-xs text-gray-500 border-b border-[#333]">
                        <th className="px-3 py-2 text-left">Tag Name</th>
                        <th className="px-3 py-2 text-left">Data Type</th>
                        <th className="px-3 py-2 text-left">Description</th>
                      </tr>
                    </thead>
                    <tbody>
                      {plcTags.input_tags.tags.map((tag, i) => (
                        <tr key={i} className="border-b border-[#222]">
                          <td className="px-3 py-2 font-mono text-blue-400">{tag.name}</td>
                          <td className="px-3 py-2 text-yellow-400">{tag.type}</td>
                          <td className="px-3 py-2 text-gray-400">{tag.description}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Output Tags */}
              <div className="bg-[#1a1a1a] border border-[#333] rounded-xl p-4">
                <h3 className="text-sm font-semibold text-white mb-2">📤 Output Tags (Vision System → PLC)</h3>
                <p className="text-xs text-gray-500 mb-4">{plcTags.output_tags.description}</p>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-xs text-gray-500 border-b border-[#333]">
                        <th className="px-3 py-2 text-left">Tag Name</th>
                        <th className="px-3 py-2 text-left">Data Type</th>
                        <th className="px-3 py-2 text-left">Description</th>
                      </tr>
                    </thead>
                    <tbody>
                      {plcTags.output_tags.tags.map((tag, i) => (
                        <tr key={i} className="border-b border-[#222]">
                          <td className="px-3 py-2 font-mono text-green-400">{tag.name}</td>
                          <td className="px-3 py-2 text-yellow-400">{tag.type}</td>
                          <td className="px-3 py-2 text-gray-400">{tag.description}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Result & Error Codes */}
              <div className="grid grid-cols-2 gap-4">
                <div className="bg-[#1a1a1a] border border-[#333] rounded-xl p-4">
                  <h3 className="text-sm font-semibold text-white mb-4">✅ Result Codes</h3>
                  <div className="space-y-2">
                    {Object.entries(plcTags.result_codes).map(([code, desc]) => (
                      <div key={code} className="flex items-center justify-between py-2 px-3 bg-[#111] rounded-lg">
                        <span className={`text-sm font-bold ${
                          code === '1' ? 'text-green-400' : code === '2' ? 'text-red-400' : 'text-gray-400'
                        }`}>
                          {code}
                        </span>
                        <span className="text-sm text-gray-400">{desc}</span>
                      </div>
                    ))}
                  </div>
                </div>
                
                <div className="bg-[#1a1a1a] border border-[#333] rounded-xl p-4">
                  <h3 className="text-sm font-semibold text-white mb-4">⚠️ Error Codes</h3>
                  <div className="space-y-2">
                    {Object.entries(plcTags.error_codes).map(([code, desc]) => (
                      <div key={code} className="flex items-center justify-between py-2 px-3 bg-[#111] rounded-lg">
                        <span className={`text-sm font-bold ${code === '0' ? 'text-green-400' : 'text-red-400'}`}>
                          {code}
                        </span>
                        <span className="text-sm text-gray-400">{desc}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Copy All Tags */}
              <div className="text-center">
                <button
                  onClick={() => {
                    const allTags = [
                      '// INPUT TAGS (PLC → Vision System)',
                      ...plcTags.input_tags.tags.map(t => `${t.name} : ${t.type}  // ${t.description}`),
                      '',
                      '// OUTPUT TAGS (Vision System → PLC)',
                      ...plcTags.output_tags.tags.map(t => `${t.name} : ${t.type}  // ${t.description}`)
                    ].join('\n');
                    navigator.clipboard.writeText(allTags);
                    alert('Tag definitions copied to clipboard!');
                  }}
                  className="px-6 py-2 bg-blue-500/20 text-blue-400 rounded-lg text-sm hover:bg-blue-500/30"
                >
                  📋 Copy All Tag Definitions
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="mt-4 px-4 py-2 bg-[#111] border border-[#333] rounded-lg text-xs text-gray-500 flex items-center justify-between">
          <span>Apollo Tyres Vision QC System v1.0.0</span>
          <span>© 2025 Apollo Tyres | BU4 Vision System</span>
        </div>
      </div>
    </DashboardLayout>
  );
}
