import { describe, expect, it, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';

let isAdmin = true;
vi.mock('../../../context/AuthContext', () => ({
  useAuth: () => ({ currentUser: { fullName: 'Test User' }, isAdmin, logout: () => undefined }),
}));

import { Sidebar } from '../Sidebar';
import reportsSource from '../../../pages/admin/ReportsPage.tsx?raw';
import backupPageSource from '../../../pages/admin/BackupRecoveryPage.tsx?raw';
import routesSource from '../../../routes/AppRoutes.tsx?raw';
import dashboardSource from '../../admin/BackupDashboardCard.tsx?raw';
import driveCardSource from '../../admin/GoogleDriveBackupCard.tsx?raw';

const render = (location: string, admin: boolean) => {
  isAdmin = admin;
  return renderToStaticMarkup(React.createElement(StaticRouter, { location }, React.createElement(Sidebar)));
};
const sources: Record<string, string> = {
  'pages/admin/ReportsPage.tsx': reportsSource,
  'pages/admin/BackupRecoveryPage.tsx': backupPageSource,
  'routes/AppRoutes.tsx': routesSource,
  'components/admin/BackupDashboardCard.tsx': dashboardSource,
  'components/admin/GoogleDriveBackupCard.tsx': driveCardSource,
};
const src = (rel: string) => sources[rel];

describe('Backup & Recovery navigation', () => {
  it('Admin sidebar lists Backup & Recovery directly after Reports & Exports, linking to /backup-recovery', () => {
    const html = render('/', true);
    expect(html).toContain('Backup &amp; Recovery');
    expect(html).toContain('href="/backup-recovery"');
    expect(html.indexOf('Reports &amp; Exports')).toBeGreaterThan(-1);
    expect(html.indexOf('Backup &amp; Recovery')).toBeGreaterThan(html.indexOf('Reports &amp; Exports'));
    // nothing between the two items except the Backup link markup
    const between = html.slice(html.indexOf('Reports &amp; Exports'), html.indexOf('Backup &amp; Recovery'));
    expect(between).not.toContain('Site Engineers');
  });

  it('shows the active state on the Backup & Recovery item only on its own route', () => {
    const active = render('/backup-recovery', true);
    const link = /<a[^>]*href="\/backup-recovery"[^>]*>/.exec(active)![0];
    expect(link).toContain('bg-purple-primary');
    const reportsLink = /<a[^>]*href="\/reports"[^>]*>/.exec(active)![0];
    expect(reportsLink).not.toContain('bg-purple-primary');
    const other = /<a[^>]*href="\/backup-recovery"[^>]*>/.exec(render('/reports', true))![0];
    expect(other).not.toContain('bg-purple-primary');
  });

  it('Site Engineers never see the Backup & Recovery item', () => {
    const html = render('/', false);
    expect(html).not.toContain('Backup &amp; Recovery');
    expect(html).not.toContain('/backup-recovery');
    expect(html).not.toContain('Reports &amp; Exports');
  });
});

describe('Reports & Exports / routing guards', () => {
  it('Reports & Exports no longer imports or renders any backup UI or backup API', () => {
    const reports = src('pages/admin/ReportsPage.tsx');
    for (const forbidden of ['GoogleDriveBackupCard', 'BackupDashboardCard', '/api/backup', 'Automatic Backups']) {
      expect(reports, forbidden).not.toContain(forbidden);
    }
  });

  it('the Backup & Recovery page hosts both the Google Drive connection and the backup dashboard', () => {
    const page = src('pages/admin/BackupRecoveryPage.tsx');
    expect(page).toContain('<GoogleDriveBackupCard />');
    expect(page).toContain('<BackupDashboardCard />');
    expect(page).toContain('Backup &amp; Recovery');
  });

  it('/backup-recovery is Admin-only and the OAuth return path is forwarded from /reports', () => {
    const routes = src('routes/AppRoutes.tsx');
    expect(routes).toMatch(/path="\/backup-recovery"\s+element=\{isAdmin \? <BackupRecoveryPage \/> : <Navigate to="\/" replace \/>\}/);
    expect(routes).toContain("has('google_drive')");
    expect(routes).toContain('`/backup-recovery${search}`');
    expect(routes).toMatch(/if \(!isAdmin\) return <Navigate to="\/" replace \/>;/);
  });

  it('every backup control keeps its existing API endpoint', () => {
    const dash = src('components/admin/BackupDashboardCard.tsx');
    for (const ep of ['/api/backup/system/dashboard', '/api/backup/system/runs', '/api/backup/system/enable', '/api/backup/system/disable',
      '/api/backup/system/incarnation/rotate', '/api/backup/system/scan-unknown', '/resume`', '/retry`', '/abandon`', '/resolve`']) {
      expect(dash, ep).toContain(ep);
    }
    const drive = src('components/admin/GoogleDriveBackupCard.tsx');
    for (const ep of ['/api/backup/google/connect', '/api/backup/google/status']) expect(drive, ep).toContain(ep);
  });
});
