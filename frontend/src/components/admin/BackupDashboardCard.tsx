import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity, AlertTriangle, Archive, CheckCircle2, Clock, Database, HardDrive, History, Play, RefreshCw, RotateCcw,
  Search, ShieldCheck, XCircle,
} from 'lucide-react';
import { apiFetch } from '../../utils/apiClient';
import { Modal } from '../common/Modal';

type Health = 'OK' | 'WARNING' | 'CRITICAL' | 'DISABLED' | 'UNKNOWN';

interface RunView {
  id: string; runType: string; triggeredBy: string; backupDate: string | null; status: string; phase: string | null;
  generation: number | null; itemsTotal: number; itemsDone: number; itemsFailed: number; errorCode: string | null;
  errorMessage: string | null; startedAt: string | null; capturedAt: string | null; finishedAt: string | null; leaseActive: boolean;
}
interface Anomaly { id: string; kind: string; severity: string; status: string; projectId: string | null; backupDate: string | null; message: string; createdAt: string }
interface ItemRow { id: string; itemKind: string; artifactKey: string; status: string; attempts: number; lastErrorCode: string | null; lastError: string | null; projectCode?: string | null; projectName?: string | null }
interface Dashboard {
  generatedAt: string;
  overall: Health;
  components: Record<string, Health>;
  drive: { connected: boolean; status: string; reauthRequired: boolean; googleEmail: string | null; rootFolderName: string | null; folderAccessStatus: string; lastTokenError: string | null };
  configuration: {
    enabled: boolean; enabledAt: string | null; environment: string;
    identity: { kind: string; hash: string | null; bound: boolean; matches: boolean; code: string | null; message: string | null } | null;
    incarnation: { id: string; seq: number; lastGeneration: number } | null; incarnationError: string | null;
    regressionDetected: boolean; regressionDetail: string | null; preflight: { ok: boolean; code: string | null; message: string | null } | null;
  };
  tombstones: { ok: boolean; expected: number; present: number; missing: string[]; recordedEvents: number };
  schedule: { cronUtc: string; description: string; nextRunAt: string };
  daily: { lastVerifiedDate: string | null; lastVerifiedAt: string | null; today: { date: string; status: string; lastError: string | null }; missedDates: Array<{ date: string; status: string; reason: string | null }> };
  projects: { total: number; current: number; notYetCaptured: number; problems: Array<{ projectId: string; projectCode: string; projectName: string; status: string; confirmedAt: string | null; lastError: string | null }> };
  deletedProjects: { pending: Array<{ projectId: string; projectCode: string; projectName: string; deletedDetectedAt: string | null; lastError: string | null }>; recorded: number };
  activeRun: RunView | null; lastRun: RunView | null; lastSuccessfulRun: RunView | null;
  pendingItems: ItemRow[]; failedItems: ItemRow[]; anomalies: Anomaly[];
}

const HEALTH_STYLE: Record<Health, string> = {
  OK: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  WARNING: 'bg-amber-50 text-amber-800 border-amber-200',
  CRITICAL: 'bg-rose-50 text-rose-700 border-rose-200',
  DISABLED: 'bg-slate-100 text-slate-600 border-slate-200',
  UNKNOWN: 'bg-slate-50 text-slate-500 border-slate-200',
};
const HEALTH_LABEL: Record<Health, string> = { OK: 'Healthy', WARNING: 'Needs attention', CRITICAL: 'Action required', DISABLED: 'Disabled', UNKNOWN: 'Unknown' };
const COMPONENT_LABEL: Record<string, string> = {
  drive: 'Google Drive', configuration: 'Database identity', tombstones: 'Tombstone protection', daily: 'Daily backups',
  projects: 'Project backups', deletedProjects: 'Deleted projects', quota: 'Drive storage', anomalies: 'Review items',
};
const DECISIONS: Record<string, string[]> = {
  MANUALLY_MODIFIED: ['ALLOW_OVERWRITE', 'ACKNOWLEDGE'], FILE_MISSING: ['RECREATE', 'ACKNOWLEDGE'], FILE_TRASHED: ['RECREATE', 'ACKNOWLEDGE'],
  FILE_MOVED: ['RECREATE', 'ACKNOWLEDGE'], FOLDER_MISSING: ['RECREATE', 'ACKNOWLEDGE'],
};
const ROTATION_PHRASE = 'ROTATE INCARNATION';

