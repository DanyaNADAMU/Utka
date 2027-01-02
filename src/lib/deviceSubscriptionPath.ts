import crypto from 'crypto';
import db from '@/lib/db';
import { addVlessUser, buildClientLink } from '@/lib/xray';
import { putRawPayload } from '@/lib/rawPayloadCache';
import { decideUaPin, identifyClient } from '@/lib/clientIdentity';
import { suspendDevice } from '@/lib/deviceService';
import { sendSubscriptionWebhook } from '@/lib/webhook';
import { injectAwgIntoClashYaml, parseGatewayMap, parseProtoMode, type InjectAwgOptions } from '@/lib/awgConfig';
import { ensureDeviceAwgPeers, getDeviceAwgYamlItems } from '@/lib/awgService';
import type { ProcessSubResult, SubscriptionContext } from '@/lib/subscriptionTypes';

/**
 * Delivery path for SSO-issued devices.
 *
 * It differs from the legacy path in one important way: it never changes the
 * subscription's topology. Inbound rows are decided at issuance, and drift is
 * repaired by the core reconciler — a GET must not create or delete access, or
 * the "clients are issued, not discovered" rule would be false.
 *
 * UUID rotation on fetch is kept: it is what limits the value of a VLESS link
 * copied out of a client, and dropping it would make new devices weaker than old
 * ones.
 */

function getInboundOverride(node: any, tag: string) {
  if (!node || !node.inboundSettings) return undefined;
  try {
    const settingsObj = JSON.parse(node.inboundSettings);
    return settingsObj[tag];
  } catch {
    return undefined;
  }
}

function isStaticNode(node: { apiHost?: string | null }): boolean {
  return !node.apiHost || node.apiHost === 'static' || node.apiHost === 'none';
}

