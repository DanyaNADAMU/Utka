import { auth } from "@/auth"
import db from "@/lib/db"
import { getSettings } from "@/lib/settings";
import { buildSubscriptionUrl } from "@/lib/subscriptionUrl";
import { fetchTrafficState } from "@/lib/trafficClient";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import ThemeSwitcher from "@/components/ThemeSwitcher";
import AddDeviceForm from "@/components/AddDeviceForm";
import CopyLinkButton from "@/components/CopyLinkButton";
import DeviceActions from "@/components/DeviceActions";
import AwgDeviceSection from "@/components/AwgDeviceSection";
import { isAwgCryptoConfigured } from "@/lib/awgCrypto";
import { QRCodeSVG } from 'qrcode.react'
import { notFound, redirect } from "next/navigation"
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
      return 'bg-primary text-primary border-primary';
    case 'SUSPENDED':
      return 'bg-warning/15 text-warning border-warning/40';
    case 'REVOKED':
      return 'bg-destructive text-destructive border-destructive';
    default:
      return 'bg-muted text-foreground border-border';
  }
}

export default async function RootPage() {
  const session = await auth();
  if (!session?.user?.id) {
    redirect("/api/auth/signin");
  }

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

  const isAdmin = (session.user as { role?: string }).role === "ADMIN";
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
    <div className="min-h-screen bg-background text-foreground p-4 md:p-8 flex flex-col items-center selection:bg-primary">
      <div className="max-w-5xl w-full space-y-6 md:space-y-8">
        <header className="flex flex-col md:flex-row gap-4 justify-between items-center bg-card p-4 rounded-2xl border border-border backdrop-blur-md">
          <div className="flex items-center gap-2.5 ml-0 md:ml-2">
            <ShieldCheck className="w-8 h-8 text-primary shrink-0" />
            <h1 className="text-2xl font-bold bg-gradient-to-r from-primary to-primary/60 bg-clip-text text-transparent">
              Dash
            </h1>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-4 md:gap-6 w-full md:w-auto">
            {isAdmin && (
              <Link
                href="/admin"
                className="px-4 py-2 text-sm font-semibold rounded-xl bg-muted hover:bg-secondary text-foreground transition-colors border border-border"
              >
                {t.admin_link}
              </Link>
            )}
            <ThemeSwitcher />
            <LanguageSwitcher />
            <span className="text-sm font-medium text-muted-foreground truncate max-w-[120px] sm:max-w-[200px] md:max-w-none">{session.user.email}</span>
            <Link href="/api/auth/signout" className="px-5 py-2 text-sm font-semibold rounded-xl bg-muted hover:bg-secondary text-foreground transition-colors border border-border ml-auto md:ml-0">
              {dict.common.sign_out}
            </Link>
          </div>
        </header>

        <main className="space-y-8">
          <section className="p-8 rounded-3xl bg-card border border-border shadow-2xl">
            <h2 className="text-xl font-semibold mb-6 text-foreground">{t.traffic_usage}</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="flex items-center justify-between p-5 rounded-2xl bg-background border border-border">
                <div className="flex items-center gap-4">
                  <div className="w-2 h-2 rounded-full bg-primary shadow-[0_0_10px_rgba(52,211,153,0.8)]"></div>
                  <span className="text-muted-foreground font-medium">{dict.common.downloaded}</span>
                </div>
                <span className="font-mono text-lg text-primary tracking-tight">{formatBytes(totalDown)}</span>
              </div>
              <div className="flex items-center justify-between p-5 rounded-2xl bg-background border border-border">
                <div className="flex items-center gap-4">
                  <div className="w-2 h-2 rounded-full bg-primary shadow-[0_0_10px_rgba(34,211,238,0.8)]"></div>
                  <span className="text-muted-foreground font-medium">{dict.common.uploaded}</span>
                </div>
                <span className="font-mono text-lg text-primary tracking-tight">{formatBytes(totalUp)}</span>
              </div>
            </div>
          </section>

          <section className="p-8 rounded-3xl bg-card border border-border shadow-2xl space-y-6">
            <div className="space-y-2">
              <h2 className="text-xl font-semibold text-foreground">{t.devices_title}</h2>
              <p className="text-sm text-muted-foreground leading-relaxed">{t.devices_desc}</p>
            </div>

            <AddDeviceForm disabled={!deviceModelEnabled} />

            {devices.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t.devices_empty}</p>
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
                    <article key={device.id} className="p-5 rounded-2xl bg-background border border-border flex flex-col lg:flex-row gap-5">
                      <div className="bg-white p-2.5 rounded-xl self-start shrink-0">
                        <QRCodeSVG value={subLink} size={96} />
                      </div>

                      <div className="flex-1 min-w-0 space-y-2">
                        <div className="flex flex-wrap items-center gap-3">
                          <Smartphone className="w-4 h-4 text-muted-foreground" />
                          <span className="font-semibold text-foreground truncate">{label}</span>
                          <span className={`text-[11px] uppercase tracking-wide px-2 py-0.5 rounded-full border ${stateStyles(device.state)}`}>
                            {stateLabel}
                          </span>
                        </div>

                        <div className="flex items-center gap-2 p-2.5 bg-card rounded-xl border border-border">
                          <code className="flex-1 min-w-0 text-xs text-primary font-mono break-all select-all">{subLink}</code>
                          <CopyLinkButton text={subLink} />
                        </div>

                        {device.pendingReason && (
                          <div className="p-3 rounded-xl bg-warning border border-warning/40 text-xs text-warning">
                            {device.pendingReason === 'UA_MISMATCH'
                              ? t.device_pending_ua
                              : t.device_pending_ip}
                          </div>
                        )}

                        <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-muted-foreground">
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
