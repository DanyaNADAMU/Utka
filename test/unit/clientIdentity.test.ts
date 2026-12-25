import { describe, it, expect } from 'vitest';
import { decideUaPin, identifyClient } from '@/lib/clientIdentity';

const UAS = {
  hiddifyIos: 'Hiddify/2.5.7 (iPhone; iOS 18.1; Scale/3.00)',
  hiddifyIosUpdated: 'Hiddify/2.6.0 (iPhone; iOS 18.2; Scale/3.00)',
  hiddifyAndroid: 'Hiddify/2.5.7 (Linux; Android 14; Pixel 8)',
  clashWindows: 'ClashMetaForWindows/v1.18.0',
  clashWindowsUpdated: 'ClashMetaForWindows/v1.19.2',
  clashIos: 'Stash/2.4.0 (iPhone; iOS 17.5)',
  singbox: 'sing-box 1.10.0',
  streisand: 'Streisand/1.7.0 (iPhone; iOS 18.0)',
  v2rayng: 'v2rayNG/1.9.16 (Linux; Android 13)',
  curl: 'curl/8.5.0',
};

describe('identifyClient', () => {
  it('recognises the families the deployment actually serves', () => {
    expect(identifyClient(UAS.hiddifyIos)).toMatchObject({ family: 'hiddify', platform: 'ios' });
    expect(identifyClient(UAS.hiddifyAndroid)).toMatchObject({ family: 'hiddify', platform: 'android' });
    expect(identifyClient(UAS.clashWindows)).toMatchObject({ family: 'clash', platform: 'windows' });
    expect(identifyClient(UAS.clashIos)).toMatchObject({ family: 'clash', platform: 'ios' });
    expect(identifyClient(UAS.singbox)).toMatchObject({ family: 'sing-box' });
    expect(identifyClient(UAS.streisand)).toMatchObject({ family: 'streisand', platform: 'ios' });
    expect(identifyClient(UAS.v2rayng)).toMatchObject({ family: 'v2rayng', platform: 'android' });
    expect(identifyClient(UAS.curl)).toMatchObject({ family: 'curl' });
  });

  it('discards the version so an update is not a new client', () => {
    const before = identifyClient(UAS.hiddifyIos);
    const after = identifyClient(UAS.hiddifyIosUpdated);
    expect(before.family).toBe(after.family);
    expect(before.platform).toBe(after.platform);
    // The hash still differs: it is evidence, not a decision.
    expect(before.rawHash).not.toBe(after.rawHash);
  });

  it('does not treat an empty UA as a known family', () => {
    expect(identifyClient('')).toMatchObject({ family: 'unknown' });
  });

  it('truncates the raw hash', () => {
    expect(identifyClient(UAS.hiddifyIos).rawHash).toHaveLength(16);
  });
});

describe('decideUaPin', () => {
  const pinned = {
    uaFamily: 'hiddify',
    uaPlatform: 'ios',
    uaRawHash: identifyClient(UAS.hiddifyIos).rawHash,
  };

  it('always allows when pinning is off', () => {
    const decision = decideUaPin(pinned, identifyClient(UAS.clashWindows), 'off');
    expect(decision.action).toBe('allow');
  });

  it('pins on the first fetch', () => {
    const decision = decideUaPin(
      { uaFamily: null, uaPlatform: null, uaRawHash: null },
      identifyClient(UAS.hiddifyIos),
      'enforce'
    );
    expect(decision).toMatchObject({ action: 'allow', firstSeen: true });
  });

  it('allows the same family on the same platform after an update', () => {
    const decision = decideUaPin(pinned, identifyClient(UAS.hiddifyIosUpdated), 'enforce');
    expect(decision.action).toBe('allow');
  });

  it('flags a different client without blocking in alert mode', () => {
    const decision = decideUaPin(pinned, identifyClient(UAS.clashWindows), 'alert');
    expect(decision).toMatchObject({ action: 'alert', reason: 'UA_MISMATCH' });
  });

  it('blocks a different client in enforce mode', () => {
    const decision = decideUaPin(pinned, identifyClient(UAS.clashWindows), 'enforce');
    expect(decision).toMatchObject({ action: 'block', reason: 'UA_MISMATCH' });
  });

  it('flags the same family on a different platform', () => {
    const decision = decideUaPin(pinned, identifyClient(UAS.hiddifyAndroid), 'enforce');
    expect(decision.action).toBe('block');
  });

  it('does not let an opaque UA bypass an existing pin', () => {
    const decision = decideUaPin(pinned, identifyClient(''), 'enforce');
    expect(decision.action).toBe('block');
  });
});
