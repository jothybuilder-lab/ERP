import crypto from 'crypto';
import { prisma } from '../lib/prisma';
import { isOriginAllowed } from '../middleware/corsPolicy';
import { AuditService } from './audit.service';
import {
  decryptTokenSecret,
  encryptTokenSecret,
  isEncryptionKeyConfigured,
  TokenDecryptionError,
  TokenEncryptionConfigError,
} from '../utils/tokenEncryption';

export const GOOGLE_DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const GOOGLE_DRIVE_ABOUT_URL = 'https://www.googleapis.com/drive/v3/about';
const GOOGLE_DRIVE_FILES_URL = 'https://www.googleapis.com/drive/v3/files';

const SINGLETON_KEY = 'PRIMARY';
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const TOKEN_EXPIRY_BUFFER_MS = 90 * 1000;
const FOLDER_ID_RE = /^[a-zA-Z0-9_-]{5,128}$/;

export type FetchLike = typeof fetch;

export class GoogleOAuthError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly returnOrigin?: string | null;

  constructor(statusCode: number, code: string, message: string, returnOrigin?: string | null) {
    super(message);
    this.name = 'GoogleOAuthError';
    this.statusCode = statusCode;
    this.code = code;
    this.returnOrigin = returnOrigin;
  }
}

export type GoogleConnectionStatusCode = 'NOT_CONNECTED' | 'CONNECTED' | 'REAUTH_REQUIRED' | 'DISCONNECTED';
export type FolderAccessStatusCode = 'NOT_CONFIGURED' | 'UNVERIFIED' | 'VERIFIED' | 'NEEDS_PICKER' | 'ERROR';

export interface SafeGoogleDriveStatus {
  connected: boolean;
  status: GoogleConnectionStatusCode;
  reauthRequired: boolean;
  googleEmail: string | null;
  googleUserName: string | null;
  scope: string | null;
  connectedAt: string | null;
  lastTokenRefreshAt: string | null;
  lastTokenError: string | null;
  configuredRootFolderId: string | null;
  rootFolderId: string | null;
  rootFolderName: string | null;
  folderAccessStatus: FolderAccessStatusCode;
  rootFolderVerifiedAt: string | null;
  rootFolderError: string | null;
  oauthConfigured: boolean;
  missingEnvVars: string[];
  pickerConfigured: boolean;
  pickerMissingEnvVars: string[];
}

export interface GooglePickerClientConfig {
  enabled: boolean;
  missingEnvVars: string[];
  clientId: string | null;
  developerKey: string | null;
  appId: string | null;
  scope: string;
  loginHint: string | null;
  currentFolderId: string | null;
}

export interface AuditActorContext {
  userId: string;
  userEmail: string;
  userRole: string;
  ipAddress?: string;
  userAgent?: string;
}

function sha256Hex(raw: string): string {
  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
}

function envValue(name: string): string {
  return (process.env[name] || '').trim();
}

function deriveProjectNumber(clientId: string): string | null {
  const explicit = envValue('GOOGLE_CLOUD_PROJECT_NUMBER');
  if (explicit && /^\d+$/.test(explicit)) return explicit;
  const prefix = clientId.split('-')[0];
  return /^\d+$/.test(prefix) ? prefix : null;
}

function configuredDefaultFolderId(): string | null {
  const id = envValue('GOOGLE_DRIVE_ROOT_FOLDER_ID');
  return id || null;
}

function getMissingOAuthEnvVars(): string[] {
  const missing: string[] = [];
  if (!envValue('GOOGLE_CLIENT_ID')) missing.push('GOOGLE_CLIENT_ID');
  if (!envValue('GOOGLE_CLIENT_SECRET')) missing.push('GOOGLE_CLIENT_SECRET');
  const redirect = envValue('GOOGLE_REDIRECT_URI');
  if (!redirect) {
    missing.push('GOOGLE_REDIRECT_URI');
  } else {
    try {
      new URL(redirect);
    } catch {
      missing.push('GOOGLE_REDIRECT_URI (invalid URL)');
    }
  }
  if (!isEncryptionKeyConfigured()) missing.push('GOOGLE_TOKEN_ENCRYPTION_KEY');
  return missing;
}

