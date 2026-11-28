import test from 'node:test';
import assert from 'node:assert/strict';
import { GetObjectCommand, HeadObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import {
  buildCloudShareUrl,
  computeCloudPinCommitment,
  parseCloudShareParams,
  parseCloudUrlFromInput,
  uploadBlobWithProgress,
} from './cloudClient';
import { generateEncryptionKey } from './crypto';
import {
  DOWNLOAD_URL_TTL_SECONDS,
  MAX_CLOUD_UPLOAD_BYTES,
  UPLOAD_URL_TTL_SECONDS,
  defaultCreateS3Client,
  handleCloudPost,
  isValidCloudFileId,
  sanitizeFileName,
} from '../../functions/api/cloud';

const MOCK_ENV = {
  R2_ENDPOINT: 'https://account123.r2.cloudflarestorage.com',
  R2_ACCESS_KEY_ID: 'test-access-key',
  R2_SECRET_ACCESS_KEY: 'test-secret-key',
  R2_BUCKET_NAME: 'sharea-bucket',
};

test('buildCloudShareUrl and parseCloudShareParams preserve name, size, pinHash, and #key fragment', async () => {
  const { keyBase64Url } = await generateEncryptionKey();
  const pinHash = await computeCloudPinCommitment('Ab34Cd56', '4829');

  const url = buildCloudShareUrl('https://sharea.pages.dev/', 'Ab34Cd56', 'IMG_2048.HEIC', {
    size: 18432000,
    mimeType: 'image/heic',
    encryptionKey: keyBase64Url,
    pinHash,
    selfDestruct: true,
    exifStripped: true,
    sha256: '0123456789abcdef0123456789abcdef',
  });

  assert.ok(url.startsWith('https://sharea.pages.dev/?cloud=Ab34Cd56'));
  assert.ok(url.includes('name=IMG_2048.HEIC'));
  assert.ok(url.endsWith(`#key=${keyBase64Url}`));
  // Plaintext PIN must never appear in the generated share URL
  assert.ok(!url.includes('4829'));

  const parsed = parseCloudUrlFromInput(url);
  assert.ok(parsed);
  assert.equal(parsed.fileId, 'Ab34Cd56');
  assert.equal(parsed.fileName, 'IMG_2048.HEIC');
  assert.equal(parsed.size, 18432000);
  assert.equal(parsed.mimeType, 'image/heic');
  assert.equal(parsed.pinHash, pinHash);
  assert.equal(parsed.selfDestruct, true);
  assert.equal(parsed.exifStripped, true);
  assert.equal(parsed.encryptionKey, keyBase64Url);

  const parsedDirect = parseCloudShareParams('?cloud=Xy98Zw76&name=clip.mov', '');
  assert.ok(parsedDirect);
  assert.equal(parsedDirect.fileId, 'Xy98Zw76');
  assert.equal(parsedDirect.fileName, 'clip.mov');
  assert.equal(parsedDirect.encryptionKey, null);
});

test('functions/api/cloud returns 503 simulationFallback when R2 env vars are absent', async () => {
  const req = new Request('https://sharea.pages.dev/api/cloud', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'get-upload-url', fileSize: 1024, fileName: 'test.heic' }),
  });

  const res = await handleCloudPost(req, {});
  assert.equal(res.status, 503);
  const data = (await res.json()) as { simulationFallback?: boolean };
  assert.equal(data.simulationFallback, true);
});

