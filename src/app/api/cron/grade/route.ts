import { NextResponse } from "next/server";
import { sweepPendingLlmGrades } from "@/lib/llm-grading";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = request.headers.get("authorization");
  if (!secret || auth !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const result = await sweepPendingLlmGrades({ limit: 15, concurrency: 3 });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    console.error("Cron grading failed:", error);
    return NextResponse.json({ ok: false, error: "Grading sweep failed." }, { status: 500 });
  }
}
