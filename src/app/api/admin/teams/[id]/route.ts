import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { isAdminAuthenticated } from "@/lib/auth";
import { getAdminTeamTradeDetails } from "@/lib/admin-queries";
import { getPool, withTransaction } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: { id: string } }
) {
  if (!(await isAdminAuthenticated(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const details = await getAdminTeamTradeDetails(context.params.id);
    if (!details) {
      return NextResponse.json({ error: "Team not found." }, { status: 404 });
    }
    return NextResponse.json(details);
  } catch (error) {
    console.error("Admin team details error:", error);
    return NextResponse.json(
      { error: "Failed to load team trading details." },
      { status: 500 }
    );
  }
}

export async function PATCH(
  request: Request,
  context: { params: { id: string } }
) {
  if (!(await isAdminAuthenticated(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const userId = context.params.id;
    const body = await request.json();
    const action = String(body.action ?? "");
    const pool = getPool();

    if (action === "APPROVE") {
      await pool.query(
        "UPDATE users SET status = 'APPROVED', updated_at = NOW() WHERE id = $1",
        [userId]
      );
    } else if (action === "SUSPEND") {
      await pool.query(
        "UPDATE users SET status = 'SUSPENDED', updated_at = NOW() WHERE id = $1",
        [userId]
      );
    } else if (action === "EDIT_CASH") {
      const cash = Number(body.cash_balance);
      if (!Number.isFinite(cash) || cash < 0) {
        return NextResponse.json(
          { error: "Cash balance must be a non-negative number." },
          { status: 400 }
        );
      }
      await pool.query(
        "UPDATE users SET cash_balance = $1, updated_at = NOW() WHERE id = $2",
        [cash, userId]
      );
    } else if (action === "RESET_PASSWORD") {
      const newPassword = String(body.new_password ?? "");
      if (newPassword.length < 5 || newPassword.length > 12) {
        return NextResponse.json(
          { error: "New password must be between 5 and 12 characters." },
          { status: 400 }
        );
      }
      const hash = await bcrypt.hash(newPassword, 10);
      await pool.query(
        "UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2",
        [hash, userId]
      );
    } else if (action === "RESET_DEFAULT") {
      const resetResult = await withTransaction(async (client) => {
        const userRes = await client.query<{ id: string }>(
          "SELECT id FROM users WHERE id = $1 FOR UPDATE",
          [userId]
        );
        if (userRes.rows.length === 0) {
          return { found: false };
        }

        const settingsRes = await client.query<{
          default_starting_capital: string;
        }>("SELECT default_starting_capital FROM system_settings WHERE id = 1");
        const defaultCapital =
          settingsRes.rows.length > 0
            ? Number(settingsRes.rows[0].default_starting_capital)
            : 1_000_000;

        await client.query("DELETE FROM holdings WHERE user_id = $1", [userId]);
        await client.query("DELETE FROM orders WHERE user_id = $1", [userId]);
        await client.query(
          `UPDATE users
           SET cash_balance = $1,
               starting_capital = $1,
               updated_at = NOW()
           WHERE id = $2`,
          [defaultCapital, userId]
        );

        return { found: true, defaultCapital };
      });

      if (!resetResult.found) {
        return NextResponse.json({ error: "Team not found." }, { status: 404 });
      }
    } else {
      return NextResponse.json({ error: "Unknown team action." }, { status: 400 });
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("Admin team update error:", error);
    return NextResponse.json(
      { error: "Failed to update team." },
      { status: 500 }
    );
  }
}
