import React, { useMemo, useState } from 'react';
import { Lottie } from 'lottie-react';
import { AnimatePresence, motion } from 'motion/react';
import { Code2, Check, X } from 'lucide-react';
import { DeviceOS, HERO_DEVICE_PAIRS, getDeviceLabel } from '../utils/transferRules';
import { buildTransferLottieData } from '../utils/lottieTransferBuilder';

/**
 * Paste any custom LottieFiles JSON object here to override the built-in
 * emerald data-stream animation across the entire app.
 */
export const customLottieData: object | null = null;

interface TransferLottieBannerProps {
  livePair?: { from: DeviceOS; to: DeviceOS } | null;
  transferPhase?: 'idle' | 'active' | 'completed';
  compact?: boolean;
  customLottieData?: object | null;
}

export const TransferLottieBanner: React.FC<TransferLottieBannerProps> = ({
  livePair = null,
  transferPhase = 'idle',
  compact = false,
  customLottieData: propCustomLottieData = null,
}) => {
  const [pairIndex, setPairIndex] = useState(0);
  const [showCustomEditor, setShowCustomEditor] = useState(false);
  const [jsonInput, setJsonInput] = useState('');
  const [runtimeCustomData, setRuntimeCustomData] = useState<object | null>(null);
  const [jsonError, setJsonError] = useState<string | null>(null);

  React.useEffect(() => {
    if (livePair) return;
    const interval = window.setInterval(() => {
      setPairIndex((prev) => (prev + 1) % HERO_DEVICE_PAIRS.length);
    }, 2800);
    return () => window.clearInterval(interval);
  }, [livePair]);

  const currentPair = livePair ?? HERO_DEVICE_PAIRS[pairIndex];
  const hasCustomOverride = Boolean(runtimeCustomData ?? propCustomLottieData ?? customLottieData);

  const activeAnimationData = useMemo(() => {
    return (
      runtimeCustomData ??
      propCustomLottieData ??
      customLottieData ??
      buildTransferLottieData(currentPair.from, currentPair.to)
    );
  }, [currentPair.from, currentPair.to, propCustomLottieData, runtimeCustomData]);

  const isCompleted = transferPhase === 'completed';

  const handleApplyCustomLottie = () => {
    const trimmed = jsonInput.trim();
    if (!trimmed) {
      setRuntimeCustomData(null);
      setJsonError(null);
      setShowCustomEditor(false);
      return;
    }
    try {
      const parsed = JSON.parse(trimmed) as { layers?: unknown };
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.layers)) {
        setJsonError('JSON Lottie invalide (propriété "layers" manquante).');
        return;
      }
      setRuntimeCustomData(parsed);
      setJsonError(null);
      setShowCustomEditor(false);
    } catch {
      setJsonError('Syntaxe JSON invalide.');
    }
  };

  return (
    <div
      data-testid="transfer-lottie-banner"
      className={`relative mx-auto rounded-2xl border border-slate-300 bg-white shadow-sm dark:border-white/[0.08] dark:bg-zinc-900/55 dark:backdrop-blur-xl ${
        compact ? 'px-3.5 py-2.5' : 'mt-4 px-4 py-3 max-w-md sm:px-5'
      }`}
    >
      {/* Terminal Pair Header Caption */}
      <div className="flex items-center justify-between px-1 text-[11px] font-semibold text-slate-800 dark:text-zinc-300">
        <AnimatePresence mode="wait">
          <motion.span
            key={`from-label-${currentPair.from}`}
            initial={{ opacity: 0, y: 2 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -2 }}
            transition={{ duration: 0.18 }}
            className="whitespace-nowrap"
          >
            {getDeviceLabel(currentPair.from)}
          </motion.span>
        </AnimatePresence>

        <span className="text-[10px] font-semibold text-emerald-600 dark:font-medium dark:text-emerald-400">
          {isCompleted ? 'Transmis • 100 % brut' : 'Flux binaire sans perte'}
        </span>

        <AnimatePresence mode="wait">
          <motion.span
            key={`to-label-${currentPair.to}`}
            initial={{ opacity: 0, y: 2 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -2 }}
            transition={{ duration: 0.18 }}
            className="whitespace-nowrap"
          >
            {getDeviceLabel(currentPair.to)}
          </motion.span>
        </AnimatePresence>
      </div>

      {/* Real lottie-react Vector Player */}
      <div className={`relative mx-auto w-full ${compact ? 'h-16 max-w-[300px]' : 'h-20 max-w-[360px]'}`}>
        <Lottie
          key={hasCustomOverride ? 'custom' : `${currentPair.from}-${currentPair.to}`}
          src={activeAnimationData}
          loop={!isCompleted}
          autoplay
          rendererSettings={{ preserveAspectRatio: 'xMidYMid meet' }}
          className="h-full w-full"
          aria-label="Animation vectorielle du flux de transfert entre appareils"
        />

        {/* Discreet Custom Lottie JSON Editor Trigger */}
        {!compact && (
          <button
            type="button"
            onClick={() => setShowCustomEditor((prev) => !prev)}
            title="Personnaliser le JSON Lottie (customLottieData)"
            aria-label="Personnaliser l'animation Lottie"
            className="absolute bottom-0 right-0 flex h-7 w-7 items-center justify-center rounded-lg text-slate-700 opacity-75 transition-opacity hover:opacity-100 hover:text-emerald-600 dark:text-zinc-500 dark:opacity-50 dark:hover:opacity-100 dark:hover:text-emerald-400"
          >
            <Code2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Optional Discreet LottieFiles JSON Paste Drawer */}
      <AnimatePresence>
        {showCustomEditor && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            className="mt-2 space-y-2 border-t border-slate-300 pt-2.5 text-left dark:border-white/[0.08]"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-slate-700 dark:text-zinc-300">
                Coller un JSON LottieFiles (<code className="font-mono text-emerald-600 dark:text-emerald-400">customLottieData</code>)
              </span>
              <button
                type="button"
                onClick={() => setShowCustomEditor(false)}
                aria-label="Fermer l'éditeur JSON Lottie"
                className="text-slate-700 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <textarea
              rows={2}
              value={jsonInput}
              onChange={(e) => {
                setJsonError(null);
                setJsonInput(e.target.value);
              }}
              placeholder='{"v":"5.7.4","fr":60,"layers":[...]} (laisser vide pour défaut)'
              className="w-full rounded-lg border border-slate-300 bg-slate-100 p-2 font-mono text-[11px] text-slate-900 placeholder:text-slate-700 focus:border-emerald-600 focus:outline-none dark:border-white/10 dark:bg-[#07090B] dark:text-zinc-200 dark:placeholder:text-zinc-500"
            />
            {jsonError && <p className="text-[11px] text-red-600 dark:text-red-400">{jsonError}</p>}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={handleApplyCustomLottie}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500 dark:bg-emerald-500 dark:text-zinc-950"
              >
                <Check className="h-3 w-3" />
                <span>Appliquer</span>
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
