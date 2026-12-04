import { useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, Check, Copy, Github, Sparkles, Terminal } from 'lucide-react';
import DigitalTwinSandbox from './DigitalTwinSandbox';

const CLONE_CMD = 'git clone https://github.com/muluzhe/embodied-qc-agent.git';

const HERO_STATS = [
  { value: '30', unit: '条', label: '示教 Episode 基准集' },
  { value: '9', unit: '个', label: '质检 MCP 工具' },
  { value: '7', unit: '个', label: '多厂商模型接入' },
  { value: '4→5', unit: '类', label: '缺陷本体进化' },
];

export default function Hero() {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(CLONE_CMD);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section id="top" className="relative z-10 mx-auto max-w-7xl px-5 pb-16 pt-28 lg:px-8 lg:pb-24 lg:pt-36">
      <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-[0.92fr_1.08fr] lg:gap-10">
        {/* 左栏 */}
        <div>
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5 }}
            className="inline-flex items-center gap-2 rounded-full border border-cyanGlow/25 bg-cyanGlow/[0.07] px-3 py-1.5 text-[11.5px] font-medium text-cyan-300"
          >
            <Sparkles size={12} />
            Embodied AI × Industrial QC
            <span className="ml-1 rounded bg-cyanGlow/15 px-1.5 py-0.5 text-[9.5px] tracking-wider text-cyan-200/80">
              NEXENT
            </span>
          </motion.div>

          <motion.h1
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.65, delay: 0.08 }}
            className="mt-6 text-[38px] font-semibold leading-[1.15] tracking-tight sm:text-[46px] lg:text-[52px]"
          >
            <span className="text-slate-100">具身智能质检</span>
            <br />
            <span className="text-gradient">从感知到自进化</span>
          </motion.h1>

          <motion.p
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.16 }}
            className="mt-5 max-w-xl text-[14.5px] leading-[1.9] text-slate-400"
          >
            面向人形机器人遥操作示教数据的质检与补采决策 Agent。多模态取证、条款级判定、
            主管授权下的缺陷本体进化——<span className="text-slate-200">让每一次改判都查得到证据、说得清依据</span>。
            运行与编排底座：华为 ModelEngine Nexent。
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.24 }}
            className="mt-7 flex flex-wrap items-center gap-3"
          >
            <a
              href="#sandbox"
              className="group inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-cyanGlow to-emeraldGlow px-5 py-2.5 text-[13.5px] font-semibold text-[#04121A] shadow-glowCyan transition-all hover:brightness-110"
            >
              体验数字孪生沙盒
              <ArrowRight size={15} className="transition-transform group-hover:translate-x-0.5" />
            </a>
            <a
              href="https://github.com/muluzhe/embodied-qc-agent"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 rounded-lg border border-white/12 bg-white/[0.03] px-5 py-2.5 text-[13.5px] font-medium text-slate-200 transition-all hover:border-cyanGlow/40 hover:bg-cyanGlow/[0.08]"
            >
              <Github size={15} />
              查看源码
            </a>
          </motion.div>

          {/* 克隆命令 */}
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.32 }}
            className="mt-6 flex max-w-lg items-center gap-2 rounded-lg border border-white/[0.08] bg-black/30 px-3 py-2.5"
          >
            <Terminal size={14} className="shrink-0 text-cyanGlow" />
            <code className="flex-1 truncate text-[11.5px] text-slate-400 mono">$ {CLONE_CMD}</code>
            <button
              onClick={copy}
              className="flex shrink-0 items-center gap-1 rounded border border-white/[0.08] bg-white/[0.04] px-2 py-1 text-[10.5px] text-slate-400 transition-colors hover:border-cyanGlow/40 hover:text-cyan-300"
              aria-label="复制 git clone 命令"
            >
              {copied ? <Check size={11} className="text-emeraldGlow" /> : <Copy size={11} />}
              {copied ? '已复制' : '复制'}
            </button>
          </motion.div>

          {/* 数据条 */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.8, delay: 0.45 }}
            className="mt-8 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-white/[0.07] pt-5 sm:grid-cols-4"
          >
            {HERO_STATS.map((s) => (
              <div key={s.label}>
                <div className="flex items-baseline gap-0.5">
                  <span className="text-[21px] font-semibold tracking-tight text-slate-100 tnum">{s.value}</span>
                  <span className="text-[11px] text-slate-500">{s.unit}</span>
                </div>
                <div className="mt-1 text-[11px] leading-tight text-slate-500">{s.label}</div>
              </div>
            ))}
          </motion.div>
        </div>

        {/* 右栏：数字孪生沙盒 */}
        <motion.div
          id="sandbox"
          initial={{ opacity: 0, y: 26, scale: 0.985 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.75, delay: 0.18, ease: [0.22, 1, 0.36, 1] }}
          className="relative scroll-mt-24"
        >
          <div className="pointer-events-none absolute -inset-8 -z-10 rounded-[32px] bg-[radial-gradient(ellipse_at_center,rgba(6,182,212,0.14),transparent_65%)]" />
          <DigitalTwinSandbox />
          <p className="mt-2.5 text-center text-[10.5px] text-slate-600">
            交互演示 · 点击右上角「注入瑕疵件」查看整条 Agent 链路的判定变化
          </p>
        </motion.div>
      </div>
    </section>
  );
}
