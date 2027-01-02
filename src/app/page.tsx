import Image from "next/image";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import { ArrowDown, ArrowUp, AlertTriangle, LogOut, ShieldCheck, Smartphone } from "lucide-react";
import { auth } from "@/auth";
import db from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { buildSubscriptionUrl } from "@/lib/subscriptionUrl";
import { fetchTrafficState } from "@/lib/trafficClient";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import { isAwgCryptoConfigured } from "@/lib/awgCrypto";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import ThemeSwitcher from "@/components/ThemeSwitcher";
import AddDeviceForm from "@/components/AddDeviceForm";
import CopyLinkButton from "@/components/CopyLinkButton";
import DeviceActions from "@/components/DeviceActions";
import AwgDeviceSection from "@/components/AwgDeviceSection";
import duckMark from "@/app/icon.png";

function formatBytes(bytes: bigint) {
  if (bytes === BigInt(0)) return "0 B";
  const k = BigInt(1024);
  const sizes = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(Number(bytes)) / Math.log(Number(k)));
  return `${parseFloat((Number(bytes) / Math.pow(Number(k), i)).toFixed(2))} ${sizes[i]}`;
}

function stateBadgeClass(state: string) {
  switch (state) {
    case "ACTIVE":
      return "bg-success/12 text-success border-success/30";
    case "SUSPENDED":
      return "bg-warning/15 text-warning border-warning/35";
    case "REVOKED":
      return "bg-destructive/12 text-destructive border-destructive/30";
    default:
      return "bg-muted text-muted-foreground border-border";
  }
}

