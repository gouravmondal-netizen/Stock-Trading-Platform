import { Pool } from "pg";
import { loadLocalEnv } from "./env";

interface SeedStock {
  ticker: string;
  name: string;
  sector: string;
  initial_price: number;
  volatility_pct: number;
}

const SAMPLE_STOCKS: SeedStock[] = [
  { ticker: "APEXAI", name: "Apex Neural Systems", sector: "Technology", initial_price: 1420.0, volatility_pct: 1.8 },
  { ticker: "INDFIN", name: "Indus FinCorp Ltd", sector: "Banking", initial_price: 845.5, volatility_pct: 1.4 },
  { ticker: "SOLARX", name: "SolarGrid Renewables", sector: "Energy", initial_price: 612.0, volatility_pct: 1.6 },
  { ticker: "BIOVAX", name: "BioVax Lifesciences", sector: "Pharma", initial_price: 1180.0, volatility_pct: 1.9 },
  { ticker: "VELOEV", name: "Veloce EV Motors", sector: "Automotive", initial_price: 534.0, volatility_pct: 2.1 },
  { ticker: "KISANF", name: "Kisan Fresh Consumer", sector: "FMCG", initial_price: 392.5, volatility_pct: 0.9 },
  { ticker: "AEGISD", name: "Aegis Aero Defense", sector: "Defense", initial_price: 2150.0, volatility_pct: 1.7 },
  { ticker: "PAYPUL", name: "PayPulse Digital", sector: "Fintech", initial_price: 768.0, volatility_pct: 2.2 },
];

async function main() {
  loadLocalEnv();
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is not set. Add it to .env.local or environment variables.");
  }

  const pool = new Pool({
    connectionString: databaseUrl,
    ssl: databaseUrl.includes("localhost") || databaseUrl.includes("127.0.0.1")
      ? undefined
      : { rejectUnauthorized: false },
  });

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    await client.query(`
      INSERT INTO system_settings (
        id,
        registration_state,
        registration_banner,
        default_starting_capital,
        market_state,
        random_walk_enabled,
        buy_enabled,
        sell_enabled,
        short_selling_enabled
      )
      VALUES (
        1,
        'CLOSED',
        'Registration window is currently closed. Please wait for the fest coordinators to open signups.',
        1000000.00,
        'WAITING',
        TRUE,
        TRUE,
        TRUE,
        TRUE
      )
      ON CONFLICT (id) DO NOTHING
    `);

    for (const s of SAMPLE_STOCKS) {
      const existing = await client.query<{ id: string }>(
        "SELECT id FROM stocks WHERE ticker = $1",
        [s.ticker]
      );

      let stockId: string;
      if (existing.rows.length > 0) {
        stockId = existing.rows[0].id;
      } else {
        const inserted = await client.query<{ id: string }>(
          `INSERT INTO stocks (ticker, name, sector, initial_price, previous_close, current_price, volatility_pct)
           VALUES ($1, $2, $3, $4, $4, $4, $5)
           RETURNING id`,
          [s.ticker, s.name, s.sector, s.initial_price, s.volatility_pct]
        );
        stockId = inserted.rows[0].id;

        // Seed 40 historical points leading up to initial_price so TradingView charts are populated
        const pointsCount = 40;
        let price = s.initial_price * (0.985 + Math.random() * 0.03);
        const now = Date.now();
        for (let i = pointsCount; i >= 1; i--) {
          const ts = new Date(now - i * 30_000);
          if (i === 1) {
            price = s.initial_price;
          } else {
            const drift = (s.initial_price - price) * 0.12;
            const noise = price * ((Math.random() - 0.5) * (s.volatility_pct / 100));
            price = Math.max(1, Number((price + drift + noise).toFixed(2)));
          }
          await client.query(
            "INSERT INTO price_history (stock_id, price, recorded_at) VALUES ($1, $2, $3)",
            [stockId, price, ts]
          );
        }
      }
    }

    const newsCount = await client.query<{ count: string }>("SELECT COUNT(*) AS count FROM news_flashes");
    if (Number(newsCount.rows[0].count) === 0) {
      await client.query(
        `INSERT INTO news_flashes (title, body, sentiment, target_type, target_value, shock_pct)
         VALUES (
           'EXCHANGE INITIALIZED — PRE-MARKET BRIEFING',
           'Welcome to the Finance Management Fest Trading Floor. Review sector fundamentals and await the opening bell from the Admin Desk.',
           'NEUTRAL',
           'NONE',
           NULL,
           0
         )`
      );
    }

    await client.query("COMMIT");
    console.log("Seed completed: 8 fest stocks, initial price history, and system settings ready.");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
