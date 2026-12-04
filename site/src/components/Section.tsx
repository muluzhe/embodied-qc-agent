import { motion } from 'framer-motion';
import type { ReactNode } from 'react';

export function SectionHeading({
  kicker,
  title,
  description,
  align = 'center',
}: {
  kicker: string;
  title: ReactNode;
  description?: string;
  align?: 'center' | 'left';
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-80px' }}
      transition={{ duration: 0.55, ease: 'easeOut' }}
      className={align === 'center' ? 'mx-auto max-w-2xl text-center' : 'max-w-2xl'}
    >
      <div
        className={`inline-flex items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.03] px-3 py-1 text-[11px] font-medium tracking-[0.16em] text-slate-400 ${
          align === 'center' ? '' : ''
        }`}
      >
        <span className="h-1 w-1 rounded-full bg-cyanGlow shadow-[0_0_8px_#06B6D4]" />
        {kicker}
      </div>
      <h2 className="mt-4 text-3xl font-semibold tracking-tight text-slate-100 sm:text-[34px]">{title}</h2>
      {description && (
        <p className="mt-3 text-[14px] leading-relaxed text-slate-400 sm:text-[15px]">{description}</p>
      )}
    </motion.div>
  );
}

export function Reveal({
  children,
  delay = 0,
  className = '',
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 22 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-60px' }}
      transition={{ duration: 0.6, delay, ease: [0.22, 1, 0.36, 1] }}
      className={className}
    >
      {children}
    </motion.div>
  );
}
