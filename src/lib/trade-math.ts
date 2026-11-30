import type { HoldingWithStock, OrderSide, PortfolioSummary, Stock } from "./types";

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export class TradeValidationError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = "TradeValidationError";
    this.statusCode = statusCode;
  }
}

export interface TradeTransitionInput {
  action: "BUY" | "SELL";
  quantity: number;
  executionPrice: number;
  cashBalance: number;
  otherShortLiability: number;
  currentHolding: { quantity: number; avg_price: number } | null;
  allowShort: boolean;
}

export interface TradeTransitionResult {
  executedSide: OrderSide;
  newCashBalance: number;
  newQuantity: number;
  newAvgPrice: number;
  orderValue: number;
  realizedPnl: number;
}

export function calculateTradeTransition(
  input: TradeTransitionInput
): TradeTransitionResult {
  const {
    action,
    quantity,
    executionPrice,
    cashBalance,
    otherShortLiability,
    currentHolding,
    allowShort,
  } = input;

  if (!Number.isInteger(quantity) || quantity <= 0) {
    throw new TradeValidationError("Order quantity must be a positive integer.");
  }
  if (!Number.isFinite(executionPrice) || executionPrice <= 0) {
    throw new TradeValidationError("Invalid stock execution price.");
  }

  const oldQty = currentHolding ? currentHolding.quantity : 0;
  const oldAvg = currentHolding ? currentHolding.avg_price : 0;
  const orderValue = round2(quantity * executionPrice);

  const currentShortLiability =
    otherShortLiability + (oldQty < 0 ? Math.abs(oldQty) * executionPrice : 0);

  if (action === "BUY") {
    const coverQty = oldQty < 0 ? Math.min(quantity, Math.abs(oldQty)) : 0;
    const longQty = quantity - coverQty;

    if (cashBalance + 0.001 < orderValue) {
      throw new TradeValidationError("Insufficient cash balance to execute BUY order.");
    }

    if (longQty > 0) {
      const remainingShortQty = oldQty < 0 ? Math.max(0, Math.abs(oldQty) - coverQty) : 0;
      const remainingShortLiability =
        otherShortLiability + remainingShortQty * executionPrice;
      const cashAfterCover = cashBalance - coverQty * executionPrice;
      const freeMarginAfterCover = cashAfterCover - 2 * remainingShortLiability;

      if (freeMarginAfterCover + 0.001 < longQty * executionPrice) {
        throw new TradeValidationError(
          "Insufficient available margin (funds are reserved as collateral for open short positions)."
        );
      }
    }

    const newCashBalance = round2(cashBalance - orderValue);
    const newQuantity = oldQty + quantity;
    const realizedPnl =
      coverQty > 0 ? round2((oldAvg - executionPrice) * coverQty) : 0;

    let newAvgPrice = 0;
    if (newQuantity === 0) {
      newAvgPrice = 0;
    } else if (oldQty >= 0) {
      newAvgPrice = round2((oldQty * oldAvg + orderValue) / newQuantity);
    } else if (newQuantity < 0) {
      newAvgPrice = round2(oldAvg);
    } else {
      newAvgPrice = round2(executionPrice);
    }

    const executedSide: OrderSide =
      coverQty > 0 && longQty === 0 ? "COVER" : "BUY";

    return {
      executedSide,
      newCashBalance,
      newQuantity,
      newAvgPrice,
      orderValue,
      realizedPnl,
    };
  }

  // SELL / SHORT
  const closeLongQty = oldQty > 0 ? Math.min(quantity, oldQty) : 0;
  const shortQty = quantity - closeLongQty;

  if (shortQty > 0 && !allowShort) {
    throw new TradeValidationError(
      oldQty > 0
        ? `Insufficient shares held. You own ${oldQty} shares; enable Short-Sell to sell more.`
        : "Insufficient shares held. Enable Short-Sell to open a short position."
    );
  }

  if (shortQty > 0) {
    const freeMargin = cashBalance - 2 * currentShortLiability;
    const availableAfterClose = freeMargin + closeLongQty * executionPrice;
    if (availableAfterClose + 0.001 < shortQty * executionPrice) {
      throw new TradeValidationError(
        "Insufficient margin collateral to open/increase short position."
      );
    }
  }

  const newCashBalance = round2(cashBalance + orderValue);
  const newQuantity = oldQty - quantity;
  const realizedPnl =
    closeLongQty > 0 ? round2((executionPrice - oldAvg) * closeLongQty) : 0;

  let newAvgPrice = 0;
  if (newQuantity === 0) {
    newAvgPrice = 0;
  } else if (oldQty > 0 && newQuantity > 0) {
    newAvgPrice = round2(oldAvg);
  } else if (oldQty > 0 && newQuantity < 0) {
    newAvgPrice = round2(executionPrice);
  } else {
    newAvgPrice = round2(
      (Math.abs(oldQty) * oldAvg + shortQty * executionPrice) / Math.abs(newQuantity)
    );
  }

  const executedSide: OrderSide =
    shortQty > 0 && closeLongQty === 0 ? "SHORT" : "SELL";

  return {
    executedSide,
    newCashBalance,
    newQuantity,
    newAvgPrice,
    orderValue,
    realizedPnl,
  };
}

