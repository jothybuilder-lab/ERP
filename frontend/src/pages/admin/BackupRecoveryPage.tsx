import React from 'react';
import { DatabaseBackup } from 'lucide-react';
import { GoogleDriveBackupCard } from '../../components/admin/GoogleDriveBackupCard';
import { BackupDashboardCard } from '../../components/admin/BackupDashboardCard';

/**
 * Backup & Recovery (Admin only — the route, the sidebar item and every /api/backup/* endpoint enforce this).
 * Hosts the Google Drive connection and the automatic-backup dashboard that used to live inside Reports & Exports.
 */
export const BackupRecoveryPage: React.FC = () => (
  <div className="space-y-6 pb-12 max-w-7xl mx-auto w-full">
    {/* Page header */}
    <header className="bg-gradient-to-r from-[#1E1A4A] via-[#292260] to-[#1E1A4A] p-6 rounded-3xl border border-white/10 shadow-lg text-white">
      <div className="flex items-start gap-4">
        <div className="w-12 h-12 rounded-2xl bg-white/10 ring-1 ring-white/20 flex items-center justify-center flex-shrink-0">
          <DatabaseBackup className="w-6 h-6 text-purple-100" />
        </div>
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] font-black uppercase tracking-widest px-2.5 py-0.5 rounded-full bg-white/10 text-purple-200 border border-white/10">
              Administration
            </span>
            <span className="text-[10px] text-white/50">• Admin only</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white font-sans">Backup &amp; Recovery</h1>
          <p className="text-xs sm:text-sm text-purple-200/70 max-w-3xl leading-relaxed">
            Connect Google Drive, monitor the nightly project-wise and complete backups, and manage deletion protection and recovery.
            Business-data exports remain under Reports &amp; Exports.
          </p>
        </div>
      </div>
    </header>

    {/* Google Drive connection */}
    <GoogleDriveBackupCard />

    {/* Backup health, schedule, protection, actions and history */}
    <BackupDashboardCard />
  </div>
);

export default BackupRecoveryPage;