function assertOAuthConfigured() {
  const missing = getMissingOAuthEnvVars();
  if (missing.length > 0) {
    throw new GoogleOAuthError(
      503,
      'GoogleOAuthNotConfigured',
      `Google Drive OAuth configuration incomplete. Missing or invalid environment variable(s): ${missing.join(', ')}.`
    );
  }
  return {
    clientId: envValue('GOOGLE_CLIENT_ID'),
    clientSecret: envValue('GOOGLE_CLIENT_SECRET'),
    redirectUri: envValue('GOOGLE_REDIRECT_URI'),
    defaultRootFolderId: configuredDefaultFolderId(),
  };
}

function sanitizeGoogleError(raw: unknown): string {
  const text = String(raw || '').trim();
  if (!text) return 'Google API request failed.';
  // Truncate and keep only safe non-secret error text
  return text.slice(0, 300);
}

function isTransientStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

export class GoogleDriveAuthService {
  // Short-lived access token lives strictly in RAM; survives restarts via DB refresh token.
  private static cachedAccessToken: string | null = null;
  private static cachedExpiresAtMs = 0;
  private static inFlightRefresh: Promise<string> | null = null;
  private static fetchImpl: FetchLike = globalThis.fetch;

  /** Test hook to stub Google HTTP endpoints without altering production runtime. */
  static setFetchForTests(fn?: FetchLike) {
    this.fetchImpl = fn || globalThis.fetch;
  }

  /** Clears the in-memory access token cache (used on disconnect, reauth error, and tests). */
  static clearAccessTokenCache() {
    this.cachedAccessToken = null;
    this.cachedExpiresAtMs = 0;
  }

  private static async googleFetch(url: string, init?: RequestInit, allowRetry = true): Promise<Response> {
    try {
      const res = await this.fetchImpl(url, {
        ...init,
        signal: init?.signal || AbortSignal.timeout(15000),
      });
      if (allowRetry && isTransientStatus(res.status)) {
        await new Promise((r) => setTimeout(r, 350));
        return await this.fetchImpl(url, {
          ...init,
          signal: init?.signal || AbortSignal.timeout(15000),
        });
      }
      return res;
    } catch (err) {
      if (allowRetry) {
        await new Promise((r) => setTimeout(r, 350));
        return await this.fetchImpl(url, {
          ...init,
          signal: init?.signal || AbortSignal.timeout(15000),
        });
      }
      throw err;
    }
  }

