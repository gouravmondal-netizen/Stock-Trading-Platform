import { getPool, withTransaction } from "./db";
import { round2 } from "./trade-math";
import type {
  DisplayChartMode,
  MarketState,
  NewsFlash,
  NewsSentiment,
  PricePoint,
  RegistrationState,
  ShockTargetType,
  Stock,
  SystemSettings,
} from "./types";

const TICK_INTERVAL_MS = 2000;
const SNAPSHOT_CACHE_TTL_MS = 1500;
const MARKET_TICK_LOCK_KEY = 90210;

export interface MarketSnapshot {
  settings: SystemSettings;
  stocks: Stock[];
  news: NewsFlash[];
}

export interface RegistrationStatusSnapshot {
  registration_state: RegistrationState;
  registration_banner: string;
  registration_closes_at: string | null;
  default_starting_capital: number;
}

// Per-instance single-flight & short-TTL cache to prevent SSE DB pool starvation
let cachedMarket: { data: MarketSnapshot; expiresAt: number } | null = null;
let inflightMarket: Promise<MarketSnapshot> | null = null;

let cachedReg: { data: RegistrationStatusSnapshot; expiresAt: number } | null = null;
let inflightReg: Promise<RegistrationStatusSnapshot> | null = null;

let lastLocalTickCheckMs = 0;

export function invalidateMarketCache(): void {
  cachedMarket = null;
  cachedReg = null;
  lastLocalTickCheckMs = 0;
}

interface SettingsRow {
  registration_state: RegistrationState;
  registration_banner: string;
  registration_closes_at: Date | null;
  default_starting_capital: string;
  market_state: MarketState;
  random_walk_enabled: boolean;
  buy_enabled: boolean;
  sell_enabled: boolean;
  short_selling_enabled: boolean;
  crash_alert_id: string | null;
  crash_alert_message: string;
  crash_alert_until: Date | null;
  round_ends_at: Date | null;
  round_auto_end: boolean;
  terminal_enabled: boolean;
  display_enabled: boolean;
  display_chart_mode: DisplayChartMode;
  display_pinned_ticker: string | null;
  display_rotate_seconds: number;
  display_auto_mover_spotlight: boolean;
  flash_wire_speed_seconds: number;
  last_tick_at: Date;
  updated_at: Date;
}

function mapSettings(row: SettingsRow): SystemSettings {
  return {
    registration_state: row.registration_state,
    registration_banner: row.registration_banner,
    registration_closes_at: row.registration_closes_at
      ? row.registration_closes_at.toISOString()
      : null,
    default_starting_capital: Number(row.default_starting_capital),
    market_state: row.market_state,
    random_walk_enabled: row.random_walk_enabled,
    buy_enabled: row.buy_enabled ?? true,
    sell_enabled: row.sell_enabled ?? true,
    short_selling_enabled: row.short_selling_enabled,
    crash_alert_id: row.crash_alert_id ?? null,
    crash_alert_message: row.crash_alert_message ?? "",
    crash_alert_until: row.crash_alert_until
      ? row.crash_alert_until.toISOString()
      : null,
    round_ends_at: row.round_ends_at ? row.round_ends_at.toISOString() : null,
    round_auto_end: row.round_auto_end ?? true,
    terminal_enabled: row.terminal_enabled ?? true,
    display_enabled: row.display_enabled ?? true,
    display_chart_mode: row.display_chart_mode ?? "AUTO_ROTATE",
    display_pinned_ticker: row.display_pinned_ticker ?? null,
    display_rotate_seconds: Number(row.display_rotate_seconds ?? 10),
    display_auto_mover_spotlight: row.display_auto_mover_spotlight ?? true,
    flash_wire_speed_seconds: Number(row.flash_wire_speed_seconds ?? 35),
    last_tick_at: row.last_tick_at.toISOString(),
    updated_at: row.updated_at.toISOString(),
  };
}

