import db from '@/lib/db';
import {
  decryptAwgSecret,
  encryptAwgSecret,
  generateAwgKeyPair,
  generateAwgPsk,
  isAwgCryptoConfigured,
} from '@/lib/awgCrypto';
import {
  parseGatewayMap,
  renderAwgClientConf,
  resolveAwgDnsServers,
  type AwgDnsOptions,
  type AwgRenderNode,
  type AwgRenderPeer,
  type AwgYamlItem,
} from '@/lib/awgConfig';
import { getSettings } from '@/lib/settings';
import { buildZip } from '@/lib/awgZip';
import { syncAwgPeerAdd, syncAwgPeerRemove } from '@/lib/awgSync';

/**
 * Lifecycle manager for Variant C AmneziaWG client peers.
 *
 * Unlike VLESS UUIDs (rotated on every fetch), AWG peer keys stay stable
 * across fetches so imported .conf / QR profiles keep working. Keys rotate
 * only on explicit user action or device revocation.
 */

const HOST_OCTET_MIN = 10;
const HOST_OCTET_MAX = 249;

function parseSubnetV4Base(subnetV4: string): string {
  const ip = subnetV4.split('/')[0];
  const parts = ip.split('.');
  if (parts.length !== 4) throw new Error(`Invalid subnetV4: ${subnetV4}`);
  return `${parts[0]}.${parts[1]}.${parts[2]}`;
}

function deriveIpV6ForOctet(subnetV6: string | null, hostOctet: number): string | null {
  if (!subnetV6) return null;
  const base = subnetV6.split('/')[0];
  if (!base.endsWith('::')) return null;
  return `${base}${hostOctet}`;
}

function toRenderNode(node: {
  slug: string;
  labelEn: string;
  labelRu: string;
  endpointHost: string;
  endpointPort: number;
  subnetV4: string;
  publicKey: string;
  headerProtectionKeyEnc: string;
  exitRegion: string;
  egressKind: string;
  mtu: number;
  jc: number;
  jmin: number;
  jmax: number;
  s1: number;
  s2: number;
  s3: number;
  s4: number;
  h1: number;
  h2: number;
  h3: number;
  h4: number;
  contentPaddingAddition: string;
  disableCookies: boolean;
  randomTrailers: boolean;
}): AwgRenderNode {
  return {
    slug: node.slug,
    labelEn: node.labelEn,
    labelRu: node.labelRu,
    endpointHost: node.endpointHost,
    endpointPort: node.endpointPort,
    subnetV4: node.subnetV4,
    publicKey: node.publicKey,
    headerProtectionKey: decryptAwgSecret(node.headerProtectionKeyEnc),
    exitRegion: node.exitRegion,
    egressKind: node.egressKind,
    mtu: node.mtu,
    jc: node.jc,
    jmin: node.jmin,
    jmax: node.jmax,
    s1: node.s1,
    s2: node.s2,
    s3: node.s3,
    s4: node.s4,
    h1: node.h1,
    h2: node.h2,
    h3: node.h3,
    h4: node.h4,
    contentPaddingAddition: node.contentPaddingAddition,
    disableCookies: node.disableCookies,
    randomTrailers: node.randomTrailers,
  };
}

function toRenderPeer(peer: {
  privateKeyEnc: string;
  pskEnc: string;
  ipV4: string;
  ipV6: string | null;
}): AwgRenderPeer {
  return {
    privateKey: decryptAwgSecret(peer.privateKeyEnc),
    psk: decryptAwgSecret(peer.pskEnc),
    ipV4: peer.ipV4,
    ipV6: peer.ipV6,
  };
}

async function allocateFreeIp(awgNodeId: string, subnetV4: string, subnetV6: string | null) {
  const used = await db.deviceAwgPeer.findMany({
    where: { awgNodeId },
    select: { ipV4: true },
  });
  const usedSet = new Set(used.map((r) => r.ipV4));
  const prefix = parseSubnetV4Base(subnetV4);

  for (let octet = HOST_OCTET_MIN; octet <= HOST_OCTET_MAX; octet += 1) {
    const candidate = `${prefix}.${octet}`;
    if (!usedSet.has(candidate)) {
      return {
        ipV4: candidate,
        ipV6: deriveIpV6ForOctet(subnetV6, octet),
      };
    }
  }
  throw new Error(`No free IPv4 addresses left in ${subnetV4}`);
}

