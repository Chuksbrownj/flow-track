import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockPost, mockRateLimit, mockClientIp } = vi.hoisted(() => ({
  mockPost: vi.fn(),
  mockRateLimit: vi.fn(),
  mockClientIp: vi.fn(),
}));

vi.mock("@/auth", () => ({
  handlers: {
    GET: vi.fn(),
    POST: mockPost,
  },
}));

vi.mock("@/lib/rate-limit", () => ({
  rateLimit: mockRateLimit,
  clientIp: mockClientIp,
}));

import { POST } from "./route";

describe("NextAuth credentials route rate limiting", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockClientIp.mockResolvedValue("203.0.113.5");
    mockPost.mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }));
  });

  it("forwards /callback/credentials when within rate limit", async () => {
    mockRateLimit.mockResolvedValue({ ok: true });
    const req = new NextRequest("https://thrillflowtrack.com/api/auth/callback/credentials", {
      method: "POST",
    });

    const res = await POST(req);

    expect(res.status).toBe(200);
    expect(mockRateLimit).toHaveBeenCalledWith("login:api:ip:203.0.113.5", 30, 15 * 60 * 1000);
    expect(mockPost).toHaveBeenCalledTimes(1);
  });

  it("blocks /callback/credentials with 429 when rate-limited", async () => {
    mockRateLimit.mockResolvedValue({ ok: false, retryAfterSeconds: 120 });
    const req = new NextRequest("https://thrillflowtrack.com/api/auth/callback/credentials", {
      method: "POST",
    });

    const res = await POST(req);

    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("120");
    expect(mockPost).not.toHaveBeenCalled();
  });

  it("does not rate-limit non-credentials auth routes such as signout", async () => {
    const req = new NextRequest("https://thrillflowtrack.com/api/auth/signout", {
      method: "POST",
    });

    const res = await POST(req);

    expect(res.status).toBe(200);
    expect(mockRateLimit).not.toHaveBeenCalled();
    expect(mockPost).toHaveBeenCalledTimes(1);
  });
});