export async function getSystemSettings(): Promise<SystemSettings> {
  const pool = getPool();
  // Enforce registration auto-close and trading round auto-end server-side
  const updated = await pool.query<SettingsRow>(
    `UPDATE system_settings
     SET registration_state = CASE
           WHEN registration_state <> 'CLOSED'
             AND registration_closes_at IS NOT NULL
             AND registration_closes_at <= NOW()
           THEN 'CLOSED'
           ELSE registration_state
         END,
         market_state = CASE
           WHEN market_state = 'ACTIVE'
             AND round_auto_end = TRUE
             AND round_ends_at IS NOT NULL
             AND round_ends_at <= NOW()
           THEN 'ENDED'
           ELSE market_state
         END,
         updated_at = NOW()
     WHERE id = 1
       AND (
         (registration_state <> 'CLOSED' AND registration_closes_at IS NOT NULL AND registration_closes_at <= NOW())
         OR (market_state = 'ACTIVE' AND round_auto_end = TRUE AND round_ends_at IS NOT NULL AND round_ends_at <= NOW())
       )
     RETURNING *`
  );
  if (updated.rows.length > 0) {
    return mapSettings(updated.rows[0]);
  }

  const res = await pool.query<SettingsRow>(
    "SELECT * FROM system_settings WHERE id = 1"
  );
  if (res.rows.length === 0) {
    throw new Error("System settings row (id=1) missing. Run database seed.");
  }
  return mapSettings(res.rows[0]);
}

export async function getStocks(): Promise<Stock[]> {
  const pool = getPool();
  const res = await pool.query<{
    id: string;
    ticker: string;
    name: string;
    sector: string;
    initial_price: string;
    previous_close: string;
    current_price: string;
    volatility_pct: string;
    is_frozen: boolean;
    allow_short: boolean;
    updated_at: Date;
  }>(
    `SELECT id, ticker, name, sector, initial_price, previous_close, current_price, volatility_pct, is_frozen, allow_short, updated_at
     FROM stocks
     ORDER BY ticker ASC`
  );

  return res.rows.map((r) => ({
    id: r.id,
    ticker: r.ticker,
    name: r.name,
    sector: r.sector,
    initial_price: Number(r.initial_price),
    previous_close: Number(r.previous_close),
    current_price: Number(r.current_price),
    volatility_pct: Number(r.volatility_pct),
    is_frozen: r.is_frozen,
    allow_short: r.allow_short ?? true,
    updated_at: r.updated_at.toISOString(),
  }));
}

export async function getNewsFlashes(limit = 25): Promise<NewsFlash[]> {
  const pool = getPool();
  const res = await pool.query<{
    id: string;
    title: string;
    body: string;
    sentiment: NewsSentiment;
    target_type: ShockTargetType;
    target_value: string | null;
    shock_pct: string;
    created_at: Date;
  }>(
    `SELECT id, title, body, sentiment, target_type, target_value, shock_pct, created_at
     FROM news_flashes
     ORDER BY created_at DESC
     LIMIT $1`,
    [limit]
  );

  return res.rows.map((r) => ({
    id: r.id,
    title: r.title,
    body: r.body,
    sentiment: r.sentiment,
    target_type: r.target_type,
    target_value: r.target_value,
    shock_pct: Number(r.shock_pct),
    created_at: r.created_at.toISOString(),
  }));
}

export async function getCachedRegistrationStatus(): Promise<RegistrationStatusSnapshot> {
  const now = Date.now();
  if (cachedReg && cachedReg.expiresAt > now) {
    return cachedReg.data;
  }
  if (inflightReg) {
    return inflightReg;
  }

  inflightReg = (async () => {
    try {
      const settings = await getSystemSettings();
      const data: RegistrationStatusSnapshot = {
        registration_state: settings.registration_state,
        registration_banner: settings.registration_banner,
        registration_closes_at: settings.registration_closes_at,
        default_starting_capital: settings.default_starting_capital,
      };
      cachedReg = { data, expiresAt: Date.now() + SNAPSHOT_CACHE_TTL_MS };
      return data;
    } finally {
      inflightReg = null;
    }
  })();

  return inflightReg;
}

