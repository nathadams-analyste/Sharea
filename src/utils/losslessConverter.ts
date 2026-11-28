import { createUncompressedZip } from './zipBundler';

export type LosslessCategory = 'image' | 'audio' | 'zip';
export type ImageTargetFormat = 'png' | 'webp' | 'bmp';

export interface ConvertedOutput {
  file: File;
  category: LosslessCategory;
  beforeBytes: number;
  afterBytes: number;
  width?: number;
  height?: number;
  sampleRate?: number;
  channels?: number;
  durationSeconds?: number;
  fileCount?: number;
  formatLabel: string;
}

const IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'bmp', 'svg', 'gif']);
const AUDIO_EXTENSIONS = new Set(['mp3', 'm4a', 'aac', 'ogg', 'flac', 'wav', 'webm', 'opus']);

export function getLowerExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  if (idx < 0 || idx === filename.length - 1) return '';
  return filename.slice(idx + 1).toLowerCase();
}

export function buildConvertedFilename(originalName: string, targetExt: string): string {
  const cleanExt = targetExt.replace(/^\./, '').toLowerCase();
  const baseName = originalName.replace(/\.[^/.]+$/, '').trim() || 'sharea-converted';
  return `${baseName}.${cleanExt}`;
}

export function detectConverterCategoryFromFiles(
  files: readonly { name: string; type: string }[]
): LosslessCategory {
  if (files.length > 1) {
    return 'zip';
  }
  const first = files[0];
  if (!first) return 'image';

  const ext = getLowerExtension(first.name);
  if (first.type.startsWith('image/') || IMAGE_EXTENSIONS.has(ext)) {
    return 'image';
  }
  if (first.type.startsWith('audio/') || AUDIO_EXTENSIONS.has(ext)) {
    return 'audio';
  }
  return 'zip';
}

/**
 * Encodes raw RGBA pixel data (top-down row order, 4 bytes per pixel)
 * into an uncompressed 32-bit BGRA BMP file (BITMAPFILEHEADER + BITMAPINFOHEADER).
 */
export function encodeRgbaToBmp(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number
): Uint8Array {
  if (!Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0) {
    throw new Error('Dimensions d’image invalides pour l’encodage BMP.');
  }
  const expectedLength = width * height * 4;
  if (rgba.length !== expectedLength) {
    throw new Error('Taille de tampon RGBA incohérente pour l’encodage BMP.');
  }

  const headerSize = 54;
  const pixelBytes = width * height * 4;
  const totalSize = headerSize + pixelBytes;
  const buffer = new ArrayBuffer(totalSize);
  const view = new DataView(buffer);
  const out = new Uint8Array(buffer);

  // BITMAPFILEHEADER (14 bytes)
  view.setUint8(0, 0x42); // 'B'
  view.setUint8(1, 0x4d); // 'M'
  view.setUint32(2, totalSize, true);
  view.setUint16(6, 0, true);
  view.setUint16(8, 0, true);
  view.setUint32(10, headerSize, true);

  // BITMAPINFOHEADER (40 bytes)
  view.setUint32(14, 40, true);
  view.setInt32(18, width, true);
  view.setInt32(22, height, true); // Positive height = bottom-up DIB
  view.setUint16(26, 1, true); // Planes
  view.setUint16(28, 32, true); // 32-bit BGRA lossless
  view.setUint32(30, 0, true); // BI_RGB (uncompressed)
  view.setUint32(34, pixelBytes, true);
  view.setInt32(38, 2835, true); // 72 DPI X
  view.setInt32(42, 2835, true); // 72 DPI Y
  view.setUint32(46, 0, true);
  view.setUint32(50, 0, true);

  // Write pixel rows bottom-up in BGRA order
  let writeOffset = headerSize;
  for (let y = height - 1; y >= 0; y--) {
    const rowStart = y * width * 4;
    for (let x = 0; x < width; x++) {
      const src = rowStart + x * 4;
      out[writeOffset++] = rgba[src + 2]; // B
      out[writeOffset++] = rgba[src + 1]; // G
      out[writeOffset++] = rgba[src];     // R
      out[writeOffset++] = rgba[src + 3]; // A
    }
  }

  return out;
}

/**
 * Encodes floating-point PCM channels (range [-1, 1]) into an uncompressed
 * 16-bit signed little-endian RIFF/WAVE PCM file.
 */
export function encodeChannelsToWav16(
  channels: readonly Float32Array[],
  sampleRate: number
): Uint8Array {
  if (channels.length === 0) {
    throw new Error('Aucun canal audio détecté.');
  }
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
    throw new Error('Fréquence d’échantillonnage invalide.');
  }

  const numChannels = channels.length;
  const frameCount = channels[0].length;
  for (let c = 1; c < numChannels; c++) {
    if (channels[c].length !== frameCount) {
      throw new Error('Longueur incohérente entre les canaux audio.');
    }
  }

  const bytesPerSample = 2; // 16-bit PCM
  const dataSize = frameCount * numChannels * bytesPerSample;
  const totalSize = 44 + dataSize;
  const buffer = new ArrayBuffer(totalSize);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };

  // RIFF header
  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, 'WAVE');

  // fmt subchunk
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM subchunk size
  view.setUint16(20, 1, true); // AudioFormat = 1 (PCM)
  view.setUint16(22, numChannels, true);
  view.setUint32(24, Math.round(sampleRate), true);
  view.setUint32(28, Math.round(sampleRate) * numChannels * bytesPerSample, true);
  view.setUint16(32, numChannels * bytesPerSample, true);
  view.setUint16(34, 16, true); // BitsPerSample

  // data subchunk
  writeAscii(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < frameCount; i++) {
    for (let c = 0; c < numChannels; c++) {
      const sample = Math.max(-1, Math.min(1, channels[c][i]));
      const int16 = sample < 0 ? Math.round(sample * 0x8000) : Math.round(sample * 0x7fff);
      view.setInt16(offset, int16, true);
      offset += 2;
    }
  }

  return new Uint8Array(buffer);
}

