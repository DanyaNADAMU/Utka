import { execFile } from 'child_process';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

/**
 * Locked-down SSH client for the `awg-sync` forced-command receiver on each
 * AmneziaWG node (roles/awg_users, Task FMJPNC).
 *
 * Only public keys, PSKs, and allowed CIDRs ever cross this boundary — client
 * private keys never leave Utka. Arguments are strictly validated and passed
 * via execFile (never shell-interpolated).
 */

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const BASE64_KEY_RE = /^[A-Za-z0-9+/]{43}=$/;
const SAFE_HOST_RE = /^[a-zA-Z0-9.:-]+$/;
const SAFE_USER_RE = /^[a-z_][a-z0-9_-]{0,31}$/;
const SAFE_IPV4_RE = /^10\.67\.\d{1,3}\.\d{1,3}$/;
const SAFE_IPV6_RE = /^[0-9a-fA-F:]+$/;

export interface AwgSyncTarget {
  sshHost: string;
  sshPort: number;
  sshUser: string;
}

function isSyncEnabled(): boolean {
  return process.env.AWG_SYNC_ENABLED === 'true';
}

function sshBaseArgs(target: AwgSyncTarget): string[] {
  const keyPath = process.env.AWG_SYNC_SSH_KEY || '/app/secrets/awg-sync';
  if (!SAFE_HOST_RE.test(target.sshHost)) {
    throw new Error(`Unsafe awg-sync host: ${target.sshHost}`);
  }
  if (!SAFE_USER_RE.test(target.sshUser)) {
    throw new Error(`Unsafe awg-sync user: ${target.sshUser}`);
  }
  if (!Number.isInteger(target.sshPort) || target.sshPort < 1 || target.sshPort > 65535) {
    throw new Error(`Invalid awg-sync port: ${target.sshPort}`);
  }
  return [
    '-i', keyPath,
    '-p', String(target.sshPort),
    '-o', 'BatchMode=yes',
    '-o', 'StrictHostKeyChecking=accept-new',
    '-o', 'UserKnownHostsFile=/tmp/awg-sync-known_hosts',
    '-o', 'ConnectTimeout=8',
    '-o', 'LogLevel=ERROR',
    `${target.sshUser}@${target.sshHost}`,
  ];
}

export async function syncAwgPeerAdd(
  target: AwgSyncTarget,
  peerId: string,
  publicKey: string,
  psk: string,
  ipV4: string,
  ipV6?: string | null,
): Promise<boolean> {
  if (!isSyncEnabled()) return false;
  if (!SAFE_ID_RE.test(peerId)) throw new Error('Invalid peerId');
  if (!BASE64_KEY_RE.test(publicKey) || !BASE64_KEY_RE.test(psk)) {
    throw new Error('Invalid WireGuard base64 key format');
  }
  if (!SAFE_IPV4_RE.test(ipV4)) throw new Error(`Unexpected AWG IPv4: ${ipV4}`);
  const allowed = ipV6 && SAFE_IPV6_RE.test(ipV6) ? `${ipV4}/32,${ipV6}/128` : `${ipV4}/32`;

  const remoteCmd = `add ${peerId} ${publicKey} ${psk} ${allowed}`;
  await execFileAsync('ssh', [...sshBaseArgs(target), remoteCmd], { timeout: 15000 });
  return true;
}

export async function syncAwgPeerRemove(
  target: AwgSyncTarget,
  peerId: string,
  publicKey: string,
): Promise<boolean> {
  if (!isSyncEnabled()) return false;
  if (!SAFE_ID_RE.test(peerId)) throw new Error('Invalid peerId');
  if (!BASE64_KEY_RE.test(publicKey)) throw new Error('Invalid WireGuard base64 key format');

  const remoteCmd = `remove ${peerId} ${publicKey}`;
  await execFileAsync('ssh', [...sshBaseArgs(target), remoteCmd], { timeout: 15000 });
  return true;
}
