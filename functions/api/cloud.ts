import {
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export const MAX_CLOUD_UPLOAD_BYTES = 2147483648; // Exact 2 Go (2 * 1024^3 bytes)
export const UPLOAD_URL_TTL_SECONDS = 900; // 15 minutes
export const DOWNLOAD_URL_TTL_SECONDS = 3600; // 1 hour

const FILE_ID_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';

export interface CloudEnv {
  R2_ENDPOINT?: string;
  R2_ACCESS_KEY_ID?: string;
  R2_SECRET_ACCESS_KEY?: string;
  R2_BUCKET_NAME?: string;
}

export interface R2Config {
  endpoint: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucketName: string;
}

export interface PagesFunctionContext {
  request: Request;
  env?: CloudEnv;
}

export interface S3LikeClient {
  send(command: unknown): Promise<unknown>;
}

export type SignedUrlGenerator = (
  client: S3LikeClient,
  command: PutObjectCommand | GetObjectCommand,
  options: { expiresIn: number }
) => Promise<string>;

const JSON_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: JSON_HEADERS,
  });
}

function isNonEmptyEnv(value: string | undefined): value is string {
  if (!value) return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('MY_') || trimmed === 'undefined' || trimmed === 'null') {
    return false;
  }
  return true;
}

export function readR2Config(env?: CloudEnv): R2Config | null {
  const procEnv: CloudEnv | undefined =
    typeof process !== 'undefined' && process.env ? (process.env as CloudEnv) : undefined;

  const endpoint = env?.R2_ENDPOINT ?? procEnv?.R2_ENDPOINT;
  const accessKeyId = env?.R2_ACCESS_KEY_ID ?? procEnv?.R2_ACCESS_KEY_ID;
  const secretAccessKey = env?.R2_SECRET_ACCESS_KEY ?? procEnv?.R2_SECRET_ACCESS_KEY;
  const bucketName = env?.R2_BUCKET_NAME ?? procEnv?.R2_BUCKET_NAME;

  if (
    !isNonEmptyEnv(endpoint) ||
    !isNonEmptyEnv(accessKeyId) ||
    !isNonEmptyEnv(secretAccessKey) ||
    !isNonEmptyEnv(bucketName)
  ) {
    return null;
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(endpoint.trim());
  } catch {
    return null;
  }

  if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
    return null;
  }

  return {
    endpoint: parsedUrl.origin,
    accessKeyId: accessKeyId.trim(),
    secretAccessKey: secretAccessKey.trim(),
    bucketName: bucketName.trim(),
  };
}

export function generateCloudFileId(length = 8): string {
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += FILE_ID_ALPHABET[bytes[i] % FILE_ID_ALPHABET.length];
  }
  return out;
}

export function isValidCloudFileId(fileId: unknown): fileId is string {
  return typeof fileId === 'string' && /^[a-zA-Z0-9_-]{6,32}$/.test(fileId.trim());
}

