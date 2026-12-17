import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { getPool } from "@/lib/db";
import { getSystemSettings, invalidateMarketCache } from "@/lib/market-engine";
import type { DisplayChartMode, MarketState, RegistrationState } from "@/lib/types";

export const dynamic = "force-dynamic";

const VALID_REG_STATES: RegistrationState[] = ["OPEN", "APPROVAL_REQUIRED", "CLOSED"];
const VALID_MARKET_STATES: MarketState[] = ["WAITING", "ACTIVE", "PAUSED", "ENDED"];
const VALID_DISPLAY_MODES: DisplayChartMode[] = ["AUTO_ROTATE", "AUTO_MOVER", "PINNED"];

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

    if (body.round_auto_end !== undefined) {
      updates.push(`round_auto_end = $${idx++}`);
      values.push(Boolean(body.round_auto_end));
    }

    if (body.display_chart_mode !== undefined) {
      if (!VALID_DISPLAY_MODES.includes(body.display_chart_mode)) {
        return NextResponse.json({ error: "Invalid display_chart_mode." }, { status: 400 });
      }
      updates.push(`display_chart_mode = $${idx++}`);
      values.push(body.display_chart_mode);
    }

    if (body.display_pinned_ticker !== undefined) {
      const ticker =
        body.display_pinned_ticker === null || String(body.display_pinned_ticker).trim() === ""
          ? null
          : String(body.display_pinned_ticker).trim().toUpperCase();
      updates.push(`display_pinned_ticker = $${idx++}`);
      values.push(ticker);
    }

    if (body.display_rotate_seconds !== undefined) {
      const sec = Math.round(Number(body.display_rotate_seconds));
      if (!Number.isFinite(sec) || sec < 3 || sec > 120) {
        return NextResponse.json(
          { error: "Display rotation seconds must be between 3 and 120." },
          { status: 400 }
        );
      }
      updates.push(`display_rotate_seconds = $${idx++}`);
      values.push(sec);
    }

    if (body.display_auto_mover_spotlight !== undefined) {
      updates.push(`display_auto_mover_spotlight = $${idx++}`);
      values.push(Boolean(body.display_auto_mover_spotlight));
    }

    if (body.display_enabled !== undefined) {
      updates.push(`display_enabled = $${idx++}`);
      values.push(Boolean(body.display_enabled));
    }

    if (body.terminal_enabled !== undefined) {
      updates.push(`terminal_enabled = $${idx++}`);
      values.push(Boolean(body.terminal_enabled));
    }

    if (body.flash_wire_speed_seconds !== undefined) {
      const sec = Math.round(Number(body.flash_wire_speed_seconds));
      if (!Number.isFinite(sec) || sec < 5 || sec > 120) {
        return NextResponse.json(
          { error: "Flash Wire scroll duration must be between 5 and 120 seconds." },
          { status: 400 }
        );
      }
      updates.push(`flash_wire_speed_seconds = $${idx++}`);
      values.push(sec);
    }

    if (body.add_round_minutes !== undefined) {
      const addMins = Number(body.add_round_minutes);
      if (!Number.isFinite(addMins) || addMins <= 0 || addMins > 1440) {
        return NextResponse.json({ error: "Invalid add_round_minutes value." }, { status: 400 });
      }
      updates.push(
        `round_ends_at = GREATEST(COALESCE(round_ends_at, NOW()), NOW()) + ($${idx++} * INTERVAL '1 minute')`
      );
      values.push(addMins);
    } else if (body.round_minutes !== undefined) {
      const mins = Number(body.round_minutes);
      if (Number.isFinite(mins) && mins > 0) {
        if (mins > 1440) {
          return NextResponse.json({ error: "Round timer cannot exceed 1440 minutes." }, { status: 400 });
        }
        updates.push(`round_ends_at = $${idx++}`);
        values.push(new Date(Date.now() + mins * 60_000));
      } else {
        updates.push(`round_ends_at = NULL`);
      }
    } else if (body.round_ends_at !== undefined) {
      if (body.round_ends_at === null || body.round_ends_at === "") {
        updates.push(`round_ends_at = NULL`);
      } else {
        const dt = new Date(body.round_ends_at);
        if (Number.isNaN(dt.getTime())) {
          return NextResponse.json({ error: "Invalid round_ends_at date." }, { status: 400 });
        }
        updates.push(`round_ends_at = $${idx++}`);
        values.push(dt);
      }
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
