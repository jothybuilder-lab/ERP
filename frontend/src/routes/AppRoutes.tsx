import React, { Suspense, lazy } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { AppLayout } from '../components/layout/AppLayout';
import { LoadingSpinner } from '../components/common/LoadingSpinner';

const PageLoader: React.FC = () => (
  <div className="flex items-center justify-center min-h-[50vh]">
    <LoadingSpinner size="lg" label="Loading module..." />
  </div>
);

// Route-based Code Splitting (Lazy Loading) for Ultra-Fast Initial Loads
const LoginPage = lazy(() => import('../pages/LoginPage').then((m) => ({ default: m.LoginPage })));
const AdminDashboardPage = lazy(() => import('../pages/admin/AdminDashboardPage').then((m) => ({ default: m.AdminDashboardPage })));
const FinancialOverviewPage = lazy(() => import('../pages/admin/FinancialOverviewPage').then((m) => ({ default: m.FinancialOverviewPage })));
const ProjectProfitabilityPage = lazy(() => import('../pages/admin/ProjectProfitabilityPage').then((m) => ({ default: m.ProjectProfitabilityPage })));
const ProjectsPage = lazy(() => import('../pages/admin/ProjectsPage').then((m) => ({ default: m.ProjectsPage })));
const ProjectWorkspacePage = lazy(() => import('../pages/admin/ProjectWorkspacePage').then((m) => ({ default: m.ProjectWorkspacePage })));
const ExpenseApprovalsPage = lazy(() => import('../pages/admin/ExpenseApprovalsPage').then((m) => ({ default: m.ExpenseApprovalsPage })));
const QuotationGeneratorPage = lazy(() => import('../pages/admin/QuotationGeneratorPage').then((m) => ({ default: m.QuotationGeneratorPage })));
const ReportsPage = lazy(() => import('../pages/admin/ReportsPage').then((m) => ({ default: m.ReportsPage })));
const DailyUpdatesPage = lazy(() => import('../pages/admin/DailyUpdatesPage').then((m) => ({ default: m.DailyUpdatesPage })));
const NotificationsPage = lazy(() => import('../pages/admin/NotificationsPage').then((m) => ({ default: m.NotificationsPage })));
const SiteEngineersPage = lazy(() => import('../pages/admin/SiteEngineersPage').then((m) => ({ default: m.SiteEngineersPage })));
const SiteEngineerDashboardPage = lazy(() => import('../pages/siteEngineer/SiteEngineerDashboardPage').then((m) => ({ default: m.SiteEngineerDashboardPage })));
const DailyExpenseEntryPage = lazy(() => import('../pages/siteEngineer/DailyExpenseEntryPage').then((m) => ({ default: m.DailyExpenseEntryPage })));
const MaterialDeliveryPage = lazy(() => import('../pages/siteEngineer/MaterialDeliveryPage').then((m) => ({ default: m.MaterialDeliveryPage })));
const LabourLogPage = lazy(() => import('../pages/siteEngineer/LabourLogPage').then((m) => ({ default: m.LabourLogPage })));
const MySubmissionsPage = lazy(() => import('../pages/siteEngineer/MySubmissionsPage').then((m) => ({ default: m.MySubmissionsPage })));
const UIComponentShowcasePage = lazy(() => import('../pages/UIComponentShowcasePage').then((m) => ({ default: m.UIComponentShowcasePage })));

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
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
      </Suspense>
    );
  }

  return (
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
          <Route
            path="/expenses"
            element={isAdmin ? <ExpenseApprovalsPage /> : <Navigate to="/submit-expense" replace />}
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
          <Route
            path="/reports"
            element={isAdmin ? <ReportsPage /> : <Navigate to="/" replace />}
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
  );
};
