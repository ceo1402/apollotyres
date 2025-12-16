'use client';

interface StatsCardProps {
  stats: {
    totalInspected: number;
    passed: number;
    failed: number;
    uptime: number;
  };
}

export default function StatsCards({ stats }: StatsCardProps) {
  const passRate = stats.totalInspected > 0 
    ? ((stats.passed / stats.totalInspected) * 100).toFixed(1) 
    : '0.0';

  const cards = [
    {
      label: 'Total Inspected',
      value: stats.totalInspected,
      icon: '🔍',
      color: 'from-blue-500/20 to-blue-500/5',
      border: 'border-blue-500/30',
    },
    {
      label: 'Passed',
      value: stats.passed,
      icon: '✓',
      color: 'from-green-500/20 to-green-500/5',
      border: 'border-green-500/30',
    },
    {
      label: 'Failed',
      value: stats.failed,
      icon: '✗',
      color: 'from-red-500/20 to-red-500/5',
      border: 'border-red-500/30',
    },
    {
      label: 'Pass Rate',
      value: `${passRate}%`,
      icon: '📊',
      color: 'from-[#e31837]/20 to-[#e31837]/5',
      border: 'border-[#e31837]/30',
    },
  ];

  return (
    <div className="grid grid-cols-4 gap-3">
      {cards.map((card) => (
        <div
          key={card.label}
          className={`bg-gradient-to-br ${card.color} rounded-xl border ${card.border} p-3`}
        >
          <div className="flex items-center justify-between mb-1">
            <span className="text-gray-400 text-xs">{card.label}</span>
            <span className="text-lg">{card.icon}</span>
          </div>
          <p className="text-white text-2xl font-bold">{card.value}</p>
        </div>
      ))}
    </div>
  );
}
