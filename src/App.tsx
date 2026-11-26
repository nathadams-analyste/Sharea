import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { HelpCircle, Moon, Sun } from 'lucide-react';
import { SendPanel } from './components/SendPanel';
import { ReceivePanel } from './components/ReceivePanel';
import { TransferLottieBanner } from './components/TransferLottieBanner';
import { HowItWorksModal } from './components/HowItWorksModal';
import { AboutContactModal } from './components/AboutContactModal';
import { RawDropLogo } from './components/Logo';
import { OfflineBanner, PWAInstallControl } from './components/PWAInstallControl';
import { useTheme } from './hooks/useTheme';
import { extractKeyFromHash } from './utils/crypto';
import { CloudLinkParams, parseCloudShareParams } from './utils/cloudClient';
import { extractCodeFromInput } from './utils/transferRules';

type AppTab = 'send' | 'receive';

interface InitialUrlParams {
  tab: AppTab;
  peerCode: string | null;
  cloudLink: CloudLinkParams | null;
  encryptionKey: string | null;
}

function parseInitialUrl(): InitialUrlParams {
  if (typeof window === 'undefined') {
    return { tab: 'send', peerCode: null, cloudLink: null, encryptionKey: null };
  }
  const params = new URLSearchParams(window.location.search);
  const rawId = params.get('id');
  const encryptionKey = extractKeyFromHash(window.location.hash);

  if (rawId && rawId.trim().length > 0) {
    return {
      tab: 'receive',
      peerCode: extractCodeFromInput(rawId),
      cloudLink: null,
      encryptionKey,
    };
  }

  const cloudLink = parseCloudShareParams(window.location.search, window.location.hash);
  if (cloudLink) {
    return {
      tab: 'receive',
      peerCode: null,
      cloudLink,
      encryptionKey: cloudLink.encryptionKey ?? encryptionKey,
    };
  }

  return { tab: 'send', peerCode: null, cloudLink: null, encryptionKey };
}

