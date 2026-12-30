'use client';

import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { useTranslation } from '@/i18n/LanguageProvider';

/**
 * Reliable copy-to-clipboard button for subscription links.
 *
 * Mobile browsers (especially Firefox for Android) can fail partial selections
 * on horizontally scrollable <code> elements or reject the async Clipboard API
 * in certain contexts, so this falls back to a hidden textarea + execCommand.
 */
export default function CopyLinkButton({ text }: { text: string }) {
  const dict = useTranslation() as any;
  const [copied, setCopied] = useState(false);

  const copyLabel = dict?.common?.copy || 'Copy';
  const copiedLabel = dict?.common?.copied || 'Copied';

  async function handleCopy() {
    let ok = false;
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        ok = true;
      } catch {
        ok = false;
      }
    }
    if (!ok && typeof document !== 'undefined') {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.top = '-9999px';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      textarea.setSelectionRange(0, text.length);
      try {
        ok = document.execCommand('copy');
      } catch {
        ok = false;
      } finally {
        document.body.removeChild(textarea);
      }
    }
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  }

  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label={copied ? copiedLabel : copyLabel}
      className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-muted hover:bg-secondary text-foreground border border-border text-xs font-medium transition-colors"
    >
      {copied ? (
        <>
          <Check className="w-3.5 h-3.5 text-primary" />
          <span className="text-primary">{copiedLabel}</span>
        </>
      ) : (
        <>
          <Copy className="w-3.5 h-3.5 text-muted-foreground" />
          <span>{copyLabel}</span>
        </>
      )}
    </button>
  );
}