export async function ensureDeviceAwgPeers(subscriptionId: string): Promise<void> {
  if (!isAwgCryptoConfigured()) return;
  const sub = await db.subscription.findUnique({
    where: { id: subscriptionId },
    select: { id: true, state: true },
  });
  if (!sub || sub.state !== 'ACTIVE') return;

  const nodes = await db.awgNode.findMany({
    where: { isActive: true },
    orderBy: { priority: 'asc' },
  });
  if (nodes.length === 0) return;

  for (const node of nodes) {
    const existing = await db.deviceAwgPeer.findUnique({
      where: { subscriptionId_awgNodeId: { subscriptionId, awgNodeId: node.id } },
    });
    if (existing) continue;

    const { ipV4, ipV6 } = await allocateFreeIp(node.id, node.subnetV4, node.subnetV6);
    const kp = generateAwgKeyPair();
    const psk = generateAwgPsk();
    const peer = await db.deviceAwgPeer.create({
      data: {
        subscriptionId,
        awgNodeId: node.id,
        publicKey: kp.publicKey,
        privateKeyEnc: encryptAwgSecret(kp.privateKey),
        pskEnc: encryptAwgSecret(psk),
        ipV4,
        ipV6,
      },
    });

    try {
      await syncAwgPeerAdd(
        { sshHost: node.sshHost, sshPort: node.sshPort, sshUser: node.sshUser },
        peer.id,
        kp.publicKey,
        psk,
        ipV4,
        ipV6,
      );
    } catch (err) {
      console.error(`[awgService] Failed to sync new peer ${peer.id} on ${node.slug}:`, err);
    }
  }
}

export async function rotateDeviceAwgPeers(subscriptionId: string): Promise<void> {
  if (!isAwgCryptoConfigured()) throw new Error('AWG_KEY_ENC_KEY_MISSING');

  const peers = await db.deviceAwgPeer.findMany({
    where: { subscriptionId },
    include: { awgNode: true },
  });

  for (const peer of peers) {
    const oldPub = peer.publicKey;
    const kp = generateAwgKeyPair();
    const psk = generateAwgPsk();

    await db.deviceAwgPeer.update({
      where: { id: peer.id },
      data: {
        publicKey: kp.publicKey,
        privateKeyEnc: encryptAwgSecret(kp.privateKey),
        pskEnc: encryptAwgSecret(psk),
      },
    });

    const target = {
      sshHost: peer.awgNode.sshHost,
      sshPort: peer.awgNode.sshPort,
      sshUser: peer.awgNode.sshUser,
    };
    try {
      await syncAwgPeerRemove(target, peer.id, oldPub);
      await syncAwgPeerAdd(target, peer.id, kp.publicKey, psk, peer.ipV4, peer.ipV6);
    } catch (err) {
      console.error(`[awgService] Failed to rotate peer ${peer.id} on ${peer.awgNode.slug}:`, err);
    }
  }

  // Ensure peers exist on any newly added active AwgNode as well.
  await ensureDeviceAwgPeers(subscriptionId);
}

export async function withdrawDeviceAwgPeers(subscriptionId: string): Promise<void> {
  const peers = await db.deviceAwgPeer.findMany({
    where: { subscriptionId },
    include: { awgNode: true },
  });
  for (const peer of peers) {
    try {
      await syncAwgPeerRemove(
        { sshHost: peer.awgNode.sshHost, sshPort: peer.awgNode.sshPort, sshUser: peer.awgNode.sshUser },
        peer.id,
        peer.publicKey,
      );
    } catch (err) {
      console.error(`[awgService] Failed to remove peer ${peer.id} on ${peer.awgNode.slug}:`, err);
    }
  }
}

