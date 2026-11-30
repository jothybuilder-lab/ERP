import { canonicalPrettyJson, hashOf, md5Hex, sha256Hex } from './canonical';
import { assertNoSecrets } from './sanitize';
import { APP_TAG, DELETED_PROJECT_FILE_NAME, FORMAT_VERSION, PROJECT_FILE_NAME } from './config';

export type Row = Record<string, any>;
export type ArtifactKind = 'PROJECT_DATA' | 'DAILY' | 'DELETED_PROJECT';

/** All rows read from one consistent snapshot (already sanitized where required). */
export interface SnapshotData {
  projects: Row[];
  clients: Row[];
  workPackages: Row[];
  quotations: Row[];
  quotationItems: Row[];
  budgets: Row[];
  budgetRevisions: Row[];
  expenses: Row[];
  expenseHistory: Row[];
  labourRecords: Row[];
  materialRecords: Row[];
  materialHistory: Row[];
  clientPayments: Row[];
  progressUpdates: Row[];
  projectAssignments: Row[];
  systemAlerts: Row[];
  users: Row[];
  auditLogs: Row[];
  tombstones: Row[];
}

/** Section name -> source table (for reconstruction and documentation). */
export const SECTION_TABLES: Record<string, string> = {
  project: 'Project',
  projects: 'Project',
  client: 'Client',
  clients: 'Client',
  workPackages: 'WorkPackage',
  quotations: 'Quotation',
  quotationItems: 'QuotationItem',
  budget: 'Budget',
  budgets: 'Budget',
  budgetRevisions: 'BudgetRevision',
  expenses: 'Expense',
  expenseHistory: 'ExpenseHistory',
  labourRecords: 'LabourRecord',
  materialRecords: 'MaterialRecord',
  materialHistory: 'MaterialHistory',
  clientPayments: 'ClientPayment',
  progressUpdates: 'ProjectUpdate',
  projectAssignments: 'ProjectAssignment',
  systemAlerts: 'SystemAlert',
  users: 'User',
  auditLogs: 'AuditLog',
};

export interface SnapshotMeta {
  snapshotId: string;
  generation: number;
  incarnationId: string;
  incarnationSeq: number;
  capturedAt: string;
  captureXmax: string;
  identityHash: string;
}

export interface BuiltArtifact {
  kind: ArtifactKind;
  key: string;
  projectId: string | null;
  fileName: string;
  content: string;
  sha256: string;
  md5: string;
  bytes: number;
  dataSha256: string;
  manifest: Row;
}

type Sections = Record<string, Row[]>;

function sectionSummary(data: Sections): Record<string, { count: number; sha256: string }> {
  const out: Record<string, { count: number; sha256: string }> = {};
  for (const [name, rows] of Object.entries(data)) {
    out[name] = { count: Array.isArray(rows) ? rows.length : 0, sha256: hashOf(rows) };
  }
  return out;
}

function finalizeArtifact(kind: ArtifactKind, key: string, projectId: string | null, fileName: string,
                          meta: SnapshotMeta, manifestExtra: Row, data: Row, sectionData: Sections): BuiltArtifact {
  const dataSha256 = hashOf(data);
  const manifest: Row = {
    format: 'jothy-builder-erp.backup',
    formatVersion: FORMAT_VERSION,
    generator: APP_TAG,
    artifactKind: kind,
    generation: meta.generation,
    incarnationId: meta.incarnationId,
    incarnationSeq: meta.incarnationSeq,
    snapshotId: meta.snapshotId,
    capturedAt: meta.capturedAt,
    captureXmax: meta.captureXmax,
    databaseIdentityHash: meta.identityHash,
    degraded: false,
    sections: sectionSummary(sectionData),
    dataSha256,
    privacy: 'ERP users: id, fullName, role, isActive, createdAt, updatedAt only. No credentials, sessions, tokens or ERP-user contact details.',
    ...manifestExtra,
  };
  const content = canonicalPrettyJson({ manifest, data });
  assertNoSecrets(content, `${kind}:${key}`);
  const buf = Buffer.from(content, 'utf8');
  return { kind, key, projectId, fileName, content, sha256: sha256Hex(buf), md5: md5Hex(buf), bytes: buf.length, dataSha256, manifest };
}

