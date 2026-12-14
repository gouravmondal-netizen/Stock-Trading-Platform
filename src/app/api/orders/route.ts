import { NextResponse } from "next/server";
import { getAuthenticatedParticipant } from "@/lib/auth";
import { withTransaction } from "@/lib/db";
import {
  calculateTradeTransition,
  TradeValidationError,
} from "@/lib/trade-math";
import type { MarketState, UserStatus } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const { user, statusReason } = await getAuthenticatedParticipant();
    if (!user) {
      return NextResponse.json(
        { error: "Unauthorized", reason: statusReason },
        { status: 401 }
      );
    }

    const body = await request.json();
    const stockId = String(body.stockId ?? "").trim();
    const action = body.action === "SELL" ? "SELL" : body.action === "BUY" ? "BUY" : null;
    const orderMode = body.orderMode === "AMOUNT" ? "AMOUNT" : "SHARES";
    const allowShortRequested = Boolean(body.allowShort);

    if (!stockId || !action) {
      return NextResponse.json(
        { error: "Valid stockId and action (BUY/SELL) are required." },
        { status: 400 }
      );
    }

    const result = await withTransaction(async (client) => {
      // 1. Check market state inside transaction
      const settingsRes = await client.query<{
        market_state: MarketState;
        buy_enabled: boolean;
        sell_enabled: boolean;
        short_selling_enabled: boolean;
      }>(
        "SELECT market_state, buy_enabled, sell_enabled, short_selling_enabled FROM system_settings WHERE id = 1 FOR SHARE"
      );
      if (settingsRes.rows.length === 0) {
        throw new TradeValidationError("Market settings unavailable.", 500);
      }
      const settings = settingsRes.rows[0];
      if (settings.market_state !== "ACTIVE") {
        const stateMsg: Record<MarketState, string> = {
          WAITING: "Market has not opened yet. Please wait for the Admin opening bell.",
          ACTIVE: "",
          PAUSED: "Market trading is currently PAUSED by the Admin.",
          ENDED: "Trading session has ENDED. All terminals are locked.",
        };
        throw new TradeValidationError(stateMsg[settings.market_state], 403);
      }

      if (action === "BUY" && !settings.buy_enabled) {
        throw new TradeValidationError(
          "Buying is currently disabled by the Admin.",
          403
        );
      }
      if (action === "SELL" && !settings.sell_enabled) {
        throw new TradeValidationError(
          "Selling is currently disabled by the Admin.",
          403
        );
      }

      const allowShort = allowShortRequested && settings.short_selling_enabled;
      if (allowShortRequested && !settings.short_selling_enabled) {
        throw new TradeValidationError(
          "Short-selling is currently disabled by the Admin.",
          403
        );
      }

      // 2. Read stock with shared lock (FOR SHARE) & check circuit breaker
      const stockRes = await client.query<{
        id: string;
        ticker: string;
        current_price: string;
        is_frozen: boolean;
      }>(
        "SELECT id, ticker, current_price, is_frozen FROM stocks WHERE id = $1 FOR SHARE",
        [stockId]
      );
      if (stockRes.rows.length === 0) {
        throw new TradeValidationError("Stock not found.", 404);
      }
      const stock = stockRes.rows[0];
      if (stock.is_frozen) {
        throw new TradeValidationError(
          `${stock.ticker} is currently halted (Circuit Breaker active).`,
          403
        );
      }
      const executionPrice = Number(stock.current_price);

      // Determine integer share quantity
      let quantity = 0;
      if (orderMode === "AMOUNT") {
        const amount = Number(body.amount);
        if (!Number.isFinite(amount) || amount <= 0) {
          throw new TradeValidationError("Enter a valid positive rupee amount.");
        }
        quantity = Math.floor(amount / executionPrice);
        if (quantity < 1) {
          throw new TradeValidationError(
            `Amount ₹${amount.toFixed(2)} is less than 1 share price (₹${executionPrice.toFixed(2)}).`
          );
        }
      } else {
        quantity = Number(body.quantity);
        if (!Number.isInteger(quantity) || quantity <= 0) {
          throw new TradeValidationError("Quantity must be a positive whole number.");
        }
      }

      // 3. Lock participant row (FOR UPDATE) to prevent concurrent negative cash race conditions
      const userRes = await client.query<{
        id: string;
        status: UserStatus;
        cash_balance: string;
      }>(
        "SELECT id, status, cash_balance FROM users WHERE id = $1 FOR UPDATE",
        [user.id]
      );
      if (userRes.rows.length === 0) {
        throw new TradeValidationError("User account not found.", 404);
      }
      const lockedUser = userRes.rows[0];
      if (lockedUser.status !== "APPROVED") {
        throw new TradeValidationError(
          "Your account is not authorized to trade.",
          403
        );
      }
      const cashBalance = Number(lockedUser.cash_balance);

      // 4. Lock all user holdings (FOR UPDATE) so short margin & position quantities are exact
      const holdingsRes = await client.query<{
        id: string;
        stock_id: string;
        quantity: number;
        avg_price: string;
        current_price: string;
      }>(
        `SELECT h.id, h.stock_id, h.quantity, h.avg_price, s.current_price
         FROM holdings h
         JOIN stocks s ON s.id = h.stock_id
         WHERE h.user_id = $1
         FOR UPDATE OF h`,
        [user.id]
      );

      let currentHolding: { quantity: number; avg_price: number } | null = null;
      let otherShortLiability = 0;

      for (const h of holdingsRes.rows) {
        const qty = Number(h.quantity);
        if (h.stock_id === stock.id) {
          currentHolding = { quantity: qty, avg_price: Number(h.avg_price) };
        } else if (qty < 0) {
          otherShortLiability += Math.abs(qty) * Number(h.current_price);
        }
      }

      const transition = calculateTradeTransition({
        action,
        quantity,
        executionPrice,
        cashBalance,
        otherShortLiability,
        currentHolding,
        allowShort,
      });

      // 5. Persist cash, holding, and immutable order record
      await client.query(
        "UPDATE users SET cash_balance = $1, updated_at = NOW() WHERE id = $2",
        [transition.newCashBalance, user.id]
      );

      if (transition.newQuantity === 0) {
        await client.query(
          "DELETE FROM holdings WHERE user_id = $1 AND stock_id = $2",
          [user.id, stock.id]
        );
      } else {
        await client.query(
          `INSERT INTO holdings (user_id, stock_id, quantity, avg_price, updated_at)
           VALUES ($1, $2, $3, $4, NOW())
           ON CONFLICT (user_id, stock_id)
           DO UPDATE SET quantity = EXCLUDED.quantity, avg_price = EXCLUDED.avg_price, updated_at = NOW()`,
          [user.id, stock.id, transition.newQuantity, transition.newAvgPrice]
        );
      }

      const orderRes = await client.query<{ id: string; created_at: Date }>(
        `INSERT INTO orders (user_id, stock_id, ticker, side, quantity, price, total_value, realized_pnl)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id, created_at`,
        [
          user.id,
          stock.id,
          stock.ticker,
          transition.executedSide,
          quantity,
          executionPrice,
          transition.orderValue,
          transition.realizedPnl,
        ]
      );

      return {
        order: {
          id: orderRes.rows[0].id,
          stock_id: stock.id,
          ticker: stock.ticker,
          side: transition.executedSide,
          quantity,
          price: executionPrice,
          total_value: transition.orderValue,
          realized_pnl: transition.realizedPnl,
          created_at: orderRes.rows[0].created_at.toISOString(),
        },
        new_cash_balance: transition.newCashBalance,
      };
    });

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof TradeValidationError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode }
      );
    }
    console.error("Order execution error:", error);
    return NextResponse.json(
      { error: "Order execution failed. Please try again." },
      { status: 500 }
    );
  }
}
