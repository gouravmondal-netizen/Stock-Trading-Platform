import Link from "next/link";
import {
  Activity,
  ArrowRight,
  Lock,
  Monitor,
  ShieldCheck,
  TrendingUp,
  UserPlus,
  LogIn,
} from "lucide-react";
import { getAuthenticatedParticipant } from "@/lib/auth";
import { getSystemSettings } from "@/lib/market-engine";
import { formatINR } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  let regState: "OPEN" | "APPROVAL_REQUIRED" | "CLOSED" = "CLOSED";
  let marketState: "WAITING" | "ACTIVE" | "PAUSED" | "ENDED" = "WAITING";
  let defaultCap = 1000000;
  let displayEnabled = true;
  let dbReady = true;

  try {
    const settings = await getSystemSettings();
    regState = settings.registration_state;
    marketState = settings.market_state;
    defaultCap = settings.default_starting_capital;
    displayEnabled = settings.display_enabled;
  } catch {
    dbReady = false;
  }

  let loggedInTeam: string | null = null;
  if (dbReady) {
    try {
      const { user } = await getAuthenticatedParticipant();
      loggedInTeam = user?.team_name ?? null;
    } catch {
      loggedInTeam = null;
    }
  }

  return (
    <main className="min-h-screen flex flex-col justify-between bg-[#07090e] relative overflow-hidden">
      {/* Subtle institutional grid background */}
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.04]"
        style={{
          backgroundImage:
            "linear-gradient(to right, #38bdf8 1px, transparent 1px), linear-gradient(to bottom, #38bdf8 1px, transparent 1px)",
          backgroundSize: "48px 48px",
        }}
      />

      <header className="relative z-10 border-b border-[#1e2738] bg-[#0d111a]/80 backdrop-blur">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
              <TrendingUp className="w-5 h-5" />
            </div>
            <div>
              <span className="font-mono font-bold tracking-wider text-slate-100 text-sm">
                MARKET RUSH
              </span>
              <span className="block text-[11px] text-slate-400">
                ASPIRE • BILLIONS • LIVE TRADING ROUND
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {displayEnabled && (
              <Link
                href="/display"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium text-cyan-300 hover:text-cyan-200 bg-cyan-500/10 border border-cyan-500/30 hover:border-cyan-400 transition-colors"
              >
                <Monitor className="w-3.5 h-3.5" />
                Live Market Display
              </Link>
            )}
            <Link
              href="/admin/login"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium text-slate-400 hover:text-slate-200 border border-[#1e2738] hover:border-slate-600 transition-colors"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Admin Desk
            </Link>
          </div>
        </div>
      </header>

      <section className="relative z-10 max-w-5xl mx-auto px-6 py-16 w-full">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#131926] border border-[#1e2738] text-xs font-mono text-cyan-400 mb-6">
          <Activity className="w-3.5 h-3.5" />
          <span>MARKET STATUS: {marketState}</span>
          <span className="text-slate-600">|</span>
          <span>
            REGISTRATIONS:{" "}
            <strong
              className={
                regState === "OPEN"
                  ? "text-emerald-400"
                  : regState === "APPROVAL_REQUIRED"
                  ? "text-amber-400"
                  : "text-rose-400"
              }
            >
              {regState}
            </strong>
          </span>
        </div>

        <h1 className="text-4xl sm:text-5xl font-bold tracking-tight text-slate-100 leading-tight max-w-3xl">
          The Live Equity &amp; Trading Floor
        </h1>
        <p className="mt-4 text-slate-400 text-base sm:text-lg max-w-2xl leading-relaxed">
          Deploy ₹10,00,000 in virtual capital across live equities. React to
          breaking market flashes, execute long and short positions in real
          time, and build the highest net worth before the closing bell.
        </p>

        {!dbReady && (
          <div className="mt-6 p-4 rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-200 text-sm">
            Database is not initialized yet. Run{" "}
            <code className="font-mono bg-black/40 px-1.5 py-0.5 rounded">
              npm run db:setup && npm run db:seed
            </code>{" "}
            after configuring{" "}
            <code className="font-mono bg-black/40 px-1.5 py-0.5 rounded">
              DATABASE_URL
            </code>
            .
          </div>
        )}

        <div className="mt-8 flex flex-wrap items-center gap-4">
          {loggedInTeam ? (
            <Link
              href="/terminal"
              className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm transition-colors"
            >
              Enter Trading Terminal ({loggedInTeam})
              <ArrowRight className="w-4 h-4" />
            </Link>
          ) : (
            <>
              <Link
                href="/register"
                className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm transition-colors"
              >
                <UserPlus className="w-4 h-4" />
                Team Registration
              </Link>
              <Link
                href="/login"
                className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-[#131926] hover:bg-[#1a2234] border border-[#1e2738] text-slate-100 font-semibold text-sm transition-colors"
              >
                <LogIn className="w-4 h-4" />
                Participant Login
              </Link>
            </>
          )}
        </div>

        <div className="mt-14 grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="p-5 rounded-xl bg-[#0d111a] border border-[#1e2738]">
            <div className="text-xs font-mono uppercase tracking-wider text-slate-400">
              SEED CAPITAL
            </div>
            <div className="mt-2 text-2xl font-mono font-bold text-slate-100 tabular-nums">
              {formatINR(defaultCap, 0)}
            </div>
            <p className="mt-2 text-xs text-slate-400">
              Credited automatically to your team terminal upon registration
              approval.
            </p>
          </div>

          <div className="p-5 rounded-xl bg-[#0d111a] border border-[#1e2738]">
            <div className="text-xs font-mono uppercase tracking-wider text-slate-400">
              BLIND TRADING FLOOR
            </div>
            <div className="mt-2 text-lg font-semibold text-slate-100 flex items-center gap-2">
              <Lock className="w-4 h-4 text-cyan-400" />
              Zero Public Standings
            </div>
            <p className="mt-2 text-xs text-slate-400">
              Competitor net worth and open positions remain strictly
              confidential until the closing bell.
            </p>
          </div>

          <div className="p-5 rounded-xl bg-[#0d111a] border border-[#1e2738]">
            <div className="text-xs font-mono uppercase tracking-wider text-slate-400">
              LIVE MARKET ENGINE
            </div>
            <div className="mt-2 text-lg font-semibold text-slate-100 flex items-center gap-2">
              <Activity className="w-4 h-4 text-emerald-400" />
              Instant Order Execution
            </div>
            <p className="mt-2 text-xs text-slate-400">
              Real-time price ticks, breaking news shocks, and split-second
              trade fills.
            </p>
          </div>
        </div>
      </section>

      <footer className="relative z-10 border-t border-[#1e2738] py-4 px-6 text-center text-xs text-slate-500 font-mono">
        MARKET RUSH • OFFICIAL LIVE TRADING ARENA • ALL TRADES FINAL
      </footer>
    </main>
  );
}