function groupBy(rows: Row[], key: string): Map<string, Row[]> {
  const m = new Map<string, Row[]>();
  for (const r of rows) {
    const k = r[key];
    if (k === null || k === undefined) continue;
    const arr = m.get(String(k));
    if (arr) arr.push(r);
    else m.set(String(k), [r]);
  }
  return m;
}

/** Precomputed per-project indexes so building N project files is linear in the data size. */
export class SnapshotIndex {
  readonly byProject: Record<string, Map<string, Row[]>>;
  readonly quotationItemsByQuotation: Map<string, Row[]>;
  readonly budgetRevisionsByBudget: Map<string, Row[]>;
  readonly expenseHistoryByExpense: Map<string, Row[]>;
  readonly materialHistoryByMaterial: Map<string, Row[]>;
  readonly auditByEntity: Map<string, Row[]>;
  readonly tombstonesByProject: Map<string, Row[]>;
  readonly usersById: Map<string, Row>;

  constructor(readonly snap: SnapshotData) {
    const projectScoped = ['clients', 'workPackages', 'quotations', 'budgets', 'expenses', 'labourRecords',
      'materialRecords', 'clientPayments', 'progressUpdates', 'projectAssignments'] as const;
    this.byProject = {};
    for (const s of projectScoped) this.byProject[s] = groupBy(snap[s], 'projectId');
    this.quotationItemsByQuotation = groupBy(snap.quotationItems, 'quotationId');
    this.budgetRevisionsByBudget = groupBy(snap.budgetRevisions, 'budgetId');
    this.expenseHistoryByExpense = groupBy(snap.expenseHistory, 'expenseId');
    this.materialHistoryByMaterial = groupBy(snap.materialHistory, 'materialRecordId');
    this.auditByEntity = groupBy(snap.auditLogs, 'entityId');
    this.tombstonesByProject = groupBy(snap.tombstones, 'projectId');
    this.usersById = new Map(snap.users.map((u) => [String(u.id), u]));
  }

  projectRows(section: string, projectId: string): Row[] {
    return this.byProject[section]?.get(projectId) || [];
  }
}

const USER_REF_RE = /(ById|userId|UserId)$/;

function collectUserRefs(rows: Row[], into: Set<string>) {
  for (const r of rows) {
    for (const [k, v] of Object.entries(r)) {
      if (typeof v === 'string' && USER_REF_RE.test(k)) into.add(v);
    }
  }
}

export function buildProjectSections(idx: SnapshotIndex, project: Row): Sections {
  const pid = String(project.id);
  const quotations = idx.projectRows('quotations', pid);
  const budgets = idx.projectRows('budgets', pid);
  const expenses = idx.projectRows('expenses', pid);
  const materials = idx.projectRows('materialRecords', pid);
  const flat = (m: Map<string, Row[]>, parents: Row[]) => parents.flatMap((p) => m.get(String(p.id)) || []);

  const sections: Sections = {
    project: [project],
    client: idx.projectRows('clients', pid),
    workPackages: idx.projectRows('workPackages', pid),
    quotations,
    quotationItems: flat(idx.quotationItemsByQuotation, quotations),
    budget: budgets,
    budgetRevisions: flat(idx.budgetRevisionsByBudget, budgets),
    expenses,
    expenseHistory: flat(idx.expenseHistoryByExpense, expenses),
    labourRecords: idx.projectRows('labourRecords', pid),
    materialRecords: materials,
    materialHistory: flat(idx.materialHistoryByMaterial, materials),
    clientPayments: idx.projectRows('clientPayments', pid),
    progressUpdates: idx.projectRows('progressUpdates', pid),
    projectAssignments: idx.projectRows('projectAssignments', pid),
  };

  const recordIds = new Set<string>([pid]);
  const userIds = new Set<string>();
  for (const rows of Object.values(sections)) {
    for (const r of rows) if (r.id) recordIds.add(String(r.id));
    collectUserRefs(rows, userIds);
  }
  const auditLogs: Row[] = [];
  for (const id of recordIds) auditLogs.push(...(idx.auditByEntity.get(id) || []));
  auditLogs.sort((a, b) => String(a.id).localeCompare(String(b.id)));
  collectUserRefs(auditLogs, userIds);

  sections.auditLogs = auditLogs;
  sections.tombstones = idx.tombstonesByProject.get(pid) || [];
  sections.users = [...userIds].sort().map((id) => idx.usersById.get(id)).filter(Boolean) as Row[];
  return sections;
}

