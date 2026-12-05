import React, { useEffect, useId, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { Camera, AlertTriangle, X } from 'lucide-react';
import { extractCodeFromInput, isValidPeerCode } from '../utils/transferRules';

interface QrScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onDetected: (code: string) => void;
}

export const QrScannerModal: React.FC<QrScannerModalProps> = ({
  isOpen,
  onClose,
  onDetected,
}) => {
  const scannerRegionId = useId().replace(/:/g, '');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isStarting, setIsStarting] = useState(false);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const detectedRef = useRef(false);

  useEffect(() => {
    if (!isOpen) return;

    detectedRef.current = false;
    setErrorMessage(null);
    setIsStarting(true);

    let cancelled = false;
    const regionElementId = `qr-reader-${scannerRegionId}`;

    const startCamera = async () => {
      try {
        const html5QrCode = new Html5Qrcode(regionElementId);
        scannerRef.current = html5QrCode;

        await html5QrCode.start(
          { facingMode: 'environment' },
          {
            fps: 10,
            qrbox: { width: 240, height: 240 },
            aspectRatio: 1,
          },
          (decodedText) => {
            if (detectedRef.current) return;
            const extracted = extractCodeFromInput(decodedText);
            if (isValidPeerCode(extracted)) {
              detectedRef.current = true;
              onDetected(extracted);
            }
          },
          () => {
            // Ignore per-frame decode misses while scanning
          }
        );

        if (!cancelled) {
          setIsStarting(false);
        }
      } catch (err) {
        if (!cancelled) {
          setIsStarting(false);
          const msg = err instanceof Error ? err.message : String(err);
          if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('notallowed')) {
            setErrorMessage(
              "Accès à la caméra refusé. Autorisez la caméra dans les réglages du navigateur ou saisissez le code à 6 caractères."
            );
          } else {
            setErrorMessage(
              "Caméra indisponible sur cet appareil. Saisissez le code à 6 caractères manuellement."
            );
          }
        }
      }
    };

    const timer = window.setTimeout(() => {
      void startCamera();
    }, 60);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      const instance = scannerRef.current;
      scannerRef.current = null;
      if (instance) {
        instance
          .stop()
          .then(() => {
            instance.clear();
          })
          .catch(() => {
            try {
              instance.clear();
            } catch {
              // ignore cleanup errors if scanner never reached running state
            }
          });
      }
    };
  }, [isOpen, onDetected, scannerRegionId]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 backdrop-blur-sm dark:bg-black/80 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-scanner-title"
    >
      <div className="w-full max-w-md rounded-t-3xl border border-slate-300 bg-white p-5 shadow-2xl dark:border-white/10 dark:bg-zinc-900/95 dark:backdrop-blur-xl sm:rounded-3xl sm:p-6">
        <div
          className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-300 dark:bg-zinc-700 sm:hidden"
          aria-hidden="true"
        />
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-600/12 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400">
              <Camera className="h-4 w-4" aria-hidden="true" />
            </span>
            <h2 id="qr-scanner-title" className="text-base font-semibold text-slate-900 dark:text-white">
              Scanner un QR Code
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer le scanner QR"
            className="flex min-h-[44px] min-w-[44px] -mr-2 items-center justify-center rounded-xl text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-zinc-400 dark:hover:bg-white/[0.06] dark:hover:text-white"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 overflow-hidden rounded-2xl border border-slate-300 bg-slate-100 dark:border-white/10 dark:bg-[#07090B]">
          <div id={`qr-reader-${scannerRegionId}`} className="min-h-[260px] w-full" />
        </div>

        {isStarting && !errorMessage && (
          <p className="mt-3 text-center text-xs text-slate-700 dark:text-zinc-400">
            Initialisation de la caméra...
          </p>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2.5 rounded-xl border border-amber-500/35 bg-amber-50 p-3.5 text-xs text-amber-900 dark:bg-amber-500/10 dark:text-amber-200"
          >
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
        )}

        <button
          type="button"
          onClick={onClose}
          className="mt-4 w-full min-h-[48px] rounded-xl border border-slate-300 bg-slate-100 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-200 dark:border-white/10 dark:bg-white/[0.04] dark:text-zinc-200 dark:hover:bg-white/[0.08]"
        >
          Fermer
        </button>
      </div>
    </div>
  );
};
