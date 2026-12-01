import { NextResponse } from "next/server";
import { getCachedRegistrationStatus } from "@/lib/market-engine";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const status = await getCachedRegistrationStatus();
    return NextResponse.json(status);
  } catch (error) {
    console.error("Failed to load registration status:", error);
    return NextResponse.json(
      { error: "Unable to load registration settings." },
      { status: 500 }
    );
  }
}
