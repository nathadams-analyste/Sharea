import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowDownLeft, ArrowUpRight, Clock, Cloud, HelpCircle, Moon, Sun, Trash2, Wifi } from 'lucide-react';
import { SendPanel } from './components/SendPanel';
import { ReceivePanel } from './components/ReceivePanel';
import { ConvertPanel } from './components/ConvertPanel';
import { TransferLottieBanner } from './components/TransferLottieBanner';
import { HowItWorksModal } from './components/HowItWorksModal';
import { AboutContactModal } from './components/AboutContactModal';
import { ShareaLogo } from './components/Logo';
import { OfflineBanner, PWAInstallControl } from './components/PWAInstallControl';
import { TransferHistoryChart } from './components/TransferHistoryChart';
import { useTheme } from './hooks/useTheme';
import { extractKeyFromHash } from './utils/crypto';
import { CloudLinkParams, parseCloudShareParams } from './utils/cloudClient';
import {
  TRANSFER_HISTORY_EVENT,
  TRANSFER_HISTORY_STORAGE_KEY,
  TransferHistoryEntry,
  clearTransferHistory,
  formatHistoryFileSummary,
  formatTransferHistoryDate,
  readTransferHistory,
} from './utils/transferHistory';
import { consumePendingShareTarget, hasSharedQueryParam } from './utils/shareTarget';
import { extractCodeFromInput, formatBytes } from './utils/transferRules';

