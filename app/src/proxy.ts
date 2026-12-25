import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

const PUBLIC = ["/login", "/privacy", "/r/", "/f/", "/api/", "/auth/", "/manifest.webmanifest", "/icon", "/apple-icon"];

/** Which code may run in a page: only our own, marked with a number that is new for every visit. Pictures and videos come from Instagram. */
function rules(nonce: string) {
  const db = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).origin; // uploads go straight to the storage
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "media-src 'self' blob: https:",
    `connect-src 'self' ${db}`,
    "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
  ].join("; ");
}

/** Refreshes the Supabase session cookie and sends anyone who isn't logged in to /login. */
export async function proxy(request: NextRequest) {
  const csp = rules(Buffer.from(crypto.randomUUID()).toString("base64"));
  request.headers.set("Content-Security-Policy", csp); // Next.js reads the number from here and puts it on its own code
  let response = NextResponse.next({ request });
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        list.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });
  // Verifies the login token locally (and refreshes it when it is about to expire): no network call per click.
  const { data } = await supabase.auth.getClaims();
  const email = typeof data?.claims?.email === "string" ? data.claims.email : "";
  const path = request.nextUrl.pathname;
  const isPublic = PUBLIC.some((p) => path === p || path.startsWith(p));
  const owner = (process.env.OWNER_EMAIL || "").toLowerCase();
  const isOwner = !!owner && email.toLowerCase() === owner;

  if (!isPublic && !isOwner) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }
  response.headers.set("Content-Security-Policy", csp);
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("Referrer-Policy", "same-origin");
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|api/webhook|.*\\.(?:png|jpg|svg|ico)$).*)"],
};
