import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { isAdminAuthenticated } from "@/lib/auth";
import { getPool } from "@/lib/db";
import { getSystemSettings } from "@/lib/market-engine";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!(await isAdminAuthenticated(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const teamName = String(body.team_name ?? "").trim();
    const participantNames = String(body.participant_names ?? "").trim();
    const college = String(body.college ?? "").trim();
    const username = String(body.username ?? "").trim();
    const password = String(body.password ?? "");

    if (!teamName || !participantNames || !college || !username || password.length < 5 || password.length > 12) {
      return NextResponse.json(
        { error: "All fields are required and password must be between 5 and 12 characters." },
        { status: 400 }
      );
    }

    const settings = await getSystemSettings();
    const capital =
      body.cash_balance !== undefined && Number.isFinite(Number(body.cash_balance))
        ? Math.max(0, Number(body.cash_balance))
        : settings.default_starting_capital;

    const pool = getPool();
    const duplicate = await pool.query(
      "SELECT id FROM users WHERE LOWER(username) = LOWER($1) OR LOWER(team_name) = LOWER($2) LIMIT 1",
      [username, teamName]
    );
    if (duplicate.rows.length > 0) {
      return NextResponse.json(
        { error: "Team Name or Email/Username already exists." },
        { status: 409 }
      );
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const inserted = await pool.query<{ id: string }>(
      `INSERT INTO users (team_name, participant_names, college, username, password_hash, status, cash_balance, starting_capital)
       VALUES ($1, $2, $3, $4, $5, 'APPROVED', $6, $6)
       RETURNING id`,
      [teamName, participantNames, college, username, passwordHash, capital]
    );

    return NextResponse.json({ id: inserted.rows[0].id }, { status: 201 });
  } catch (error) {
    console.error("Manual add team error:", error);
    return NextResponse.json(
      { error: "Failed to add team." },
      { status: 500 }
    );
  }
}
