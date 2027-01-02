'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslation } from '@/i18n/LanguageProvider';
import { resumeDeviceAction, revokeDeviceAction } from '@/app/dash/actions';

/**
 * Revoke and resume for one device.
 *
 * Revoking asks first because it is irreversible for that link: the client keeps
 * polling a token that now answers 404, and the user has to add the device again.
 * Resuming is also the confirmation step for a paused or flagged device.
 */
export default function DeviceActions({
  subscriptionId,
  state,
  pendingReason,
}: {
  subscriptionId: string;
  state: string;
  pendingReason?: string | null;
}) {
  const dict = useTranslation() as any;
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const t = dict.dashboard ?? {};

  async function run(action: 'revoke' | 'resume') {
    if (loading) return;
    if (action === 'revoke' && !window.confirm(t.device_revoke_confirm)) return;

    setLoading(true);
    setError(null);
    const result = action === 'revoke'
      ? await revokeDeviceAction(subscriptionId)
      : await resumeDeviceAction(subscriptionId);
    setLoading(false);

    if (result.success) router.refresh();
    else setError(t.device_error);
  }

  if (state === 'REVOKED') {
    return <span className="text-xs text-muted-foreground">{t.device_state_revoked}</span>;
  }

  return (
    <div className="flex items-center gap-2 shrink-0">
      {(state === 'SUSPENDED' || pendingReason) && (
        <button
          type="button"
          onClick={() => run('resume')}
          disabled={loading}
          className="h-7 px-2.5 text-xs font-medium rounded-md border border-success/30 bg-success/12 text-success hover:bg-success/20 disabled:opacity-60 transition-colors"
        >
          {pendingReason ? t.device_confirm : t.device_resume}
        </button>
      )}
      <button
        type="button"
        onClick={() => run('revoke')}
        disabled={loading}
        className="h-7 px-2.5 text-xs font-medium rounded-md border border-destructive/30 bg-destructive/10 text-destructive hover:bg-destructive/20 disabled:opacity-60 transition-colors"
      >
        {t.device_revoke}
      </button>
      {error && <span className="text-xs text-destructive">{error}</span>}
    </div>
  );
}
