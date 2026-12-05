import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Globe, Layers, Mail, Sparkles, X } from 'lucide-react';
import { LogoIcon } from './Logo';
import { CopyAnimatedButton } from './CopyAnimatedButton';

interface AboutContactModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const SERVICES = [
  {
    icon: Globe,
    title: 'Applications Web & PWA',
    description: 'Interfaces mobiles et desktop ultra-rapides, installables et fonctionnant hors ligne.',
  },
  {
    icon: Layers,
    title: 'Solutions SaaS & Outils Métier',
    description: 'Architectures client-side sécurisées, transferts temps réel et outils sur-mesure.',
  },
  {
    icon: Sparkles,
    title: 'Automatisation & Expérience UI/UX',
    description: 'Workflows intelligents, automatisation IA et interfaces soignées clair/sombre.',
  },
] as const;

const CONTACT_EMAIL = 'raphaelbusinesspro@outlook.com';
const MAILTO_HREF = `mailto:${CONTACT_EMAIL}?subject=Contact%20depuis%20Sharea`;

export const AboutContactModal: React.FC<AboutContactModalProps> = ({ isOpen, onClose }) => {
  const [copiedEmail, setCopiedEmail] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const handleCopyEmail = async () => {
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(CONTACT_EMAIL);
        copied = true;
      }
    } catch {
      copied = false;
    }

    if (!copied) {
      const textarea = document.createElement('textarea');
      textarea.value = CONTACT_EMAIL;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.top = '0';
      textarea.style.left = '-9999px';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      try {
        copied = document.execCommand('copy');
      } catch {
        copied = false;
      } finally {
        document.body.removeChild(textarea);
      }
    }

    if (copied) {
      setCopiedEmail(true);
      window.setTimeout(() => setCopiedEmail(false), 2000);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 backdrop-blur-sm dark:bg-black/80 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="about-contact-title"
        >
          <motion.div
            initial={{ opacity: 0, y: 16, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.98 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-slate-300 bg-white p-5 shadow-2xl dark:border-white/10 dark:bg-zinc-900/95 dark:backdrop-blur-xl sm:rounded-3xl sm:p-6"
          >
            <div
              className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-300 dark:bg-zinc-700 sm:hidden"
              aria-hidden="true"
            />

            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-600/35 bg-emerald-600/12 dark:border-emerald-500/25 dark:bg-emerald-500/10">
                  <LogoIcon className="h-6 w-6" />
                </span>
                <div>
                  <div className="flex items-center gap-2">
                    <h2
                      id="about-contact-title"
                      className="text-base font-bold text-slate-900 dark:text-white"
                    >
                      Raphael Business Pro
                    </h2>
                    <span className="rounded-full border border-emerald-600/40 bg-emerald-600/12 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">
                      Studio
                    </span>
                  </div>
                  <p className="text-xs text-slate-700 dark:text-zinc-400">
                    Créateur de Sharea
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Fermer la fenêtre À propos"
                className="flex min-h-[44px] min-w-[44px] -mr-2 items-center justify-center rounded-xl text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-zinc-400 dark:hover:bg-white/[0.06] dark:hover:text-white"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <p className="mt-4 text-xs leading-relaxed text-slate-700 dark:text-zinc-300 sm:text-sm">
              Solutions digitales sur-mesure, développement d&apos;applications et automatisation IA.
            </p>

            <div className="mt-4 space-y-2.5">
              {SERVICES.map((service) => {
                const Icon = service.icon;
                return (
                  <div
                    key={service.title}
                    className="flex items-start gap-3 rounded-2xl border border-slate-300 bg-slate-100/80 p-3 dark:border-white/[0.08] dark:bg-[#07090B]/60"
                  >
                    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-emerald-600/35 bg-emerald-600/12 text-emerald-600 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-400">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <h3 className="text-xs font-semibold text-slate-900 dark:text-white sm:text-sm">
                        {service.title}
                      </h3>
                      <p className="mt-0.5 text-xs leading-relaxed text-slate-700 dark:text-zinc-400">
                        {service.description}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Official Email Display + Copy & Direct Mailto Actions */}
            <div className="mt-5 space-y-2.5 rounded-2xl border border-slate-300 bg-slate-100/80 p-3.5 dark:border-white/10 dark:bg-[#07090B]/70">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-medium text-slate-700 dark:text-zinc-400">
                    Contact direct
                  </div>
                  <a
                    href={MAILTO_HREF}
                    className="block truncate font-mono text-xs font-semibold text-slate-900 transition-colors hover:text-emerald-600 dark:text-white dark:hover:text-emerald-400 sm:text-sm"
                  >
                    {CONTACT_EMAIL}
                  </a>
                </div>

                <CopyAnimatedButton
                  copied={copiedEmail}
                  onClick={() => void handleCopyEmail()}
                  label="Copier l'email"
                  copiedLabel="Copié !"
                  ariaLabel="Copier l'email raphaelbusinesspro@outlook.com"
                />
              </div>

              <a
                href={MAILTO_HREF}
                className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-emerald-500 dark:bg-emerald-500 dark:text-zinc-950 dark:hover:bg-emerald-400 sm:text-sm"
              >
                <Mail className="h-4 w-4" aria-hidden="true" />
                <span>Envoyer un email</span>
              </a>
            </div>

            <p className="mt-4 text-center text-[11px] text-slate-700 dark:text-zinc-500">
              © 2026 Raphael Business Pro — Tous droits réservés.
            </p>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
