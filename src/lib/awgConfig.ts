/**
 * AmneziaWG 3.1 client config (.conf) rendering and post-subconverter
 * Mihomo / Clash Meta YAML injection.
 *
 * `metacubex/subconverter` (checked 2026-12-25 against commit 36573b3)
 * silently strips `amnezia-wg-option`, so AWG 3.1 entries are injected into
 * the converted YAML after subconverter responds.
 */

export type ProtoMode = 'all' | 'vless' | 'awg';

export interface AwgRenderNode {
  slug: string;
  labelEn: string;
  labelRu: string;
  endpointHost: string;
  endpointPort: number;
  publicKey: string;
  headerProtectionKey: string;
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
}

export interface AwgRenderPeer {
  privateKey: string;
  psk: string;
  ipV4: string;
  ipV6: string | null;
}

export function parseProtoMode(raw: string | null | undefined): ProtoMode {
  if (raw === 'vless' || raw === 'awg') return raw;
  return 'all';
}

export function renderAwgClientConf(peer: AwgRenderPeer, node: AwgRenderNode): string {
  const addresses = [`${peer.ipV4}/32`];
  if (peer.ipV6) addresses.push(`${peer.ipV6}/128`);

  const lines = [
    '[Interface]',
    `PrivateKey = ${peer.privateKey}`,
    `Address = ${addresses.join(', ')}`,
    'DNS = 1.1.1.1, 1.0.0.1',
    `MTU = ${node.mtu}`,
    `Jc = ${node.jc}`,
    `Jmin = ${node.jmin}`,
    `Jmax = ${node.jmax}`,
    `S1 = ${node.s1}`,
    `S2 = ${node.s2}`,
    `S3 = ${node.s3}`,
    `S4 = ${node.s4}`,
    `H1 = ${node.h1}`,
    `H2 = ${node.h2}`,
    `H3 = ${node.h3}`,
    `H4 = ${node.h4}`,
    `HeaderProtectionKey = ${node.headerProtectionKey}`,
    `ContentPaddingAddition = ${node.contentPaddingAddition}`,
    `DisableCookies = ${node.disableCookies ? 'on' : 'off'}`,
    `RandomTrailers = ${node.randomTrailers ? 'on' : 'off'}`,
    '',
    '[Peer]',
    `PublicKey = ${node.publicKey}`,
    `PresharedKey = ${peer.psk}`,
    `Endpoint = ${node.endpointHost}:${node.endpointPort}`,
    `AllowedIPs = ${peer.ipV6 ? '0.0.0.0/0, ::/0' : '0.0.0.0/0'}`,
    'PersistentKeepalive = 25',
    '',
  ];
  return lines.join('\n');
}

function yamlQuote(val: string): string {
  return JSON.stringify(val);
}

export function renderAwgMihomoProxyBlock(peer: AwgRenderPeer, node: AwgRenderNode): string {
  // RFC 8200 / Mihomo mipstack rejects IPv6 WireGuard interfaces with MTU < 1280
  // at stack creation time (0ms dial failure). Server-side TCPMSS clamping still
  // caps TCP segments to the awg-users link MTU (1100/1200).
  const mihomoMtu = peer.ipV6 ? Math.max(node.mtu, 1280) : node.mtu;
  const lines = [
    `  - name: ${yamlQuote(node.labelEn)}`,
    '    type: wireguard',
    `    server: ${node.endpointHost}`,
    `    port: ${node.endpointPort}`,
    `    ip: ${peer.ipV4}`,
  ];
  if (peer.ipV6) {
    lines.push(`    ipv6: ${peer.ipV6}`);
  }
  lines.push(
    `    public-key: ${yamlQuote(node.publicKey)}`,
    `    private-key: ${yamlQuote(peer.privateKey)}`,
    `    pre-shared-key: ${yamlQuote(peer.psk)}`,
    `    allowed-ips: ${peer.ipV6 ? '["0.0.0.0/0", "::/0"]' : '["0.0.0.0/0"]'}`,
    '    persistent-keepalive: 25',
    '    udp: true',
    `    mtu: ${mihomoMtu}`,
    '    remote-dns-resolve: true',
    '    dns: [1.1.1.1, 1.0.0.1]',
    '    amnezia-wg-option:',
    '      version: 3',
    `      jc: ${node.jc}`,
    `      jmin: ${node.jmin}`,
    `      jmax: ${node.jmax}`,
    `      s1: ${node.s1}`,
    `      s2: ${node.s2}`,
    `      s3: ${node.s3}`,
    `      s4: ${node.s4}`,
    `      h1: ${node.h1}`,
    `      h2: ${node.h2}`,
    `      h3: ${node.h3}`,
    `      h4: ${node.h4}`,
    `      header-protection-key: ${yamlQuote(node.headerProtectionKey)}`,
    `      content-padding-addition: ${yamlQuote(node.contentPaddingAddition)}`,
    `      disable-cookies: ${node.disableCookies ? 'true' : 'false'}`,
    `      random-trailers: ${node.randomTrailers ? 'true' : 'false'}`,
  );
  return lines.join('\n');
}