export function buildProjectArtifact(meta: SnapshotMeta, idx: SnapshotIndex, project: Row): BuiltArtifact {
  const data = buildProjectSections(idx, project);
  return finalizeArtifact('PROJECT_DATA', String(project.id), String(project.id), PROJECT_FILE_NAME, meta, {
    projectId: project.id,
    projectCode: project.projectCode,
    projectName: project.projectName,
  }, data, data);
}

export function buildDailyArtifact(meta: SnapshotMeta, snap: SnapshotData, backupDate: string, projectIndex: Row[]): BuiltArtifact {
  const data: Sections = { ...snap, backupProjectIndex: projectIndex } as unknown as Sections;
  return finalizeArtifact('DAILY', `daily:${backupDate}`, null, `${backupDate}.json`, meta, {
    backupDate,
    timezone: 'Asia/Kolkata',
    immutable: true,
  }, data, data);
}

export interface LastBackupInput {
  available: boolean;
  generation: number;
  sha256: string | null;
  content: string | null;
  unavailableReason?: string;
}

export function buildDeletedProjectArtifact(meta: SnapshotMeta, idx: SnapshotIndex, info: {
  projectId: string;
  projectCode: string;
  projectName: string;
  detectedAt: string;
  lastBackup: LastBackupInput;
}): BuiltArtifact {
  const tombstones = idx.tombstonesByProject.get(info.projectId) || [];
  const projectTombstone = tombstones
    .filter((t) => t.tableName === 'Project' && t.eventKind === 'ROW_DELETED' && t.rowId === info.projectId)
    .slice(-1)[0] || null;

  let lastData: Row | null = null;
  let lastManifest: Row | null = null;
  let lastReason = info.lastBackup.unavailableReason || null;
  if (info.lastBackup.available && info.lastBackup.content) {
    try {
      const parsed = JSON.parse(info.lastBackup.content);
      lastData = parsed.data || null;
      lastManifest = parsed.manifest || null;
    } catch {
      lastReason = 'The retained copy of the last verified backup could not be parsed.';
      lastData = null;
    }
  }

  // Latest ROW_DELETED tombstone per table+row is the record's final state at deletion time.
  const finalByTable = new Map<string, Map<string, Row>>();
  for (const t of tombstones) {
    if (t.eventKind !== 'ROW_DELETED') continue;
    const m = finalByTable.get(t.tableName) || new Map<string, Row>();
    m.set(String(t.rowId), t);
    finalByTable.set(t.tableName, m);
  }

  const reconstructed: Record<string, Row[]> = {};
  const deletedWithoutTombstone: Row[] = [];
  const handled = new Set<string>();
  const businessSections = ['project', 'client', 'workPackages', 'quotations', 'quotationItems', 'budget',
    'budgetRevisions', 'expenses', 'expenseHistory', 'labourRecords', 'materialRecords', 'materialHistory',
    'clientPayments', 'progressUpdates', 'projectAssignments'];

  for (const section of businessSections) {
    const table = SECTION_TABLES[section];
    const fromTomb = finalByTable.get(table) || new Map<string, Row>();
    const rows: Row[] = [];
    const seen = new Set<string>();
    for (const r of (lastData?.[section] as Row[] | undefined) || []) {
      const id = String(r.id);
      seen.add(id);
      const t = fromTomb.get(id);
      if (t) rows.push({ id, source: 'tombstone', deletedAt: t.occurredAt, viaCascade: t.viaCascade, record: t.rowData });
      else {
        rows.push({ id, source: 'lastBackup', record: r });
        deletedWithoutTombstone.push({ section, table, id });
      }
    }
    for (const [id, t] of fromTomb) {
      if (seen.has(id)) continue;
      rows.push({ id, source: 'tombstone', deletedAt: t.occurredAt, viaCascade: t.viaCascade, record: t.rowData });
    }
    rows.sort((a, b) => a.id.localeCompare(b.id));
    reconstructed[section] = rows;
    handled.add(table);
  }

  const notes: string[] = [];
  if (!projectTombstone) {
    notes.push('No tombstone exists for the project row itself: it was removed without tombstone protection ' +
      '(protection absent, bypassed, or the deletion predates it). Contents are limited to the last verified backup and any child tombstones.');
  }
  if (!lastData) {
    notes.push(`The last verified project backup is not available (${lastReason || 'never backed up'}). ` +
      'Only records with tombstones can be reconstructed; any other record that existed is unrecoverable from backup data.');
  }
  if (deletedWithoutTombstone.length) {
    notes.push(`${deletedWithoutTombstone.length} record(s) appear in the last verified backup but have no tombstone. ` +
      'They are reproduced as of that backup; changes made to them after it are unrecoverable.');
  }
  notes.push('Records with source "tombstone" are reproduced exactly as they were at the moment of deletion.');
  notes.push('Nothing in this file is inferred or invented; absent information is stated as absent.');

  const data: Row = {
    deletion: {
      projectId: info.projectId,
      projectCode: info.projectCode,
      projectName: info.projectName,
      detectedAt: info.detectedAt,
      projectTombstone,
      tombstoneCount: tombstones.length,
      deletionRecordedByTombstone: Boolean(projectTombstone),
    },
    lastVerifiedBackup: {
      available: Boolean(lastData),
      generation: lastData ? info.lastBackup.generation : null,
      sha256: lastData ? info.lastBackup.sha256 : null,
      capturedAt: lastManifest?.capturedAt ?? null,
      unavailableReason: lastData ? null : (lastReason || 'never backed up'),
      data: lastData,
    },
    tombstones,
    reconstruction: {
      sections: reconstructed,
      deletedWithoutTombstone,
      notes,
    },
  };

  const sectionData: Sections = { tombstones, ...Object.fromEntries(Object.entries(reconstructed).map(([k, v]) => [`reconstructed.${k}`, v])) };
  return finalizeArtifact('DELETED_PROJECT', info.projectId, info.projectId, DELETED_PROJECT_FILE_NAME, meta, {
    projectId: info.projectId,
    projectCode: info.projectCode,
    projectName: info.projectName,
    immutable: true,
    completeness: {
      projectTombstone: Boolean(projectTombstone),
      lastBackupAvailable: Boolean(lastData),
      recordsWithoutTombstone: deletedWithoutTombstone.length,
    },
  }, data, sectionData);
}

