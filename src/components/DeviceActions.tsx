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
    return <span className="text-xs text-slate-500">{t.device_state_revoked}</span>;
  }

  return (
    <div className="flex items-center gap-2">
      {(state === 'SUSPENDED' || pendingReason) && (
        <button
          onClick={() => run('resume')}
          disabled={loading}
          className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600/20 text-emerald-300 hover:bg-emerald-600/30 disabled:opacity-60 transition-colors"
        >
          {pendingReason ? t.device_confirm : t.device_resume}
        </button>
      )}
      <button
        onClick={() => run('revoke')}
        disabled={loading}
        className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-rose-600/20 text-rose-300 hover:bg-rose-600/30 disabled:opacity-60 transition-colors"
      >
        {t.device_revoke}
      </button>
      {error && <span className="text-xs text-rose-400">{error}</span>}
    </div>
  );
}
