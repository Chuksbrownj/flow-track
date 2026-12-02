import { NextRequest, NextResponse } from "next/server";
import { handlers } from "@/auth";
import { clientIp, rateLimit } from "@/lib/rate-limit";

const CREDENTIALS_API_IP_LIMIT = 30;
const CREDENTIALS_API_WINDOW_MS = 15 * 60 * 1000;

export const { GET } = handlers;

export async function POST(req: NextRequest) {
  if (req.nextUrl.pathname.endsWith("/callback/credentials")) {
    const ip = await clientIp();
    const limit = await rateLimit(
      `login:api:ip:${ip}`,
      CREDENTIALS_API_IP_LIMIT,
      CREDENTIALS_API_WINDOW_MS
    );
    if (!limit.ok) {
      return NextResponse.json(
        { error: "Too many sign-in attempts. Try again later." },
        {
          status: 429,
          headers: limit.retryAfterSeconds
            ? { "Retry-After": String(limit.retryAfterSeconds) }
            : undefined,
        }
      );
    }
  }

  return handlers.POST(req);
}
