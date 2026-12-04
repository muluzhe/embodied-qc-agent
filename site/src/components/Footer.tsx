import { Github, ScanEye } from 'lucide-react';

export default function Footer() {
  return (
    <footer className="relative z-10 border-t border-white/[0.06]">
      <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-4 px-5 py-8 sm:flex-row sm:items-center lg:px-8">
        <div className="flex items-center gap-2.5">
          <span className="flex h-7 w-7 items-center justify-center rounded-md border border-cyanGlow/30 bg-cyanGlow/10">
            <ScanEye size={14} className="text-cyanGlow" />
          </span>
          <div>
            <div className="text-[12.5px] font-semibold text-slate-300">
              embodied<span className="text-cyanGlow">-qc</span>-agent
            </div>
            <div className="text-[10px] text-slate-600">具身智能质检 Agent · 判定可追溯 · 规则可进化</div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[11px] text-slate-600">
          <span>
            Powered by <span className="text-slate-400">华为 ModelEngine Nexent</span>
          </span>
          <a
            href="https://github.com/muluzhe/embodied-qc-agent"
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-1.5 transition-colors hover:text-cyan-300"
          >
            <Github size={12} /> muluzhe/embodied-qc-agent
          </a>
          <span className="text-slate-700">© 2026</span>
        </div>
      </div>
    </footer>
  );
}
