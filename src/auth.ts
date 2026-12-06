import NextAuth from "next-auth"
import AuthentikProvider from "next-auth/providers/authentik"
import db from "@/lib/db"

export const { handlers, signIn, signOut, auth } = NextAuth({
  providers: [
    AuthentikProvider({
      clientId: process.env.AUTHENTIK_CLIENT_ID,
      clientSecret: process.env.AUTHENTIK_CLIENT_SECRET,
      issuer: process.env.AUTHENTIK_ISSUER,
    }),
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

        // No subscription is created here on purpose.
        //
        // Signing in proves identity; it does not express intent. Clients are
        // issued by an explicit "add device" action (or the CLI device-code flow),
        // which is what makes the device model auditable and revocable. The
        // previous behaviour — a working subscription for anyone who logged in —
        // also meant a first visit silently consumed a device slot.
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
