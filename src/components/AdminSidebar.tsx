'use client';

import { useState, useEffect } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  ArrowLeft,
  LayoutDashboard,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Server,
  Settings,
  Users,
  X,
} from 'lucide-react';
import { useTranslation } from '@/i18n/LanguageProvider';
import LanguageSwitcher from './LanguageSwitcher';
import ThemeSwitcher from './ThemeSwitcher';
import GlobalAutoRefresh from './GlobalAutoRefresh';
import duckMark from '@/app/icon.png';

export default function AdminSidebar({ userEmail }: { userEmail: string }) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const pathname = usePathname();
  const dict = useTranslation() as any;

  const links = [
    { href: '/admin', label: dict.admin.sidebar.dashboard, icon: LayoutDashboard },
    { href: '/admin/users', label: dict.admin.sidebar.users, icon: Users },
    { href: '/admin/nodes', label: dict.admin.sidebar.nodes, icon: Server },
    { href: '/admin/settings', label: dict.admin.sidebar.settings, icon: Settings },
  ];

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  return (
    <>
      {/* Mobile Header */}
      <div className="md:hidden flex items-center justify-between px-4 py-3 bg-card border-b border-border w-full shrink-0 z-40 relative">
        <Link href="/admin" className="flex items-center gap-2.5">
          <Image src={duckMark} alt="nada.mu" width={26} height={26} className="rounded-md shrink-0" />
          <span className="font-semibold tracking-tight text-foreground text-sm">dash.nada.mu</span>
        </Link>
        <button
          type="button"
          onClick={() => setMobileOpen(!mobileOpen)}
          className="inline-flex items-center justify-center h-8 w-8 rounded-lg border border-border bg-background text-foreground hover:bg-muted transition-colors"
          aria-label="Menu"
        >
          {mobileOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
        </button>
      </div>

      {/* Mobile Overlay */}
      {mobileOpen && (
        <div
          className="md:hidden fixed inset-0 bg-scrim z-40 backdrop-blur-sm"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed md:relative z-50 h-full inset-y-0 left-0
          ${mobileOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'}
          ${collapsed ? 'md:w-16' : 'md:w-60'} w-60
          bg-card border-r border-border flex flex-col transition-all duration-200 shrink-0`}
      >
        <div
          className={`h-14 border-b border-border flex items-center ${
            collapsed ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          {!collapsed && (
            <Link href="/admin" className="flex items-center gap-2.5 min-w-0">
              <Image src={duckMark} alt="nada.mu" width={26} height={26} className="rounded-md shrink-0" />
              <span className="font-semibold tracking-tight text-foreground truncate text-sm">
                dash.nada.mu
              </span>
            </Link>
          )}
          <button
            type="button"
            onClick={() => setCollapsed(!collapsed)}
            className="hidden md:inline-flex items-center justify-center h-8 w-8 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors shrink-0"
            title="Toggle sidebar"
            aria-label="Toggle sidebar"
          >
            {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-x-hidden">
          {links.map((link) => {
            const Icon = link.icon;
            const isActive =
              link.href === '/admin' ? pathname === '/admin' : pathname.startsWith(link.href);
            return (
              <Link
                key={link.href}
                href={link.href}
                className={`flex items-center ${
                  collapsed ? 'justify-center px-0' : 'gap-2.5 px-3'
                } h-9 rounded-lg text-sm font-medium transition-colors border ${
                  isActive
                    ? 'bg-accent text-accent-foreground border-border'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground border-transparent'
                }`}
                title={collapsed ? link.label : undefined}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {!collapsed && <span className="truncate">{link.label}</span>}
              </Link>
            );
          })}

          <div className="pt-2 mt-2 border-t border-border">
            <Link
              href="/"
              className={`flex items-center ${
                collapsed ? 'justify-center px-0' : 'gap-2.5 px-3'
              } h-9 rounded-lg text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground transition-colors`}
              title={collapsed ? dict.common?.back_to_cabinet || 'My devices' : undefined}
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              {!collapsed && (
                <span className="truncate">{dict.common?.back_to_cabinet || 'My devices'}</span>
              )}
            </Link>
          </div>
        </nav>

        <div className="p-3 border-t border-border flex flex-col gap-2">
          {!collapsed ? (
            <>
              <GlobalAutoRefresh collapsed={false} />
              <div className="flex items-center gap-2">
                <ThemeSwitcher />
                <LanguageSwitcher />
              </div>
              <div className="text-xs font-mono text-muted-foreground truncate bg-background px-2.5 py-2 rounded-lg border border-border">
                {userEmail}
              </div>
            </>
          ) : (
            <div className="flex flex-col items-center gap-2">
              <GlobalAutoRefresh collapsed={true} />
              <div
                className="text-xs font-mono font-semibold text-muted-foreground w-8 h-8 rounded-lg bg-background flex items-center justify-center border border-border"
                title={userEmail}
              >
                {userEmail.charAt(0).toUpperCase()}
              </div>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
