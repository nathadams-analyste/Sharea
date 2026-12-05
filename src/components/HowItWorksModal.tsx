import React, { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Archive,
  CheckCircle2,
  FileAudio,
  Flame,
  Heart,
  HelpCircle,
  Image as ImageIcon,
  KeyRound,
  Lock,
  RefreshCw,
  Send,
  ShieldCheck,
  ShieldOff,
  Wifi,
  X,
} from 'lucide-react';

interface HowItWorksModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const FEATURES = [
  {
    icon: CheckCircle2,
    title: '0 % Compression (Qualité Brute)',
    description:
      'Transfert binaire octet par octet (EXIF, HEIC, MOV, RAW, MP4 intacts). Aucun ré-encodage ni perte de résolution.',
  },
  {
    icon: Wifi,
    title: 'Double Mode (Direct P2P 5 Go & Lien Cloud 24h 2 Go)',
    description:
      'Transfert direct appareil à appareil via WebRTC ou génération de lien temporaire selon vos besoins.',
  },
  {
    icon: Archive,
    title: 'Regroupement ZIP sans perte (Mode STORE)',
    description:
      'Création d’archive .zip sans compression pour télécharger plusieurs fichiers d’un coup sur iPhone et Android.',
  },
  {
    icon: Flame,
    title: 'Auto-destruction après téléchargement',
    description:
      'Option éphémère qui ferme immédiatement le tunnel PeerJS et invalide le code dès réception par le destinataire.',
  },
  {
    icon: ShieldOff,
    title: 'Suppression GPS & EXIF à la demande',
    description:
      'Nettoie uniquement les marqueurs de localisation et métadonnées sensibles sur vos JPG, PNG et WebP sans toucher aux pixels.',
  },
  {
    icon: Heart,
    title: 'Validation client en temps réel (Proofing)',
    description:
      'Votre destinataire peut approuver ses médias favoris et laisser des notes avant de tout télécharger en qualité brute.',
  },
] as const;

const CONVERTER_MODES = [
  {
    icon: ImageIcon,
    title: 'Images sans perte',
    description:
      'Conversion de JPG, WebP, BMP, SVG ou GIF vers PNG (100 % sans perte), WebP (Qualité 1.0) ou BMP brut 32-bit en conservant la résolution exacte au pixel près.',
  },
  {
    icon: FileAudio,
    title: 'Audio studio (WAV PCM 16-bit)',
    description:
      'Conversion de MP3, M4A, AAC, OGG ou FLAC en audio non compressé PCM 16-bit via le décodage natif du navigateur.',
  },
  {
    icon: Archive,
    title: 'Archive ZIP (0 % compression)',
    description:
      'Regroupement de plusieurs fichiers en une archive .zip brute (méthode STORE) sans aucune altération binaire.',
  },
] as const;

const SECURITY_GUARANTEES = [
  {
    icon: Lock,
    title: 'Chiffrement WebRTC DTLS en P2P',
    description:
      'En transfert direct, chaque paquet transite dans un tunnel pair-à-pair chiffré nativement via DTLS, sans aucun stockage intermédiaire.',
  },
  {
    icon: ShieldCheck,
    title: 'Chiffrement local AES-GCM 256 bits',
    description:
      'Lorsque le code PIN ou le Mode Cloud est activé, vos blocs binaires sont chiffrés dans votre navigateur via Web Crypto API avant même l’envoi.',
  },
  {
    icon: KeyRound,
    title: 'Clé dans le fragment # invisible aux serveurs',
    description:
      'La clé aléatoire de déchiffrement est placée uniquement après #key= dans l’URL : les navigateurs ne l’envoient jamais aux serveurs.',
  },
  {
    icon: Flame,
    title: 'Suppression automatique & zéro trace',
    description:
      'Les liens Cloud expirent automatiquement après 24h et le mode Auto-destruction détruit la session P2P dès la fin du téléchargement.',
  },
] as const;