export async function deviceSubscriptionPath(ctx: SubscriptionContext): Promise<ProcessSubResult> {
  const { url, slug, headers, clientIp, settings, sub } = ctx;

  const headerGet = (name: string): string => {
    const val = headers[name.toLowerCase()] ?? headers[name];
    if (Array.isArray(val)) return val[0] || '';
    return val || '';
  };

  const userAgent = headerGet('user-agent') || 'unknown';
  const profileName = sub.name || 'Utka';

  const parsedUrl = new URL(url, 'http://localhost');
  const acceptHeader = headerGet('accept');
  const isRawRequest = parsedUrl.searchParams.get('raw') === 'true';
  const isYamlRequest = url.endsWith('.yaml') || url.endsWith('.yml');

  const lowerUA = userAgent.toLowerCase();
  const isVpnClientUA = [
    'clash', 'hiddify', 'shadowrocket', 'v2ray', 'sing-box', 'stash', 'quantumult',
    'subconverter', 'nekobox', 'streisand', 'curl', 'wget',
  ].some((needle) => lowerUA.includes(needle));

  const isBrowserRequest =
    acceptHeader.includes('text/html') && !isRawRequest && !isYamlRequest && !isVpnClientUA;

  const isAdmin = sub.user?.role === 'ADMIN';
  const viewParam = parsedUrl.searchParams.get('view') === 'admin' && isAdmin ? 'admin' : 'user';
  const hasAnyNodeInboundMeta = sub.inbounds.some((i) => Boolean(i.nodeInbound));
  const visibleInbounds = sub.inbounds
    .filter((inbound) => {
      if (!inbound.node || !inbound.node.isActive) return false;
      const meta = inbound.nodeInbound;
      if (viewParam === 'admin') return true;
      if (meta) return !meta.isDebug;
      return !hasAnyNodeInboundMeta;
    })
    .sort((a, b) => (a.nodeInbound?.priority ?? 999) - (b.nodeInbound?.priority ?? 999));

  const mergeOverride = (inbound: (typeof sub.inbounds)[number]) => {
    const base = getInboundOverride(inbound.node, inbound.inboundTag) || {};
    const meta = inbound.nodeInbound;
    if (!meta) return Object.keys(base).length > 0 ? base : undefined;
    return {
      ...base,
      ...(meta.sni ? { sni: meta.sni } : {}),
      ...(meta.path ? { path: meta.path } : {}),
      egressKind: meta.egressKind,
      exitRegion: meta.exitRegion,
      labelRu: meta.labelRu,
      labelEn: meta.labelEn,
      autoEligible: meta.autoEligible,
      priority: meta.priority,
      healthCheckUrl: meta.healthCheckUrl,
      isDebug: meta.isDebug,
    };
  };

  // --- Browser page: no rotation, no conversion, nothing charged twice ---
  if (isBrowserRequest) {
    const { renderSubscriptionHtml, generateQrSvg } = await import('@/lib/subPageTemplate');

    const trafficLogs = await db.trafficLog.aggregate({
      where: { subscriptionId: sub.id },
      _sum: { up: true, down: true },
    });
    const trafficUp = trafficLogs._sum.up || BigInt(0);
    const trafficDown = trafficLogs._sum.down || BigInt(0);

    const host = headerGet('host') || process.env.SUB_BASE_URL?.replace(/^https?:\/\//, '') || 'localhost';
    const protocol = headerGet('x-forwarded-proto') || 'https';
    const subUrl = `${protocol}://${host}/${slug.join('/')}`;
    const subQrSvg = await generateQrSvg(subUrl);

    const nodeLinks = [];
    for (const inbound of visibleInbounds) {
      const linkUuid = isStaticNode(inbound.node) && inbound.node.adminUuid
        ? inbound.node.adminUuid
        : inbound.xrayUuid;
      const vlessLink = await buildClientLink(
        inbound.inboundTag,
        linkUuid,
        `${profileName} - ${inbound.node.name}`,
        inbound.node.address,
        inbound.node.port,
        {
          sni: inbound.node.realityServerName,
          pbk: inbound.node.realityPubKey,
          sid: inbound.node.realityShortId,
        },
        mergeOverride(inbound)
      );

      nodeLinks.push({
        nodeName: inbound.node.name,
        address: inbound.node.address,
        port: inbound.node.port,
        inboundTag: inbound.inboundTag,
        vlessLink,
        qrSvg: await generateQrSvg(vlessLink),
      });
    }

    const htmlContent = renderSubscriptionHtml({
      subName: profileName,
      userName: sub.user?.name || sub.user?.email || 'User',
      subUrl,
      subQrSvg,
      trafficUp,
      trafficDown,
      trafficTotal: trafficUp + trafficDown,
      lastFetched: sub.lastFetched,
      createdAt: sub.createdAt,
      nodeLinks,
    });

    return {
      status: 200,
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store, max-age=0' },
      body: htmlContent,
    };
  }

  // --- Identity gate: the outer request is the only place this can run ---
  //
  // The Clash converter fetches the raw payload from loopback with its own UA, but
  // it never reaches this point: it reads the parked payload instead. So a
  // mismatch here is always the real client, never the converter.
  const identity = identifyClient(userAgent);
  const pinDecision = decideUaPin(
    { uaFamily: sub.uaFamily, uaPlatform: sub.uaPlatform, uaRawHash: sub.uaRawHash },
    identity,
    settings.UA_PIN_MODE ?? 'off'
  );

  if (pinDecision.action === 'block') {
    console.warn(
      `[Sub] Device ${sub.id} presented a different client (${identity.family}/${identity.platform}); pausing it`
    );
    await db.subscription.update({
      where: { id: sub.id },
      data: {
        pendingReason: 'UA_MISMATCH',
        pendingUaFamily: identity.family,
        pendingUaPlatform: identity.platform,
        pendingUaRawHash: identity.rawHash,
        pendingAt: new Date(),
        lastSeenIp: clientIp,
        lastSeenAt: new Date(),
      },
    });
    await suspendDevice(sub.id);
    void sendSubscriptionWebhook({
      event: 'device.pending',
      subscription: { id: sub.id, reason: 'UA_MISMATCH', userEmail: sub.user?.email ?? null },
    }).catch(() => {});
    return {
      status: 403,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
      body:
        'This device was used by a client it was not issued to. Confirm the change in the Utka dashboard to resume access.\n',
    };
  }

  const identityWrite: Record<string, unknown> = {};
  if (pinDecision.firstSeen) {
    // Pin on the first real client fetch, not at issuance: the panel cannot know
    // which client will install the link.
    identityWrite.uaFamily = identity.family;
    identityWrite.uaPlatform = identity.platform;
    identityWrite.uaRawHash = identity.rawHash;
  }
  if (pinDecision.action === 'alert') {
    console.warn(
      `[Sub] Device ${sub.id} client mismatch (${identity.family}/${identity.platform}); alert only`
    );
    identityWrite.pendingReason = 'UA_MISMATCH';
    identityWrite.pendingUaFamily = identity.family;
    identityWrite.pendingUaPlatform = identity.platform;
    identityWrite.pendingUaRawHash = identity.rawHash;
    identityWrite.pendingAt = new Date();
    void sendSubscriptionWebhook({
      event: 'device.pending',
      subscription: { id: sub.id, reason: 'UA_MISMATCH', userEmail: sub.user?.email ?? null },
    }).catch(() => {});
  } else if (pinDecision.action === 'allow' && sub.pendingReason === 'UA_MISMATCH') {
    // The original client came back; the card is stale and must not linger.
    identityWrite.pendingReason = null;
    identityWrite.pendingUaFamily = null;
    identityWrite.pendingUaPlatform = null;
    identityWrite.pendingUaRawHash = null;
    identityWrite.pendingAt = null;
  }

  // --- One rotation, one payload, whichever consumer asks for it ---
  const links: string[] = [];
  const expireMinutes = Number(settings.OLD_UUID_EXPIRE_MINUTES) || 2031;
  const expiresAt = new Date(Date.now() + expireMinutes * 60 * 1000);

  for (const inbound of visibleInbounds) {
    let currentUuid = isStaticNode(inbound.node) && inbound.node.adminUuid
      ? inbound.node.adminUuid
      : inbound.xrayUuid;
    let rotated = false;

    if (!isStaticNode(inbound.node)) {
      const newUuid = crypto.randomUUID();

      await db.expiringUuid.create({
        data: {
          subscriptionId: sub.id,
          xrayUuid: inbound.xrayUuid,
          xrayEmail: `${sub.id}_${inbound.inboundTag}_${inbound.xrayUuid}`,
          inboundTag: inbound.inboundTag,
          nodeId: inbound.nodeId,
          expiresAt,
        },
      });
      await db.uuidHistory.create({
        data: {
          subscriptionId: sub.id,
          nodeId: inbound.nodeId,
          inboundTag: inbound.inboundTag,
          xrayUuid: newUuid,
        },
      });
      await db.subscriptionInbound.update({ where: { id: inbound.id }, data: { xrayUuid: newUuid } });

      currentUuid = newUuid;
      rotated = true;
    }

    links.push(
      await buildClientLink(
        inbound.inboundTag,
        currentUuid,
        `${profileName} - ${inbound.node.name}`,
        inbound.node.address,
        inbound.node.port,
        {
          sni: inbound.node.realityServerName,
          pbk: inbound.node.realityPubKey,
          sid: inbound.node.realityShortId,
        },
        mergeOverride(inbound)
      )
    );

    // The new UUID reaches Xray only after the row points at it, so a crash in
    // between leaves an unused UUID rather than a client with no credential.
    if (rotated) {
      await addVlessUser(
        inbound.node.apiHost,
        inbound.inboundTag,
        `${sub.id}_${inbound.inboundTag}_${currentUuid}`,
        currentUuid
      );
    }
  }

  const payload = Buffer.from(links.join('\n')).toString('base64');

  await db.subscription.update({
    where: { id: sub.id },
    data: { lastFetched: new Date(), lastSeenIp: clientIp, lastSeenAt: new Date(), ...identityWrite },
  });

  // --- Clash/Sing-box conversion: hand the payload over, do not re-enter ---
  const protoMode = parseProtoMode(parsedUrl.searchParams.get('proto'));
  if (!isRawRequest) {
    const forceClash = isYamlRequest;
    const target = forceClash ? 'clash' : 'auto';

    let awgItems: Awaited<ReturnType<typeof getDeviceAwgYamlItems>> = [];
    if (protoMode !== 'vless') {
      try {
        await ensureDeviceAwgPeers(sub.id);
        awgItems = await getDeviceAwgYamlItems(sub.id);
      } catch (err) {
        console.error('[Sub] Failed to load AWG peers for subscription:', err);
      }
    }

    const dnsInjectOpts: InjectAwgOptions = {
      awgDns: {
        useGateway: settings.AWG_DNS_USE_GATEWAY === 'true',
        gatewayMap: parseGatewayMap(settings.AWG_DNS_GATEWAY_MAP),
        fallback: settings.AWG_DNS_FALLBACK || '1.1.1.1',
      },
      clashDns: {
        dohUrl: settings.DOH_URL || '',
        fallbackDohUrl: settings.DOH_FALLBACK_URL || 'https://1.1.1.1/dns-query',
        dohDirectDomain: settings.DOH_DIRECT_DOMAIN || '',
        dohDirectIp: settings.DOH_DIRECT_IP || '',
      },
    };

    if (protoMode === 'awg' && awgItems.length > 0) {
      const awgOnlyYaml = injectAwgIntoClashYaml('', awgItems, 'awg', dnsInjectOpts);
      const encodedName = encodeURIComponent(profileName);
      const ext = forceClash ? '.yaml' : '';
      return {
        status: 200,
        headers: {
          'Content-Type': 'text/yaml; charset=utf-8',
          'profile-title': profileName,
          'Content-Disposition': `attachment; filename="${encodedName}${ext}"; filename*=utf-8''${encodedName}${ext}`,
        },
        body: awgOnlyYaml,
      };
    }

    const subInternalUrl = process.env.SUB_INTERNAL_URL || process.env.SUB_URL || 'http://127.0.0.1:8008';
    const subconverterUrl = process.env.SUBCONVERTER_URL || 'http://127.0.0.1:25500';
    const txId = putRawPayload(payload);
    const internalUrl = `${subInternalUrl}/_internal/raw/${txId}`;
    const configUrl = `${subInternalUrl}/api/config.ini?view=${viewParam}`;
    const filenameParam = encodeURIComponent(profileName);
    const convertUrl =
      `${subconverterUrl}/sub?target=${target}` +
      `&url=${encodeURIComponent(internalUrl)}` +
      `&config=${encodeURIComponent(configUrl)}` +
      `&filename=${filenameParam}`;

    try {
      const subRes = await fetch(convertUrl, { headers: { 'User-Agent': userAgent } });
      if (subRes.ok) {
        let converted = (await subRes.text()).replace(/client-fingerprint: random/g, 'client-fingerprint: chrome');
        converted = injectAwgIntoClashYaml(converted, awgItems, protoMode, dnsInjectOpts);
        const contentType = subRes.headers.get('content-type') || 'text/plain; charset=utf-8';
        const encodedName = encodeURIComponent(profileName);
        const ext = forceClash ? '.yaml' : '';

        return {
          status: 200,
          headers: {
            'Content-Type': contentType,
            'profile-title': profileName,
            'Content-Disposition': `attachment; filename="${encodedName}${ext}"; filename*=utf-8''${encodedName}${ext}`,
          },
          body: converted,
        };
      }
      console.error(`[Sub] subconverter answered ${subRes.status}; serving raw payload instead`);
    } catch (err) {
      console.error('[Sub] subconverter unavailable; serving raw payload instead', err);
    }
  }

  return {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'profile-title': profileName,
      'profile-update-interval': '24',
      'Content-Disposition': `attachment; filename="${encodeURIComponent(profileName)}"; filename*=utf-8''${encodeURIComponent(profileName)}`,
    },
    body: payload,
  };
}
