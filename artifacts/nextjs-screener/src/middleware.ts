import { NextResponse } from "next/server";
import NextAuth from "next-auth";
import authConfig from "@/auth.config";
import { checkRateLimit, isSessionRevoked } from "@/lib/rate-limit";

const MAX_REQUEST_BODY_BYTES = 64 * 1024;

function getClientIp(request: Request): string {
  const headers = request.headers;
  if (process.env.VERCEL === "1") {
    const vercelForwardedFor = headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim();
    if (vercelForwardedFor) return vercelForwardedFor;
  }
  if (process.env.TRUST_PROXY === "true") {
    const forwardedFor = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    if (forwardedFor) return forwardedFor;
  }
  return "unknown";
}

const { auth } = NextAuth(authConfig);

export default auth(async (request) => {
  const { pathname } = request.nextUrl;
  const isApi = pathname.startsWith("/api/");

  if (isApi) {
    const isPublicAccountRoute = [
      "/api/account/signup",
      "/api/account/forgot-password",
      "/api/account/reset-password",
    ].includes(pathname);
    const isAuthRoute = pathname.startsWith("/api/auth/") || isPublicAccountRoute;
    if (!isAuthRoute && !request.auth) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    if (!isAuthRoute && ["POST", "PUT", "PATCH", "DELETE"].includes(request.method)) {
      const origin = request.headers.get("origin");
      if (origin && origin !== request.nextUrl.origin) {
        return NextResponse.json({ error: "Cross-origin request refused" }, { status: 403 });
      }
      if (request.headers.get("sec-fetch-site") === "cross-site") {
        return NextResponse.json({ error: "Cross-origin request refused" }, { status: 403 });
      }
      if (
        request.method !== "DELETE" &&
        !(request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")
      ) {
        return NextResponse.json({ error: "Content-Type must be application/json" }, { status: 415 });
      }
      const contentLength = Number(request.headers.get("content-length"));
      if (Number.isFinite(contentLength) && contentLength > MAX_REQUEST_BODY_BYTES) {
        return NextResponse.json({ error: "Request body is too large" }, { status: 413 });
      }
    }

    if (isPublicAccountRoute && ["POST", "PUT", "PATCH", "DELETE"].includes(request.method)) {
      const origin = request.headers.get("origin");
      if (origin && origin !== request.nextUrl.origin) {
        return NextResponse.json({ error: "Cross-origin request refused" }, { status: 403 });
      }
      if (request.headers.get("sec-fetch-site") === "cross-site") {
        return NextResponse.json({ error: "Cross-origin request refused" }, { status: 403 });
      }
      if (!(request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) {
        return NextResponse.json({ error: "Content-Type must be application/json" }, { status: 415 });
      }
    }

    if (!isAuthRoute && request.auth?.user?.id) {
      const issuedAt = (request.auth as typeof request.auth & { issuedAt?: number }).issuedAt;
      if (typeof issuedAt === "number") {
        const revoked = await isSessionRevoked(String(request.auth.user.id), issuedAt);
        if (revoked) {
          if (isApi) {
            return NextResponse.json({ error: "Session revoked" }, { status: 401 });
          }
          return NextResponse.redirect(new URL("/login", request.nextUrl.origin));
        }
      }
    }

    try {
      const credentialsCallback =
        pathname === "/api/auth/callback/credentials";
      const accountMutation = [
        "/api/account/signup",
        "/api/account/forgot-password",
        "/api/account/reset-password",
      ].includes(pathname);
      const result = await checkRateLimit(
        `${credentialsCallback ? "auth" : accountMutation ? "account" : "api"}:${getClientIp(request)}`,
        credentialsCallback || accountMutation ? 10 : 120,
        60,
      );
      if (!result.configured) {
        return NextResponse.json(
          { error: "Shared rate limiting is not configured" },
          { status: 503 },
        );
      }
      if (!result.success) {
        return NextResponse.json(
          { error: "Too many requests" },
          {
            status: 429,
            headers: { "Retry-After": String(Math.max(1, Math.ceil((result.reset - Date.now()) / 1000))) },
          },
        );
      }
    } catch (error) {
      console.error("Shared rate limiter request failed", error);
      return NextResponse.json(
        { error: "Request protection is temporarily unavailable" },
        { status: 503 },
      );
    }

    return NextResponse.next();
  }

  const isPublicPage = ["/login", "/signup", "/forgot-password", "/reset-password"].includes(pathname);
  if (!request.auth && !isPublicPage) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("callbackUrl", `${pathname}${request.nextUrl.search}`);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
});

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|favicon.svg|robots.txt|opengraph.jpg).*)"],
};
