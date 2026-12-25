import type { Prisma } from '@prisma/client';

/**
 * A subscription row with exactly the relations both delivery paths need.
 *
 * Deriving the type from Prisma keeps the paths honest: adding a relation to the
 * query without updating this alias is a compile error rather than a runtime
 * `undefined`.
 */
export type SubscriptionWithRelations = Prisma.SubscriptionGetPayload<{
  include: { user: true; inbounds: { include: { node: true; nodeInbound: true } } };
}>;

export interface ProcessSubOptions {
  url: string;
  slug: string[];
  headers: Record<string, string | string[] | undefined>;
  clientIp?: string;
}

export interface ProcessSubResult {
  status: number;
  headers: Record<string, string>;
  body: string;
}

/**
 * Everything a delivery path needs, resolved once by the router.
 *
 * Paths must not re-read settings or re-resolve the token: two resolutions of the
 * same request would eventually disagree, and the token is a credential.
 */
export interface SubscriptionContext extends ProcessSubOptions {
  clientIp: string;
  settings: Record<string, string>;
  sub: SubscriptionWithRelations;
}
