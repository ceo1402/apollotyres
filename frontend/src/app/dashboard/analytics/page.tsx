'use client';

import { useState, useEffect, useCallback } from 'react';
import DashboardLayout from '@/components/ui/DashboardLayout';

interface AnalyticsOverview {
  overview: {
    total: number;
    accepted: number;
    rejected: number;
    avg_processing_time: number;
    avg_confidence: number;
  };
  hourly_distribution: { hour: string; count: number; rejects: number }[];
  daily_trend: { date: string; total: number; accepted: number; rejected: number; avg_quality: number }[];
  quality_statistics: {
    mean: number;
    std_deviation: number;
    variance: number;
    sample_count: number;
  };
  defect_breakdown: { type: string; count: number }[];
  pass_rate: number;
}

interface Incident {
  id: number;
  timestamp: string;
  tyre_id: string;
  defects_found: string[];
  confidence: number;
  marks_detected: number;
  marks_expected: number;
  metadata?: { sanitized?: boolean };
}

interface StorageInfo {
  disk: {
    total_gb: number;
    used_gb: number;
    free_gb: number;
    usage_percent: number;
    target_capacity_gb: number;
  };
  application: {
    database_mb: number;
    uploads_mb: number;
    captures_mb: number;
    logs_mb: number;
    total_app_mb: number;
  };
  records: {
    detections: number;
    logs: number;
    date_range: { oldest: string; newest: string };
  };
}

interface AllowedDefect {
  id: number;
  defect_type: string;
  defect_value: number;
  tolerance_adjustment: number;
  description: string;
  created_at: string;
}

// Bell Curve SVG Component
const BellCurve = ({ mean, stdDev, data }: { mean: number; stdDev: number; data: number[] }) => {
  const width = 400;
  const height = 200;
  const padding = 40;
  
  // Generate bell curve points
  const curvePoints: string[] = [];
  const minX = mean - 3 * stdDev;
  const maxX = mean + 3 * stdDev;
  
  for (let i = 0; i <= 100; i++) {
    const x = minX + (i / 100) * (maxX - minX);
    const y = (1 / (stdDev * Math.sqrt(2 * Math.PI))) * Math.exp(-0.5 * Math.pow((x - mean) / stdDev, 2));
    const scaledX = padding + ((x - minX) / (maxX - minX)) * (width - 2 * padding);
    const scaledY = height - padding - y * (height - 2 * padding) * stdDev * 2;
    curvePoints.push(`${scaledX},${scaledY}`);
  }
  
  return (
    <svg width={width} height={height} className="mx-auto">
      {/* Grid */}
      <line x1={padding} y1={height - padding} x2={width - padding} y2={height - padding} stroke="#333" strokeWidth="1" />
      <line x1={padding} y1={padding} x2={padding} y2={height - padding} stroke="#333" strokeWidth="1" />
      
      {/* Bell curve */}
      <polyline points={curvePoints.join(' ')} fill="none" stroke="#e31837" strokeWidth="2" />
      
      {/* Mean line */}
      <line x1={width / 2} y1={padding} x2={width / 2} y2={height - padding} stroke="#22c55e" strokeWidth="1" strokeDasharray="4" />
      
      {/* Labels */}
      <text x={width / 2} y={height - 10} fill="#888" fontSize="10" textAnchor="middle">μ = {mean.toFixed(1)}%</text>
      <text x={padding + 20} y={height - 10} fill="#888" fontSize="10">-3σ</text>
      <text x={width - padding - 20} y={height - 10} fill="#888" fontSize="10">+3σ</text>
      
      {/* Std dev markers */}
      {[-2, -1, 1, 2].map(n => {
        const x = padding + ((mean + n * stdDev - minX) / (maxX - minX)) * (width - 2 * padding);
        return (
          <line key={n} x1={x} y1={height - padding - 5} x2={x} y2={height - padding + 5} stroke="#555" strokeWidth="1" />
        );
      })}
    </svg>
  );
};

