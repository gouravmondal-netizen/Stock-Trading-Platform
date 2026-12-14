import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { getPool, withTransaction } from "@/lib/db";
import { invalidateMarketCache } from "@/lib/market-engine";
import type { NewsSentiment, ShockTargetType } from "@/lib/types";

export const dynamic = "force-dynamic";

const VALID_SENTIMENTS: NewsSentiment[] = ["BULLISH", "BEARISH", "NEUTRAL"];
const VALID_TARGETS: ShockTargetType[] = ["NONE", "STOCK", "SECTOR", "ALL"];

interface ValidatedNewsItem {
  title: string;
  body: string;
  sentiment: NewsSentiment;
  targetType: ShockTargetType;
  targetValue: string | null;
  targetSectors: string[];
  shockPct: number;
  durationMs: number;
  buzzerDelaySeconds: number;
}

function parseAndValidateNewsItem(
  raw: Record<string, unknown>,
  label?: string
): { item?: ValidatedNewsItem; error?: string } {
  const prefix = label ? `${label}: ` : "";
  const title = String(raw.title ?? "").trim();
  const summary = String(raw.body ?? "").trim();
  const sentiment: NewsSentiment = VALID_SENTIMENTS.includes(
    raw.sentiment as NewsSentiment
  )
    ? (raw.sentiment as NewsSentiment)
    : "NEUTRAL";
  const targetType: ShockTargetType = VALID_TARGETS.includes(
    raw.target_type as ShockTargetType
  )
    ? (raw.target_type as ShockTargetType)
    : "NONE";
  const rawTargetValue = raw.target_value ? String(raw.target_value).trim() : null;
  const targetSectors: string[] = Array.isArray(raw.target_sectors)
    ? Array.from(
        new Set(
          raw.target_sectors
            .map((s: unknown) => String(s ?? "").trim())
            .filter(Boolean)
        )
      )
    : rawTargetValue
    ? Array.from(
        new Set(
          rawTargetValue
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
        )
      )
    : [];

  if (!title) {
    return { error: `${prefix}News headline title is required.` };
  }

  if (targetType === "SECTOR" && targetSectors.length === 0) {
    return { error: `${prefix}Select at least one sector for a sector-targeted shock.` };
  }

  const targetValue =
    targetType === "SECTOR" ? targetSectors.join(", ") : rawTargetValue;

  const shockPct = Number(raw.shock_pct ?? 0);
  const durationSeconds = Number(raw.duration_seconds ?? 15);

  if (
    targetType !== "NONE" &&
    (!Number.isFinite(shockPct) || shockPct < -90 || shockPct > 200)
  ) {
    return { error: `${prefix}Shock percentage must be between -90% and +200%.` };
  }

  const durationMs = Math.min(
    120_000,
    Math.max(2_000, Math.round((Number.isFinite(durationSeconds) ? durationSeconds : 15) * 1000))
  );
  const rawBuzzerDelay = Number(raw.buzzer_delay_seconds ?? 0);
  const buzzerDelaySeconds =
    targetType !== "NONE" &&
    shockPct < 0 &&
    Number.isFinite(rawBuzzerDelay) &&
    rawBuzzerDelay > 0
      ? Math.min(120, Math.max(1, Math.round(rawBuzzerDelay)))
      : 0;

  return {
    item: {
      title,
      body: summary,
      sentiment,
      targetType,
      targetValue,
      targetSectors,
      shockPct: targetType === "NONE" ? 0 : shockPct,
      durationMs,
      buzzerDelaySeconds,
    },
  };
}

