import { describe, expect, it } from "vitest";
import {
  buildPortfolioView,
  calculateTradeTransition,
  TradeValidationError,
} from "../trade-math";
import { verifyAdminCredentials } from "../auth";
import type { Stock } from "../types";

describe("calculateTradeTransition", () => {
  it("computes weighted average buy price and deducts exact cash", () => {
    const first = calculateTradeTransition({
      action: "BUY",
      quantity: 10,
      executionPrice: 100,
      cashBalance: 10_000,
      otherShortLiability: 0,
      currentHolding: null,
      allowShort: false,
    });
    expect(first.executedSide).toBe("BUY");
    expect(first.newCashBalance).toBe(9_000);
    expect(first.newQuantity).toBe(10);
    expect(first.newAvgPrice).toBe(100);

    const second = calculateTradeTransition({
      action: "BUY",
      quantity: 10,
      executionPrice: 200,
      cashBalance: first.newCashBalance,
      otherShortLiability: 0,
      currentHolding: { quantity: first.newQuantity, avg_price: first.newAvgPrice },
      allowShort: false,
    });
    expect(second.newCashBalance).toBe(7_000);
    expect(second.newQuantity).toBe(20);
    expect(second.newAvgPrice).toBe(150);
  });

  it("rejects BUY when cash balance is insufficient (never negative cash)", () => {
    expect(() =>
      calculateTradeTransition({
        action: "BUY",
        quantity: 11,
        executionPrice: 100,
        cashBalance: 1_000,
        otherShortLiability: 0,
        currentHolding: null,
        allowShort: false,
      })
    ).toThrow(TradeValidationError);
  });

  it("rejects SELL beyond held shares when short-selling is disabled", () => {
    expect(() =>
      calculateTradeTransition({
        action: "SELL",
        quantity: 5,
        executionPrice: 100,
        cashBalance: 1_000,
        otherShortLiability: 0,
        currentHolding: { quantity: 3, avg_price: 90 },
        allowShort: false,
      })
    ).toThrow(TradeValidationError);
  });

  it("handles short-selling, margin lock, and profitable short covering", () => {
    const shorted = calculateTradeTransition({
      action: "SELL",
      quantity: 10,
      executionPrice: 100,
      cashBalance: 10_000,
      otherShortLiability: 0,
      currentHolding: null,
      allowShort: true,
    });
    expect(shorted.executedSide).toBe("SHORT");
    expect(shorted.newCashBalance).toBe(11_000);
    expect(shorted.newQuantity).toBe(-10);
    expect(shorted.newAvgPrice).toBe(100);

    // Locked short margin is 2 * 1000 = 2000; free margin = 11000 - 2000 = 9000.
    // Trying to buy 95 shares of another stock @ 100 (9500 > 9000) must fail!
    expect(() =>
      calculateTradeTransition({
        action: "BUY",
        quantity: 95,
        executionPrice: 100,
        cashBalance: shorted.newCashBalance,
        otherShortLiability: 10 * 100,
        currentHolding: null,
        allowShort: true,
      })
    ).toThrow(TradeValidationError);

    // Cover short when price drops to 80
    const covered = calculateTradeTransition({
      action: "BUY",
      quantity: 10,
      executionPrice: 80,
      cashBalance: shorted.newCashBalance,
      otherShortLiability: 0,
      currentHolding: { quantity: -10, avg_price: 100 },
      allowShort: true,
    });
    expect(covered.executedSide).toBe("COVER");
    expect(covered.newQuantity).toBe(0);
    expect(covered.realizedPnl).toBe(200);
    expect(covered.newCashBalance).toBe(10_200);
  });
});

describe("buildPortfolioView", () => {
  it("computes private net worth and unrealized P&L accurately across long & short positions", () => {
    const stocks: Stock[] = [
      {
        id: "s1",
        ticker: "APEXAI",
        name: "Apex Neural",
        sector: "Technology",
        initial_price: 100,
        previous_close: 100,
        current_price: 120,
        volatility_pct: 1.5,
        is_frozen: false,
        allow_short: true,
        updated_at: new Date().toISOString(),
      },
      {
        id: "s2",
        ticker: "INDFIN",
        name: "Indus FinCorp",
        sector: "Banking",
        initial_price: 200,
        previous_close: 200,
        current_price: 180,
        volatility_pct: 1.4,
        is_frozen: false,
        allow_short: true,
        updated_at: new Date().toISOString(),
      },
    ];

    const { holdings, summary } = buildPortfolioView(
      9_500,
      10_000,
      [
        { id: "h1", stock_id: "s1", quantity: 10, avg_price: 100 }, // +200 unrealized
        { id: "h2", stock_id: "s2", quantity: -5, avg_price: 200 }, // +100 unrealized
      ],
      stocks
    );

    expect(holdings).toHaveLength(2);
    // Cash 9500 + Long 1200 - Short 900 = 9800
    expect(summary.total_net_worth).toBe(9_800);
    expect(summary.unrealized_pnl).toBe(300);
    expect(summary.locked_short_margin).toBe(1_800);
    expect(summary.available_margin).toBe(7_700);
  });
});

describe("verifyAdminCredentials", () => {
  it("validates primary and secondary admin env credentials using constant-time comparison", () => {
    process.env.ADMIN_USERNAME = "master_owner";
    process.env.ADMIN_PASSWORD = "super_strong_password";
    process.env.ADMIN_SECRET_KEY = "owner_secret_key_xyz";
    process.env.ADMIN_2_USERNAME = "co_admin";
    process.env.ADMIN_2_PASSWORD = "second_strong_password";
    process.env.ADMIN_2_SECRET_KEY = "second_secret_key_abc";

    expect(
      verifyAdminCredentials("master_owner", "super_strong_password", "owner_secret_key_xyz")
    ).toBe(true);
    expect(
      verifyAdminCredentials("co_admin", "second_strong_password", "second_secret_key_abc")
    ).toBe(true);
    // Reject mixed credentials across primary and secondary accounts
    expect(
      verifyAdminCredentials("co_admin", "super_strong_password", "second_secret_key_abc")
    ).toBe(false);
    expect(
      verifyAdminCredentials("master_owner", "wrong", "owner_secret_key_xyz")
    ).toBe(false);
    expect(
      verifyAdminCredentials("master_owner", "super_strong_password", "wrong_key")
    ).toBe(false);
  });
});
