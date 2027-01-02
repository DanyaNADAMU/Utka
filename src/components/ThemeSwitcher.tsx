'use client';

import { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';

type Theme = 'light' | 'dark';

const STORAGE_KEY = 'park_theme';
const COOKIE = 'park_theme';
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
      className="inline-flex items-center justify-center h-8 w-8 rounded-lg border border-border bg-card text-foreground hover:bg-muted transition-colors"
      title="Switch theme / Переключить тему"
      aria-label="Switch theme"
      aria-pressed={theme === 'dark'}
    >
      {theme === 'dark' ? (
        <Sun className="w-3.5 h-3.5 text-muted-foreground" />
      ) : (
        <Moon className="w-3.5 h-3.5 text-muted-foreground" />
      )}
    </button>
  );
}
