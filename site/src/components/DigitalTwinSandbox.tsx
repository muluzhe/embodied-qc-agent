import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Bot,
  CheckCircle2,
  Cpu,
  Gauge,
  ScanLine,
  ShieldAlert,
  ShieldCheck,
  Zap,
} from 'lucide-react';

type Mode = 'normal' | 'defect';
type Tag = 'PERCEPTION' | 'REASONING' | 'ACTION';

interface LogItem {
  id: number;
  tag: Tag;
  text: string;
  ms: number;
  tone: 'cyan' | 'amber' | 'emerald' | 'rose';
}

const TAG_STYLE: Record<Tag, { label: string; className: string }> = {
  PERCEPTION: { label: 'PERCEPTION', className: 'border-cyanGlow/30 bg-cyanGlow/10 text-cyan-300' },
  REASONING: { label: 'REASONING', className: 'border-amber-400/30 bg-amber-400/10 text-amber-300' },
  ACTION: { label: 'ACTION', className: 'border-emeraldGlow/30 bg-emeraldGlow/10 text-emerald-300' },
};

const SCRIPTS: Record<Mode, Omit<LogItem, 'id'>[]> = {
  normal: [
    { tag: 'PERCEPTION', text: '采集 RGB-D 帧 · 曝光 8.2ms · 对齐 14 关节', ms: 9, tone: 'cyan' },
    { tag: 'PERCEPTION', text: '手部跟踪 21/21 关键点 · 质量 0.967', ms: 11, tone: 'cyan' },
    { tag: 'REASONING', text: '条款 3.3：全程均值 0.967 ≥ 0.80 ✓', ms: 6, tone: 'emerald' },
    { tag: 'REASONING', text: '缺陷本体匹配：无反光 / 无遮挡 / 无限位', ms: 17, tone: 'emerald' },
    { tag: 'ACTION', text: '判定 PASS · 置信度 0.996 · 放行入库', ms: 4, tone: 'emerald' },
    { tag: 'ACTION', text: '机械臂归位 → 训练集流水线', ms: 12, tone: 'emerald' },
  ],
  defect: [
    { tag: 'PERCEPTION', text: '采集 RGB-D 帧 · 检测到局部对比度异常', ms: 9, tone: 'cyan' },
    { tag: 'PERCEPTION', text: '手部跟踪质量骤降 0.282 · 反光标记 9.0–10.5s', ms: 12, tone: 'rose' },
    { tag: 'REASONING', text: '候选条款 3.5：反光段最低质量 < 0.50 → 命中', ms: 8, tone: 'amber' },
    { tag: 'REASONING', text: '关键段重叠检测：抓取段（8–12s）→ 触发 4.3', ms: 21, tone: 'rose' },
    { tag: 'ACTION', text: '判定 REJECT · 置信度 0.994 · 整条重采', ms: 5, tone: 'rose' },
    { tag: 'ACTION', text: '机械臂分流 → 补采工位 · 写入复检记录', ms: 14, tone: 'rose' },
  ],
};

