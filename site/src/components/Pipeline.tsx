import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { BrainCircuit, DatabaseZap, Move3d, Radar } from 'lucide-react';
import { Reveal, SectionHeading } from './Section';

interface Stage {
  key: string;
  index: string;
  title: string;
  subtitle: string;
  icon: typeof Radar;
  payload: Record<string, unknown>;
  features: { title: string; desc: string }[];
}

const STAGES: Stage[] = [
  {
    key: 'perception',
    index: '01',
    title: '多模态传感器感知',
    subtitle: 'RGB-D · 关节角 · 任务标注',
    icon: Radar,
    payload: {
      input: { camera: 'CAM-01 / RGB-D / 1080p30', joints: '14 × 240 frames @10Hz', task: 'grasp → place' },
      output: {
        tracking_quality_avg: 0.906,
        reflection_segments: [{ t: '3.0–4.7s', min_q: 0.319 }],
        critical_segments: ['抓取 8–12s', '放置 20–24s'],
        sync: '三模态同轴对齐 ✓',
      },
    },
    features: [
      { title: '原始流重算', desc: '指标从逐帧数据重算，不读缓存摘要，杜绝"记忆型"判定' },
      { title: '三模态对齐', desc: '视觉质量流、14 关节轨迹、任务分段共用同一时间轴' },
      { title: '反光/遮挡显式标记', desc: '局部异常可定位到秒级时间窗，为条款判定提供证据' },
    ],
  },
  {
    key: 'reasoning',
    index: '02',
    title: '具身大模型认知推理',
    subtitle: 'CodeAct · 条款比对 · 证据链',
    icon: BrainCircuit,
    payload: {
      input: { episode: 'EP-20261201-013', clause: '3.5 反光跟踪丢失', evidence: 'vision_analysis' },
      output: {
        verdict: '不合格',
        clauses: ['3.5', '4.3 关键段保护'],
        confidence: 0.994,
        reason: '反光段 9.0–10.5s 位于抓取关键段，整条重采',
      },
    },
    features: [
      { title: '检索-推理双驱动', desc: '知识库检索规范原文（带引用）+ 工具实测值逐条比对阈值' },
      { title: 'V1 / V2 双版本引擎', desc: '旧规则保留作对照，同一数据可复算两套判定' },
      { title: '判定可解释', desc: '每条结论 = 条款号 + 实测值 + 阈值 + 处置，可追溯到证据时间窗' },
    ],
  },
  {
    key: 'action',
    index: '03',
    title: '机械臂 / PLC 动作闭环',
    subtitle: '分拣 · 补采 · 放行',
    icon: Move3d,
    payload: {
      input: { verdict: '不合格', cell: 'CELL-03', arm: 'HR-14 dual-arm' },
      output: {
        action: 'REJECT → 补采工位',
        plc_signal: 'M100 = 1',
        cycle_ms: 138,
        recheck_record: 'RC-20261203-002',
      },
    },
    features: [
      { title: '判定→动作映射', desc: '合格放行入库、需补采局部补采、不合格整条重采' },
      { title: '关键段优先保护', desc: '关键任务段命中缺陷时升级处置，避免污染训练集' },
      { title: '执行留痕', desc: '每次动作产生运行标识，复检结果可回查、可验收' },
    ],
  },
  {
    key: 'evolution',
    index: '04',
    title: '质检知识库自进化',
    subtitle: '提案 · 评审 · 修订 · 验收',
    icon: DatabaseZap,
    payload: {
      input: { proposal: 'PROP-2026-001', evidence: ['EP-011', 'EP-012', 'EP-013'] },
      output: {
        revision: 'REV-2026-001',
        defect_types: '4 → 5',
        approval: '质检主管 · 2026-12-02',
        recheck: { 'EP-011': '需补采', 'EP-013': '不合格', 'EP-012': '待复检' },
      },
    },
    features: [
      { title: '三视角独立评审', desc: '数据质量 / 算法 / 采集生产三种视角，由确定性代码从实测数据生成' },
      { title: '人工授权生效', desc: '主管批准后才写入修订标识，绑定条款、规范版本与回执' },
      { title: '机器可校验验收', desc: '实际重判与决议预期逐条比对，未复检样本如实显示"待复检"' },
    ],
  },
];

