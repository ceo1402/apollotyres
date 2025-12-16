'use client';

import { LogEntry } from '@/types/process';

interface ActivityLogProps {
  logs: LogEntry[];
}

const TYPE_STYLES: Record<LogEntry['type'], { bg: string; text: string; icon: string }> = {
  info: { bg: 'bg-blue-500/10', text: 'text-blue-400', icon: 'ℹ' },
  success: { bg: 'bg-green-500/10', text: 'text-green-400', icon: '✓' },
  warning: { bg: 'bg-yellow-500/10', text: 'text-yellow-400', icon: '⚠' },
  error: { bg: 'bg-red-500/10', text: 'text-red-400', icon: '✗' },
  plc: { bg: 'bg-purple-500/10', text: 'text-purple-400', icon: '⚡' },
  iot: { bg: 'bg-cyan-500/10', text: 'text-cyan-400', icon: '📷' },
};

export default function ActivityLog({ logs }: ActivityLogProps) {
  return (
    <div className="bg-[#1a1a1a] rounded-xl border border-gray-800 p-4 h-full flex flex-col">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-white font-semibold text-sm">Activity Log</h3>
        <span className="text-xs text-gray-500">{logs.length} entries</span>
      </div>
      
      <div className="flex-1 overflow-y-auto space-y-2 custom-scrollbar">
        {logs.length === 0 ? (
          <p className="text-gray-500 text-sm text-center py-8">No activity yet. Start a process to see logs.</p>
        ) : (
          logs.map((log) => {
            const style = TYPE_STYLES[log.type];
            return (
              <div
                key={log.id}
                className={`p-2 rounded-lg ${style.bg} border border-transparent hover:border-gray-700 transition-colors`}
              >
                <div className="flex items-start gap-2">
                  <span className={`${style.text} text-sm`}>{style.icon}</span>
                  <div className="flex-1 min-w-0">
                    <p className={`text-sm ${style.text}`}>{log.message}</p>
                    <p className="text-[10px] text-gray-500 mt-1">
                      {log.timestamp.toLocaleTimeString()}
                    </p>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
