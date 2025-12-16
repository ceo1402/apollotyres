'use client';

import { useState } from 'react';
import { DotType } from '@/types/process';

interface PLCControlPanelProps {
  onSendInstruction: (dots: DotType[]) => void;
  disabled: boolean;
}

const DOT_OPTIONS: { value: DotType; label: string; color: string }[] = [
  { value: 'none', label: 'None', color: '#444' },
  { value: 'circular-yellow', label: '● Yellow', color: '#FFD700' },
  { value: 'circular-red', label: '● Red', color: '#e31837' },
  { value: 'donut-yellow', label: '◉ Yellow', color: '#FFD700' },
  { value: 'donut-red', label: '◉ Red', color: '#e31837' },
];

export default function PLCControlPanel({ onSendInstruction, disabled }: PLCControlPanelProps) {
  const [dots, setDots] = useState<DotType[]>(['circular-yellow', 'circular-red', 'none', 'none']);

  const handleDotChange = (index: number, value: DotType) => {
    const newDots = [...dots];
    newDots[index] = value;
    setDots(newDots);
  };

  const handleSend = () => {
    onSendInstruction(dots);
  };

  const presets = [
    { name: 'Standard', dots: ['circular-yellow', 'circular-red', 'none', 'none'] as DotType[] },
    { name: 'Full Mark', dots: ['circular-yellow', 'circular-red', 'donut-yellow', 'donut-red'] as DotType[] },
    { name: 'Yellow Only', dots: ['circular-yellow', 'donut-yellow', 'none', 'none'] as DotType[] },
    { name: 'Red Only', dots: ['circular-red', 'donut-red', 'none', 'none'] as DotType[] },
  ];

  return (
    <div className="bg-[#1a1a1a] rounded-xl border border-gray-800 p-4">
      <div className="flex items-center gap-2 mb-4">
        <div className="w-2 h-2 rounded-full bg-green-500 animate-pulse" />
        <h3 className="text-white font-semibold text-sm">PLC Control Panel</h3>
        <span className="text-xs text-gray-500 ml-auto">Allen Bradley</span>
      </div>

      {/* Dot Configuration */}
      <div className="grid grid-cols-2 gap-3 mb-4">
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className="space-y-1">
            <label className="text-xs text-gray-400">Slot {index + 1}</label>
            <select
              value={dots[index]}
              onChange={(e) => handleDotChange(index, e.target.value as DotType)}
              disabled={disabled}
              className="w-full px-3 py-2 bg-[#0a0a0a] border border-gray-700 rounded-lg text-white text-sm focus:outline-none focus:border-[#e31837] disabled:opacity-50"
            >
              {DOT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        ))}
      </div>

      {/* Visual Preview */}
      <div className="bg-[#0a0a0a] rounded-lg p-3 mb-4">
        <p className="text-xs text-gray-500 mb-2">Stamp Preview</p>
        <div className="grid grid-cols-2 gap-2 w-24 h-24 mx-auto bg-[#222] rounded-full p-4">
          {dots.map((dot, i) => (
            <div key={i} className="flex items-center justify-center">
              {dot !== 'none' && (
                <div
                  className="relative rounded-full"
                  style={{
                    width: 20,
                    height: 20,
                    backgroundColor: dot.includes('yellow') ? '#FFD700' : '#e31837',
                    boxShadow: `0 0 10px ${dot.includes('yellow') ? '#FFD700' : '#e31837'}50`,
                  }}
                >
                  {dot.includes('donut') && (
                    <div
                      className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#222]"
                      style={{ width: 8, height: 8 }}
                    />
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Presets */}
      <div className="flex flex-wrap gap-2 mb-4">
        {presets.map((preset) => (
          <button
            key={preset.name}
            onClick={() => setDots(preset.dots)}
            disabled={disabled}
            className="px-3 py-1 text-xs bg-[#0a0a0a] border border-gray-700 rounded-lg text-gray-300 hover:border-[#e31837] hover:text-white transition-colors disabled:opacity-50"
          >
            {preset.name}
          </button>
        ))}
      </div>

      {/* Send Button */}
      <button
        onClick={handleSend}
        disabled={disabled}
        className="w-full py-3 bg-gradient-to-r from-[#e31837] to-[#b8132c] rounded-lg text-white font-semibold hover:shadow-lg hover:shadow-[#e31837]/30 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {disabled ? 'Processing...' : 'Start Process →'}
      </button>
    </div>
  );
}
