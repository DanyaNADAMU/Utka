import { describe, expect, it } from 'vitest';
import {
  injectAwgIntoClashYaml,
  parseProtoMode,
  renderAwgClientConf,
  type AwgYamlItem,
} from '@/lib/awgConfig';

const sampleItems: AwgYamlItem[] = [
  {
    node: {
      slug: 'floe',
      labelEn: 'AWG·Floe (WARP)',
      labelRu: 'AWG·Floe (WARP)',
      endpointHost: '93.127.223.63',
      endpointPort: 5555,
      publicKey: 'nivXwy7wNLucbic7/9bF7Zf1xnhyMvlL8jMT6yhrsBM=',
      headerProtectionKey: '9Cx28jhI1JIrOTtfPHWIQeWMDu7CN5FRbOJshZtkHGs=',
      exitRegion: 'Frankfurt',
      egressKind: 'WARP',
      mtu: 1200,
      jc: 8,
      jmin: 20,
      jmax: 80,
      s1: 48,
      s2: 48,
      s3: 48,
      s4: 48,
      h1: 1,
      h2: 2,
      h3: 3,
      h4: 4,
      contentPaddingAddition: '16-64',
      disableCookies: true,
      randomTrailers: false,
    },
    peer: {
      privateKey: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
      psk: 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB=',
      ipV4: '10.67.1.10',
      ipV6: '2a09:e683:7:122:67::10',
    },
  },
  {
    node: {
      slug: 'berg',
      labelEn: 'AWG·Berg',
      labelRu: 'AWG·Berg',
      endpointHost: '81.30.105.65',
      endpointPort: 5555,
      publicKey: 'iSRO6V4eQYQFbcdZn9pBQ0TISZRIHZxCvoaGrAn5RG4=',
      headerProtectionKey: 'CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC=',
      exitRegion: 'Moscow',
      egressKind: 'DIRECT',
      mtu: 1100,
      jc: 8,
      jmin: 20,
      jmax: 80,
      s1: 48,
      s2: 48,
      s3: 48,
      s4: 48,
      h1: 1,
      h2: 2,
      h3: 3,
      h4: 4,
      contentPaddingAddition: '16-64',
      disableCookies: true,
      randomTrailers: false,
    },
    peer: {
      privateKey: 'DDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDD=',
      psk: 'EEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEE=',
      ipV4: '10.67.2.10',
      ipV6: '2a13:d207:494:c000::10',
    },
  },
];

const sampleClash = `proxies:
  - {name: Floe, server: cloud.nada.mu, port: 443, type: vless}
proxy-groups:
  - name: Proxy
    type: select
    proxies:
      - Frankfurt
      - Moscow
  - name: Moscow
    type: url-test
    proxies:
      - Berg
  - name: Manual
    type: select
    proxies:
      - Floe
rules:
  - MATCH,Proxy
`;

describe('awgConfig', () => {
  it('parses proto query parameter safely', () => {
    expect(parseProtoMode('vless')).toBe('vless');
    expect(parseProtoMode('awg')).toBe('awg');
    expect(parseProtoMode('other')).toBe('all');
    expect(parseProtoMode(null)).toBe('all');
  });

  it('renders valid AmneziaWG 3.1 .conf text', () => {
    const conf = renderAwgClientConf(sampleItems[0].peer, sampleItems[0].node);
    expect(conf).toContain('Address = 10.67.1.10/32, 2a09:e683:7:122:67::10/128');
    expect(conf).toContain('HeaderProtectionKey = 9Cx28jhI1JIrOTtfPHWIQeWMDu7CN5FRbOJshZtkHGs=');
    expect(conf).toContain('ContentPaddingAddition = 16-64');
    expect(conf).toContain('DisableCookies = on');
    expect(conf).toContain('RandomTrailers = off');
    expect(conf).toContain('Endpoint = 93.127.223.63:5555');
  });

  it('leaves YAML untouched in vless-only mode', () => {
    expect(injectAwgIntoClashYaml(sampleClash, sampleItems, 'vless')).toBe(sampleClash);
  });

  it('injects AWG 3.1 proxies and groups post-subconverter in all mode', () => {
    const out = injectAwgIntoClashYaml(sampleClash, sampleItems, 'all');
    expect(out).toContain('amnezia-wg-option:');
    expect(out).toContain('version: 3');
    expect(out).toContain('header-protection-key:');
    expect(out).toContain('disable-cookies: true');
    expect(out).toContain('random-trailers: false');
    expect(out).toContain('- name: AWG (WARP)');
    expect(out).toContain('- AWG (WARP)');
    expect(out).toContain('- "AWG·Berg"');
    expect(out).toContain('name: Floe');
    // AWG·Berg must NOT be inside AWG (WARP) group
    const awgGrp = out.split('- name: AWG (WARP)')[1].split('- name:')[0];
    expect(awgGrp).toContain('AWG·Floe (WARP)');
    expect(awgGrp).not.toContain('AWG·Berg');
  });

  it('renders AWG-only Clash YAML in awg mode', () => {
    const out = injectAwgIntoClashYaml(sampleClash, sampleItems, 'awg');
    expect(out).toContain('type: wireguard');
    expect(out).not.toContain('type: vless');
    expect(out).toContain('- name: Proxy');
    expect(out).toContain('- name: AWG (WARP)');
  });
});
