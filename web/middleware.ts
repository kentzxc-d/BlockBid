import { NextResponse, NextRequest } from "next/server";
import { globalRateLimiter } from "./lib/rate-limit";

export async function middleware(request: NextRequest) {
  // Only apply rate limiting & auth cache-control to /api/* routes
  if (request.nextUrl.pathname.startsWith("/api/")) {
    const hasAuth = Boolean(request.headers.get("authorization"));
    const applyNoStore = (res: NextResponse) => {
      if (hasAuth) {
        res.headers.set("Cache-Control", "no-store, private");
      }
      return res;
    };

    // If Redis is not configured, skip rate limiting
    if (!globalRateLimiter) {
      return applyNoStore(NextResponse.next());
    }

    try {
      const ip =
        request.headers.get("x-real-ip") ??
        request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
        "anonymous";

      const { success, limit, reset, remaining } = await globalRateLimiter.limit(`global_${ip}`);

      if (!success) {
        return applyNoStore(
          new NextResponse(
            JSON.stringify({ error: "Too many requests. Please try again later." }),
            {
              status: 429,
              headers: {
                "Content-Type": "application/json",
                "X-RateLimit-Limit": limit.toString(),
                "X-RateLimit-Remaining": remaining.toString(),
                "X-RateLimit-Reset": reset.toString(),
              },
            }
          )
        );
      }

      const response = NextResponse.next();
      response.headers.set("X-RateLimit-Limit", limit.toString());
      response.headers.set("X-RateLimit-Remaining", remaining.toString());
      response.headers.set("X-RateLimit-Reset", reset.toString());
      return applyNoStore(response);
    } catch (err) {
      console.error("Rate limiting failed, allowing request:", err);
      return applyNoStore(NextResponse.next());
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    // Apply middleware to all API routes
    "/api/:path*",
  ],
};
