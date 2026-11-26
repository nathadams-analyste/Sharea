import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Copy } from 'lucide-react';

interface CopyAnimatedButtonProps {
  copied: boolean;
  onClick: () => void;
  label: string;
  copiedLabel?: string;
  ariaLabel?: string;
  variant?: 'primary' | 'ghost';
  className?: string;
}

export const CopyAnimatedButton: React.FC<CopyAnimatedButtonProps> = ({
  copied,
  onClick,
  label,
  copiedLabel = 'Copié !',
  ariaLabel,
  variant = 'ghost',
  className = '',
}) => {
  const baseClass =
    variant === 'primary'
      ? 'bg-emerald-600 text-white shadow-sm shadow-emerald-600/20 hover:bg-emerald-500 dark:bg-emerald-500 dark:text-zinc-950 dark:shadow-emerald-500/20 dark:hover:bg-emerald-400 font-semibold'
      : 'border border-slate-200 bg-slate-100 text-slate-800 hover:border-emerald-500/50 hover:bg-slate-200/70 dark:border-white/10 dark:bg-white/[0.04] dark:text-zinc-200 dark:hover:border-emerald-500/40 dark:hover:bg-white/[0.10] dark:hover:text-white font-medium';

  return (
    <motion.button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel || label}
      whileTap={{ scale: 0.95 }}
      className={`inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl px-3.5 text-xs transition-colors whitespace-nowrap ${baseClass} ${className}`}
    >
      <AnimatePresence mode="wait" initial={false}>
        {copied ? (
          <motion.span
            key="copied"
            initial={{ scale: 0.7, opacity: 0 }}
            animate={{ scale: [0.75, 1.18, 1], opacity: 1 }}
            exit={{ scale: 0.8, opacity: 0 }}
            transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
            className="inline-flex items-center gap-1.5"
          >
            <Check
              className={`h-4 w-4 ${
                variant === 'primary'
                  ? 'text-white dark:text-zinc-950'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
              aria-hidden="true"
            />
            <span>{copiedLabel}</span>
          </motion.span>
        ) : (
          <motion.span
            key="copy"
            initial={{ scale: 0.85, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.85, opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="inline-flex items-center gap-1.5"
          >
            <Copy className="h-4 w-4" aria-hidden="true" />
            <span>{label}</span>
          </motion.span>
        )}
      </AnimatePresence>
    </motion.button>
  );
};
