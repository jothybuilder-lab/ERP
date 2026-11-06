import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { AppLayout } from '../components/layout/AppLayout';
import { LoginPage } from '../pages/LoginPage';
import { AdminDashboardPage } from '../pages/admin/AdminDashboardPage';
import { FinancialOverviewPage } from '../pages/admin/FinancialOverviewPage';
import { ProjectsPage } from '../pages/admin/ProjectsPage';
import { ProjectWorkspacePage } from '../pages/admin/ProjectWorkspacePage';
import { ExpenseApprovalsPage } from '../pages/admin/ExpenseApprovalsPage';
import { QuotationGeneratorPage } from '../pages/admin/QuotationGeneratorPage';
import { ReportsPage } from '../pages/admin/ReportsPage';
import { DailyUpdatesPage } from '../pages/admin/DailyUpdatesPage';
import { NotificationsPage } from '../pages/admin/NotificationsPage';
import { SiteEngineersPage } from '../pages/admin/SiteEngineersPage';
import { SiteEngineerDashboardPage } from '../pages/siteEngineer/SiteEngineerDashboardPage';
import { DailyExpenseEntryPage } from '../pages/siteEngineer/DailyExpenseEntryPage';
import { MaterialDeliveryPage } from '../pages/siteEngineer/MaterialDeliveryPage';
import { LabourLogPage } from '../pages/siteEngineer/LabourLogPage';
import { DailyProjectUpdatePage } from '../pages/siteEngineer/DailyProjectUpdatePage';
import { UIComponentShowcasePage } from '../pages/UIComponentShowcasePage';

export const AppRoutes: React.FC = () => {
  const { isAuthenticated, isAdmin } = useAuth();

  if (!isAuthenticated) {
    return (
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  return (
    <Routes>
      <Route element={<AppLayout />}>
        {/* Dynamic Home Route based on Role */}
        <Route
          path="/"
          element={isAdmin ? <AdminDashboardPage /> : <SiteEngineerDashboardPage />}
        />

        {/* Individual Project Workspace - Isolated by Project ID */}
        <Route path="/projects/:projectId" element={<ProjectWorkspacePage />} />

        {/* Admin Navigation Routes */}
        <Route path="/projects" element={<ProjectsPage />} />
        <Route path="/financial-overview" element={<FinancialOverviewPage />} />
        <Route path="/expenses" element={<ExpenseApprovalsPage />} />
        <Route path="/labour-log" element={<LabourLogPage />} />
        <Route path="/materials" element={<MaterialDeliveryPage />} />
        <Route path="/quotations" element={<QuotationGeneratorPage />} />
        <Route path="/daily-updates" element={<DailyUpdatesPage />} />
        <Route path="/engineer-updates" element={<DailyUpdatesPage />} />
        <Route path="/notifications" element={<NotificationsPage />} />
        <Route path="/engineers" element={<SiteEngineersPage />} />
        <Route path="/reports" element={<ReportsPage />} />

        {/* Site Engineer Routes */}
        <Route path="/submit-expense" element={<DailyExpenseEntryPage />} />
        <Route path="/materials-delivered" element={<MaterialDeliveryPage />} />
        <Route path="/progress-updates" element={<DailyProjectUpdatePage />} />
        <Route path="/my-submissions" element={<ExpenseApprovalsPage />} />

        {/* Interactive UI Showcase */}
        <Route path="/showcase" element={<UIComponentShowcasePage />} />

        {/* Fallback */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
};