export async function getMarketSnapshot(): Promise<MarketSnapshot> {
  const now = Date.now();
  if (cachedMarket && cachedMarket.expiresAt > now) {
    return cachedMarket.data;
  }
  if (inflightMarket) {
    return inflightMarket;
  }

  inflightMarket = (async () => {
    try {
      if (Date.now() - lastLocalTickCheckMs >= TICK_INTERVAL_MS - 200) {
        lastLocalTickCheckMs = Date.now();
        await runMarketTickIfNeeded(false);
      }

      const [settings, stocks, news] = await Promise.all([
        getSystemSettings(),
        getStocks(),
        getNewsFlashes(25),
      ]);

      const snapshot: MarketSnapshot = { settings, stocks, news };
      cachedMarket = {
        data: snapshot,
        expiresAt: Date.now() + SNAPSHOT_CACHE_TTL_MS,
      };
      return snapshot;
    } finally {
      inflightMarket = null;
    }
  })();

  return inflightMarket;
}

export async function getStockPriceHistory(
  stockId: string,
  limit = 180
): Promise<PricePoint[]> {
  const pool = getPool();
  const res = await pool.query<{ price: string; recorded_at: Date }>(
    `SELECT price, recorded_at
     FROM (
       SELECT price, recorded_at
       FROM price_history
       WHERE stock_id = $1
       ORDER BY recorded_at DESC
       LIMIT $2
     ) sub
     ORDER BY recorded_at ASC`,
    [stockId, limit]
  );

  // Deduplicate timestamps in seconds (lightweight-charts requires strictly ascending integer seconds)
  const points: PricePoint[] = [];
  let lastTime = 0;
  for (const row of res.rows) {
    let time = Math.floor(row.recorded_at.getTime() / 1000);
    if (time <= lastTime) {
      time = lastTime + 1;
    }
    lastTime = time;
    points.push({ time, value: Number(row.price) });
  }
  return points;
}