  /** Generates Google consent URL using minimum required drive.file scope + DB-persisted CSRF state. */
  static async createAuthorizationUrl(params: {
    admin: AuditActorContext;
    returnOrigin?: string | null;
  }): Promise<{ authorizationUrl: string }> {
    const cfg = assertOAuthConfigured();

    let safeReturnOrigin: string | null = null;
    if (params.returnOrigin) {
      const candidate = params.returnOrigin.trim().replace(/\/+$/, '');
      if (candidate && isOriginAllowed(candidate)) {
        safeReturnOrigin = candidate;
      }
    }

    // Opportunistically clean up stale state rows
    await prisma.googleOAuthState.deleteMany({
      where: { expiresAt: { lt: new Date() } },
    });

    const rawState = crypto.randomBytes(32).toString('base64url');
    const stateHash = sha256Hex(rawState);

    await prisma.googleOAuthState.create({
      data: {
        stateHash,
        initiatedByUserId: params.admin.userId,
        returnOrigin: safeReturnOrigin,
        expiresAt: new Date(Date.now() + OAUTH_STATE_TTL_MS),
      },
    });

    const url = new URL(GOOGLE_AUTH_URL);
    url.searchParams.set('client_id', cfg.clientId);
    url.searchParams.set('redirect_uri', cfg.redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', GOOGLE_DRIVE_FILE_SCOPE);
    url.searchParams.set('access_type', 'offline');
    url.searchParams.set('prompt', 'consent select_account');
    url.searchParams.set('include_granted_scopes', 'false');
    url.searchParams.set('state', rawState);

    await AuditService.record({
      action: 'GOOGLE_DRIVE_OAUTH_START',
      entityType: 'GOOGLE_DRIVE',
      userId: params.admin.userId,
      userEmail: params.admin.userEmail,
      userRole: params.admin.userRole,
      ipAddress: params.admin.ipAddress,
      userAgent: params.admin.userAgent,
      details: `Admin initiated Google Drive OAuth flow (${GOOGLE_DRIVE_FILE_SCOPE}).`,
    });

    return { authorizationUrl: url.toString() };
  }

  /** Claims single-use OAuth state atomically, exchanges code, verifies identity, encrypts refresh token, and checks folder access. */
  static async handleOAuthCallback(params: {
    code?: string;
    state?: string;
    error?: string;
    errorDescription?: string;
    ipAddress?: string;
    userAgent?: string;
  }): Promise<{ status: SafeGoogleDriveStatus; returnOrigin: string | null }> {
    const rawState = (params.state || '').trim();
    if (!rawState) {
      throw new GoogleOAuthError(400, 'MissingOAuthState', 'Missing OAuth state parameter.');
    }

    const stateHash = sha256Hex(rawState);
    const now = new Date();

    // Atomic single-use claim prevents replay & duplicate simultaneous callbacks.
    const claimed = await prisma.googleOAuthState.updateMany({
      where: {
        stateHash,
        consumedAt: null,
        expiresAt: { gt: now },
      },
      data: { consumedAt: now },
    });

    if (claimed.count !== 1) {
      throw new GoogleOAuthError(
        400,
        'InvalidOAuthState',
        'OAuth state is invalid, expired, or has already been consumed.'
      );
    }

    const stateRecord = await prisma.googleOAuthState.findUnique({
      where: { stateHash },
      include: {
        initiatedBy: {
          select: { id: true, email: true, role: true, isActive: true },
        },
      },
    });

    if (!stateRecord || !stateRecord.initiatedBy || !stateRecord.initiatedBy.isActive || stateRecord.initiatedBy.role.toUpperCase() !== 'ADMIN') {
      throw new GoogleOAuthError(
        403,
        'UnauthorizedInitiator',
        'The administrator session that initiated this OAuth request is no longer active.'
      );
    }

    const admin = stateRecord.initiatedBy;
    const returnOrigin = stateRecord.returnOrigin || null;

    if (params.error) {
      await AuditService.record({
        action: 'GOOGLE_DRIVE_CONNECT_DENIED',
        entityType: 'GOOGLE_DRIVE',
        userId: admin.id,
        userEmail: admin.email,
        userRole: admin.role,
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
        details: `Google OAuth consent did not succeed (${sanitizeGoogleError(params.error)}).`,
      });
      throw new GoogleOAuthError(
        400,
        'GoogleOAuthDenied',
        params.error === 'access_denied'
          ? 'Google Drive authorization was cancelled by the user.'
          : `Google OAuth returned an error: ${sanitizeGoogleError(params.errorDescription || params.error)}.`,
        returnOrigin
      );
    }

    const code = (params.code || '').trim();
    if (!code) {
      throw new GoogleOAuthError(400, 'MissingAuthorizationCode', 'Authorization code is missing in callback.', returnOrigin);
    }

    const cfg = assertOAuthConfigured();

    const body = new URLSearchParams({
      code,
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      redirect_uri: cfg.redirectUri,
      grant_type: 'authorization_code',
    });

    let tokenRes: Response;
    try {
      tokenRes = await this.googleFetch(GOOGLE_TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      });
    } catch {
      throw new GoogleOAuthError(
        503,
        'TokenExchangeFailed',
        'Temporary network error contacting Google OAuth server during code exchange.',
        returnOrigin
      );
    }

    let tokenJson: any = {};
    try {
      tokenJson = await tokenRes.json();
    } catch {
      tokenJson = {};
    }

    if (!tokenRes.ok || !tokenJson?.access_token) {
      const errMsg = sanitizeGoogleError(tokenJson?.error_description || tokenJson?.error || `HTTP ${tokenRes.status}`);
      throw new GoogleOAuthError(
        isTransientStatus(tokenRes.status) ? 503 : 400,
        'TokenExchangeFailed',
        `Failed to exchange Google authorization code: ${errMsg}`,
        returnOrigin
      );
    }

    const accessToken = String(tokenJson.access_token);
    const expiresInSec = Number(tokenJson.expires_in) || 3600;
    const grantedScopes = String(tokenJson.scope || '')
      .split(/\s+/)
      .filter(Boolean);

    if (!grantedScopes.includes(GOOGLE_DRIVE_FILE_SCOPE)) {
      throw new GoogleOAuthError(
        400,
        'InsufficientScope',
        `Required Google Drive scope (${GOOGLE_DRIVE_FILE_SCOPE}) was not granted.`,
        returnOrigin
      );
    }

    let identity: { email: string; displayName: string | null };
    try {
      identity = await this.fetchDriveIdentity(accessToken);
    } catch (err) {
      if (err instanceof GoogleOAuthError) {
        throw new GoogleOAuthError(err.statusCode, err.code, err.message, returnOrigin);
      }
      throw new GoogleOAuthError(
        503,
        'GoogleIdentityVerificationFailed',
        'Unable to verify connected Google Drive account email.',
        returnOrigin
      );
    }

    const existing = await prisma.googleDriveConnection.findUnique({
      where: { singletonKey: SINGLETON_KEY },
    });

    const incomingRefreshToken = typeof tokenJson.refresh_token === 'string' && tokenJson.refresh_token.trim()
      ? tokenJson.refresh_token.trim()
      : null;

    const sameAccount = Boolean(existing && existing.googleEmail.toLowerCase() === identity.email.toLowerCase());

    let encryptedRefreshToken: string;
    if (incomingRefreshToken) {
      encryptedRefreshToken = encryptTokenSecret(incomingRefreshToken);
    } else if (
      sameAccount &&
      existing?.status === 'CONNECTED' &&
      existing.encryptedRefreshToken
    ) {
      // Ensure existing encrypted token still decrypts with current key before reusing
      try {
        decryptTokenSecret(existing.encryptedRefreshToken);
      } catch (err) {
        if (err instanceof TokenDecryptionError || err instanceof TokenEncryptionConfigError) {
          throw new GoogleOAuthError(
            400,
            'MissingRefreshToken',
            'Google did not return a new refresh token and the stored token cannot be decrypted. Revoke app access in Google Account permissions and reconnect.',
            returnOrigin
          );
        }
        throw err;
      }
      encryptedRefreshToken = existing.encryptedRefreshToken;
    } else {
      throw new GoogleOAuthError(
        400,
        'MissingRefreshToken',
        'Google did not issue a refresh token for offline access. Remove existing Jothy Builder ERP access in your Google Account security settings and connect again.',
        returnOrigin
      );
    }

    const targetFolderId = (sameAccount ? existing?.rootFolderId : null) || cfg.defaultRootFolderId || null;
    const preservedFolderName =
      sameAccount && existing?.rootFolderId && existing.rootFolderId === targetFolderId
        ? existing.rootFolderName
        : null;

    const conn = await prisma.googleDriveConnection.upsert({
      where: { singletonKey: SINGLETON_KEY },
      update: {
        googleEmail: identity.email,
        googleUserName: identity.displayName,
        encryptedRefreshToken,
        scope: grantedScopes.join(' '),
        status: 'CONNECTED',
        connectedByUserId: admin.id,
        connectedAt: now,
        lastTokenRefreshAt: now,
        lastTokenError: null,
        rootFolderId: targetFolderId,
        rootFolderName: preservedFolderName,
        folderAccessStatus: targetFolderId ? 'UNVERIFIED' : 'NOT_CONFIGURED',
        rootFolderVerifiedAt: null,
        rootFolderError: null,
      },
      create: {
        singletonKey: SINGLETON_KEY,
        googleEmail: identity.email,
        googleUserName: identity.displayName,
        encryptedRefreshToken,
        scope: grantedScopes.join(' '),
        status: 'CONNECTED',
        connectedByUserId: admin.id,
        connectedAt: now,
        lastTokenRefreshAt: now,
        rootFolderId: targetFolderId,
        rootFolderName: preservedFolderName,
        folderAccessStatus: targetFolderId ? 'UNVERIFIED' : 'NOT_CONFIGURED',
      },
    });

    // Store fresh access token strictly in RAM
    this.cachedAccessToken = accessToken;
    this.cachedExpiresAtMs = Date.now() + expiresInSec * 1000;

    if (conn.rootFolderId) {
      try {
        await this.verifyFolderAccess({ folderId: conn.rootFolderId, accessToken });
      } catch (verifyErr: any) {
        await prisma.googleDriveConnection.update({
          where: { id: conn.id },
          data: {
            folderAccessStatus: 'ERROR',
            rootFolderVerifiedAt: new Date(),
            rootFolderError: sanitizeGoogleError(
              verifyErr?.message || 'Unable to verify root folder immediately after OAuth callback.'
            ),
          },
        });
      }
    }

    await AuditService.record({
      action: 'GOOGLE_DRIVE_CONNECTED',
      entityType: 'GOOGLE_DRIVE',
      entityId: conn.id,
      userId: admin.id,
      userEmail: admin.email,
      userRole: admin.role,
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
      details: `Connected Google Drive account ${identity.email}.`,
    });

    const status = await this.getStatus();
    return { status, returnOrigin };
  }

