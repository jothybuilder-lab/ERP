import crypto from 'crypto';

/**
 * In-memory Google Drive v3 used as the test sandbox. Implements the subset the backup engine calls and lets tests
 * inject faults: a write that is applied but whose response is lost (ambiguous), a write that fails before being
 * applied, a write held back and delivered later (stale in-flight request), manual edits, trashing.
 */
export interface FakeFile {
  id: string;
  name: string;
  mimeType: string;
  parents: string[];
  content: Buffer | null;
  appProperties: Record<string, string>;
  trashed: boolean;
  revisions: number;
  contentRestrictions?: unknown;
}

type Fault = { match: (method: string, url: URL) => boolean; mode: 'drop-before' | 'apply-then-fail' | 'hold' | 'http500' | 'partial' | 'expire-session' };

export class FakeDrive {
  files = new Map<string, FakeFile>();
  faults: Fault[] = [];
  held: Array<() => Promise<void>> = [];
  calls: Array<{ method: string; path: string }> = [];
  quota = { limit: 15 * 1024 ** 3, usage: 1024 ** 3 };
  private idSeq = 0;
  sessions = new Map<string, { metadata: any; target: string | null; total: number; received: Buffer; done: any }>();

  constructor(readonly rootId = 'ROOTFOLDER0001') {
    this.files.set(rootId, { id: rootId, name: 'ERP-Files', mimeType: 'application/vnd.google-apps.folder', parents: [], content: null, appProperties: {}, trashed: false, revisions: 0 });
  }

  byName(name: string, parentId?: string): FakeFile[] {
    return [...this.files.values()].filter((f) => f.name === name && (!parentId || f.parents.includes(parentId)));
  }

  /** Resolve a path like "Projects/JB-1 - Villa/project-data.json" from the root. */
  path(p: string): FakeFile | undefined {
    let parent = this.rootId;
    let cur: FakeFile | undefined;
    for (const part of p.split('/')) {
      cur = [...this.files.values()].find((f) => f.name === part && f.parents.includes(parent) && !f.trashed);
      if (!cur) return undefined;
      parent = cur.id;
    }
    return cur;
  }

  json(p: string): any {
    const f = this.path(p);
    return f?.content ? JSON.parse(f.content.toString('utf8')) : undefined;
  }

  addFault(f: Fault) {
    this.faults.push(f);
  }

  async releaseHeld() {
    const h = this.held.splice(0);
    for (const fn of h) await fn();
  }

  private meta(f: FakeFile) {
    return {
      id: f.id, name: f.name, mimeType: f.mimeType, parents: f.parents, trashed: f.trashed, appProperties: { ...f.appProperties },
      headRevisionId: `rev-${f.revisions}`, modifiedTime: new Date().toISOString(),
      ...(f.content ? { size: String(f.content.length), md5Checksum: crypto.createHash('md5').update(f.content).digest('hex') } : {}),
    };
  }

  private res(status: number, body: unknown, headers: Record<string, string> = {}) {
    return new Response(body === undefined ? null : typeof body === 'string' || body instanceof Uint8Array ? (body as any) : JSON.stringify(body), {
      status, headers: { 'Content-Type': 'application/json', ...headers },
    });
  }

  private parseMultipart(contentType: string, body: Buffer): { metadata: any; content: Buffer } {
    const boundary = /boundary=([^;]+)/.exec(contentType)![1];
    const sep = Buffer.from(`--${boundary}`);
    const parts: Buffer[] = [];
    let idx = body.indexOf(sep);
    while (idx !== -1) {
      const next = body.indexOf(sep, idx + sep.length);
      if (next === -1) break;
      parts.push(body.subarray(idx + sep.length + 2, next - 2));
      idx = next;
    }
    const split = (p: Buffer) => p.subarray(p.indexOf('\r\n\r\n') + 4);
    return { metadata: JSON.parse(split(parts[0]).toString('utf8')), content: Buffer.from(split(parts[1])) };
  }

