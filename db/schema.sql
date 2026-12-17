-- Virtual Stock Trading Terminal - PostgreSQL Schema
-- Compatible with Neon PostgreSQL, Supabase PostgreSQL, Vercel Postgres, and local PostgreSQL

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Global System Settings (Single-row configuration table)
CREATE TABLE IF NOT EXISTS system_settings (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  registration_state VARCHAR(24) NOT NULL DEFAULT 'CLOSED'
    CHECK (registration_state IN ('OPEN', 'APPROVAL_REQUIRED', 'CLOSED')),
  registration_banner TEXT NOT NULL DEFAULT 'Registration window is currently closed. Please wait for the organizers to open signups.',
  registration_closes_at TIMESTAMPTZ NULL,
  default_starting_capital NUMERIC(18, 2) NOT NULL DEFAULT 1000000.00 CHECK (default_starting_capital >= 0),
  market_state VARCHAR(16) NOT NULL DEFAULT 'WAITING'
    CHECK (market_state IN ('WAITING', 'ACTIVE', 'PAUSED', 'ENDED')),
  random_walk_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  buy_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  sell_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  short_selling_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  crash_alert_id UUID NULL,
  crash_alert_message TEXT NOT NULL DEFAULT '',
  crash_alert_until TIMESTAMPTZ NULL,
  round_ends_at TIMESTAMPTZ NULL,
  round_auto_end BOOLEAN NOT NULL DEFAULT TRUE,
  terminal_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  display_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  display_chart_mode VARCHAR(16) NOT NULL DEFAULT 'AUTO_ROTATE'
    CHECK (display_chart_mode IN ('AUTO_ROTATE', 'AUTO_MOVER', 'PINNED')),
  display_pinned_ticker VARCHAR(16) NULL,
  display_rotate_seconds INTEGER NOT NULL DEFAULT 10
    CHECK (display_rotate_seconds >= 3 AND display_rotate_seconds <= 120),
  display_auto_mover_spotlight BOOLEAN NOT NULL DEFAULT TRUE,
  flash_wire_speed_seconds INTEGER NOT NULL DEFAULT 35
    CHECK (flash_wire_speed_seconds >= 5 AND flash_wire_speed_seconds <= 120),
  last_tick_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO system_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- 2. Participant Teams (Users)
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  team_name VARCHAR(120) NOT NULL,
  participant_names TEXT NOT NULL,
  college VARCHAR(200) NOT NULL,
  username VARCHAR(160) NOT NULL,
  password_hash TEXT NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('APPROVED', 'PENDING', 'SUSPENDED')),
  cash_balance NUMERIC(18, 2) NOT NULL DEFAULT 1000000.00 CHECK (cash_balance >= 0),
  starting_capital NUMERIC(18, 2) NOT NULL DEFAULT 1000000.00 CHECK (starting_capital >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_lower ON users (LOWER(username));
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_team_name_lower ON users (LOWER(team_name));
CREATE INDEX IF NOT EXISTS idx_users_status ON users (status);

-- 3. Tradable Stocks
CREATE TABLE IF NOT EXISTS stocks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticker VARCHAR(16) NOT NULL UNIQUE,
  name VARCHAR(120) NOT NULL,
  sector VARCHAR(60) NOT NULL,
  initial_price NUMERIC(14, 2) NOT NULL CHECK (initial_price > 0),
  previous_close NUMERIC(14, 2) NOT NULL CHECK (previous_close > 0),
  current_price NUMERIC(14, 2) NOT NULL CHECK (current_price > 0),
  volatility_pct NUMERIC(6, 2) NOT NULL DEFAULT 1.50 CHECK (volatility_pct >= 0 AND volatility_pct <= 25),
  is_frozen BOOLEAN NOT NULL DEFAULT FALSE,
  allow_short BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Stock Price History (Time-series points for charts)
CREATE TABLE IF NOT EXISTS price_history (
  id BIGSERIAL PRIMARY KEY,
  stock_id UUID NOT NULL REFERENCES stocks(id) ON DELETE CASCADE,
  price NUMERIC(14, 2) NOT NULL CHECK (price > 0),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_price_history_stock_time ON price_history (stock_id, recorded_at DESC);

-- 5. Participant Open Positions (Holdings)
CREATE TABLE IF NOT EXISTS holdings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  stock_id UUID NOT NULL REFERENCES stocks(id) ON DELETE CASCADE,
  quantity INTEGER NOT NULL,
  avg_price NUMERIC(14, 2) NOT NULL CHECK (avg_price >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, stock_id)
);

CREATE INDEX IF NOT EXISTS idx_holdings_user ON holdings (user_id);

-- 6. Executed Orders Ledger
CREATE TABLE IF NOT EXISTS orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  stock_id UUID NOT NULL REFERENCES stocks(id) ON DELETE CASCADE,
  ticker VARCHAR(16) NOT NULL,
  side VARCHAR(10) NOT NULL CHECK (side IN ('BUY', 'SELL', 'SHORT', 'COVER')),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  price NUMERIC(14, 2) NOT NULL CHECK (price > 0),
  total_value NUMERIC(18, 2) NOT NULL,
  realized_pnl NUMERIC(18, 2) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_orders_user_time ON orders (user_id, created_at DESC);

-- 7. Market News & Flashes Feed
CREATE TABLE IF NOT EXISTS news_flashes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title VARCHAR(200) NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  sentiment VARCHAR(12) NOT NULL DEFAULT 'NEUTRAL'
    CHECK (sentiment IN ('BULLISH', 'BEARISH', 'NEUTRAL')),
  target_type VARCHAR(12) NOT NULL DEFAULT 'NONE'
    CHECK (target_type IN ('NONE', 'STOCK', 'SECTOR', 'ALL')),
  target_value TEXT,
  shock_pct NUMERIC(7, 2) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_news_flashes_time ON news_flashes (created_at DESC);

-- 8. Active / Completed Smooth Price Shocks
CREATE TABLE IF NOT EXISTS price_shocks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  news_id UUID REFERENCES news_flashes(id) ON DELETE SET NULL,
  stock_id UUID NOT NULL REFERENCES stocks(id) ON DELETE CASCADE,
  target_pct NUMERIC(8, 4) NOT NULL,
  applied_pct NUMERIC(8, 4) NOT NULL DEFAULT 0,
  base_price NUMERIC(14, 2) NOT NULL CHECK (base_price > 0),
  duration_ms INTEGER NOT NULL DEFAULT 15000 CHECK (duration_ms >= 1000),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE INDEX IF NOT EXISTS idx_price_shocks_active ON price_shocks (completed, started_at);