  private static async fetchDriveIdentity(accessToken: string): Promise<{ email: string; displayName: string | null }> {
    const url = `${GOOGLE_DRIVE_ABOUT_URL}?fields=user(emailAddress,displayName,permissionId)`;
    const res = await this.googleFetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    let data: any = {};
    try {
      data = await res.json();
    } catch {
      data = {};
    }

    const email = data?.user?.emailAddress ? String(data.user.emailAddress).trim().toLowerCase() : '';
    if (!res.ok || !email) {
      throw new GoogleOAuthError(
        isTransientStatus(res.status) ? 503 : 400,
        'GoogleIdentityVerificationFailed',
        'Unable to verify connected Google Drive account email.'
      );
    }

    return {
      email,
      displayName: data?.user?.displayName ? String(data.user.displayName).trim() : null,
    };
  }

  /**
   * Returns a valid short-lived Google Drive access token, automatically refreshing from
   * the encrypted PostgreSQL refresh token with single-flight locking across concurrent callers.
   */
  static async getValidAccessToken(): Promise<string> {
    if (this.cachedAccessToken && Date.now() + TOKEN_EXPIRY_BUFFER_MS < this.cachedExpiresAtMs) {
      return this.cachedAccessToken;
    }

    if (this.inFlightRefresh) {
      return await this.inFlightRefresh;
    }

    this.inFlightRefresh = this.performTokenRefresh().finally(() => {
      this.inFlightRefresh = null;
    });

    return await this.inFlightRefresh;
  }

