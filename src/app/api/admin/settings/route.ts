import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { getPool } from "@/lib/db";
import { getSystemSettings, invalidateMarketCache } from "@/lib/market-engine";
import type { MarketState, RegistrationState } from "@/lib/types";

export const dynamic = "force-dynamic";

const VALID_REG_STATES: RegistrationState[] = ["OPEN", "APPROVAL_REQUIRED", "CLOSED"];
const VALID_MARKET_STATES: MarketState[] = ["WAITING", "ACTIVE", "PAUSED", "ENDED"];

export async function PATCH(request: Request) {
  if (!(await isAdminAuthenticated(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const pool = getPool();

    const updates: string[] = [];
    const values: unknown[] = [];
    let idx = 1;

    if (body.registration_state !== undefined) {
      if (!VALID_REG_STATES.includes(body.registration_state)) {
        return NextResponse.json({ error: "Invalid registration_state." }, { status: 400 });
      }
      updates.push(`registration_state = $${idx++}`);
      values.push(body.registration_state);
    }

    if (body.registration_banner !== undefined) {
      updates.push(`registration_banner = $${idx++}`);
      values.push(String(body.registration_banner).trim());
    }

    if (body.close_in_minutes !== undefined) {
      const mins = Number(body.close_in_minutes);
      if (Number.isFinite(mins) && mins > 0) {
        updates.push(`registration_closes_at = $${idx++}`);
        values.push(new Date(Date.now() + mins * 60_000));
      } else {
        updates.push(`registration_closes_at = NULL`);
      }
    } else if (body.registration_closes_at !== undefined) {
      if (body.registration_closes_at === null || body.registration_closes_at === "") {
        updates.push(`registration_closes_at = NULL`);
      } else {
        const dt = new Date(body.registration_closes_at);
        if (Number.isNaN(dt.getTime())) {
          return NextResponse.json({ error: "Invalid registration_closes_at date." }, { status: 400 });
        }
        updates.push(`registration_closes_at = $${idx++}`);
        values.push(dt);
      }
    }

    if (body.default_starting_capital !== undefined) {
      const cap = Number(body.default_starting_capital);
      if (!Number.isFinite(cap) || cap < 0) {
        return NextResponse.json({ error: "Invalid default_starting_capital." }, { status: 400 });
      }
      updates.push(`default_starting_capital = $${idx++}`);
      values.push(cap);
    }

    if (body.market_state !== undefined) {
      if (!VALID_MARKET_STATES.includes(body.market_state)) {
        return NextResponse.json({ error: "Invalid market_state." }, { status: 400 });
      }
      updates.push(`market_state = $${idx++}`);
      values.push(body.market_state);
      if (body.market_state === "ACTIVE") {
        updates.push(`last_tick_at = NOW()`);
      }
    }

    if (body.random_walk_enabled !== undefined) {
      updates.push(`random_walk_enabled = $${idx++}`);
      values.push(Boolean(body.random_walk_enabled));
    }

    if (body.buy_enabled !== undefined) {
      updates.push(`buy_enabled = $${idx++}`);
      values.push(Boolean(body.buy_enabled));
    }

    if (body.sell_enabled !== undefined) {
      updates.push(`sell_enabled = $${idx++}`);
      values.push(Boolean(body.sell_enabled));
    }

    if (body.short_selling_enabled !== undefined) {
      updates.push(`short_selling_enabled = $${idx++}`);
      values.push(Boolean(body.short_selling_enabled));
    }

    if (updates.length === 0) {
      return NextResponse.json({ error: "No valid fields to update." }, { status: 400 });
    }

    updates.push("updated_at = NOW()");

    await pool.query(
      `UPDATE system_settings SET ${updates.join(", ")} WHERE id = 1`,
      values
    );

    invalidateMarketCache();
    const settings = await getSystemSettings();
    return NextResponse.json({ settings });
  } catch (error) {
    console.error("Update settings error:", error);
    return NextResponse.json(
      { error: "Failed to update system settings." },
      { status: 500 }
    );
  }
}
