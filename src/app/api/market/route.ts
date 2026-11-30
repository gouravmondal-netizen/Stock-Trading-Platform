import { NextResponse } from "next/server";
import {
  getNewsFlashes,
  getStocks,
  getSystemSettings,
  runMarketTickIfNeeded,
} from "@/lib/market-engine";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await runMarketTickIfNeeded();
    const [settings, stocks, news] = await Promise.all([
      getSystemSettings(),
      getStocks(),
      getNewsFlashes(25),
    ]);

    return NextResponse.json({ settings, stocks, news });
  } catch (error) {
    console.error("Market snapshot error:", error);
    return NextResponse.json(
      { error: "Unable to load market data." },
      { status: 500 }
    );
  }
}
