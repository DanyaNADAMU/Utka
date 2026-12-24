import { describe, it, expect } from 'vitest';
import { resolveInboundEligibility } from '@/lib/nodeInboundPolicy';

describe('resolveInboundEligibility', () => {
  it('assigns all inbounds to ADMIN and attaches nodeInboundId when present', () => {
    expect(
      resolveInboundEligibility({
        isAdmin: true,
        isMaster: false,
        inboundTag: 'debug-ice',
        meta: { id: 'ni-1', autoEligible: false, isDebug: true },
        strictMode: true,
      })
    ).toEqual({ assign: true, nodeInboundId: 'ni-1' });

    expect(
      resolveInboundEligibility({
        isAdmin: true,
        isMaster: true,
        inboundTag: 'vless-in',
        meta: null,
        strictMode: true,
      })
    ).toEqual({ assign: true, nodeInboundId: null });
  });

  it('allows non-ADMIN only autoEligible non-debug inbounds when metadata exists', () => {
    expect(
      resolveInboundEligibility({
        isAdmin: false,
        isMaster: false,
        inboundTag: 'vless-ice-direct',
        meta: { id: 'ni-2', autoEligible: true, isDebug: false },
        strictMode: true,
      })
    ).toEqual({ assign: true, nodeInboundId: 'ni-2' });

    expect(
      resolveInboundEligibility({
        isAdmin: false,
        isMaster: false,
        inboundTag: 'vless-ice-debug',
        meta: { id: 'ni-3', autoEligible: true, isDebug: true },
        strictMode: true,
      })
    ).toEqual({ assign: false, nodeInboundId: null });

    expect(
      resolveInboundEligibility({
        isAdmin: false,
        isMaster: false,
        inboundTag: 'vless-manual',
        meta: { id: 'ni-4', autoEligible: false, isDebug: false },
        strictMode: false,
      })
    ).toEqual({ assign: false, nodeInboundId: null });
  });

  it('hides unannotated inbounds for non-ADMIN in strict mode and preserves legacy fallback otherwise', () => {
    expect(
      resolveInboundEligibility({
        isAdmin: false,
        isMaster: true,
        inboundTag: 'vless-frankfurt',
        meta: null,
        strictMode: true,
      })
    ).toEqual({ assign: false, nodeInboundId: null });

    expect(
      resolveInboundEligibility({
        isAdmin: false,
        isMaster: true,
        inboundTag: 'vless-frankfurt',
        meta: null,
        strictMode: false,
      })
    ).toEqual({ assign: true, nodeInboundId: null });

    expect(
      resolveInboundEligibility({
        isAdmin: false,
        isMaster: false,
        inboundTag: 'vless-frankfurt',
        meta: null,
        strictMode: false,
      })
    ).toEqual({ assign: false, nodeInboundId: null });
  });
});
