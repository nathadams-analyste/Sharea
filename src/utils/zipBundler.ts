import JSZip from 'jszip';

export interface ZipSourceEntry {
  name: string;
  blob: Blob;
}

/**
 * Bundles multiple original files into a single .ZIP archive using STORE (0% compression)
 * so metadata, EXIF, and original media bitstreams remain completely untouched.
 */
export async function createUncompressedZip(
  entries: readonly ZipSourceEntry[],
  archiveName = 'RawDrop_Transfer.zip'
): Promise<{ blob: Blob; filename: string }> {
  const zip = new JSZip();
  const usedNames = new Map<string, number>();

  for (const entry of entries) {
    let targetName = entry.name;
    const seenCount = usedNames.get(targetName) ?? 0;
    if (seenCount > 0) {
      const dotIdx = targetName.lastIndexOf('.');
      if (dotIdx > 0) {
        targetName = `${targetName.slice(0, dotIdx)}_${seenCount}${targetName.slice(dotIdx)}`;
      } else {
        targetName = `${targetName}_${seenCount}`;
      }
    }
    usedNames.set(entry.name, seenCount + 1);

    const buffer = await entry.blob.arrayBuffer();
    zip.file(targetName, buffer, {
      compression: 'STORE',
      binary: true,
    });
  }

  const zipBlob = await zip.generateAsync({
    type: 'blob',
    compression: 'STORE',
  });

  return {
    blob: zipBlob,
    filename: archiveName,
  };
}
