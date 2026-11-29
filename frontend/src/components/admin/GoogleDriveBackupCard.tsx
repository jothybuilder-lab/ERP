import React, { useCallback, useEffect, useState } from 'react';
import {
  Cloud,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  FolderCheck,
  FolderSearch,
  Link2,
  Unlink,
  ExternalLink,
} from 'lucide-react';
import { apiFetch } from '../../utils/apiClient';
import { ConfirmationDialog } from '../common/ConfirmationDialog';

interface GoogleDriveStatus {
  connected: boolean;
  status: 'NOT_CONNECTED' | 'CONNECTED' | 'REAUTH_REQUIRED' | 'DISCONNECTED';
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
  folderAccessStatus: 'NOT_CONFIGURED' | 'UNVERIFIED' | 'VERIFIED' | 'NEEDS_PICKER' | 'ERROR';
  rootFolderVerifiedAt: string | null;
  rootFolderError: string | null;
  oauthConfigured: boolean;
  missingEnvVars: string[];
  pickerConfigured: boolean;
  pickerMissingEnvVars: string[];
}

interface PickerConfig {
  enabled: boolean;
  missingEnvVars: string[];
  clientId: string | null;
  developerKey: string | null;
  appId: string | null;
  scope: string;
  loginHint: string | null;
  currentFolderId: string | null;
}

const scriptCache = new Map<string, Promise<void>>();

function loadExternalScript(src: string): Promise<void> {
  const existing = scriptCache.get(src);
  if (existing) return existing;

  const p = new Promise<void>((resolve, reject) => {
    const found = document.querySelector(`script[src="${src}"]`);
    if (found && (found as any).dataset.loaded === '1') {
      resolve();
      return;
    }
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.defer = true;
    script.onload = () => {
      script.dataset.loaded = '1';
      resolve();
    };
    script.onerror = () => {
      scriptCache.delete(src);
      reject(new Error(`Failed to load Google script: ${src}`));
    };
    document.head.appendChild(script);
  });

  scriptCache.set(src, p);
  return p;
}

/**
 * Admin-only Google Drive Stage 1 connection status & OAuth / Google Picker authorization card.
 * Never receives or stores Google OAuth secrets or refresh/access tokens from the backend API.
 */