  private static async performTokenRefresh(): Promise<string> {
    const cfg = assertOAuthConfigured();
    const conn = await prisma.googleDriveConnection.findUnique({
      where: { singletonKey: SINGLETON_KEY },
    });

    if (!conn || conn.status === 'DISCONNECTED' || !conn.encryptedRefreshToken) {
      this.clearAccessTokenCache();
      throw new GoogleOAuthError(400, 'GoogleDriveNotConnected', 'Google Drive is not connected.');
    }

    if (conn.status === 'REAUTH_REQUIRED') {
      this.clearAccessTokenCache();
      throw new GoogleOAuthError(
        401,
        'ReauthorizationRequired',
        'Google Drive authorization has expired or been revoked. Please reconnect Google Drive.'
      );
    }

    let refreshToken: string;
    try {
      refreshToken = decryptTokenSecret(conn.encryptedRefreshToken);
    } catch (err: any) {
      this.clearAccessTokenCache();
      await prisma.googleDriveConnection.update({
        where: { id: conn.id },
        data: {
          status: 'REAUTH_REQUIRED',
          lastTokenError: sanitizeGoogleError(err?.message || 'Credential decryption failed.'),
        },
      });
      throw new GoogleOAuthError(
        401,
        'ReauthorizationRequired',
        'Stored Google Drive credentials could not be decrypted. Please reconnect Google Drive.'
      );
    }

    const body = new URLSearchParams({
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    });

    let res: Response;
    try {
      res = await this.googleFetch(GOOGLE_TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      });
    } catch {
      throw new GoogleOAuthError(
        503,
        'GoogleTemporaryError',
        'Temporary network error contacting Google OAuth server during token refresh.'
      );
    }

    let json: any = {};
    try {
      json = await res.json();
    } catch {
      json = {};
    }

    if (!res.ok || !json?.access_token) {
      const oauthErr = String(json?.error || '');
      const desc = sanitizeGoogleError(json?.error_description || oauthErr || `HTTP ${res.status}`);

      if (
        res.status === 400 ||
        res.status === 401 ||
        oauthErr === 'invalid_grant' ||
        oauthErr === 'unauthorized_client'
      ) {
        this.clearAccessTokenCache();
        await prisma.googleDriveConnection.update({
          where: { id: conn.id },
          data: {
            status: 'REAUTH_REQUIRED',
            lastTokenError: `Refresh rejected by Google (${desc}). Please reconnect Google Drive.`,
          },
        });
        await AuditService.record({
          action: 'GOOGLE_DRIVE_REAUTH_REQUIRED',
          entityType: 'GOOGLE_DRIVE',
          entityId: conn.id,
          details: `Google Drive refresh token rejected (${oauthErr || res.status}). Reauthorization required.`,
        });
        throw new GoogleOAuthError(
          401,
          'ReauthorizationRequired',
          'Google Drive access was revoked or expired. Administrator reauthorization is required.'
        );
      }

      throw new GoogleOAuthError(
        503,
        'GoogleTemporaryError',
        `Temporary Google error refreshing access token: ${desc}`
      );
    }

