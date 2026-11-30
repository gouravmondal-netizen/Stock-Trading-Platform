import { getPool } from "./db";
import { round2 } from "./trade-math";
import type { AdminTeamRow, PriceShockRecord, UserStatus } from "./types";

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
      u.created_at
    FROM users u
    LEFT JOIN holdings h ON h.user_id = u.id AND h.quantity <> 0
    LEFT JOIN stocks s ON s.id = h.stock_id
    LEFT JOIN (
      SELECT user_id, COUNT(*) AS trade_count
      FROM orders
      GROUP BY user_id
    ) oc ON oc.user_id = u.id
    GROUP BY u.id, oc.trade_count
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
      created_at: r.created_at.toISOString(),
    };
  });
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