export function buildPortfolioView(
  cashBalance: number,
  startingCapital: number,
  rawHoldings: Array<{
    id: string;
    stock_id: string;
    quantity: number;
    avg_price: number;
  }>,
  stocks: Stock[]
): { holdings: HoldingWithStock[]; summary: PortfolioSummary } {
  const stockMap = new Map(stocks.map((s) => [s.id, s]));

  let netMarketValue = 0;
  let grossInvestedValue = 0;
  let totalUnrealizedPnl = 0;
  let shortLiability = 0;

  const holdings: HoldingWithStock[] = [];

  for (const h of rawHoldings) {
    if (h.quantity === 0) continue;
    const stock = stockMap.get(h.stock_id);
    if (!stock) continue;

    const currentPrice = Number(stock.current_price);
    const avgPrice = Number(h.avg_price);
    const qty = Number(h.quantity);

    const marketValue = round2(qty * currentPrice);
    const investedValue = round2(Math.abs(qty) * avgPrice);
    const unrealizedPnl = round2(qty * (currentPrice - avgPrice));
    const unrealizedPnlPct =
      investedValue > 0 ? round2((unrealizedPnl / investedValue) * 100) : 0;

    netMarketValue += marketValue;
    grossInvestedValue += investedValue;
    totalUnrealizedPnl += unrealizedPnl;
    if (qty < 0) {
      shortLiability += Math.abs(qty) * currentPrice;
    }

    holdings.push({
      id: h.id,
      stock_id: h.stock_id,
      ticker: stock.ticker,
      name: stock.name,
      sector: stock.sector,
      quantity: qty,
      avg_price: avgPrice,
      current_price: currentPrice,
      is_frozen: stock.is_frozen,
      market_value: marketValue,
      invested_value: investedValue,
      unrealized_pnl: unrealizedPnl,
      unrealized_pnl_pct: unrealizedPnlPct,
    });
  }

  const lockedShortMargin = round2(shortLiability * 2);
  const availableMargin = round2(Math.max(0, cashBalance - lockedShortMargin));
  const totalNetWorth = round2(cashBalance + netMarketValue);
  const unrealizedPnlPct =
    grossInvestedValue > 0
      ? round2((totalUnrealizedPnl / grossInvestedValue) * 100)
      : 0;
  const overallReturnPnl = round2(totalNetWorth - startingCapital);
  const overallReturnPct =
    startingCapital > 0 ? round2((overallReturnPnl / startingCapital) * 100) : 0;

  return {
    holdings,
    summary: {
      cash_balance: round2(cashBalance),
      locked_short_margin: lockedShortMargin,
      available_margin: availableMargin,
      invested_value: round2(grossInvestedValue),
      current_portfolio_value: round2(netMarketValue),
      total_net_worth: totalNetWorth,
      unrealized_pnl: round2(totalUnrealizedPnl),
      unrealized_pnl_pct: unrealizedPnlPct,
      overall_return_pnl: overallReturnPnl,
      overall_return_pct: overallReturnPct,
    },
  };
}
