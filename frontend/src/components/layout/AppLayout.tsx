import React, { useState } from 'react';
import { Outlet } from 'react-router-dom';
import { Header } from './Header';
import { MobileDrawer, MobileBottomBar } from './MobileNav';
import { PwaInstallBanner } from '../common/PwaInstallBanner';

export const AppLayout: React.FC = () => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  return (
    <div className="min-h-screen flex flex-col bg-surface-bg text-content-primary">
      {/* 1. Global Horizontal Top Navbar (All Navigation at the Top) */}
      <Header onOpenMobileMenu={() => setMobileMenuOpen(true)} />

      {/* 2. Full-Width Workspace (No sidebar on the side) */}
      <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto space-y-6 pb-20 lg:pb-10">
        <Outlet />
      </main>

      {/* Mobile Slide Drawer (Only for touch drawer on small mobile viewports) */}
      <MobileDrawer isOpen={mobileMenuOpen} onClose={() => setMobileMenuOpen(false)} />

      {/* PWA In-App Install Banner */}
      <PwaInstallBanner />

      {/* Mobile Bottom Navigation Bar */}
      <MobileBottomBar />
    </div>
  );
};