type AppTab = 'send' | 'receive' | 'convert';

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
  const [convertedTransferPayload, setConvertedTransferPayload] = useState<{
    file: File;
    token: number;
  } | null>(null);
  const [sharedTransferPayload, setSharedTransferPayload] = useState<{
    files: File[];
    text: string;
    token: number;
  } | null>(null);
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const [isAboutOpen, setIsAboutOpen] = useState(false);
  const [isP2pReceiveConnected, setIsP2pReceiveConnected] = useState(false);
  const [transferHistory, setTransferHistory] = useState<TransferHistoryEntry[]>(() =>
    readTransferHistory()
  );
  const { theme, toggleTheme } = useTheme();

  const hideDecorativeHeroBanner = activeTab === 'receive' && isP2pReceiveConnected;

  useEffect(() => {
    if (activeTab !== 'receive') {
      setIsP2pReceiveConnected(false);
    }
  }, [activeTab]);

  const handleSendConvertedFile = (file: File) => {
    setConvertedTransferPayload({ file, token: Date.now() });
    setActiveTab('send');
  };

  useEffect(() => {
    const onPopState = () => {
      const parsed = parseInitialUrl();
      setActiveTab(parsed.tab);
    };
    const syncHistory = () => {
      setTransferHistory(readTransferHistory());
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === TRANSFER_HISTORY_STORAGE_KEY) {
        syncHistory();
      }
    };
    window.addEventListener('popstate', onPopState);
    window.addEventListener(TRANSFER_HISTORY_EVENT, syncHistory);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener(TRANSFER_HISTORY_EVENT, syncHistory);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const hadSharedParam = hasSharedQueryParam(window.location.search);

    const recoverSharedPayload = async () => {
      const payload = await consumePendingShareTarget();
      if (cancelled) return;

      if (payload && (payload.files.length > 0 || payload.text.length > 0)) {
        setSharedTransferPayload({
          files: payload.files,
          text: payload.text,
          token: Date.now(),
        });
        setActiveTab('send');
      }

      if (hadSharedParam) {
        window.history.replaceState({}, '', '/');
      }
    };

    void recoverSharedPayload();

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="relative min-h-screen overflow-x-hidden bg-slate-100 text-slate-900 transition-colors duration-200 dark:bg-[#07090B] dark:text-zinc-100 pb-16">
      {/* Subtle top emerald ambient glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 h-[420px] bg-[radial-gradient(ellipse_75%_55%_at_50%_0%,rgba(5,150,105,0.08),transparent)] dark:bg-[radial-gradient(ellipse_75%_55%_at_50%_0%,rgba(16,185,129,0.08),transparent)]"
      />

      {/* Minimalist Top Bar: Logo + Tabs + Install + Theme Switch + Fonctionnement */}
      <header className="sticky top-0 z-30 border-b border-slate-300 bg-white/95 shadow-xs backdrop-blur-xl transition-colors duration-200 dark:border-white/[0.06] dark:bg-[#07090B]/80 dark:shadow-none">
        <div className="mx-auto flex h-14 max-w-3xl items-center justify-between gap-2 px-3 sm:h-16 sm:gap-3 sm:px-4">
          <a
            href="/"
            aria-label="Sharea"
            className="inline-flex items-center whitespace-nowrap shrink-0"
          >
            <ShareaLogo />
          </a>

          <div className="flex items-center gap-1.5 shrink-0 sm:gap-2">
            {/* Desktop / Tablet Segmented Pill Tabs */}
            <div
              role="tablist"
              aria-label="Choisir entre envoyer, recevoir ou convertir"
              className="relative hidden sm:inline-grid grid-cols-3 rounded-full border border-slate-300 bg-slate-200/80 p-1 dark:border-white/10 dark:bg-zinc-900/80 dark:backdrop-blur-xl"
            >
              {(
                [
                  { key: 'send', label: 'Envoyer' },
                  { key: 'receive', label: 'Recevoir' },
                  { key: 'convert', label: 'Convertir' },
                ] as const
              ).map(({ key: tabKey, label }) => {
                const isSelected = activeTab === tabKey;
                return (
                  <button
                    key={tabKey}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => setActiveTab(tabKey)}
                    className={`relative z-10 min-h-[36px] rounded-full px-3 text-xs font-semibold transition-colors duration-150 whitespace-nowrap shrink-0 md:px-3.5 ${
                      isSelected
                        ? 'text-white dark:text-zinc-950'
                        : 'text-slate-700 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                    }`}
                  >
                    {isSelected && (
                      <motion.span
                        layoutId="sharea-active-tab-desktop"
                        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                        className="absolute inset-0 -z-10 rounded-full bg-emerald-600 shadow-sm shadow-emerald-600/25 dark:bg-emerald-500 dark:shadow-[0_0_18px_rgba(16,185,129,0.45)]"
                      />
                    )}
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>

            <PWAInstallControl />

            {/* Light / Dark Theme Switch */}
            <motion.button
              type="button"
              onClick={toggleTheme}
              whileTap={{ scale: 0.92 }}
              aria-label={
                theme === 'dark' ? 'Passer au thème clair' : 'Passer au thème sombre'
              }
              title={theme === 'dark' ? 'Thème clair' : 'Thème sombre'}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-slate-300 bg-white text-slate-800 shadow-sm transition-colors hover:border-emerald-600 hover:text-emerald-600 dark:border-white/10 dark:bg-zinc-900/80 dark:text-zinc-300 dark:hover:border-emerald-500/40 dark:hover:text-emerald-400"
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
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-800 shadow-sm transition-colors hover:border-emerald-600 hover:text-emerald-600 dark:border-white/10 dark:bg-zinc-900/80 dark:text-zinc-300 dark:hover:border-emerald-500/40 dark:hover:text-emerald-300 whitespace-nowrap md:px-3"
            >
              <HelpCircle className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              <span className="hidden md:inline">Fonctionnement</span>
            </motion.button>
          </div>
        </div>

        {/* Mobile Segmented Pill Tabs */}
        <div className="mx-auto max-w-3xl px-3 pb-2.5 sm:hidden">
          <div
            role="tablist"
            aria-label="Choisir entre envoyer, recevoir ou convertir"
            className="relative grid w-full grid-cols-3 rounded-full border border-slate-300 bg-slate-200/80 p-0.5 dark:border-white/10 dark:bg-zinc-900/80 dark:backdrop-blur-xl"
          >
            {(
              [
                { key: 'send', label: 'Envoyer' },
                { key: 'receive', label: 'Recevoir' },
                { key: 'convert', label: 'Convertir' },
              ] as const
            ).map(({ key: tabKey, label }) => {
              const isSelected = activeTab === tabKey;
              return (
                <button
                  key={tabKey}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => setActiveTab(tabKey)}
                  className={`relative z-10 min-h-[36px] rounded-full px-2 text-xs font-semibold transition-colors duration-150 whitespace-nowrap ${
                    isSelected
                      ? 'text-white dark:text-zinc-950'
                      : 'text-slate-700 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                  }`}
                >
                  {isSelected && (
                    <motion.span
                      layoutId="sharea-active-tab-mobile"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      className="absolute inset-0 -z-10 rounded-full bg-emerald-600 shadow-sm shadow-emerald-600/25 dark:bg-emerald-500 dark:shadow-[0_0_18px_rgba(16,185,129,0.45)]"
                    />
                  )}
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* Focused Centered Container */}
      <main className={`relative z-10 mx-auto max-w-xl px-4 ${hideDecorativeHeroBanner ? 'pt-3 sm:pt-5' : 'pt-5 sm:pt-7'}`}>
        {/* Clean Minimal Micro-Badge, Compact Heading & Lottie Vector Flow Banner */}
        <div className={hideDecorativeHeroBanner ? 'mb-3 text-center' : 'mb-5 text-center'}>
          {!hideDecorativeHeroBanner && (
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-600/45 bg-emerald-600/12 px-3 py-1 text-xs font-semibold text-emerald-700 dark:border-emerald-500/25 dark:bg-emerald-500/10 dark:font-medium dark:text-emerald-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400" aria-hidden="true" />
              <span>0 % compression • Qualité originale</span>
            </div>
          )}

          <h1
            className={`${hideDecorativeHeroBanner ? 'text-xl sm:text-2xl' : 'mt-2.5 text-2xl sm:text-[28px]'} font-bold tracking-tight text-slate-900 dark:text-white [text-wrap:balance]`}
          >
            {activeTab === 'send'
              ? 'Partage direct sans perte'
              : activeTab === 'receive'
                ? 'Réception binaire directe'
                : 'Convertisseur 100 % sans perte'}
          </h1>

          {!hideDecorativeHeroBanner && <TransferLottieBanner />}
        </div>

        {activeTab === 'send' ? (
          <motion.div
            key="tab-send"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
          >
            <SendPanel
              incomingConvertedFile={convertedTransferPayload}
              incomingSharePayload={sharedTransferPayload}
            />
          </motion.div>
        ) : activeTab === 'receive' ? (
          <motion.div
            key="tab-receive"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
          >
            <ReceivePanel
              initialCode={initialUrl.peerCode}
              initialCloudLink={initialUrl.cloudLink}
              initialEncryptionKey={initialUrl.encryptionKey}
              onP2pSessionConnectedChange={setIsP2pReceiveConnected}
            />
          </motion.div>
        ) : (
          <motion.div
            key="tab-convert"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
          >
            <ConvertPanel onSendWithSharea={handleSendConvertedFile} />
          </motion.div>
        )}

        {/* Local Recent Transfer History Section */}
        <section
          aria-label="Historique local des transferts récents"
          data-testid="transfer-history-section"
          className="mt-5 rounded-2xl border border-slate-300 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-zinc-900/60 dark:backdrop-blur-xl sm:p-5"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-600/12 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400">
                <Clock className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h2 className="text-xs font-semibold text-slate-900 dark:text-white sm:text-sm">
                  Historique local des transferts
                </h2>
                <p className="text-[11px] text-slate-700 dark:text-zinc-400">
                  Stocké uniquement dans ce navigateur
                </p>
              </div>
            </div>

            {transferHistory.length > 0 && (
              <button
                type="button"
                onClick={() => clearTransferHistory()}
                aria-label="Effacer l'historique local des transferts"
                className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-100 px-2.5 text-xs font-medium text-slate-800 transition-colors hover:border-red-400 hover:bg-red-50 hover:text-red-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-zinc-300 dark:hover:border-red-500/40 dark:hover:bg-red-950/30 dark:hover:text-red-300"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Effacer</span>
              </button>
            )}
          </div>

          {transferHistory.length === 0 ? (
            <p className="mt-3 rounded-xl border border-dashed border-slate-300 bg-slate-100/80 px-3.5 py-3 text-center text-xs text-slate-700 dark:border-white/[0.08] dark:bg-[#07090B]/40 dark:text-zinc-400">
              Aucun transfert récent enregistré sur cet appareil.
            </p>
          ) : (
            <>
              <TransferHistoryChart entries={transferHistory} />
              <ul className="mt-3 max-h-60 space-y-2 overflow-y-auto pr-0.5" aria-label="Liste des transferts récents">
              {transferHistory.map((entry) => {
                const isSent = entry.direction === 'sent';
                const summary = formatHistoryFileSummary(entry.fileNames);
                return (
                  <li
                    key={entry.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-slate-300 bg-slate-100/80 px-3 py-2.5 dark:border-white/[0.08] dark:bg-[#07090B]/50"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                          isSent
                            ? 'bg-emerald-600/12 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400'
                            : 'bg-slate-200 text-slate-800 dark:bg-white/[0.08] dark:text-zinc-200'
                        }`}
                      >
                        {isSent ? (
                          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <ArrowDownLeft className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                      </span>

                      <div className="min-w-0">
                        <p
                          title={entry.fileNames.join(', ')}
                          className="truncate text-xs font-semibold text-slate-900 dark:text-white"
                        >
                          {summary}
                        </p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-700 dark:text-zinc-400">
                          <time dateTime={entry.timestampIso}>
                            {formatTransferHistoryDate(entry.timestampIso)}
                          </time>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1">
                            {entry.mode === 'cloud' ? (
                              <Cloud className="h-3 w-3 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                            ) : (
                              <Wifi className="h-3 w-3 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                            )}
                            <span>{entry.mode === 'cloud' ? 'Cloud 24h' : 'Direct P2P'}</span>
                          </span>
                          {entry.totalBytes > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono font-medium text-slate-900 dark:text-zinc-300 tabular-nums">{formatBytes(entry.totalBytes)}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <span
                      className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                        isSent
                          ? 'bg-emerald-600/12 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                          : 'bg-slate-200 text-slate-800 dark:bg-white/[0.08] dark:text-zinc-300'
                      }`}
                    >
                      {isSent ? 'Envoyé' : 'Reçu'}
                    </span>
                  </li>
                );
              })}
              </ul>
            </>
          )}
        </section>
      </main>

      <footer className="relative z-10 mx-auto mt-10 max-w-xl px-4 text-center">
        <p className="text-xs text-slate-700 dark:text-zinc-500">
          Sharea • Une solution développée par{' '}
          <button
            type="button"
            onClick={() => setIsAboutOpen(true)}
            className="inline-flex items-center gap-1.5 font-semibold text-slate-900 transition-colors hover:text-emerald-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 dark:font-medium dark:text-zinc-300 dark:hover:text-emerald-400"
          >
            <span>Raphael Business Pro</span>
            <span className="rounded-full border border-emerald-600/40 bg-emerald-600/12 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-400">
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
