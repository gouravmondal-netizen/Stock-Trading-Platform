import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { getPool, withTransaction } from "@/lib/db";
import { invalidateMarketCache } from "@/lib/market-engine";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: { id: string } }
) {
  if (!(await isAdminAuthenticated(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const stockId = context.params.id;
    const body = await request.json();

    await withTransaction(async (client) => {
      const updates: string[] = [];
      const values: unknown[] = [];
      let idx = 1;

      if (body.name !== undefined) {
        updates.push(`name = $${idx++}`);
        values.push(String(body.name).trim());
      }
      if (body.sector !== undefined) {
        updates.push(`sector = $${idx++}`);
        values.push(String(body.sector).trim());
      }
      if (body.volatility_pct !== undefined) {
        const vol = Number(body.volatility_pct);
        if (!Number.isFinite(vol) || vol < 0 || vol > 25) {
          throw new Error("INVALID_VOLATILITY");
        }
        updates.push(`volatility_pct = $${idx++}`);
        values.push(vol);
      }
      if (body.is_frozen !== undefined) {
        updates.push(`is_frozen = $${idx++}`);
        values.push(Boolean(body.is_frozen));
      }
      if (body.allow_short !== undefined) {
        updates.push(`allow_short = $${idx++}`);
        values.push(Boolean(body.allow_short));
      }
      if (body.current_price !== undefined) {
        const price = Number(body.current_price);
        if (!Number.isFinite(price) || price <= 0) {
          throw new Error("INVALID_PRICE");
        }
        updates.push(`current_price = $${idx++}`);
        values.push(price);
        await client.query(
          "INSERT INTO price_history (stock_id, price, recorded_at) VALUES ($1, $2, NOW())",
          [stockId, price]
        );
      }

      if (updates.length > 0) {
        updates.push("updated_at = NOW()");
        values.push(stockId);
        await client.query(
          `UPDATE stocks SET ${updates.join(", ")} WHERE id = $${idx}`,
          values
        );
      }
    });

    invalidateMarketCache();
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === "INVALID_VOLATILITY" || error.message === "INVALID_PRICE") {
        return NextResponse.json({ error: "Invalid stock parameter." }, { status: 400 });
      }
    }
    console.error("Update stock error:", error);
    return NextResponse.json(
      { error: "Failed to update stock." },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: Request,
  context: { params: { id: string } }
) {
  if (!(await isAdminAuthenticated(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const stockId = context.params.id;
    const pool = getPool();
    await pool.query("DELETE FROM stocks WHERE id = $1", [stockId]);
    invalidateMarketCache();
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("Delete stock error:", error);
    return NextResponse.json(
      { error: "Failed to delete stock." },
      { status: 500 }
    );
  }
}
