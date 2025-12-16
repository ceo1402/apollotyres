'use client';

import { ProcessState } from '@/types/process';

interface ProcessStatusProps {
  state: ProcessState;
  onProceed: () => void;
  onClearAlert: () => void;
}

const STAGES = [
  { key: 'idle', label: 'Idle', icon: '○' },
  { key: 'tyre-incoming', label: 'Tyre Incoming', icon: '→' },
  { key: 'plc-detection', label: 'PLC Detection', icon: '📡' },
  { key: 'instruction-sent', label: 'Instruction Sent', icon: '📤' },
  { key: 'stamping', label: 'Stamping', icon: '🔨' },
  { key: 'inspection', label: 'ML Inspection', icon: '🔍' },
  { key: 'result', label: 'Result', icon: '✓' },
];

export default function ProcessStatus({ state, onProceed, onClearAlert }: ProcessStatusProps) {
  const getCurrentStageIndex = () => {
    const stageMap: Record<string, number> = {
      'idle': 0,
      'tyre-incoming': 1,
      'plc-detection': 2,
      'instruction-sent': 3,
      'stamping': 4,
      'inspection': 5,
      'result-pass': 6,
      'result-fail': 6,
      'tyre-proceeding': 6,
      'tyre-stopped': 6,
    };
    return stageMap[state.stage] || 0;
  };

  const currentIndex = getCurrentStageIndex();
  const isPassed = state.stage === 'result-pass';
  const isFailed = state.stage === 'result-fail';

  return (
    <div className="bg-[#1a1a1a] rounded-xl border border-gray-800 p-4">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-white font-semibold text-sm">Process Status</h3>
        {state.currentTyre && (
          <span className="px-2 py-1 bg-[#e31837]/20 text-[#e31837] text-xs rounded-full font-mono">
            {state.currentTyre}
          </span>
        )}
      </div>

      {/* Stage Progress */}
      <div className="relative mb-6">
        <div className="flex justify-between mb-2">
          {STAGES.map((stage, index) => (
            <div
              key={stage.key}
              className={`flex flex-col items-center ${
                index <= currentIndex ? 'text-[#e31837]' : 'text-gray-600'
              }`}
            >
              <div
                className={`w-8 h-8 rounded-full flex items-center justify-center text-sm mb-1 transition-all ${
                  index < currentIndex
                    ? 'bg-[#e31837] text-white'
                    : index === currentIndex
                    ? 'bg-[#e31837]/20 text-[#e31837] ring-2 ring-[#e31837] animate-pulse'
                    : 'bg-gray-800 text-gray-500'
                }`}
              >
                {stage.icon}
              </div>
              <span className="text-[10px] text-center max-w-[50px] leading-tight">
                {stage.label}
              </span>
            </div>
          ))}
        </div>
        {/* Progress line */}
        <div className="absolute top-4 left-4 right-4 h-0.5 bg-gray-800 -z-10">
          <div
            className="h-full bg-[#e31837] transition-all duration-500"
            style={{ width: `${(currentIndex / (STAGES.length - 1)) * 100}%` }}
          />
        </div>
      </div>

      {/* Result Display */}
      {(isPassed || isFailed) && state.inspectionResult && (
        <div
          className={`p-4 rounded-lg mb-4 ${
            isPassed
              ? 'bg-green-500/10 border border-green-500/30'
              : 'bg-red-500/10 border border-red-500/30'
          }`}
        >
          <div className="flex items-center gap-3 mb-2">
            <div
              className={`w-10 h-10 rounded-full flex items-center justify-center text-xl ${
                isPassed ? 'bg-green-500/20 text-green-500' : 'bg-red-500/20 text-red-500'
              }`}
            >
              {isPassed ? '✓' : '✗'}
            </div>
            <div>
              <p className={`font-bold ${isPassed ? 'text-green-500' : 'text-red-500'}`}>
                {isPassed ? 'INSPECTION PASSED' : 'INSPECTION FAILED'}
              </p>
              <p className="text-sm text-gray-400">
                Confidence: {(state.inspectionResult.confidence * 100).toFixed(1)}%
              </p>
            </div>
          </div>
          {isFailed && state.inspectionResult.defects.length > 0 && (
            <div className="mt-2 pl-13">
              <p className="text-xs text-gray-400 mb-1">Detected Defects:</p>
              {state.inspectionResult.defects.map((defect, i) => (
                <p key={i} className="text-xs text-red-400">• {defect}</p>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Action Buttons */}
      {isPassed && (
        <button
          onClick={onProceed}
          className="w-full py-2 bg-green-500/20 border border-green-500/30 rounded-lg text-green-500 font-medium hover:bg-green-500/30 transition-colors"
        >
          Proceed Tyre →
        </button>
      )}
      {isFailed && state.alertActive && (
        <button
          onClick={onClearAlert}
          className="w-full py-2 bg-red-500/20 border border-red-500/30 rounded-lg text-red-500 font-medium hover:bg-red-500/30 transition-colors animate-pulse"
        >
          🚨 Clear Alert & Remove Tyre
        </button>
      )}
    </div>
  );
}
