import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { getPool } from "@/lib/db";
import { signUserToken, USER_COOKIE_NAME } from "@/lib/auth";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import type { UserStatus } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const username = String(body.username ?? "").trim();
    const password = String(body.password ?? "");

    if (!username || !password) {
      return NextResponse.json(
        { error: "Email/Username and password are required." },
        { status: 400 }
      );
    }

    const ip = getClientIp(request);
    const limit = checkRateLimit(
      `user-login:${ip}:${username.toLowerCase()}`,
      12,
      5 * 60_000
    );
    if (!limit.allowed) {
      return NextResponse.json(
        { error: "Too many login attempts for this account. Please wait a few minutes." },
        {
          status: 429,
          headers: { "Retry-After": String(limit.retryAfterSec) },
        }
      );
    }

    const pool = getPool();
    const res = await pool.query<{
      id: string;
      team_name: string;
      username: string;
      password_hash: string;
      status: UserStatus;
    }>(
      `SELECT id, team_name, username, password_hash, status
       FROM users
       WHERE LOWER(username) = LOWER($1)
       LIMIT 1`,
      [username]
    );

    if (res.rows.length === 0) {
      return NextResponse.json(
        { error: "Invalid credentials." },
        { status: 401 }
      );
    }

    const user = res.rows[0];
    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) {
      return NextResponse.json(
        { error: "Invalid credentials." },
        { status: 401 }
      );
    }

    if (user.status === "PENDING") {
      return NextResponse.json(
        {
          error:
            "Your team registration is awaiting Admin approval. Please check back once approved.",
          status: "PENDING",
        },
        { status: 403 }
      );
    }

    if (user.status === "SUSPENDED") {
      return NextResponse.json(
        {
          error: "Your team account has been suspended by the fest Admin.",
          status: "SUSPENDED",
        },
        { status: 403 }
      );
    }

    const token = await signUserToken(user.id, user.username);
    const response = NextResponse.json({
      id: user.id,
      team_name: user.team_name,
      username: user.username,
      status: user.status,
    });

    response.cookies.set(USER_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24,
    });

    return response;
  } catch (error) {
    console.error("Login error:", error);
    return NextResponse.json(
      { error: "Login failed. Please try again." },
      { status: 500 }
    );
  }
}