export const GoogleDriveBackupCard: React.FC = () => {
  const [status, setStatus] = useState<GoogleDriveStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<'connect' | 'verify' | 'picker' | 'disconnect' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [confirmDisconnectOpen, setConfirmDisconnectOpen] = useState(false);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<GoogleDriveStatus>('/api/backup/google/status');
      if (!res.success || !res.data) {
        throw new Error(res.message || 'Unable to load Google Drive connection status.');
      }
      setStatus(res.data);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to load Google Drive connection status.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const gdResult = params.get('google_drive');
    const folderState = params.get('folder_status');

    if (gdResult === 'connected' || gdResult === 'error') {
      if (gdResult === 'connected') {
        setInfoMsg(
          folderState === 'VERIFIED'
            ? 'Google Drive connected and root backup folder access verified.'
            : 'Google Drive account connected. Verify or authorize the backup folder below.'
        );
      } else {
        setErrorMsg(params.get('error_message') || 'Google Drive authorization did not complete.');
      }
      params.delete('google_drive');
      params.delete('folder_status');
      params.delete('error_message');
      const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}`;
      window.history.replaceState({}, '', nextUrl);
    }

    void loadStatus();
  }, [loadStatus]);

  const handleConnect = async () => {
    setBusyAction('connect');
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const url = `/api/backup/google/connect?response=json&returnOrigin=${encodeURIComponent(window.location.origin)}`;
      const res = await apiFetch<{ authorizationUrl: string }>(url);
      if (!res.success || !res.data?.authorizationUrl) {
        throw new Error(res.message || 'Backend did not return a Google authorization URL.');
      }
      window.location.assign(res.data.authorizationUrl);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to start Google Drive OAuth flow.');
      setBusyAction(null);
    }
  };

  const handleVerifyFolder = async () => {
    setBusyAction('verify');
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const res = await apiFetch<GoogleDriveStatus>('/api/backup/google/verify-folder', {
        method: 'POST',
      });
      if (!res.success || !res.data) {
        throw new Error(res.message || 'Folder access verification failed.');
      }
      setStatus(res.data);
      if (res.data.folderAccessStatus === 'VERIFIED') {
        setInfoMsg(`Folder "${res.data.rootFolderName || res.data.rootFolderId}" verified for backups.`);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Folder access verification failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleOpenPicker = async () => {
    setBusyAction('picker');
    setErrorMsg(null);
    setInfoMsg(null);

    try {
      const cfgRes = await apiFetch<PickerConfig>('/api/backup/google/picker-config');
      if (!cfgRes.success || !cfgRes.data) {
        throw new Error(cfgRes.message || 'Unable to load Google Picker configuration.');
      }
      const cfg = cfgRes.data;
      if (!cfg.enabled || !cfg.clientId || !cfg.developerKey || !cfg.appId) {
        throw new Error(
          `Google Picker is missing environment configuration (${cfg?.missingEnvVars?.join(', ') || 'GOOGLE_PICKER_API_KEY'}).`
        );
      }

      await Promise.all([
        loadExternalScript('https://apis.google.com/js/api.js'),
        loadExternalScript('https://accounts.google.com/gsi/client'),
      ]);

      const gapi = (window as any).gapi;
      const google = (window as any).google;
      if (!gapi || !google?.accounts?.oauth2) {
        throw new Error('Google Picker client libraries failed to initialize in the browser.');
      }

      await new Promise<void>((resolve, reject) => {
        gapi.load('picker', {
          callback: () => resolve(),
          onerror: () => reject(new Error('Failed to load Google Picker API.')),
        });
      });

      const pickerAccessToken = await new Promise<string>((resolve, reject) => {
        const tokenClient = google.accounts.oauth2.initTokenClient({
          client_id: cfg.clientId,
          scope: cfg.scope,
          hint: cfg.loginHint || undefined,
          callback: (resp: any) => {
            if (resp?.error || !resp?.access_token) {
              reject(new Error(resp?.error_description || resp?.error || 'Google Picker authorization cancelled.'));
              return;
            }
            resolve(resp.access_token);
          },
          error_callback: (err: any) => {
            reject(new Error(err?.message || 'Google authorization popup was closed or blocked.'));
          },
        });
        tokenClient.requestAccessToken();
      });

      const pickedFolder = await new Promise<{ id: string; name?: string } | null>((resolve) => {
        const view = new google.picker.DocsView(google.picker.ViewId.DOCS)
          .setIncludeFolders(true)
          .setSelectFolderEnabled(true)
          .setMimeTypes('application/vnd.google-apps.folder');

        const picker = new google.picker.PickerBuilder()
          .setTitle('Select Jothy Builder Backup Folder')
          .setDeveloperKey(cfg.developerKey)
          .setAppId(cfg.appId)
          .setOAuthToken(pickerAccessToken)
          .addView(view)
          .setCallback((data: any) => {
            const action = data?.[google.picker.Response.ACTION];
            if (action === google.picker.Action.PICKED) {
              const doc = data?.[google.picker.Response.DOCUMENTS]?.[0];
              if (doc?.id) {
                resolve({ id: doc.id, name: doc.name });
                return;
              }
            }
            if (action === google.picker.Action.CANCEL) {
              resolve(null);
            }
          })
          .build();

        picker.setVisible(true);
      });

      if (!pickedFolder) {
        setBusyAction(null);
        return;
      }

      const saveRes = await apiFetch<GoogleDriveStatus>('/api/backup/google/folder', {
        method: 'POST',
        body: JSON.stringify({ folderId: pickedFolder.id }),
      });

      if (!saveRes.success || !saveRes.data) {
        throw new Error(saveRes.message || 'Unable to verify selected Google Drive folder.');
      }
      setStatus(saveRes.data);
      setInfoMsg(saveRes.message || `Folder "${saveRes.data.rootFolderName || pickedFolder.id}" authorized and verified.`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to authorize folder through Google Picker.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDisconnect = async () => {
    setBusyAction('disconnect');
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const res = await apiFetch<GoogleDriveStatus>('/api/backup/google/disconnect', { method: 'POST' });
      if (!res.success || !res.data) {
        throw new Error(res.message || 'Failed to disconnect Google Drive.');
      }
      setStatus(res.data);
      setInfoMsg(res.message || 'Google Drive disconnected.');
      setConfirmDisconnectOpen(false);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to disconnect Google Drive.');
    } finally {
      setBusyAction(null);
    }
  };

  const statusBadge = (() => {
    if (!status || status.status === 'NOT_CONNECTED' || status.status === 'DISCONNECTED') {
      return { text: 'Not Connected', cls: 'bg-slate-100 text-slate-700 border-slate-200' };
    }
    if (status.reauthRequired || status.status === 'REAUTH_REQUIRED') {
      return { text: 'Reauthorization Required', cls: 'bg-amber-100 text-amber-800 border-amber-200' };
    }
    return { text: 'Connected', cls: 'bg-emerald-100 text-emerald-800 border-emerald-200' };
  })();

  const folderBadge = (() => {
    switch (status?.folderAccessStatus) {
      case 'VERIFIED':
        return { text: 'Folder Verified', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
      case 'NEEDS_PICKER':
        return { text: 'Needs Picker Selection', cls: 'bg-amber-50 text-amber-800 border-amber-200' };
      case 'ERROR':
        return { text: 'Folder Error', cls: 'bg-rose-50 text-rose-700 border-rose-200' };
      default:
        return { text: 'Unverified', cls: 'bg-slate-50 text-slate-600 border-slate-200' };
    }
  })();

  return (
    <div className="p-5 bg-white border border-slate-200 rounded-2xl shadow-xs space-y-4">
      <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center flex-shrink-0">
            <Cloud className="w-5 h-5 text-[#184E9C]" />
          </div>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-black text-slate-900">Google Drive Automatic Backup — Connection</h2>
              <span className={`px-2 py-0.5 text-[11px] font-bold rounded-full border ${statusBadge.cls}`}>
                {statusBadge.text}
              </span>
              {status?.connected && (
                <span className={`px-2 py-0.5 text-[11px] font-bold rounded-full border ${folderBadge.cls}`}>
                  {folderBadge.text}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 max-w-2xl leading-relaxed">
              Stage 1 OAuth connection using minimal <span className="font-mono text-[11px]">drive.file</span> permissions.
              Refresh tokens are encrypted at rest with AES-256-GCM and never leave the server.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadStatus()}
            disabled={loading || busyAction !== null}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>

          {(!status?.connected || status.reauthRequired) && (
            <button
              type="button"
              onClick={handleConnect}
              disabled={busyAction !== null || !status?.oauthConfigured}
              style={{ background: '#184E9C', color: '#FFFFFF' }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold shadow-sm hover:opacity-90 disabled:opacity-50"
            >
              <Link2 className="w-3.5 h-3.5" />
              {busyAction === 'connect' ? 'Redirecting…' : status?.reauthRequired ? 'Reconnect Google Drive' : 'Connect Google Drive'}
              <ExternalLink className="w-3 h-3 opacity-80" />
            </button>
          )}

          {status?.connected && (
            <>
              <button
                type="button"
                onClick={handleVerifyFolder}
                disabled={busyAction !== null}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-800 disabled:opacity-50"
              >
                <FolderCheck className="w-3.5 h-3.5 text-emerald-700" />
                {busyAction === 'verify' ? 'Checking…' : 'Verify Folder Access'}
              </button>

              {status.pickerConfigured && (
                <button
                  type="button"
                  onClick={handleOpenPicker}
                  disabled={busyAction !== null}
                  style={{ background: '#1E1A4A', color: '#FFFFFF' }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold shadow-sm hover:opacity-90 disabled:opacity-50"
                >
                  <FolderSearch className="w-3.5 h-3.5" />
                  {busyAction === 'picker' ? 'Opening Picker…' : 'Select Folder (Google Picker)'}
                </button>
              )}

              <button
                type="button"
                onClick={() => setConfirmDisconnectOpen(true)}
                disabled={busyAction !== null}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-xs font-bold text-rose-700 disabled:opacity-50"
              >
                <Unlink className="w-3.5 h-3.5" />
                Disconnect
              </button>
            </>
          )}
        </div>
      </div>

      {status && !status.oauthConfigured && (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
          <div>
            <strong>Server OAuth env vars incomplete:</strong> missing {status.missingEnvVars.join(', ')}. Configure them in Render Environment Variables to enable connecting Google Drive.
          </div>
        </div>
      )}

      {infoMsg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-start justify-between gap-2">
          <div className="flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0 mt-0.5" />
            <span>{infoMsg}</span>
          </div>
          <button type="button" onClick={() => setInfoMsg(null)} className="font-bold underline text-emerald-800">
            Dismiss
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 flex items-start justify-between gap-2">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 flex-shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
          <button type="button" onClick={() => setErrorMsg(null)} className="font-bold underline text-rose-800">
            Dismiss
          </button>
        </div>
      )}

      {status && (status.connected || status.reauthRequired || status.rootFolderId) && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1 text-xs">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <span className="text-[10px] font-bold text-slate-500 uppercase block">Connected Account</span>
            <span className="font-semibold text-slate-900 mt-0.5 block break-all">
              {status.googleEmail || 'Not connected'}
            </span>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <span className="text-[10px] font-bold text-slate-500 uppercase block">Backup Root Folder</span>
            <span className="font-semibold text-slate-900 mt-0.5 block break-all">
              {status.rootFolderName
                ? `${status.rootFolderName} (${status.rootFolderId})`
                : status.rootFolderId || 'Not configured'}
            </span>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <span className="text-[10px] font-bold text-slate-500 uppercase block">Last Token Refresh</span>
            <span className="font-semibold text-slate-900 mt-0.5 block">
              {status.lastTokenRefreshAt ? new Date(status.lastTokenRefreshAt).toLocaleString('en-IN') : '—'}
            </span>
          </div>
        </div>
      )}

      {status?.folderAccessStatus === 'NEEDS_PICKER' && status.rootFolderError && (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1">
          <p className="font-bold">Root Folder Authorization Required under drive.file Scope</p>
          <p>{status.rootFolderError}</p>
          {!status.pickerConfigured && (
            <p className="text-[11px] text-amber-800">
              To enable the Google Picker folder selector here, set {status.pickerMissingEnvVars.join(', ')} in Render and enable Google Picker API in Google Cloud Console.
            </p>
          )}
        </div>
      )}

      <ConfirmationDialog
        isOpen={confirmDisconnectOpen}
        onClose={() => setConfirmDisconnectOpen(false)}
        onConfirm={handleDisconnect}
        title="Disconnect Google Drive?"
        message="This revokes the ERP's stored Google Drive authorization and clears credentials from the database. Existing files and folders in Google Drive will not be deleted."
        confirmText="Disconnect"
        variant="danger"
        isLoading={busyAction === 'disconnect'}
      />
    </div>
  );
};
