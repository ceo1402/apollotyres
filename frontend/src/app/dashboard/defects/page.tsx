'use client';

import { useState, useEffect, useCallback } from 'react';
import DashboardLayout from '@/components/ui/DashboardLayout';

interface DefectEntry {
  id: number;
  timestamp: string;
  tyre_id: string;
  plc_instruction: {
    solid_yellow?: number;
    solid_red?: number;
    donut_yellow?: number;
    donut_red?: number;
  };
  detection_result: 'ACCEPT' | 'REJECT';
  confidence: number;
  marks_detected: number;
  marks_expected: number;
  defects_found: string[];
  processing_time_ms: number;
  metadata?: {
    actual_counts?: Record<string, number>;
    expected_counts?: Record<string, number>;
    detected_marks?: {
      id: string;
      mark_type: string;
      color: string;
      circularity: number;
      fill_percent: number;
      status: string;
      defects: string[];
    }[];
  };
}

interface JournalResponse {
  journal: DefectEntry[];
  total: number;
  page: number;
  per_page: number;
  total_pages: number;
}

// Mark Icon Component
const MarkIcon = ({ type, color, size = 16 }: { type: string; color: string; size?: number }) => {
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

export default function DefectsPage() {
  const [journal, setJournal] = useState<DefectEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [selectedDays, setSelectedDays] = useState(7);
  const [filterResult, setFilterResult] = useState<'all' | 'ACCEPT' | 'REJECT'>('all');
  const [searchTyre, setSearchTyre] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [selectedEntry, setSelectedEntry] = useState<DefectEntry | null>(null);

  const fetchJournal = useCallback(async () => {
    setIsLoading(true);
    try {
      const response = await fetch(
        `http://localhost:8000/api/defects/journal?days=${selectedDays}&page=${page}&per_page=50`
      );
      if (response.ok) {
        const data: JournalResponse = await response.json();
        setJournal(data.journal);
        setTotal(data.total);
        setTotalPages(data.total_pages);
      }
    } catch (error) {
      console.error('Failed to fetch journal:', error);
    } finally {
      setIsLoading(false);
    }
  }, [selectedDays, page]);

  useEffect(() => {
    fetchJournal();
  }, [fetchJournal]);

  const exportData = (format: string) => {
    window.open(`http://localhost:8000/api/defects/export?days=${selectedDays}&format=${format}`, '_blank');
  };

  // Filter entries
  const filteredJournal = journal.filter(entry => {
    if (filterResult !== 'all' && entry.detection_result !== filterResult) return false;
    if (searchTyre && !entry.tyre_id?.toLowerCase().includes(searchTyre.toLowerCase())) return false;
    return true;
  });

  // Get summary stats
  const stats = {
    total: filteredJournal.length,
    accepted: filteredJournal.filter(e => e.detection_result === 'ACCEPT').length,
    rejected: filteredJournal.filter(e => e.detection_result === 'REJECT').length,
    avgProcessing: filteredJournal.length > 0
      ? filteredJournal.reduce((sum, e) => sum + (e.processing_time_ms || 0), 0) / filteredJournal.length
      : 0
  };

  return (
    <DashboardLayout>
      <div className="h-full flex flex-col p-4 overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between mb-4">
          <div>
            <h1 className="text-2xl font-bold text-white">Defect Journal</h1>
            <p className="text-sm text-gray-500">Complete inspection log with all parameters</p>
          </div>
          
          <div className="flex items-center gap-3">
            {/* Search */}
            <input
              type="text"
              value={searchTyre}
              onChange={e => setSearchTyre(e.target.value)}
              placeholder="Search Tyre ID..."
              className="bg-[#1a1a1a] border border-[#333] rounded-lg px-3 py-2 text-sm text-white placeholder-gray-500 w-48"
            />
            
            {/* Filter */}
            <select
              value={filterResult}
              onChange={e => setFilterResult(e.target.value as typeof filterResult)}
              className="bg-[#1a1a1a] border border-[#333] rounded-lg px-3 py-2 text-sm text-white"
            >
              <option value="all">All Results</option>
              <option value="ACCEPT">Accepted Only</option>
              <option value="REJECT">Rejected Only</option>
            </select>
            
            {/* Period */}
            <select
              value={selectedDays}
              onChange={e => { setSelectedDays(parseInt(e.target.value)); setPage(1); }}
              className="bg-[#1a1a1a] border border-[#333] rounded-lg px-3 py-2 text-sm text-white"
            >
              <option value={1}>Last 24 Hours</option>
              <option value={7}>Last 7 Days</option>
              <option value={30}>Last 30 Days</option>
              <option value={90}>Last 90 Days</option>
            </select>
            
            {/* Export */}
            <button onClick={() => exportData('csv')} className="px-3 py-2 bg-[#e31837] text-white rounded-lg text-sm hover:bg-[#c41530]">
              📥 Export CSV
            </button>
          </div>
        </div>

        {/* Stats Bar */}
        <div className="grid grid-cols-4 gap-4 mb-4">
          <div className="bg-[#1a1a1a] border border-[#333] rounded-lg p-3 flex items-center justify-between">
            <span className="text-xs text-gray-500">Total Records</span>
            <span className="text-xl font-bold text-white">{total.toLocaleString()}</span>
          </div>
          <div className="bg-green-900/20 border border-green-500/30 rounded-lg p-3 flex items-center justify-between">
            <span className="text-xs text-green-400">Accepted</span>
            <span className="text-xl font-bold text-green-400">{stats.accepted}</span>
          </div>
          <div className="bg-red-900/20 border border-red-500/30 rounded-lg p-3 flex items-center justify-between">
            <span className="text-xs text-red-400">Rejected</span>
            <span className="text-xl font-bold text-red-400">{stats.rejected}</span>
          </div>
          <div className="bg-[#1a1a1a] border border-[#333] rounded-lg p-3 flex items-center justify-between">
            <span className="text-xs text-gray-500">Avg. Processing</span>
            <span className="text-xl font-bold text-white">{stats.avgProcessing.toFixed(0)}ms</span>
          </div>
        </div>

        {/* Main Content */}
        <div className="flex-1 flex gap-4 overflow-hidden">
          {/* Journal Table */}
          <div className="flex-1 bg-[#1a1a1a] border border-[#333] rounded-xl overflow-hidden flex flex-col">
            <div className="flex-1 overflow-auto">
              {isLoading ? (
                <div className="flex items-center justify-center h-full">
                  <div className="w-8 h-8 border-4 border-[#e31837] border-t-transparent rounded-full animate-spin" />
                </div>
              ) : filteredJournal.length > 0 ? (
                <table className="w-full">
                  <thead className="bg-[#111] sticky top-0 z-10">
                    <tr className="text-xs text-gray-500">
                      <th className="px-3 py-2 text-left">Timestamp</th>
                      <th className="px-3 py-2 text-left">Tyre ID</th>
                      <th className="px-3 py-2 text-center">Result</th>
                      <th className="px-3 py-2 text-center">Expected</th>
                      <th className="px-3 py-2 text-center">Detected</th>
                      <th className="px-3 py-2 text-center">Quality</th>
                      <th className="px-3 py-2 text-center">Time</th>
                      <th className="px-3 py-2 text-left">Defects</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredJournal.map(entry => (
                      <tr
                        key={entry.id}
                        className={`border-b border-[#222] hover:bg-[#111] cursor-pointer transition-colors ${
                          selectedEntry?.id === entry.id ? 'bg-[#1a1a1a]' : ''
                        }`}
                        onClick={() => setSelectedEntry(entry)}
                      >
                        <td className="px-3 py-2 text-xs text-gray-400 whitespace-nowrap">
                          {new Date(entry.timestamp).toLocaleString()}
                        </td>
                        <td className="px-3 py-2 text-sm text-white font-mono">
                          {entry.tyre_id || '-'}
                        </td>
                        <td className="px-3 py-2 text-center">
                          <span className={`text-xs px-2 py-0.5 rounded-full ${
                            entry.detection_result === 'ACCEPT'
                              ? 'bg-green-500/20 text-green-400'
                              : 'bg-red-500/20 text-red-400'
                          }`}>
                            {entry.detection_result}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-center">
                          <div className="flex items-center justify-center gap-1">
                            {entry.plc_instruction && (
                              <>
                                {(entry.plc_instruction.solid_yellow || 0) > 0 && (
                                  <span className="text-[10px] text-yellow-500">{entry.plc_instruction.solid_yellow}SY</span>
                                )}
                                {(entry.plc_instruction.solid_red || 0) > 0 && (
                                  <span className="text-[10px] text-red-500">{entry.plc_instruction.solid_red}SR</span>
                                )}
                                {(entry.plc_instruction.donut_yellow || 0) > 0 && (
                                  <span className="text-[10px] text-yellow-500">{entry.plc_instruction.donut_yellow}DY</span>
                                )}
                                {(entry.plc_instruction.donut_red || 0) > 0 && (
                                  <span className="text-[10px] text-red-500">{entry.plc_instruction.donut_red}DR</span>
                                )}
                              </>
                            )}
                            {!entry.plc_instruction && <span className="text-xs text-gray-600">-</span>}
                          </div>
                        </td>
                        <td className="px-3 py-2 text-center text-xs">
                          <span className={entry.marks_detected === entry.marks_expected ? 'text-green-400' : 'text-red-400'}>
                            {entry.marks_detected}
                          </span>
                          <span className="text-gray-600"> / </span>
                          <span className="text-gray-400">{entry.marks_expected}</span>
                        </td>
                        <td className="px-3 py-2 text-center">
                          <span className={`text-xs ${
                            (entry.confidence || 0) > 0.85 ? 'text-green-400' :
                            (entry.confidence || 0) > 0.7 ? 'text-yellow-400' : 'text-red-400'
                          }`}>
                            {((entry.confidence || 0) * 100).toFixed(0)}%
                          </span>
                        </td>
                        <td className="px-3 py-2 text-center text-xs text-gray-400">
                          {(entry.processing_time_ms || 0).toFixed(0)}ms
                        </td>
                        <td className="px-3 py-2">
                          {entry.defects_found && entry.defects_found.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {entry.defects_found.slice(0, 2).map((d, i) => (
                                <span key={i} className="text-[9px] px-1 py-0.5 bg-red-500/20 text-red-400 rounded truncate max-w-[100px]">
                                  {typeof d === 'string' ? d.split(':')[0] : d}
                                </span>
                              ))}
                              {entry.defects_found.length > 2 && (
                                <span className="text-[9px] text-gray-500">+{entry.defects_found.length - 2}</span>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs text-green-400">✓</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div className="flex items-center justify-center h-full text-gray-600">
                  No records found
                </div>
              )}
            </div>
            
            {/* Pagination */}
            <div className="px-4 py-3 border-t border-[#333] flex items-center justify-between">
              <span className="text-xs text-gray-500">
                Showing {filteredJournal.length} of {total} records
              </span>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setPage(p => Math.max(1, p - 1))}
                  disabled={page === 1}
                  className="px-3 py-1 text-xs bg-[#111] rounded hover:bg-[#222] disabled:opacity-50 text-gray-400"
                >
                  ← Prev
                </button>
                <span className="text-xs text-gray-500">Page {page} of {totalPages}</span>
                <button
                  onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                  disabled={page >= totalPages}
                  className="px-3 py-1 text-xs bg-[#111] rounded hover:bg-[#222] disabled:opacity-50 text-gray-400"
                >
                  Next →
                </button>
              </div>
            </div>
          </div>

          {/* Detail Panel */}
          <div className="w-96 bg-[#1a1a1a] border border-[#333] rounded-xl overflow-hidden flex flex-col">
            <div className="px-4 py-3 border-b border-[#333]">
              <h3 className="text-sm font-semibold text-white">Inspection Details</h3>
            </div>
            
            {selectedEntry ? (
              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                {/* Header */}
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs text-gray-500">Tyre ID</p>
                    <p className="text-lg font-mono text-white">{selectedEntry.tyre_id || 'N/A'}</p>
                  </div>
                  <span className={`text-sm px-3 py-1 rounded-full ${
                    selectedEntry.detection_result === 'ACCEPT'
                      ? 'bg-green-500/20 text-green-400'
                      : 'bg-red-500/20 text-red-400'
                  }`}>
                    {selectedEntry.detection_result}
                  </span>
                </div>
                
                {/* Timestamp */}
                <div className="bg-[#111] rounded-lg p-3">
                  <p className="text-xs text-gray-500">Timestamp</p>
                  <p className="text-sm text-white">{new Date(selectedEntry.timestamp).toLocaleString()}</p>
                </div>
                
                {/* PLC Instruction */}
                <div className="bg-[#111] rounded-lg p-3">
                  <p className="text-xs text-gray-500 mb-2">PLC Instruction</p>
                  {selectedEntry.plc_instruction ? (
                    <div className="grid grid-cols-4 gap-2">
                      {[
                        { type: 'solid', color: 'yellow', count: selectedEntry.plc_instruction.solid_yellow || 0 },
                        { type: 'solid', color: 'red', count: selectedEntry.plc_instruction.solid_red || 0 },
                        { type: 'donut', color: 'yellow', count: selectedEntry.plc_instruction.donut_yellow || 0 },
                        { type: 'donut', color: 'red', count: selectedEntry.plc_instruction.donut_red || 0 },
                      ].map((item, i) => (
                        <div key={i} className="text-center">
                          <MarkIcon type={item.type} color={item.color} />
                          <p className={`text-sm font-bold ${item.color === 'yellow' ? 'text-yellow-500' : 'text-red-500'}`}>
                            {item.count}
                          </p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-gray-600">No instruction data</p>
                  )}
                </div>
                
                {/* Detection Summary */}
                <div className="bg-[#111] rounded-lg p-3">
                  <p className="text-xs text-gray-500 mb-2">Detection Summary</p>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <p className="text-xs text-gray-500">Marks Expected</p>
                      <p className="text-lg font-bold text-white">{selectedEntry.marks_expected}</p>
                    </div>
                    <div>
                      <p className="text-xs text-gray-500">Marks Detected</p>
                      <p className={`text-lg font-bold ${
                        selectedEntry.marks_detected === selectedEntry.marks_expected ? 'text-green-400' : 'text-red-400'
                      }`}>
                        {selectedEntry.marks_detected}
                      </p>
                    </div>
                  </div>
                </div>
                
                {/* Quality Metrics */}
                <div className="bg-[#111] rounded-lg p-3">
                  <p className="text-xs text-gray-500 mb-2">Quality Metrics</p>
                  <div className="space-y-2">
                    <div className="flex justify-between items-center">
                      <span className="text-xs text-gray-400">Confidence Score</span>
                      <span className={`text-sm font-bold ${
                        (selectedEntry.confidence || 0) > 0.85 ? 'text-green-400' : 'text-yellow-400'
                      }`}>
                        {((selectedEntry.confidence || 0) * 100).toFixed(1)}%
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-xs text-gray-400">Processing Time</span>
                      <span className="text-sm font-bold text-white">{(selectedEntry.processing_time_ms || 0).toFixed(0)}ms</span>
                    </div>
                  </div>
                </div>
                
                {/* Defects */}
                {selectedEntry.defects_found && selectedEntry.defects_found.length > 0 && (
                  <div className="bg-red-900/20 border border-red-500/30 rounded-lg p-3">
                    <p className="text-xs text-red-400 mb-2">Defects Found ({selectedEntry.defects_found.length})</p>
                    <div className="space-y-1 max-h-40 overflow-y-auto">
                      {selectedEntry.defects_found.map((defect, i) => (
                        <div key={i} className="text-xs text-red-300 bg-red-500/10 rounded px-2 py-1">
                          {typeof defect === 'string' ? defect : JSON.stringify(defect)}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                
                {/* Detected Marks Detail */}
                {selectedEntry.metadata?.detected_marks && selectedEntry.metadata.detected_marks.length > 0 && (
                  <div className="bg-[#111] rounded-lg p-3">
                    <p className="text-xs text-gray-500 mb-2">Detected Marks Detail</p>
                    <div className="space-y-2 max-h-48 overflow-y-auto">
                      {selectedEntry.metadata.detected_marks.map((mark, i) => (
                        <div key={i} className={`p-2 rounded border ${
                          mark.status === 'pass' ? 'border-green-500/30 bg-green-900/10' : 'border-red-500/30 bg-red-900/10'
                        }`}>
                          <div className="flex items-center justify-between mb-1">
                            <div className="flex items-center gap-2">
                              <MarkIcon type={mark.mark_type} color={mark.color} size={12} />
                              <span className="text-xs text-gray-400 capitalize">{mark.color} {mark.mark_type}</span>
                            </div>
                            <span className={`text-[10px] ${mark.status === 'pass' ? 'text-green-400' : 'text-red-400'}`}>
                              {mark.status.toUpperCase()}
                            </span>
                          </div>
                          <div className="grid grid-cols-2 gap-1 text-[10px] text-gray-500">
                            <span>Circularity: {mark.circularity.toFixed(2)}</span>
                            <span>Fill: {mark.fill_percent.toFixed(0)}%</span>
                          </div>
                          {mark.defects && mark.defects.length > 0 && (
                            <div className="mt-1 text-[10px] text-red-400">
                              {mark.defects.join(', ')}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex-1 flex items-center justify-center text-gray-600 text-sm">
                Select a record to view details
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="mt-4 px-4 py-2 bg-[#111] border border-[#333] rounded-lg text-xs text-gray-500 flex items-center justify-between">
          <span>Complete inspection journal with full parameter tracking</span>
          <span>© 2025 Apollo Tyres | BU4 Vision System</span>
        </div>
      </div>
    </DashboardLayout>
  );
}
