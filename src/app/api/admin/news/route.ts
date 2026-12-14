import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { getPool, withTransaction } from "@/lib/db";
import { invalidateMarketCache } from "@/lib/market-engine";
import type { NewsSentiment, ShockTargetType } from "@/lib/types";

export const dynamic = "force-dynamic";

const VALID_SENTIMENTS: NewsSentiment[] = ["BULLISH", "BEARISH", "NEUTRAL"];
const VALID_TARGETS: ShockTargetType[] = ["NONE", "STOCK", "SECTOR", "ALL"];

export async function POST(request: Request) {
  if (!(await isAdminAuthenticated(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const title = String(body.title ?? "").trim();
    const summary = String(body.body ?? "").trim();
    const sentiment: NewsSentiment = VALID_SENTIMENTS.includes(body.sentiment)
      ? body.sentiment
      : "NEUTRAL";
    const targetType: ShockTargetType = VALID_TARGETS.includes(body.target_type)
      ? body.target_type
      : "NONE";
    const rawTargetValue = body.target_value ? String(body.target_value).trim() : null;
    const rawTargetSectors: string[] = Array.isArray(body.target_sectors)
      ? Array.from(
          new Set(
            body.target_sectors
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

    if (targetType === "SECTOR" && rawTargetSectors.length === 0) {
      return NextResponse.json(
        { error: "Select at least one sector for a sector-targeted shock." },
        { status: 400 }
      );
    }

    const targetValue =
      targetType === "SECTOR" ? rawTargetSectors.join(", ") : rawTargetValue;

    const shockPct = Number(body.shock_pct ?? 0);
    const durationSeconds = Number(body.duration_seconds ?? 15);

    if (!title) {
      return NextResponse.json(
        { error: "News headline title is required." },
        { status: 400 }
      );
    }

    if (
      targetType !== "NONE" &&
      (!Number.isFinite(shockPct) || shockPct < -90 || shockPct > 200)
    ) {
      return NextResponse.json(
        { error: "Shock percentage must be between -90% and +200%." },
        { status: 400 }
      );
    }

    const durationMs = Math.min(
      120_000,
      Math.max(2_000, Math.round(durationSeconds * 1000))
    );

    const created = await withTransaction(async (client) => {
      const newsRes = await client.query<{ id: string }>(
        `INSERT INTO news_flashes (title, body, sentiment, target_type, target_value, shock_pct)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id`,
        [
          title,
          summary,
          sentiment,
          targetType,
          targetValue,
          targetType === "NONE" ? 0 : shockPct,
        ]
      );
      const newsId = newsRes.rows[0].id;

      let shocksQueued = 0;
      if (targetType !== "NONE" && Math.abs(shockPct) > 0.01) {
        let stocksQuery = "SELECT id, current_price FROM stocks WHERE is_frozen = FALSE";
        const queryParams: unknown[] = [];

        if (targetType === "STOCK" && targetValue) {
          stocksQuery += " AND UPPER(ticker) = UPPER($1)";
          queryParams.push(targetValue);
        } else if (targetType === "SECTOR" && rawTargetSectors.length > 0) {
          stocksQuery += " AND LOWER(sector) = ANY($1::text[])";
          queryParams.push(rawTargetSectors.map((s) => s.toLowerCase()));
        }

        const matchedStocks = await client.query<{
          id: string;
          current_price: string;
        }>(stocksQuery, queryParams);

        for (const s of matchedStocks.rows) {
          await client.query(
            `INSERT INTO price_shocks (news_id, stock_id, target_pct, applied_pct, base_price, duration_ms, started_at, completed)
             VALUES ($1, $2, $3, 0, $4, $5, NOW(), FALSE)`,
            [newsId, s.id, shockPct, Number(s.current_price), durationMs]
          );
          shocksQueued++;
        }
      }

      return { newsId, shocksQueued };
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