function fmt(v: string | null | undefined): string {
  if (!v) return '—';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? v : d.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
}

const Pill: React.FC<{ health: Health; children?: React.ReactNode }> = ({ health, children }) => (
  <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-bold ${HEALTH_STYLE[health]}`}>
    {health === 'OK' ? <CheckCircle2 className="w-3 h-3" /> : health === 'CRITICAL' ? <XCircle className="w-3 h-3" /> : <AlertTriangle className="w-3 h-3" />}
    {children ?? HEALTH_LABEL[health]}
  </span>
);

const btn = 'inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold border focus:outline-none focus:ring-2 focus:ring-indigo-400 disabled:opacity-50 disabled:cursor-not-allowed';
const btnPrimary = `${btn} bg-[#1E1A4A] text-white border-[#1E1A4A] hover:opacity-90`;
const btnSecondary = `${btn} bg-white text-slate-700 border-slate-300 hover:bg-slate-50`;
const btnDanger = `${btn} bg-white text-rose-700 border-rose-300 hover:bg-rose-50`;

type Dialog =
  | { kind: 'abandon'; runId: string }
  | { kind: 'rotate' }
  | { kind: 'resolve'; anomaly: Anomaly }
  | { kind: 'history' }
  | { kind: 'run'; runId: string }
  | { kind: 'unknown'; files: Array<{ id: string; name: string; folder: string }> }
  | null;


/** Section card shared by every block of the Backup & Recovery page (matches the Google Drive connection card). */
const Section: React.FC<{ id: string; title: string; description?: string; icon: React.ReactNode; aside?: React.ReactNode; children: React.ReactNode }> = ({
  id, title, description, icon, aside, children,
}) => (
  <section aria-labelledby={`${id}-title`} className="p-5 bg-white border border-slate-200 rounded-2xl shadow-xs space-y-4">
    <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
      <div className="flex items-start gap-3 min-w-0">
        <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center flex-shrink-0 text-indigo-700">{icon}</div>
        <div className="min-w-0">
          <h2 id={`${id}-title`} className="text-sm font-black text-slate-900">{title}</h2>
          {description && <p className="text-xs text-slate-500 mt-0.5 leading-relaxed max-w-2xl">{description}</p>}
        </div>
      </div>
      {aside && <div className="flex-shrink-0">{aside}</div>}
    </div>
    {children}
  </section>
);

/** Label on the left, value right-aligned: keeps every card's rows on the same grid. */
const Row: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="flex items-start justify-between gap-3 py-2 border-b border-slate-100 last:border-0 text-xs">
    <span className="text-slate-500 flex-shrink-0">{label}</span>
    <span className="font-semibold text-slate-900 text-right min-w-0 break-words">{children}</span>
  </div>
);

const Panel: React.FC<{ title: string; icon: React.ReactNode; children: React.ReactNode }> = ({ title, icon, children }) => (
  <div className="rounded-xl border border-slate-200 p-4 h-full flex flex-col">
    <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 mb-1">{icon}{title}</div>
    <div className="flex-1">{children}</div>
  </div>
);

const StatTile: React.FC<{ label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: 'default' | 'bad' }> = ({ label, value, hint, tone = 'default' }) => (
  <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 h-full flex flex-col justify-between gap-1">
    <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wide">{label}</span>
    <span className={`text-lg font-black leading-tight ${tone === 'bad' ? 'text-rose-700' : 'text-slate-900'}`}>{value}</span>
    <span className="text-[11px] text-slate-500 min-h-[1rem]">{hint}</span>
  </div>
);

const runStatusClass = (status: string) =>
  status === 'COMPLETED' ? 'text-emerald-700' : status.includes('ERROR') || status === 'FAILED' ? 'text-rose-700' : 'text-slate-700';

export const BackupDashboardCard: React.FC = () => {
  const [data, setData] = useState<Dashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [text1, setText1] = useState('');
  const [text2, setText2] = useState('');
  const [history, setHistory] = useState<RunView[]>([]);
  const [recent, setRecent] = useState<RunView[]>([]);
  const [runDetail, setRunDetail] = useState<{ run: RunView; items: ItemRow[]; anomalies: Anomaly[] } | null>(null);

  const load = useCallback(async (refresh = false) => {
    try {
      const res = await apiFetch<Dashboard>(`/api/backup/system/dashboard${refresh ? '?refresh=1' : ''}`);
      if (!res.success || !res.data) throw new Error(res.message || 'Could not load backup status.');
      setData(res.data);
      setError(null);
      try {
        const r = await apiFetch<RunView[]>('/api/backup/system/runs?limit=5');
        if (r.success && r.data) setRecent(r.data);
      } catch {
        /* the history list is informational; the dashboard itself loaded */
      }
    } catch (e: any) {
      setError(e?.message || 'Could not load backup status.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!data?.activeRun) return;
    const t = setInterval(() => void load(), 10_000);
    return () => clearInterval(t);
  }, [data?.activeRun, load]);

  const act = async (key: string, endpoint: string, body?: unknown, success?: string) => {
    setBusy(key);
    setError(null);
    setInfo(null);
    try {
      const res = await apiFetch(endpoint, { method: 'POST', body: body ? JSON.stringify(body) : undefined });
      if (!res.success) throw new Error(res.message || `${res.error || 'Request failed'}`);
      setInfo(success || res.message || 'Done.');
      setDialog(null);
      setText1('');
      setText2('');
      await load();
      return res;
    } catch (e: any) {
      setError(e?.message || 'Request failed.');
      return null;
    } finally {
      setBusy(null);
    }
  };

  const openHistory = async () => {
    setDialog({ kind: 'history' });
    const res = await apiFetch<RunView[]>('/api/backup/system/runs?limit=50');
    setHistory(res.data || []);
  };

  const openRun = async (runId: string) => {
    setRunDetail(null);
    setDialog({ kind: 'run', runId });
    const res = await apiFetch<{ run: RunView; items: ItemRow[]; anomalies: Anomaly[] }>(`/api/backup/system/runs/${runId}`);
    if (res.success && res.data) setRunDetail(res.data);
  };

  const scanUnknown = async () => {
    const res = await act('scan', '/api/backup/system/scan-unknown', undefined, 'Scan complete.');
    if (res) setDialog({ kind: 'unknown', files: (res.data as any) || [] });
  };

  if (loading) {
    return <div className="rounded-2xl border border-slate-200 bg-white p-5 text-xs text-slate-500">Loading backup status…</div>;
  }

  const d = data;
  const run = d?.activeRun || null;
  const last = d?.lastRun || null;
  const canRetry = last && ['COMPLETED_WITH_ERRORS', 'FAILED'].includes(last.status) && !run;
  const shownRun = run || last;
  const needsAttention = d
    ? d.failedItems.length > 0 || d.pendingItems.length > 0 || d.projects.problems.length > 0 || d.daily.missedDates.length > 0 || d.deletedProjects.pending.length > 0
    : false;

  return (
    <div className="space-y-6">
      {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">{error}</div>}
      {info && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-700">{info}</div>}

      {!d && (
        <Section id="backup-unavailable" title="Backup status unavailable" icon={<Database className="w-5 h-5" />}
          description="The backup status could not be loaded. Nothing has been changed.">
          <div><button className={btnSecondary} onClick={() => { setLoading(true); void load(); }}><RefreshCw className="w-3.5 h-3.5" /> Try again</button></div>
        </Section>
      )}

      {d && (
        <>
          {d.drive.reauthRequired && (
            <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700 font-semibold">
              Google Drive must be reconnected (use the Google Drive connection above). Backups are paused until then.
            </div>
          )}
          {d.configuration.regressionDetected && (
            <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
              <b>Database restore or rollback detected.</b> {d.configuration.regressionDetail} Backups are blocked until a controlled incarnation rotation.
            </div>
          )}
          {d.configuration.identity && !d.configuration.identity.matches && d.configuration.enabled && (
            <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
              <b>Database identity check failed ({d.configuration.identity.code}).</b> {d.configuration.identity.message}
            </div>
          )}
          {d.configuration.enabled && d.configuration.preflight && !d.configuration.preflight.ok && !d.configuration.regressionDetected
            && !(d.configuration.identity && !d.configuration.identity.matches) && (
            <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
              <b>Backups are blocked ({d.configuration.preflight.code}).</b> {d.configuration.preflight.message} Nothing is written to Google Drive until this is resolved.
            </div>
          )}

          {/* Backup health overview */}
          <Section id="backup-health" title="Backup health overview" icon={<ShieldCheck className="w-5 h-5" />}
            description="Every component is assessed separately; the overall status is the worst of them, so a good daily backup cannot hide a failing project."
            aside={<Pill health={d.overall}>{`Overall: ${HEALTH_LABEL[d.overall]}`}</Pill>}>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
              {Object.entries(d.components).map(([k, h]) => (
                <div key={k} className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 h-full flex flex-col justify-between gap-2">
                  <div className="text-[11px] font-semibold text-slate-600">{COMPONENT_LABEL[k] || k}</div>
                  <div><Pill health={h} /></div>
                </div>
              ))}
            </div>
          </Section>

          {/* Backup schedule and statistics */}
          <Section id="backup-schedule" title="Backup schedule & statistics" icon={<Clock className="w-5 h-5" />}
            description={`Project-wise files and a complete daily snapshot on Google Drive. ${d.schedule.description}.`}>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Panel title="Daily complete backup" icon={<Clock className="w-3.5 h-3.5" />}>
                <Row label="Last successful backup">{d.daily.lastVerifiedDate || 'None yet'}{d.daily.lastVerifiedAt ? <span className="block font-normal text-slate-500">{fmt(d.daily.lastVerifiedAt)}</span> : null}</Row>
                <Row label={`Today's backup (${d.daily.today.date})`}>{d.daily.today.status}</Row>
                <Row label="Next scheduled backup">{fmt(d.schedule.nextRunAt)}</Row>
                <Row label="Missed backup dates"><span className={d.daily.missedDates.length ? 'text-rose-700' : ''}>{d.daily.missedDates.length || 'None'}</span></Row>
              </Panel>
              <Panel title="Drive & environment" icon={<HardDrive className="w-3.5 h-3.5" />}>
                <Row label="Account">{d.drive.googleEmail || 'Not connected'}</Row>
                <Row label="Backup folder">{d.drive.rootFolderName || '—'} <span className="font-normal text-slate-500">({d.drive.folderAccessStatus})</span></Row>
                <Row label="Drive storage">{d.components.quota === 'UNKNOWN' ? 'Not checked yet' : HEALTH_LABEL[d.components.quota]}</Row>
                <Row label="Mode">{d.configuration.environment}{d.configuration.enabled ? '' : ' — backups disabled'}</Row>
              </Panel>
            </div>
          </Section>

          {/* Project and deletion protection */}
          <Section id="backup-protection" title="Project & deletion protection" icon={<ShieldCheck className="w-5 h-5" />}
            description="Each project has its own backup file. Deleted projects are reconstructed from database tombstones recorded in the same transaction as the delete.">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <StatTile label="Projects backed up" value={<>{d.projects.current} / {d.projects.total}</>}
                hint={d.projects.notYetCaptured ? `+${d.projects.notYetCaptured} new, not yet captured` : 'Current with the latest backup'} />
              <StatTile label="Deleted-project records" value={d.deletedProjects.recorded}
                hint={d.deletedProjects.pending.length ? `${d.deletedProjects.pending.length} pending` : 'None pending'} tone={d.deletedProjects.pending.length ? 'bad' : 'default'} />
              <StatTile label="Tombstone triggers" value={<>{d.tombstones.present} / {d.tombstones.expected}</>}
                hint={`${d.tombstones.recordedEvents} events recorded`} tone={d.tombstones.present < d.tombstones.expected ? 'bad' : 'default'} />
              <StatTile label="Incarnation" value={d.configuration.incarnation ? `#${d.configuration.incarnation.seq}` : '—'}
                hint={`Generation ${d.configuration.incarnation?.lastGeneration ?? '—'}`} />
            </div>

            {needsAttention && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-4 text-xs space-y-2">
                <div className="font-bold text-slate-800">Needs attention</div>
                {d.failedItems.map((i) => (
                  <div key={i.id} className="text-rose-700 break-words">✖ {i.itemKind === 'DAILY' ? i.artifactKey : `${i.projectCode || i.artifactKey} (${i.itemKind})`}: {i.status} — {i.lastErrorCode} {i.lastError}</div>
                ))}
                {d.pendingItems.length > 0 && <div>⏳ {d.pendingItems.length} item(s) pending or being reconciled.</div>}
                {d.projects.problems.map((p) => (
                  <div key={p.projectId} className="break-words">• {p.projectCode} – {p.projectName}: <b>{p.status}</b>{p.confirmedAt ? ` (last confirmed ${fmt(p.confirmedAt)})` : ''}{p.lastError ? ` — ${p.lastError}` : ''}</div>
                ))}
                {d.deletedProjects.pending.map((p) => <div key={p.projectId} className="break-words">• Deleted project {p.projectCode}: record not yet written{p.lastError ? ` — ${p.lastError}` : ''}</div>)}
                {d.daily.missedDates.slice(0, 10).map((m) => <div key={m.date} className="break-words">• Daily {m.date}: <b>{m.status}</b>{m.reason ? ` — ${m.reason}` : ''}</div>)}
              </div>
            )}

            {d.anomalies.length > 0 && (
              <div className="rounded-xl border border-slate-200 p-4 text-xs space-y-1">
                <div className="font-bold text-slate-800 pb-1">Review items ({d.anomalies.length})</div>
                {d.anomalies.slice(0, 20).map((a) => (
                  <div key={a.id} className="flex items-start justify-between gap-3 border-t border-slate-100 pt-2">
                    <div className="min-w-0 break-words"><span className="font-semibold">{a.kind}</span> <span className="text-slate-500">[{a.severity}]</span> — {a.message}</div>
                    {!['REGRESSION_DETECTED', 'INCARNATION_MISMATCH'].includes(a.kind) && (
                      <button className={`${btnSecondary} flex-shrink-0`} onClick={() => { setText1(''); setDialog({ kind: 'resolve', anomaly: a }); }}>Resolve</button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Section>

          {/* Backup actions */}
          <Section id="backup-actions" title="Backup actions" icon={<Play className="w-5 h-5" />}
            description="Backups never delete anything on Google Drive. Rotating the incarnation is only for a database restore or rebuild.">
            <div className="flex flex-wrap gap-2">
              {!d.configuration.enabled ? (
                <button className={btnPrimary} disabled={!!busy} onClick={() => void act('enable', '/api/backup/system/enable', undefined, 'Backups enabled.')}>
                  <ShieldCheck className="w-3.5 h-3.5" /> Enable backups
                </button>
              ) : (
                <button className={btnPrimary} disabled={!!busy || !!run} onClick={() => void act('run', '/api/backup/system/runs', undefined, 'Backup started. Progress updates automatically.')}>
                  {busy === 'run' ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />} Run now
                </button>
              )}
              {run && (
                <>
                  <button className={btnSecondary} disabled={!!busy} onClick={() => void act('resume', `/api/backup/system/runs/${run.id}/resume`, undefined, 'Resuming.')}><Play className="w-3.5 h-3.5" /> Resume</button>
                  <button className={btnDanger} disabled={!!busy} onClick={() => { setText1(''); setDialog({ kind: 'abandon', runId: run.id }); }}><XCircle className="w-3.5 h-3.5" /> Abandon</button>
                </>
              )}
              {canRetry && (
                <button className={btnSecondary} disabled={!!busy} onClick={() => void act('retry', `/api/backup/system/runs/${last!.id}/retry`, undefined, 'Retry started.')}><RotateCcw className="w-3.5 h-3.5" /> Retry last run</button>
              )}
              <button className={btnSecondary} disabled={!!busy} onClick={() => { setBusy('refresh'); void load(true).finally(() => setBusy(null)); }}>
                <RefreshCw className={`w-3.5 h-3.5 ${busy === 'refresh' ? 'animate-spin' : ''}`} /> Check now
              </button>
              <button className={btnSecondary} onClick={() => void openHistory()}><History className="w-3.5 h-3.5" /> History</button>
              <button className={btnSecondary} disabled={!!busy || !d.drive.connected} onClick={() => void scanUnknown()}><Search className="w-3.5 h-3.5" /> Review unknown files</button>
              <button className={btnDanger} disabled={!!busy} onClick={() => { setText1(''); setText2(''); setDialog({ kind: 'rotate' }); }}><Archive className="w-3.5 h-3.5" /> Rotate incarnation</button>
              {d.configuration.enabled && (
                <button className={btnSecondary} disabled={!!busy} onClick={() => void act('disable', '/api/backup/system/disable', undefined, 'Backups disabled.')}>Disable</button>
              )}
            </div>
          </Section>

          {/* Backup history */}
          <Section id="backup-history" title="Backup history" icon={<Activity className="w-5 h-5" />}
            description={run ? 'A backup is in progress; this page refreshes automatically.' : 'The most recent backup runs.'}
            aside={<button className={btnSecondary} onClick={() => void openHistory()}><History className="w-3.5 h-3.5" /> View full history</button>}>
            {shownRun && (
              <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 text-xs space-y-0.5">
                <div className="font-bold text-slate-800">{run ? 'Backup in progress' : 'Last run'}</div>
                <div>Status: <b>{shownRun.status}</b>{shownRun.phase ? ` · ${shownRun.phase.split(':')[0]}` : ''} · {shownRun.runType.toLowerCase()} · generation {shownRun.generation ?? '—'}</div>
                <div>Started {fmt(shownRun.startedAt)}{shownRun.finishedAt ? ` · finished ${fmt(shownRun.finishedAt)}` : ''} · items {shownRun.itemsTotal}</div>
                {shownRun.errorMessage && <div className="text-rose-700 break-words">{shownRun.errorCode}: {shownRun.errorMessage}</div>}
              </div>
            )}
            {recent.length === 0 ? (
              <p className="text-xs text-slate-500">No backup has run yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left text-slate-500 border-b border-slate-200">
                      <th className="py-2 pr-3 font-semibold">Started</th><th className="pr-3 font-semibold">Type</th><th className="pr-3 font-semibold">Date</th>
                      <th className="pr-3 font-semibold">Status</th><th className="pr-3 font-semibold">Generation</th><th className="pr-3 font-semibold">Items</th><th />
                    </tr>
                  </thead>
                  <tbody>
                    {recent.map((r) => (
                      <tr key={r.id} className="border-b border-slate-100 last:border-0">
                        <td className="py-2 pr-3 whitespace-nowrap">{fmt(r.startedAt)}</td>
                        <td className="pr-3">{r.runType}</td>
                        <td className="pr-3 whitespace-nowrap">{r.backupDate || '—'}</td>
                        <td className={`pr-3 font-semibold ${runStatusClass(r.status)}`}>{r.status}{r.errorCode ? ` (${r.errorCode})` : ''}</td>
                        <td className="pr-3">{r.generation ?? '—'}</td>
                        <td className="pr-3">{r.itemsTotal}</td>
                        <td className="text-right"><button className="text-indigo-700 font-semibold hover:underline" onClick={() => void openRun(r.id)}>Details</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Section>
        </>
      )}

      <Modal isOpen={dialog?.kind === 'abandon'} onClose={() => setDialog(null)} title="Abandon backup run" maxWidth="md">
        <div className="space-y-3 text-xs">
          <p>The run stops. Nothing on Google Drive is changed or deleted. A daily backup that was not finished is recorded as missed for its date.</p>
          <label className="block font-semibold">Reason
            <input className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5" value={text1} onChange={(e) => setText1(e.target.value)} maxLength={500} />
          </label>
          <div className="flex justify-end gap-2">
            <button className={btnSecondary} onClick={() => setDialog(null)}>Cancel</button>
            <button className={btnDanger} disabled={text1.trim().length < 5 || !!busy}
              onClick={() => dialog?.kind === 'abandon' && void act('abandon', `/api/backup/system/runs/${dialog.runId}/abandon`, { reason: text1 }, 'Run abandoned.')}>Abandon run</button>
          </div>
        </div>
      </Modal>

      <Modal isOpen={dialog?.kind === 'rotate'} onClose={() => setDialog(null)} title="Controlled incarnation rotation" maxWidth="lg">
        <div className="space-y-3 text-xs">
          <p>Use this only after a Neon restore, branch or clone promotion, or a database rebuild — or when the dashboard reports a restore/identity problem.
            New backups continue above every generation already on Drive. Existing Drive files are not changed.</p>
          <label className="block font-semibold">Reason (what happened to the database)
            <input className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5" value={text1} onChange={(e) => setText1(e.target.value)} maxLength={900} />
          </label>
          <label className="block font-semibold">Type <code>{ROTATION_PHRASE}</code> to confirm
            <input className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5" value={text2} onChange={(e) => setText2(e.target.value)} />
          </label>
          <div className="flex justify-end gap-2">
            <button className={btnSecondary} onClick={() => setDialog(null)}>Cancel</button>
            <button className={btnDanger} disabled={text2 !== ROTATION_PHRASE || text1.trim().length < 10 || !!busy}
              onClick={() => void act('rotate', '/api/backup/system/incarnation/rotate', { reason: text1, confirm: text2 }, 'Incarnation rotated.')}>Rotate</button>
          </div>
        </div>
      </Modal>

      <Modal isOpen={dialog?.kind === 'resolve'} onClose={() => setDialog(null)} title="Resolve review item" maxWidth="md">
        {dialog?.kind === 'resolve' && (
          <div className="space-y-3 text-xs">
            <p><b>{dialog.anomaly.kind}</b> — {dialog.anomaly.message}</p>
            <label className="block font-semibold">Note (optional)
              <input className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5" value={text1} onChange={(e) => setText1(e.target.value)} maxLength={1000} />
            </label>
            <div className="flex flex-wrap justify-end gap-2">
              <button className={btnSecondary} onClick={() => setDialog(null)}>Cancel</button>
              {(DECISIONS[dialog.anomaly.kind] || ['ACKNOWLEDGE']).map((dec) => (
                <button key={dec} className={dec === 'ACKNOWLEDGE' ? btnSecondary : btnPrimary} disabled={!!busy}
                  onClick={() => void act('resolve', `/api/backup/system/anomalies/${dialog.anomaly.id}/resolve`, { decision: dec, note: text1 }, 'Decision recorded.')}>
                  {dec.replace(/_/g, ' ').toLowerCase()}
                </button>
              ))}
            </div>
          </div>
        )}
      </Modal>

      <Modal isOpen={dialog?.kind === 'history'} onClose={() => setDialog(null)} title="Backup history" maxWidth="2xl">
        <div className="max-h-[60vh] overflow-auto text-xs">
          <table className="w-full">
            <thead><tr className="text-left text-slate-500"><th className="py-1">Started</th><th>Type</th><th>Date</th><th>Status</th><th>Gen</th><th>Items</th><th /></tr></thead>
            <tbody>
              {history.map((r) => (
                <tr key={r.id} className="border-t border-slate-100">
                  <td className="py-1">{fmt(r.startedAt)}</td><td>{r.runType}</td><td>{r.backupDate || '—'}</td>
                  <td className={r.status === 'COMPLETED' ? 'text-emerald-700' : r.status.includes('ERROR') || r.status === 'FAILED' ? 'text-rose-700' : ''}>{r.status}{r.errorCode ? ` (${r.errorCode})` : ''}</td>
                  <td>{r.generation ?? '—'}</td><td>{r.itemsTotal}</td>
                  <td><button className="text-indigo-700 font-semibold hover:underline" onClick={() => void openRun(r.id)}>Details</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Modal>

      <Modal isOpen={dialog?.kind === 'run'} onClose={() => setDialog(null)} title="Backup run details" maxWidth="2xl">
        <div className="max-h-[60vh] overflow-auto text-xs space-y-2">
          {!runDetail ? 'Loading…' : (
            <>
              <div>Status <b>{runDetail.run.status}</b> · generation {runDetail.run.generation ?? '—'} · {runDetail.run.errorMessage || ''}</div>
              <table className="w-full">
                <thead><tr className="text-left text-slate-500"><th className="py-1">Item</th><th>Kind</th><th>Status</th><th>Attempts</th><th>Detail</th></tr></thead>
                <tbody>
                  {runDetail.items.map((i) => (
                    <tr key={i.id} className="border-t border-slate-100 align-top">
                      <td className="py-1">{i.projectCode ? `${i.projectCode} – ${i.projectName}` : i.artifactKey}</td><td>{i.itemKind}</td>
                      <td className={['VERIFIED', 'UNCHANGED', 'SUPERSEDED'].includes(i.status) ? 'text-emerald-700' : 'text-rose-700'}>{i.status}</td>
                      <td>{i.attempts}</td><td>{i.lastErrorCode ? `${i.lastErrorCode}: ${i.lastError}` : i.lastError || ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </div>
      </Modal>

      <Modal isOpen={dialog?.kind === 'unknown'} onClose={() => setDialog(null)} title="Unrecognised files in backup folders" maxWidth="lg">
        {dialog?.kind === 'unknown' && (
          <div className="text-xs space-y-2">
            {dialog.files.length === 0 ? <p>No unrecognised files. (Google's drive.file permission only lets the ERP see files it created itself.)</p> : (
              <ul className="list-disc pl-4">{dialog.files.map((f) => <li key={f.id}>{f.name} — in “{f.folder}” (left untouched)</li>)}</ul>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
};

export default BackupDashboardCard;
