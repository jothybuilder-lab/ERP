import React, { Suspense, lazy } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { AppLayout } from '../components/layout/AppLayout';
import { LoadingSpinner } from '../components/common/LoadingSpinner';
import { RouteErrorBoundary } from '../components/common/RouteErrorBoundary';

const PageLoader: React.FC = () => (
  <div className="flex items-center justify-center min-h-[50vh]">
    <LoadingSpinner size="lg" label="Loading module..." />
  </div>
);

/**
 * Wraps `React.lazy` with retry + a single guarded page reload on stale-chunk /
 * Vite Outdated-Optimize-Dep errors so route transitions never get stuck on a blank screen.
 */
function lazyWithRetry<T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T }>
) {
  return lazy(async () => {
    const reloadFlagKey = 'jb_lazy_chunk_reloaded';
    try {
      const mod = await factory();
      sessionStorage.removeItem(reloadFlagKey);
      return mod;
    } catch (firstErr) {
      // Retry once after a short delay (handles transient Vite dev dep re-optimization)
      await new Promise((r) => setTimeout(r, 150));
      try {
        const mod = await factory();
        sessionStorage.removeItem(reloadFlagKey);
        return mod;
      } catch (retryErr) {
        if (!sessionStorage.getItem(reloadFlagKey)) {
          sessionStorage.setItem(reloadFlagKey, '1');
          window.location.reload();
          // Keep Suspense pending while browser reloads instead of flashing an error screen
          return new Promise<{ default: T }>(() => {});
        }
        throw retryErr;
      }
    }
  });
}

// Route-based Code Splitting (Lazy Loading) for Ultra-Fast Initial Loads
const LoginPage = lazyWithRetry(() => import('../pages/LoginPage').then((m) => ({ default: m.LoginPage })));
const AdminDashboardPage = lazyWithRetry(() => import('../pages/admin/AdminDashboardPage').then((m) => ({ default: m.AdminDashboardPage })));
const FinancialOverviewPage = lazyWithRetry(() => import('../pages/admin/FinancialOverviewPage').then((m) => ({ default: m.FinancialOverviewPage })));
const ProjectProfitabilityPage = lazyWithRetry(() => import('../pages/admin/ProjectProfitabilityPage').then((m) => ({ default: m.ProjectProfitabilityPage })));
const ProjectsPage = lazyWithRetry(() => import('../pages/admin/ProjectsPage').then((m) => ({ default: m.ProjectsPage })));
const ProjectWorkspacePage = lazyWithRetry(() => import('../pages/admin/ProjectWorkspacePage').then((m) => ({ default: m.ProjectWorkspacePage })));
const QuotationGeneratorPage = lazyWithRetry(() => import('../pages/admin/QuotationGeneratorPage').then((m) => ({ default: m.QuotationGeneratorPage })));
const ReportsPage = lazyWithRetry(() => import('../pages/admin/ReportsPage').then((m) => ({ default: m.ReportsPage })));
const BackupRecoveryPage = lazyWithRetry(() => import('../pages/admin/BackupRecoveryPage').then((m) => ({ default: m.BackupRecoveryPage })));
const DailyUpdatesPage = lazyWithRetry(() => import('../pages/admin/DailyUpdatesPage').then((m) => ({ default: m.DailyUpdatesPage })));
const SiteEngineersPage = lazyWithRetry(() => import('../pages/admin/SiteEngineersPage').then((m) => ({ default: m.SiteEngineersPage })));
const SiteEngineerDashboardPage = lazyWithRetry(() => import('../pages/siteEngineer/SiteEngineerDashboardPage').then((m) => ({ default: m.SiteEngineerDashboardPage })));
const DailyExpenseEntryPage = lazyWithRetry(() => import('../pages/siteEngineer/DailyExpenseEntryPage').then((m) => ({ default: m.DailyExpenseEntryPage })));
const MaterialDeliveryPage = lazyWithRetry(() => import('../pages/siteEngineer/MaterialDeliveryPage').then((m) => ({ default: m.MaterialDeliveryPage })));
const LabourLogPage = lazyWithRetry(() => import('../pages/siteEngineer/LabourLogPage').then((m) => ({ default: m.LabourLogPage })));
const MySubmissionsPage = lazyWithRetry(() => import('../pages/siteEngineer/MySubmissionsPage').then((m) => ({ default: m.MySubmissionsPage })));
const UIComponentShowcasePage = lazyWithRetry(() => import('../pages/UIComponentShowcasePage').then((m) => ({ default: m.UIComponentShowcasePage })));

