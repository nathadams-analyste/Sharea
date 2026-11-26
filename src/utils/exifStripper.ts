const METADATA_SUPPORTED_EXTS = new Set(['JPG', 'JPEG', 'PNG', 'WEBP']);

export function isMetadataStrippableImage(filename: string, mimeType: string): boolean {
  const mime = mimeType.toLowerCase();
  if (mime === 'image/jpeg' || mime === 'image/jpg' || mime === 'image/png' || mime === 'image/webp') {
    return true;
  }
  const dotIdx = filename.lastIndexOf('.');
  if (dotIdx <= 0) return false;
  const ext = filename.slice(dotIdx + 1).toUpperCase();
  return METADATA_SUPPORTED_EXTS.has(ext);
}

/**
 * Strips EXIF (APP1), XMP (APP1), IPTC (APP13), and COM segments from a JPEG byte stream
 * without re-encoding or altering pixel DCT blocks or color profiles (APP2 ICC).
 */
export function stripJpegMetadataBytes(bytes: Uint8Array): Uint8Array {
  if (bytes.byteLength < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return bytes;
  }

  const out: Uint8Array[] = [bytes.slice(0, 2)]; // Keep SOI (0xFFD8)
  let offset = 2;

  while (offset + 1 < bytes.byteLength) {
    if (bytes[offset] !== 0xff) {
      // Unexpected framing; return untouched remaining payload safely
      out.push(bytes.slice(offset));
      return concatChunks(out);
    }

    // Skip fill bytes (0xFF padding)
    while (offset < bytes.byteLength && bytes[offset] === 0xff) {
      offset += 1;
    }
    if (offset >= bytes.byteLength) break;

    const marker = bytes[offset];
    offset += 1;

    // Standalone markers without length field (TEM 0x01, RST0..7 0xD0..0xD7, EOI 0xD9)
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0xd9) {
      out.push(new Uint8Array([0xff, marker]));
      if (marker === 0xd9) {
        if (offset < bytes.byteLength) {
          out.push(bytes.slice(offset));
        }
        break;
      }
      continue;
    }

    // Start Of Scan (0xDA): header + entropy-coded image data through EOI
    if (marker === 0xda) {
      out.push(new Uint8Array([0xff, marker]));
      out.push(bytes.slice(offset));
      break;
    }

    if (offset + 1 >= bytes.byteLength) {
      out.push(new Uint8Array([0xff, marker]));
      out.push(bytes.slice(offset));
      break;
    }

    const segmentLength = (bytes[offset] << 8) | bytes[offset + 1];
    if (segmentLength < 2 || offset + segmentLength > bytes.byteLength) {
      out.push(new Uint8Array([0xff, marker]));
      out.push(bytes.slice(offset));
      break;
    }

    // Strip APP1 (0xE1: EXIF / GPS / XMP), APP13 (0xED: IPTC), COM (0xFE)
    const shouldStrip = marker === 0xe1 || marker === 0xed || marker === 0xfe;
    if (!shouldStrip) {
      out.push(new Uint8Array([0xff, marker]));
      out.push(bytes.slice(offset, offset + segmentLength));
    }

    offset += segmentLength;
  }

  return concatChunks(out);
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const STRIPPED_PNG_CHUNKS = new Set(['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME']);

/**
 * Strips eXIf, tEXt, zTXt, iTXt, and tIME chunks from a PNG byte stream
 * while keeping image headers (IHDR), color chunks (iCCP/sRGB), and IDAT pixels untouched.
 */
export function stripPngMetadataBytes(bytes: Uint8Array): Uint8Array {
  if (bytes.byteLength < 8) return bytes;
  for (let i = 0; i < 8; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) return bytes;
  }

  const out: Uint8Array[] = [bytes.slice(0, 8)];
  let offset = 8;

  while (offset + 12 <= bytes.byteLength) {
    const view = new DataView(bytes.buffer, bytes.byteOffset + offset, 8);
    const length = view.getUint32(0, false);
    const totalChunkSize = 12 + length;

    if (offset + totalChunkSize > bytes.byteLength) {
      out.push(bytes.slice(offset));
      break;
    }

    const type = String.fromCharCode(
      bytes[offset + 4],
      bytes[offset + 5],
      bytes[offset + 6],
      bytes[offset + 7]
    );

    if (!STRIPPED_PNG_CHUNKS.has(type)) {
      out.push(bytes.slice(offset, offset + totalChunkSize));
    }

    offset += totalChunkSize;
    if (type === 'IEND') break;
  }

  return concatChunks(out);
}

/**
 * Strips EXIF and XMP RIFF chunks from a WebP byte stream while preserving VP8/VP8L/VP8X pixels.
 */
export function stripWebpMetadataBytes(bytes: Uint8Array): Uint8Array {
  if (bytes.byteLength < 12) return bytes;
  const riff = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  const webp = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
  if (riff !== 'RIFF' || webp !== 'WEBP') return bytes;

  const keptChunks: Uint8Array[] = [];
  let offset = 12;

  while (offset + 8 <= bytes.byteLength) {
    const fourCC = String.fromCharCode(
      bytes[offset],
      bytes[offset + 1],
      bytes[offset + 2],
      bytes[offset + 3]
    );
    const chunkSize = new DataView(bytes.buffer, bytes.byteOffset + offset + 4, 4).getUint32(0, true);
    const paddedSize = chunkSize + (chunkSize % 2);
    const totalChunkSize = 8 + paddedSize;

    if (offset + totalChunkSize > bytes.byteLength) {
      keptChunks.push(bytes.slice(offset));
      break;
    }

    if (fourCC !== 'EXIF' && fourCC !== 'XMP ') {
      keptChunks.push(bytes.slice(offset, offset + totalChunkSize));
    }

    offset += totalChunkSize;
  }

  const bodySize = keptChunks.reduce((sum, c) => sum + c.byteLength, 0);
  const result = new Uint8Array(12 + bodySize);
  result.set(bytes.slice(0, 12), 0);
  new DataView(result.buffer).setUint32(4, 4 + bodySize, true);

  let writePos = 12;
  for (const chunk of keptChunks) {
    result.set(chunk, writePos);
    writePos += chunk.byteLength;
  }
  return result;
}

function concatChunks(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, c) => sum + c.byteLength, 0);
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

export async function stripImageFileMetadata(
  file: File
): Promise<{ blob: Blob; stripped: boolean; size: number }> {
  const nameLower = file.name.toLowerCase();
  const mimeLower = file.type.toLowerCase();

  if (!isMetadataStrippableImage(file.name, file.type)) {
    return { blob: file, stripped: false, size: file.size };
  }

  const rawBuffer = await file.arrayBuffer();
  const rawBytes = new Uint8Array(rawBuffer);

  let cleanedBytes: Uint8Array = rawBytes;
  if (mimeLower === 'image/jpeg' || mimeLower === 'image/jpg' || nameLower.endsWith('.jpg') || nameLower.endsWith('.jpeg')) {
    cleanedBytes = stripJpegMetadataBytes(rawBytes);
  } else if (mimeLower === 'image/png' || nameLower.endsWith('.png')) {
    cleanedBytes = stripPngMetadataBytes(rawBytes);
  } else if (mimeLower === 'image/webp' || nameLower.endsWith('.webp')) {
    cleanedBytes = stripWebpMetadataBytes(rawBytes);
  }

  const normalizedBuffer = new Uint8Array(cleanedBytes).buffer;
  const cleanedBlob = new Blob([normalizedBuffer], {
    type: file.type || 'application/octet-stream',
  });

  return {
    blob: cleanedBlob,
    stripped: true,
    size: cleanedBlob.size,
  };
}
