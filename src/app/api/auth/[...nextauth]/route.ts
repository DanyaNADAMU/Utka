import { NextRequest } from "next/server"
import { handlers } from "@/auth"

const basePath = (process.env.NEXT_PUBLIC_BASE_PATH || process.env.BASE_PATH || "").replace(/\/+$/, "")

// Next.js strips `basePath` before invoking route handlers, while Auth.js v5
// parses actions against `config.basePath` (which includes `/v2`). Restore the
// prefix so Auth.js routes actions and builds the exact OIDC callback URL.
function withBasePath(req: NextRequest): NextRequest {
  if (!basePath || req.nextUrl.pathname.startsWith(`${basePath}/`)) {
    return req
  }
  const url = new URL(req.url)
  url.pathname = `${basePath}${url.pathname}`
  return new NextRequest(url, req)
}

export const GET = (req: NextRequest) => handlers.GET(withBasePath(req))
export const POST = (req: NextRequest) => handlers.POST(withBasePath(req))
