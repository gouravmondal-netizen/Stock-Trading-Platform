import { getPool } from "./db";
import { getStocks } from "./market-engine";
import { buildPortfolioView, round2 } from "./trade-math";
import type {
  AdminTeamDetails,
  AdminTeamRow,
  AdminTeamStockActivity,
  OrderRecord,
  OrderSide,
  PriceShockRecord,
  UserStatus,
} from "./types";

export async function getAdminTeamsWithStandings(): Promise<AdminTeamRow[]> {
  const pool = getPool();

  const res = await pool.query<{
    id: string;
    team_name: string;
    participant_names: string;
    college: string;
    username: string;
    status: UserStatus;
    cash_balance: string;
    starting_capital: string;
    portfolio_value: string;
    trade_count: string;
    traded_volume: string;
    created_at: Date;
  }>(`
    SELECT
      u.id,
      u.team_name,
      u.participant_names,
      u.college,
      u.username,
      u.status,
      u.cash_balance,
      u.starting_capital,
      COALESCE(SUM(h.quantity * s.current_price), 0) AS portfolio_value,
      COALESCE(oc.trade_count, 0) AS trade_count,
      COALESCE(oc.traded_volume, 0) AS traded_volume,
      u.created_at
    FROM users u
    LEFT JOIN holdings h ON h.user_id = u.id AND h.quantity <> 0
    LEFT JOIN stocks s ON s.id = h.stock_id
    LEFT JOIN (
      SELECT user_id, COUNT(*) AS trade_count, COALESCE(SUM(total_value), 0) AS traded_volume
      FROM orders
      GROUP BY user_id
    ) oc ON oc.user_id = u.id
    GROUP BY u.id, oc.trade_count, oc.traded_volume
    ORDER BY (u.cash_balance + COALESCE(SUM(h.quantity * s.current_price), 0)) DESC, u.created_at ASC
  `);

  return res.rows.map((r) => {
    const cash = round2(Number(r.cash_balance));
    const starting = round2(Number(r.starting_capital));
    const portfolio = round2(Number(r.portfolio_value));
    const netWorth = round2(cash + portfolio);
    const returnPct =
      starting > 0 ? round2(((netWorth - starting) / starting) * 100) : 0;

    return {
      id: r.id,
      team_name: r.team_name,
      participant_names: r.participant_names,
      college: r.college,
      username: r.username,
      status: r.status,
      cash_balance: cash,
      starting_capital: starting,
      portfolio_value: portfolio,
      total_net_worth: netWorth,
      return_pct: returnPct,
      trade_count: Number(r.trade_count),
      traded_volume: round2(Number(r.traded_volume)),
      created_at: r.created_at.toISOString(),
    };
  });
}