/**
 * Reports & Exports. The Google OAuth callback (backend) still redirects to `/reports?google_drive=...`; the Google Drive
 * connection now lives on Backup & Recovery, so those return trips are forwarded there with their query string intact.
 */
const ReportsRoute: React.FC<{ isAdmin: boolean }> = ({ isAdmin }) => {
  const { search } = useLocation();
  if (!isAdmin) return <Navigate to="/" replace />;
  if (new URLSearchParams(search).has('google_drive')) return <Navigate to={`/backup-recovery${search}`} replace />;
  return <ReportsPage />;
};

export const AppRoutes: React.FC = () => {
  const { isAuthenticated, isAdmin, isRestoringSession } = useAuth();

  // While we are validating the saved token against /api/auth/me, show a full-screen
  // loader instead of immediately redirecting to /login.  This prevents the blank-page
  // flash and incorrect login redirect that happened on every tab-switch / hard-reload.
  if (isRestoringSession) {
    return <PageLoader />;
  }

  if (!isAuthenticated) {
    return (
      <RouteErrorBoundary>
        <Suspense fallback={<PageLoader />}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="*" element={<Navigate to="/login" replace />} />
          </Routes>
        </Suspense>
      </RouteErrorBoundary>
    );
  }

  return (
    <RouteErrorBoundary>
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route element={<AppLayout />}>
            {/* Dynamic Home Route based on Role */}
            <Route
              path="/"
              element={isAdmin ? <AdminDashboardPage /> : <SiteEngineerDashboardPage />}
            />

            {/* Individual Project Workspace - Isolated by Project ID */}
            <Route path="/projects/:projectId" element={<ProjectWorkspacePage />} />

            {/* Admin Navigation Routes - Protected from unauthorized Site Engineer access */}
            <Route path="/projects" element={<ProjectsPage />} />
            <Route
              path="/financial-overview"
              element={isAdmin ? <FinancialOverviewPage /> : <Navigate to="/" replace />}
            />
            <Route
              path="/project-profitability"
              element={isAdmin ? <ProjectProfitabilityPage /> : <Navigate to="/" replace />}
            />
            <Route path="/labour-log" element={<LabourLogPage />} />
            <Route path="/materials" element={<MaterialDeliveryPage />} />
            <Route
              path="/quotations"
              element={isAdmin ? <QuotationGeneratorPage /> : <Navigate to="/" replace />}
            />
            {/* Admin submissions console (approve / reject / disburse) — never for Site Engineers */}
            <Route path="/daily-updates" element={isAdmin ? <DailyUpdatesPage /> : <Navigate to="/my-submissions" replace />} />
            <Route path="/engineer-updates" element={isAdmin ? <DailyUpdatesPage /> : <Navigate to="/my-submissions" replace />} />
            <Route path="/notifications" element={<Navigate to="/" replace />} />
            <Route
              path="/engineers"
              element={isAdmin ? <SiteEngineersPage /> : <Navigate to="/" replace />}
            />
            {/* Reports & Exports: Admin only (API also returns 403 to Site Engineers) */}
            <Route path="/reports" element={<ReportsRoute isAdmin={isAdmin} />} />
            {/* Backup & Recovery: Admin only (every /api/backup/* endpoint also returns 403 to Site Engineers) */}
            <Route
              path="/backup-recovery"
              element={isAdmin ? <BackupRecoveryPage /> : <Navigate to="/" replace />}
            />

            {/* Site Engineer Routes */}
            <Route path="/submit-expense" element={<DailyExpenseEntryPage />} />
            <Route path="/materials-delivered" element={<MaterialDeliveryPage />} />
            <Route path="/labour-log" element={<LabourLogPage />} />
            <Route path="/my-submissions" element={<MySubmissionsPage />} />
            <Route path="/progress-updates" element={<Navigate to="/my-submissions" replace />} />

            {/* Interactive UI Showcase */}
            <Route path="/showcase" element={<UIComponentShowcasePage />} />

            {/* Fallback */}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </Suspense>
    </RouteErrorBoundary>
  );
};
