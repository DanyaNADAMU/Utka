'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslation } from '@/i18n/LanguageProvider';
import { createDeviceAction } from '@/app/dash/actions';

/**
 * Creates a device and surfaces the token once.
 *
 * The token is also derivable from the device list afterwards, so this is a
 * convenience echo rather than a one-time secret: hiding it would only make the
 * user reload the page for no security gain.
 */
export default function AddDeviceForm({ disabled }: { disabled: boolean }) {
  const dict = useTranslation() as any;
  const router = useRouter();
  const [label, setLabel] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const t = dict.dashboard ?? {};

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (loading || disabled) return;

    setLoading(true);
    setError(null);

    const formData = new FormData();
    formData.set('label', label);

    const result = await createDeviceAction(formData);
    setLoading(false);

    if (result.success) {
      setLabel('');
      router.refresh();
      return;
    }

    setError(
      result.error === 'DEVICE_LIMIT_REACHED'
        ? t.device_limit_reached
        : result.error === 'DEVICE_MODEL_DISABLED'
          ? t.device_disabled
          : t.device_error
    );
  }

  if (disabled) {
    return <p className="text-sm text-warning/80">{t.device_disabled}</p>;
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-3">
      <label className="sr-only" htmlFor="device-label">
        {t.device_label}
      </label>
      <input
        id="device-label"
        value={label}
        onChange={(e) => setLabel(e.target.value)}
        placeholder={t.device_label_placeholder}
        maxLength={64}
        className="flex-1 h-10 px-3.5 rounded-lg bg-background border border-input text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring/40 focus:border-ring"
      />
      <button
        type="submit"
        disabled={loading}
        className="h-10 px-4 rounded-lg bg-primary hover:bg-primary/90 disabled:opacity-60 text-primary-foreground text-sm font-medium transition-colors"
      >
        {t.device_add}
      </button>
      {error && <p className="text-sm text-destructive sm:self-center">{error}</p>}
    </form>
  );
}
