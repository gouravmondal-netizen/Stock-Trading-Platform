export type RegistrationState = "OPEN" | "APPROVAL_REQUIRED" | "CLOSED";
export type MarketState = "WAITING" | "ACTIVE" | "PAUSED" | "ENDED";
export type UserStatus = "APPROVED" | "PENDING" | "SUSPENDED";
export type OrderSide = "BUY" | "SELL" | "SHORT" | "COVER";
export type NewsSentiment = "BULLISH" | "BEARISH" | "NEUTRAL";
export type ShockTargetType = "NONE" | "STOCK" | "SECTOR" | "ALL";
export type DisplayChartMode = "AUTO_ROTATE" | "AUTO_MOVER" | "PINNED";

export interface SystemSettings {
  registration_state: RegistrationState;
  registration_banner: string;
  registration_closes_at: string | null;
  default_starting_capital: number;
  market_state: MarketState;
  random_walk_enabled: boolean;
  buy_enabled: boolean;
  sell_enabled: boolean;
  short_selling_enabled: boolean;
  crash_alert_id: string | null;
  crash_alert_message: string;
  crash_alert_until: string | null;
  round_ends_at: string | null;
  round_auto_end: boolean;
  terminal_enabled: boolean;
  display_enabled: boolean;
  display_chart_mode: DisplayChartMode;
  display_pinned_ticker: string | null;
  display_rotate_seconds: number;
  display_auto_mover_spotlight: boolean;
  flash_wire_speed_seconds: number;
  last_tick_at: string;
  updated_at: string;
}

export interface Stock {
  id: string;
  ticker: string;
  name: string;
  sector: string;
  initial_price: number;
  previous_close: number;
  current_price: number;
  volatility_pct: number;
  is_frozen: boolean;
  allow_short: boolean;
  updated_at: string;
}

export interface PricePoint {
  time: number; // Unix seconds for TradingView lightweight-charts
  value: number;
}

export interface HoldingWithStock {
  id: string;
  stock_id: string;
  ticker: string;
  name: string;
  sector: string;
  quantity: number;
  avg_price: number;
  current_price: number;
  is_frozen: boolean;
  market_value: number;
  invested_value: number;
  unrealized_pnl: number;
  unrealized_pnl_pct: number;
}

export interface OrderRecord {
  id: string;
  stock_id: string;
  ticker: string;
  side: OrderSide;
  quantity: number;
  price: number;
  total_value: number;
  realized_pnl: number;
  created_at: string;
}

export interface NewsFlash {
  id: string;
  title: string;
  body: string;
  sentiment: NewsSentiment;
  target_type: ShockTargetType;
  target_value: string | null;
  shock_pct: number;
  created_at: string;
}

export interface ParticipantProfile {
  id: string;
  team_name: string;
  participant_names: string;
  college: string;
  username: string;
  status: UserStatus;
  cash_balance: number;
  starting_capital: number;
  created_at: string;
}

export interface PortfolioSummary {
  cash_balance: number;
  locked_short_margin: number;
  available_margin: number;
  invested_value: number;
  current_portfolio_value: number;
  total_net_worth: number;
  unrealized_pnl: number;
  unrealized_pnl_pct: number;
  overall_return_pnl: number;
  overall_return_pct: number;
}

export interface AdminTeamRow {
  id: string;
  team_name: string;
  participant_names: string;
  college: string;
  username: string;
  status: UserStatus;
  cash_balance: number;
  starting_capital: number;
  portfolio_value: number;
  total_net_worth: number;
  return_pct: number;
  trade_count: number;
  traded_volume: number;
  created_at: string;
}

export interface AdminTeamStockActivity {
  ticker: string;
  trades_count: number;
  shares_traded: number;
  traded_volume: number;
  current_qty: number;
  realized_pnl: number;
  unrealized_pnl: number;
}

export interface AdminTeamDetails {
  team: AdminTeamRow;
  stats: {
    total_trades: number;
    total_traded_volume: number;
    total_shares_traded: number;
    buy_count: number;
    sell_count: number;
    short_count: number;
    cover_count: number;
    buy_volume: number;
    sell_volume: number;
    short_volume: number;
    cover_volume: number;
    realized_pnl: number;
    unrealized_pnl: number;
  };
  stockBreakdown: AdminTeamStockActivity[];
  holdings: HoldingWithStock[];
  orders: OrderRecord[];
}

export interface PriceShockRecord {
  id: string;
  news_id: string | null;
  stock_id: string;
  ticker: string;
  target_pct: number;
  applied_pct: number;
  duration_ms: number;
  started_at: string;
  completed: boolean;
}