export async function runMarketTickIfNeeded(force = false): Promise<boolean> {
  return withTransaction(async (client) => {
    const lockRes = await client.query<{ acquired: boolean }>(
      "SELECT pg_try_advisory_xact_lock($1) AS acquired",
      [MARKET_TICK_LOCK_KEY]
    );
    if (!lockRes.rows[0]?.acquired) {
      return false;
    }

    // Check auto-close registration and auto-end trading round timers
    await client.query(
      `UPDATE system_settings
       SET registration_state = CASE
             WHEN registration_state <> 'CLOSED'
               AND registration_closes_at IS NOT NULL
               AND registration_closes_at <= NOW()
             THEN 'CLOSED'
             ELSE registration_state
           END,
           market_state = CASE
             WHEN market_state = 'ACTIVE'
               AND round_auto_end = TRUE
               AND round_ends_at IS NOT NULL
               AND round_ends_at <= NOW()
             THEN 'ENDED'
             ELSE market_state
           END,
           updated_at = NOW()
       WHERE id = 1
         AND (
           (registration_state <> 'CLOSED' AND registration_closes_at IS NOT NULL AND registration_closes_at <= NOW())
           OR (market_state = 'ACTIVE' AND round_auto_end = TRUE AND round_ends_at IS NOT NULL AND round_ends_at <= NOW())
         )`
    );

    const settingsRes = await client.query<{
      market_state: MarketState;
      random_walk_enabled: boolean;
      last_tick_at: Date;
    }>("SELECT market_state, random_walk_enabled, last_tick_at FROM system_settings WHERE id = 1");

    if (settingsRes.rows.length === 0) return false;
    const settings = settingsRes.rows[0];

    if (settings.market_state !== "ACTIVE") {
      return false;
    }

    const nowMs = Date.now();
    const lastTickMs = settings.last_tick_at.getTime();
    if (!force && nowMs - lastTickMs < TICK_INTERVAL_MS) {
      return false;
    }

    const [stocksRes, shocksRes] = await Promise.all([
      client.query<{
        id: string;
        current_price: string;
        volatility_pct: string;
        is_frozen: boolean;
      }>("SELECT id, current_price, volatility_pct, is_frozen FROM stocks"),
      client.query<{
        id: string;
        stock_id: string;
        target_pct: string;
        applied_pct: string;
        base_price: string;
        duration_ms: number;
        started_at: Date;
      }>(
        `SELECT id, stock_id, target_pct, applied_pct, base_price, duration_ms, started_at
         FROM price_shocks
         WHERE completed = FALSE`
      ),
    ]);

    const shocksByStock = new Map<string, typeof shocksRes.rows>();
    for (const shock of shocksRes.rows) {
      const list = shocksByStock.get(shock.stock_id) ?? [];
      list.push(shock);
      shocksByStock.set(shock.stock_id, list);
    }

    const nowDate = new Date(nowMs);
    const shockIds: string[] = [];
    const shockAppliedPcts: number[] = [];
    const shockCompletedFlags: boolean[] = [];

    const stockIds: string[] = [];
    const nextPrices: number[] = [];

    for (const stock of stocksRes.rows) {
      if (stock.is_frozen) continue;

      let price = Number(stock.current_price);
      const volatility = Number(stock.volatility_pct);

      const stockShocks = shocksByStock.get(stock.id) ?? [];
      for (const shock of stockShocks) {
        const elapsed = Math.max(0, nowMs - shock.started_at.getTime());
        const progress = Math.min(1, elapsed / Math.max(1000, shock.duration_ms));
        const targetPct = Number(shock.target_pct);
        const appliedPct = Number(shock.applied_pct);
        const desiredPct = targetPct * progress;
        const deltaPct = desiredPct - appliedPct;

        if (Math.abs(deltaPct) > 0.0001) {
          price += Number(shock.base_price) * (deltaPct / 100);
        }

        shockIds.push(shock.id);
        shockAppliedPcts.push(desiredPct);
        shockCompletedFlags.push(progress >= 1);
      }

      if (settings.random_walk_enabled && volatility > 0) {
        const noise = (Math.random() + Math.random() - 1) * (volatility / 100) * 0.14;
        price = price * (1 + noise);
      }

      const nextPrice = Math.max(1.0, round2(price));
      stockIds.push(stock.id);
      nextPrices.push(nextPrice);
    }

    // Batched UNNEST updates replace 16+ sequential round-trips with 2-3 fast statements
    if (shockIds.length > 0) {
      await client.query(
        `UPDATE price_shocks AS ps
         SET applied_pct = u.applied_pct, completed = u.completed
         FROM UNNEST($1::uuid[], $2::numeric[], $3::boolean[]) AS u(id, applied_pct, completed)
         WHERE ps.id = u.id`,
        [shockIds, shockAppliedPcts, shockCompletedFlags]
      );
    }

    if (stockIds.length > 0) {
      await client.query(
        `UPDATE stocks AS s
         SET current_price = u.price, updated_at = $2
         FROM UNNEST($1::uuid[], $3::numeric[]) AS u(id, price)
         WHERE s.id = u.id`,
        [stockIds, nowDate, nextPrices]
      );

      await client.query(
        `INSERT INTO price_history (stock_id, price, recorded_at)
         SELECT id, price, $2
         FROM UNNEST($1::uuid[], $3::numeric[]) AS u(id, price)`,
        [stockIds, nowDate, nextPrices]
      );
    }

    await client.query(
      "UPDATE system_settings SET last_tick_at = $1, updated_at = $1 WHERE id = 1",
      [nowDate]
    );

    return true;
  });
}