export default function App() {
  const [initialUrl] = useState<InitialUrlParams>(() => parseInitialUrl());
  const [activeTab, setActiveTab] = useState<AppTab>(initialUrl.tab);
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const [isAboutOpen, setIsAboutOpen] = useState(false);
  const { theme, toggleTheme } = useTheme();

  useEffect(() => {
    const onPopState = () => {
      const parsed = parseInitialUrl();
      setActiveTab(parsed.tab);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  return (
    <div className="relative min-h-screen overflow-x-hidden bg-slate-50 text-slate-900 transition-colors duration-200 dark:bg-[#07090B] dark:text-zinc-100 pb-16">
      {/* Subtle top emerald ambient glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 h-[420px] bg-[radial-gradient(ellipse_75%_55%_at_50%_0%,rgba(16,185,129,0.06),transparent)] dark:bg-[radial-gradient(ellipse_75%_55%_at_50%_0%,rgba(16,185,129,0.08),transparent)]"
      />

      {/* Minimalist Top Bar: Logo + Tabs + Theme Switch + Fonctionnement */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/85 backdrop-blur-xl transition-colors duration-200 dark:border-white/[0.06] dark:bg-[#07090B]/80">
        <div className="mx-auto flex h-14 max-w-xl items-center justify-between gap-2 px-3 sm:h-16 sm:gap-3 sm:px-4">
          <a
            href="/"
            aria-label="RawDrop"
            className="inline-flex items-center whitespace-nowrap shrink-0"
          >
            <RawDropLogo />
          </a>

          <div className="flex items-center gap-1.5 shrink-0 sm:gap-2">
            {/* Segmented Pill Tabs */}
            <div
              role="tablist"
              aria-label="Choisir entre envoyer ou recevoir"
              className="relative inline-grid grid-cols-2 rounded-full border border-slate-200 bg-slate-100 p-0.5 dark:border-white/10 dark:bg-zinc-900/80 dark:backdrop-blur-xl sm:p-1"
            >
              {(['send', 'receive'] as const).map((tabKey) => {
                const isSelected = activeTab === tabKey;
                const label = tabKey === 'send' ? 'Envoyer' : 'Recevoir';
                return (
                  <button
                    key={tabKey}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => setActiveTab(tabKey)}
                    className={`relative z-10 min-h-[34px] rounded-full px-3 text-xs font-semibold transition-colors duration-150 whitespace-nowrap shrink-0 sm:min-h-[36px] sm:px-3.5 ${
                      isSelected
                        ? 'text-white dark:text-zinc-950'
                        : 'text-slate-600 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                    }`}
                  >
                    {isSelected && (
                      <motion.span
                        layoutId="rawdrop-active-tab"
                        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                        className="absolute inset-0 -z-10 rounded-full bg-emerald-600 shadow-sm shadow-emerald-600/25 dark:bg-emerald-500 dark:shadow-[0_0_18px_rgba(16,185,129,0.45)]"
                      />
                    )}
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>

            {/* Light / Dark Theme Switch */}
            <motion.button
              type="button"
              onClick={toggleTheme}
              whileTap={{ scale: 0.92 }}
              aria-label={
                theme === 'dark' ? 'Passer au thème clair' : 'Passer au thème sombre'
              }
              title={theme === 'dark' ? 'Thème clair' : 'Thème sombre'}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 shadow-sm transition-colors hover:border-emerald-500/50 hover:text-emerald-600 dark:border-white/10 dark:bg-zinc-900/80 dark:text-zinc-300 dark:hover:border-emerald-500/40 dark:hover:text-emerald-400"
            >
              <AnimatePresence mode="wait" initial={false}>
                {theme === 'dark' ? (
                  <motion.span
                    key="icon-sun"
                    initial={{ rotate: -45, opacity: 0, scale: 0.8 }}
                    animate={{ rotate: 0, opacity: 1, scale: 1 }}
                    exit={{ rotate: 45, opacity: 0, scale: 0.8 }}
                    transition={{ duration: 0.16 }}
                    className="flex items-center justify-center"
                  >
                    <Sun className="h-4 w-4" aria-hidden="true" />
                  </motion.span>
                ) : (
                  <motion.span
                    key="icon-moon"
                    initial={{ rotate: 45, opacity: 0, scale: 0.8 }}
                    animate={{ rotate: 0, opacity: 1, scale: 1 }}
                    exit={{ rotate: -45, opacity: 0, scale: 0.8 }}
                    transition={{ duration: 0.16 }}
                    className="flex items-center justify-center"
                  >
                    <Moon className="h-4 w-4" aria-hidden="true" />
                  </motion.span>
                )}
              </AnimatePresence>
            </motion.button>

            {/* Fonctionnement Modal Button */}
            <motion.button
              type="button"
              onClick={() => setIsHelpOpen(true)}
              whileTap={{ scale: 0.96 }}
              aria-label="Fonctionnement"
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 shadow-sm transition-colors hover:border-emerald-500/50 hover:text-emerald-700 dark:border-white/10 dark:bg-zinc-900/80 dark:text-zinc-300 dark:hover:border-emerald-500/40 dark:hover:text-emerald-300 whitespace-nowrap sm:px-3"
            >
              <HelpCircle className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              <span className="hidden sm:inline">Fonctionnement</span>
            </motion.button>

            <PWAInstallControl />
          </div>
        </div>
      </header>

      {/* Focused Centered Container */}
      <main className="relative z-10 mx-auto max-w-xl px-4 pt-5 sm:pt-7">
        {/* Clean Minimal Micro-Badge, Compact Heading & Lottie Vector Flow Banner */}
        <div className="mb-5 text-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-600/25 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-700 dark:border-emerald-500/25 dark:text-emerald-300">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 dark:bg-emerald-400" aria-hidden="true" />
            <span>0 % compression • Qualité originale</span>
          </div>

          <h1 className="mt-2.5 text-2xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-[28px] [text-wrap:balance]">
            {activeTab === 'send'
              ? 'Partage direct sans perte'
              : 'Réception binaire directe'}
          </h1>

          <TransferLottieBanner />
        </div>

        <AnimatePresence mode="wait">
          {activeTab === 'send' ? (
            <motion.div
              key="tab-send"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            >
              <SendPanel />
            </motion.div>
          ) : (
            <motion.div
              key="tab-receive"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            >
              <ReceivePanel
                initialCode={initialUrl.peerCode}
                initialCloudLink={initialUrl.cloudLink}
                initialEncryptionKey={initialUrl.encryptionKey}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      <footer className="relative z-10 mx-auto mt-10 max-w-xl px-4 text-center">
        <p className="text-xs text-slate-400 dark:text-zinc-500">
          RawDrop • Une solution développée par{' '}
          <button
            type="button"
            onClick={() => setIsAboutOpen(true)}
            className="inline-flex items-center gap-1.5 font-medium text-slate-600 transition-colors hover:text-emerald-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-500 dark:text-zinc-300 dark:hover:text-emerald-400"
          >
            <span>Raphael Business Pro</span>
            <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
              À propos
            </span>
          </button>
        </p>
      </footer>

      <HowItWorksModal isOpen={isHelpOpen} onClose={() => setIsHelpOpen(false)} />
      <AboutContactModal isOpen={isAboutOpen} onClose={() => setIsAboutOpen(false)} />
      <OfflineBanner />
    </div>
  );
}
