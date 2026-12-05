import React, { useMemo, useRef, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Download,
  FileAudio,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  Send,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  ConvertedOutput,
  ImageTargetFormat,
  LosslessCategory,
  bundleFilesToUncompressedZip,
  convertAudioFileToWav16,
  convertImageFileLossless,
} from '../utils/losslessConverter';
import { formatBytes } from '../utils/transferRules';

interface ConvertPanelProps {
  onSendWithSharea: (file: File) => void;
}

const IMAGE_TARGET_OPTIONS: {
  id: ImageTargetFormat;
  label: string;
  hint: string;
}[] = [
  { id: 'png', label: 'PNG', hint: '100 % sans perte' },
  { id: 'webp', label: 'WebP', hint: 'Qualité 1.0 sans perte' },
  { id: 'bmp', label: 'BMP brut', hint: 'Pixels 32-bit non compressés' },
];

export const ConvertPanel: React.FC<ConvertPanelProps> = ({ onSendWithSharea }) => {
  const [category, setCategory] = useState<LosslessCategory>('image');
  const [imageTarget, setImageTarget] = useState<ImageTargetFormat>('png');
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [zipArchiveName, setZipArchiveName] = useState<string>('Sharea_Archive_Brute.zip');
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [isConverting, setIsConverting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [convertedOutput, setConvertedOutput] = useState<ConvertedOutput | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const acceptAttribute = useMemo(() => {
    if (category === 'image') {
      return 'image/jpeg,image/png,image/webp,image/bmp,image/svg+xml,image/gif,.jpg,.jpeg,.png,.webp,.bmp,.svg,.gif';
    }
    if (category === 'audio') {
      return 'audio/*,.mp3,.m4a,.aac,.ogg,.flac,.wav,.webm';
    }
    return undefined;
  }, [category]);

  const totalSelectedBytes = useMemo(
    () => selectedFiles.reduce((sum, f) => sum + f.size, 0),
    [selectedFiles]
  );

  const handleCategoryChange = (next: LosslessCategory) => {
    if (next === category || isConverting) return;
    setCategory(next);
    setSelectedFiles([]);
    setConvertedOutput(null);
    setErrorMessage(null);
  };

  const handleIncomingFiles = (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    setErrorMessage(null);
    setConvertedOutput(null);

    if (category === 'zip') {
      setSelectedFiles((prev) => [...prev, ...incoming]);
      return;
    }

    if (incoming.length > 1) {
      setCategory('zip');
      setSelectedFiles(incoming);
      return;
    }

    setSelectedFiles([incoming[0]]);
  };

  const handleRemoveFile = (index: number) => {
    setSelectedFiles((prev) => prev.filter((_, idx) => idx !== index));
    setConvertedOutput(null);
    setErrorMessage(null);
  };

  const handleReset = () => {
    setSelectedFiles([]);
    setConvertedOutput(null);
    setErrorMessage(null);
  };

  const handleConvert = async () => {
    if (selectedFiles.length === 0 || isConverting) return;
    setIsConverting(true);
    setErrorMessage(null);
    setConvertedOutput(null);

    try {
      let output: ConvertedOutput;
      if (category === 'image') {
        output = await convertImageFileLossless(selectedFiles[0], imageTarget);
      } else if (category === 'audio') {
        output = await convertAudioFileToWav16(selectedFiles[0]);
      } else {
        output = await bundleFilesToUncompressedZip(selectedFiles, zipArchiveName);
      }
      setConvertedOutput(output);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Erreur lors de la conversion locale.'
      );
    } finally {
      setIsConverting(false);
    }
  };

  const handleDownloadResult = () => {
    if (!convertedOutput) return;
    const url = URL.createObjectURL(convertedOutput.file);
    const link = document.createElement('a');
    link.href = url;
    link.download = convertedOutput.file.name;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="space-y-4">
      {/* Category Selector */}
      <div
        role="radiogroup"
        aria-label="Type de conversion sans perte"
        className="grid grid-cols-3 gap-2"
      >
        {(
          [
            { id: 'image', label: 'Images', sub: 'PNG · WebP · BMP', icon: ImageIcon },
            { id: 'audio', label: 'Audio', sub: 'WAV PCM 16-bit', icon: FileAudio },
            { id: 'zip', label: 'Archive ZIP', sub: '0 % compression', icon: Archive },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = category === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => handleCategoryChange(item.id)}
              className={`flex min-h-[60px] flex-col items-start justify-center rounded-2xl border p-3 text-left transition-all ${
                active
                  ? 'border-emerald-600 bg-emerald-600/12 text-slate-900 shadow-sm dark:border-emerald-500/50 dark:bg-emerald-500/15 dark:text-white'
                  : 'border-slate-300 bg-white text-slate-700 shadow-sm hover:border-emerald-600/50 dark:border-white/10 dark:bg-zinc-900/60 dark:text-zinc-300 dark:hover:border-white/20'
              }`}
            >
              <div className="flex items-center gap-1.5">
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    active ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-700 dark:text-zinc-400'
                  }`}
                  aria-hidden="true"
                />
                <span className="text-xs font-semibold sm:text-sm whitespace-nowrap">{item.label}</span>
              </div>
              <span className="mt-0.5 text-[11px] text-slate-700 dark:text-zinc-400 truncate w-full">
                {item.sub}
              </span>
            </button>
          );
        })}
      </div>

      {/* Main Converter Card */}
      <section
        aria-label="Convertisseur local 100 % sans perte"
        className="rounded-2xl border border-slate-300 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-zinc-900/70 dark:backdrop-blur-xl sm:p-5"
      >
        <input
          ref={fileInputRef}
          type="file"
          accept={acceptAttribute}
          multiple={category === 'zip'}
          onChange={(e) => {
            if (e.target.files) {
              handleIncomingFiles(e.target.files);
            }
            e.target.value = '';
          }}
          className="sr-only"
          aria-label="Sélectionner un fichier à convertir"
        />

        {/* Dropzone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            if (e.dataTransfer.files) {
              handleIncomingFiles(e.dataTransfer.files);
            }
          }}
          className={`rounded-2xl border-2 border-dashed p-5 text-center transition-colors ${
            isDragging
              ? 'border-emerald-600 bg-emerald-600/10'
              : 'border-slate-300 bg-slate-100/80 hover:border-emerald-600/60 dark:border-white/10 dark:bg-[#07090B]/50 dark:hover:border-emerald-500/40'
          }`}
        >
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="mx-auto flex w-full flex-col items-center justify-center gap-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
          >
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-emerald-600/15 text-emerald-600 dark:text-emerald-400">
              <Upload className="h-5 w-5" aria-hidden="true" />
            </span>
            <span className="text-sm font-semibold text-slate-900 dark:text-white">
              {category === 'image'
                ? 'Choisir une image à convertir'
                : category === 'audio'
                  ? 'Choisir un fichier audio à décoder en WAV'
                  : 'Ajouter un ou plusieurs fichiers au ZIP brut'}
            </span>
            <span className="text-xs text-slate-700 dark:text-zinc-400">
              {category === 'image'
                ? 'JPG, PNG, WebP, BMP, SVG, GIF · Résolution exacte conservée'
                : category === 'audio'
                  ? 'MP3, M4A, AAC, OGG, FLAC, WAV, WebM · 100 % local'
                  : 'Tout type de fichier · Méthode STORE sans compression'}
            </span>
          </button>
        </div>

        {/* Selected File List */}
        {selectedFiles.length > 0 && (
          <div className="mt-4 space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-700 dark:text-zinc-400">
              <span>
                {selectedFiles.length === 1
                  ? '1 fichier sélectionné'
                  : `${selectedFiles.length} fichiers sélectionnés`}{' '}
                · <span className="font-mono tabular-nums text-slate-900 dark:text-zinc-200">{formatBytes(totalSelectedBytes)}</span>
              </span>
              <button
                type="button"
                onClick={handleReset}
                className="text-xs font-medium text-slate-700 hover:text-red-600 dark:text-zinc-400 dark:hover:text-red-400"
              >
                Tout retirer
              </button>
            </div>

            <ul className="max-h-40 space-y-1.5 overflow-y-auto">
              {selectedFiles.map((file, idx) => (
                <li
                  key={`${file.name}-${file.size}-${idx}`}
                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-300 bg-slate-100/80 px-3 py-2 text-xs dark:border-white/[0.08] dark:bg-[#07090B]/60"
                >
                  <span className="truncate font-medium text-slate-900 dark:text-zinc-100">
                    {file.name}
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono tabular-nums text-slate-700 dark:text-zinc-400">
                      {formatBytes(file.size)}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleRemoveFile(idx)}
                      aria-label={`Retirer ${file.name}`}
                      className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-700 hover:bg-red-50 hover:text-red-600 dark:text-zinc-400 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Format Options */}
        {category === 'image' && (
          <div className="mt-4">
            <p className="mb-2 text-xs font-medium text-slate-700 dark:text-zinc-300">
              Format de sortie sans perte
            </p>
            <div className="grid grid-cols-3 gap-2">
              {IMAGE_TARGET_OPTIONS.map((opt) => {
                const selected = imageTarget === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setImageTarget(opt.id);
                      setConvertedOutput(null);
                    }}
                    className={`min-h-[48px] rounded-xl border px-3 py-2 text-left transition-colors ${
                      selected
                        ? 'border-emerald-600 bg-emerald-600/12 text-slate-900 dark:border-emerald-500 dark:bg-emerald-500/15 dark:text-white'
                        : 'border-slate-300 bg-slate-100/80 text-slate-700 hover:border-emerald-600/50 dark:border-white/10 dark:bg-[#07090B]/50 dark:text-zinc-300'
                    }`}
                  >
                    <div className="text-xs font-semibold text-slate-900 dark:text-white">{opt.label}</div>
                    <div className="text-[10px] text-slate-700 dark:text-zinc-400">{opt.hint}</div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {category === 'zip' && (
          <div className="mt-4">
            <label
              htmlFor="zip-archive-name"
              className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-zinc-300"
            >
              Nom de l’archive .zip (méthode STORE)
            </label>
            <input
              id="zip-archive-name"
              type="text"
              value={zipArchiveName}
              onChange={(e) => {
                setZipArchiveName(e.target.value);
                setConvertedOutput(null);
              }}
              placeholder="Sharea_Archive_Brute.zip"
              className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-slate-100 px-3 text-xs font-medium text-slate-900 placeholder:text-slate-700 focus:border-emerald-600 focus:outline-none dark:border-white/10 dark:bg-[#07090B]/70 dark:text-white dark:placeholder:text-zinc-500 dark:focus:border-emerald-500"
            />
          </div>
        )}

        {/* Privacy note */}
        <div className="mt-4 flex items-center gap-2 text-xs text-slate-700 dark:text-zinc-400">
          <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          <span>Traitement 100 % local dans votre navigateur — aucun fichier envoyé sur un serveur.</span>
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="mt-3 rounded-xl border border-red-300 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:border-red-500/40 dark:bg-red-950/40 dark:text-red-300"
          >
            {errorMessage}
          </div>
        )}

        {/* Primary Convert CTA */}
        <button
          type="button"
          onClick={handleConvert}
          disabled={selectedFiles.length === 0 || isConverting}
          className="mt-4 flex w-full min-h-[48px] items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white shadow-sm shadow-emerald-600/20 transition-colors hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-emerald-500 dark:text-zinc-950 dark:hover:bg-emerald-400"
        >
          {isConverting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>Conversion locale en cours…</span>
            </>
          ) : (
            <>
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span>
                {category === 'zip' ? 'Créer l’archive ZIP brute' : 'Convertir sans perte'}
              </span>
            </>
          )}
        </button>

        {/* Result Card */}
        {convertedOutput && (
          <div
            data-testid="converter-result-card"
            className="mt-5 rounded-2xl border border-emerald-600/45 bg-emerald-600/[0.08] p-4 dark:border-emerald-500/35 dark:bg-emerald-500/10"
          >
            <div className="flex items-start gap-2.5">
              <CheckCircle2
                className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400"
                aria-hidden="true"
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                  {convertedOutput.file.name}
                </p>
                <p className="mt-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                  {convertedOutput.formatLabel}
                </p>

                <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-700 dark:text-zinc-300 font-mono tabular-nums">
                  {convertedOutput.width && convertedOutput.height && (
                    <>
                      <span>
                        {convertedOutput.width} × {convertedOutput.height} px
                      </span>
                      <span aria-hidden="true">·</span>
                    </>
                  )}
                  {convertedOutput.sampleRate && convertedOutput.channels && (
                    <>
                      <span>
                        {convertedOutput.sampleRate} Hz · {convertedOutput.channels} ch
                        {typeof convertedOutput.durationSeconds === 'number'
                          ? ` · ${convertedOutput.durationSeconds.toFixed(1)} s`
                          : ''}
                      </span>
                      <span aria-hidden="true">·</span>
                    </>
                  )}
                  {typeof convertedOutput.fileCount === 'number' && (
                    <>
                      <span>{convertedOutput.fileCount} fichier(s)</span>
                      <span aria-hidden="true">·</span>
                    </>
                  )}
                  <span>
                    {formatBytes(convertedOutput.beforeBytes)} →{' '}
                    <strong className="text-slate-900 dark:text-white">
                      {formatBytes(convertedOutput.afterBytes)}
                    </strong>
                  </span>
                </div>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                onClick={handleDownloadResult}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-900 shadow-sm transition-colors hover:border-emerald-600/60 hover:text-emerald-700 dark:border-white/15 dark:bg-zinc-900 dark:text-white dark:hover:border-emerald-500/50 dark:hover:text-emerald-300"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>Télécharger le fichier</span>
              </button>

              <button
                type="button"
                onClick={() => onSendWithSharea(convertedOutput.file)}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 dark:bg-emerald-500 dark:text-zinc-950 dark:hover:bg-emerald-400"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
                <span>Envoyer avec Sharea</span>
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
