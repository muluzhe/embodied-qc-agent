import { motion } from 'framer-motion';
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BrainCircuit,
  Gauge,
  PieChart as PieIcon,
  Timer,
  TrendingUp,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Reveal, SectionHeading } from './Section';

const ACCURACY_DATA = [
  { round: 'R1', agent: 96.4, baseline: 91.8 },
  { round: 'R2', agent: 96.9, baseline: 92.0 },
  { round: 'R3', agent: 97.3, baseline: 91.9 },
  { round: 'R4', agent: 97.8, baseline: 92.2 },
  { round: 'R5', agent: 98.2, baseline: 92.1 },
  { round: 'R6', agent: 98.6, baseline: 92.3 },
  { round: 'R7', agent: 98.9, baseline: 92.2 },
  { round: 'R8', agent: 99.2, baseline: 92.4 },
];

const LATENCY_DATA = [
  { round: 'R1', agent: 214, baseline: 438 },
  { round: 'R2', agent: 198, baseline: 431 },
  { round: 'R3', agent: 182, baseline: 428 },
  { round: 'R4', agent: 171, baseline: 424 },
  { round: 'R5', agent: 158, baseline: 419 },
  { round: 'R6', agent: 149, baseline: 416 },
  { round: 'R7', agent: 143, baseline: 414 },
  { round: 'R8', agent: 138, baseline: 412 },
];

const DEFECT_DATA = [
  { name: '划痕', value: 28, color: '#F43F5E' },
  { name: '凹坑', value: 22, color: '#FB923C' },
  { name: '反光干扰', value: 19, color: '#FBBF24' },
  { name: '装配偏移', value: 17, color: '#06B6D4' },
  { name: '异物', value: 14, color: '#10B981' },
];

const SPARKS = {
  latency: [186, 179, 172, 168, 160, 155, 147, 143, 140, 139, 138, 138],
  zeroShot: [92.1, 93.4, 94.2, 95.0, 95.8, 96.3, 97.1, 97.6, 98.0, 98.3, 98.5, 98.6],
  downtime: [-38, -44, -49, -55, -58, -62, -66, -69, -71, -73, -75, -76],
};

const tooltipStyle = {
  background: 'rgba(9,13,22,0.96)',
  border: '1px solid rgba(255,255,255,0.12)',
  borderRadius: 8,
  fontSize: 11,
  color: '#e2e8f0',
  padding: '8px 10px',
};

function ChartLegend() {
  return (
    <div className="flex items-center gap-4 text-[10.5px] text-slate-500">
      <span className="flex items-center gap-1.5">
        <span className="h-[2px] w-4 rounded bg-cyanGlow" /> Embodied QC Agent
      </span>
      <span className="flex items-center gap-1.5">
        <span className="h-[2px] w-4 rounded bg-slate-600" /> 传统视觉算法
      </span>
    </div>
  );
}

function KpiCard({
  title,
  value,
  suffix,
  delta,
  deltaLabel,
  positive,
  data,
  color,
  icon: Icon,
  delay,
}: {
  title: string;
  value: string;
  suffix?: string;
  delta: string;
  deltaLabel: string;
  positive: boolean;
  data: number[];
  color: string;
  icon: typeof Timer;
  delay: number;
}) {
  const points = data.map((v, i) => ({ i, v }));
  const id = `spark-${title.replace(/\s/g, '')}`;
  return (
    <Reveal delay={delay}>
      <div className="card-hover group relative h-full overflow-hidden rounded-xl border border-white/[0.08] bg-surface/60 p-5">
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-2 text-[11px] font-medium text-slate-400">
            <Icon size={13} style={{ color }} />
            {title}
          </div>
          <span
            className={`flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[9.5px] font-semibold mono ${
              positive ? 'bg-emeraldGlow/10 text-emerald-300' : 'bg-roseAlert/10 text-rose-300'
            }`}
          >
            {positive ? <ArrowUpRight size={10} /> : <ArrowDownRight size={10} />}
            {delta}
          </span>
        </div>
        <div className="mt-3 flex items-baseline gap-1">
          <span className="text-[30px] font-semibold leading-none tracking-tight text-slate-50 tnum">{value}</span>
          {suffix && <span className="text-[12px] font-medium text-slate-500">{suffix}</span>}
        </div>
        <div className="mt-1 text-[10.5px] text-slate-600">{deltaLabel}</div>
        <div className="mt-3 h-[42px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={points} margin={{ top: 2, right: 0, bottom: 0, left: 0 }}>
              <defs>
                <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={color} stopOpacity={0.35} />
                  <stop offset="100%" stopColor={color} stopOpacity={0} />
                </linearGradient>
              </defs>
              <Area type="monotone" dataKey="v" stroke={color} strokeWidth={1.4} fill={`url(#${id})`} isAnimationActive />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>
    </Reveal>
  );
}