function Line({ line }: { line: string }) {
  const m = line.match(/^(\s*)("[^"]+")(:\s*)(.*)$/);
  if (!m) return <div className="text-slate-400">{line}</div>;
  const [, indent, key, sep, value] = m;
  const isString = value.startsWith('"');
  const isNumber = /^-?\d/.test(value);
  return (
    <div>
      <span>{indent}</span>
      <span className="text-cyan-300/90">{key}</span>
      <span className="text-slate-600">{sep}</span>
      <span className={isString ? 'text-emerald-300/85' : isNumber ? 'text-amber-300/85' : 'text-slate-300'}>
        {value}
      </span>
    </div>
  );
}

export default function Pipeline() {
  const [active, setActive] = useState(0);
  const stage = STAGES[active];

  const positions = [
    { x: 146, y: 58 },
    { x: 457, y: 58 },
    { x: 768, y: 58 },
    { x: 1079, y: 58 },
  ];

  return (
    <section id="pipeline" className="relative z-10 mx-auto max-w-7xl scroll-mt-24 px-5 py-20 lg:px-8">
      <SectionHeading
        kicker="ARCHITECTURE PIPELINE"
        title={
          <>
            一条从<span className="text-gradient-cyan">感知</span>到
            <span className="text-gradient-cyan">自进化</span>的闭环流水线
          </>
        }
        description="四个阶段首尾相接：传感器取证 → 大模型认知 → 动作执行 → 知识自进化。点击任意节点查看该阶段的输入输出与核心技术。"
      />

      <div className="relative mt-14">
        {/* 连接曲线（桌面） */}
        <svg
          viewBox="0 0 1224 156"
          className="pointer-events-none absolute inset-x-0 top-0 hidden h-[156px] w-full lg:block"
          fill="none"
        >
          <defs>
            <linearGradient id="pipeGrad" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#06B6D4" stopOpacity="0.55" />
              <stop offset="100%" stopColor="#10B981" stopOpacity="0.55" />
            </linearGradient>
            <filter id="dotGlow">
              <feGaussianBlur stdDeviation="2" result="b" />
              <feMerge>
                <feMergeNode in="b" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>
          {[0, 1, 2].map((i) => {
            const a = positions[i];
            const b = positions[i + 1];
            const d = `M ${a.x + 146} ${a.y} C ${a.x + 160} ${a.y}, ${b.x - 160} ${b.y}, ${b.x - 146} ${b.y}`;
            return (
              <g key={i}>
                <path d={d} stroke="rgba(255,255,255,0.10)" strokeWidth="1.2" />
                <path d={d} stroke="url(#pipeGrad)" strokeWidth="1.2" strokeDasharray="6 8" className="animate-flow-dash" />
                {[0, 1].map((k) => (
                  <circle key={k} r={2.6} fill="#67E8F9" filter="url(#dotGlow)">
                    <animateMotion dur={`${2.4 + i * 0.25}s`} repeatCount="indefinite" begin={`${k * 1.2}s`} path={d} />
                  </circle>
                ))}
              </g>
            );
          })}
        </svg>

        {/* 节点 */}
        <div className="relative grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 lg:gap-5">
          {STAGES.map((s, i) => {
            const Icon = s.icon;
            const isActive = i === active;
            return (
              <Reveal key={s.key} delay={i * 0.08}>
                <button
                  onClick={() => setActive(i)}
                  className={`group relative w-full overflow-hidden rounded-xl border p-4 text-left transition-all duration-300 ${
                    isActive
                      ? 'border-cyanGlow/45 bg-cyanGlow/[0.06] shadow-[0_0_50px_-20px_rgba(6,182,212,0.6)]'
                      : 'border-white/[0.08] bg-surface/60 hover:border-white/20 hover:bg-white/[0.03]'
                  }`}
                >
                  <div className="flex items-start justify-between">
                    <span
                      className={`flex h-10 w-10 items-center justify-center rounded-lg border ${
                        isActive ? 'border-cyanGlow/40 bg-cyanGlow/15 text-cyan-300' : 'border-white/[0.08] bg-white/[0.03] text-slate-400'
                      }`}
                    >
                      <Icon size={18} />
                    </span>
                    <span className={`text-[10px] font-semibold tracking-[0.2em] mono ${isActive ? 'text-cyan-400/80' : 'text-slate-600'}`}>
                      {s.index}
                    </span>
                  </div>
                  <h3 className={`mt-3 text-[14.5px] font-semibold ${isActive ? 'text-white' : 'text-slate-200'}`}>{s.title}</h3>
                  <p className="mt-1 text-[11.5px] text-slate-500">{s.subtitle}</p>
                  {isActive && (
                    <motion.div
                      layoutId="pipeline-active"
                      className="absolute inset-x-0 bottom-0 h-[2px] bg-gradient-to-r from-cyanGlow to-emeraldGlow"
                    />
                  )}
                </button>
              </Reveal>
            );
          })}
        </div>
      </div>

      {/* 详情面板 */}
      <div className="relative mt-5 overflow-hidden rounded-xl border border-white/[0.08] bg-surface/55">
        <AnimatePresence mode="wait">
          <motion.div
            key={stage.key}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.28, ease: 'easeOut' }}
            className="grid grid-cols-1 gap-0 lg:grid-cols-[1.05fr_1fr]"
          >
            {/* Payload */}
            <div className="border-b border-white/[0.06] p-5 lg:border-b-0 lg:border-r">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold tracking-[0.16em] text-slate-400">I/O PAYLOAD</span>
                <span className="rounded border border-cyanGlow/25 bg-cyanGlow/[0.07] px-2 py-0.5 text-[9.5px] tracking-wider text-cyan-300 mono">
                  {stage.index} / {stage.key.toUpperCase()}
                </span>
              </div>
              <div className="mt-3 overflow-x-auto rounded-lg border border-white/[0.06] bg-[#070B12] p-4">
                <pre className="text-[11px] leading-[1.75] mono">
                  {JSON.stringify(stage.payload, null, 2)
                    .split('\n')
                    .map((line, i) => (
                      <Line key={i} line={line} />
                    ))}
                </pre>
              </div>
            </div>

            {/* Features */}
            <div className="p-5">
              <span className="text-[11px] font-semibold tracking-[0.16em] text-slate-400">CORE CAPABILITIES</span>
              <div className="mt-3 space-y-3">
                {stage.features.map((f, i) => (
                  <motion.div
                    key={f.title}
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: 0.06 + i * 0.07 }}
                    className="flex gap-3 rounded-lg border border-white/[0.05] bg-black/20 px-3.5 py-3"
                  >
                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border border-emeraldGlow/30 bg-emeraldGlow/10 text-[9.5px] font-bold text-emerald-300 mono">
                      {i + 1}
                    </span>
                    <div>
                      <div className="text-[12.5px] font-semibold text-slate-200">{f.title}</div>
                      <div className="mt-0.5 text-[11.5px] leading-relaxed text-slate-500">{f.desc}</div>
                    </div>
                  </motion.div>
                ))}
              </div>
            </div>
          </motion.div>
        </AnimatePresence>
      </div>
    </section>
  );
}
