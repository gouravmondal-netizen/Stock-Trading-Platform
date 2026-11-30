import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import {
  getActiveAndRecentShocks,
  getAdminTeamsWithStandings,
} from "@/lib/admin-queries";
import {
  getNewsFlashes,
  getStocks,
  getSystemSettings,
  runMarketTickIfNeeded,
} from "@/lib/market-engine";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!(await isAdminAuthenticated(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    await runMarketTickIfNeeded();
    const [settings, stocks, teams, news, shocks] = await Promise.all([
      getSystemSettings(),
      getStocks(),
      getAdminTeamsWithStandings(),
      getNewsFlashes(30),
      getActiveAndRecentShocks(),
    ]);

    return NextResponse.json({
      settings,
      stocks,
      teams,
      news,
      shocks,
    });
  } catch (error) {
    console.error("Admin overview error:", error);
    return NextResponse.json(
      { error: "Unable to load admin overview." },
      { status: 500 }
    );
  }
}