export default function Dashboard() {
  return (
    <section id="dashboard" className="relative z-10 mx-auto max-w-7xl scroll-mt-24 px-5 py-20 lg:px-8">
      <SectionHeading
        kicker="PERFORMANCE DASHBOARD"
        title={
          <>
            性能与监控<span className="text-gradient-cyan">看板</span>
          </>
        }
        description="以基准回放口径对比传统视觉算法与 Embodied QC Agent：准确率、端到端延迟、缺陷分布与产线稳定性。"
      />

      <div className="mt-12 grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* 卡片 A：准确率 + 延迟 */}
        <Reveal className="lg:col-span-8" delay={0.05}>
          <div className="h-full rounded-xl border border-white/[0.08] bg-surface/60 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-md border border-cyanGlow/25 bg-cyanGlow/10 text-cyan-300">
                  <Activity size={14} />
                </span>
                <div>
                  <div className="text-[13px] font-semibold text-slate-100">检测准确率 × 端到端延迟</div>
                  <div className="text-[10.5px] text-slate-500">8 轮基准回放 · 同数据集同评测口径</div>
                </div>
              </div>
              <ChartLegend />
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <div className="mb-1 flex items-baseline justify-between">
                  <span className="text-[11px] text-slate-400">检测准确率</span>
                  <span className="text-[10px] text-slate-600 mono">%</span>
                </div>
                <ResponsiveContainer width="100%" height={186}>
                  <AreaChart data={ACCURACY_DATA} margin={{ top: 6, right: 4, bottom: 0, left: -22 }}>
                    <defs>
                      <linearGradient id="accAgent" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#06B6D4" stopOpacity={0.4} />
                        <stop offset="100%" stopColor="#06B6D4" stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="accBase" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#64748B" stopOpacity={0.16} />
                        <stop offset="100%" stopColor="#64748B" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
                    <XAxis dataKey="round" tick={{ fontSize: 9.5, fill: '#64748B' }} axisLine={false} tickLine={false} />
                    <YAxis domain={[88, 100]} tick={{ fontSize: 9.5, fill: '#64748B' }} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={tooltipStyle} labelStyle={{ color: '#94A3B8' }} />
                    <Area type="monotone" dataKey="baseline" stroke="#64748B" strokeWidth={1.4} strokeDasharray="4 4" fill="url(#accBase)" />
                    <Area type="monotone" dataKey="agent" stroke="#06B6D4" strokeWidth={2} fill="url(#accAgent)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>

              <div>
                <div className="mb-1 flex items-baseline justify-between">
                  <span className="text-[11px] text-slate-400">端到端延迟</span>
                  <span className="text-[10px] text-slate-600 mono">ms（越低越好）</span>
                </div>
                <ResponsiveContainer width="100%" height={186}>
                  <AreaChart data={LATENCY_DATA} margin={{ top: 6, right: 4, bottom: 0, left: -18 }}>
                    <defs>
                      <linearGradient id="latAgent" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#10B981" stopOpacity={0.35} />
                        <stop offset="100%" stopColor="#10B981" stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="latBase" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#64748B" stopOpacity={0.14} />
                        <stop offset="100%" stopColor="#64748B" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
                    <XAxis dataKey="round" tick={{ fontSize: 9.5, fill: '#64748B' }} axisLine={false} tickLine={false} />
                    <YAxis domain={[0, 500]} tick={{ fontSize: 9.5, fill: '#64748B' }} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={tooltipStyle} labelStyle={{ color: '#94A3B8' }} />
                    <Area type="monotone" dataKey="baseline" stroke="#64748B" strokeWidth={1.4} strokeDasharray="4 4" fill="url(#latBase)" />
                    <Area type="monotone" dataKey="agent" stroke="#10B981" strokeWidth={2} fill="url(#latAgent)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </Reveal>

        {/* 卡片 B：缺陷分布 */}
        <Reveal className="lg:col-span-4" delay={0.12}>
          <div className="h-full rounded-xl border border-white/[0.08] bg-surface/60 p-5">
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-md border border-roseAlert/25 bg-roseAlert/10 text-rose-300">
                <PieIcon size={14} />
              </span>
              <div>
                <div className="text-[13px] font-semibold text-slate-100">多类型工业缺陷识别分布</div>
                <div className="text-[10.5px] text-slate-500">基准集标注分布 · 5 类</div>
              </div>
            </div>

            <div className="relative mx-auto mt-1 h-[190px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={DEFECT_DATA}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={52}
                    outerRadius={76}
                    paddingAngle={3}
                    stroke="none"
                    startAngle={90}
                    endAngle={-270}
                  >
                    {DEFECT_DATA.map((d) => (
                      <Cell key={d.name} fill={d.color} fillOpacity={0.88} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={tooltipStyle} />
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-[22px] font-semibold tracking-tight text-slate-100 tnum">5</span>
                <span className="text-[9.5px] tracking-wider text-slate-500">DEFECT TYPES</span>
              </div>
            </div>

            <div className="mt-2 space-y-2">
              {DEFECT_DATA.map((d) => (
                <div key={d.name} className="flex items-center gap-2 text-[11px]">
                  <span className="h-2 w-2 rounded-sm" style={{ background: d.color }} />
                  <span className="text-slate-400">{d.name}</span>
                  <span className="ml-auto text-slate-500 mono">{d.value}%</span>
                  <div className="h-1 w-14 overflow-hidden rounded-full bg-white/[0.06]">
                    <div className="h-full rounded-full" style={{ width: `${d.value * 2.6}%`, background: d.color, opacity: 0.75 }} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </Reveal>

        {/* KPI C/D/E */}
        <div className="lg:col-span-4">
          <KpiCard
            title="端到端响应延迟"
            value="138"
            suffix="ms"
            delta="↓ 66%"
            deltaLabel="对比传统视觉算法 412ms"
            positive
            data={SPARKS.latency}
            color="#06B6D4"
            icon={Timer}
            delay={0.18}
          />
        </div>
        <div className="lg:col-span-4">
          <KpiCard
            title="零样本泛化率"
            value="98.6"
            suffix="%"
            delta="↑ 6.5pt"
            deltaLabel="新缺陷类型首次识别通过率"
            positive
            data={SPARKS.zeroShot}
            color="#10B981"
            icon={BrainCircuit}
            delay={0.24}
          />
        </div>
        <div className="lg:col-span-4">
          <KpiCard
            title="产线误停机降幅"
            value="−76"
            suffix="%"
            delta="↓ 76%"
            deltaLabel="误报导致的非计划停机"
            positive
            data={SPARKS.downtime}
            color="#F43F5E"
            icon={AlertTriangle}
            delay={0.3}
          />
        </div>

        {/* 脚注 */}
        <div className="lg:col-span-12">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg border border-white/[0.05] bg-white/[0.015] px-4 py-2.5 text-[10.5px] text-slate-600">
            <span className="flex items-center gap-1.5">
              <Gauge size={11} /> 评测口径：基准回放 · 同数据集 / 同硬件 / 同评测脚本
            </span>
            <span className="flex items-center gap-1.5">
              <TrendingUp size={11} /> 指标随模型版本与硬件配置变化，复现命令见仓库 bench 目录
            </span>
            <span className="ml-auto text-slate-700">Updated 2026-12 · demo build</span>
          </div>
        </div>
      </div>
    </section>
  );
}
