/**
 * Device authorization grant (RFC 8628) for machines without a browser.
 *
 * The machine asks the identity provider for a short code, a human approves it on
 * a phone, and the resulting access token is exchanged for a Utka device. The
 * access token is used once and never written anywhere: what remains on the host
 * is the subscription URL.
 */

export interface EnrollResult {
  url: string;
  token: string;
  subscriptionId: string;
}

export interface DeviceFlowOptions {
  apiBase: string;
  label?: string;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  log?: (line: string) => void;
  timeoutMs?: number;
}

interface AuthInfo {
  issuer: string;
  client_id: string;
  scopes: string;
}

interface Discovery {
  device_authorization_endpoint?: string;
  token_endpoint?: string;
}

interface DeviceAuthResponse {
  device_code: string;
  user_code: string;
  verification_uri: string;
  verification_uri_complete?: string;
  expires_in: number;
  interval?: number;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function readJson<T>(res: Response): Promise<T> {
  const text = await res.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`Expected JSON, received: ${text.slice(0, 200)}`);
  }
}

export async function enrollDevice(options: DeviceFlowOptions): Promise<EnrollResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const sleep = options.sleep ?? defaultSleep;
  const log = options.log ?? ((line: string) => console.log(line));
  const base = options.apiBase.replace(/\/+$/, '');
  const deadline = Date.now() + (options.timeoutMs ?? 5 * 60_000);

  const infoRes = await fetchImpl(`${base}/api/v1/auth/info`, { signal: AbortSignal.timeout(10_000) });
  if (!infoRes.ok) {
    throw new Error(
      infoRes.status === 404
        ? `This panel does not expose device enrollment (HTTP 404 at ${base}/api/v1/auth/info)`
        : `Cannot reach the panel: HTTP ${infoRes.status}`
    );
  }
  const info = await readJson<AuthInfo>(infoRes);
  if (!info.issuer) throw new Error('The panel reports no OIDC issuer');

  const discoveryRes = await fetchImpl(
    `${info.issuer.replace(/\/+$/, '')}/.well-known/openid-configuration`,
    { signal: AbortSignal.timeout(10_000) }
  );
  if (!discoveryRes.ok) throw new Error(`OIDC discovery failed: HTTP ${discoveryRes.status}`);
  const discovery = await readJson<Discovery>(discoveryRes);
  if (!discovery.device_authorization_endpoint || !discovery.token_endpoint) {
    throw new Error('The identity provider does not support the device authorization grant');
  }

  const deviceRes = await fetchImpl(discovery.device_authorization_endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: info.client_id, scope: info.scopes }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!deviceRes.ok) throw new Error(`Device authorization failed: HTTP ${deviceRes.status}`);
  const device = await readJson<DeviceAuthResponse>(deviceRes);

  log('');
  log('  To approve this device, open:');
  log(`    ${device.verification_uri_complete ?? device.verification_uri}`);
  log(`  and confirm the code: ${device.user_code}`);
  log('');

  const intervalMs = Math.max(1, device.interval ?? 5) * 1000;
  let accessToken: string | null = null;

  while (Date.now() < deadline) {
    await sleep(intervalMs);

    const tokenRes = await fetchImpl(discovery.token_endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
        client_id: info.client_id,
        device_code: device.device_code,
      }),
      signal: AbortSignal.timeout(15_000),
    });

    const payload = await readJson<{ access_token?: string; error?: string }>(tokenRes);

    if (tokenRes.ok && payload.access_token) {
      accessToken = payload.access_token;
      break;
    }

    if (payload.error === 'authorization_pending') continue;
    if (payload.error === 'slow_down') {
      await sleep(intervalMs);
      continue;
    }
    throw new Error(`Authorization failed: ${payload.error ?? `HTTP ${tokenRes.status}`}`);
  }

  if (!accessToken) throw new Error('Timed out waiting for the device to be approved');

  const enrollRes = await fetchImpl(`${base}/api/v1/devices/enroll`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ label: options.label }),
    signal: AbortSignal.timeout(15_000),
  });

  if (!enrollRes.ok) {
    const payload = await readJson<{ error?: string }>(enrollRes).catch(() => ({ error: undefined }));
    throw new Error(`Enrollment failed: ${payload.error ?? `HTTP ${enrollRes.status}`}`);
  }

  const enrolled = await readJson<{ url: string; token: string; subscription_id: string }>(enrollRes);
  return { url: enrolled.url, token: enrolled.token, subscriptionId: enrolled.subscription_id };
}
