import { NextResponse } from "next/server";
import { timingSafeCompare } from "@/lib/auth";
import { runMarketTickIfNeeded } from "@/lib/market-engine";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET;
  const adminSecret = process.env.ADMIN_SECRET_KEY;

  if (cronSecret || adminSecret) {
    const bearer = authHeader?.startsWith("Bearer ")
      ? authHeader.slice(7).trim()
      : "";
    const validCron = Boolean(cronSecret && bearer && timingSafeCompare(bearer, cronSecret));
    const validAdmin = Boolean(adminSecret && bearer && timingSafeCompare(bearer, adminSecret));
    if (!validCron && !validAdmin && process.env.NODE_ENV === "production") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  }

  const ticked = await runMarketTickIfNeeded(false);
  return NextResponse.json({ ok: true, ticked });
}
