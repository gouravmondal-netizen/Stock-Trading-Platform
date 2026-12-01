import crypto from "node:crypto";
import { cookies } from "next/headers";
import { SignJWT, jwtVerify } from "jose";
import { getPool } from "./db";
import type { ParticipantProfile, UserStatus } from "./types";

export const USER_COOKIE_NAME = "fest_session";
export const ADMIN_COOKIE_NAME = "fest_admin_session";

function getJwtSecretBytes(): Uint8Array {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error("JWT_SECRET environment variable is not configured.");
  }
  return new TextEncoder().encode(secret);
}

function getAdminJwtSecretBytes(): Uint8Array {
  const adminKey = process.env.ADMIN_SECRET_KEY;
  const jwtSecret = process.env.JWT_SECRET || "";
  if (!adminKey) {
    throw new Error("ADMIN_SECRET_KEY environment variable is not configured.");
  }
  return new TextEncoder().encode(`${adminKey}:${jwtSecret}`);
}

export function timingSafeCompare(a: string, b: string): boolean {
  const hashA = crypto.createHash("sha256").update(a).digest();
  const hashB = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function verifyAdminCredentials(
  username: string,
  password: string,
  secretKey: string
): boolean {
  const candidates = [
    {
      user: process.env.ADMIN_USERNAME,
      pass: process.env.ADMIN_PASSWORD,
      secret: process.env.ADMIN_SECRET_KEY,
    },
    {
      user: process.env.ADMIN_2_USERNAME,
      pass: process.env.ADMIN_2_PASSWORD,
      secret: process.env.ADMIN_2_SECRET_KEY || process.env.ADMIN_SECRET_KEY,
    },
  ];

  for (const cred of candidates) {
    if (!cred.user || !cred.pass || !cred.secret) continue;
    const userMatch = timingSafeCompare(username, cred.user);
    const passMatch = timingSafeCompare(password, cred.pass);
    const secretMatch = timingSafeCompare(secretKey, cred.secret);
    if (userMatch && passMatch && secretMatch) {
      return true;
    }
  }

  return false;
}

export async function signUserToken(userId: string, username: string): Promise<string> {
  return new SignJWT({ sub: userId, username, role: "participant" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("24h")
    .sign(getJwtSecretBytes());
}

export async function signAdminToken(username: string): Promise<string> {
  return new SignJWT({ sub: "master-admin", username, role: "admin" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("24h")
    .sign(getAdminJwtSecretBytes());
}

export async function verifyUserToken(token: string): Promise<{ userId: string } | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecretBytes());
    if (payload.role !== "participant" || typeof payload.sub !== "string") {
      return null;
    }
    return { userId: payload.sub };
  } catch {
    return null;
  }
}

export async function verifyAdminToken(token: string): Promise<boolean> {
  try {
    const { payload } = await jwtVerify(token, getAdminJwtSecretBytes());
    return payload.role === "admin" && payload.sub === "master-admin";
  } catch {
    return false;
  }
}

export async function getAuthenticatedParticipant(): Promise<{
  user: ParticipantProfile | null;
  statusReason?: UserStatus | "UNAUTHENTICATED";
}> {
  const cookieStore = cookies();
  const token = cookieStore.get(USER_COOKIE_NAME)?.value;
  if (!token) {
    return { user: null, statusReason: "UNAUTHENTICATED" };
  }

  const parsed = await verifyUserToken(token);
  if (!parsed) {
    return { user: null, statusReason: "UNAUTHENTICATED" };
  }

  const pool = getPool();
  const res = await pool.query<{
    id: string;
    team_name: string;
    participant_names: string;
    college: string;
    username: string;
    status: UserStatus;
    cash_balance: string;
    starting_capital: string;
    created_at: Date;
  }>(
    `SELECT id, team_name, participant_names, college, username, status, cash_balance, starting_capital, created_at
     FROM users
     WHERE id = $1`,
    [parsed.userId]
  );

  if (res.rows.length === 0) {
    return { user: null, statusReason: "UNAUTHENTICATED" };
  }

  const row = res.rows[0];
  if (row.status !== "APPROVED") {
    return { user: null, statusReason: row.status };
  }

  return {
    user: {
      id: row.id,
      team_name: row.team_name,
      participant_names: row.participant_names,
      college: row.college,
      username: row.username,
      status: row.status,
      cash_balance: Number(row.cash_balance),
      starting_capital: Number(row.starting_capital),
      created_at: row.created_at.toISOString(),
    },
  };
}

export async function isAdminAuthenticated(request?: Request): Promise<boolean> {
  if (request) {
    const headerSecret = request.headers.get("x-admin-secret");
    if (headerSecret) {
      for (const expectedSecret of [
        process.env.ADMIN_SECRET_KEY,
        process.env.ADMIN_2_SECRET_KEY,
      ]) {
        if (expectedSecret && timingSafeCompare(headerSecret, expectedSecret)) {
          return true;
        }
      }
    }
  }

  const cookieStore = cookies();
  const token = cookieStore.get(ADMIN_COOKIE_NAME)?.value;
  if (!token) return false;
  return verifyAdminToken(token);
}
