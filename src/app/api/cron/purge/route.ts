import { NextResponse } from "next/server";
import { purgeDeletedTrainees } from "@/lib/actions/trainees";
import { purgeExpiredRateLimits } from "@/lib/rate-limit";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = request.headers.get("authorization");
  if (!secret || auth !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const [purged, purgedRateLimits] = await Promise.all([
      purgeDeletedTrainees(),
      purgeExpiredRateLimits(),
    ]);
    return NextResponse.json({ ok: true, purged, purgedRateLimits });
  } catch (error) {
    console.error("Cron purge failed:", error);
    return NextResponse.json({ ok: false, error: "Purge failed." }, { status: 500 });
  }
}
