import React, { Suspense, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { Header } from './Header';
import { MobileDrawer, MobileBottomBar } from './MobileNav';
import { PwaInstallBanner } from '../common/PwaInstallBanner';
import { LoadingSpinner } from '../common/LoadingSpinner';
import { RouteErrorBoundary } from '../common/RouteErrorBoundary';

export const AppLayout: React.FC = () => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const location = useLocation();

  return (
    <div className="flex h-screen overflow-hidden bg-surface-bg text-content-primary">

      {/* ── LEFT SIDEBAR (desktop only) ───────────────────────────────── */}
      <div className="hidden lg:flex flex-col flex-shrink-0 h-screen">
        <Sidebar
          collapsed={sidebarCollapsed}
          onToggleCollapse={() => setSidebarCollapsed((v) => !v)}
        />
      </div>

      {/* ── RIGHT PANEL (header + scrollable content) ─────────────────── */}
      <div className="flex flex-col flex-1 min-w-0 overflow-hidden">
        {/* Top header bar */}
        <Header onOpenMobileMenu={() => setMobileMenuOpen(true)} />

        {/* Scrollable page content — keep shell mounted during lazy route loads & isolate route errors */}
        <main className="flex-1 overflow-y-auto p-4 sm:p-5 lg:p-6 pb-20 lg:pb-6">
          <RouteErrorBoundary resetKey={`${location.pathname}${location.search}`}>
            <Suspense
              fallback={
                <div className="flex items-center justify-center min-h-[50vh]">
                  <LoadingSpinner size="lg" label="Loading module..." />
                </div>
              }
            >
              <Outlet />
            </Suspense>
          </RouteErrorBoundary>
        </main>
      </div>

      {/* ── MOBILE DRAWER ─────────────────────────────────────────────── */}
      <MobileDrawer isOpen={mobileMenuOpen} onClose={() => setMobileMenuOpen(false)} />

      {/* ── PWA install banner ────────────────────────────────────────── */}
      <PwaInstallBanner />

      {/* ── MOBILE BOTTOM BAR ─────────────────────────────────────────── */}
      <MobileBottomBar />
    </div>
  );
};
