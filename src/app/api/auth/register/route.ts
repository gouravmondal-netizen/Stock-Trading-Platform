import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { withTransaction } from "@/lib/db";
import { signUserToken, USER_COOKIE_NAME } from "@/lib/auth";
import type { RegistrationState, UserStatus } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const teamName = String(body.team_name ?? "").trim();
    const participantNames = String(body.participant_names ?? "").trim();
    const college = String(body.college ?? "").trim();
    const username = String(body.username ?? "").trim();
    const password = String(body.password ?? "");

    if (!teamName || !participantNames || !college || !username || !password) {
      return NextResponse.json(
        { error: "All registration fields are required." },
        { status: 400 }
      );
    }
    if (username.length < 3 || username.length > 150) {
      return NextResponse.json(
        { error: "Email/Username must be between 3 and 150 characters." },
        { status: 400 }
      );
    }
    if (password.length < 5 || password.length > 12) {
      return NextResponse.json(
        { error: "Password must be between 5 and 12 characters." },
        { status: 400 }
      );
    }

    const passwordHash = await bcrypt.hash(password, 10);

    const created = await withTransaction(async (client) => {
      // Lock settings row so registration window enforcement is strictly atomic
      await client.query(
        `UPDATE system_settings
         SET registration_state = 'CLOSED', updated_at = NOW()
         WHERE id = 1
           AND registration_state <> 'CLOSED'
           AND registration_closes_at IS NOT NULL
           AND registration_closes_at <= NOW()`
      );

      const settingsRes = await client.query<{
        registration_state: RegistrationState;
        registration_banner: string;
        registration_closes_at: Date | null;
        default_starting_capital: string;
      }>("SELECT registration_state, registration_banner, registration_closes_at, default_starting_capital FROM system_settings WHERE id = 1 FOR SHARE");

      if (settingsRes.rows.length === 0) {
        throw new Error("System settings not initialized.");
      }

      const settings = settingsRes.rows[0];
      if (
        settings.registration_state === "CLOSED" ||
        (settings.registration_closes_at &&
          settings.registration_closes_at.getTime() <= Date.now())
      ) {
        return {
          blocked: true as const,
          banner: settings.registration_banner,
        };
      }

      const duplicateCheck = await client.query<{ id: string; team_name: string; username: string }>(
        `SELECT id, team_name, username FROM users
         WHERE LOWER(username) = LOWER($1) OR LOWER(team_name) = LOWER($2)
         LIMIT 1`,
        [username, teamName]
      );

      if (duplicateCheck.rows.length > 0) {
        const dup = duplicateCheck.rows[0];
        const field =
          dup.username.toLowerCase() === username.toLowerCase()
            ? "Email/Username"
            : "Team Name";
        return {
          conflict: true as const,
          message: `A team with this ${field} is already registered.`,
        };
      }

      const status: UserStatus =
        settings.registration_state === "OPEN" ? "APPROVED" : "PENDING";
      const startingCapital = Number(settings.default_starting_capital);

      const insertRes = await client.query<{
        id: string;
        team_name: string;
        username: string;
        status: UserStatus;
        cash_balance: string;
      }>(
        `INSERT INTO users (team_name, participant_names, college, username, password_hash, status, cash_balance, starting_capital)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $7)
         RETURNING id, team_name, username, status, cash_balance`,
        [
          teamName,
          participantNames,
          college,
          username,
          passwordHash,
          status,
          startingCapital,
        ]
      );

      return {
        blocked: false as const,
        conflict: false as const,
        user: insertRes.rows[0],
      };
    });

    if ("blocked" in created && created.blocked) {
      return NextResponse.json(
        {
          error:
            created.banner ||
            "Registration window is currently closed.",
        },
        { status: 403 }
      );
    }

    if ("conflict" in created && created.conflict) {
      return NextResponse.json({ error: created.message }, { status: 409 });
    }

    const user = created.user;
    const response = NextResponse.json(
      {
        id: user.id,
        team_name: user.team_name,
        username: user.username,
        status: user.status,
        cash_balance: Number(user.cash_balance),
      },
      { status: 201 }
    );

    if (user.status === "APPROVED") {
      const token = await signUserToken(user.id, user.username);
      response.cookies.set(USER_COOKIE_NAME, token, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 60 * 60 * 24,
      });
    }

    return response;
  } catch (error) {
    console.error("Registration error:", error);
    return NextResponse.json(
      { error: "Unable to complete registration. Please try again." },
      { status: 500 }
    );
  }
}
