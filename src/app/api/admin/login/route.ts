import { NextResponse } from "next/server";
import {
  ADMIN_COOKIE_NAME,
  signAdminToken,
  verifyAdminCredentials,
} from "@/lib/auth";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const ip = getClientIp(request);
    const limit = checkRateLimit(`admin-login:${ip}`, 12, 10 * 60_000);
    if (!limit.allowed) {
      return NextResponse.json(
        { error: "Too many admin login attempts. Please try again shortly." },
        {
          status: 429,
          headers: { "Retry-After": String(limit.retryAfterSec) },
        }
      );
    }

    const body = await request.json();
    const username = String(body.username ?? "").trim();
    const password = String(body.password ?? "");
    const secretKey = String(body.secretKey ?? "").trim();

    if (!verifyAdminCredentials(username, password, secretKey)) {
      return NextResponse.json(
        { error: "Invalid master admin credentials." },
        { status: 401 }
      );
    }

    const token = await signAdminToken(username);
    const response = NextResponse.json({ ok: true });
    response.cookies.set(ADMIN_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24,
    });
    return response;
  } catch (error) {
    console.error("Admin login error:", error);
    return NextResponse.json(
      { error: "Admin authentication failed." },
      { status: 500 }
    );
  }
}
