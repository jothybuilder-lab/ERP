import crypto from 'crypto';
import { describe, it, expect, beforeAll, beforeEach, afterEach, afterAll } from 'vitest';
import request from 'supertest';
import app from '../src/app';
import { prisma } from '../src/lib/prisma';
import { hashPassword, generateToken } from '../src/utils/crypto';
import {
  decryptTokenSecret,
  encryptTokenSecret,
  isEncryptionKeyConfigured,
  parseEncryptionKey,
  TokenDecryptionError,
  TokenEncryptionConfigError,
} from '../src/utils/tokenEncryption';
import {
  GOOGLE_DRIVE_FILE_SCOPE,
  GoogleDriveAuthService,
  GoogleOAuthError,
} from '../src/services/googleDriveAuth.service';

const TEST_ENC_KEY_HEX = 'a1b2c3d4e5f60718293a4b5c6d7e8f90112233445566778899aabbccddeeff00';
const TEST_CLIENT_ID = '123456789012-testclient.apps.googleusercontent.com';
const TEST_CLIENT_SECRET = 'GOCSPX-test-secret-never-leak-987654';
const TEST_REDIRECT_URI = 'https://erp-zyqr.onrender.com/api/backup/google/callback';
const TEST_ROOT_FOLDER_ID = '1yWDSb0eMnqCg6gGBbGjWJ9yYQK-NMQ5B';
const TEST_PICKER_API_KEY = 'AIzaSyTestPickerKeyForJothyBuilder';

const TEST_REFRESH_TOKEN = '1//0test-refresh-token-secret-xyz';
const TEST_ROTATED_REFRESH_TOKEN = '1//0rotated-refresh-token-secret-abc';
const TEST_ACCESS_TOKEN_1 = 'ya29.test-access-token-initial-111';
const TEST_ACCESS_TOKEN_2 = 'ya29.test-access-token-refreshed-222';
const TEST_GOOGLE_EMAIL = 'jothybuilder.backup@gmail.com';

const ENV_KEYS = [
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
  'GOOGLE_REDIRECT_URI',
  'GOOGLE_DRIVE_ROOT_FOLDER_ID',
  'GOOGLE_TOKEN_ENCRYPTION_KEY',
  'GOOGLE_PICKER_API_KEY',
  'GOOGLE_CLOUD_PROJECT_NUMBER',
  'CORS_ORIGIN',
] as const;

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function assertNoSecretsInText(payload: unknown, label: string) {
  const serialized = typeof payload === 'string' ? payload : JSON.stringify(payload);
  expect(serialized, `${label} leaked TEST_REFRESH_TOKEN`).not.toContain(TEST_REFRESH_TOKEN);
  expect(serialized, `${label} leaked TEST_ROTATED_REFRESH_TOKEN`).not.toContain(TEST_ROTATED_REFRESH_TOKEN);
  expect(serialized, `${label} leaked TEST_ACCESS_TOKEN_1`).not.toContain(TEST_ACCESS_TOKEN_1);
  expect(serialized, `${label} leaked TEST_ACCESS_TOKEN_2`).not.toContain(TEST_ACCESS_TOKEN_2);
  expect(serialized, `${label} leaked TEST_CLIENT_SECRET`).not.toContain(TEST_CLIENT_SECRET);
  expect(serialized, `${label} leaked TEST_ENC_KEY_HEX`).not.toContain(TEST_ENC_KEY_HEX);
  expect(serialized, `${label} leaked encryptedRefreshToken field`).not.toContain('encryptedRefreshToken');
  expect(serialized, `${label} leaked AES ciphertext marker v1.`).not.toMatch(/v1\.[A-Za-z0-9_-]{8,}\./);
}

