import DisplayClient from "@/components/DisplayClient";
import { getMarketSnapshot } from "@/lib/market-engine";

export const dynamic = "force-dynamic";

export default async function MarketDisplayPage() {
  const snapshot = await getMarketSnapshot();

  return (
    <DisplayClient
      initialSettings={snapshot.settings}
      initialStocks={snapshot.stocks}
      initialNews={snapshot.news}
    />
  );
}
