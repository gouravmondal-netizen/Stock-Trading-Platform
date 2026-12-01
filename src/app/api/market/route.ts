import { NextResponse } from "next/server";
import { getMarketSnapshot } from "@/lib/market-engine";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const snapshot = await getMarketSnapshot();
    return NextResponse.json(snapshot);
  } catch (error) {
    console.error("Market snapshot error:", error);
    return NextResponse.json(
      { error: "Unable to load market data." },
      { status: 500 }
    );
  }
}
