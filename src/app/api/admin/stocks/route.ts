import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { withTransaction } from "@/lib/db";
import { invalidateMarketCache } from "@/lib/market-engine";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!(await isAdminAuthenticated(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const ticker = String(body.ticker ?? "").trim().toUpperCase();
    const name = String(body.name ?? "").trim();
    const sector = String(body.sector ?? "").trim();
    const initialPrice = Number(body.initial_price);
    const volatilityPct = Number(body.volatility_pct ?? 1.5);
    const allowShort = body.allow_short !== undefined ? Boolean(body.allow_short) : true;

    if (!ticker || !name || !sector || !Number.isFinite(initialPrice) || initialPrice <= 0) {
      return NextResponse.json(
        { error: "Ticker, Name, Sector, and positive Initial Price are required." },
        { status: 400 }
      );
    }

    if (!Number.isFinite(volatilityPct) || volatilityPct < 0 || volatilityPct > 25) {
      return NextResponse.json(
        { error: "Volatility % must be between 0 and 25." },
        { status: 400 }
      );
    }

    const stockId = await withTransaction(async (client) => {
      const existing = await client.query("SELECT id FROM stocks WHERE ticker = $1", [ticker]);
      if (existing.rows.length > 0) {
        throw new Error("DUPLICATE_TICKER");
      }

      const res = await client.query<{ id: string }>(
        `INSERT INTO stocks (ticker, name, sector, initial_price, previous_close, current_price, volatility_pct, allow_short)
         VALUES ($1, $2, $3, $4, $4, $4, $5, $6)
         RETURNING id`,
        [ticker, name, sector, initialPrice, volatilityPct, allowShort]
      );
      const id = res.rows[0].id;

      await client.query(
        "INSERT INTO price_history (stock_id, price, recorded_at) VALUES ($1, $2, NOW())",
        [id, initialPrice]
      );
      return id;
    });

    invalidateMarketCache();
    return NextResponse.json({ id: stockId }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message === "DUPLICATE_TICKER") {
      return NextResponse.json(
        { error: "A stock with this ticker already exists." },
        { status: 409 }
      );
    }
    console.error("Create stock error:", error);
    return NextResponse.json(
      { error: "Failed to create stock." },
      { status: 500 }
    );
  }
}