describe('Stage 1: Google Drive OAuth Integration, Encryption & Folder Access Verification', () => {
  const savedEnv: Record<string, string | undefined> = {};

  let adminUser: { id: string; email: string; fullName: string };
  let engineerUser: { id: string; email: string; fullName: string };
  let adminToken: string;
  let engineerToken: string;

  function applyValidTestEnv() {
    process.env.GOOGLE_CLIENT_ID = TEST_CLIENT_ID;
    process.env.GOOGLE_CLIENT_SECRET = TEST_CLIENT_SECRET;
    process.env.GOOGLE_REDIRECT_URI = TEST_REDIRECT_URI;
    process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID = TEST_ROOT_FOLDER_ID;
    process.env.GOOGLE_TOKEN_ENCRYPTION_KEY = TEST_ENC_KEY_HEX;
    process.env.GOOGLE_PICKER_API_KEY = TEST_PICKER_API_KEY;
    delete process.env.GOOGLE_CLOUD_PROJECT_NUMBER;
    process.env.CORS_ORIGIN = 'https://erp-frontend-five-xi.vercel.app';
  }

  beforeAll(async () => {
    for (const k of ENV_KEYS) {
      savedEnv[k] = process.env[k];
    }

    await prisma.auditLog.deleteMany();
    await prisma.systemAlert.deleteMany();
    await prisma.clientPayment.deleteMany();
    await prisma.materialRecord.deleteMany();
    await prisma.labourRecord.deleteMany();
    await prisma.expense.deleteMany();
    await prisma.budget.deleteMany();
    await prisma.quotationItem.deleteMany();
    await prisma.quotation.deleteMany();
    await prisma.client.deleteMany();
    await prisma.projectAssignment.deleteMany();
    await prisma.project.deleteMany();
    await prisma.session.deleteMany();
    await prisma.googleOAuthState.deleteMany();
    await prisma.googleDriveConnection.deleteMany();
    await prisma.user.deleteMany();

    const passwordHash = await hashPassword('AdminStage1Pass!99');

    adminUser = await prisma.user.create({
      data: {
        fullName: 'Managing Director',
        email: 'admin-drive@jothybuilder.com',
        passwordHash,
        role: 'ADMIN',
      },
    });

    engineerUser = await prisma.user.create({
      data: {
        fullName: 'Site Engineer',
        email: 'engineer-drive@jothybuilder.com',
        passwordHash,
        role: 'SITE_ENGINEER',
      },
    });

    adminToken = generateToken({
      userId: adminUser.id,
      email: adminUser.email,
      fullName: adminUser.fullName,
      role: 'ADMIN',
    });

    engineerToken = generateToken({
      userId: engineerUser.id,
      email: engineerUser.email,
      fullName: engineerUser.fullName,
      role: 'SITE_ENGINEER',
    });
  });

  beforeEach(async () => {
    applyValidTestEnv();
    GoogleDriveAuthService.setFetchForTests(undefined);
    GoogleDriveAuthService.clearAccessTokenCache();
    await prisma.googleOAuthState.deleteMany();
    await prisma.googleDriveConnection.deleteMany();
  });

  afterEach(() => {
    GoogleDriveAuthService.setFetchForTests(undefined);
    GoogleDriveAuthService.clearAccessTokenCache();
  });

  afterAll(async () => {
    GoogleDriveAuthService.setFetchForTests(undefined);
    GoogleDriveAuthService.clearAccessTokenCache();
    for (const k of ENV_KEYS) {
      if (savedEnv[k] === undefined) {
        delete process.env[k];
      } else {
        process.env[k] = savedEnv[k];
      }
    }
    await prisma.googleOAuthState.deleteMany();
    await prisma.googleDriveConnection.deleteMany();
    await prisma.auditLog.deleteMany();
    await prisma.user.deleteMany();
  });

  describe('AES-256-GCM Refresh Token Encryption', () => {
    it('supports 64-hex and 32-byte base64 keys, generates random IVs, and rejects tampering or invalid keys', () => {
      const hexBuf = parseEncryptionKey(TEST_ENC_KEY_HEX);
      expect(hexBuf.length).toBe(32);

      const rawKey = crypto.randomBytes(32);
      const b64Key = rawKey.toString('base64');
      expect(parseEncryptionKey(b64Key).equals(rawKey)).toBe(true);

      const enc1 = encryptTokenSecret(TEST_REFRESH_TOKEN);
      const enc2 = encryptTokenSecret(TEST_REFRESH_TOKEN);
      expect(enc1).not.toEqual(enc2);
      expect(enc1.startsWith('v1.')).toBe(true);
      expect(enc1).not.toContain(TEST_REFRESH_TOKEN);
      expect(decryptTokenSecret(enc1)).toBe(TEST_REFRESH_TOKEN);
      expect(decryptTokenSecret(enc2)).toBe(TEST_REFRESH_TOKEN);

      // Tampering with ciphertext or auth tag fails authenticated decryption
      const parts = enc1.split('.');
      expect(parts).toHaveLength(4);
      const tampered = [parts[0], parts[1], parts[2], parts[3].slice(0, -2) + (parts[3].endsWith('AA') ? 'BB' : 'AA')].join('.');
      expect(() => decryptTokenSecret(tampered)).toThrow(TokenDecryptionError);

      // Wrong key fails
      const wrongKey = crypto.randomBytes(32).toString('hex');
      expect(() => decryptTokenSecret(enc1, wrongKey)).toThrow(TokenDecryptionError);

      // Missing/short key rejected
      delete process.env.GOOGLE_TOKEN_ENCRYPTION_KEY;
      expect(isEncryptionKeyConfigured()).toBe(false);
      expect(() => encryptTokenSecret(TEST_REFRESH_TOKEN)).toThrow(TokenEncryptionConfigError);
      expect(() => parseEncryptionKey('too-short')).toThrow(TokenEncryptionConfigError);
    });
  });

  describe('Authentication & Admin Role Enforcement', () => {
    it('blocks unauthenticated (401) and non-Admin (403) callers on all protected Google Drive endpoints', async () => {
      const endpoints: Array<{ method: 'get' | 'post'; path: string; body?: Record<string, unknown> }> = [
        { method: 'get', path: '/api/backup/google/connect?response=json' },
        { method: 'get', path: '/api/backup/google/status' },
        { method: 'post', path: '/api/backup/google/verify-folder' },
        { method: 'get', path: '/api/backup/google/picker-config' },
        { method: 'post', path: '/api/backup/google/folder', body: { folderId: TEST_ROOT_FOLDER_ID } },
        { method: 'post', path: '/api/backup/google/disconnect' },
      ];

      for (const ep of endpoints) {
        const unauthRes = await request(app)[ep.method](ep.path).send(ep.body);
        expect(unauthRes.status).toBe(401);

        const engRes = await request(app)
          [ep.method](ep.path)
          .set('Authorization', `Bearer ${engineerToken}`)
          .send(ep.body);
        expect(engRes.status).toBe(403);
      }
    });

    it('reports NOT_CONNECTED status safely and detects missing env vars without exposing secrets', async () => {
      const res = await request(app)
        .get('/api/backup/google/status')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toMatchObject({
        connected: false,
        status: 'NOT_CONNECTED',
        reauthRequired: false,
        googleEmail: null,
        configuredRootFolderId: TEST_ROOT_FOLDER_ID,
        rootFolderId: TEST_ROOT_FOLDER_ID,
        folderAccessStatus: 'UNVERIFIED',
        oauthConfigured: true,
        missingEnvVars: [],
        pickerConfigured: true,
        pickerMissingEnvVars: [],
      });
      assertNoSecretsInText(res.body, 'initial status');

      delete process.env.GOOGLE_CLIENT_SECRET;
      const missingRes = await request(app)
        .get('/api/backup/google/status')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(missingRes.status).toBe(200);
      expect(missingRes.body.data.oauthConfigured).toBe(false);
      expect(missingRes.body.data.missingEnvVars).toContain('GOOGLE_CLIENT_SECRET');
    });
  });

  describe('OAuth Start (/connect) & State Validation (/callback)', () => {
    async function initiateOAuth(returnOrigin = 'https://erp-frontend-five-xi.vercel.app') {
      const res = await request(app)
        .get(`/api/backup/google/connect?response=json&returnOrigin=${encodeURIComponent(returnOrigin)}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
      const authUrl = new URL(res.body.data.authorizationUrl);
      const rawState = authUrl.searchParams.get('state') || '';
      return { res, authUrl, rawState };
    }

    it('builds minimal drive.file offline consent URL and persists hashed state only', async () => {
      // Also test default HTTP 302 redirect mode
      const redirectRes = await request(app)
        .get('/api/backup/google/connect')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(redirectRes.status).toBe(302);
      const locationUrl = new URL(redirectRes.headers.location);
      expect(locationUrl.origin).toBe('https://accounts.google.com');
      expect(locationUrl.searchParams.get('scope')).toBe(GOOGLE_DRIVE_FILE_SCOPE);
      expect(locationUrl.searchParams.get('access_type')).toBe('offline');
      expect(locationUrl.searchParams.get('redirect_uri')).toBe(TEST_REDIRECT_URI);
      expect(locationUrl.searchParams.get('client_id')).toBe(TEST_CLIENT_ID);
      expect(locationUrl.searchParams.get('include_granted_scopes')).toBe('false');

      const rawState = locationUrl.searchParams.get('state') || '';
      expect(rawState.length).toBeGreaterThan(20);

      // Database must only hold SHA-256 hash of state, never plaintext state
      const stateRows = await prisma.googleOAuthState.findMany();
      expect(stateRows).toHaveLength(1);
      expect(stateRows[0].stateHash).not.toBe(rawState);
      expect(stateRows[0].stateHash).toHaveLength(64);
      expect(stateRows[0].consumedAt).toBeNull();
      assertNoSecretsInText(redirectRes.headers.location, 'connect redirect location');
    });

    it('ignores non-allowlisted returnOrigin to prevent open redirects', async () => {
      const { rawState } = await initiateOAuth('https://evil-phishing.example.com');
      const expectedHash = crypto.createHash('sha256').update(rawState, 'utf8').digest('hex');
      const row = await prisma.googleOAuthState.findUnique({ where: { stateHash: expectedHash } });
      expect(row?.returnOrigin).toBeNull();
    });

    it('rejects missing, unknown, expired, and replayed OAuth state values', async () => {
      // Missing state
      const missingRes = await request(app).get('/api/backup/google/callback?format=json&code=abc');
      expect(missingRes.status).toBe(400);
      expect(missingRes.body.error).toBe('MissingOAuthState');

      // Unknown / tampered state
      const badRes = await request(app).get('/api/backup/google/callback?format=json&code=abc&state=tampered-state-123');
      expect(badRes.status).toBe(400);
      expect(badRes.body.error).toBe('InvalidOAuthState');

      // Expired state
      const { rawState } = await initiateOAuth();
      await prisma.googleOAuthState.updateMany({
        data: { expiresAt: new Date(Date.now() - 10_000) },
      });
      const expiredRes = await request(app).get(
        `/api/backup/google/callback?format=json&code=abc&state=${encodeURIComponent(rawState)}`
      );
      expect(expiredRes.status).toBe(400);
      expect(expiredRes.body.error).toBe('InvalidOAuthState');
    });

    it('handles Google access_denied errors safely and records audit log', async () => {
      const { rawState } = await initiateOAuth();
      const res = await request(app).get(
        `/api/backup/google/callback?format=json&error=access_denied&state=${encodeURIComponent(rawState)}`
      );
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('GoogleOAuthDenied');

      const logs = await prisma.auditLog.findMany({ where: { action: 'GOOGLE_DRIVE_CONNECT_DENIED' } });
      expect(logs).toHaveLength(1);

      // Same state cannot be reused after denial
      const replayRes = await request(app).get(
        `/api/backup/google/callback?format=json&code=valid-code&state=${encodeURIComponent(rawState)}`
      );
      expect(replayRes.status).toBe(400);
      expect(replayRes.body.error).toBe('InvalidOAuthState');
    });

    it('completes OAuth callback, encrypts refresh token, verifies folder access, prevents duplicates, and blocks replay', async () => {
      const { rawState } = await initiateOAuth();

      GoogleDriveAuthService.setFetchForTests(async (input) => {
        const url = String(input);
        if (url === 'https://oauth2.googleapis.com/token') {
          return jsonResponse(200, {
            access_token: TEST_ACCESS_TOKEN_1,
            refresh_token: TEST_REFRESH_TOKEN,
            expires_in: 3600,
            scope: GOOGLE_DRIVE_FILE_SCOPE,
            token_type: 'Bearer',
          });
        }
        if (url.startsWith('https://www.googleapis.com/drive/v3/about')) {
          return jsonResponse(200, {
            user: {
              emailAddress: TEST_GOOGLE_EMAIL,
              displayName: 'Jothy Builder Backups',
            },
          });
        }
        if (url.startsWith(`https://www.googleapis.com/drive/v3/files/${TEST_ROOT_FOLDER_ID}`)) {
          return jsonResponse(200, {
            id: TEST_ROOT_FOLDER_ID,
            name: 'Jothy Builder',
            mimeType: 'application/vnd.google-apps.folder',
            trashed: false,
            capabilities: { canAddChildren: true },
          });
        }
        throw new Error(`Unexpected URL: ${url}`);
      });

      const cbRes = await request(app).get(
        `/api/backup/google/callback?format=json&code=auth-code-001&state=${encodeURIComponent(rawState)}`
      );
      expect(cbRes.status).toBe(200);
      expect(cbRes.body.success).toBe(true);
      expect(cbRes.body.data).toMatchObject({
        connected: true,
        status: 'CONNECTED',
        reauthRequired: false,
        googleEmail: TEST_GOOGLE_EMAIL,
        googleUserName: 'Jothy Builder Backups',
        rootFolderId: TEST_ROOT_FOLDER_ID,
        rootFolderName: 'Jothy Builder',
        folderAccessStatus: 'VERIFIED',
      });
      assertNoSecretsInText(cbRes.body, 'callback json response');

      // Duplicate replay of identical callback URL must fail cleanly
      const duplicateCbRes = await request(app).get(
        `/api/backup/google/callback?format=json&code=auth-code-001&state=${encodeURIComponent(rawState)}`
      );
      expect(duplicateCbRes.status).toBe(400);
      expect(duplicateCbRes.body.error).toBe('InvalidOAuthState');

      // Database holds AES-256-GCM encrypted token, not plaintext
      const conns = await prisma.googleDriveConnection.findMany();
      expect(conns).toHaveLength(1);
      expect(conns[0].encryptedRefreshToken).not.toBe(TEST_REFRESH_TOKEN);
      expect(conns[0].encryptedRefreshToken.startsWith('v1.')).toBe(true);
      expect(decryptTokenSecret(conns[0].encryptedRefreshToken)).toBe(TEST_REFRESH_TOKEN);

      // Reconnecting via a fresh state (e.g. without Google issuing a second refresh_token) updates existing row, no duplicates
      const second = await initiateOAuth();
      GoogleDriveAuthService.setFetchForTests(async (input) => {
        const url = String(input);
        if (url === 'https://oauth2.googleapis.com/token') {
          return jsonResponse(200, {
            access_token: TEST_ACCESS_TOKEN_2,
            // No refresh_token returned this time (common on subsequent consents)
            expires_in: 3600,
            scope: GOOGLE_DRIVE_FILE_SCOPE,
          });
        }
        if (url.startsWith('https://www.googleapis.com/drive/v3/about')) {
          return jsonResponse(200, {
            user: { emailAddress: TEST_GOOGLE_EMAIL, displayName: 'Jothy Builder Backups' },
          });
        }
        if (url.startsWith(`https://www.googleapis.com/drive/v3/files/${TEST_ROOT_FOLDER_ID}`)) {
          return jsonResponse(200, {
            id: TEST_ROOT_FOLDER_ID,
            name: 'Jothy Builder',
            mimeType: 'application/vnd.google-apps.folder',
            trashed: false,
            capabilities: { canAddChildren: true },
          });
        }
        throw new Error(`Unexpected URL: ${url}`);
      });

      const reconnectRes = await request(app).get(
        `/api/backup/google/callback?format=json&code=auth-code-002&state=${encodeURIComponent(second.rawState)}`
      );
      expect(reconnectRes.status).toBe(200);
      expect(await prisma.googleDriveConnection.count()).toBe(1);
    });

    it('rejects initial connection when refresh_token or drive.file scope is missing', async () => {
      // Missing refresh_token on brand-new connection
      const s1 = await initiateOAuth();
      GoogleDriveAuthService.setFetchForTests(async (input) => {
        const url = String(input);
        if (url === 'https://oauth2.googleapis.com/token') {
          return jsonResponse(200, {
            access_token: TEST_ACCESS_TOKEN_1,
            expires_in: 3600,
            scope: GOOGLE_DRIVE_FILE_SCOPE,
          });
        }
        if (url.startsWith('https://www.googleapis.com/drive/v3/about')) {
          return jsonResponse(200, { user: { emailAddress: TEST_GOOGLE_EMAIL } });
        }
        throw new Error(`Unexpected URL: ${url}`);
      });
      const r1 = await request(app).get(`/api/backup/google/callback?format=json&code=c1&state=${encodeURIComponent(s1.rawState)}`);
      expect(r1.status).toBe(400);
      expect(r1.body.error).toBe('MissingRefreshToken');

      // Insufficient scope
      const s2 = await initiateOAuth();
      GoogleDriveAuthService.setFetchForTests(async () =>
        jsonResponse(200, {
          access_token: TEST_ACCESS_TOKEN_1,
          refresh_token: TEST_REFRESH_TOKEN,
          expires_in: 3600,
          scope: 'email profile',
        })
      );
      const r2 = await request(app).get(`/api/backup/google/callback?format=json&code=c2&state=${encodeURIComponent(s2.rawState)}`);
      expect(r2.status).toBe(400);
      expect(r2.body.error).toBe('InsufficientScope');
    });
  });

  describe('Automatic Token Refresh, Single-Flight Locking & Revocation Handling', () => {
    async function seedConnectedRow() {
      return prisma.googleDriveConnection.create({
        data: {
          singletonKey: 'PRIMARY',
          googleEmail: TEST_GOOGLE_EMAIL,
          googleUserName: 'Jothy Builder Backups',
          encryptedRefreshToken: encryptTokenSecret(TEST_REFRESH_TOKEN),
          scope: GOOGLE_DRIVE_FILE_SCOPE,
          status: 'CONNECTED',
          connectedByUserId: adminUser.id,
          connectedAt: new Date(Date.now() - 3600_000),
          rootFolderId: TEST_ROOT_FOLDER_ID,
          folderAccessStatus: 'UNVERIFIED',
        },
      });
    }

    it('refreshes access token after restart with single-flight deduplication and optional refresh token rotation', async () => {
      await seedConnectedRow();
      GoogleDriveAuthService.clearAccessTokenCache(); // Simulate Render restart

      let tokenCalls = 0;
      GoogleDriveAuthService.setFetchForTests(async (input) => {
        expect(String(input)).toBe('https://oauth2.googleapis.com/token');
        tokenCalls += 1;
        await new Promise((r) => setTimeout(r, 25));
        return jsonResponse(200, {
          access_token: TEST_ACCESS_TOKEN_2,
          refresh_token: TEST_ROTATED_REFRESH_TOKEN,
          expires_in: 3600,
          token_type: 'Bearer',
        });
      });

      const tokens = await Promise.all([
        GoogleDriveAuthService.getValidAccessToken(),
        GoogleDriveAuthService.getValidAccessToken(),
        GoogleDriveAuthService.getValidAccessToken(),
        GoogleDriveAuthService.getValidAccessToken(),
        GoogleDriveAuthService.getValidAccessToken(),
      ]);

      expect(tokenCalls).toBe(1);
      expect(tokens).toEqual(Array(5).fill(TEST_ACCESS_TOKEN_2));

      // Rotated refresh token was persisted encrypted
      const updated = await prisma.googleDriveConnection.findUnique({ where: { singletonKey: 'PRIMARY' } });
      expect(updated?.lastTokenRefreshAt).not.toBeNull();
      expect(decryptTokenSecret(updated!.encryptedRefreshToken)).toBe(TEST_ROTATED_REFRESH_TOKEN);
    });

    it('preserves CONNECTED state on temporary Google API 5xx failures and marks REAUTH_REQUIRED on invalid_grant', async () => {
      await seedConnectedRow();
      GoogleDriveAuthService.clearAccessTokenCache();

      // Temporary 503 outage
      GoogleDriveAuthService.setFetchForTests(async () => jsonResponse(503, { error: 'temporarily_unavailable' }));
      await expect(GoogleDriveAuthService.getValidAccessToken()).rejects.toMatchObject({
        statusCode: 503,
        code: 'GoogleTemporaryError',
      });

      const afterOutage = await GoogleDriveAuthService.getStatus();
      expect(afterOutage.connected).toBe(true);
      expect(afterOutage.status).toBe('CONNECTED');
      expect(afterOutage.reauthRequired).toBe(false);

      // Permanent invalid_grant revocation
      GoogleDriveAuthService.setFetchForTests(async () =>
        jsonResponse(400, { error: 'invalid_grant', error_description: 'Token has been expired or revoked.' })
      );
      await expect(GoogleDriveAuthService.getValidAccessToken()).rejects.toMatchObject({
        statusCode: 401,
        code: 'ReauthorizationRequired',
      });

      const statusRes = await request(app)
        .get('/api/backup/google/status')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(statusRes.status).toBe(200);
      expect(statusRes.body.data).toMatchObject({
        connected: false,
        status: 'REAUTH_REQUIRED',
        reauthRequired: true,
      });
      assertNoSecretsInText(statusRes.body, 'reauth status');
    });
  });

  describe('Folder Access Verification, Google Picker Flow & Safe Disconnect', () => {
    beforeEach(async () => {
      await prisma.googleDriveConnection.create({
        data: {
          singletonKey: 'PRIMARY',
          googleEmail: TEST_GOOGLE_EMAIL,
          googleUserName: 'Jothy Builder Backups',
          encryptedRefreshToken: encryptTokenSecret(TEST_REFRESH_TOKEN),
          scope: GOOGLE_DRIVE_FILE_SCOPE,
          status: 'CONNECTED',
          connectedByUserId: adminUser.id,
          connectedAt: new Date(),
          rootFolderId: TEST_ROOT_FOLDER_ID,
          folderAccessStatus: 'UNVERIFIED',
        },
      });
    });

    it('detects NEEDS_PICKER when drive.file cannot see manually created folder ID, exposes public Picker config, and saves Picker selection only when verified', async () => {
      GoogleDriveAuthService.setFetchForTests(async (input) => {
        const url = String(input);
        if (url === 'https://oauth2.googleapis.com/token') {
          return jsonResponse(200, { access_token: TEST_ACCESS_TOKEN_1, expires_in: 3600 });
        }
        if (url.includes(`/files/${TEST_ROOT_FOLDER_ID}`)) {
          return jsonResponse(404, { error: { message: 'File not found' } });
        }
        if (url.includes('/files/new_unshared_id')) {
          return jsonResponse(403, { error: { message: 'Insufficient permissions' } });
        }
        if (url.includes('/files/verified_picked_folder_01')) {
          return jsonResponse(200, {
            id: 'verified_picked_folder_01',
            name: 'Jothy Builder',
            mimeType: 'application/vnd.google-apps.folder',
            trashed: false,
            capabilities: { canAddChildren: true },
          });
        }
        throw new Error(`Unexpected URL: ${url}`);
      });

      const verifyRes = await request(app)
        .post('/api/backup/google/verify-folder')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(verifyRes.status).toBe(200);
      expect(verifyRes.body.data.folderAccessStatus).toBe('NEEDS_PICKER');
      expect(verifyRes.body.data.rootFolderError).toContain('Google Picker');
      assertNoSecretsInText(verifyRes.body, 'verify NEEDS_PICKER');

      const pickerRes = await request(app)
        .get('/api/backup/google/picker-config')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(pickerRes.status).toBe(200);
      expect(pickerRes.body.data).toMatchObject({
        enabled: true,
        clientId: TEST_CLIENT_ID,
        developerKey: TEST_PICKER_API_KEY,
        appId: '123456789012',
        scope: GOOGLE_DRIVE_FILE_SCOPE,
        loginHint: TEST_GOOGLE_EMAIL,
        currentFolderId: TEST_ROOT_FOLDER_ID,
      });
      assertNoSecretsInText(pickerRes.body, 'picker config');

      // Invalid syntax rejected
      const invalidIdRes = await request(app)
        .post('/api/backup/google/folder')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ folderId: 'bad/id' });
      expect(invalidIdRes.status).toBe(400);

      // Inaccessible folder does NOT overwrite stored rootFolderId
      const deniedSelectRes = await request(app)
        .post('/api/backup/google/folder')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ folderId: 'new_unshared_id' });
      expect(deniedSelectRes.status).toBe(403);
      const unchanged = await prisma.googleDriveConnection.findUnique({ where: { singletonKey: 'PRIMARY' } });
      expect(unchanged?.rootFolderId).toBe(TEST_ROOT_FOLDER_ID);

      // Verified Picker selection updates rootFolderId -> VERIFIED
      const selectRes = await request(app)
        .post('/api/backup/google/folder')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ folderId: 'verified_picked_folder_01' });
      expect(selectRes.status).toBe(200);
      expect(selectRes.body.data).toMatchObject({
        rootFolderId: 'verified_picked_folder_01',
        rootFolderName: 'Jothy Builder',
        folderAccessStatus: 'VERIFIED',
        rootFolderError: null,
      });
      assertNoSecretsInText(selectRes.body, 'select folder response');

      // Trashed, read-only, or non-folder selections are rejected without clobbering verified rootFolderId
      GoogleDriveAuthService.setFetchForTests(async (input) => {
        const url = String(input);
        if (url === 'https://oauth2.googleapis.com/token') {
          return jsonResponse(200, { access_token: TEST_ACCESS_TOKEN_1, expires_in: 3600 });
        }
        if (url.includes('/files/trashed_folder_1')) {
          return jsonResponse(200, {
            id: 'trashed_folder_1',
            name: 'Old',
            mimeType: 'application/vnd.google-apps.folder',
            trashed: true,
            capabilities: { canAddChildren: true },
          });
        }
        if (url.includes('/files/readonly_folder_1')) {
          return jsonResponse(200, {
            id: 'readonly_folder_1',
            name: 'Shared ReadOnly',
            mimeType: 'application/vnd.google-apps.folder',
            trashed: false,
            capabilities: { canAddChildren: false },
          });
        }
        if (url.includes('/files/plain_file_1')) {
          return jsonResponse(200, {
            id: 'plain_file_1',
            name: 'Doc.pdf',
            mimeType: 'application/pdf',
            trashed: false,
          });
        }
        throw new Error(`Unexpected URL: ${url}`);
      });

      const trashedRes = await request(app)
        .post('/api/backup/google/folder')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ folderId: 'trashed_folder_1' });
      expect(trashedRes.status).toBe(400);
      expect(trashedRes.body.error).toBe('FolderTrashed');

      const roRes = await request(app)
        .post('/api/backup/google/folder')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ folderId: 'readonly_folder_1' });
      expect(roRes.status).toBe(403);
      expect(roRes.body.error).toBe('FolderReadOnly');

      const fileRes = await request(app)
        .post('/api/backup/google/folder')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ folderId: 'plain_file_1' });
      expect(fileRes.status).toBe(400);
      expect(fileRes.body.error).toBe('NotAFolder');

      const stillVerified = await prisma.googleDriveConnection.findUnique({ where: { singletonKey: 'PRIMARY' } });
      expect(stillVerified?.rootFolderId).toBe('verified_picked_folder_01');
    });

    it('redirects browser callbacks to allowlisted returnOrigin and renders safe HTML when no returnOrigin exists', async () => {
      // With allowlisted returnOrigin -> 302 redirect back to frontend /reports
      const startWithOrigin = await request(app)
        .get(`/api/backup/google/connect?response=json&returnOrigin=${encodeURIComponent('https://erp-frontend-five-xi.vercel.app')}`)
        .set('Authorization', `Bearer ${adminToken}`);
      const s1 = new URL(startWithOrigin.body.data.authorizationUrl).searchParams.get('state')!;

      GoogleDriveAuthService.setFetchForTests(async (input) => {
        const url = String(input);
        if (url === 'https://oauth2.googleapis.com/token') {
          return jsonResponse(200, {
            access_token: TEST_ACCESS_TOKEN_1,
            refresh_token: TEST_REFRESH_TOKEN,
            expires_in: 3600,
            scope: GOOGLE_DRIVE_FILE_SCOPE,
          });
        }
        if (url.startsWith('https://www.googleapis.com/drive/v3/about')) {
          return jsonResponse(200, { user: { emailAddress: TEST_GOOGLE_EMAIL } });
        }
        if (url.includes(`/files/${TEST_ROOT_FOLDER_ID}`)) {
          return jsonResponse(200, {
            id: TEST_ROOT_FOLDER_ID,
            name: 'Jothy Builder',
            mimeType: 'application/vnd.google-apps.folder',
            trashed: false,
            capabilities: { canAddChildren: true },
          });
        }
        throw new Error(`Unexpected URL: ${url}`);
      });

      const redirectCb = await request(app).get(
        `/api/backup/google/callback?code=cb-redirect&state=${encodeURIComponent(s1)}`
      );
      expect(redirectCb.status).toBe(302);
      expect(redirectCb.headers.location).toBe(
        'https://erp-frontend-five-xi.vercel.app/reports?google_drive=connected&folder_status=VERIFIED'
      );

      // Without returnOrigin -> renders clean HTML without any secrets
      const startNoOrigin = await request(app)
        .get('/api/backup/google/connect?response=json')
        .set('Authorization', `Bearer ${adminToken}`);
      const s2 = new URL(startNoOrigin.body.data.authorizationUrl).searchParams.get('state')!;

      const htmlCb = await request(app).get(
        `/api/backup/google/callback?code=cb-html&state=${encodeURIComponent(s2)}`
      );
      expect(htmlCb.status).toBe(200);
      expect(htmlCb.headers['content-type']).toContain('text/html');
      expect(htmlCb.text).toContain('Google Drive Connected');
      expect(htmlCb.text).toContain(TEST_GOOGLE_EMAIL);
      assertNoSecretsInText(htmlCb.text, 'callback html');

      // Browser error callback with allowlisted returnOrigin redirects cleanly back to frontend /reports
      const startErrOrigin = await request(app)
        .get(`/api/backup/google/connect?response=json&returnOrigin=${encodeURIComponent('https://erp-frontend-five-xi.vercel.app')}`)
        .set('Authorization', `Bearer ${adminToken}`);
      const s3 = new URL(startErrOrigin.body.data.authorizationUrl).searchParams.get('state')!;

      const errRedirectCb = await request(app).get(
        `/api/backup/google/callback?error=access_denied&state=${encodeURIComponent(s3)}`
      );
      expect(errRedirectCb.status).toBe(302);
      const errTarget = new URL(errRedirectCb.headers.location);
      expect(errTarget.origin).toBe('https://erp-frontend-five-xi.vercel.app');
      expect(errTarget.pathname).toBe('/reports');
      expect(errTarget.searchParams.get('google_drive')).toBe('error');
      expect(errTarget.searchParams.get('error_message')).toContain('cancelled');
    });

    it('never recycles revoked tokens from REAUTH_REQUIRED state and isolates folders when switching Google accounts', async () => {
      // Simulate connection stuck in REAUTH_REQUIRED
      await prisma.googleDriveConnection.update({
        where: { singletonKey: 'PRIMARY' },
        data: { status: 'REAUTH_REQUIRED', rootFolderId: 'custom_folder_old', rootFolderName: 'Old Custom Folder' },
      });

      // Same account reconnects WITHOUT Google issuing a new refresh_token -> MUST reject MissingRefreshToken
      const startReauth = await request(app)
        .get('/api/backup/google/connect?response=json')
        .set('Authorization', `Bearer ${adminToken}`);
      const s1 = new URL(startReauth.body.data.authorizationUrl).searchParams.get('state')!;

      GoogleDriveAuthService.setFetchForTests(async (input) => {
        const url = String(input);
        if (url === 'https://oauth2.googleapis.com/token') {
          return jsonResponse(200, {
            access_token: TEST_ACCESS_TOKEN_1,
            expires_in: 3600,
            scope: GOOGLE_DRIVE_FILE_SCOPE,
          });
        }
        if (url.startsWith('https://www.googleapis.com/drive/v3/about')) {
          return jsonResponse(200, { user: { emailAddress: TEST_GOOGLE_EMAIL } });
        }
        throw new Error(`Unexpected URL: ${url}`);
      });

      const reauthNoToken = await request(app).get(
        `/api/backup/google/callback?format=json&code=c1&state=${encodeURIComponent(s1)}`
      );
      expect(reauthNoToken.status).toBe(400);
      expect(reauthNoToken.body.error).toBe('MissingRefreshToken');

      // Different Google account connects with fresh refresh_token -> resets rootFolderId to GOOGLE_DRIVE_ROOT_FOLDER_ID & clears old folder name
      const startSwitch = await request(app)
        .get('/api/backup/google/connect?response=json')
        .set('Authorization', `Bearer ${adminToken}`);
      const s2 = new URL(startSwitch.body.data.authorizationUrl).searchParams.get('state')!;

      GoogleDriveAuthService.setFetchForTests(async (input) => {
        const url = String(input);
        if (url === 'https://oauth2.googleapis.com/token') {
          return jsonResponse(200, {
            access_token: TEST_ACCESS_TOKEN_2,
            refresh_token: TEST_ROTATED_REFRESH_TOKEN,
            expires_in: 3600,
            scope: GOOGLE_DRIVE_FILE_SCOPE,
          });
        }
        if (url.startsWith('https://www.googleapis.com/drive/v3/about')) {
          return jsonResponse(200, { user: { emailAddress: 'other.admin@gmail.com' } });
        }
        if (url.includes(`/files/${TEST_ROOT_FOLDER_ID}`)) {
          return jsonResponse(404, { error: { message: 'File not found' } });
        }
        throw new Error(`Unexpected URL: ${url}`);
      });

      const switchRes = await request(app).get(
        `/api/backup/google/callback?format=json&code=c2&state=${encodeURIComponent(s2)}`
      );
      expect(switchRes.status).toBe(200);
      expect(switchRes.body.data.googleEmail).toBe('other.admin@gmail.com');
      expect(switchRes.body.data.rootFolderId).toBe(TEST_ROOT_FOLDER_ID);
      expect(switchRes.body.data.rootFolderName).toBeNull();
      expect(switchRes.body.data.folderAccessStatus).toBe('NEEDS_PICKER');
      assertNoSecretsInText(switchRes.body, 'switch account response');
    });

    it('disconnects cleanly even if Google revoke fails, clears stored credentials, and never deletes Drive files', async () => {
      const seenCalls: Array<{ method: string; url: string }> = [];
      GoogleDriveAuthService.setFetchForTests(async (input, init) => {
        const url = String(input);
        const method = String(init?.method || 'GET').toUpperCase();
        seenCalls.push({ method, url });
        if (url === 'https://oauth2.googleapis.com/revoke') {
          return jsonResponse(400, { error: 'invalid_token' });
        }
        throw new Error(`Unexpected URL: ${url}`);
      });

      const disconnectRes = await request(app)
        .post('/api/backup/google/disconnect')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(disconnectRes.status).toBe(200);
      expect(disconnectRes.body.data).toMatchObject({
        connected: false,
        status: 'DISCONNECTED',
        reauthRequired: false,
        googleEmail: null,
      });
      assertNoSecretsInText(disconnectRes.body, 'disconnect response');

      expect(seenCalls).toEqual([{ method: 'POST', url: 'https://oauth2.googleapis.com/revoke' }]);
      expect(seenCalls.some((c) => c.method === 'DELETE')).toBe(false);

      const dbRow = await prisma.googleDriveConnection.findUnique({ where: { singletonKey: 'PRIMARY' } });
      expect(dbRow?.status).toBe('DISCONNECTED');
      expect(dbRow?.encryptedRefreshToken).toBe('');
      await expect(GoogleDriveAuthService.getValidAccessToken()).rejects.toBeInstanceOf(GoogleOAuthError);

      const auditLogs = await prisma.auditLog.findMany();
      for (const entry of auditLogs) {
        assertNoSecretsInText(entry, 'audit log');
      }
    });
  });
});
