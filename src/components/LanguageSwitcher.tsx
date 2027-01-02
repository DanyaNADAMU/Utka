'use client';

import { useRouter } from 'next/navigation';
import { Globe } from 'lucide-react';

export default function LanguageSwitcher() {
  const router = useRouter();
  const currentLocale =
    typeof document !== 'undefined'
      ? (document.cookie.includes('NEXT_LOCALE=en') ? 'en' : 'ru')
      : 'ru';

  const toggleLanguage = () => {
    const newLocale = currentLocale === 'ru' ? 'en' : 'ru';
    const basePath = (process.env.NEXT_PUBLIC_BASE_PATH || '').replace(/\/+$/, '');
    document.cookie = `NEXT_LOCALE=${newLocale}; path=${basePath || '/'}; max-age=31536000`;
    router.refresh();
  };

  return (
    <button
      type="button"
      onClick={toggleLanguage}
      className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-border bg-card text-foreground hover:bg-muted transition-colors text-xs font-mono font-medium uppercase"
      title="Switch language / Переключить язык"
      aria-label="Switch language"
    >
      <Globe className="w-3.5 h-3.5 text-muted-foreground" />
      <span>{currentLocale}</span>
    </button>
  );
}
