import crypto from 'crypto';
import { GoogleDriveAuthService, GoogleOAuthError } from '../services/googleDriveAuth.service';
import { backupConfig } from './config';

const FILES = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const ABOUT = 'https://www.googleapis.com/drive/v3/about';
export const FOLDER_MIME = 'application/vnd.google-apps.folder';

export const FILE_FIELDS = 'id,name,mimeType,parents,size,md5Checksum,sha256Checksum,appProperties,trashed,headRevisionId,modifiedTime';

export type DriveErrorKind =
  | 'AMBIGUOUS' // the request may or may not have been applied (timeout, network, 5xx, 429)
  | 'DEFINITE' // rejected; nothing was applied
  | 'NOT_FOUND'
  | 'CONFLICT' // create with an id that already exists
  | 'AUTH'; // reauthorization needed

export class DriveError extends Error {
  constructor(readonly kind: DriveErrorKind, readonly status: number, message: string) {
    super(message);
    this.name = 'DriveError';
  }
}

export interface DriveFile {
  id: string;
  name: string;
  mimeType?: string;
  parents?: string[];
  size?: string;
  md5Checksum?: string;
  sha256Checksum?: string;
  appProperties?: Record<string, string>;
  trashed?: boolean;
  headRevisionId?: string;
  modifiedTime?: string;
}

type FetchLike = typeof fetch;

function sanitize(text: unknown): string {
  return String(text || '').replace(/Bearer\s+[A-Za-z0-9._-]+/g, 'Bearer [redacted]').slice(0, 300);
}

export class DriveClient {
  private static fetchImpl: FetchLike = globalThis.fetch;

  /** Test hook (sandbox/fake Drive). Production uses the global fetch. */
  static setFetchForTests(fn?: FetchLike) {
    this.fetchImpl = fn || globalThis.fetch;
  }

  private static async token(): Promise<string> {
    try {
      return await GoogleDriveAuthService.getValidAccessToken();
    } catch (err) {
      if (err instanceof GoogleOAuthError && (err.statusCode === 401 || err.code === 'GoogleDriveNotConnected')) {
        throw new DriveError('AUTH', 401, err.message);
      }
      throw new DriveError('AMBIGUOUS', 503, err instanceof Error ? err.message : 'Token refresh failed');
    }
  }

  private static async raw(url: string, init: RequestInit, timeoutMs = backupConfig.requestTimeoutMs): Promise<Response> {
    const token = await this.token();
    const headers = new Headers(init.headers || {});
    headers.set('Authorization', `Bearer ${token}`);
    return this.fetchImpl(url, { ...init, headers, signal: AbortSignal.timeout(timeoutMs) });
  }