function loadImageElementFromFile(file: File): Promise<{
  image: HTMLImageElement;
  cleanup: () => void;
}> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({
        image: img,
        cleanup: () => URL.revokeObjectURL(objectUrl),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error(`Impossible de décoder l’image "${file.name}".`));
    };
    img.src = objectUrl;
  });
}

function canvasToBlobAsync(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality?: number
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Échec de l’encodage de l’image dans le navigateur.'));
          return;
        }
        resolve(blob);
      },
      mimeType,
      quality
    );
  });
}

export async function convertImageFileLossless(
  file: File,
  targetFormat: ImageTargetFormat
): Promise<ConvertedOutput> {
  const { image, cleanup } = await loadImageElementFromFile(file);
  try {
    const width = image.naturalWidth || image.width || 1024;
    const height = image.naturalHeight || image.height || 1024;

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Contexte Canvas 2D indisponible.');
    }

    ctx.drawImage(image, 0, 0, width, height);

    let outBlob: Blob;
    let outMime: string;
    let formatLabel: string;

    if (targetFormat === 'bmp') {
      const imageData = ctx.getImageData(0, 0, width, height);
      const bmpBytes = encodeRgbaToBmp(imageData.data, width, height);
      outMime = 'image/bmp';
      outBlob = new Blob([bmpBytes.buffer as ArrayBuffer], { type: outMime });
      formatLabel = 'BMP brut (32-bit sans compression)';
    } else if (targetFormat === 'webp') {
      outMime = 'image/webp';
      outBlob = await canvasToBlobAsync(canvas, outMime, 1.0);
      formatLabel = 'WebP Sans Perte (qualité 1.0)';
    } else {
      outMime = 'image/png';
      outBlob = await canvasToBlobAsync(canvas, outMime);
      formatLabel = 'PNG (100 % sans perte)';
    }

    const outName = buildConvertedFilename(file.name, targetFormat);
    const outFile = new File([outBlob], outName, {
      type: outBlob.type || outMime,
      lastModified: Date.now(),
    });

    return {
      file: outFile,
      category: 'image',
      beforeBytes: file.size,
      afterBytes: outFile.size,
      width,
      height,
      formatLabel,
    };
  } finally {
    cleanup();
  }
}

export async function convertAudioFileToWav16(file: File): Promise<ConvertedOutput> {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

  if (!AudioCtx) {
    throw new Error('API Web Audio indisponible dans ce navigateur.');
  }

  const audioCtx = new AudioCtx();
  try {
    const inputBuffer = await file.arrayBuffer();
    const decoded = await audioCtx.decodeAudioData(inputBuffer);

    const channels: Float32Array[] = [];
    for (let c = 0; c < decoded.numberOfChannels; c++) {
      channels.push(decoded.getChannelData(c));
    }

    const wavBytes = encodeChannelsToWav16(channels, decoded.sampleRate);
    const outName = buildConvertedFilename(file.name, 'wav');
    const wavBlob = new Blob([wavBytes.buffer as ArrayBuffer], { type: 'audio/wav' });
    const outFile = new File([wavBlob], outName, {
      type: 'audio/wav',
      lastModified: Date.now(),
    });

    return {
      file: outFile,
      category: 'audio',
      beforeBytes: file.size,
      afterBytes: outFile.size,
      sampleRate: decoded.sampleRate,
      channels: decoded.numberOfChannels,
      durationSeconds: decoded.duration,
      formatLabel: 'WAV PCM 16-bit non compressé',
    };
  } finally {
    await audioCtx.close().catch(() => {});
  }
}

export async function bundleFilesToUncompressedZip(
  files: readonly File[],
  archiveName?: string
): Promise<ConvertedOutput> {
  if (files.length === 0) {
    throw new Error('Sélectionnez au moins un fichier à archiver.');
  }

  const beforeBytes = files.reduce((sum, f) => sum + f.size, 0);
  const rawName = (archiveName || '').trim();
  const baseName =
    rawName.length > 0
      ? rawName.toLowerCase().endsWith('.zip')
        ? rawName
        : `${rawName}.zip`
      : files.length === 1
        ? buildConvertedFilename(files[0].name, 'zip')
        : 'Sharea_Archive_Brute.zip';

  const { blob, filename } = await createUncompressedZip(
    files.map((f) => ({ name: f.name, blob: f })),
    baseName
  );

  const outFile = new File([blob], filename, {
    type: 'application/zip',
    lastModified: Date.now(),
  });

  return {
    file: outFile,
    category: 'zip',
    beforeBytes,
    afterBytes: outFile.size,
    fileCount: files.length,
    formatLabel: 'ZIP brute (0 % compression • STORE)',
  };
}