export async function getAdminTeamTradeDetails(
  userId: string
): Promise<AdminTeamDetails | null> {
  const pool = getPool();

  const [userRes, holdingsRes, ordersRes, stocks] = await Promise.all([
    pool.query<{
      id: string;
      team_name: string;
      participant_names: string;
      college: string;
      username: string;
      status: UserStatus;
      cash_balance: string;
      starting_capital: string;
      created_at: Date;
    }>(
      `SELECT id, team_name, participant_names, college, username, status, cash_balance, starting_capital, created_at
       FROM users
       WHERE id = $1`,
      [userId]
    ),
    pool.query<{
      id: string;
      stock_id: string;
      quantity: number;
      avg_price: string;
    }>(
      "SELECT id, stock_id, quantity, avg_price FROM holdings WHERE user_id = $1 AND quantity <> 0",
      [userId]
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
       ORDER BY created_at DESC`,
      [userId]
    ),
    getStocks(),
  ]);

  if (userRes.rows.length === 0) {
    return null;
  }

  const u = userRes.rows[0];
  const cash = round2(Number(u.cash_balance));
  const starting = round2(Number(u.starting_capital));

  const rawHoldings = holdingsRes.rows.map((h) => ({
    id: h.id,
    stock_id: h.stock_id,
    quantity: Number(h.quantity),
    avg_price: Number(h.avg_price),
  }));

  const { holdings, summary } = buildPortfolioView(cash, starting, rawHoldings, stocks);

  const orders: OrderRecord[] = ordersRes.rows.map((o) => ({
    id: o.id,
    stock_id: o.stock_id,
    ticker: o.ticker,
    side: o.side,
    quantity: Number(o.quantity),
    price: Number(o.price),
    total_value: round2(Number(o.total_value)),
    realized_pnl: round2(Number(o.realized_pnl)),
    created_at: o.created_at.toISOString(),
  }));

  const stats = {
    total_trades: orders.length,
    total_traded_volume: 0,
    total_shares_traded: 0,
    buy_count: 0,
    sell_count: 0,
    short_count: 0,
    cover_count: 0,
    buy_volume: 0,
    sell_volume: 0,
    short_volume: 0,
    cover_volume: 0,
    realized_pnl: 0,
    unrealized_pnl: summary.unrealized_pnl,
  };

  const holdingByTicker = new Map(holdings.map((h) => [h.ticker, h]));
  const tickerStats = new Map<string, AdminTeamStockActivity>();

  for (const o of orders) {
    stats.total_traded_volume += o.total_value;
    stats.total_shares_traded += o.quantity;
    stats.realized_pnl += o.realized_pnl;

    if (o.side === "BUY") {
      stats.buy_count++;
      stats.buy_volume += o.total_value;
    } else if (o.side === "SELL") {
      stats.sell_count++;
      stats.sell_volume += o.total_value;
    } else if (o.side === "SHORT") {
      stats.short_count++;
      stats.short_volume += o.total_value;
    } else if (o.side === "COVER") {
      stats.cover_count++;
      stats.cover_volume += o.total_value;
    }

    const existing = tickerStats.get(o.ticker) ?? {
      ticker: o.ticker,
      trades_count: 0,
      shares_traded: 0,
      traded_volume: 0,
      current_qty: holdingByTicker.get(o.ticker)?.quantity ?? 0,
      realized_pnl: 0,
      unrealized_pnl: holdingByTicker.get(o.ticker)?.unrealized_pnl ?? 0,
    };
    existing.trades_count += 1;
    existing.shares_traded += o.quantity;
    existing.traded_volume = round2(existing.traded_volume + o.total_value);
    existing.realized_pnl = round2(existing.realized_pnl + o.realized_pnl);
    tickerStats.set(o.ticker, existing);
  }

  for (const h of holdings) {
    if (!tickerStats.has(h.ticker)) {
      tickerStats.set(h.ticker, {
        ticker: h.ticker,
        trades_count: 0,
        shares_traded: 0,
        traded_volume: 0,
        current_qty: h.quantity,
        realized_pnl: 0,
        unrealized_pnl: h.unrealized_pnl,
      });
    }
  }

  stats.total_traded_volume = round2(stats.total_traded_volume);
  stats.buy_volume = round2(stats.buy_volume);
  stats.sell_volume = round2(stats.sell_volume);
  stats.short_volume = round2(stats.short_volume);
  stats.cover_volume = round2(stats.cover_volume);
  stats.realized_pnl = round2(stats.realized_pnl);

  const stockBreakdown = Array.from(tickerStats.values()).sort(
    (a, b) => b.traded_volume - a.traded_volume
  );

  return {
    team: {
      id: u.id,
      team_name: u.team_name,
      participant_names: u.participant_names,
      college: u.college,
      username: u.username,
      status: u.status,
      cash_balance: cash,
      starting_capital: starting,
      portfolio_value: summary.current_portfolio_value,
      total_net_worth: summary.total_net_worth,
      return_pct: summary.overall_return_pct,
      trade_count: orders.length,
      traded_volume: stats.total_traded_volume,
      created_at: u.created_at.toISOString(),
    },
    stats,
    stockBreakdown,
    holdings,
    orders,
  };
}

export async function getActiveAndRecentShocks(): Promise<PriceShockRecord[]> {
  const pool = getPool();
  const res = await pool.query<{
    id: string;
    news_id: string | null;
    stock_id: string;
    ticker: string;
    target_pct: string;
    applied_pct: string;
    duration_ms: number;
    started_at: Date;
    completed: boolean;
  }>(`
    SELECT ps.id, ps.news_id, ps.stock_id, s.ticker, ps.target_pct, ps.applied_pct, ps.duration_ms, ps.started_at, ps.completed
    FROM price_shocks ps
    JOIN stocks s ON s.id = ps.stock_id
    ORDER BY ps.started_at DESC
    LIMIT 30
  `);

  return res.rows.map((r) => ({
    id: r.id,
    news_id: r.news_id,
    stock_id: r.stock_id,
    ticker: r.ticker,
    target_pct: Number(r.target_pct),
    applied_pct: Number(r.applied_pct),
    duration_ms: Number(r.duration_ms),
    started_at: r.started_at.toISOString(),
    completed: r.completed,
  }));
}