  fetch = async (input: any, init: any = {}): Promise<Response> => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    const method = (init.method || 'GET').toUpperCase();
    this.calls.push({ method, path: url.pathname });
    const fault = this.faults.find((f) => f.match(method, url));
    if (fault) this.faults.splice(this.faults.indexOf(fault), 1);
    if (fault?.mode === 'drop-before') throw new TypeError('fetch failed (simulated network error before apply)');
    if (fault?.mode === 'http500') return this.res(500, { error: { message: 'backend error' } });
    if (fault?.mode === 'partial') {
      // The connection drops after the session committed only part of the bytes.
      const s = this.sessions.get(url.pathname.split('/').pop()!);
      const body: Buffer = Buffer.isBuffer(init.body) ? init.body : Buffer.from(init.body || '');
      if (s) s.received = Buffer.concat([s.received, body.subarray(0, Math.floor(body.length / 2))]);
      throw new TypeError('fetch failed (simulated: connection dropped mid-upload)');
    }
    if (fault?.mode === 'expire-session') {
      this.sessions.delete(url.pathname.split('/').pop()!);
      throw new TypeError('fetch failed (simulated: interrupted, session then expired)');
    }
    if (fault?.mode === 'hold') {
      this.held.push(async () => {
        await this.handle(method, url, init);
      });
      throw new TypeError('fetch failed (simulated timeout; request still in flight)');
    }
    const response = await this.handle(method, url, init);
    if (fault?.mode === 'apply-then-fail') throw new TypeError('fetch failed (simulated: applied but response lost)');
    return response;
  };

  private async handle(method: string, url: URL, init: any): Promise<Response> {
    const p = url.pathname;
    const body: Buffer = init.body ? (Buffer.isBuffer(init.body) ? init.body : Buffer.from(init.body)) : Buffer.alloc(0);
    const ct = String(new Headers(init.headers || {}).get('content-type') || '');

    if (p === '/drive/v3/about') return this.res(200, { storageQuota: { limit: String(this.quota.limit), usage: String(this.quota.usage) }, user: { emailAddress: 'sandbox@example.com' } });
    if (p === '/drive/v3/files/generateIds') {
      const n = Number(url.searchParams.get('count') || 1);
      return this.res(200, { ids: Array.from({ length: n }, () => `gen${String(++this.idSeq).padStart(6, '0')}${crypto.randomBytes(4).toString('hex')}`) });
    }
    if (p === '/drive/v3/files' && method === 'GET') {
      const q = url.searchParams.get('q') || '';
      const parent = /'([^']+)' in parents/.exec(q)?.[1];
      const name = /name = '([^']+)'/.exec(q)?.[1];
      const files = [...this.files.values()].filter((f) => (!parent || f.parents.includes(parent)) && !f.trashed && (!name || f.name === name));
      return this.res(200, { files: files.map((f) => this.meta(f)) });
    }
    if (p === '/drive/v3/files' && method === 'POST') {
      const m = JSON.parse(body.toString('utf8'));
      if (this.files.has(m.id)) return this.res(409, { error: { message: 'A file already exists with the provided ID.' } });
      const f: FakeFile = { id: m.id, name: m.name, mimeType: m.mimeType, parents: m.parents || [], content: null, appProperties: m.appProperties || {}, trashed: false, revisions: 1 };
      this.files.set(f.id, f);
      return this.res(200, this.meta(f));
    }
    const fileMatch = /^\/drive\/v3\/files\/([^/]+)$/.exec(p);
    if (fileMatch) {
      const f = this.files.get(decodeURIComponent(fileMatch[1]));
      if (method === 'GET') {
        if (!f) return this.res(404, { error: { message: 'File not found' } });
        if (url.searchParams.get('alt') === 'media') return new Response(f.content ? new Uint8Array(f.content) : new Uint8Array(), { status: 200 });
        return this.res(200, this.meta(f));
      }
      if (method === 'PATCH') {
        if (!f) return this.res(404, { error: { message: 'File not found' } });
        const m = JSON.parse(body.toString('utf8'));
        if (m.appProperties) f.appProperties = { ...f.appProperties, ...m.appProperties };
        if (m.contentRestrictions) f.contentRestrictions = m.contentRestrictions;
        return this.res(200, this.meta(f));
      }
    }
    if (url.searchParams.get('uploadType') === 'resumable' && (method === 'POST' || method === 'PATCH')) {
      const m = JSON.parse(body.toString('utf8') || '{}');
      const target = /^\/upload\/drive\/v3\/files\/([^/]+)$/.exec(p)?.[1];
      if (!target && this.files.has(m.id)) return this.res(409, { error: { message: 'A file already exists with the provided ID.' } });
      if (target && !this.files.has(decodeURIComponent(target))) return this.res(404, { error: { message: 'File not found' } });
      const session = `s${++this.idSeq}`;
      const total = Number(new Headers(init.headers || {}).get('x-upload-content-length') || 0);
      this.sessions.set(session, { metadata: m, target: target ? decodeURIComponent(target) : null, total, received: Buffer.alloc(0), done: null });
      return this.res(200, {}, { Location: `https://upload.fake/session/${session}` });
    }
    if (url.host === 'upload.fake' && method === 'PUT') {
      const s = this.sessions.get(p.split('/').pop()!);
      if (!s) return this.res(404, { error: { message: 'no session' } });
      const range = new Headers(init.headers || {}).get('content-range');
      if (range && /^bytes \*\//.test(range)) {
        // Status query.
        if (s.done) return this.res(200, s.done);
        return s.received.length
          ? this.res(308, undefined, { Range: `bytes=0-${s.received.length - 1}` })
          : this.res(308, undefined);
      }
      if (s.done) return this.res(200, s.done);
      if (range) {
        const startAt = Number(/^bytes (\d+)-/.exec(range)![1]);
        if (startAt !== s.received.length) return this.res(400, { error: { message: 'bad offset' } });
      } else if (s.received.length) {
        s.received = Buffer.alloc(0);
      }
      s.received = Buffer.concat([s.received, body]);
      if (s.total && s.received.length < s.total) return this.res(308, undefined, { Range: `bytes=0-${s.received.length - 1}` });
      if (s.target) {
        const f = this.files.get(s.target)!;
        f.content = s.received;
        f.appProperties = { ...f.appProperties, ...(s.metadata.appProperties || {}) };
        f.revisions++;
        s.done = this.meta(f);
        return this.res(200, s.done);
      }
      const m = s.metadata;
      if (this.files.has(m.id)) return this.res(409, { error: { message: 'A file already exists with the provided ID.' } });
      const f: FakeFile = { id: m.id, name: m.name, mimeType: m.mimeType, parents: m.parents, content: s.received, appProperties: m.appProperties || {}, trashed: false, revisions: 1 };
      this.files.set(f.id, f);
      s.done = this.meta(f);
      return this.res(200, s.done);
    }
    if (p === '/upload/drive/v3/files' && method === 'POST') {
      const { metadata: m, content } = this.parseMultipart(ct, body);
      if (this.files.has(m.id)) return this.res(409, { error: { message: 'A file already exists with the provided ID.' } });
      const f: FakeFile = { id: m.id, name: m.name, mimeType: m.mimeType, parents: m.parents, content, appProperties: m.appProperties || {}, trashed: false, revisions: 1 };
      this.files.set(f.id, f);
      return this.res(200, this.meta(f));
    }
    const up = /^\/upload\/drive\/v3\/files\/([^/]+)$/.exec(p);
    if (up && method === 'PATCH') {
      const f = this.files.get(decodeURIComponent(up[1]));
      if (!f) return this.res(404, { error: { message: 'File not found' } });
      const { metadata: m, content } = this.parseMultipart(ct, body);
      if ((f.contentRestrictions as any)?.[0]?.readOnly) return this.res(403, { error: { message: 'The file is read-only.' } });
      f.content = content;
      f.appProperties = { ...f.appProperties, ...(m.appProperties || {}) };
      f.revisions++;
      return this.res(200, this.meta(f));
    }
    return this.res(400, { error: { message: `FakeDrive: unsupported ${method} ${p}` } });
  }
}
