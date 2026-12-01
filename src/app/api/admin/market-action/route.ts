import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { withTransaction } from "@/lib/db";
import { invalidateMarketCache, runMarketTickIfNeeded } from "@/lib/market-engine";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!(await isAdminAuthenticated(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const action = String(body.action ?? "");

    if (action === "MANUAL_TICK") {
      const ticked = await runMarketTickIfNeeded(true);
      invalidateMarketCache();
      return NextResponse.json({ ok: true, ticked });
    }

    if (action === "RESET_PRICES") {
      await withTransaction(async (client) => {
        await client.query("UPDATE price_shocks SET completed = TRUE WHERE completed = FALSE");
        await client.query(
          "UPDATE stocks SET current_price = initial_price, previous_close = initial_price, is_frozen = FALSE, updated_at = NOW()"
        );
        await client.query(
          `INSERT INTO price_history (stock_id, price, recorded_at)
           SELECT id, initial_price, NOW() FROM stocks`
        );
      });
      invalidateMarketCache();
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Unknown market action." }, { status: 400 });
  } catch (error) {
    console.error("Admin market action error:", error);
    return NextResponse.json(
      { error: "Failed to execute market action." },
      { status: 500 }
    );
  }
}