  /**
   * Read-only requests: retried (transient errors, one token refresh on 401). Never used for writes.
   */
  private static async read(url: string, init: RequestInit = {}): Promise<Response> {
    let lastErr: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await this.raw(url, init);
        if (res.status === 401 && attempt === 0) {
          GoogleDriveAuthService.clearAccessTokenCache();
          continue;
        }
        if (res.status === 429 || res.status >= 500) {
          lastErr = new DriveError('AMBIGUOUS', res.status, `Drive read HTTP ${res.status}`);
          await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
          continue;
        }
        return res;
      } catch (err) {
        if (err instanceof DriveError && err.kind === 'AUTH') throw err;
        lastErr = err;
        await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
      }
    }
    if (lastErr instanceof DriveError) throw lastErr;
    throw new DriveError('AMBIGUOUS', 0, `Drive read failed: ${sanitize((lastErr as Error)?.message)}`);
  }

  /** Writes are sent exactly once; the caller reconciles ambiguous outcomes through upload intents. */
  private static async write(url: string, init: RequestInit): Promise<any> {
    let res: Response;
    try {
      res = await this.raw(url, init);
    } catch (err) {
      if (err instanceof DriveError) throw err;
      throw new DriveError('AMBIGUOUS', 0, `Drive write outcome unknown: ${sanitize((err as Error)?.message)}`);
    }
    let body: any = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    if (res.ok) return body;
    const msg = sanitize(body?.error?.message || `HTTP ${res.status}`);
    if (res.status === 401) {
      GoogleDriveAuthService.clearAccessTokenCache();
      throw new DriveError('DEFINITE', 401, `Drive rejected credentials: ${msg}`);
    }
    if (res.status === 409 || (res.status === 400 && /already exists/i.test(msg))) throw new DriveError('CONFLICT', res.status, msg);
    if (res.status === 404) throw new DriveError('NOT_FOUND', 404, msg);
    if (res.status === 429 || res.status >= 500) throw new DriveError('AMBIGUOUS', res.status, msg);
    throw new DriveError('DEFINITE', res.status, msg);
  }

  static async about(): Promise<{ limit: number | null; usage: number; email: string | null }> {
    const res = await this.read(`${ABOUT}?fields=storageQuota(limit,usage),user(emailAddress)`);
    if (!res.ok) throw new DriveError(res.status === 404 ? 'NOT_FOUND' : 'DEFINITE', res.status, `about HTTP ${res.status}`);
    const b: any = await res.json();
    const limit = b?.storageQuota?.limit !== undefined ? Number(b.storageQuota.limit) : null;
    return { limit: Number.isFinite(limit as number) ? limit : null, usage: Number(b?.storageQuota?.usage || 0), email: b?.user?.emailAddress || null };
  }

  static async generateIds(count: number): Promise<string[]> {
    const res = await this.read(`${FILES}/generateIds?count=${count}&space=drive&type=files`);
    if (!res.ok) throw new DriveError('DEFINITE', res.status, `generateIds HTTP ${res.status}`);
    const b: any = await res.json();
    if (!Array.isArray(b?.ids) || b.ids.length < count) throw new DriveError('DEFINITE', 500, 'generateIds returned no ids');
    return b.ids;
  }

  /** Returns null when the file does not exist (404). */
  static async getFile(id: string): Promise<DriveFile | null> {
    const res = await this.read(`${FILES}/${encodeURIComponent(id)}?fields=${FILE_FIELDS}&supportsAllDrives=true`);
    if (res.status === 404) return null;
    if (!res.ok) throw new DriveError(res.status === 403 ? 'DEFINITE' : 'AMBIGUOUS', res.status, `getFile HTTP ${res.status}`);
    return (await res.json()) as DriveFile;
  }

  static async download(id: string): Promise<Buffer> {
    const res = await this.read(`${FILES}/${encodeURIComponent(id)}?alt=media&supportsAllDrives=true`);
    if (res.status === 404) throw new DriveError('NOT_FOUND', 404, 'download: not found');
    if (!res.ok) throw new DriveError('AMBIGUOUS', res.status, `download HTTP ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  }

  static async listChildren(parentId: string, extraQuery?: string): Promise<DriveFile[]> {
    const out: DriveFile[] = [];
    let pageToken: string | undefined;
    do {
      const q = `'${parentId.replace(/'/g, "\\'")}' in parents and trashed = false${extraQuery ? ` and (${extraQuery})` : ''}`;
      const url = `${FILES}?q=${encodeURIComponent(q)}&fields=nextPageToken,files(${FILE_FIELDS})&pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
      const res = await this.read(url);
      if (!res.ok) throw new DriveError('AMBIGUOUS', res.status, `list HTTP ${res.status}`);
      const b: any = await res.json();
      out.push(...((b?.files || []) as DriveFile[]));
      pageToken = b?.nextPageToken || undefined;
    } while (pageToken);
    return out;
  }

  static async createFolder(p: { id: string; name: string; parentId: string; appProperties: Record<string, string> }): Promise<DriveFile> {
    return this.write(`${FILES}?fields=${FILE_FIELDS}&supportsAllDrives=true`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: p.id, name: p.name, mimeType: FOLDER_MIME, parents: [p.parentId], appProperties: p.appProperties }),
    });
  }

  static async updateMetadata(id: string, metadata: Record<string, unknown>): Promise<DriveFile> {
    return this.write(`${FILES}/${encodeURIComponent(id)}?fields=${FILE_FIELDS}&supportsAllDrives=true`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(metadata),
    });
  }

  private static multipart(metadata: Record<string, unknown>, content: Buffer): { body: Buffer; contentType: string } {
    const boundary = `jb-backup-${crypto.randomBytes(12).toString('hex')}`;
    const head = Buffer.from(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
        `--${boundary}\r\nContent-Type: application/json\r\n\r\n`,
      'utf8'
    );
    const tail = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
    return { body: Buffer.concat([head, content, tail]), contentType: `multipart/related; boundary=${boundary}` };
  }

  /**
   * Resumable upload (https://developers.google.com/drive/api/guides/manage-uploads#resumable).
   * 1. Start a session (creates nothing on Drive; a failure here is definite).
   * 2. PUT the bytes. If the PUT is interrupted, query the session (`Content-Range: bytes * /N`):
   *    200/201 → the upload completed (response was lost); 308 → resume from the committed offset;
   *    404/410 → session expired → AMBIGUOUS (the caller reconciles through the upload intent and the file id).
   */
  private static async resumable(method: 'POST' | 'PATCH', url: string, metadata: Record<string, unknown>, content: Buffer): Promise<DriveFile> {
    let start: Response;
    try {
      start = await this.raw(url, {
        method,
        headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': 'application/json', 'X-Upload-Content-Length': String(content.length) },
        body: JSON.stringify(metadata),
      });
    } catch (err) {
      if (err instanceof DriveError) throw err;
      // Starting a session creates nothing on Drive until bytes are uploaded, so a failure here is definite.
      throw new DriveError('DEFINITE', 0, `resumable session start failed: ${sanitize((err as Error)?.message)}`);
    }
    const location = start.headers.get('location');
    if (!start.ok || !location) {
      if (start.status === 409) throw new DriveError('CONFLICT', 409, 'file id already exists');
      if (start.status === 404) throw new DriveError('NOT_FOUND', 404, 'resumable target not found');
      if (start.status === 401) GoogleDriveAuthService.clearAccessTokenCache();
      throw new DriveError('DEFINITE', start.status, `resumable session start HTTP ${start.status}`);
    }
    const total = content.length;
    let offset = 0;
    for (let attempt = 0; attempt < this.resumeAttempts; attempt++) {
      const slice = content.subarray(offset);
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (offset > 0) headers['Content-Range'] = `bytes ${offset}-${total - 1}/${total}`;
      try {
        return await this.write(location, { method: 'PUT', headers, body: slice as any });
      } catch (err) {
        if (!(err instanceof DriveError) || err.kind !== 'AMBIGUOUS') throw err;
        const status = await this.querySession(location, total);
        if (status.done) return status.file as DriveFile;
        if (status.expired) throw new DriveError('AMBIGUOUS', 404, 'resumable session expired after an interrupted upload');
        if (status.offset === null) throw err;
        offset = status.offset;
      }
    }
    throw new DriveError('AMBIGUOUS', 0, 'resumable upload did not complete after resuming');
  }

  static resumeAttempts = 4;

  /** Asks a resumable session how many bytes it has committed. Never sends content. */
  private static async querySession(location: string, total: number): Promise<{ done: boolean; file?: DriveFile; expired?: boolean; offset: number | null }> {
    let res: Response;
    try {
      res = await this.raw(location, { method: 'PUT', headers: { 'Content-Range': `bytes */${total}` }, body: '' as any });
    } catch {
      return { done: false, offset: null };
    }
    if (res.status === 200 || res.status === 201) {
      let file: any = null;
      try {
        file = await res.json();
      } catch {
        file = null;
      }
      if (file?.id) return { done: true, file, offset: total };
      return { done: false, offset: null };
    }
    if (res.status === 404 || res.status === 410) return { done: false, expired: true, offset: null };
    if (res.status === 308) {
      const range = res.headers.get('range');
      const m = range ? /bytes=0-(\d+)/.exec(range) : null;
      return { done: false, offset: m ? Number(m[1]) + 1 : 0 };
    }
    return { done: false, offset: null };
  }

  /** Create a file with a pre-generated id. A retried create with the same id cannot produce a second file. */
  static async createFile(p: { id: string; name: string; parentId: string; content: Buffer; appProperties: Record<string, string> }): Promise<DriveFile> {
    const metadata = { id: p.id, name: p.name, mimeType: 'application/json', parents: [p.parentId], appProperties: p.appProperties };
    if (p.content.length > backupConfig.multipartLimitBytes) {
      return this.resumable('POST', `${UPLOAD}?uploadType=resumable&fields=${FILE_FIELDS}&supportsAllDrives=true`, metadata, p.content);
    }
    const { body, contentType } = this.multipart(metadata, p.content);
    return this.write(`${UPLOAD}?uploadType=multipart&fields=${FILE_FIELDS}&supportsAllDrives=true`, {
      method: 'POST',
      headers: { 'Content-Type': contentType },
      body: body as any,
    });
  }

  /** Replace the content of an existing file (new Drive revision) and its app properties. */
  static async updateFile(p: { id: string; content: Buffer; appProperties: Record<string, string> }): Promise<DriveFile> {
    const metadata = { appProperties: p.appProperties };
    if (p.content.length > backupConfig.multipartLimitBytes) {
      return this.resumable('PATCH', `${UPLOAD}/${encodeURIComponent(p.id)}?uploadType=resumable&fields=${FILE_FIELDS}&supportsAllDrives=true`, metadata, p.content);
    }
    const { body, contentType } = this.multipart(metadata, p.content);
    return this.write(`${UPLOAD}/${encodeURIComponent(p.id)}?uploadType=multipart&fields=${FILE_FIELDS}&supportsAllDrives=true`, {
      method: 'PATCH',
      headers: { 'Content-Type': contentType },
      body: body as any,
    });
  }
}
