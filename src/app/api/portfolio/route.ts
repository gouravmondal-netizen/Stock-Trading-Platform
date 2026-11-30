import { NextResponse } from "next/server";
import { getAuthenticatedParticipant } from "@/lib/auth";
import { getPool } from "@/lib/db";
import { getStocks } from "@/lib/market-engine";
import { buildPortfolioView } from "@/lib/trade-math";
import type { OrderRecord, OrderSide } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { user, statusReason } = await getAuthenticatedParticipant();
    if (!user) {
      return NextResponse.json(
        { error: "Unauthorized", reason: statusReason },
        { status: 401 }
      );
    }

    const pool = getPool();
    const [holdingsRes, ordersRes, stocks] = await Promise.all([
      pool.query<{
        id: string;
        stock_id: string;
        quantity: number;
        avg_price: string;
      }>(
        "SELECT id, stock_id, quantity, avg_price FROM holdings WHERE user_id = $1 AND quantity <> 0",
        [user.id]
      ),
      pool.query<{
        id: string;
        stock_id: string;
        ticker: string;
        side: OrderSide;
        quantity: number;
        price: string;
        total_value: string;
        realized_pnl: string;
        created_at: Date;
      }>(
        `SELECT id, stock_id, ticker, side, quantity, price, total_value, realized_pnl, created_at
         FROM orders
         WHERE user_id = $1
         ORDER BY created_at DESC
         LIMIT 100`,
        [user.id]
      ),
      getStocks(),
    ]);

    const rawHoldings = holdingsRes.rows.map((h) => ({
      id: h.id,
      stock_id: h.stock_id,
      quantity: Number(h.quantity),
      avg_price: Number(h.avg_price),
    }));

    const { holdings, summary } = buildPortfolioView(
      user.cash_balance,
      user.starting_capital,
      rawHoldings,
      stocks
    );

    const orders: OrderRecord[] = ordersRes.rows.map((o) => ({
      id: o.id,
      stock_id: o.stock_id,
      ticker: o.ticker,
      side: o.side,
      quantity: Number(o.quantity),
      price: Number(o.price),
      total_value: Number(o.total_value),
      realized_pnl: Number(o.realized_pnl),
      created_at: o.created_at.toISOString(),
    }));

    // Strict privacy: returns ONLY the logged-in participant's data
    return NextResponse.json({
      user,
      summary,
      holdings,
      orders,
    });
  } catch (error) {
    console.error("Portfolio fetch error:", error);
    return NextResponse.json(
      { error: "Unable to load portfolio." },
      { status: 500 }
    );
  }
}