export async function POST(request: Request) {
  if (!(await isAdminAuthenticated(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const validatedItems: ValidatedNewsItem[] = [];

    if (Array.isArray(body.items)) {
      if (body.items.length === 0 || body.items.length > 20) {
        return NextResponse.json(
          { error: "Provide between 1 and 20 news items in a batch broadcast." },
          { status: 400 }
        );
      }

      for (let i = 0; i < body.items.length; i++) {
        const entry = body.items[i] as Record<string, unknown> | null;
        if (!entry || typeof entry !== "object") {
          return NextResponse.json(
            { error: `Item #${i + 1}: Invalid news payload.` },
            { status: 400 }
          );
        }
        const entrySentiment =
          typeof entry.sentiment === "string" && entry.sentiment
            ? entry.sentiment
            : `Item #${i + 1}`;
        const parsed = parseAndValidateNewsItem(entry, entrySentiment);
        if (parsed.error || !parsed.item) {
          return NextResponse.json(
            { error: parsed.error ?? `Item #${i + 1}: Invalid payload.` },
            { status: 400 }
          );
        }
        validatedItems.push(parsed.item);
      }
    } else {
      const parsed = parseAndValidateNewsItem(body as Record<string, unknown>);
      if (parsed.error || !parsed.item) {
        return NextResponse.json(
          { error: parsed.error ?? "Invalid news payload." },
          { status: 400 }
        );
      }
      validatedItems.push(parsed.item);
    }

    const created = await withTransaction(async (client) => {
      let totalShocksQueued = 0;
      let alertDelaySeconds = 0;
      let alertMessage = "";
      const results: Array<{ newsId: string; shocksQueued: number }> = [];

      for (const item of validatedItems) {
        if (item.buzzerDelaySeconds > alertDelaySeconds) {
          alertDelaySeconds = item.buzzerDelaySeconds;
          alertMessage = `CRASH WARNING: ${item.title}`;
        }

        const newsRes = await client.query<{ id: string }>(
          `INSERT INTO news_flashes (title, body, sentiment, target_type, target_value, shock_pct)
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING id`,
          [
            item.title,
            item.body,
            item.sentiment,
            item.targetType,
            item.targetValue,
            item.shockPct,
          ]
        );
        const newsId = newsRes.rows[0].id;

        let shocksQueued = 0;
        if (item.targetType !== "NONE" && Math.abs(item.shockPct) > 0.01) {
          let stocksQuery = "SELECT id, current_price FROM stocks WHERE is_frozen = FALSE";
          const queryParams: unknown[] = [];

          if (item.targetType === "STOCK" && item.targetValue) {
            stocksQuery += " AND UPPER(ticker) = UPPER($1)";
            queryParams.push(item.targetValue);
          } else if (item.targetType === "SECTOR" && item.targetSectors.length > 0) {
            stocksQuery += " AND LOWER(sector) = ANY($1::text[])";
            queryParams.push(item.targetSectors.map((s) => s.toLowerCase()));
          }

          const matchedStocks = await client.query<{
            id: string;
            current_price: string;
          }>(stocksQuery, queryParams);

          for (const s of matchedStocks.rows) {
            await client.query(
              `INSERT INTO price_shocks (news_id, stock_id, target_pct, applied_pct, base_price, duration_ms, started_at, completed)
               VALUES ($1, $2, $3, 0, $4, $5, NOW() + ($6 * INTERVAL '1 second'), FALSE)`,
              [
                newsId,
                s.id,
                item.shockPct,
                Number(s.current_price),
                item.durationMs,
                item.buzzerDelaySeconds,
              ]
            );
            shocksQueued++;
          }
        }

        totalShocksQueued += shocksQueued;
        results.push({ newsId, shocksQueued });
      }

      if (alertDelaySeconds > 0) {
        await client.query(
          `UPDATE system_settings
           SET crash_alert_id = gen_random_uuid(),
               crash_alert_message = $1,
               crash_alert_until = NOW() + ($2 * INTERVAL '1 second'),
               updated_at = NOW()
           WHERE id = 1`,
          [alertMessage || "MARKET CRASH WARNING — SHARP SELL-OFF IMMINENT", alertDelaySeconds]
        );
      }

      return {
        newsId: results[0]?.newsId ?? null,
        itemsCreated: results.length,
        shocksQueued: totalShocksQueued,
        buzzerDelaySeconds: alertDelaySeconds,
        results,
      };
    });

    invalidateMarketCache();
    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    console.error("Publish news error:", error);
    return NextResponse.json(
      { error: "Failed to publish market news flash." },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  if (!(await isAdminAuthenticated(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const pool = getPool();
    await pool.query("DELETE FROM news_flashes");
    invalidateMarketCache();
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("Reset news error:", error);
    return NextResponse.json(
      { error: "Failed to reset news flashes." },
      { status: 500 }
    );
  }
}