    const nextAccessToken = String(json.access_token);
    const expiresInSec = Number(json.expires_in) || 3600;
    const rotatedRefresh = typeof json.refresh_token === 'string' && json.refresh_token.trim()
      ? encryptTokenSecret(json.refresh_token.trim())
      : undefined;

    await prisma.googleDriveConnection.update({
      where: { id: conn.id },
      data: {
        status: 'CONNECTED',
        lastTokenRefreshAt: new Date(),
        lastTokenError: null,
        ...(rotatedRefresh ? { encryptedRefreshToken: rotatedRefresh } : {}),
      },
    });

    this.cachedAccessToken = nextAccessToken;
    this.cachedExpiresAtMs = Date.now() + expiresInSec * 1000;
    return nextAccessToken;
  }

  /**
   * Verifies real Drive v3 API access to the configured or Picker-selected root folder.
   * When selecting a new folder ID (selectAndSave = true), the folder ID is only saved if Drive API confirms access.
   */
  static async verifyFolderAccess(params?: {
    folderId?: string;
    accessToken?: string;
    selectAndSave?: boolean;
    actor?: AuditActorContext;
  }): Promise<SafeGoogleDriveStatus> {
    const conn = await prisma.googleDriveConnection.findUnique({
      where: { singletonKey: SINGLETON_KEY },
    });

    if (!conn || conn.status === 'DISCONNECTED') {
      throw new GoogleOAuthError(400, 'GoogleDriveNotConnected', 'Connect Google Drive before verifying folder access.');
    }

    const folderId = (params?.folderId || conn.rootFolderId || configuredDefaultFolderId() || '').trim();
    if (!folderId) {
      throw new GoogleOAuthError(
        400,
        'FolderIdMissing',
        'No Google Drive root folder ID is configured. Set GOOGLE_DRIVE_ROOT_FOLDER_ID or select a folder via Google Picker.'
      );
    }
    if (!FOLDER_ID_RE.test(folderId)) {
      throw new GoogleOAuthError(400, 'InvalidFolderId', 'Invalid Google Drive folder ID format.');
    }

    const accessToken = params?.accessToken || (await this.getValidAccessToken());
    const url =
      `${GOOGLE_DRIVE_FILES_URL}/${encodeURIComponent(folderId)}` +
      `?fields=id,name,mimeType,trashed,capabilities(canAddChildren)&supportsAllDrives=true`;

    const res = await this.googleFetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    let body: any = {};
    try {
      body = await res.json();
    } catch {
      body = {};
    }

    const now = new Date();
    const isSelectSave = Boolean(params?.selectAndSave);

    if (res.status === 401) {
      // Access token unexpectedly rejected before expiry; retry once with refreshed token if caller didn't supply fixed token
      if (!params?.accessToken) {
        this.clearAccessTokenCache();
        const freshToken = await this.getValidAccessToken();
        return this.verifyFolderAccess({ ...params, accessToken: freshToken });
      }
    }

    if (res.status === 403 || res.status === 404) {
      const msg =
        `Google Drive returned HTTP ${res.status} for folder "${folderId}" under the ${GOOGLE_DRIVE_FILE_SCOPE} scope. ` +
        'Under drive.file, manually created existing folders cannot be accessed by ID alone until selected once via Google Picker.';
      if (isSelectSave) {
        throw new GoogleOAuthError(403, 'FolderAccessDenied', msg);
      }
      await prisma.googleDriveConnection.update({
        where: { id: conn.id },
        data: {
          rootFolderId: folderId,
          folderAccessStatus: 'NEEDS_PICKER',
          rootFolderVerifiedAt: now,
          rootFolderError: msg,
        },
      });
      return this.getStatus();
    }

    if (!res.ok) {
      const errMsg = sanitizeGoogleError(body?.error?.message || `Google Drive API returned HTTP ${res.status}`);
      if (isSelectSave) {
        throw new GoogleOAuthError(isTransientStatus(res.status) ? 503 : 400, 'FolderVerificationFailed', errMsg);
      }
      await prisma.googleDriveConnection.update({
        where: { id: conn.id },
        data: {
          rootFolderId: folderId,
          folderAccessStatus: 'ERROR',
          rootFolderVerifiedAt: now,
          rootFolderError: errMsg,
        },
      });
      return this.getStatus();
    }

    if (body?.mimeType !== 'application/vnd.google-apps.folder') {
      const msg = 'The selected Google Drive item is not a folder.';
      if (isSelectSave) throw new GoogleOAuthError(400, 'NotAFolder', msg);
      await prisma.googleDriveConnection.update({
        where: { id: conn.id },
        data: { folderAccessStatus: 'ERROR', rootFolderVerifiedAt: now, rootFolderError: msg },
      });
      return this.getStatus();
    }

    if (body?.trashed) {
      const msg = 'The target Google Drive folder is currently in Trash.';
      if (isSelectSave) throw new GoogleOAuthError(400, 'FolderTrashed', msg);
      await prisma.googleDriveConnection.update({
        where: { id: conn.id },
        data: { folderAccessStatus: 'ERROR', rootFolderVerifiedAt: now, rootFolderError: msg },
      });
      return this.getStatus();
    }

    if (body?.capabilities && body.capabilities.canAddChildren === false) {
      const msg = 'The connected Google account does not have permission to create backup files inside this folder.';
      if (isSelectSave) throw new GoogleOAuthError(403, 'FolderReadOnly', msg);
      await prisma.googleDriveConnection.update({
        where: { id: conn.id },
        data: { folderAccessStatus: 'ERROR', rootFolderVerifiedAt: now, rootFolderError: msg },
      });
      return this.getStatus();
    }

    await prisma.googleDriveConnection.update({
      where: { id: conn.id },
      data: {
        rootFolderId: String(body.id || folderId),
        rootFolderName: body.name ? String(body.name) : conn.rootFolderName,
        folderAccessStatus: 'VERIFIED',
        rootFolderVerifiedAt: now,
        rootFolderError: null,
      },
    });

    if (params?.actor) {
      await AuditService.record({
        action: isSelectSave ? 'GOOGLE_DRIVE_FOLDER_SELECTED' : 'GOOGLE_DRIVE_FOLDER_VERIFIED',
        entityType: 'GOOGLE_DRIVE',
        entityId: conn.id,
        userId: params.actor.userId,
        userEmail: params.actor.userEmail,
        userRole: params.actor.userRole,
        ipAddress: params.actor.ipAddress,
        userAgent: params.actor.userAgent,
        details: `Verified Google Drive folder access: ${body.name || folderId} (${body.id || folderId}).`,
      });
    }

    return this.getStatus();
  }

  /** Safe non-secret connection status for Admin UI & monitoring. */
  static async getStatus(): Promise<SafeGoogleDriveStatus> {
    const missingEnvVars = getMissingOAuthEnvVars();
    const configuredRootFolderId = configuredDefaultFolderId();
    const clientId = envValue('GOOGLE_CLIENT_ID');
    const pickerApiKey = envValue('GOOGLE_PICKER_API_KEY');
    const projectNumber = clientId ? deriveProjectNumber(clientId) : null;
    const pickerMissingEnvVars: string[] = [];
    if (!clientId) pickerMissingEnvVars.push('GOOGLE_CLIENT_ID');
    if (!pickerApiKey) pickerMissingEnvVars.push('GOOGLE_PICKER_API_KEY');
    if (!projectNumber) pickerMissingEnvVars.push('GOOGLE_CLOUD_PROJECT_NUMBER');

    const conn = await prisma.googleDriveConnection.findUnique({
      where: { singletonKey: SINGLETON_KEY },
      select: {
        status: true,
        googleEmail: true,
        googleUserName: true,
        scope: true,
        connectedAt: true,
        lastTokenRefreshAt: true,
        lastTokenError: true,
        rootFolderId: true,
        rootFolderName: true,
        folderAccessStatus: true,
        rootFolderVerifiedAt: true,
        rootFolderError: true,
      },
    });

    if (!conn) {
      return {
        connected: false,
        status: 'NOT_CONNECTED',
        reauthRequired: false,
        googleEmail: null,
        googleUserName: null,
        scope: null,
        connectedAt: null,
        lastTokenRefreshAt: null,
        lastTokenError: null,
        configuredRootFolderId,
        rootFolderId: configuredRootFolderId,
        rootFolderName: null,
        folderAccessStatus: configuredRootFolderId ? 'UNVERIFIED' : 'NOT_CONFIGURED',
        rootFolderVerifiedAt: null,
        rootFolderError: null,
        oauthConfigured: missingEnvVars.length === 0,
        missingEnvVars,
        pickerConfigured: pickerMissingEnvVars.length === 0,
        pickerMissingEnvVars,
      };
    }

    const status = (conn.status || 'DISCONNECTED') as GoogleConnectionStatusCode;
    const isDisconnected = status === 'DISCONNECTED';

    return {
      connected: status === 'CONNECTED',
      status,
      reauthRequired: status === 'REAUTH_REQUIRED',
      googleEmail: isDisconnected ? null : conn.googleEmail,
      googleUserName: isDisconnected ? null : conn.googleUserName,
      scope: isDisconnected ? null : conn.scope,
      connectedAt: isDisconnected ? null : conn.connectedAt.toISOString(),
      lastTokenRefreshAt: isDisconnected || !conn.lastTokenRefreshAt ? null : conn.lastTokenRefreshAt.toISOString(),
      lastTokenError: isDisconnected ? null : conn.lastTokenError,
      configuredRootFolderId,
      rootFolderId: conn.rootFolderId || configuredRootFolderId,
      rootFolderName: conn.rootFolderName,
      folderAccessStatus: (conn.folderAccessStatus || 'UNVERIFIED') as FolderAccessStatusCode,
      rootFolderVerifiedAt: conn.rootFolderVerifiedAt ? conn.rootFolderVerifiedAt.toISOString() : null,
      rootFolderError: conn.rootFolderError,
      oauthConfigured: missingEnvVars.length === 0,
      missingEnvVars,
      pickerConfigured: pickerMissingEnvVars.length === 0,
      pickerMissingEnvVars,
    };
  }

  /** Returns public-safe configuration needed to open Google Picker in the Admin browser. Never returns tokens or client secret. */
  static async getPickerConfig(): Promise<GooglePickerClientConfig> {
    const clientId = envValue('GOOGLE_CLIENT_ID') || null;
    const developerKey = envValue('GOOGLE_PICKER_API_KEY') || null;
    const appId = clientId ? deriveProjectNumber(clientId) : null;
    const missingEnvVars: string[] = [];
    if (!clientId) missingEnvVars.push('GOOGLE_CLIENT_ID');
    if (!developerKey) missingEnvVars.push('GOOGLE_PICKER_API_KEY');
    if (!appId) missingEnvVars.push('GOOGLE_CLOUD_PROJECT_NUMBER');

    const conn = await prisma.googleDriveConnection.findUnique({
      where: { singletonKey: SINGLETON_KEY },
      select: { status: true, googleEmail: true, rootFolderId: true },
    });

    return {
      enabled: missingEnvVars.length === 0,
      missingEnvVars,
      clientId,
      developerKey,
      appId,
      scope: GOOGLE_DRIVE_FILE_SCOPE,
      loginHint: conn && conn.status !== 'DISCONNECTED' ? conn.googleEmail : null,
      currentFolderId: conn?.rootFolderId || configuredDefaultFolderId(),
    };
  }

  /** Revokes Google token (best-effort), invalidates stored DB credentials, and preserves all Drive files/folders. */
  static async disconnect(actor: AuditActorContext): Promise<SafeGoogleDriveStatus> {
    this.clearAccessTokenCache();

    const conn = await prisma.googleDriveConnection.findUnique({
      where: { singletonKey: SINGLETON_KEY },
    });

    if (!conn || conn.status === 'DISCONNECTED') {
      return this.getStatus();
    }

    let revokedUpstream = false;
    if (conn.encryptedRefreshToken) {
      try {
        const refreshToken = decryptTokenSecret(conn.encryptedRefreshToken);
        const revokeRes = await this.googleFetch(
          GOOGLE_REVOKE_URL,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ token: refreshToken }).toString(),
          },
          false
        );
        revokedUpstream = revokeRes.ok;
      } catch {
        // Safely continue disconnect even if key changed, token already expired, or Google revoke timed out
        revokedUpstream = false;
      }
    }

    await prisma.googleDriveConnection.update({
      where: { id: conn.id },
      data: {
        status: 'DISCONNECTED',
        encryptedRefreshToken: '',
        lastTokenError: null,
        folderAccessStatus: 'UNVERIFIED',
        rootFolderVerifiedAt: null,
        rootFolderError: null,
      },
    });

    await AuditService.record({
      action: 'GOOGLE_DRIVE_DISCONNECTED',
      entityType: 'GOOGLE_DRIVE',
      entityId: conn.id,
      userId: actor.userId,
      userEmail: actor.userEmail,
      userRole: actor.userRole,
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
      details: `Disconnected Google Drive account ${conn.googleEmail} (upstream revoke: ${revokedUpstream ? 'yes' : 'best-effort'}).`,
    });

    return this.getStatus();
  }
}
