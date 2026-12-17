import { NextResponse } from "next/server";
import { getStockPriceHistory } from "@/lib/market-engine";

export const dynamic = "force-dynamic";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  _request: Request,
  context: { params: { id: string } }
) {
  try {
    const stockId = context.params.id;
    if (!stockId || !UUID_REGEX.test(stockId)) {
      return NextResponse.json({ error: "Valid Stock ID required." }, { status: 400 });
    }
    const points = await getStockPriceHistory(stockId, 200);
    return NextResponse.json({ points });
  } catch (error) {
    console.error("Failed to fetch stock price history:", error);
    return NextResponse.json(
      { error: "Unable to load price history." },
      { status: 500 }
    );
  }
}