export default async function RootPage() {
  const session = await auth();
  if (!session?.user?.id) {
    redirect("/login");
  }

  const dbUser = await db.user.findUnique({
    where: { authentikId: session.user.id },
    include: {
      subscriptions: {
        include: {
          traffic: true,
          awgPeers: {
            include: { awgNode: true },
            orderBy: { awgNode: { priority: "asc" } },
          },
        },
        orderBy: { createdAt: "asc" },
      },
    },
  });

  const dict = await getDictionary();
  const locale = await getLocale();
  const settings = await getSettings();
  const deviceModelEnabled = settings.DEVICE_MODEL_ENABLED === "true";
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
    <div className="min-h-screen bg-background text-foreground">
      <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-8 space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3">
          <Link href="/" className="flex items-center gap-2.5 min-w-0">
            <Image src={duckMark} alt="nada.mu" width={28} height={28} className="rounded-md shrink-0" />
            <div className="flex items-baseline gap-2 min-w-0">
              <span className="text-base font-semibold tracking-tight text-foreground">dash.nada.mu</span>
              <span className="hidden sm:inline text-xs font-mono text-muted-foreground truncate">
                {session.user.email}
              </span>
            </div>
          </Link>

          <div className="flex items-center gap-2">
            {isAdmin && (
              <Link
                href="/admin"
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-border bg-secondary text-secondary-foreground hover:bg-accent transition-colors text-xs font-medium"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>{t.admin_link}</span>
              </Link>
            )}
            <ThemeSwitcher />
            <LanguageSwitcher />
            <Link
              href="/api/auth/signout"
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-border bg-card text-foreground hover:bg-muted transition-colors text-xs font-medium"
              title={dict.common.sign_out}
            >
              <LogOut className="w-3.5 h-3.5 text-muted-foreground" />
              <span className="hidden sm:inline">{dict.common.sign_out}</span>
            </Link>
          </div>
        </header>

        <main className="space-y-6">
          <section className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="rounded-xl border border-border bg-card p-5 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="h-9 w-9 rounded-lg border border-border bg-muted flex items-center justify-center shrink-0">
                  <ArrowDown className="w-4 h-4 text-success" />
                </div>
                <div>
                  <p className="text-xs font-medium text-muted-foreground">{dict.common.downloaded}</p>
                  <p className="text-xl font-semibold font-mono tabular-nums tracking-tight text-foreground">
                    {formatBytes(totalDown)}
                  </p>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-border bg-card p-5 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="h-9 w-9 rounded-lg border border-border bg-muted flex items-center justify-center shrink-0">
                  <ArrowUp className="w-4 h-4 text-primary" />
                </div>
                <div>
                  <p className="text-xs font-medium text-muted-foreground">{dict.common.uploaded}</p>
                  <p className="text-xl font-semibold font-mono tabular-nums tracking-tight text-foreground">
                    {formatBytes(totalUp)}
                  </p>
                </div>
              </div>
            </div>
          </section>

          <section className="rounded-xl border border-border bg-card p-5 sm:p-6 space-y-5">
            <div className="space-y-1">
              <h1 className="text-lg font-semibold tracking-tight text-foreground">{t.devices_title}</h1>
              <p className="text-sm text-muted-foreground leading-relaxed">{t.devices_desc}</p>
            </div>

            <AddDeviceForm disabled={!deviceModelEnabled} />

            {devices.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border bg-background px-4 py-8 text-center text-sm text-muted-foreground">
                {t.devices_empty}
              </div>
            ) : (
              <div className="space-y-4">
                {devices.map((device) => {
                  const subLink = buildSubscriptionUrl(device.token, settings.SUB_PATH);
                  const label = device.deviceLabel || device.name || "Device";
                  const stateLabel =
                    device.state === "ACTIVE"
                      ? t.device_state_active
                      : device.state === "SUSPENDED"
                        ? t.device_state_suspended
                        : device.state === "REVOKED"
                          ? t.device_state_revoked
                          : t.device_state_legacy;

                  return (
                    <article
                      key={device.id}
                      className="rounded-xl border border-border bg-background p-4 sm:p-5 flex flex-col lg:flex-row gap-5"
                    >
                      <div className="bg-white p-2 rounded-lg border border-border self-start shrink-0">
                        <QRCodeSVG value={subLink} size={88} />
                      </div>

                      <div className="flex-1 min-w-0 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                            <Smartphone className="w-4 h-4 text-muted-foreground shrink-0" />
                            <span className="font-semibold text-sm text-foreground truncate">{label}</span>
                            <span
                              className={`inline-flex items-center px-2 py-0.5 text-[11px] font-medium uppercase tracking-wide rounded-full border ${stateBadgeClass(device.state)}`}
                            >
                              {stateLabel}
                            </span>
                          </div>
                          <DeviceActions
                            subscriptionId={device.id}
                            state={device.state}
                            pendingReason={device.pendingReason}
                          />
                        </div>

                        <div className="flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2">
                          <code className="flex-1 min-w-0 text-xs font-mono text-foreground break-all select-all">
                            {subLink}
                          </code>
                          <CopyLinkButton text={subLink} />
                        </div>

                        {device.pendingReason && (
                          <div className="flex items-start gap-2 rounded-lg border border-warning/35 bg-warning/12 px-3 py-2 text-xs text-warning">
                            <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                            <span>
                              {device.pendingReason === "UA_MISMATCH" ? t.device_pending_ua : t.device_pending_ip}
                            </span>
                          </div>
                        )}

                        <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground font-mono tabular-nums">
                          <span>
                            {t.device_created}: {device.createdAt.toISOString().slice(0, 10)}
                          </span>
                          <span>
                            {t.device_last_seen}:{" "}
                            {device.lastSeenAt
                              ? device.lastSeenAt.toISOString().replace("T", " ").slice(0, 16)
                              : t.device_never_seen}
                          </span>
                        </div>

                        {device.state === "ACTIVE" && (
                          <AwgDeviceSection
                            subscriptionId={device.id}
                            enabled={awgEnabled}
                            peers={(device.awgPeers ?? [])
                              .filter((p) => p.awgNode.isActive)
                              .map((p) => ({
                                awgNodeId: p.awgNodeId,
                                slug: p.awgNode.slug,
                                label: locale === "ru" ? p.awgNode.labelRu : p.awgNode.labelEn,
                                egressKind: p.awgNode.egressKind,
                                exitRegion: p.awgNode.exitRegion,
                                ipV4: p.ipV4,
                              }))}
                          />
                        )}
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
  );
}