export async function restoreDeviceAwgPeers(subscriptionId: string): Promise<void> {
  if (!isAwgCryptoConfigured()) return;
  const peers = await db.deviceAwgPeer.findMany({
    where: { subscriptionId },
    include: { awgNode: true },
  });
  for (const peer of peers) {
    if (!peer.awgNode.isActive) continue;
    try {
      const psk = decryptAwgSecret(peer.pskEnc);
      await syncAwgPeerAdd(
        { sshHost: peer.awgNode.sshHost, sshPort: peer.awgNode.sshPort, sshUser: peer.awgNode.sshUser },
        peer.id,
        peer.publicKey,
        psk,
        peer.ipV4,
        peer.ipV6,
      );
    } catch (err) {
      console.error(`[awgService] Failed to restore peer ${peer.id} on ${peer.awgNode.slug}:`, err);
    }
  }
}

export async function getDeviceAwgYamlItems(subscriptionId: string): Promise<AwgYamlItem[]> {
  if (!isAwgCryptoConfigured()) return [];
  const peers = await db.deviceAwgPeer.findMany({
    where: { subscriptionId, awgNode: { isActive: true } },
    include: { awgNode: true },
    orderBy: { awgNode: { priority: 'asc' } },
  });
  return peers.map((p) => ({
    peer: toRenderPeer(p),
    node: toRenderNode(p.awgNode),
  }));
}

/**
 * WireGuard / AmneziaWG Android enforces POSIX IFNAMSIZ-1 (15 chars max,
 * matching ^[a-zA-Z0-9_=+.-]{1,15}$) on the tunnel name derived from the
 * .conf filename. Keep names short and free of device labels.
 */
export function buildAwgConfFilename(slug: string, egressKind: string): string {
  const cleanSlug = slug.replace(/[^a-zA-Z0-9_.-]+/g, '');
  // Relay slugs (e.g. "berg-floe", "glacier-ice") already identify their exit;
  // appending "-warp" would truncate "glacier-floe-warp" to "glacier-floe-wa".
  const suffix = egressKind === 'WARP' && !cleanSlug.includes('-') ? '-warp' : '';
  const stem = `${cleanSlug}${suffix}`.slice(0, 15).replace(/[.-]+$/, '') || 'awg';
  return `${stem}.conf`;
}

async function loadAwgDnsOptions(): Promise<AwgDnsOptions> {
  const settings = await getSettings();
  return {
    useGateway: settings.AWG_DNS_USE_GATEWAY === 'true',
    gatewayMap: parseGatewayMap(settings.AWG_DNS_GATEWAY_MAP),
    fallback: settings.AWG_DNS_FALLBACK || '1.1.1.1',
  };
}

export async function getDeviceAwgConf(
  subscriptionId: string,
  awgNodeId: string,
): Promise<{ filename: string; content: string } | null> {
  if (!isAwgCryptoConfigured()) return null;
  const peer = await db.deviceAwgPeer.findUnique({
    where: { subscriptionId_awgNodeId: { subscriptionId, awgNodeId } },
    include: { awgNode: true },
  });
  if (!peer) return null;
  const node = toRenderNode(peer.awgNode);
  const dnsOpts = await loadAwgDnsOptions();
  return {
    filename: buildAwgConfFilename(peer.awgNode.slug, peer.awgNode.egressKind),
    content: renderAwgClientConf(toRenderPeer(peer), node, resolveAwgDnsServers(node, dnsOpts)),
  };
}

export async function getDeviceAwgZip(
  subscriptionId: string,
): Promise<{ filename: string; content: Buffer } | null> {
  if (!isAwgCryptoConfigured()) return null;
  const peers = await db.deviceAwgPeer.findMany({
    where: { subscriptionId, awgNode: { isActive: true } },
    include: { awgNode: true, subscription: { select: { deviceLabel: true, name: true } } },
    orderBy: { awgNode: { priority: 'asc' } },
  });
  if (peers.length === 0) return null;
  const dnsOpts = await loadAwgDnsOptions();
  const sub = peers[0].subscription;
  const safeDev = (sub.deviceLabel || sub.name || 'device')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .slice(0, 24) || 'device';
  const entries = peers.map((peer) => {
    const node = toRenderNode(peer.awgNode);
    return {
      name: buildAwgConfFilename(peer.awgNode.slug, peer.awgNode.egressKind),
      content: renderAwgClientConf(toRenderPeer(peer), node, resolveAwgDnsServers(node, dnsOpts)),
    };
  });
  return {
    filename: `awg-${safeDev}.zip`,
    content: buildZip(entries),
  };
}
