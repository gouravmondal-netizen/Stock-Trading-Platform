import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { getAdminTeamsWithStandings } from "@/lib/admin-queries";

export const dynamic = "force-dynamic";

function escapeCsv(val: string | number): string {
  const raw = String(val);
  const safe =
    typeof val === "string" && /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (safe.includes(",") || safe.includes('"') || safe.includes("\n") || safe.includes("\r")) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export async function GET(request: Request) {
  if (!(await isAdminAuthenticated(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const standings = await getAdminTeamsWithStandings();
    const header = [
      "Rank",
      "Team Name",
      "Participants",
      "College/Organization",
      "Email/Username",
      "Status",
      "Starting Capital (INR)",
      "Cash Balance (INR)",
      "Portfolio Value (INR)",
      "Total Net Worth (INR)",
      "Return (%)",
      "Trades Executed",
      "Registered At",
    ].join(",");

    const rows = standings.map((t, index) =>
      [
        index + 1,
        escapeCsv(t.team_name),
        escapeCsv(t.participant_names),
        escapeCsv(t.college),
        escapeCsv(t.username),
        escapeCsv(t.status),
        t.starting_capital.toFixed(2),
        t.cash_balance.toFixed(2),
        t.portfolio_value.toFixed(2),
        t.total_net_worth.toFixed(2),
        t.return_pct.toFixed(2),
        t.trade_count,
        escapeCsv(t.created_at),
      ].join(",")
    );

    const csv = [header, ...rows].join("\r\n");
    const stamp = new Date().toISOString().slice(0, 10);

    return new Response(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="fest-judges-standings-${stamp}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("CSV export error:", error);
    return NextResponse.json(
      { error: "Failed to export standings CSV." },
      { status: 500 }
    );
  }
}
