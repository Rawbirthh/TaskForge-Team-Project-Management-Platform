import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { createReadStream, createWriteStream, promises as fs } from 'node:fs';
import path from 'node:path';
import { env } from '../config/env.js';
import { AppError } from '../errors/app-error.js';

export type StorageProviderName = 'local' | 's3';

export interface StoredObjectHead {
  exists: boolean;
  sizeBytes?: number;
}

export interface UploadUrlResult {
  method: 'PUT';
  url: string;
  headers: Record<string, string>;
  expiresAt: string;
  token: string;
}

export interface DownloadUrlResult {
  method: 'GET';
  url: string;
  expiresAt: string;
  token: string;
}

export interface StorageProvider {
  readonly name: StorageProviderName;
  ensureReady(): Promise<void>;
  buildObjectKey(input: {
    workspaceId: string;
    projectId: string;
    taskId: string;
    attachmentId: string;
  }): string;
  getUploadUrl(input: {
    objectKey: string;
    contentType: string;
    sizeBytes: number;
    attachmentId: string;
  }): Promise<UploadUrlResult>;
  getDownloadUrl(input: {
    objectKey: string;
    fileName: string;
    contentType: string;
    attachmentId: string;
  }): Promise<DownloadUrlResult>;
  headObject(objectKey: string): Promise<StoredObjectHead>;
  deleteObject(objectKey: string): Promise<void>;
  writeObject(
    objectKey: string,
    source: NodeJS.ReadableStream,
    expectedSizeBytes: number,
  ): Promise<{ sizeBytes: number }>;
  putObject(objectKey: string, content: Buffer | string): Promise<{ sizeBytes: number }>;
  readObject(objectKey: string): Promise<NodeJS.ReadableStream>;
}

interface TokenPayload {
  aid: string;
  key: string;
  purpose: 'upload' | 'download';
  exp: number;
}

function base64url(input: Buffer | string): string {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input, 'utf8');
  return buf.toString('base64url');
}

function signToken(payload: TokenPayload): string {
  const body = base64url(JSON.stringify(payload));
  const sig = createHmac('sha256', env.JWT_ACCESS_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyStorageToken(token: string, purpose: 'upload' | 'download'): TokenPayload {
  const [body, sig] = token.split('.');
  if (!body || !sig) {
    throw new AppError(403, 'ATTACHMENT_TOKEN_INVALID', 'Attachment link is invalid or expired');
  }
  const expected = createHmac('sha256', env.JWT_ACCESS_SECRET).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new AppError(403, 'ATTACHMENT_TOKEN_INVALID', 'Attachment link is invalid or expired');
  }
  let payload: TokenPayload;
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as TokenPayload;
  } catch {
    throw new AppError(403, 'ATTACHMENT_TOKEN_INVALID', 'Attachment link is invalid or expired');
  }
  if (
    payload.purpose !== purpose ||
    !payload.aid ||
    !payload.key ||
    typeof payload.exp !== 'number'
  ) {
    throw new AppError(403, 'ATTACHMENT_TOKEN_INVALID', 'Attachment link is invalid or expired');
  }
  if (Date.now() >= payload.exp) {
    throw new AppError(403, 'ATTACHMENT_TOKEN_EXPIRED', 'Attachment link has expired');
  }
  return payload;
}

function safeJoin(root: string, objectKey: string): string {
  const normalizedKey = objectKey.replace(/\\/g, '/');
  if (normalizedKey.includes('..') || normalizedKey.startsWith('/')) {
    throw new AppError(400, 'INVALID_OBJECT_KEY', 'Invalid attachment key');
  }
  const full = path.resolve(root, ...normalizedKey.split('/'));
  const resolvedRoot = path.resolve(root);
  if (!full.startsWith(resolvedRoot + path.sep) && full !== resolvedRoot) {
    throw new AppError(400, 'INVALID_OBJECT_KEY', 'Invalid attachment key');
  }
  return full;
}

export class LocalStorageProvider implements StorageProvider {
  readonly name = 'local' as const;
  private readonly root: string;

  constructor() {
    this.root = path.resolve(process.cwd(), env.STORAGE_LOCAL_ROOT);
  }

  async ensureReady(): Promise<void> {
    await fs.mkdir(this.root, { recursive: true });
  }

  buildObjectKey(input: {
    workspaceId: string;
    projectId: string;
    taskId: string;
    attachmentId: string;
  }): string {
    const rand = randomBytes(16).toString('hex');
    return `workspaces/${input.workspaceId}/projects/${input.projectId}/tasks/${input.taskId}/attachments/${input.attachmentId}/${rand}`;
  }