test('functions/api/cloud get-upload-url validates fileSize strictly, locks ContentLength, and signs 15-min PutObjectCommand', async () => {
  const invalidPayloads = [
    { action: 'get-upload-url', fileName: 'missing_size.mov' },
    { action: 'get-upload-url', fileSize: 0, fileName: 'zero.mov' },
    { action: 'get-upload-url', fileSize: -5, fileName: 'neg.mov' },
    { action: 'get-upload-url', fileSize: 12.5, fileName: 'float.mov' },
    { action: 'get-upload-url', fileSize: '1024', fileName: 'str.mov' },
    { action: 'get-upload-url', fileSize: MAX_CLOUD_UPLOAD_BYTES + 1, fileName: 'huge.mov' },
  ];

  for (const payload of invalidPayloads) {
    const badReq = new Request('https://sharea.pages.dev/api/cloud', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const badRes = await handleCloudPost(badReq, MOCK_ENV, {
      createS3Client: () => ({ send: async () => ({}) }),
      signUrl: async () => 'https://signed.example/put',
    });
    assert.equal(badRes.status, 400);
  }

  let capturedCommand: PutObjectCommand | null = null;
  let capturedTtl = 0;

  const validReq = new Request('https://sharea.pages.dev/api/cloud', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'get-upload-url',
      fileSize: MAX_CLOUD_UPLOAD_BYTES,
      fileName: 'RAW_PHOTO.DNG',
      contentType: 'application/octet-stream',
    }),
  });

  const validRes = await handleCloudPost(validReq, MOCK_ENV, {
    createS3Client: () => ({ send: async () => ({}) }),
    generateId: () => 'Ab12Cd34',
    signUrl: async (_client, command, opts) => {
      capturedCommand = command as PutObjectCommand;
      capturedTtl = opts.expiresIn;
      return 'https://account123.r2.cloudflarestorage.com/sharea-bucket/transfers/Ab12Cd34?sig=ok';
    },
  });

  assert.equal(validRes.status, 200);
  const body = (await validRes.json()) as { uploadUrl: string; fileId: string };
  assert.equal(body.fileId, 'Ab12Cd34');
  assert.ok(body.uploadUrl.startsWith('https://account123.r2.cloudflarestorage.com/'));
  assert.equal(capturedTtl, UPLOAD_URL_TTL_SECONDS);
  const verifiedPut = capturedCommand as PutObjectCommand | null;
  assert.ok(verifiedPut instanceof PutObjectCommand);
  assert.equal(verifiedPut.input.Bucket, 'sharea-bucket');
  assert.equal(verifiedPut.input.Key, 'transfers/Ab12Cd34');
  assert.equal(verifiedPut.input.ContentLength, undefined);
  assert.equal(verifiedPut.input.ContentType, undefined);
});

test('functions/api/cloud get-download-url checks fileId regex, HeadObject, handles 404, sanitizes filename, and signs 1h GetObjectCommand', async () => {
  // Path traversal and out-of-range fileId must be rejected cleanly
  assert.equal(isValidCloudFileId('../secret'), false);
  assert.equal(isValidCloudFileId('abc'), false);
  assert.equal(isValidCloudFileId('a'.repeat(33)), false);
  assert.equal(isValidCloudFileId('Ab12_Cd-34'), true);

  const badIdReq = new Request('https://sharea.pages.dev/api/cloud', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'get-download-url', fileId: '../secret', fileName: 'x.jpg' }),
  });
  const badIdRes = await handleCloudPost(badIdReq, MOCK_ENV, {
    createS3Client: () => ({ send: async () => ({}) }),
    signUrl: async () => 'https://signed.example/get',
  });
  assert.equal(badIdRes.status, 400);

  // Missing object in R2 returns 404
  const missingReq = new Request('https://sharea.pages.dev/api/cloud', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'get-download-url', fileId: 'Ab12Cd34', fileName: 'photo.heic' }),
  });
  const missingRes = await handleCloudPost(missingReq, MOCK_ENV, {
    createS3Client: () => ({
      send: async () => {
        const err = new Error('NotFound') as Error & { name: string };
        err.name = 'NotFound';
        throw err;
      },
    }),
    signUrl: async () => 'https://signed.example/get',
  });
  assert.equal(missingRes.status, 404);

  // Sanitize filename strips control/newline/quotes/slashes/semicolon, caps at 150 chars, defaults to sharea-file
  assert.equal(sanitizeFileName('../../bad";\r\nphoto.heic'), '....badphoto.heic');
  assert.equal(sanitizeFileName('"\r\n/\\;\x00'), 'sharea-file');
  assert.equal(sanitizeFileName('a'.repeat(200)).length, 150);

  let sawHead = false;
  let capturedGet: GetObjectCommand | null = null;
  let capturedTtl = 0;

  const okReq = new Request('https://sharea.pages.dev/api/cloud', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'get-download-url',
      fileId: 'Ab12_Cd-34',
      fileName: 'Vacances_iPhone.HEIC',
    }),
  });
  const okRes = await handleCloudPost(okReq, MOCK_ENV, {
    createS3Client: () => ({
      send: async (cmd: unknown) => {
        if (cmd instanceof HeadObjectCommand) {
          sawHead = true;
          return { ContentLength: 4200000, ContentType: 'application/octet-stream' };
        }
        return {};
      },
    }),
    signUrl: async (_client, cmd, opts) => {
      capturedGet = cmd as GetObjectCommand;
      capturedTtl = opts.expiresIn;
      return 'https://account123.r2.cloudflarestorage.com/sharea-bucket/transfers/Ab12_Cd-34?get=ok';
    },
  });

  assert.equal(okRes.status, 200);
  assert.equal(sawHead, true);
  assert.equal(capturedTtl, DOWNLOAD_URL_TTL_SECONDS);
  const verifiedGet = capturedGet as GetObjectCommand | null;
  assert.ok(verifiedGet instanceof GetObjectCommand);
  assert.equal(
    verifiedGet.input.ResponseContentDisposition,
    'attachment; filename="Vacances_iPhone.HEIC"'
  );

  const okData = (await okRes.json()) as {
    downloadUrl: string;
    fileId: string;
    fileName: string;
    size: number;
  };
  assert.equal(okData.fileId, 'Ab12_Cd-34');
  assert.equal(okData.fileName, 'Vacances_iPhone.HEIC');
  assert.equal(okData.size, 4200000);
});

