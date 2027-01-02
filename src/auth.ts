import NextAuth from "next-auth"
import AuthentikProvider from "next-auth/providers/authentik"
import crypto from "crypto"
import db from "@/lib/db"
import { addVlessUser, getClientInboundTags } from "@/lib/xray"
import { getSettings } from "@/lib/settings"

const appBasePath = (process.env.NEXT_PUBLIC_BASE_PATH || process.env.BASE_PATH || "").replace(/\/+$/, "")

export const authentikProviderOptions = {
  clientId: process.env.AUTHENTIK_CLIENT_ID,
  clientSecret: process.env.AUTHENTIK_CLIENT_SECRET,
  issuer: process.env.AUTHENTIK_ISSUER,
  // Authelia v4.39 rejects authorization requests without `state` (>= 8 chars),
  // whereas Auth.js v5 defaults to `checks: ["pkce"]` only.
  checks: ["pkce", "state"] as ("pkce" | "state")[],
  // Request `groups` explicitly so role sync works when the IdP emits groups
  // in the ID token (Authelia claims_policy) rather than only in userinfo.
  authorization: {
    params: {
      scope: "openid profile email groups",
    },
  },
}

export const { handlers, signIn, signOut, auth } = NextAuth({
  ...(appBasePath ? { basePath: `${appBasePath}/api/auth` } : {}),
  trustHost: true,
  pages: {
    signIn: "/login",
  },
  providers: [
    {
      ...AuthentikProvider(authentikProviderOptions),
      // Keep provider `id: "authentik"` so the registered OIDC callback path
      // stays `/api/auth/callback/authentik`, while never exposing the old IdP
      // brand name to users.
      name: "nada.mu",
    },
  ],
  callbacks: {
    async signIn({ user, account, profile }) {
      if (profile?.sub && user.email) {
        const userCount = await db.user.count();

        // Check Authentik group membership (Part I §7 Admin Implication Invariant)
        const groups: string[] = Array.isArray((profile as any)?.groups)
          ? (profile as any).groups
          : [];
        const isAuthentikAdmin = groups.some((g: string) =>
          typeof g === 'string' && (
            g.toLowerCase().includes('admin') ||
            g.toLowerCase() === 'authentik admins' ||
            g.toLowerCase() === 'superusers'
          )
        );

        let role = isAuthentikAdmin ? "ADMIN" : "USER";
        if (userCount === 0) {
          role = "ADMIN";
        }

        // Find or create the user in our database
        let dbUser = await db.user.upsert({
          where: { authentikId: profile.sub },
          update: {
            email: user.email,
            name: user.name || null,
            // Synchronize role from Authentik admin group membership
            ...(isAuthentikAdmin ? { role: "ADMIN" } : {})
          },
          create: {
            authentikId: profile.sub,
            email: user.email,
            name: user.name || null,
            role: role
          }
        });

        // Upgrade existing sole user to ADMIN for convenience during early setup
        if (userCount === 1 && dbUser.role === 'USER') {
          dbUser = await db.user.update({
            where: { id: dbUser.id },
            data: { role: "ADMIN" }
          });
        }

        // With the device model on, signing in proves identity but does not
        // express intent: clients are issued by an explicit "add device" action
        // (or the CLI device-code flow), which is what makes them auditable and
        // revocable. A first visit no longer silently consumes a device slot.
        //
        // With it off, the pre-device behaviour is preserved exactly. That is the
        // kill switch: flipping the flag must restore today's login, not replace
        // auto-provisioning with nothing.
        const settings = await getSettings();
        if (settings.DEVICE_MODEL_ENABLED !== 'true') {
          let defaultSub = await db.subscription.findFirst({
            where: { userId: dbUser.id }
          });

          if (!defaultSub) {
            let defaultNode = await db.node.findFirst();
            if (!defaultNode) {
              defaultNode = await db.node.create({
                data: {
                  name: "Main Server",
                  address: process.env.XRAY_SERVER_DOMAIN || process.env.XRAY_SERVER_DOMAIN_OR_IP || "127.0.0.1",
                  port: 443,
                  apiHost: process.env.XRAY_API_URL || "unix:///app/xray/api.sock"
                }
              });
            }

            defaultSub = await db.subscription.create({
              data: {
                name: "Default Device",
                userId: dbUser.id,
                nodeId: defaultNode.id,
              }
            });

            // Push new user to Xray inbounds (Admins get all nodes; regular users follow NodeInbound policy).
            const { isStrictNodeInboundMode, resolveInboundEligibility } = await import('@/lib/nodeInboundPolicy');
            const activeInboundTags = await getClientInboundTags();
            const activeNodes = await db.node.findMany({
              where: { isActive: true },
              include: { nodeInbounds: true },
            });
            const isAdmin = dbUser.role === 'ADMIN';
            const strictMode = isStrictNodeInboundMode(
              activeNodes.some((n: any) => (n.nodeInbounds?.length ?? 0) > 0)
            );

            for (const node of activeNodes) {
              for (const tag of activeInboundTags) {
                const meta = (node.nodeInbounds || []).find((m: any) => m.inboundTag === tag);
                const { assign, nodeInboundId } = resolveInboundEligibility({
                  isAdmin,
                  isMaster: Boolean(node.isMaster),
                  inboundTag: tag,
                  meta,
                  strictMode,
                });
                if (!assign) continue;
                const newUuid = crypto.randomUUID();
                await db.subscriptionInbound.create({
                  data: {
                    subscriptionId: defaultSub.id,
                    nodeId: node.id,
                    nodeInboundId,
                    inboundTag: tag,
                    xrayUuid: newUuid
                  }
                });
                await db.uuidHistory.create({
                  data: {
                    subscriptionId: defaultSub.id,
                    nodeId: node.id,
                    inboundTag: tag,
                    xrayUuid: newUuid
                  }
                });
                await addVlessUser(node.apiHost, tag, `${defaultSub.id}_${tag}_${newUuid}`, newUuid);
              }
            }
          }
        }
      }
      return true;
    },
    async jwt({ token, profile }) {
      if (profile) {
        token.id = profile.sub;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.id = token.id as string;
        
        // Fetch role from DB
        const dbUser = await db.user.findUnique({
          where: { authentikId: session.user.id },
          select: { role: true }
        });
        
        if (dbUser) {
          (session.user as any).role = dbUser.role;
        }
      }
      return session;
    },
  },
})