// Storage Usage Bar
const StorageBar = ({ used, total, label }: { used: number; total: number; label: string }) => {
  const percentage = (used / total) * 100;
  const getColor = () => {
    if (percentage > 90) return 'bg-red-500';
    if (percentage > 75) return 'bg-yellow-500';
    return 'bg-green-500';
  };
  
  return (
    <div className="mb-3">
      <div className="flex justify-between text-xs text-gray-400 mb-1">
        <span>{label}</span>
        <span>{used.toFixed(1)} / {total.toFixed(1)} GB ({percentage.toFixed(1)}%)</span>
      </div>
      <div className="h-2 bg-[#333] rounded-full overflow-hidden">
        <div className={`h-full ${getColor()} transition-all duration-500`} style={{ width: `${percentage}%` }} />
      </div>
    </div>
  );
};

export default function AnalyticsPage() {
  const [analytics, setAnalytics] = useState<AnalyticsOverview | null>(null);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [incidentPage, setIncidentPage] = useState(1);
  const [incidentTotal, setIncidentTotal] = useState(0);
  const [storage, setStorage] = useState<StorageInfo | null>(null);
  const [allowedDefects, setAllowedDefects] = useState<AllowedDefect[]>([]);
  const [selectedDays, setSelectedDays] = useState(7);
  const [isLoading, setIsLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'overview' | 'incidents' | 'storage'>('overview');
  const [sanitizing, setSanitizing] = useState<number | null>(null);

  const fetchAnalytics = useCallback(async () => {
    try {
      const response = await fetch(`http://localhost:8000/api/analytics/overview?days=${selectedDays}`);
      if (response.ok) setAnalytics(await response.json());
    } catch (error) {
      console.error('Failed to fetch analytics:', error);
    }
  }, [selectedDays]);

  const fetchIncidents = useCallback(async () => {
    try {
      const response = await fetch(`http://localhost:8000/api/analytics/incidents?days=30&page=${incidentPage}&per_page=20`);
      if (response.ok) {
        const data = await response.json();
        setIncidents(data.incidents);
        setIncidentTotal(data.total);
      }
    } catch (error) {
      console.error('Failed to fetch incidents:', error);
    }
  }, [incidentPage]);

  const fetchStorage = useCallback(async () => {
    try {
      const response = await fetch('http://localhost:8000/api/system/storage');
      if (response.ok) setStorage(await response.json());
    } catch (error) {
      console.error('Failed to fetch storage:', error);
    }
  }, []);

  const fetchAllowedDefects = useCallback(async () => {
    try {
      const response = await fetch('http://localhost:8000/api/analytics/allowed-defects');
      if (response.ok) setAllowedDefects(await response.json());
    } catch (error) {
      console.error('Failed to fetch allowed defects:', error);
    }
  }, []);

  const sanitizeIncident = async (id: number) => {
    setSanitizing(id);
    try {
      const response = await fetch(`http://localhost:8000/api/analytics/incidents/${id}/sanitize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tolerance_adjustment: 0.05 })
      });
      if (response.ok) {
        await fetchIncidents();
        await fetchAllowedDefects();
      }
    } catch (error) {
      console.error('Failed to sanitize incident:', error);
    } finally {
      setSanitizing(null);
    }
  };

  const removeAllowedDefect = async (id: number) => {
    try {
      const response = await fetch(`http://localhost:8000/api/analytics/allowed-defects/${id}`, { method: 'DELETE' });
      if (response.ok) await fetchAllowedDefects();
    } catch (error) {
      console.error('Failed to remove allowed defect:', error);
    }
  };

  const exportData = async (format: string) => {
    window.open(`http://localhost:8000/api/export/detections?days=${selectedDays}&format=${format}`, '_blank');
  };

  const runCleanup = async (days: number) => {
    if (!confirm(`This will permanently delete all data older than ${days} days. Continue?`)) return;
    try {
      const response = await fetch(`http://localhost:8000/api/system/cleanup?days_to_keep=${days}`, { method: 'POST' });
      if (response.ok) {
        const result = await response.json();
        alert(`Cleanup complete: ${result.records_deleted} records and ${result.images_deleted} images deleted.`);
        await fetchStorage();
      }
    } catch (error) {
      console.error('Cleanup failed:', error);
    }
  };

  useEffect(() => {
    const loadData = async () => {
      setIsLoading(true);
      await Promise.all([fetchAnalytics(), fetchIncidents(), fetchStorage(), fetchAllowedDefects()]);
      setIsLoading(false);
    };
    loadData();
  }, [fetchAnalytics, fetchIncidents, fetchStorage, fetchAllowedDefects]);

  useEffect(() => {
    fetchAnalytics();
  }, [selectedDays, fetchAnalytics]);

  useEffect(() => {
    fetchIncidents();
  }, [incidentPage, fetchIncidents]);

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
            <h1 className="text-2xl font-bold text-white">Analytics & Reports</h1>
            <p className="text-sm text-gray-500">Statistical analysis, incident reports, and storage management</p>
          </div>
          
          <div className="flex items-center gap-3">
            {/* Period Selector */}
            <select
              value={selectedDays}
              onChange={e => setSelectedDays(parseInt(e.target.value))}
              className="bg-[#1a1a1a] border border-[#333] rounded-lg px-3 py-2 text-sm text-white"
            >
              <option value={1}>Last 24 Hours</option>
              <option value={7}>Last 7 Days</option>
              <option value={30}>Last 30 Days</option>
              <option value={90}>Last 90 Days</option>
            </select>
            
            {/* Export Buttons */}
            <button onClick={() => exportData('json')} className="px-3 py-2 bg-[#1a1a1a] border border-[#333] rounded-lg text-sm text-gray-400 hover:text-white">
              📥 JSON
            </button>
            <button onClick={() => exportData('csv')} className="px-3 py-2 bg-[#1a1a1a] border border-[#333] rounded-lg text-sm text-gray-400 hover:text-white">
              📥 CSV
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex gap-2 mb-4">
          {[
            { id: 'overview', label: 'Overview', icon: '📊' },
            { id: 'incidents', label: 'Incidents', icon: '⚠️' },
            { id: 'storage', label: 'Storage', icon: '💾' },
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
          {activeTab === 'overview' && analytics && (
            <div className="grid grid-cols-12 gap-4">
              {/* Summary Cards */}
              <div className="col-span-3 space-y-4">
                <div className="bg-[#1a1a1a] border border-[#333] rounded-xl p-4">
                  <p className="text-xs text-gray-500 mb-1">Total Inspections</p>
                  <p className="text-3xl font-bold text-white">{analytics.overview.total || 0}</p>
                </div>
                <div className="bg-green-900/20 border border-green-500/30 rounded-xl p-4">
                  <p className="text-xs text-green-400 mb-1">Accepted</p>
                  <p className="text-3xl font-bold text-green-400">{analytics.overview.accepted || 0}</p>
                  <p className="text-xs text-green-400/60 mt-1">{analytics.pass_rate}% pass rate</p>
                </div>
                <div className="bg-red-900/20 border border-red-500/30 rounded-xl p-4">
                  <p className="text-xs text-red-400 mb-1">Rejected</p>
                  <p className="text-3xl font-bold text-red-400">{analytics.overview.rejected || 0}</p>
                  <p className="text-xs text-red-400/60 mt-1">{(100 - analytics.pass_rate).toFixed(1)}% reject rate</p>
                </div>
                <div className="bg-[#1a1a1a] border border-[#333] rounded-xl p-4">
                  <p className="text-xs text-gray-500 mb-1">Avg. Processing</p>
                  <p className="text-2xl font-bold text-white">{(analytics.overview.avg_processing_time || 0).toFixed(0)}ms</p>
                </div>
              </div>

              {/* Bell Curve / Distribution */}
              <div className="col-span-5 bg-[#1a1a1a] border border-[#333] rounded-xl p-4">
                <h3 className="text-sm font-semibold text-white mb-4">Quality Score Distribution (Normal)</h3>
                {analytics.quality_statistics.sample_count > 0 ? (
                  <>
                    <BellCurve
                      mean={analytics.quality_statistics.mean}
                      stdDev={analytics.quality_statistics.std_deviation || 10}
                      data={[]}
                    />
                    <div className="grid grid-cols-3 gap-4 mt-4 text-center">
                      <div>
                        <p className="text-xs text-gray-500">Mean (μ)</p>
                        <p className="text-lg font-bold text-green-400">{analytics.quality_statistics.mean.toFixed(2)}%</p>
                      </div>
                      <div>
                        <p className="text-xs text-gray-500">Std Dev (σ)</p>
                        <p className="text-lg font-bold text-yellow-400">{analytics.quality_statistics.std_deviation.toFixed(2)}</p>
                      </div>
                      <div>
                        <p className="text-xs text-gray-500">Variance (σ²)</p>
                        <p className="text-lg font-bold text-purple-400">{analytics.quality_statistics.variance.toFixed(2)}</p>
                      </div>
                    </div>
                    <p className="text-xs text-gray-600 text-center mt-2">
                      Based on {analytics.quality_statistics.sample_count} samples
                    </p>
                  </>
                ) : (
                  <div className="text-center py-12 text-gray-600">No data available</div>
                )}
              </div>

              {/* Defect Breakdown */}
              <div className="col-span-4 bg-[#1a1a1a] border border-[#333] rounded-xl p-4">
                <h3 className="text-sm font-semibold text-white mb-4">Defect Breakdown</h3>
                {analytics.defect_breakdown.length > 0 ? (
                  <div className="space-y-2 max-h-64 overflow-y-auto">
                    {analytics.defect_breakdown.map((defect, idx) => (
                      <div key={idx} className="flex items-center justify-between py-2 px-3 bg-[#111] rounded-lg">
                        <span className="text-xs text-gray-400 truncate flex-1">{defect.type}</span>
                        <span className="text-sm font-bold text-red-400 ml-2">{defect.count}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-center py-8 text-gray-600">No defects recorded</div>
                )}
              </div>

              {/* Daily Trend Chart */}
              <div className="col-span-8 bg-[#1a1a1a] border border-[#333] rounded-xl p-4">
                <h3 className="text-sm font-semibold text-white mb-4">Daily Trend</h3>
                {analytics.daily_trend.length > 0 ? (
                  <div className="flex items-end gap-1 h-32">
                    {analytics.daily_trend.slice().reverse().map((day, idx) => {
                      const maxTotal = Math.max(...analytics.daily_trend.map(d => d.total));
                      const height = maxTotal > 0 ? (day.total / maxTotal) * 100 : 0;
                      const rejectHeight = day.total > 0 ? (day.rejected / day.total) * height : 0;
                      
                      return (
                        <div key={idx} className="flex-1 flex flex-col items-center group relative">
                          <div className="w-full relative" style={{ height: '100px' }}>
                            <div
                              className="absolute bottom-0 w-full bg-green-500/50 rounded-t transition-all"
                              style={{ height: `${height}%` }}
                            />
                            <div
                              className="absolute bottom-0 w-full bg-red-500 rounded-t transition-all"
                              style={{ height: `${rejectHeight}%` }}
                            />
                          </div>
                          <div className="text-[8px] text-gray-600 mt-1 transform -rotate-45 origin-left">
                            {day.date.slice(5)}
                          </div>
                          <div className="absolute -top-8 left-1/2 -translate-x-1/2 bg-[#333] px-2 py-1 rounded text-xs text-white opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap z-10">
                            {day.total} total, {day.rejected} rejected
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="text-center py-8 text-gray-600">No trend data available</div>
                )}
                <div className="flex items-center justify-center gap-4 mt-4 text-xs">
                  <div className="flex items-center gap-1">
                    <div className="w-3 h-3 bg-green-500/50 rounded" />
                    <span className="text-gray-500">Accepted</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <div className="w-3 h-3 bg-red-500 rounded" />
                    <span className="text-gray-500">Rejected</span>
                  </div>
                </div>
              </div>

              {/* Hourly Distribution */}
              <div className="col-span-4 bg-[#1a1a1a] border border-[#333] rounded-xl p-4">
                <h3 className="text-sm font-semibold text-white mb-4">Hourly Activity</h3>
                {analytics.hourly_distribution.length > 0 ? (
                  <div className="grid grid-cols-6 gap-1">
                    {Array.from({ length: 24 }, (_, i) => {
                      const hourData = analytics.hourly_distribution.find(h => parseInt(h.hour) === i);
                      const count = hourData?.count || 0;
                      const maxCount = Math.max(...analytics.hourly_distribution.map(h => h.count));
                      const intensity = maxCount > 0 ? count / maxCount : 0;
                      
                      return (
                        <div
                          key={i}
                          className="aspect-square rounded flex items-center justify-center text-[8px] text-gray-500"
                          style={{
                            backgroundColor: `rgba(227, 24, 55, ${intensity * 0.8})`,
                          }}
                          title={`${i}:00 - ${count} inspections`}
                        >
                          {i}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="text-center py-8 text-gray-600">No hourly data</div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'incidents' && (
            <div className="grid grid-cols-12 gap-4">
              {/* Incident List */}
              <div className="col-span-8 bg-[#1a1a1a] border border-[#333] rounded-xl overflow-hidden">
                <div className="px-4 py-3 border-b border-[#333] flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-white">Incident Reports ({incidentTotal})</h3>
                  <p className="text-xs text-gray-500">Click sanitize to add to allowed tolerance</p>
                </div>
                <div className="max-h-[500px] overflow-y-auto">
                  {incidents.length > 0 ? (
                    <table className="w-full">
                      <thead className="bg-[#111] sticky top-0">
                        <tr className="text-xs text-gray-500">
                          <th className="px-4 py-2 text-left">Time</th>
                          <th className="px-4 py-2 text-left">Tyre ID</th>
                          <th className="px-4 py-2 text-left">Defects</th>
                          <th className="px-4 py-2 text-center">Marks</th>
                          <th className="px-4 py-2 text-center">Quality</th>
                          <th className="px-4 py-2 text-center">Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {incidents.map(incident => (
                          <tr key={incident.id} className="border-b border-[#222] hover:bg-[#111]">
                            <td className="px-4 py-3 text-xs text-gray-400">
                              {new Date(incident.timestamp).toLocaleString()}
                            </td>
                            <td className="px-4 py-3 text-sm text-white font-mono">
                              {incident.tyre_id}
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex flex-wrap gap-1">
                                {(incident.defects_found || []).slice(0, 2).map((d, i) => (
                                  <span key={i} className="text-[10px] px-1.5 py-0.5 bg-red-500/20 text-red-400 rounded truncate max-w-[150px]">
                                    {d}
                                  </span>
                                ))}
                                {(incident.defects_found || []).length > 2 && (
                                  <span className="text-[10px] text-gray-500">+{incident.defects_found.length - 2}</span>
                                )}
                              </div>
                            </td>
                            <td className="px-4 py-3 text-center text-xs">
                              <span className="text-red-400">{incident.marks_detected}</span>
                              <span className="text-gray-600"> / </span>
                              <span className="text-gray-400">{incident.marks_expected}</span>
                            </td>
                            <td className="px-4 py-3 text-center">
                              <span className={`text-xs ${(incident.confidence || 0) > 0.7 ? 'text-yellow-400' : 'text-red-400'}`}>
                                {((incident.confidence || 0) * 100).toFixed(0)}%
                              </span>
                            </td>
                            <td className="px-4 py-3 text-center">
                              {incident.metadata?.sanitized ? (
                                <span className="text-xs text-green-400">✓ Sanitized</span>
                              ) : (
                                <button
                                  onClick={() => sanitizeIncident(incident.id)}
                                  disabled={sanitizing === incident.id}
                                  className="text-xs px-2 py-1 bg-purple-500/20 text-purple-400 rounded hover:bg-purple-500/30 disabled:opacity-50"
                                >
                                  {sanitizing === incident.id ? '...' : 'Sanitize'}
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : (
                    <div className="text-center py-12 text-gray-600">No incidents recorded</div>
                  )}
                </div>
                {incidentTotal > 20 && (
                  <div className="px-4 py-3 border-t border-[#333] flex items-center justify-between">
                    <button
                      onClick={() => setIncidentPage(p => Math.max(1, p - 1))}
                      disabled={incidentPage === 1}
                      className="text-xs text-gray-400 hover:text-white disabled:opacity-50"
                    >
                      ← Previous
                    </button>
                    <span className="text-xs text-gray-500">Page {incidentPage}</span>
                    <button
                      onClick={() => setIncidentPage(p => p + 1)}
                      disabled={incidentPage * 20 >= incidentTotal}
                      className="text-xs text-gray-400 hover:text-white disabled:opacity-50"
                    >
                      Next →
                    </button>
                  </div>
                )}
              </div>

              {/* Allowed Defects */}
              <div className="col-span-4 bg-[#1a1a1a] border border-[#333] rounded-xl overflow-hidden">
                <div className="px-4 py-3 border-b border-[#333]">
                  <h3 className="text-sm font-semibold text-white">Allowed Tolerance List</h3>
                  <p className="text-xs text-gray-500 mt-1">Defects added to calibration tolerance</p>
                </div>
                <div className="max-h-[400px] overflow-y-auto p-3 space-y-2">
                  {allowedDefects.length > 0 ? (
                    allowedDefects.map(defect => (
                      <div key={defect.id} className="bg-[#111] rounded-lg p-3">
                        <div className="flex items-start justify-between">
                          <div>
                            <p className="text-xs font-medium text-green-400">{defect.defect_type}</p>
                            <p className="text-[10px] text-gray-500 mt-1 truncate max-w-[200px]">{defect.description}</p>
                            <p className="text-[10px] text-gray-600 mt-1">
                              Tolerance: +{(defect.tolerance_adjustment * 100).toFixed(0)}%
                            </p>
                          </div>
                          <button
                            onClick={() => removeAllowedDefect(defect.id)}
                            className="text-xs text-red-400 hover:text-red-300"
                          >
                            ✕
                          </button>
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="text-center py-8 text-gray-600 text-sm">
                      No allowed defects configured
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'storage' && storage && (
            <div className="grid grid-cols-12 gap-4">
              {/* Disk Usage */}
              <div className="col-span-6 bg-[#1a1a1a] border border-[#333] rounded-xl p-4">
                <h3 className="text-sm font-semibold text-white mb-4">Disk Usage (256 GB SD Card)</h3>
                
                <div className="mb-6">
                  <StorageBar used={storage.disk.used_gb} total={storage.disk.target_capacity_gb} label="Total Disk" />
                </div>
                
                <div className="grid grid-cols-3 gap-4 text-center">
                  <div className="bg-[#111] rounded-lg p-3">
                    <p className="text-2xl font-bold text-white">{storage.disk.used_gb.toFixed(1)}</p>
                    <p className="text-xs text-gray-500">GB Used</p>
                  </div>
                  <div className="bg-[#111] rounded-lg p-3">
                    <p className="text-2xl font-bold text-green-400">{storage.disk.free_gb.toFixed(1)}</p>
                    <p className="text-xs text-gray-500">GB Free</p>
                  </div>
                  <div className="bg-[#111] rounded-lg p-3">
                    <p className={`text-2xl font-bold ${storage.disk.usage_percent > 80 ? 'text-red-400' : 'text-white'}`}>
                      {storage.disk.usage_percent.toFixed(1)}%
                    </p>
                    <p className="text-xs text-gray-500">Used</p>
                  </div>
                </div>
              </div>

              {/* Application Storage */}
              <div className="col-span-6 bg-[#1a1a1a] border border-[#333] rounded-xl p-4">
                <h3 className="text-sm font-semibold text-white mb-4">Application Storage</h3>
                
                <div className="space-y-3">
                  <div className="flex items-center justify-between py-2 px-3 bg-[#111] rounded-lg">
                    <span className="text-sm text-gray-400">📊 Database</span>
                    <span className="text-sm font-mono text-white">{storage.application.database_mb.toFixed(1)} MB</span>
                  </div>
                  <div className="flex items-center justify-between py-2 px-3 bg-[#111] rounded-lg">
                    <span className="text-sm text-gray-400">📷 Captures</span>
                    <span className="text-sm font-mono text-white">{storage.application.captures_mb.toFixed(1)} MB</span>
                  </div>
                  <div className="flex items-center justify-between py-2 px-3 bg-[#111] rounded-lg">
                    <span className="text-sm text-gray-400">📁 Uploads</span>
                    <span className="text-sm font-mono text-white">{storage.application.uploads_mb.toFixed(1)} MB</span>
                  </div>
                  <div className="flex items-center justify-between py-2 px-3 bg-[#111] rounded-lg">
                    <span className="text-sm text-gray-400">📝 Logs</span>
                    <span className="text-sm font-mono text-white">{storage.application.logs_mb.toFixed(1)} MB</span>
                  </div>
                  <div className="flex items-center justify-between py-2 px-3 bg-[#e31837]/20 rounded-lg border border-[#e31837]/30">
                    <span className="text-sm font-medium text-[#e31837]">Total App Storage</span>
                    <span className="text-sm font-mono font-bold text-white">{storage.application.total_app_mb.toFixed(1)} MB</span>
                  </div>
                </div>
              </div>

              {/* Records Info */}
              <div className="col-span-6 bg-[#1a1a1a] border border-[#333] rounded-xl p-4">
                <h3 className="text-sm font-semibold text-white mb-4">Records Summary</h3>
                
                <div className="grid grid-cols-2 gap-4">
                  <div className="bg-[#111] rounded-lg p-4 text-center">
                    <p className="text-3xl font-bold text-white">{storage.records.detections.toLocaleString()}</p>
                    <p className="text-xs text-gray-500 mt-1">Detection Records</p>
                  </div>
                  <div className="bg-[#111] rounded-lg p-4 text-center">
                    <p className="text-3xl font-bold text-white">{storage.records.logs.toLocaleString()}</p>
                    <p className="text-xs text-gray-500 mt-1">System Logs</p>
                  </div>
                </div>
                
                <div className="mt-4 p-3 bg-[#111] rounded-lg">
                  <p className="text-xs text-gray-500">Data Range</p>
                  <p className="text-sm text-white mt-1">
                    {storage.records.date_range.oldest ? new Date(storage.records.date_range.oldest).toLocaleDateString() : 'N/A'}
                    {' → '}
                    {storage.records.date_range.newest ? new Date(storage.records.date_range.newest).toLocaleDateString() : 'N/A'}
                  </p>
                </div>
              </div>

              {/* Cleanup Actions */}
              <div className="col-span-6 bg-[#1a1a1a] border border-[#333] rounded-xl p-4">
                <h3 className="text-sm font-semibold text-white mb-4">Storage Management</h3>
                
                <p className="text-xs text-gray-500 mb-4">
                  Automatic cleanup removes old data when storage exceeds threshold. 
                  Manual cleanup can be triggered below.
                </p>
                
                <div className="space-y-2">
                  <button
                    onClick={() => runCleanup(30)}
                    className="w-full py-2 px-4 bg-yellow-500/20 text-yellow-400 rounded-lg text-sm hover:bg-yellow-500/30 transition-colors"
                  >
                    🧹 Clean data older than 30 days
                  </button>
                  <button
                    onClick={() => runCleanup(7)}
                    className="w-full py-2 px-4 bg-orange-500/20 text-orange-400 rounded-lg text-sm hover:bg-orange-500/30 transition-colors"
                  >
                    🧹 Clean data older than 7 days
                  </button>
                  <button
                    onClick={() => runCleanup(1)}
                    className="w-full py-2 px-4 bg-red-500/20 text-red-400 rounded-lg text-sm hover:bg-red-500/30 transition-colors"
                  >
                    ⚠️ Clean data older than 1 day
                  </button>
                </div>
                
                <p className="text-[10px] text-gray-600 mt-4 text-center">
                  Cleanup permanently deletes detection records, images, and logs
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="mt-4 px-4 py-2 bg-[#111] border border-[#333] rounded-lg text-xs text-gray-500 flex items-center justify-between">
          <span>Last updated: {new Date().toLocaleString()}</span>
          <span>© 2025 Apollo Tyres | BU4 Vision System</span>
        </div>
      </div>
    </DashboardLayout>
  );
}