export function sanitizeFileName(name: unknown): string {
  if (typeof name !== 'string') return 'sharea-file';
  const cleaned = name
    .replace(/[\x00-\x1F\x7F\r\n"'/\\;]/g, '')
    .trim()
    .slice(0, 150);

  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return 'sharea-file';
  }
  return cleaned;
}

export function sanitizeContentType(rawType: unknown): string {
  if (typeof rawType !== 'string') return 'application/octet-stream';
  const cleaned = rawType.split(';')[0].trim().toLowerCase();
  if (/^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/.test(cleaned)) {
    return cleaned;
  }
  return 'application/octet-stream';
}

export function toR2ObjectKey(fileId: string): string {
  return `transfers/${fileId.trim()}`;
}

export interface CloudHandlerDependencies {
  createS3Client?: (config: R2Config) => S3LikeClient;
  signUrl?: SignedUrlGenerator;
  generateId?: (length?: number) => string;
}

export function defaultCreateS3Client(config: R2Config): S3LikeClient {
  return new S3Client({
    region: 'auto',
    endpoint: config.endpoint,
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
  });
}

function defaultSignUrl(
  client: S3LikeClient,
  command: PutObjectCommand | GetObjectCommand,
  options: { expiresIn: number }
): Promise<string> {
  return getSignedUrl(client as S3Client, command, options);
}

function isNotFoundS3Error(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const candidate = err as {
    name?: string;
    Code?: string;
    $metadata?: { httpStatusCode?: number };
  };
  return (
    candidate.name === 'NotFound' ||
    candidate.name === 'NoSuchKey' ||
    candidate.Code === 'NotFound' ||
    candidate.Code === 'NoSuchKey' ||
    candidate.$metadata?.httpStatusCode === 404
  );
}

export async function handleCloudPost(
  request: Request,
  env?: CloudEnv,
  deps: CloudHandlerDependencies = {}
): Promise<Response> {
  const config = readR2Config(env);
  if (!config) {
    return jsonResponse(
      {
        error: 'Variables Cloudflare R2 non configurées sur cet environnement.',
        simulationFallback: true,
      },
      503
    );
  }

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return jsonResponse({ error: 'Corps JSON invalide.' }, 400);
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'Requête JSON malformée.' }, 400);
  }

  const action = body.action;
  const s3 = (deps.createS3Client ?? defaultCreateS3Client)(config);
  const signUrl = deps.signUrl ?? defaultSignUrl;
  const generateId = deps.generateId ?? generateCloudFileId;

  if (action === 'get-upload-url') {
    const fileSize = body.fileSize;
    if (
      typeof fileSize !== 'number' ||
      !Number.isFinite(fileSize) ||
      !Number.isInteger(fileSize) ||
      fileSize <= 0
    ) {
      return jsonResponse(
        { error: 'Paramètre fileSize manquant ou invalide (entier positif requis).' },
        400
      );
    }

    if (fileSize > MAX_CLOUD_UPLOAD_BYTES) {
      return jsonResponse(
        {
          error: 'Taille maximale dépassée : le mode Lien Cloud 24h est limité à 2 Go (2 147 483 648 octets).',
        },
        400
      );
    }

    const fileId = generateId(8);
    const objectKey = toR2ObjectKey(fileId);
    const contentType = sanitizeContentType(body.contentType);

    try {
      const command = new PutObjectCommand({
        Bucket: config.bucketName,
        Key: objectKey,
        ContentLength: fileSize,
        ContentType: contentType,
      });

      const uploadUrl = await signUrl(s3, command, {
        expiresIn: UPLOAD_URL_TTL_SECONDS,
      });

      return jsonResponse({
        uploadUrl,
        fileId,
        expiresInSeconds: UPLOAD_URL_TTL_SECONDS,
      });
    } catch {
      return jsonResponse(
        { error: 'Impossible de signer l’URL d’envoi Cloudflare R2.' },
        500
      );
    }
  }

  if (action === 'get-download-url') {
    const rawFileId = body.fileId;
    if (!isValidCloudFileId(rawFileId)) {
      return jsonResponse({ error: 'Identifiant fileId invalide.' }, 400);
    }

    const fileId = rawFileId.trim();
    const objectKey = toR2ObjectKey(fileId);
    const fileName = sanitizeFileName(body.fileName);

    let headResult: { ContentLength?: number; ContentType?: string } | undefined;
    try {
      headResult = (await s3.send(
        new HeadObjectCommand({
          Bucket: config.bucketName,
          Key: objectKey,
        })
      )) as { ContentLength?: number; ContentType?: string } | undefined;
    } catch (err) {
      if (isNotFoundS3Error(err)) {
        return jsonResponse(
          { error: 'Ce fichier n’existe plus ou a expiré (rétention 24h).' },
          404
        );
      }
      return jsonResponse(
        { error: 'Erreur lors de la vérification du fichier sur Cloudflare R2.' },
        500
      );
    }

    try {
      const command = new GetObjectCommand({
        Bucket: config.bucketName,
        Key: objectKey,
        ResponseContentDisposition: `attachment; filename="${fileName}"`,
      });

      const downloadUrl = await signUrl(s3, command, {
        expiresIn: DOWNLOAD_URL_TTL_SECONDS,
      });

      return jsonResponse({
        downloadUrl,
        fileId,
        fileName,
        size: typeof headResult?.ContentLength === 'number' ? headResult.ContentLength : null,
        contentType: headResult?.ContentType ?? 'application/octet-stream',
        expiresInSeconds: DOWNLOAD_URL_TTL_SECONDS,
      });
    } catch {
      return jsonResponse(
        { error: 'Impossible de signer l’URL de téléchargement Cloudflare R2.' },
        500
      );
    }
  }

  return jsonResponse({ error: 'Action non supportée. Utilisez get-upload-url ou get-download-url.' }, 400);
}

export async function onRequestOptions(): Promise<Response> {
  return new Response(null, { status: 204, headers: JSON_HEADERS });
}

export async function onRequestPost(context: PagesFunctionContext): Promise<Response> {
  return handleCloudPost(context.request, context.env);
}

export async function onRequest(context: PagesFunctionContext): Promise<Response> {
  if (context.request.method === 'OPTIONS') {
    return onRequestOptions();
  }
  if (context.request.method === 'POST') {
    return onRequestPost(context);
  }
  return jsonResponse({ error: 'Méthode HTTP non autorisée. Utilisez POST.' }, 405);
}