export default function DigitalTwinSandbox() {
  const [mode, setMode] = useState<Mode>('normal');
  const [logs, setLogs] = useState<LogItem[]>([]);
  const [phase, setPhase] = useState<'idle' | 'scan' | 'think' | 'act' | 'done'>('idle');
  const logRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setLogs([]);
    setPhase('scan');
    const timers: number[] = [];
    SCRIPTS[mode].forEach((item, i) => {
      timers.push(
        window.setTimeout(() => {
          setLogs((prev) => [...prev, { ...item, id: i }]);
          if (i === 1) setPhase('think');
          if (i === 4) setPhase('act');
          if (i === SCRIPTS[mode].length - 1) setPhase('done');
        }, 260 + i * 460),
      );
    });
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [mode]);

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [logs]);

  const isDefect = mode === 'defect';
  const accent = isDefect ? '#F43F5E' : '#10B981';

  const armLabel = useMemo(() => {
    if (phase === 'scan') return 'SCANNING · 采集与重算';
    if (phase === 'think') return 'REASONING · 条款比对';
    if (phase === 'act') return isDefect ? 'REJECTING · 分流补采' : 'RELEASING · 放行入库';
    if (phase === 'done') return isDefect ? 'REJECTED · 等待补采' : 'PASSED · 已入库';
    return 'IDLE';
  }, [phase, isDefect]);

  return (
    <div className="glass relative overflow-hidden rounded-2xl shadow-card">
      {/* 顶部状态条 */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] px-4 py-3">
        <div className="flex items-center gap-2.5">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-cyanGlow opacity-60" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-cyanGlow" />
          </span>
          <span className="text-[12px] font-semibold tracking-wide text-slate-200">DIGITAL TWIN · 产线数字孪生</span>
          <span className="rounded border border-white/[0.08] bg-white/[0.03] px-1.5 py-0.5 text-[10px] text-slate-500">
            CELL-03
          </span>
        </div>
        <div className="flex items-center gap-1 rounded-lg border border-white/[0.07] bg-black/20 p-0.5">
          <button
            onClick={() => setMode('normal')}
            className={`rounded-md px-3 py-1.5 text-[11.5px] font-medium transition-all ${
              !isDefect
                ? 'bg-emeraldGlow/15 text-emerald-300 shadow-[inset_0_0_0_1px_rgba(16,185,129,0.35)]'
                : 'text-slate-500 hover:text-slate-300'
            }`}
          >
            模拟正常件
          </button>
          <button
            onClick={() => setMode('defect')}
            className={`rounded-md px-3 py-1.5 text-[11.5px] font-medium transition-all ${
              isDefect
                ? 'bg-roseAlert/15 text-rose-300 shadow-[inset_0_0_0_1px_rgba(244,63,94,0.35)]'
                : 'text-slate-500 hover:text-slate-300'
            }`}
          >
            注入瑕疵件
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-0 lg:grid-cols-[1.15fr_1fr]">
        {/* 相机视口 */}
        <div className="border-b border-white/[0.06] p-3.5 lg:border-b-0 lg:border-r">
          <div className="viewfinder relative aspect-[4/3] w-full overflow-hidden rounded-lg border border-white/[0.07] bg-[#070B12]">
            {/* 网格底 */}
            <div
              className="absolute inset-0 opacity-[0.5]"
              style={{
                backgroundImage:
                  'linear-gradient(rgba(6,182,212,0.10) 1px, transparent 1px), linear-gradient(90deg, rgba(6,182,212,0.10) 1px, transparent 1px)',
                backgroundSize: '34px 34px',
              }}
            />
            <div className="noise-overlay absolute inset-0 opacity-60" />

            {/* HUD */}
            <div className="absolute left-3 top-3 z-20 flex items-center gap-2 text-[10px] tracking-wider text-cyan-300/80 mono">
              <span className="rounded bg-black/40 px-1.5 py-0.5">CAM-01</span>
              <span className="text-slate-500">RGB-D</span>
              <span className="text-slate-500">1080p</span>
              <span className="text-slate-500">30FPS</span>
            </div>
            <div className="absolute right-3 top-3 z-20 flex items-center gap-1.5 rounded bg-black/40 px-2 py-1 text-[10px] mono">
              <span className={`h-1.5 w-1.5 rounded-full ${isDefect ? 'bg-roseAlert' : 'bg-emeraldGlow'}`} />
              <span className={isDefect ? 'text-rose-300' : 'text-emerald-300'}>
                {isDefect ? 'ANOMALY' : 'IN SPEC'}
              </span>
            </div>

            {/* 工件 */}
            <svg viewBox="0 0 420 315" className="absolute inset-0 h-full w-full">
              <defs>
                <linearGradient id="metal" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#334155" />
                  <stop offset="42%" stopColor="#64748B" />
                  <stop offset="62%" stopColor="#475569" />
                  <stop offset="100%" stopColor="#1E293B" />
                </linearGradient>
                <linearGradient id="metal2" x1="0" y1="1" x2="1" y2="0">
                  <stop offset="0%" stopColor="#1E293B" />
                  <stop offset="50%" stopColor="#94A3B8" />
                  <stop offset="100%" stopColor="#334155" />
                </linearGradient>
                <radialGradient id="glow" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#06B6D4" stopOpacity="0.35" />
                  <stop offset="100%" stopColor="#06B6D4" stopOpacity="0" />
                </radialGradient>
                <filter id="soft">
                  <feGaussianBlur stdDeviation="3" />
                </filter>
              </defs>

              {/* 台面 */}
              <ellipse cx="210" cy="258" rx="150" ry="24" fill="url(#glow)" />
              <ellipse cx="210" cy="258" rx="128" ry="17" fill="#0F172A" stroke="#1E293B" />

              {/* 工件主体：法兰支架 */}
              <g transform="translate(210 168)">
                <rect x="-96" y="-72" width="192" height="144" rx="14" fill="url(#metal)" stroke="#94A3B8" strokeOpacity="0.35" />
                <rect x="-78" y="-54" width="156" height="108" rx="8" fill="#0F172A" fillOpacity="0.55" stroke="#64748B" strokeOpacity="0.35" />
                <circle cx="0" cy="0" r="40" fill="url(#metal2)" stroke="#CBD5E1" strokeOpacity="0.4" />
                <circle cx="0" cy="0" r="24" fill="#0B1220" stroke="#64748B" strokeOpacity="0.6" />
                <circle cx="0" cy="0" r="9" fill="#1E293B" stroke="#94A3B8" strokeOpacity="0.5" />
                {[-1, 1].map((sx) =>
                  [-1, 1].map((sy) => (
                    <circle key={`${sx}${sy}`} cx={sx * 62} cy={sy * 46} r="7" fill="#0B1220" stroke="#94A3B8" strokeOpacity="0.45" />
                  )),
                )}
                {/* 高光 */}
                <path d="M -96 -60 L 96 -72 L 96 -64 L -96 -52 Z" fill="#E2E8F0" opacity="0.10" />
                {isDefect && (
                  <>
                    <path d="M 24 -34 L 58 -10 L 44 18" stroke="#F43F5E" strokeWidth="2.4" fill="none" strokeLinecap="round" filter="url(#soft)" opacity="0.9" />
                    <path d="M 24 -34 L 58 -10 L 44 18" stroke="#FB7185" strokeWidth="1.1" fill="none" strokeLinecap="round" />
                  </>
                )}
              </g>

              {/* 测量十字线 */}
              <g stroke="#06B6D4" strokeOpacity="0.22">
                <line x1="210" y1="18" x2="210" y2="78" strokeDasharray="3 5" />
                <line x1="210" y1="238" x2="210" y2="300" strokeDasharray="3 5" />
                <line x1="42" y1="168" x2="96" y2="168" strokeDasharray="3 5" />
                <line x1="324" y1="168" x2="378" y2="168" strokeDasharray="3 5" />
              </g>
            </svg>

            {/* 激光扫描线 */}
            <div className="pointer-events-none absolute inset-x-0 top-0 z-10 h-full overflow-hidden">
              <div
                className={`h-[2px] w-full ${isDefect ? 'scan-line-rose' : 'scan-line'} animate-scan-y`}
                style={{ animationDuration: isDefect ? '2.1s' : '3.2s' }}
              />
            </div>

            {/* 缺陷 Bounding Box */}
            <AnimatePresence>
              {isDefect && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.85 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.9 }}
                  transition={{ duration: 0.35, ease: 'easeOut' }}
                  className="absolute z-20"
                  style={{ left: '55%', top: '34%', width: '20%', height: '22%' }}
                >
                  <div className="absolute inset-0 border-[1.5px] border-roseAlert/90 shadow-[0_0_18px_rgba(244,63,94,0.45)]" />
                  {['-top-px -left-px', '-top-px -right-px', '-bottom-px -left-px', '-bottom-px -right-px'].map((pos) => (
                    <span key={pos} className={`absolute h-1.5 w-1.5 bg-roseAlert ${pos}`} />
                  ))}
                  <div className="absolute -top-6 left-0 whitespace-nowrap rounded-sm bg-roseAlert px-1.5 py-0.5 text-[9.5px] font-semibold tracking-wide text-white mono">
                    DEFECT · 划痕 0.87
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* PASS 徽标 */}
            <AnimatePresence>
              {!isDefect && (
                <motion.div
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  className="absolute bottom-3 left-3 z-20 flex items-center gap-1.5 rounded-md border border-emeraldGlow/35 bg-emeraldGlow/10 px-2 py-1 text-[10.5px] text-emerald-300"
                >
                  <ShieldCheck size={12} /> PASS · score 0.996
                </motion.div>
              )}
            </AnimatePresence>

            {/* 底部读数 */}
            <div className="absolute bottom-3 right-3 z-20 space-y-1 text-right text-[9.5px] leading-tight text-slate-500 mono">
              <div>EXPOSURE 8.2 ms</div>
              <div>TRACK Q {isDefect ? '0.282' : '0.967'}</div>
              <div>JITTER {isDefect ? '0.004' : '0.004'} µm</div>
            </div>
          </div>

          {/* 数据总线 */}
          <div className="mt-2.5 flex items-center gap-3 rounded-lg border border-white/[0.06] bg-black/25 px-3 py-2">
            <Zap size={13} className="shrink-0 text-cyanGlow" />
            <div className="relative h-[2px] flex-1 overflow-hidden rounded bg-white/[0.06]">
              <div className="absolute inset-y-0 left-0 w-1/3 animate-[flowDash_1.6s_linear_infinite] bg-gradient-to-r from-transparent via-cyanGlow to-transparent" />
            </div>
            <span className="shrink-0 text-[9.5px] tracking-wider text-slate-500 mono">EtherCAT · 1Gbps · 12ms</span>
          </div>

          {/* 机械臂状态 */}
          <div className="mt-2.5 rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Cpu size={13} className="text-slate-400" />
                <span className="text-[11.5px] font-medium text-slate-300">HR-14 双臂执行单元</span>
              </div>
              <span
                className="rounded-full border px-2 py-0.5 text-[10px] font-semibold tracking-wide mono"
                style={{ color: accent, borderColor: `${accent}55`, background: `${accent}14` }}
              >
                {armLabel}
              </span>
            </div>
            <div className="mt-2 flex items-center gap-2">
              {['J0', 'J1', 'J2', 'J3', 'J4', 'J5', 'J6'].map((j, i) => (
                <div key={j} className="flex-1">
                  <div className="h-1 overflow-hidden rounded-full bg-white/[0.06]">
                    <motion.div
                      className="h-full rounded-full"
                      style={{ background: i < 4 ? '#06B6D4' : accent }}
                      initial={{ width: '12%' }}
                      animate={{ width: phase === 'idle' ? '12%' : `${28 + ((i * 37) % 68)}%` }}
                      transition={{ duration: 0.6, delay: i * 0.05 }}
                    />
                  </div>
                  <div className="mt-1 text-center text-[8px] text-slate-600 mono">{j}</div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Agent 思维链 */}
        <div className="flex min-h-[420px] flex-col p-3.5">
          <div className="flex items-center justify-between border-b border-white/[0.06] pb-2.5">
            <div className="flex items-center gap-2">
              <Bot size={14} className="text-cyanGlow" />
              <span className="text-[12px] font-semibold tracking-wide text-slate-200">AGENT CHAIN · 思维链</span>
            </div>
            <div className="flex items-center gap-1.5 text-[10px] text-slate-500">
              <Gauge size={11} />
              <span className="mono">{isDefect ? '96ms' : '138ms'}</span>
            </div>
          </div>

          <div ref={logRef} className="mt-3 flex-1 space-y-2 overflow-y-auto pr-1" style={{ maxHeight: 360 }}>
            <AnimatePresence initial={false}>
              {logs.map((log) => (
                <motion.div
                  key={`${mode}-${log.id}`}
                  initial={{ opacity: 0, x: 14 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.28 }}
                  className="rounded-lg border border-white/[0.05] bg-black/25 px-2.5 py-2"
                >
                  <div className="flex items-center gap-2">
                    <span className={`rounded border px-1.5 py-[1px] text-[8.5px] font-semibold tracking-wider ${TAG_STYLE[log.tag].className}`}>
                      {TAG_STYLE[log.tag].label}
                    </span>
                    <span className="ml-auto text-[9px] text-slate-600 mono">+{log.ms}ms</span>
                  </div>
                  <p className="mt-1.5 text-[11.5px] leading-relaxed text-slate-300">{log.text}</p>
                </motion.div>
              ))}
            </AnimatePresence>
            {logs.length < SCRIPTS[mode].length && (
              <div className="flex items-center gap-2 px-1 py-1.5 text-[10.5px] text-slate-600">
                <span className="flex gap-1">
                  {[0, 1, 2].map((i) => (
                    <span
                      key={i}
                      className="h-1 w-1 rounded-full bg-cyanGlow animate-pulse-soft"
                      style={{ animationDelay: `${i * 0.2}s` }}
                    />
                  ))}
                </span>
                推理中
              </div>
            )}
          </div>

          <div className="mt-3 grid grid-cols-3 gap-2 border-t border-white/[0.06] pt-3">
            {[
              { k: '判定', v: isDefect ? 'REJECT' : 'PASS', c: isDefect ? 'text-rose-300' : 'text-emerald-300' },
              { k: '置信度', v: isDefect ? '0.994' : '0.996', c: 'text-slate-200' },
              { k: '耗时', v: isDefect ? '96ms' : '138ms', c: 'text-cyan-300' },
            ].map((s) => (
              <div key={s.k} className="rounded-lg border border-white/[0.05] bg-white/[0.02] px-2 py-1.5 text-center">
                <div className="text-[9px] tracking-wider text-slate-600">{s.k}</div>
                <div className={`mt-0.5 text-[13px] font-semibold tnum ${s.c}`}>{s.v}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
