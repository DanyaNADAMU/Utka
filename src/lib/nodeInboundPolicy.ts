export const LEGACY_DEFAULT_CLIENT_TAGS = ['vless-frankfurt', 'vless-in'] as const;

export interface NodeInboundMeta {
  id: string;
  autoEligible: boolean;
  isDebug: boolean;
}

/**
 * Decide whether a newly created subscription should receive a given
 * (node, inboundTag) pair and which NodeInbound row to attach.
 *
 * When strict v2 mode is active (UTKA_STRICT_NODE_INBOUND=true or any
 * NodeInbound row exists), non-ADMIN users receive only
 * `autoEligible && !isDebug` inbounds across all active nodes instead of
 * hardcoded legacy master-only tags.
 */
export function resolveInboundEligibility(params: {
  isAdmin: boolean;
  isMaster: boolean;
  inboundTag: string;
  meta?: NodeInboundMeta | null;
  strictMode: boolean;
}): { assign: boolean; nodeInboundId: string | null } {
  const { isAdmin, isMaster, inboundTag, meta, strictMode } = params;
  if (isAdmin) {
    return { assign: true, nodeInboundId: meta?.id ?? null };
  }
  if (meta) {
    const allowed = meta.autoEligible && !meta.isDebug;
    return { assign: allowed, nodeInboundId: allowed ? meta.id : null };
  }
  if (strictMode) {
    return { assign: false, nodeInboundId: null };
  }
  const legacyAllowed =
    isMaster && (LEGACY_DEFAULT_CLIENT_TAGS as readonly string[]).includes(inboundTag);
  return { assign: legacyAllowed, nodeInboundId: null };
}

export function isStrictNodeInboundMode(hasAnyNodeInbound: boolean): boolean {
  return process.env.UTKA_STRICT_NODE_INBOUND === 'true' || hasAnyNodeInbound;
}
