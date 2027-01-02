import Image from "next/image";
import { redirect } from "next/navigation";
import { auth, signIn } from "@/auth";
import { getDictionary } from "@/i18n/dictionaries";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import ThemeSwitcher from "@/components/ThemeSwitcher";
import { ArrowRight } from "lucide-react";
import duckMark from "@/app/icon.png";

function safeCallbackPath(raw: string | undefined): string {
  if (!raw) return "/";
  if (raw.startsWith("/") && !raw.startsWith("//")) return raw;
  try {
    const parsed = new URL(raw);
    return `${parsed.pathname}${parsed.search}` || "/";
  } catch {
    return "/";
  }
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: string; error?: string }>;
}) {
  const params = await searchParams;
  const target = safeCallbackPath(params.callbackUrl);
  const session = await auth();

  if (session?.user) {
    redirect(target);
  }

  const dict = (await getDictionary()) as any;
  const t = dict.login ?? {};

  async function handleSignIn() {
    "use server";
    await signIn("authentik", { redirectTo: target });
  }

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <div className="flex justify-end items-center gap-2 p-4 sm:p-6">
        <ThemeSwitcher />
        <LanguageSwitcher />
      </div>

      <main className="flex-1 flex items-center justify-center px-4 pb-16">
        <div className="w-full max-w-sm rounded-xl border border-border bg-card p-6 sm:p-8 space-y-6">
          <div className="flex flex-col items-center text-center space-y-3">
            <Image
              src={duckMark}
              alt="nada.mu"
              width={48}
              height={48}
              priority
              className="rounded-xl"
            />
            <div className="space-y-1">
              <p className="font-mono text-xs uppercase tracking-[0.18em] text-muted-foreground">
                dash.nada.mu
              </p>
              <h1 className="text-xl font-semibold tracking-tight text-foreground">
                {t.title || "Sign in"}
              </h1>
              <p className="text-sm text-muted-foreground">
                {t.subtitle || "Use your nada.mu account to manage devices and subscriptions."}
              </p>
            </div>
          </div>

          {params.error && (
            <div
              role="alert"
              className="rounded-lg border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive"
            >
              {t.error || "Sign-in did not complete. Try again."}
            </div>
          )}

          <form action={handleSignIn}>
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <span>{t.button || "Continue with SSO"}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          <p className="text-center text-xs text-muted-foreground">
            {t.hint || "Protected by single sign-on at auth.nada.mu"}
          </p>
        </div>
      </main>
    </div>
  );
}
