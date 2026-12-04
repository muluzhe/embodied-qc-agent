import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Github, Menu, ScanEye, X } from 'lucide-react';

const NAV_ITEMS = [
  { label: '架构流水线', href: '#pipeline' },
  { label: '实时演示', href: '#sandbox' },
  { label: '性能看板', href: '#dashboard' },
  { label: '快速开始', href: '#quickstart' },
];

export default function Navbar() {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <header
      className={`fixed inset-x-0 top-0 z-50 transition-all duration-300 ${
        scrolled ? 'glass-strong shadow-[0_18px_40px_-30px_rgba(0,0,0,0.9)]' : 'bg-transparent'
      }`}
    >
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-5 lg:px-8">
        <a href="#top" className="group flex items-center gap-2.5">
          <span className="relative flex h-8 w-8 items-center justify-center rounded-lg border border-cyanGlow/40 bg-cyanGlow/10">
            <ScanEye className="h-4.5 w-4.5 text-cyanGlow" size={18} />
            <span className="absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full bg-emeraldGlow shadow-[0_0_8px_#10B981]" />
          </span>
          <span className="flex flex-col leading-none">
            <span className="text-[15px] font-semibold tracking-tight text-slate-100">
              embodied<span className="text-cyanGlow">-qc</span>-agent
            </span>
            <span className="mt-1 text-[10px] font-medium uppercase tracking-[0.18em] text-slate-500">
              Embodied AI · Industrial QC
            </span>
          </span>
        </a>

        <nav className="hidden items-center gap-1 md:flex">
          {NAV_ITEMS.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="rounded-md px-3.5 py-2 text-[13px] font-medium text-slate-400 transition-colors hover:bg-white/[0.04] hover:text-slate-100"
            >
              {item.label}
            </a>
          ))}
        </nav>

        <div className="flex items-center gap-3">
          <a
            href="https://github.com/muluzhe/embodied-qc-agent"
            target="_blank"
            rel="noreferrer"
            className="group hidden items-center gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-3.5 py-2 text-[13px] font-medium text-slate-200 transition-all hover:border-cyanGlow/40 hover:bg-cyanGlow/10 hover:text-white sm:flex"
          >
            <Github size={15} className="text-slate-400 transition-colors group-hover:text-cyanGlow" />
            GitHub
          </a>
          <button
            onClick={() => setOpen((v) => !v)}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 text-slate-300 md:hidden"
            aria-label="切换导航"
          >
            {open ? <X size={17} /> : <Menu size={17} />}
          </button>
        </div>
      </div>

      {open && (
        <motion.nav
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          className="border-t border-white/[0.06] bg-ink/95 px-5 pb-4 pt-2 md:hidden"
        >
          {NAV_ITEMS.map((item) => (
            <a
              key={item.href}
              href={item.href}
              onClick={() => setOpen(false)}
              className="block rounded-md px-2 py-2.5 text-sm text-slate-300 hover:bg-white/[0.04] hover:text-white"
            >
              {item.label}
            </a>
          ))}
        </motion.nav>
      )}
    </header>
  );
}