export const HowItWorksModal: React.FC<HowItWorksModalProps> = ({ isOpen, onClose }) => {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/55 p-0 backdrop-blur-sm dark:bg-black/80 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="how-it-works-title"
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
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-600/12 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400">
                  <HelpCircle className="h-5 w-5" aria-hidden="true" />
                </span>
                <div>
                  <h2
                    id="how-it-works-title"
                    className="text-base font-bold text-slate-900 dark:text-white"
                  >
                    Fonctionnement de Sharea
                  </h2>
                  <p className="text-xs text-slate-700 dark:text-zinc-400">
                    Transfert direct, confidentiel et vérifié 100 % côté client
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Fermer la fenêtre Fonctionnement"
                className="flex min-h-[44px] min-w-[44px] -mr-2 items-center justify-center rounded-xl text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-zinc-400 dark:hover:bg-white/[0.06] dark:hover:text-white"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-4 space-y-2.5">
              {FEATURES.map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.title}
                    className="flex items-start gap-3 rounded-2xl border border-slate-300 bg-slate-100/80 p-3 dark:border-white/[0.08] dark:bg-[#07090B]/60"
                  >
                    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-emerald-600/35 bg-emerald-600/12 text-emerald-600 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-400">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <h3 className="text-xs font-semibold text-slate-900 dark:text-white sm:text-sm">
                        {item.title}
                      </h3>
                      <p className="mt-0.5 text-xs leading-relaxed text-slate-700 dark:text-zinc-400">
                        {item.description}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Dedicated Lossless Converter Section */}
            <div
              data-testid="how-it-works-converter"
              className="mt-5 border-t border-slate-300 pt-4 dark:border-white/[0.08]"
            >
              <div className="mb-1.5 flex items-center gap-2">
                <RefreshCw className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                  Convertisseur 100 % sans perte
                </h3>
              </div>
              <p className="mb-3 text-xs leading-relaxed text-slate-700 dark:text-zinc-400">
                Tout le traitement s’exécute <strong className="text-slate-900 dark:text-zinc-200">100 % localement dans le navigateur</strong> (aucun envoi serveur). Un clic permet ensuite d’envoyer directement le fichier converti avec Sharea.
              </p>

              <div className="space-y-2.5">
                {CONVERTER_MODES.map((item) => {
                  const Icon = item.icon;
                  return (
                    <div
                      key={item.title}
                      className="flex items-start gap-3 rounded-2xl border border-slate-300 bg-slate-100/80 p-3 dark:border-white/[0.08] dark:bg-[#07090B]/60"
                    >
                      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-emerald-600/35 bg-emerald-600/12 text-emerald-600 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-400">
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <h4 className="text-xs font-semibold text-slate-900 dark:text-white sm:text-sm">
                          {item.title}
                        </h4>
                        <p className="mt-0.5 text-xs leading-relaxed text-slate-700 dark:text-zinc-400">
                          {item.description}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="mt-2.5 flex items-center gap-2 rounded-xl border border-emerald-600/35 bg-emerald-600/10 px-3 py-2 text-xs font-medium text-emerald-800 dark:border-emerald-500/25 dark:bg-emerald-500/10 dark:text-emerald-300">
                <Send className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <span>Bouton « Envoyer avec Sharea » : injecte instantanément le résultat en P2P ou Cloud 24h.</span>
              </div>
            </div>

            {/* Dedicated Security & Privacy Section */}
            <div className="mt-5 border-t border-slate-300 pt-4 dark:border-white/[0.08]">
              <div className="mb-3 flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                  Sécurité &amp; Confidentialité
                </h3>
              </div>

              <div className="space-y-2.5">
                {SECURITY_GUARANTEES.map((item) => {
                  const Icon = item.icon;
                  return (
                    <div
                      key={item.title}
                      className="flex items-start gap-3 rounded-2xl border border-emerald-600/35 bg-emerald-600/[0.06] p-3 dark:border-emerald-500/20 dark:bg-emerald-500/[0.05]"
                    >
                      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-emerald-600/35 bg-emerald-600/12 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400">
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <h4 className="text-xs font-semibold text-slate-900 dark:text-white sm:text-sm">
                          {item.title}
                        </h4>
                        <p className="mt-0.5 text-xs leading-relaxed text-slate-700 dark:text-zinc-400">
                          {item.description}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="mt-5 flex w-full min-h-[46px] items-center justify-center rounded-xl bg-emerald-600 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-500 dark:bg-emerald-500 dark:text-zinc-950 dark:hover:bg-emerald-400"
            >
              Compris
            </button>

            <p className="mt-3.5 text-center text-[11px] text-slate-700 dark:text-zinc-500">
              © 2026 Raphael Business Pro •{' '}
              <a
                href="mailto:raphaelbusinesspro@outlook.com?subject=Contact%20depuis%20Sharea"
                className="font-semibold text-emerald-600 underline-offset-2 transition-colors hover:text-emerald-700 hover:underline dark:text-zinc-400 dark:hover:text-emerald-400"
              >
                raphaelbusinesspro@outlook.com
              </a>
            </p>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