test('functions/api/cloud S3Client uses forcePathStyle and disables automatic CRC32/header constraints on presigned PutObjectCommand', async () => {
  const s3Client = defaultCreateS3Client({
    endpoint: MOCK_ENV.R2_ENDPOINT,
    accessKeyId: MOCK_ENV.R2_ACCESS_KEY_ID,
    secretAccessKey: MOCK_ENV.R2_SECRET_ACCESS_KEY,
    bucketName: MOCK_ENV.R2_BUCKET_NAME,
  }) as unknown as {
    config: {
      forcePathStyle?: boolean;
      requestChecksumCalculation?: () => Promise<string>;
      responseChecksumValidation?: () => Promise<string>;
    };
  };

  assert.equal(s3Client.config.forcePathStyle, true);
  assert.equal(await s3Client.config.requestChecksumCalculation?.(), 'WHEN_REQUIRED');
  assert.equal(await s3Client.config.responseChecksumValidation?.(), 'WHEN_REQUIRED');

  const req = new Request('https://sharea.pages.dev/api/cloud', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'get-upload-url',
      fileSize: 4096,
      fileName: 'photo.heic',
      contentType: 'application/octet-stream',
    }),
  });

  const res = await handleCloudPost(req, MOCK_ENV, {
    generateId: () => 'Zy98Xw76',
  });
  assert.equal(res.status, 200);
  const data = (await res.json()) as { uploadUrl: string; fileId: string };
  assert.equal(data.fileId, 'Zy98Xw76');

  const signedUrl = new URL(data.uploadUrl);
  assert.equal(signedUrl.pathname, '/sharea-bucket/transfers/Zy98Xw76');
  assert.equal(signedUrl.searchParams.get('X-Amz-SignedHeaders'), 'host');
  assert.equal(signedUrl.searchParams.has('x-amz-checksum-crc32'), false);
  assert.equal(signedUrl.searchParams.has('x-amz-sdk-checksum-algorithm'), false);
  assert.ok(signedUrl.searchParams.has('X-Amz-Signature'));
});

test('uploadBlobWithProgress sends XHR PUT without calling setRequestHeader', async () => {
  const originalXHR = (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest;
  const headerCalls: Array<[string, string]> = [];
  let openedMethod = '';
  let openedUrl = '';
  let sentBody: unknown = null;

  class MockXMLHttpRequest {
    status = 200;
    upload: { onprogress: ((e: { lengthComputable: boolean; loaded: number; total: number }) => void) | null } = {
      onprogress: null,
    };
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    onabort: (() => void) | null = null;

    open(method: string, url: string) {
      openedMethod = method;
      openedUrl = url;
    }

    setRequestHeader(name: string, value: string) {
      headerCalls.push([name, value]);
    }

    send(body: unknown) {
      sentBody = body;
      this.upload.onprogress?.({ lengthComputable: true, loaded: 10, total: 10 });
      this.onload?.();
    }
  }

  (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest = MockXMLHttpRequest;
  try {
    const payload = new Blob([new Uint8Array([1, 2, 3])], { type: 'application/octet-stream' });
    await uploadBlobWithProgress(
      'https://account123.r2.cloudflarestorage.com/sharea-bucket/transfers/Zy98Xw76?X-Amz-Signature=ok',
      payload,
      'application/octet-stream',
      () => {}
    );
    assert.equal(openedMethod, 'PUT');
    assert.ok(openedUrl.includes('/sharea-bucket/transfers/Zy98Xw76'));
    assert.equal(headerCalls.length, 0);
    assert.equal(sentBody, payload);
  } finally {
    (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest = originalXHR;
  }
});
