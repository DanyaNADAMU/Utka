'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Download, QrCode, RefreshCw, Shield, X } from 'lucide-react';
import { useTranslation } from '@/i18n/LanguageProvider';
import { ensureDeviceAwgAction, rotateDeviceAwgAction } from '@/app/dash/actions';

export interface AwgPeerView {
  awgNodeId: string;
  slug: string;
  label: string;
  egressKind: string;
  exitRegion: string;
  ipV4: string;
}

export default function AwgDeviceSection({
  subscriptionId,
  peers,
  enabled,
}: {
  subscriptionId: string;
  peers: AwgPeerView[];
  enabled: boolean;
}) {
  const dict = useTranslation() as any;
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [qrTarget, setQrTarget] = useState<AwgPeerView | null>(null);

  const t = dict.dashboard ?? {};
  const basePath = process.env.NEXT_PUBLIC_BASE_PATH || '';

  if (!enabled) return null;

  async function handleGenerate() {
    if (busy) return;
    setBusy(true);
    setError(null);
    const res = await ensureDeviceAwgAction(subscriptionId);
    setBusy(false);
    if (res.success) router.refresh();
    else setError(t.device_error);
  }

  async function handleRotate() {
    if (busy) return;
    if (!window.confirm(t.awg_rotate_confirm)) return;
    setBusy(true);
    setError(null);
    const res = await rotateDeviceAwgAction(subscriptionId);
    setBusy(false);
    if (res.success) router.refresh();
    else setError(t.device_error);
  }

  return (
    <div className="mt-3 pt-3 border-t border-slate-800/80 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-medium text-slate-300">
          <Shield className="w-3.5 h-3.5 text-cyan-400" />
          <span>{t.awg_title}</span>
        </div>
        {peers.length > 0 ? (
          <div className="flex items-center gap-1.5">
            <a
              href={`${basePath}/api/devices/${subscriptionId}/awg/zip`}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/30 transition-colors"
            >
              <Download className="w-3 h-3" />
              {t.awg_download_zip}
            </a>
            <button
              type="button"
              onClick={handleRotate}
              disabled={busy}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 disabled:opacity-60 transition-colors"
            >
              <RefreshCw className={`w-3 h-3 ${busy ? 'animate-spin' : ''}`} />
              {t.awg_rotate}
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={handleGenerate}
            disabled={busy}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/30 disabled:opacity-60 transition-colors"
          >
            {t.awg_generate}
          </button>
        )}
      </div>

      {peers.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {peers.map((p) => (
            <div
              key={p.awgNodeId}
              className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-900/90 border border-slate-800"
            >
              <div className="min-w-0">
                <div className="text-xs font-medium text-slate-200 truncate">{p.label}</div>
                <div className="text-[10px] font-mono text-slate-500">{p.ipV4}</div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setQrTarget(p)}
                  title={t.awg_show_qr}
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition-colors"
                >
                  <QrCode className="w-3.5 h-3.5" />
                </button>
                <a
                  href={`${basePath}/api/devices/${subscriptionId}/awg/${p.awgNodeId}/conf`}
                  title={t.awg_download_conf}
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700 transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>
          ))}
        </div>
      )}

      {error && <p className="text-xs text-rose-400">{error}</p>}

      {qrTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setQrTarget(null)}
        >
          <div
            className="bg-slate-900 border border-slate-700 rounded-2xl p-5 max-w-xs w-full space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-slate-100 truncate">{qrTarget.label}</div>
                <div className="text-xs text-slate-400">{t.awg_qr_hint}</div>
              </div>
              <button
                type="button"
                onClick={() => setQrTarget(null)}
                className="p-1 rounded-lg hover:bg-slate-800 text-slate-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="bg-white p-3 rounded-xl flex items-center justify-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={`${basePath}/api/devices/${subscriptionId}/awg/${qrTarget.awgNodeId}/qr`}
                alt={qrTarget.label}
                className="w-64 h-64"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
