import test from 'node:test';
import assert from 'node:assert/strict';
import { GetObjectCommand, HeadObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import {
  buildCloudShareUrl,
  computeCloudPinCommitment,
  parseCloudShareParams,
  parseCloudUrlFromInput,
} from './cloudClient';
import { generateEncryptionKey } from './crypto';
import {
  DOWNLOAD_URL_TTL_SECONDS,
  MAX_CLOUD_UPLOAD_BYTES,
  UPLOAD_URL_TTL_SECONDS,
  handleCloudPost,
  isValidCloudFileId,
  sanitizeDownloadFilename,
} from '../../functions/api/cloud';

const MOCK_ENV = {
  R2_ENDPOINT: 'https://account123.r2.cloudflarestorage.com',
  R2_ACCESS_KEY_ID: 'test-access-key',
  R2_SECRET_ACCESS_KEY: 'test-secret-key',
  R2_BUCKET_NAME: 'rawdrop-bucket',
};

test('buildCloudShareUrl and parseCloudShareParams preserve name, size, pinHash, and #key fragment', async () => {
  const { keyBase64Url } = await generateEncryptionKey();
  const pinHash = await computeCloudPinCommitment('Ab34Cd56', '4829');

  const url = buildCloudShareUrl('https://rawdrop.pages.dev/', 'Ab34Cd56', 'IMG_2048.HEIC', {
    size: 18432000,
    mimeType: 'image/heic',
    encryptionKey: keyBase64Url,
    pinHash,
    selfDestruct: true,
    exifStripped: true,
    sha256: '0123456789abcdef0123456789abcdef',
  });

  assert.ok(url.startsWith('https://rawdrop.pages.dev/?cloud=Ab34Cd56'));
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
  const req = new Request('https://rawdrop.pages.dev/api/cloud', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'get-upload-url', size: 1024, fileName: 'test.heic' }),
  });

  const res = await handleCloudPost(req, {});
  assert.equal(res.status, 503);
  const data = (await res.json()) as { simulationFallback?: boolean };
  assert.equal(data.simulationFallback, true);
});

test('functions/api/cloud get-upload-url enforces 2 Go limit and signs 15-min PutObjectCommand', async () => {
  const oversizedReq = new Request('https://rawdrop.pages.dev/api/cloud', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'get-upload-url',
      size: MAX_CLOUD_UPLOAD_BYTES + 1,
      fileName: 'huge.mov',
    }),
  });

  const oversizedRes = await handleCloudPost(oversizedReq, MOCK_ENV, {
    createS3Client: () => ({ send: async () => ({}) }),
    signUrl: async () => 'https://signed.example/put',
  });
  assert.equal(oversizedRes.status, 400);

  let capturedCommand: PutObjectCommand | null = null;
  let capturedTtl = 0;

  const validReq = new Request('https://rawdrop.pages.dev/api/cloud', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'get-upload-url',
      size: MAX_CLOUD_UPLOAD_BYTES,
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
      return 'https://account123.r2.cloudflarestorage.com/rawdrop-bucket/transfers/Ab12Cd34?sig=ok';
    },
  });

  assert.equal(validRes.status, 200);
  const body = (await validRes.json()) as { uploadUrl: string; fileId: string };
  assert.equal(body.fileId, 'Ab12Cd34');
  assert.ok(body.uploadUrl.startsWith('https://account123.r2.cloudflarestorage.com/'));
  assert.equal(capturedTtl, UPLOAD_URL_TTL_SECONDS);
  const verifiedPut = capturedCommand as PutObjectCommand | null;
  assert.ok(verifiedPut instanceof PutObjectCommand);
  assert.equal(verifiedPut.input.Bucket, 'rawdrop-bucket');
  assert.equal(verifiedPut.input.Key, 'transfers/Ab12Cd34');
});

test('functions/api/cloud get-download-url checks HeadObject, handles 404, sanitizes filename, and signs 1h GetObjectCommand', async () => {
  // Path traversal fileId must be rejected cleanly
  assert.equal(isValidCloudFileId('../secret'), false);
  const badIdReq = new Request('https://rawdrop.pages.dev/api/cloud', {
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
  const missingReq = new Request('https://rawdrop.pages.dev/api/cloud', {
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

  // Existing object returns 1-hour presigned URL with attachment disposition
  let sawHead = false;
  let capturedGet: GetObjectCommand | null = null;
  let capturedTtl = 0;

  assert.equal(sanitizeDownloadFilename('../../bad";\r\nphoto.heic'), 'bad____photo.heic');

  const okReq = new Request('https://rawdrop.pages.dev/api/cloud', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'get-download-url',
      fileId: 'Ab12Cd34',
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
      return 'https://account123.r2.cloudflarestorage.com/rawdrop-bucket/transfers/Ab12Cd34?get=ok';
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
  assert.equal(okData.fileId, 'Ab12Cd34');
  assert.equal(okData.fileName, 'Vacances_iPhone.HEIC');
  assert.equal(okData.size, 4200000);
});
