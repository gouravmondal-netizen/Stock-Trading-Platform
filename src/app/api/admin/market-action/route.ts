import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { withTransaction } from "@/lib/db";
import { invalidateMarketCache, runMarketTickIfNeeded } from "@/lib/market-engine";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!(await isAdminAuthenticated(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const action = String(body.action ?? "");

    if (action === "MANUAL_TICK") {
      const ticked = await runMarketTickIfNeeded(true);
      invalidateMarketCache();
      return NextResponse.json({ ok: true, ticked });
    }

    if (action === "RESET_PRICES") {
      await withTransaction(async (client) => {
        await client.query("UPDATE price_shocks SET completed = TRUE WHERE completed = FALSE");
        await client.query(
          `UPDATE system_settings
           SET crash_alert_id = NULL, crash_alert_message = '', crash_alert_until = NULL, updated_at = NOW()
           WHERE id = 1`
        );
        await client.query(
          "UPDATE stocks SET current_price = initial_price, previous_close = initial_price, is_frozen = FALSE, updated_at = NOW()"
        );
        await client.query(
          `INSERT INTO price_history (stock_id, price, recorded_at)
           SELECT id, initial_price, NOW() FROM stocks`
        );
      });
      invalidateMarketCache();
      return NextResponse.json({ ok: true });
    }

    if (action === "TRIGGER_CRASH_BUZZER") {
      const rawWarningSec = Number(body.warning_seconds ?? 8);
      const warningSeconds = Math.min(
        120,
        Math.max(2, Math.round(Number.isFinite(rawWarningSec) ? rawWarningSec : 8))
      );
      const alertMessage =
        String(body.message ?? "").trim() ||
        "MARKET CRASH WARNING — SHARP SELL-OFF IMMINENT";
      const crashPct = Number(body.crash_pct ?? 0);
      const rawDurationSec = Number(body.duration_seconds ?? 15);
      const durationMs = Math.min(
        120_000,
        Math.max(2_000, Math.round((Number.isFinite(rawDurationSec) ? rawDurationSec : 15) * 1000))
      );

      if (!Number.isFinite(crashPct) || crashPct > 0 || crashPct < -75) {
        return NextResponse.json(
          { error: "Crash percentage must be between 0% (warning only) and -75%." },
          { status: 400 }
        );
      }

      const result = await withTransaction(async (client) => {
        const alertRes = await client.query<{
          crash_alert_id: string;
          crash_alert_until: Date;
        }>(
          `UPDATE system_settings
           SET crash_alert_id = gen_random_uuid(),
               crash_alert_message = $1,
               crash_alert_until = NOW() + ($2 * INTERVAL '1 second'),
               updated_at = NOW()
           WHERE id = 1
           RETURNING crash_alert_id, crash_alert_until`,
          [alertMessage, warningSeconds]
        );

        let shocksQueued = 0;
        if (crashPct <= -0.1) {
          let newsId: string | null = null;
          if (Boolean(body.publish_news)) {
            const newsTitle =
              String(body.news_title ?? "").trim() ||
              `CRASH ALERT: MARKET-WIDE ${crashPct}% SELL-OFF TRIGGERED`;
            const newsRes = await client.query<{ id: string }>(
              `INSERT INTO news_flashes (title, body, sentiment, target_type, target_value, shock_pct)
               VALUES ($1, $2, 'BEARISH', 'ALL', NULL, $3)
               RETURNING id`,
              [newsTitle, alertMessage, crashPct]
            );
            newsId = newsRes.rows[0].id;
          }

          const stocksRes = await client.query<{ id: string; current_price: string }>(
            "SELECT id, current_price FROM stocks WHERE is_frozen = FALSE"
          );

          for (const s of stocksRes.rows) {
            await client.query(
              `INSERT INTO price_shocks (news_id, stock_id, target_pct, applied_pct, base_price, duration_ms, started_at, completed)
               VALUES ($1, $2, $3, 0, $4, $5, NOW() + ($6 * INTERVAL '1 second'), FALSE)`,
              [newsId, s.id, crashPct, Number(s.current_price), durationMs, warningSeconds]
            );
            shocksQueued++;
          }
        }

        return {
          ok: true,
          crash_alert_id: alertRes.rows[0]?.crash_alert_id ?? null,
          crash_alert_until: alertRes.rows[0]?.crash_alert_until?.toISOString() ?? null,
          warning_seconds: warningSeconds,
          shocks_queued: shocksQueued,
        };
      });

      invalidateMarketCache();
      return NextResponse.json(result);
    }

    if (action === "CLEAR_CRASH_BUZZER") {
      await withTransaction(async (client) => {
        await client.query(
          `UPDATE system_settings
           SET crash_alert_id = NULL, crash_alert_message = '', crash_alert_until = NULL, updated_at = NOW()
           WHERE id = 1`
        );
      });
      invalidateMarketCache();
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Unknown market action." }, { status: 400 });
  } catch (error) {
    console.error("Admin market action error:", error);
    return NextResponse.json(
      { error: "Failed to execute market action." },
      { status: 500 }
    );
  }
}
