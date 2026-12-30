import { auth } from "@/auth"
import { NextResponse } from "next/server"
import { SUB_TOKENS_DARK, SUB_TOKENS_LIGHT } from "@/lib/subTokens.generated"

// The stealth 404. Users see it when the panel pretends not to exist, so it is a
// real page and gets the same tokens as everything else — but it has to be a
// self-contained string because it is returned from the edge runtime, where no
// stylesheet is available. `var(--...)` resolves because the document carries the
// palette inline, derived from tokens.css by scripts/gen-sub-tokens.mjs.
const NOT_FOUND_HTML = `<!DOCTYPE html>
<html lang="en" class="dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>404: This page could not be found</title>
<style>
  :root {${SUB_TOKENS_DARK}
  }
  @media (prefers-color-scheme: light) { :root {${SUB_TOKENS_LIGHT}
  } }
  html, body { height: 100%; margin: 0; }
  body {
    font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    display: flex; flex-direction: column; align-items: center; justify-content: center;
    background: var(--bg-main); color: var(--text-main); text-align: center;
  }
  .row { display: flex; align-items: center; gap: 20px; }
  h1 { margin: 0; padding-right: 20px; border-right: 1px solid var(--stat-border); font-size: 24px; font-weight: 500; }
  h2 { margin: 0; font-size: 14px; font-weight: 400; line-height: 28px; color: var(--text-muted); }
</style>
</head>
<body><div class="row"><h1>404</h1><h2>This page could not be found.</h2></div></body>
</html>`

export const proxy = auth((req) => {
  const basePath = (process.env.NEXT_PUBLIC_BASE_PATH || process.env.BASE_PATH || "").replace(/\/+$/, "");
  const pathname = req.nextUrl.pathname;

  // Subscription delivery endpoints and auth/health probes must stay public
  const isPublicPath =
    pathname.startsWith('/api/auth') ||
    pathname === '/api/health' ||
    pathname.startsWith('/api/health/') ||
    pathname.startsWith('/s/') ||
    pathname.startsWith('/sub/') ||
    /^\/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}(\.(ya?ml|json|txt))?$/i.test(pathname);

  // Unauthenticated visitors to web routes: redirect to sign-in
  if (!req.auth) {
    if (isPublicPath) {
      return NextResponse.next();
    }
    const signinUrl = new URL(`${basePath}/api/auth/signin`, req.url);
    signinUrl.searchParams.set("callbackUrl", req.url);
    return NextResponse.redirect(signinUrl);
  }

  // Authenticated user at root: redirect to role workspace
  if (pathname === "/") {
    const role = (req.auth.user as any)?.role;
    return NextResponse.redirect(new URL(`${basePath}${role === "ADMIN" ? "/admin" : "/dash"}`, req.url));
  }

  // Non-admin trying to access /admin: return generic 404
  if (pathname.startsWith("/admin") && (req.auth.user as any)?.role !== "ADMIN") {
    return new NextResponse(NOT_FOUND_HTML, {
      status: 404,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "x-robots-tag": "noindex, nofollow, noarchive",
      },
    });
  }

  const res = NextResponse.next();
  const locale = req.cookies.get("NEXT_LOCALE")?.value;
  if (!locale) {
    res.cookies.set("NEXT_LOCALE", "ru", { path: basePath || "/" });
  }

  return res;
})

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico).*)"],
}

