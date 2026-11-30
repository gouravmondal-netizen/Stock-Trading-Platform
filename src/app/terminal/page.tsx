import { redirect } from "next/navigation";
import { getAuthenticatedParticipant } from "@/lib/auth";
import { getPool } from "@/lib/db";
import {
  getNewsFlashes,
  getStocks,
  getSystemSettings,
} from "@/lib/market-engine";
import TerminalClient from "@/components/TerminalClient";
import type { OrderRecord, OrderSide } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function TerminalPage() {
  const { user } = await getAuthenticatedParticipant();
  if (!user) {
    redirect("/login");
  }

  const pool = getPool();
  const [settings, stocks, news, holdingsRes, ordersRes] = await Promise.all([
    getSystemSettings(),
    getStocks(),
    getNewsFlashes(25),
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
  ]);

  const initialHoldings = holdingsRes.rows.map((h) => ({
    id: h.id,
    stock_id: h.stock_id,
    quantity: Number(h.quantity),
    avg_price: Number(h.avg_price),
  }));

  const initialOrders: OrderRecord[] = ordersRes.rows.map((o) => ({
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

  return (
    <TerminalClient
      initialUser={user}
      initialSettings={settings}
      initialStocks={stocks}
      initialNews={news}
      initialHoldings={initialHoldings}
      initialOrders={initialOrders}
    />
  );
}
