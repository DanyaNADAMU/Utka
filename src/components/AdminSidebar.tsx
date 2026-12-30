'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslation } from '@/i18n/LanguageProvider';
import LanguageSwitcher from './LanguageSwitcher';
import ThemeSwitcher from './ThemeSwitcher';
import GlobalAutoRefresh from './GlobalAutoRefresh';
import { ShieldCheck } from 'lucide-react';

export default function AdminSidebar({ userEmail }: { userEmail: string }) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const pathname = usePathname();
  const dict = useTranslation();

  const links = [
    { href: '/admin', label: dict.admin.sidebar.dashboard, icon: '📊' },
    { href: '/admin/users', label: dict.admin.sidebar.users, icon: '👥' },
    { href: '/admin/nodes', label: dict.admin.sidebar.nodes, icon: '🖥️' },
    { href: '/admin/settings', label: dict.admin.sidebar.settings, icon: '🛠️' },
  ];

  // Close mobile sidebar on route change
  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  return (
    <>
      {/* Mobile Header */}
      <div className="md:hidden flex items-center justify-between p-4 bg-card border-b border-border w-full shrink-0 z-40 relative">
        <Link href="/" className="flex items-center gap-2.5">
          <ShieldCheck className="w-7 h-7 text-primary shrink-0" />
          <h1 className="font-bold bg-gradient-to-r from-primary to-primary/60 bg-clip-text text-transparent text-xl">
            Dash
          </h1>
        </Link>
        <button 
          onClick={() => setMobileOpen(!mobileOpen)}
          className="text-foreground hover:text-foreground p-2 rounded-lg hover:bg-muted transition-colors"
          title="Меню"
        >
          <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 6h16M4 12h16M4 18h16"></path>
          </svg>
        </button>
      </div>

      {/* Mobile Overlay */}
      {mobileOpen && (
        <div 
          className="md:hidden fixed inset-0 bg-scrim/70 z-40 backdrop-blur-sm" 
          onClick={() => setMobileOpen(false)} 
        />
      )}

      {/* Sidebar */}
      <aside className={`
        fixed md:relative z-50 h-full inset-y-0 left-0
        ${mobileOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'}
        ${collapsed ? 'md:w-20' : 'md:w-64'} w-64
        bg-card border-r border-border flex flex-col transition-all duration-300 shrink-0
      `}>
        <div className={`h-20 border-b border-border flex items-center ${collapsed ? 'justify-center' : 'justify-between px-6'}`}>
        {!collapsed && (
          <Link href="/" className="flex items-center gap-2.5 min-w-0">
            <ShieldCheck className="w-7 h-7 text-primary shrink-0" />
            <h1 className="font-bold bg-gradient-to-r from-primary to-primary/60 bg-clip-text text-transparent truncate transition-all duration-300 text-xl">
              Dash
            </h1>
          </Link>
        )}
        <button 
          onClick={() => setCollapsed(!collapsed)}
          className="hidden md:block text-foreground hover:text-foreground p-2 rounded-lg hover:bg-muted transition-colors flex-shrink-0"
          title="Меню"
        >
          <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 6h16M4 12h16M4 18h16"></path>
          </svg>
        </button>
      </div>
      
      <nav className="flex-1 p-4 space-y-2 overflow-x-hidden custom-scrollbar">
        {links.map(link => {
          const isActive = pathname === link.href;
          return (
            <Link 
              key={link.href} 
              href={link.href} 
              className={`flex items-center ${collapsed ? 'justify-center px-0' : 'space-x-3 px-4'} py-3 text-foreground rounded-xl transition-all duration-200
                ${isActive ? 'bg-muted text-foreground border border-border shadow-sm' : 'hover:bg-muted hover:text-foreground border border-transparent'}`}
              title={collapsed ? link.label : undefined}
            >
              <span className={`text-lg transition-transform ${isActive && !collapsed ? 'scale-110' : ''}`}>{link.icon}</span>
              {!collapsed && <span className="font-medium text-sm whitespace-nowrap">{link.label}</span>}
            </Link>
          );
        })}
      </nav>
      
      <div className={`p-4 border-t border-border flex flex-col items-center gap-3 ${collapsed ? 'justify-center' : ''}`}>
        {!collapsed ? (
          <div className="flex items-center justify-between w-full gap-2">
            <ThemeSwitcher />
            <LanguageSwitcher />
            <GlobalAutoRefresh collapsed={false} />
          </div>
        ) : (
          <GlobalAutoRefresh collapsed={true} />
        )}
        {!collapsed ? (
          <div className="text-xs font-medium text-muted-foreground truncate bg-background px-3 py-2.5 rounded-lg border border-border w-full text-center">
            {userEmail}
          </div>
        ) : (
          <div className="text-xs font-medium text-muted-foreground truncate w-10 h-10 rounded-full bg-background flex items-center justify-center border border-border shadow-inner" title={userEmail}>
            {userEmail.charAt(0).toUpperCase()}
          </div>
        )}
      </div>
    </aside>
    </>
  );
}
