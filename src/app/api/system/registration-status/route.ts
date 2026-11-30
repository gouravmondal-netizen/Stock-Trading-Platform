import { NextResponse } from "next/server";
import { getSystemSettings } from "@/lib/market-engine";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const settings = await getSystemSettings();
    return NextResponse.json({
      registration_state: settings.registration_state,
      registration_banner: settings.registration_banner,
      registration_closes_at: settings.registration_closes_at,
      default_starting_capital: settings.default_starting_capital,
    });
  } catch (error) {
    console.error("Failed to load registration status:", error);
    return NextResponse.json(
      { error: "Unable to load registration settings." },
      { status: 500 }
    );
  }
}
