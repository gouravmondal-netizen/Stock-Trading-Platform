import { redirect } from "next/navigation";
import { isAdminAuthenticated } from "@/lib/auth";
import {
  getActiveAndRecentShocks,
  getAdminTeamsWithStandings,
} from "@/lib/admin-queries";
import {
  getNewsFlashes,
  getStocks,
  getSystemSettings,
} from "@/lib/market-engine";
import AdminDashboard from "@/components/AdminDashboard";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const authed = await isAdminAuthenticated();
  if (!authed) {
    redirect("/admin/login");
  }

  const [settings, stocks, teams, news, shocks] = await Promise.all([
    getSystemSettings(),
    getStocks(),
    getAdminTeamsWithStandings(),
    getNewsFlashes(30),
    getActiveAndRecentShocks(),
  ]);

  return (
    <AdminDashboard
      initialSettings={settings}
      initialStocks={stocks}
      initialTeams={teams}
      initialNews={news}
      initialShocks={shocks}
    />
  );
}
