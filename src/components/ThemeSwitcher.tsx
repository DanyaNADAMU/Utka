'use client';

import { useEffect, useState } from 'react';

// Theme is a class on <html>, set before first paint by the inline script in the
// root layout. This component only mirrors and changes it: reading the class
// during render would mismatch on the server, so the initial value is read after
// mount.
//
// Order of truth: park cookie (`park_theme`, shared across *.nada.mu), then
// localStorage, then the system preference — the same order the panel's script
// uses, so the button never disagrees with what the page is showing.
type Theme = 'light' | 'dark';

const STORAGE_KEY = 'park_theme';
const COOKIE = 'park_theme';
// Only set when the deployment asks for it: a public clone must not claim a
// domain it does not own.
const COOKIE_DOMAIN = process.env.NEXT_PUBLIC_THEME_COOKIE_DOMAIN ?? '';

function apply(theme: Theme) {
  const root = document.documentElement;
  root.classList.toggle('dark', theme === 'dark');
  root.style.colorScheme = theme;
}

export default function ThemeSwitcher() {
  const [theme, setTheme] = useState<Theme | null>(null);

  useEffect(() => {
    setTheme(document.documentElement.classList.contains('dark') ? 'dark' : 'light');
  }, []);

  const toggle = () => {
    const next: Theme = (theme ?? 'dark') === 'dark' ? 'light' : 'dark';
    setTheme(next);
    apply(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      /* storage may be blocked; the cookie still carries the choice */
    }
    if (COOKIE_DOMAIN) {
      document.cookie = `${COOKIE}=${next}; Domain=${COOKIE_DOMAIN}; Path=/; SameSite=Lax; Secure; max-age=31536000`;
    }
  };

  return (
    <button
      type="button"
      onClick={toggle}
      className="flex items-center gap-2 px-3 py-1.5 rounded-md hover:bg-muted transition-colors border border-border"
      title="Switch theme / Переключить тему"
      aria-label="Switch theme"
      aria-pressed={theme === 'dark'}
    >
      <span className="text-lg leading-none" aria-hidden="true">
        {theme === 'dark' ? '◐' : '◑'}
      </span>
      <span className="text-sm font-medium uppercase tracking-wider text-foreground">
        {theme ?? '…'}
      </span>
    </button>
  );
}
