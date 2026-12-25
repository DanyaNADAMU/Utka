import { auth } from "@/auth"
import db from "@/lib/db"
import { getSettings } from "@/lib/settings";
import { buildSubscriptionUrl } from "@/lib/subscriptionUrl";
import { fetchTrafficState } from "@/lib/trafficClient";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import AddDeviceForm from "@/components/AddDeviceForm";
import CopyLinkButton from "@/components/CopyLinkButton";
import DeviceActions from "@/components/DeviceActions";
import AwgDeviceSection from "@/components/AwgDeviceSection";
import { isAwgCryptoConfigured } from "@/lib/awgCrypto";
import { QRCodeSVG } from 'qrcode.react'
import { notFound } from "next/navigation"
import Link from "next/link";
import { ShieldCheck, Smartphone } from "lucide-react";

function formatBytes(bytes: bigint) {
  if (bytes === BigInt(0)) return '0 B';
  const k = BigInt(1024);
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(Number(bytes)) / Math.log(Number(k)));
  return `${parseFloat((Number(bytes) / Math.pow(Number(k), i)).toFixed(2))} ${sizes[i]}`;
}

function stateStyles(state: string) {
  switch (state) {
    case 'ACTIVE':
      return 'bg-emerald-400/10 text-emerald-300 border-emerald-400/30';
    case 'SUSPENDED':
      return 'bg-amber-400/10 text-amber-300 border-amber-400/30';
    case 'REVOKED':
      return 'bg-rose-400/10 text-rose-300 border-rose-400/30';
    default:
      return 'bg-slate-400/10 text-slate-300 border-slate-400/30';
  }
}

