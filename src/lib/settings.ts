import db from '@/lib/db';

export const DEFAULT_SETTINGS = {
  SUB_PATH: '/[token]',
  OLD_UUID_EXPIRE_MINUTES: '2031',
  WEBHOOK_URL: process.env.WEBHOOK_URL || (process.env.NADAMU_ANALYTICS_URL ? `${process.env.NADAMU_ANALYTICS_URL.replace(/\/+$/, '')}/api/v1/subscriptions/webhook` : 'https://example.com/api/v1/subscriptions/webhook'),
  WEBHOOK_TOKEN: process.env.WEBHOOK_TOKEN || process.env.NADAMU_ANALYTICS_TOKEN || '',
  SERVICE_TOKENS: process.env.SERVICE_TOKENS || process.env.API_SERVICE_TOKEN || '',
  // SSO-gated device enrollment. Off by default: existing subscriptions and the
  // auto-provisioning behaviour must not change until the operator turns it on.
  DEVICE_MODEL_ENABLED: 'false',
  MAX_DEVICES_PER_USER: '5',
  // off | alert | enforce — see src/lib/clientIdentity.ts (alert only logs).
  UA_PIN_MODE: 'off',
  // 0 disables the concurrent-IP limit entirely.
  MAX_CONCURRENT_IPS: '0',
  // Legacy-only escape hatch: allow `utka user add` to provision without SSO.
  ALLOW_CLI_PROVISION: 'false',
  // Background sweep that revokes devices of accounts deactivated in Authentik.
  AUTHENTIK_SYNC_ENABLED: 'false',
  // Optional park DNS integration (fail-open, KPV16A). Empty defaults keep
  // generic public-repo behaviour (1.1.1.1 / 1.0.0.1, no injected dns: block).
  AWG_DNS_USE_GATEWAY: process.env.AWG_DNS_USE_GATEWAY || 'false',
  AWG_DNS_FALLBACK: process.env.AWG_DNS_FALLBACK || '1.1.1.1',
  AWG_DNS_GATEWAY_MAP: process.env.AWG_DNS_GATEWAY_MAP || '',
  DOH_URL: process.env.DOH_URL || '',
  DOH_FALLBACK_URL: process.env.DOH_FALLBACK_URL || 'https://1.1.1.1/dns-query',
  DOH_DIRECT_DOMAIN: process.env.DOH_DIRECT_DOMAIN || '',
  DOH_DIRECT_IP: process.env.DOH_DIRECT_IP || '',
} as const;

export type SettingKey = keyof typeof DEFAULT_SETTINGS | string;

export async function getSetting(key: SettingKey): Promise<string> {
  try {
    const setting = await db.setting.findUnique({ where: { key } });
    return setting?.value ?? (DEFAULT_SETTINGS as any)[key] ?? '';
  } catch {
    return (DEFAULT_SETTINGS as any)[key] ?? '';
  }
}

export async function getSettings(): Promise<Record<string, string>> {
  try {
    const settings = await db.setting.findMany();
    const settingsMap = settings.reduce((acc, curr) => {
      acc[curr.key] = curr.value;
      return acc;
    }, {} as Record<string, string>);

    return {
      ...DEFAULT_SETTINGS,
      ...settingsMap,
    };
  } catch {
    return {
      ...DEFAULT_SETTINGS,
    };
  }
}

export async function setSetting(key: SettingKey, value: string): Promise<void> {
  await db.setting.upsert({
    where: { key },
    update: { value },
    create: { key, value },
  });
}
