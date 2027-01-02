'use client';

import { useState } from 'react';
import { Check, Copy } from 'lucide-react';

export default function CopyButton({
  text,
  label = 'Копировать',
  iconOnly = false,
}: {
  text: string;
  label?: string;
  iconOnly?: boolean;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error('Failed to copy', err);
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      className={`inline-flex items-center justify-center gap-1.5 h-7 px-2 rounded-md text-xs font-medium border transition-colors ${
        copied
          ? 'bg-success/15 text-success border-success/35'
          : 'bg-secondary text-secondary-foreground border-border hover:bg-accent'
      }`}
      title={label}
    >
      {copied ? (
        <>
          <Check className="w-3.5 h-3.5" />
          {!iconOnly && <span>Скопировано</span>}
        </>
      ) : (
        <>
          <Copy className="w-3.5 h-3.5" />
          {!iconOnly && <span>{label}</span>}
        </>
      )}
    </button>
  );
}
