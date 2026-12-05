import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Download,
  Monitor,
  MoreVertical,
  PlusSquare,
  Share,
  Smartphone,
  WifiOff,
  X,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { PWADevicePlatform } from '../utils/pwaHelpers';

type InstallModalKind = PWADevicePlatform | null;

export const PWAInstallControl: React.FC = () => {
  const { isInstalled, platform, isPrompting, install } = usePWAInstall();
  const [modalKind, setModalKind] = useState<InstallModalKind>(null);

  useEffect(() => {
    if (!modalKind) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setModalKind(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [modalKind]);

  if (isInstalled) {
    return (
      <span
        data-testid="pwa-installed-badge"
        className="inline-flex h-9 items-center gap-1 rounded-full border border-emerald-600/45 bg-emerald-600/12 px-2.5 text-xs font-semibold text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:font-medium dark:text-emerald-300 whitespace-nowrap shrink-0"
      >
        <span>App installée ✓</span>
      </span>
    );
  }

  const handleInstallClick = async () => {
    if (platform === 'ios') {
      setModalKind('ios');
      return;
    }

    const result = await install();
    if (result === 'unavailable' || result === 'error') {
      setModalKind(platform);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleInstallClick}
        aria-busy={isPrompting}
        aria-label={
          platform === 'ios'
            ? "Installer l'app Sharea sur iPhone ou iPad"
            : platform === 'android'
              ? "Installer l'app Sharea sur Android"
              : "Installer l'app Sharea"
        }
        className="inline-flex h-9 items-center gap-1.5 rounded-full border border-emerald-600/50 bg-emerald-600/12 px-2.5 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-600/20 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-300 dark:hover:bg-emerald-500/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 whitespace-nowrap shrink-0 sm:px-3"
      >
        <Download className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-300" aria-hidden="true" />
        <span>Installer</span>
      </button>

      {modalKind &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-4 backdrop-blur-sm dark:bg-black/80 sm:items-center"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pwa-install-modal-title"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setModalKind(null);
              }
            }}
          >
            <div className="w-full max-w-sm rounded-3xl border border-slate-300 bg-white p-6 shadow-2xl dark:border-white/10 dark:bg-zinc-900/95 dark:backdrop-blur-xl">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-600/12 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400">
                    {modalKind === 'desktop' ? (
                      <Monitor className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Smartphone className="h-4 w-4" aria-hidden="true" />
                    )}
                  </span>
                  <h2
                    id="pwa-install-modal-title"
                    className="text-base font-semibold text-slate-900 dark:text-white sm:text-lg"
                  >
                    {modalKind === 'ios'
                      ? 'Installer Sharea sur iPhone / iPad'
                      : modalKind === 'android'
                        ? 'Installer Sharea sur Android'
                        : 'Installer Sharea sur PC'}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setModalKind(null)}
                  aria-label="Fermer le guide d'installation"
                  className="flex min-h-[44px] min-w-[44px] -mr-2 -mt-2 items-center justify-center rounded-xl text-slate-700 hover:bg-slate-100 hover:text-slate-900 dark:text-zinc-400 dark:hover:bg-white/[0.06] dark:hover:text-white"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </div>

              {modalKind === 'ios' && (
                <ol className="mt-4 space-y-3.5 text-sm text-slate-700 dark:text-zinc-300">
                  <li className="flex items-start gap-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-emerald-500/15 font-mono text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                      1
                    </span>
                    <span>
                      Appuyez sur l'icône{' '}
                      <strong className="inline-flex items-center gap-1 text-slate-900 dark:text-white">
                        Partager
                        <span className="inline-flex h-5 w-5 items-center justify-center rounded bg-slate-100 text-emerald-600 dark:bg-zinc-800 dark:text-emerald-400">
                          <Share className="h-3.5 w-3.5" aria-hidden="true" />
                        </span>
                      </strong>{' '}
                      (carré avec flèche vers le haut) dans Safari.
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-emerald-500/15 font-mono text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                      2
                    </span>
                    <span>
                      Faites défiler et appuyez sur{' '}
                      <strong className="inline-flex items-center gap-1 text-slate-900 dark:text-white">
                        Sur l'écran d'accueil
                        <PlusSquare className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                      </strong>
                      .
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-emerald-500/15 font-mono text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                      3
                    </span>
                    <span>
                      Appuyez sur{' '}
                      <strong className="inline-flex items-center gap-1 text-slate-900 dark:text-white">
                        Ajouter
                        <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                      </strong>{' '}
                      en haut à droite.
                    </span>
                  </li>
                </ol>
              )}

              {modalKind === 'android' && (
                <ol className="mt-4 space-y-3.5 text-sm text-slate-700 dark:text-zinc-300">
                  <li className="flex items-start gap-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-emerald-600/12 font-mono text-xs font-semibold text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400">
                      1
                    </span>
                    <span>
                      Appuyez sur le menu{' '}
                      <strong
                        aria-label="menu trois points"
                        className="inline-flex h-5 w-5 items-center justify-center rounded bg-slate-100 align-middle text-emerald-600 dark:bg-zinc-800 dark:text-emerald-400"
                      >
                        <MoreVertical className="h-3.5 w-3.5" aria-hidden="true" />
                      </strong>{' '}
                      en haut à droite de votre navigateur (si vous êtes dans WhatsApp/Instagram, ouvrez d'abord dans Chrome).
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-emerald-600/12 font-mono text-xs font-semibold text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400">
                      2
                    </span>
                    <span>
                      Appuyez sur{' '}
                      <strong className="text-slate-900 dark:text-white">
                        Installer l'application
                      </strong>{' '}
                      ou{' '}
                      <strong className="text-slate-900 dark:text-white">
                        Ajouter à l'écran d'accueil
                      </strong>
                      .
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-emerald-600/12 font-mono text-xs font-semibold text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400">
                      3
                    </span>
                    <span>
                      Confirmez l'installation pour retrouver Sharea sur votre écran d'accueil.
                    </span>
                  </li>
                </ol>
              )}

              {modalKind === 'desktop' && (
                <ol className="mt-4 space-y-3.5 text-sm text-slate-700 dark:text-zinc-300">
                  <li className="flex items-start gap-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-emerald-500/15 font-mono text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                      1
                    </span>
                    <span>
                      Cliquez sur l'icône{' '}
                      <strong className="inline-flex items-center gap-1 text-slate-900 dark:text-white">
                        Installer
                        <Download className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                      </strong>{' '}
                      à droite de la barre d'adresse du navigateur (Chrome / Edge).
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-emerald-500/15 font-mono text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                      2
                    </span>
                    <span>
                      Ou ouvrez le menu <strong className="text-slate-900 dark:text-white">⋮</strong> puis{' '}
                      <strong className="text-slate-900 dark:text-white">
                        Enregistrer et partager → Installer Sharea
                      </strong>
                      .
                    </span>
                  </li>
                </ol>
              )}

              <button
                type="button"
                onClick={() => setModalKind(null)}
                className="mt-6 w-full min-h-[46px] rounded-xl bg-emerald-600 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-500 dark:bg-emerald-500 dark:text-zinc-950 dark:hover:bg-emerald-400"
              >
                Compris
              </button>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};

export const OfflineBanner: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-4 left-4 right-4 z-40 mx-auto flex max-w-md items-center gap-3 rounded-xl border border-amber-500/35 bg-white px-4 py-3 text-xs font-medium text-amber-800 shadow-lg dark:bg-zinc-900/95 dark:text-amber-200 dark:backdrop-blur-xl dark:shadow-2xl"
    >
      <WifiOff className="h-4 w-4 shrink-0 text-amber-500 dark:text-amber-400" aria-hidden="true" />
      <span>Hors connexion — Les transferts nécessitent un réseau actif.</span>
    </div>
  );
};