export default async function Dashboard() {
  const session = await auth();
  if (!session?.user?.id) return notFound();

  const dbUser = await db.user.findUnique({
    where: { authentikId: session.user.id },
    include: {
      subscriptions: {
        include: {
          traffic: true,
          awgPeers: {
            include: { awgNode: true },
            orderBy: { awgNode: { priority: 'asc' } },
          },
        },
        orderBy: { createdAt: 'asc' },
      },
    },
  });

  const dict = await getDictionary();
  const locale = await getLocale();
  const settings = await getSettings();
  const deviceModelEnabled = settings.DEVICE_MODEL_ENABLED === 'true';
  const awgEnabled = isAwgCryptoConfigured() && (await db.awgNode.count({ where: { isActive: true } })) > 0;

  if (!dbUser) return notFound();

  const devices = dbUser.subscriptions;

  const trafficData = await fetchTrafficState();
  let totalUp = BigInt(0);
  let totalDown = BigInt(0);
  for (const device of devices) {
    const live = trafficData.subscriptions[device.id];
    totalUp += live ? BigInt(live.totalUp || 0) : (device.traffic ?? []).reduce((acc, t) => acc + t.up, BigInt(0));
    totalDown += live ? BigInt(live.totalDown || 0) : (device.traffic ?? []).reduce((acc, t) => acc + t.down, BigInt(0));
  }

  const t = dict.dashboard;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-50 p-4 md:p-8 flex flex-col items-center selection:bg-emerald-500/30">
      <div className="max-w-5xl w-full space-y-6 md:space-y-8">
        <header className="flex flex-col md:flex-row gap-4 justify-between items-center bg-slate-900/50 p-4 rounded-2xl border border-slate-800 backdrop-blur-md">
          <div className="flex items-center gap-2.5 ml-0 md:ml-2">
            <ShieldCheck className="w-8 h-8 text-emerald-400 shrink-0" />
            <h1 className="text-2xl font-bold bg-gradient-to-r from-emerald-400 to-cyan-400 bg-clip-text text-transparent">
              Dash
            </h1>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-4 md:gap-6 w-full md:w-auto">
            <LanguageSwitcher />
            <span className="text-sm font-medium text-slate-400 truncate max-w-[120px] sm:max-w-[200px] md:max-w-none">{session.user.email}</span>
            <Link href="/api/auth/signout" className="px-5 py-2 text-sm font-semibold rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors border border-slate-700 ml-auto md:ml-0">
              {dict.common.sign_out}
            </Link>
          </div>
        </header>

        <main className="space-y-8">
          <section className="p-8 rounded-3xl bg-slate-900 border border-slate-800 shadow-2xl">
            <h2 className="text-xl font-semibold mb-6 text-slate-200">{t.traffic_usage}</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="flex items-center justify-between p-5 rounded-2xl bg-slate-950/80 border border-slate-800/50">
                <div className="flex items-center gap-4">
                  <div className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.8)]"></div>
                  <span className="text-slate-400 font-medium">{dict.common.downloaded}</span>
                </div>
                <span className="font-mono text-lg text-emerald-400 tracking-tight">{formatBytes(totalDown)}</span>
              </div>
              <div className="flex items-center justify-between p-5 rounded-2xl bg-slate-950/80 border border-slate-800/50">
                <div className="flex items-center gap-4">
                  <div className="w-2 h-2 rounded-full bg-cyan-400 shadow-[0_0_10px_rgba(34,211,238,0.8)]"></div>
                  <span className="text-slate-400 font-medium">{dict.common.uploaded}</span>
                </div>
                <span className="font-mono text-lg text-cyan-400 tracking-tight">{formatBytes(totalUp)}</span>
              </div>
            </div>
          </section>

          <section className="p-8 rounded-3xl bg-slate-900 border border-slate-800 shadow-2xl space-y-6">
            <div className="space-y-2">
              <h2 className="text-xl font-semibold text-slate-200">{t.devices_title}</h2>
              <p className="text-sm text-slate-400 leading-relaxed">{t.devices_desc}</p>
            </div>

            <AddDeviceForm disabled={!deviceModelEnabled} />

            {devices.length === 0 ? (
              <p className="text-sm text-slate-400">{t.devices_empty}</p>
            ) : (
              <div className="space-y-4">
                {devices.map((device) => {
                  const subLink = buildSubscriptionUrl(device.token, settings.SUB_PATH);
                  const label = device.deviceLabel || device.name || 'Device';
                  const stateLabel =
                    device.state === 'ACTIVE' ? t.device_state_active
                    : device.state === 'SUSPENDED' ? t.device_state_suspended
                    : device.state === 'REVOKED' ? t.device_state_revoked
                    : t.device_state_legacy;

                  return (
                    <article key={device.id} className="p-5 rounded-2xl bg-slate-950/60 border border-slate-800 flex flex-col lg:flex-row gap-5">
                      <div className="bg-white p-2.5 rounded-xl self-start shrink-0">
                        <QRCodeSVG value={subLink} size={96} />
                      </div>

                      <div className="flex-1 min-w-0 space-y-2">
                        <div className="flex flex-wrap items-center gap-3">
                          <Smartphone className="w-4 h-4 text-slate-400" />
                          <span className="font-semibold text-slate-100 truncate">{label}</span>
                          <span className={`text-[11px] uppercase tracking-wide px-2 py-0.5 rounded-full border ${stateStyles(device.state)}`}>
                            {stateLabel}
                          </span>
                        </div>

                        <div className="flex items-center gap-2 p-2.5 bg-slate-900 rounded-xl border border-slate-800">
                          <code className="flex-1 min-w-0 text-xs text-emerald-400 font-mono break-all select-all">{subLink}</code>
                          <CopyLinkButton text={subLink} />
                        </div>

                        {device.pendingReason && (
                          <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200">
                            {device.pendingReason === 'UA_MISMATCH'
                              ? t.device_pending_ua
                              : t.device_pending_ip}
                          </div>
                        )}

                        <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-slate-500">
                          <span>{t.device_created}: {device.createdAt.toISOString().slice(0, 10)}</span>
                          <span>
                            {t.device_last_seen}: {device.lastSeenAt ? device.lastSeenAt.toISOString().replace('T', ' ').slice(0, 16) : t.device_never_seen}
                          </span>
                        </div>

                        {device.state === 'ACTIVE' && (
                          <AwgDeviceSection
                            subscriptionId={device.id}
                            enabled={awgEnabled}
                            peers={(device.awgPeers ?? [])
                              .filter((p) => p.awgNode.isActive)
                              .map((p) => ({
                                awgNodeId: p.awgNodeId,
                                slug: p.awgNode.slug,
                                label: locale === 'ru' ? p.awgNode.labelRu : p.awgNode.labelEn,
                                egressKind: p.awgNode.egressKind,
                                exitRegion: p.awgNode.exitRegion,
                                ipV4: p.ipV4,
                              }))}
                          />
                        )}
                      </div>

                      <div className="self-start lg:self-center">
                        <DeviceActions
                          subscriptionId={device.id}
                          state={device.state}
                          pendingReason={device.pendingReason}
                        />
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </main>
      </div>
    </div>
  )
}