  async getUploadUrl(input: {
    objectKey: string;
    contentType: string;
    sizeBytes: number;
    attachmentId: string;
  }): Promise<UploadUrlResult> {
    await Promise.resolve();
    const exp = Date.now() + env.ATTACHMENT_UPLOAD_TOKEN_TTL_SECONDS * 1000;
    const token = signToken({
      aid: input.attachmentId,
      key: input.objectKey,
      purpose: 'upload',
      exp,
    });
    return {
      method: 'PUT',
      url: '__LOCAL_UPLOAD__',
      headers: { 'Content-Type': 'application/octet-stream' },
      expiresAt: new Date(exp).toISOString(),
      token,
    };
  }

  async getDownloadUrl(input: {
    objectKey: string;
    fileName: string;
    contentType: string;
    attachmentId: string;
  }): Promise<DownloadUrlResult> {
    await Promise.resolve();
    const exp = Date.now() + env.ATTACHMENT_DOWNLOAD_TOKEN_TTL_SECONDS * 1000;
    const token = signToken({
      aid: input.attachmentId,
      key: input.objectKey,
      purpose: 'download',
      exp,
    });
    return {
      method: 'GET',
      url: '__LOCAL_DOWNLOAD__',
      expiresAt: new Date(exp).toISOString(),
      token,
    };
  }

  async headObject(objectKey: string): Promise<StoredObjectHead> {
    try {
      const stat = await fs.stat(safeJoin(this.root, objectKey));
      if (!stat.isFile()) return { exists: false };
      return { exists: true, sizeBytes: stat.size };
    } catch (err: unknown) {
      if (
        err &&
        typeof err === 'object' &&
        'code' in err &&
        (err as { code?: string }).code === 'ENOENT'
      ) {
        return { exists: false };
      }
      throw err;
    }
  }

  async deleteObject(objectKey: string): Promise<void> {
    try {
      await fs.unlink(safeJoin(this.root, objectKey));
    } catch (err: unknown) {
      if (
        err &&
        typeof err === 'object' &&
        'code' in err &&
        (err as { code?: string }).code === 'ENOENT'
      ) {
        return;
      }
      throw err;
    }
  }

  async writeObject(
    objectKey: string,
    source: NodeJS.ReadableStream,
    expectedSizeBytes: number,
  ): Promise<{ sizeBytes: number }> {
    const full = safeJoin(this.root, objectKey);
    await fs.mkdir(path.dirname(full), { recursive: true });
    const tmp = `${full}.tmp-${randomBytes(6).toString('hex')}`;
    let bytes = 0;
    try {
      await new Promise<void>((resolve, reject) => {
        const out = createWriteStream(tmp, { flags: 'wx' });
        source.on('data', (chunk: Buffer | string) => {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          bytes += buf.length;
          if (bytes > expectedSizeBytes) {
            (source as unknown as { destroy?: () => void }).destroy?.();
            out.destroy();
            reject(
              new AppError(
                400,
                'ATTACHMENT_SIZE_MISMATCH',
                'Uploaded file size exceeds declared size',
              ),
            );
          }
        });
        source.on('error', (err: unknown) => {
          out.destroy();
          reject(err instanceof Error ? err : new Error('Upload stream failed'));
        });
        out.on('error', (err: unknown) =>
          reject(err instanceof Error ? err : new Error('Write stream failed')),
        );
        out.on('finish', resolve);
        source.pipe(out);
      });
      if (bytes !== expectedSizeBytes) {
        throw new AppError(
          400,
          'ATTACHMENT_SIZE_MISMATCH',
          'Uploaded file size does not match declared size',
        );
      }
      await fs.rename(tmp, full);
      return { sizeBytes: bytes };
    } catch (err) {
      await fs.rm(tmp, { force: true }).catch(() => undefined);
      throw err;
    }
  }

  async putObject(objectKey: string, content: Buffer | string): Promise<{ sizeBytes: number }> {
    const full = safeJoin(this.root, objectKey);
    await fs.mkdir(path.dirname(full), { recursive: true });
    const tmp = `${full}.tmp-${randomBytes(6).toString('hex')}`;
    const buf = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
    await fs.writeFile(tmp, buf);
    await fs.rename(tmp, full);
    return { sizeBytes: buf.length };
  }

  async readObject(objectKey: string): Promise<NodeJS.ReadableStream> {
    const full = safeJoin(this.root, objectKey);
    const head = await this.headObject(objectKey);
    if (!head.exists) {
      throw new AppError(404, 'ATTACHMENT_FILE_NOT_FOUND', 'Attachment file not found');
    }
    return createReadStream(full);
  }
}

let provider: StorageProvider | null = null;

export function getStorageProvider(): StorageProvider {
  if (!provider) {
    provider = new LocalStorageProvider();
  }
  return provider;
}
