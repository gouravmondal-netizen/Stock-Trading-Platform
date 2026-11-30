import { NextResponse } from "next/server";
import { getAuthenticatedParticipant } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET() {
  const { user, statusReason } = await getAuthenticatedParticipant();
  if (!user) {
    return NextResponse.json(
      { error: "Unauthorized", reason: statusReason },
      { status: 401 }
    );
  }
  return NextResponse.json({ user });
}