/** Re-checks a downloaded artifact: JSON, manifest identity, section counts/hashes and the data hash. */
export function verifyArtifactContent(content: string, expect: {
  kind: ArtifactKind;
  generation?: number;
  projectId?: string | null;
  sha256?: string;
}): { ok: boolean; problems: string[]; manifest: Row | null } {
  const problems: string[] = [];
  if (expect.sha256 && sha256Hex(Buffer.from(content, 'utf8')) !== expect.sha256) problems.push('sha256 mismatch');
  let parsed: Row;
  try {
    parsed = JSON.parse(content);
  } catch {
    return { ok: false, problems: [...problems, 'invalid JSON'], manifest: null };
  }
  const manifest = parsed?.manifest;
  const data = parsed?.data;
  if (!manifest || !data) return { ok: false, problems: [...problems, 'manifest or data missing'], manifest: null };
  if (manifest.artifactKind !== expect.kind) problems.push('artifact kind mismatch');
  if (expect.generation !== undefined && Number(manifest.generation) !== expect.generation) problems.push('generation mismatch');
  if (expect.projectId && manifest.projectId !== expect.projectId) problems.push('projectId mismatch');
  if (hashOf(data) !== manifest.dataSha256) problems.push('data hash mismatch');

  const sectionSource: Record<string, unknown> = expect.kind === 'DELETED_PROJECT'
    ? { tombstones: data.tombstones, ...Object.fromEntries(Object.entries(data.reconstruction?.sections || {}).map(([k, v]) => [`reconstructed.${k}`, v])) }
    : data;
  const sections = manifest.sections || {};
  for (const [name, summary] of Object.entries<any>(sections)) {
    const rows = sectionSource[name];
    if (!Array.isArray(rows)) {
      problems.push(`section ${name}: missing`);
      continue;
    }
    const count = Array.isArray(rows) ? rows.length : 0;
    if (count !== summary.count) problems.push(`section ${name}: count ${count} != ${summary.count}`);
    if (hashOf(rows) !== summary.sha256) problems.push(`section ${name}: hash mismatch`);
  }
  if (Object.keys(sections).length === 0) problems.push('manifest has no sections');
  return { ok: problems.length === 0, problems, manifest };
}