export interface AwgYamlItem {
  peer: AwgRenderPeer;
  node: AwgRenderNode;
}

/**
 * Injects AmneziaWG 3.1 proxies into subconverter-generated Clash/Mihomo YAML.
 *
 * - `protoMode === 'vless'`: returns the YAML untouched.
 * - `protoMode === 'all'`: appends AWG proxies to `proxies:`, adds an `AWG`
 *   url-test group over EU WARP nodes, inserts `AWG` into `Proxy`, adds RU
 *   AWG nodes to `Moscow`, and appends all AWG nodes to `Manual` (if present).
 * - `protoMode === 'awg'`: emits a minimal AWG-only Clash YAML (for clients
 *   that want pure AmneziaWG in Mihomo).
 */
export function injectAwgIntoClashYaml(
  clashYaml: string,
  items: AwgYamlItem[],
  protoMode: ProtoMode = 'all',
): string {
  if (protoMode === 'vless' || items.length === 0) return clashYaml;

  const awgProxyBlocks = items.map((it) => renderAwgMihomoProxyBlock(it.peer, it.node)).join('\n');
  const warpNames = items
    .filter((it) => it.node.egressKind === 'WARP')
    .map((it) => it.node.labelEn);
  const moscowNames = items
    .filter((it) => it.node.exitRegion === 'Moscow')
    .map((it) => it.node.labelEn);
  const allNames = items.map((it) => it.node.labelEn);

  if (protoMode === 'awg') {
    const groupLines: string[] = [];
    if (warpNames.length > 0) {
      groupLines.push(
        '  - name: AWG (WARP)',
        '    type: url-test',
        '    url: http://www.gstatic.com/generate_204',
        '    interval: 300',
        '    tolerance: 150',
        '    proxies:',
        ...warpNames.map((n) => `      - ${yamlQuote(n)}`),
      );
    }
    if (moscowNames.length > 0) {
      groupLines.push(
        '  - name: Moscow',
        '    type: url-test',
        '    url: http://www.gstatic.com/generate_204',
        '    interval: 300',
        '    tolerance: 150',
        '    proxies:',
        ...moscowNames.map((n) => `      - ${yamlQuote(n)}`),
      );
    }
    const proxyChoices = [
      ...(warpNames.length > 0 ? ['AWG (WARP)'] : []),
      ...(moscowNames.length > 0 ? ['Moscow'] : []),
      ...allNames,
      'DIRECT',
      'REJECT',
    ];
    groupLines.unshift(
      '  - name: Proxy',
      '    type: select',
      '    proxies:',
      ...proxyChoices.map((n) => `      - ${yamlQuote(n)}`),
    );

    return [
      'mixed-port: 7890',
      'allow-lan: false',
      'mode: rule',
      'log-level: info',
      'ipv6: true',
      'proxies:',
      awgProxyBlocks,
      'proxy-groups:',
      ...groupLines,
      'rules:',
      '  - GEOIP,LAN,DIRECT,no-resolve',
      '  - DOMAIN-SUFFIX,nada.mu,DIRECT',
      '  - DOMAIN-SUFFIX,ru,DIRECT',
      '  - GEOIP,RU,DIRECT,no-resolve',
      '  - MATCH,Proxy',
      '',
    ].join('\n');
  }

  let out = clashYaml;

  // 1. Insert AWG proxy blocks right after `proxies:` line.
  out = out.replace(/^proxies:\s*$/m, (m) => `${m}\n${awgProxyBlocks}`);

  // 2. Build `AWG (WARP)` url-test group right after `proxy-groups:` line.
  if (warpNames.length > 0) {
    const awgGroup = [
      '  - name: AWG (WARP)',
      '    type: url-test',
      '    url: http://www.gstatic.com/generate_204',
      '    interval: 300',
      '    tolerance: 150',
      '    proxies:',
      ...warpNames.map((n) => `      - ${yamlQuote(n)}`),
    ].join('\n');
    out = out.replace(/^proxy-groups:\s*$/m, (m) => `${m}\n${awgGroup}`);

    // Insert `AWG (WARP)` into `Proxy` select group right after `proxies:`.
    out = out.replace(
      /(^  - name: Proxy\s*\n(?:    (?!proxies:).*\n)*    proxies:\s*$)/m,
      (m) => `${m}\n      - AWG (WARP)`,
    );
  }

  // 3. Append RU AWG nodes to `Moscow` group if present.
  if (moscowNames.length > 0) {
    const addLines = moscowNames.map((n) => `      - ${yamlQuote(n)}`).join('\n');
    out = out.replace(
      /(^  - name: Moscow\s*\n(?:    (?!proxies:).*\n)*    proxies:\s*$)/m,
      (m) => `${m}\n${addLines}`,
    );
  }

  // 4. Append all AWG nodes to `Manual` admin group if present.
  if (allNames.length > 0) {
    const addLines = allNames.map((n) => `      - ${yamlQuote(n)}`).join('\n');
    out = out.replace(
      /(^  - name: Manual\s*\n(?:    (?!proxies:).*\n)*    proxies:\s*$)/m,
      (m) => `${m}\n${addLines}`,
    );
  }

  return out;
}
