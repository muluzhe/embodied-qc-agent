import { useState } from 'react';
import { ArrowUpRight, Check, Copy, ExternalLink, GitBranch, Layers, Server, Terminal } from 'lucide-react';
import { Reveal, SectionHeading } from './Section';

const STEPS = [
  {
    n: '01',
    title: '克隆仓库',
    desc: '主仓库包含数据、本体、MCP 服务与部署脚本',
    cmd: 'git clone https://github.com/muluzhe/embodied-qc-agent.git',
  },
  {
    n: '02',
    title: '一键启动全栈',
    desc: '拉起 Nexent 全栈 + ops-platform，健康检查全部通过后即可对话演示',
    cmd: 'cd embodied-qc-agent && bash nexent-infra/scripts/start_all.sh',
  },
  {
    n: '03',
    title: '启动本展示站（可选）',
    desc: '本地预览这个静态站点；构建产物可直接部署 GitHub Pages',
    cmd: 'cd site && npm install && npm run dev',
  },
];

const ENVS = ['Nexent v2.9.0', 'Ascend NPU / CUDA / CPU', 'Python 3.11', 'Node 20+', 'Docker Compose'];

function CopyRow({ cmd }: { cmd: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* noop */
    }
  };
  return (
    <div className="mt-2.5 flex items-center gap-2 rounded-lg border border-white/[0.07] bg-black/35 px-3 py-2">
      <span className="text-cyanGlow/70 mono text-[11px]">$</span>
      <code className="flex-1 truncate text-[11.5px] text-slate-300 mono">{cmd}</code>
      <button
        onClick={copy}
        className="flex shrink-0 items-center gap-1 rounded border border-white/[0.08] px-1.5 py-0.5 text-[10px] text-slate-500 transition-colors hover:border-cyanGlow/40 hover:text-cyan-300"
      >
        {copied ? <Check size={10} className="text-emeraldGlow" /> : <Copy size={10} />}
        {copied ? '已复制' : '复制'}
      </button>
    </div>
  );
}

export default function QuickStart() {
  return (
    <section id="quickstart" className="relative z-10 mx-auto max-w-7xl scroll-mt-24 px-5 py-20 lg:px-8">
      <SectionHeading
        kicker="QUICK START"
        title={
          <>
            三步跑起<span className="text-gradient-cyan">完整演示</span>
          </>
        }
        description="从克隆到开始对话，全部脚本化；换环境时环境探测脚本会自动适配平台与部署方式。"
      />

      <div className="mt-12 grid grid-cols-1 gap-5 lg:grid-cols-[1.35fr_0.65fr]">
        <Reveal>
          <div className="rounded-xl border border-white/[0.08] bg-surface/60 p-5 sm:p-6">
            <div className="mb-4 flex items-center gap-2 border-b border-white/[0.06] pb-3">
              <Terminal size={14} className="text-cyanGlow" />
              <span className="text-[12px] font-semibold tracking-wide text-slate-200">TERMINAL · 快速开始</span>
              <span className="ml-auto flex gap-1.5">
                <span className="h-2 w-2 rounded-full bg-roseAlert/60" />
                <span className="h-2 w-2 rounded-full bg-amber-400/60" />
                <span className="h-2 w-2 rounded-full bg-emeraldGlow/60" />
              </span>
            </div>
            <div className="space-y-5">
              {STEPS.map((s) => (
                <div key={s.n} className="flex gap-3.5">
                  <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-cyanGlow/25 bg-cyanGlow/[0.07] text-[10px] font-semibold text-cyan-300 mono">
                    {s.n}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-semibold text-slate-200">{s.title}</div>
                    <div className="mt-0.5 text-[11.5px] leading-relaxed text-slate-500">{s.desc}</div>
                    <CopyRow cmd={s.cmd} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </Reveal>

        <div className="space-y-4">
          <Reveal delay={0.08}>
            <div className="rounded-xl border border-white/[0.08] bg-surface/60 p-5">
              <div className="flex items-center gap-2">
                <Layers size={14} className="text-emeraldGlow" />
                <span className="text-[12px] font-semibold text-slate-200">运行环境</span>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {ENVS.map((e) => (
                  <span
                    key={e}
                    className="rounded-md border border-white/[0.07] bg-white/[0.03] px-2 py-1 text-[10.5px] text-slate-400"
                  >
                    {e}
                  </span>
                ))}
              </div>
            </div>
          </Reveal>

          <Reveal delay={0.14}>
            <div className="rounded-xl border border-white/[0.08] bg-surface/60 p-5">
              <div className="flex items-center gap-2">
                <Server size={14} className="text-cyanGlow" />
                <span className="text-[12px] font-semibold text-slate-200">资源入口</span>
              </div>
              <div className="mt-3 space-y-1.5">
                {[
                  { label: 'GitHub 仓库', href: 'https://github.com/muluzhe/embodied-qc-agent', icon: GitBranch },
                  { label: '在线演示站（本页）', href: '#top', icon: ExternalLink },
                  { label: '离线演示回放', href: './demo.html', icon: ExternalLink },
                ].map((l) => (
                  <a
                    key={l.label}
                    href={l.href}
                    target={l.href.startsWith('http') ? '_blank' : undefined}
                    rel="noreferrer"
                    className="group flex items-center gap-2 rounded-md px-2 py-1.5 text-[11.5px] text-slate-400 transition-colors hover:bg-white/[0.04] hover:text-cyan-300"
                  >
                    <l.icon size={12} />
                    {l.label}
                    <ArrowUpRight size={11} className="ml-auto text-slate-600 transition-colors group-hover:text-cyan-400" />
                  </a>
                ))}
              </div>
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
