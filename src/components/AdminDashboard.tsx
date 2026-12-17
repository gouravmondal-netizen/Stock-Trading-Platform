"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  Ban,
  Check,
  ChevronRight,
  Clock,
  Download,
  Edit3,
  Key,
  LogOut,
  Monitor,
  Newspaper,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Snowflake,
  Trash2,
  TrendingDown,
  TrendingUp,
  Trophy,
  UserPlus,
  Users,
  Volume2,
  X,
  Zap,
} from "lucide-react";
import { playCrashBuzzer } from "@/lib/crash-buzzer";
import { formatCountdown, formatINR, formatPct, formatTime } from "@/lib/format";
import type {
  AdminTeamDetails,
  AdminTeamRow,
  DisplayChartMode,
  MarketState,
  NewsFlash,
  NewsSentiment,
  PriceShockRecord,
  RegistrationState,
  ShockTargetType,
  Stock,
  SystemSettings,
} from "@/lib/types";

interface NewsDraftItem {
  title: string;
  body: string;
  sentiment: NewsSentiment;
  target_type: ShockTargetType;
  target_value: string;
  target_sectors: string[];
  shock_pct: string;
  duration_seconds: string;
  buzzer_delay_seconds: string;
}

function createEmptyNewsDraft(
  sentiment: NewsSentiment,
  shockPct: string,
  defaultTicker: string
): NewsDraftItem {
  return {
    title: "",
    body: "",
    sentiment,
    target_type: "NONE",
    target_value: defaultTicker,
    target_sectors: [],
    shock_pct: shockPct,
    duration_seconds: "15",
    buzzer_delay_seconds: "0",
  };
}

interface AdminDashboardProps {
  initialSettings: SystemSettings;
  initialStocks: Stock[];
  initialTeams: AdminTeamRow[];
  initialNews: NewsFlash[];
  initialShocks: PriceShockRecord[];
}

type AdminTab = "registration" | "market" | "news" | "judges";

export default function AdminDashboard({
  initialSettings,
  initialStocks,
  initialTeams,
  initialNews,
  initialShocks,
}: AdminDashboardProps) {
  const router = useRouter();
  const [tab, setTab] = useState<AdminTab>("registration");
  const [settings, setSettings] = useState<SystemSettings>(initialSettings);
  const [stocks, setStocks] = useState<Stock[]>(initialStocks);
  const [teams, setTeams] = useState<AdminTeamRow[]>(initialTeams);
  const [news, setNews] = useState<NewsFlash[]>(initialNews);
  const [shocks, setShocks] = useState<PriceShockRecord[]>(initialShocks);

  const [bannerMsg, setBannerMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Tab 1 controls
  const [regBannerDraft, setRegBannerDraft] = useState(
    initialSettings.registration_banner
  );
  const [capitalDraft, setCapitalDraft] = useState(
    String(initialSettings.default_starting_capital)
  );
  const [teamSearch, setTeamSearch] = useState("");
  const [showAddTeamModal, setShowAddTeamModal] = useState(false);
  const [newTeam, setNewTeam] = useState({
    team_name: "",
    participant_names: "",
    college: "",
    username: "",
    password: "",
    cash_balance: String(initialSettings.default_starting_capital),
  });

  // Per-user modals
  const [cashModalTeam, setCashModalTeam] = useState<AdminTeamRow | null>(null);
  const [cashEditValue, setCashEditValue] = useState("");
  const [pwModalTeam, setPwModalTeam] = useState<AdminTeamRow | null>(null);
  const [pwEditValue, setPwEditValue] = useState("");
  const [selectedTeamDetails, setSelectedTeamDetails] =
    useState<AdminTeamDetails | null>(null);
  const [loadingTeamDetails, setLoadingTeamDetails] = useState(false);

  // Tab 2 Stock controls
  const [newStock, setNewStock] = useState({
    ticker: "",
    name: "",
    sector: "",
    initial_price: "",
    volatility_pct: "1.5",
    allow_short: true,
  });
  const [editingStock, setEditingStock] = useState<Stock | null>(null);
  const [stockEditDraft, setStockEditDraft] = useState({
    name: "",
    sector: "",
    current_price: "",
    volatility_pct: "",
  });

  // Tab 3 News & Shock Engine
  const [newsDraft, setNewsDraft] = useState<NewsDraftItem>(() =>
    createEmptyNewsDraft("BULLISH", "12", initialStocks[0]?.ticker ?? "")
  );
  const [dualNewsDraft, setDualNewsDraft] = useState<{
    bullish: NewsDraftItem;
    bearish: NewsDraftItem;
  }>(() => ({
    bullish: createEmptyNewsDraft("BULLISH", "12", initialStocks[0]?.ticker ?? ""),
    bearish: createEmptyNewsDraft("BEARISH", "-12", initialStocks[0]?.ticker ?? ""),
  }));
  const [crashBuzzerDraft, setCrashBuzzerDraft] = useState({
    warning_seconds: "8",
    message: "MARKET CRASH WARNING — SHARP SELL-OFF IMMINENT",
    crash_pct: "-15",
    duration_seconds: "15",
    publish_news: true,
  });
  const [customCloseMinutes, setCustomCloseMinutes] = useState("10");
  const [customRoundMinutes, setCustomRoundMinutes] = useState("30");
  const [customRotateSec, setCustomRotateSec] = useState(
    String(initialSettings.display_rotate_seconds || 10)
  );
  const [customFlashWireSpeed, setCustomFlashWireSpeed] = useState(
    String(initialSettings.flash_wire_speed_seconds || 35)
  );
  const [nowMs, setNowMs] = useState(() => Date.now());

  const notify = (msg: string) => {
    setBannerMsg(msg);
    setErrorMsg(null);
    setTimeout(() => setBannerMsg(null), 4000);
  };

  const fail = (msg: string) => {
    setErrorMsg(msg);
    setBannerMsg(null);
  };

  const refreshOverview = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/overview", { cache: "no-store" });
      if (res.status === 401) {
        router.push("/admin/login");
        return;
      }
      if (!res.ok) return;
      const data = await res.json();
      setSettings(data.settings);
      setStocks(data.stocks);
      setTeams(data.teams);
      setNews(data.news);
      setShocks(data.shocks);
    } catch {
      // Ignore transient poll error
    }
  }, [router]);

  useEffect(() => {
    const timer = setInterval(refreshOverview, 3000);
    return () => clearInterval(timer);
  }, [refreshOverview]);

  useEffect(() => {
    const roundTarget = settings.round_ends_at
      ? new Date(settings.round_ends_at).getTime()
      : 0;
    const regTarget = settings.registration_closes_at
      ? new Date(settings.registration_closes_at).getTime()
      : 0;
    const maxTarget = Math.max(
      Number.isFinite(roundTarget) ? roundTarget : 0,
      Number.isFinite(regTarget) ? regTarget : 0
    );
    if (maxTarget <= Date.now()) return;

    setNowMs(Date.now());
    const t = setInterval(() => {
      const curr = Date.now();
      setNowMs(curr);
      if (curr >= maxTarget + 1000) clearInterval(t);
    }, 1000);
    return () => clearInterval(t);
  }, [settings.round_ends_at, settings.registration_closes_at]);

  async function patchSettings(payload: Record<string, unknown>, message: string) {
    setBusy(true);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        fail(data.error || "Failed to update settings.");
        return;
      }
      setSettings(data.settings);
      notify(message);
    } finally {
      setBusy(false);
    }
  }

  async function handleTeamAction(
    teamId: string,
    payload: Record<string, unknown>,
    message: string
  ) {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/teams/${teamId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        fail(data.error || "Team update failed.");
        return;
      }
      if (payload.action === "RESET_DEFAULT" && selectedTeamDetails?.team.id === teamId) {
        setSelectedTeamDetails(null);
      }
      await refreshOverview();
      notify(message);
    } finally {
      setBusy(false);
    }
  }

  async function handleManualAddTeam(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch("/api/admin/teams", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...newTeam,
          cash_balance: Number(newTeam.cash_balance),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        fail(data.error || "Failed to add team.");
        return;
      }
      setShowAddTeamModal(false);
      setNewTeam({
        team_name: "",
        participant_names: "",
        college: "",
        username: "",
        password: "",
        cash_balance: String(settings.default_starting_capital),
      });
      await refreshOverview();
      notify("Team added and immediately approved.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateStock(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch("/api/admin/stocks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ticker: newStock.ticker,
          name: newStock.name,
          sector: newStock.sector,
          initial_price: Number(newStock.initial_price),
          volatility_pct: Number(newStock.volatility_pct),
          allow_short: newStock.allow_short,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        fail(data.error || "Failed to create stock.");
        return;
      }
      setNewStock({
        ticker: "",
        name: "",
        sector: "",
        initial_price: "",
        volatility_pct: "1.5",
        allow_short: true,
      });
      await refreshOverview();
      notify("New stock listed on the exchange.");
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleFreeze(stock: Stock) {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/stocks/${stock.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_frozen: !stock.is_frozen }),
      });
      if (!res.ok) {
        fail("Failed to toggle circuit breaker.");
        return;
      }
      await refreshOverview();
      notify(
        `${stock.ticker} ${!stock.is_frozen ? "FROZEN (Circuit Breaker ON)" : "UNFROZEN (Trading Resumed)"}.`
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleStockShort(stock: Stock) {
    setBusy(true);
    try {
      const nextAllowShort = !stock.allow_short;
      const res = await fetch(`/api/admin/stocks/${stock.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ allow_short: nextAllowShort }),
      });
      if (!res.ok) {
        fail("Failed to update stock short-selling permission.");
        return;
      }
      await refreshOverview();
      notify(
        `Short-selling ${nextAllowShort ? "ENABLED" : "DISABLED"} for ${stock.ticker}.`
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveStockEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingStock) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/stocks/${editingStock.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: stockEditDraft.name,
          sector: stockEditDraft.sector,
          current_price: Number(stockEditDraft.current_price),
          volatility_pct: Number(stockEditDraft.volatility_pct),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        fail(data.error || "Failed to update stock.");
        return;
      }
      setEditingStock(null);
      await refreshOverview();
      notify(`Updated ${editingStock.ticker}.`);
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteStock(stock: Stock) {
    if (!confirm(`Delete ${stock.ticker} (${stock.name})? This removes its open holdings/orders.`)) {
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/stocks/${stock.id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        fail("Failed to delete stock.");
        return;
      }
      await refreshOverview();
      notify(`Deleted ${stock.ticker}.`);
    } finally {
      setBusy(false);
    }
  }

  function buildNewsPayload(draft: NewsDraftItem) {
    return {
      ...draft,
      target_value:
        draft.target_type === "SECTOR"
          ? draft.target_sectors.join(", ")
          : draft.target_value,
      shock_pct: Number(draft.shock_pct),
      duration_seconds: Number(draft.duration_seconds),
      buzzer_delay_seconds: Number(draft.buzzer_delay_seconds || 0),
    };
  }

  async function handlePublishNews(e: React.FormEvent) {
    e.preventDefault();
    if (newsDraft.target_type === "SECTOR" && newsDraft.target_sectors.length === 0) {
      fail("Please select at least one sector for a sector shock.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/admin/news", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildNewsPayload(newsDraft)),
      });
      const data = await res.json();
      if (!res.ok) {
        fail(data.error || "Failed to publish news flash.");
        return;
      }
      setNewsDraft((prev) => ({ ...prev, title: "", body: "" }));
      await refreshOverview();
      notify(
        data.shocksQueued > 0
          ? `News flash broadcast! Smooth price shock queued on ${data.shocksQueued} stock(s).`
          : "News flash broadcast to all participant terminals."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handlePublishDualNews(e: React.FormEvent) {
    e.preventDefault();
    const entries: Array<[string, NewsDraftItem]> = [
      ["Bullish", dualNewsDraft.bullish],
      ["Bearish", dualNewsDraft.bearish],
    ];
    for (const [label, draft] of entries) {
      if (!draft.title.trim()) {
        fail(`${label} headline is required to publish both flashes together.`);
        return;
      }
      if (draft.target_type === "SECTOR" && draft.target_sectors.length === 0) {
        fail(`Please select at least one sector for the ${label} shock.`);
        return;
      }
    }

    setBusy(true);
    try {
      const res = await fetch("/api/admin/news", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: [
            buildNewsPayload(dualNewsDraft.bullish),
            buildNewsPayload(dualNewsDraft.bearish),
          ],
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        fail(data.error || "Failed to publish Bullish & Bearish flashes.");
        return;
      }
      setDualNewsDraft((prev) => ({
        bullish: { ...prev.bullish, title: "", body: "" },
        bearish: { ...prev.bearish, title: "", body: "" },
      }));
      await refreshOverview();
      notify(
        data.shocksQueued > 0
          ? `Broadcast BOTH Bullish & Bearish flashes! Smooth price shock queued on ${data.shocksQueued} stock(s).`
          : "Broadcast BOTH Bullish & Bearish flashes to all participant terminals."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleResetNews() {
    if (!confirm("Clear all published news flashes from all terminals?")) {
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/admin/news", { method: "DELETE" });
      if (!res.ok) {
        fail("Failed to reset news feed.");
        return;
      }
      await refreshOverview();
      notify("All news flashes cleared.");
    } finally {
      setBusy(false);
    }
  }

  async function openTeamDetails(teamId: string) {
    setLoadingTeamDetails(true);
    try {
      const res = await fetch(`/api/admin/teams/${teamId}`, {
        cache: "no-store",
      });
      if (res.status === 401) {
        router.push("/admin/login");
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        fail(data.error || "Failed to load team trading details.");
        return;
      }
      setSelectedTeamDetails(data);
    } catch {
      fail("Network error loading team trading details.");
    } finally {
      setLoadingTeamDetails(false);
    }
  }

  async function handleMarketUtility(action: "MANUAL_TICK" | "RESET_PRICES") {
    if (
      action === "RESET_PRICES" &&
      !confirm("Reset all stock prices back to their initial prices?")
    ) {
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/admin/market-action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      if (!res.ok) {
        fail("Market action failed.");
        return;
      }
      await refreshOverview();
      notify(
        action === "MANUAL_TICK"
          ? "Manual market tick executed."
          : "All stock prices reset to initial values."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleTriggerCrashBuzzer(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const crashPct = Number(crashBuzzerDraft.crash_pct);
      const warningSec = Number(crashBuzzerDraft.warning_seconds);
      const res = await fetch("/api/admin/market-action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "TRIGGER_CRASH_BUZZER",
          warning_seconds: warningSec,
          message: crashBuzzerDraft.message,
          crash_pct: crashPct,
          duration_seconds: Number(crashBuzzerDraft.duration_seconds),
          publish_news: crashBuzzerDraft.publish_news,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        fail(data.error || "Failed to trigger crash buzzer.");
        return;
      }
      await refreshOverview();
      notify(
        data.shocks_queued > 0
          ? `Crash buzzer sounded (${data.warning_seconds}s countdown) -> ${crashPct}% market crash armed across ${data.shocks_queued} stocks.`
          : `Crash warning buzzer sounded on all participant terminals (${data.warning_seconds}s countdown).`
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleClearCrashBuzzer() {
    setBusy(true);
    try {
      const res = await fetch("/api/admin/market-action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "CLEAR_CRASH_BUZZER" }),
      });
      if (!res.ok) {
        fail("Failed to clear crash alert.");
        return;
      }
      await refreshOverview();
      notify("Crash warning alert cleared.");
    } finally {
      setBusy(false);
    }
  }

  async function handleAdminLogout() {
    await fetch("/api/admin/logout", { method: "POST" });
    router.push("/admin/login");
    router.refresh();
  }

  const sectors = useMemo(
    () => Array.from(new Set(stocks.map((s) => s.sector))).sort(),
    [stocks]
  );

  const filteredTeams = useMemo(() => {
    const q = teamSearch.trim().toLowerCase();
    if (!q) return teams;
    return teams.filter(
      (t) =>
        t.team_name.toLowerCase().includes(q) ||
        t.participant_names.toLowerCase().includes(q) ||
        t.college.toLowerCase().includes(q) ||
        t.username.toLowerCase().includes(q)
    );
  }, [teams, teamSearch]);

  const pendingCount = teams.filter((t) => t.status === "PENDING").length;

  const updateNewsTargetType = (
    prev: NewsDraftItem,
    tt: ShockTargetType
  ): NewsDraftItem => ({
    ...prev,
    target_type: tt,
    target_value: tt === "STOCK" ? stocks[0]?.ticker ?? "" : "",
    target_sectors:
      tt === "SECTOR"
        ? prev.target_sectors.length > 0
          ? prev.target_sectors
          : sectors[0]
          ? [sectors[0]]
          : []
        : prev.target_sectors,
  });

  const renderShockTargetFields = (
    draft: NewsDraftItem,
    updateDraft: (updater: (prev: NewsDraftItem) => NewsDraftItem) => void,
    quickPresets: number[],
    syncSentimentWithPreset = false
  ) => {
    if (draft.target_type === "NONE") return null;
    return (
      <div className="rounded-lg bg-[#07090e] border border-[#1e2738] p-3.5 space-y-3">
        {draft.target_type === "STOCK" && (
          <div>
            <label className="block text-[11px] font-mono text-slate-400 mb-1">
              Select Target Stock
            </label>
            <select
              value={draft.target_value}
              onChange={(e) =>
                updateDraft((p) => ({
                  ...p,
                  target_value: e.target.value,
                }))
              }
              className="w-full rounded bg-[#0d111a] border border-[#1e2738] px-3 py-2 text-xs font-mono text-slate-100"
            >
              {stocks.map((s) => (
                <option key={s.id} value={s.ticker}>
                  {s.ticker} — {s.name} ({formatINR(s.current_price)})
                </option>
              ))}
            </select>
          </div>
        )}

        {draft.target_type === "SECTOR" && (
          <div>
            <div className="flex items-center justify-between gap-2 mb-2">
              <label className="block text-[11px] font-mono text-slate-400">
                Select Target Sectors ({draft.target_sectors.length})
              </label>
              <div className="flex items-center gap-2 text-[10px] font-mono">
                <button
                  type="button"
                  onClick={() =>
                    updateDraft((p) => ({
                      ...p,
                      target_sectors: [...sectors],
                    }))
                  }
                  className="text-cyan-400 hover:text-cyan-300"
                >
                  Select All
                </button>
                <span className="text-slate-600">|</span>
                <button
                  type="button"
                  onClick={() =>
                    updateDraft((p) => ({
                      ...p,
                      target_sectors: [],
                    }))
                  }
                  className="text-slate-400 hover:text-slate-200"
                >
                  Clear
                </button>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {sectors.map((sec) => {
                const selected = draft.target_sectors.includes(sec);
                const count = stocks.filter((s) => s.sector === sec).length;
                return (
                  <button
                    key={sec}
                    type="button"
                    onClick={() =>
                      updateDraft((p) => ({
                        ...p,
                        target_sectors: selected
                          ? p.target_sectors.filter((item) => item !== sec)
                          : [...p.target_sectors, sec],
                      }))
                    }
                    className={`px-2.5 py-1.5 rounded-md text-xs font-mono border transition-colors ${
                      selected
                        ? "bg-amber-500/20 text-amber-300 border-amber-500/50 font-semibold"
                        : "bg-[#0d111a] text-slate-400 border-[#1e2738] hover:text-slate-200"
                    }`}
                  >
                    {sec} ({count})
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] font-mono text-slate-400 mb-1">
              Shock Impact (%)
            </label>
            <input
              type="number"
              step="0.5"
              min={-90}
              max={200}
              value={draft.shock_pct}
              onChange={(e) =>
                updateDraft((p) => ({
                  ...p,
                  shock_pct: e.target.value,
                }))
              }
              className="w-full rounded bg-[#0d111a] border border-[#1e2738] px-3 py-2 text-xs font-mono text-slate-100"
            />
          </div>
          <div>
            <label className="block text-[11px] font-mono text-slate-400 mb-1">
              Interpolation (Seconds)
            </label>
            <input
              type="number"
              min={2}
              max={120}
              value={draft.duration_seconds}
              onChange={(e) =>
                updateDraft((p) => ({
                  ...p,
                  duration_seconds: e.target.value,
                }))
              }
              className="w-full rounded bg-[#0d111a] border border-[#1e2738] px-3 py-2 text-xs font-mono text-slate-100"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {quickPresets.map((pct) => (
            <button
              key={pct}
              type="button"
              onClick={() =>
                updateDraft((p) => ({
                  ...p,
                  shock_pct: String(pct),
                  sentiment: syncSentimentWithPreset
                    ? pct >= 0
                      ? "BULLISH"
                      : "BEARISH"
                    : p.sentiment,
                }))
              }
              className={`px-2.5 py-1 rounded text-[11px] font-mono border ${
                pct >= 0
                  ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/30"
                  : "bg-rose-500/10 text-rose-400 border-rose-500/30"
              }`}
            >
              {pct > 0 ? `+${pct}%` : `${pct}%`}
            </button>
          ))}
        </div>

        {Number(draft.shock_pct) < 0 && (
          <div className="pt-2 border-t border-[#1e2738] space-y-2">
            <label className="block text-[11px] font-mono text-rose-300 flex items-center gap-1.5">
              <Volume2 className="w-3.5 h-3.5" />
              Pre-Crash Warning Buzzer Timer (Seconds Before Drop)
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="number"
                min={0}
                max={120}
                value={draft.buzzer_delay_seconds}
                onChange={(e) =>
                  updateDraft((p) => ({
                    ...p,
                    buzzer_delay_seconds: e.target.value,
                  }))
                }
                placeholder="0 = Off"
                className="w-24 rounded bg-[#0d111a] border border-rose-500/30 px-2.5 py-1.5 text-xs font-mono text-slate-100"
              />
              {[0, 5, 8, 15, 30].map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() =>
                    updateDraft((p) => ({
                      ...p,
                      buzzer_delay_seconds: String(sec),
                    }))
                  }
                  className={`px-2 py-1 rounded text-[11px] font-mono border ${
                    Number(draft.buzzer_delay_seconds) === sec
                      ? "bg-rose-500/20 text-rose-200 border-rose-400"
                      : "bg-[#0d111a] text-slate-400 border-[#1e2738] hover:text-slate-200"
                  }`}
                >
                  {sec === 0 ? "Off" : `${sec}s`}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-[#07090e] text-slate-200 flex flex-col">
      {/* Top Admin Bar */}
      <header className="border-b border-[#1e2738] bg-[#0d111a] px-6 py-3">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-mono font-bold text-sm text-slate-100 tracking-wider">
                MASTER ADMIN CONTROL PANEL
              </h1>
              <div className="text-[11px] font-mono text-slate-400 flex items-center gap-2">
                <span>
                  REG:{" "}
                  <strong className="text-cyan-400">
                    {settings.registration_state}
                  </strong>
                </span>
                <span>•</span>
                <span>
                  MARKET:{" "}
                  <strong
                    className={
                      settings.market_state === "ACTIVE"
                        ? "text-emerald-400"
                        : settings.market_state === "PAUSED"
                        ? "text-amber-400"
                        : "text-rose-400"
                    }
                  >
                    {settings.market_state}
                  </strong>
                </span>
                <span>•</span>
                <span>TEAMS: {teams.length}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              onClick={refreshOverview}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#131926] border border-[#1e2738] hover:border-slate-500 text-xs font-mono text-slate-300"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Sync
            </button>
            <button
              onClick={handleAdminLogout}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/10 border border-rose-500/30 hover:bg-rose-500/20 text-xs font-mono text-rose-300"
            >
              <LogOut className="w-3.5 h-3.5" />
              Lock Admin
            </button>
          </div>
        </div>
      </header>

      {/* Navigation Tabs */}
      <div className="border-b border-[#1e2738] bg-[#0a0e17] px-6">
        <div className="max-w-7xl mx-auto flex overflow-x-auto gap-2">
          {[
            {
              id: "registration" as const,
              label: `Registration & Users (${teams.length})`,
              badge: pendingCount > 0 ? `${pendingCount} pending` : null,
              icon: Users,
            },
            {
              id: "market" as const,
              label: "Market & Round Lifecycle",
              badge: settings.market_state,
              icon: Activity,
            },
            {
              id: "news" as const,
              label: "News & Price Shock Engine",
              badge: null,
              icon: Zap,
            },
            {
              id: "judges" as const,
              label: "Private Judges' Evaluation & Export",
              badge: "CONFIDENTIAL",
              icon: Trophy,
            },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className={`px-4 py-3.5 text-xs font-mono font-semibold border-b-2 whitespace-nowrap flex items-center gap-2 transition-colors ${
                  active
                    ? "border-amber-400 text-amber-300"
                    : "border-transparent text-slate-400 hover:text-slate-200"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
                {item.badge && (
                  <span className="px-1.5 py-0.5 rounded bg-[#131926] border border-[#1e2738] text-[10px] text-cyan-300">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Feedback Banner */}
      {(bannerMsg || errorMsg) && (
        <div className="max-w-7xl w-full mx-auto px-6 pt-4">
          <div
            className={`rounded-lg px-4 py-2.5 text-xs font-mono border ${
              errorMsg
                ? "bg-rose-500/10 border-rose-500/40 text-rose-300"
                : "bg-emerald-500/10 border-emerald-500/40 text-emerald-300"
            }`}
          >
            {errorMsg || bannerMsg}
          </div>
        </div>
      )}

      {/* Tab Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-6 space-y-6">
        {/* TAB 1: REGISTRATION & USER MANAGEMENT */}
        {tab === "registration" && (
          <>
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {/* Registration Window Mode */}
              <div className="rounded-xl bg-[#0d111a] border border-[#1e2738] p-5">
                <h2 className="text-xs font-mono uppercase tracking-wider text-slate-400 mb-3">
                  Registration Window Mode
                </h2>
                <div className="grid grid-cols-3 gap-2">
                  {(["OPEN", "APPROVAL_REQUIRED", "CLOSED"] as RegistrationState[]).map(
                    (mode) => (
                      <button
                        key={mode}
                        disabled={busy}
                        onClick={() =>
                          patchSettings(
                            { registration_state: mode },
                            `Registration mode set to ${mode}.`
                          )
                        }
                        className={`py-2.5 px-2 rounded-lg text-[11px] font-mono font-bold border transition-colors ${
                          settings.registration_state === mode
                            ? mode === "OPEN"
                              ? "bg-emerald-500 text-slate-950 border-emerald-400"
                              : mode === "APPROVAL_REQUIRED"
                              ? "bg-amber-500 text-slate-950 border-amber-400"
                              : "bg-rose-500 text-white border-rose-400"
                            : "bg-[#07090e] text-slate-400 border-[#1e2738] hover:text-slate-200"
                        }`}
                      >
                        {mode === "APPROVAL_REQUIRED" ? "APPROVAL" : mode}
                      </button>
                    )
                  )}
                </div>

                <div className="mt-4">
                  <label className="block text-[11px] font-mono text-slate-400 mb-1">
                    Closed Window Banner Text
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={regBannerDraft}
                      onChange={(e) => setRegBannerDraft(e.target.value)}
                      className="flex-1 rounded-lg bg-[#07090e] border border-[#1e2738] px-3 py-1.5 text-xs text-slate-200"
                    />
                    <button
                      disabled={busy}
                      onClick={() =>
                        patchSettings(
                          { registration_banner: regBannerDraft },
                          "Updated registration banner."
                        )
                      }
                      className="px-3 py-1.5 rounded-lg bg-[#131926] border border-[#1e2738] hover:border-cyan-500 text-xs font-mono text-cyan-300"
                    >
                      Save
                    </button>
                  </div>
                </div>
              </div>

              {/* Auto-Close Timer */}
              <div className="rounded-xl bg-[#0d111a] border border-[#1e2738] p-5">
                <h2 className="text-xs font-mono uppercase tracking-wider text-slate-400 mb-3 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-amber-400" />
                  Auto-Close Countdown Timer
                </h2>
                <div className="text-xs font-mono text-slate-300 mb-3 flex flex-wrap items-center justify-between gap-2">
                  {settings.registration_closes_at ? (
                    <>
                      <span>
                        Closes at:{" "}
                        <strong className="text-amber-300">
                          {new Date(settings.registration_closes_at).toLocaleString()}
                        </strong>
                      </span>
                      {new Date(settings.registration_closes_at).getTime() > nowMs && (
                        <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-300 font-bold tabular-nums">
                          {formatCountdown(
                            Math.ceil(
                              (new Date(settings.registration_closes_at).getTime() - nowMs) /
                                1000
                            )
                          )}
                        </span>
                      )}
                    </>
                  ) : (
                    <span className="text-slate-500">No countdown timer active</span>
                  )}
                </div>
                <div className="flex flex-wrap gap-2 mb-2.5">
                  {[5, 15, 30, 60].map((mins) => (
                    <button
                      key={mins}
                      disabled={busy}
                      onClick={() =>
                        patchSettings(
                          { close_in_minutes: mins },
                          `Registration will auto-close in ${mins} minutes.`
                        )
                      }
                      className="px-3 py-1.5 rounded-lg bg-[#131926] border border-[#1e2738] hover:border-amber-400 text-xs font-mono text-slate-200"
                    >
                      {mins}m
                    </button>
                  ))}
                  <button
                    disabled={busy}
                    onClick={() =>
                      patchSettings(
                        { registration_closes_at: null },
                        "Cleared auto-close timer."
                      )
                    }
                    className="px-3 py-1.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs font-mono text-rose-300"
                  >
                    Clear Timer
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    max={1440}
                    value={customCloseMinutes}
                    onChange={(e) => setCustomCloseMinutes(e.target.value)}
                    placeholder="Custom mins"
                    className="w-28 rounded-lg bg-[#07090e] border border-[#1e2738] px-3 py-1.5 text-xs font-mono text-slate-100"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      const mins = Number(customCloseMinutes);
                      if (!Number.isFinite(mins) || mins <= 0) {
                        fail("Enter a valid positive number of minutes.");
                        return;
                      }
                      patchSettings(
                        { close_in_minutes: mins },
                        `Registration will auto-close in ${mins} minute(s).`
                      );
                    }}
                    className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-mono font-bold text-xs"
                  >
                    Set Custom Timer
                  </button>
                </div>
              </div>

              {/* Default Starting Capital */}
              <div className="rounded-xl bg-[#0d111a] border border-[#1e2738] p-5">
                <h2 className="text-xs font-mono uppercase tracking-wider text-slate-400 mb-3">
                  Default Starting Capital (₹)
                </h2>
                <div className="flex gap-2">
                  <input
                    type="number"
                    min={0}
                    step={10000}
                    value={capitalDraft}
                    onChange={(e) => setCapitalDraft(e.target.value)}
                    className="flex-1 rounded-lg bg-[#07090e] border border-[#1e2738] px-3 py-2 text-sm font-mono text-slate-100"
                  />
                  <button
                    disabled={busy}
                    onClick={() =>
                      patchSettings(
                        { default_starting_capital: Number(capitalDraft) },
                        `Default starting capital updated to ${formatINR(Number(capitalDraft))}.`
                      )
                    }
                    className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-mono font-bold text-xs"
                  >
                    Update
                  </button>
                </div>
                <p className="text-[11px] text-slate-400 mt-3">
                  Applies to new team signups and defaults in Manual Add Team.
                </p>
              </div>
            </div>

            {/* Teams Management Table */}
            <div className="rounded-xl bg-[#0d111a] border border-[#1e2738] overflow-hidden">
              <div className="p-4 border-b border-[#1e2738] flex flex-wrap items-center justify-between gap-3">
                <div className="relative flex-1 min-w-[220px] max-w-md">
                  <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={teamSearch}
                    onChange={(e) => setTeamSearch(e.target.value)}
                    placeholder="Search team name, participant, college, email..."
                    className="w-full rounded-lg bg-[#07090e] border border-[#1e2738] pl-9 pr-3 py-2 text-xs text-slate-200 placeholder-slate-500"
                  />
                </div>
                <button
                  onClick={() => {
                    setNewTeam((p) => ({
                      ...p,
                      cash_balance: String(settings.default_starting_capital),
                    }));
                    setShowAddTeamModal(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-mono font-bold text-xs"
                >
                  <UserPlus className="w-4 h-4" />
                  Manual Add Team
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-[#07090e] text-slate-400 font-mono uppercase text-[10px]">
                    <tr>
                      <th className="px-4 py-3">Team / College</th>
                      <th className="px-3 py-3">Email / Username</th>
                      <th className="px-3 py-3">Status</th>
                      <th className="px-3 py-3 text-right">Cash Balance</th>
                      <th className="px-3 py-3 text-right">Portfolio</th>
                      <th className="px-3 py-3 text-right">Net Worth</th>
                      <th className="px-4 py-3 text-right">Admin Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1e2738]/70">
                    {filteredTeams.length === 0 ? (
                      <tr>
                        <td
                          colSpan={7}
                          className="px-4 py-8 text-center text-slate-500"
                        >
                          No teams registered yet.
                        </td>
                      </tr>
                    ) : (
                      filteredTeams.map((t) => (
                        <tr key={t.id} className="hover:bg-[#131926]/40">
                          <td className="px-4 py-3">
                            <div className="font-semibold text-slate-100">
                              {t.team_name}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              {t.participant_names} • {t.college}
                            </div>
                          </td>
                          <td className="px-3 py-3 font-mono text-slate-300">
                            {t.username}
                          </td>
                          <td className="px-3 py-3">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${
                                t.status === "APPROVED"
                                  ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                                  : t.status === "PENDING"
                                  ? "bg-amber-500/15 text-amber-300 border-amber-500/30"
                                  : "bg-rose-500/15 text-rose-400 border-rose-500/30"
                              }`}
                            >
                              {t.status}
                            </span>
                          </td>
                          <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-200">
                            {formatINR(t.cash_balance)}
                          </td>
                          <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-300">
                            {formatINR(t.portfolio_value)}
                          </td>
                          <td className="px-3 py-3 text-right font-mono tabular-nums font-bold text-cyan-300">
                            {formatINR(t.total_net_worth)}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              {t.status !== "APPROVED" && (
                                <button
                                  onClick={() =>
                                    handleTeamAction(
                                      t.id,
                                      { action: "APPROVE" },
                                      `Approved ${t.team_name}.`
                                    )
                                  }
                                  title="Approve Team"
                                  className="p-1.5 rounded bg-emerald-500/15 hover:bg-emerald-500/30 text-emerald-400"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                </button>
                              )}
                              {t.status !== "SUSPENDED" && (
                                <button
                                  onClick={() =>
                                    handleTeamAction(
                                      t.id,
                                      { action: "SUSPEND" },
                                      `Suspended ${t.team_name}.`
                                    )
                                  }
                                  title="Suspend / Ban Team"
                                  className="p-1.5 rounded bg-rose-500/15 hover:bg-rose-500/30 text-rose-400"
                                >
                                  <Ban className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                onClick={() => {
                                  setCashModalTeam(t);
                                  setCashEditValue(String(t.cash_balance));
                                }}
                                title="Edit Cash Balance"
                                className="p-1.5 rounded bg-[#131926] hover:bg-slate-700 text-cyan-300 border border-[#1e2738]"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => {
                                  setPwModalTeam(t);
                                  setPwEditValue("");
                                }}
                                title="Reset Password"
                                className="p-1.5 rounded bg-[#131926] hover:bg-slate-700 text-amber-300 border border-[#1e2738]"
                              >
                                <Key className="w-3.5 h-3.5" />
                              </button>
                              <button
                                disabled={busy}
                                onClick={() => {
                                  if (
                                    !confirm(
                                      `Reset ${t.team_name} to default (${formatINR(
                                        settings.default_starting_capital
                                      )})? This will clear all open holdings and trade history for this participant.`
                                    )
                                  ) {
                                    return;
                                  }
                                  handleTeamAction(
                                    t.id,
                                    { action: "RESET_DEFAULT" },
                                    `Reset ${t.team_name} to default (${formatINR(
                                      settings.default_starting_capital
                                    )}).`
                                  );
                                }}
                                title="Reset Participant to Default"
                                className="p-1.5 rounded bg-rose-500/15 hover:bg-rose-500/30 text-rose-300 border border-rose-500/30 disabled:opacity-40"
                              >
                                <RefreshCw className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {/* TAB 2: MARKET & ROUND LIFECYCLE CONTROL */}
        {tab === "market" && (
          <>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-xl bg-[#0d111a] border border-[#1e2738] p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <h2 className="text-xs font-mono uppercase tracking-wider text-slate-400">
                    Global Market Lifecycle State
                  </h2>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      patchSettings(
                        { terminal_enabled: !settings.terminal_enabled },
                        `Participant trading screen turned ${
                          !settings.terminal_enabled ? "ON" : "OFF"
                        }.`
                      )
                    }
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-mono font-bold transition-colors ${
                      settings.terminal_enabled
                        ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25"
                        : "bg-rose-500/15 border-rose-500/40 text-rose-300 hover:bg-rose-500/25"
                    }`}
                  >
                    <Users className="w-3.5 h-3.5" />
                    {settings.terminal_enabled
                      ? "Participant Screen: ON"
                      : "Participant Screen: OFF"}
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(["WAITING", "ACTIVE", "PAUSED", "ENDED"] as MarketState[]).map(
                    (state) => (
                      <button
                        key={state}
                        disabled={busy}
                        onClick={() =>
                          patchSettings(
                            { market_state: state },
                            `Market state switched to ${state}.`
                          )
                        }
                        className={`py-3 rounded-lg text-xs font-mono font-bold border transition-colors ${
                          settings.market_state === state
                            ? state === "ACTIVE"
                              ? "bg-emerald-500 text-slate-950 border-emerald-400"
                              : state === "PAUSED"
                              ? "bg-amber-500 text-slate-950 border-amber-400"
                              : state === "ENDED"
                              ? "bg-rose-500 text-white border-rose-400"
                              : "bg-cyan-500 text-slate-950 border-cyan-400"
                            : "bg-[#07090e] text-slate-400 border-[#1e2738] hover:text-slate-200"
                        }`}
                      >
                        {state}
                      </button>
                    )
                  )}
                </div>

                <div className="mt-4 flex flex-wrap gap-3">
                  <label className="inline-flex items-center gap-2 rounded-lg bg-[#07090e] border border-[#1e2738] px-3 py-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.random_walk_enabled}
                      onChange={(e) =>
                        patchSettings(
                          { random_walk_enabled: e.target.checked },
                          `Random-walk ticks ${e.target.checked ? "ENABLED" : "DISABLED"}.`
                        )
                      }
                      className="accent-emerald-500"
                    />
                    <span>Random-Walk Ticks</span>
                  </label>

                  <label className="inline-flex items-center gap-2 rounded-lg bg-[#07090e] border border-[#1e2738] px-3 py-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.buy_enabled}
                      onChange={(e) =>
                        patchSettings(
                          { buy_enabled: e.target.checked },
                          `Buying ${e.target.checked ? "ENABLED" : "DISABLED"}.`
                        )
                      }
                      className="accent-emerald-500"
                    />
                    <span>Allow Buying</span>
                  </label>

                  <label className="inline-flex items-center gap-2 rounded-lg bg-[#07090e] border border-[#1e2738] px-3 py-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.sell_enabled}
                      onChange={(e) =>
                        patchSettings(
                          { sell_enabled: e.target.checked },
                          `Selling ${e.target.checked ? "ENABLED" : "DISABLED"}.`
                        )
                      }
                      className="accent-rose-500"
                    />
                    <span>Allow Selling</span>
                  </label>

                  <label className="inline-flex items-center gap-2 rounded-lg bg-[#07090e] border border-[#1e2738] px-3 py-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.short_selling_enabled}
                      onChange={(e) =>
                        patchSettings(
                          { short_selling_enabled: e.target.checked },
                          `Short-selling ${e.target.checked ? "ENABLED" : "DISABLED"}.`
                        )
                      }
                      className="accent-amber-500"
                    />
                    <span>Allow Short-Selling</span>
                  </label>
                </div>

                <div className="mt-4 flex flex-wrap gap-2">
                  <button
                    disabled={busy}
                    onClick={() => handleMarketUtility("MANUAL_TICK")}
                    className="px-3 py-1.5 rounded-lg bg-[#131926] border border-[#1e2738] hover:border-cyan-400 text-xs font-mono text-cyan-300"
                  >
                    Force 1 Tick Now
                  </button>
                  <button
                    disabled={busy}
                    onClick={() => handleMarketUtility("RESET_PRICES")}
                    className="px-3 py-1.5 rounded-lg bg-rose-500/10 border border-rose-500/30 hover:bg-rose-500/20 text-xs font-mono text-rose-300"
                  >
                    Reset Prices to Initial
                  </button>
                </div>

                {/* Trading Round Countdown Timer */}
                <div className="mt-4 pt-4 border-t border-[#1e2738]">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                    <div className="text-xs font-mono uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-cyan-400" />
                      Round Countdown Timer
                    </div>
                    {settings.round_ends_at &&
                    new Date(settings.round_ends_at).getTime() > nowMs ? (
                      <span className="px-2.5 py-0.5 rounded bg-cyan-500/15 border border-cyan-500/40 text-xs font-mono font-bold text-cyan-300 tabular-nums">
                        ENDS IN{" "}
                        {formatCountdown(
                          Math.ceil(
                            (new Date(settings.round_ends_at).getTime() - nowMs) /
                              1000
                          )
                        )}
                      </span>
                    ) : (
                      <span className="text-[11px] font-mono text-slate-500">
                        No round timer active
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 mb-2.5">
                    <input
                      type="number"
                      min={1}
                      max={1440}
                      value={customRoundMinutes}
                      onChange={(e) => setCustomRoundMinutes(e.target.value)}
                      placeholder="Mins"
                      className="w-24 rounded-lg bg-[#07090e] border border-[#1e2738] px-3 py-1.5 text-xs font-mono text-slate-100"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        const mins = Number(customRoundMinutes);
                        if (!Number.isFinite(mins) || mins <= 0) {
                          fail("Enter a valid positive number of minutes.");
                          return;
                        }
                        patchSettings(
                          { round_minutes: mins },
                          `Round timer set to ${mins} minute(s).`
                        );
                      }}
                      className="px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-mono font-bold text-xs"
                    >
                      Set Round Timer
                    </button>
                    {[15, 30, 45, 60].map((mins) => (
                      <button
                        key={mins}
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          patchSettings(
                            { round_minutes: mins },
                            `Round timer set to ${mins} minutes.`
                          )
                        }
                        className="px-2.5 py-1.5 rounded-lg bg-[#131926] border border-[#1e2738] hover:border-cyan-400 text-xs font-mono text-slate-200"
                      >
                        {mins}m
                      </button>
                    ))}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        patchSettings(
                          { add_round_minutes: 5 },
                          "Added +5 minutes to the round timer."
                        )
                      }
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30 hover:border-emerald-400 text-xs font-mono text-emerald-300"
                    >
                      +5m Add
                    </button>
                    {settings.round_ends_at && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          patchSettings(
                            { round_ends_at: null },
                            "Round countdown timer cleared."
                          )
                        }
                        className="px-2.5 py-1.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs font-mono text-rose-300"
                      >
                        Clear
                      </button>
                    )}
                  </div>

                  <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.round_auto_end}
                      onChange={(e) =>
                        patchSettings(
                          { round_auto_end: e.target.checked },
                          `Auto-end market on timer expiry ${
                            e.target.checked ? "ENABLED" : "DISABLED"
                          }.`
                        )
                      }
                      className="accent-cyan-400"
                    />
                    <span>Automatically set Market to ENDED when timer reaches 00:00</span>
                  </label>
                </div>
              </div>

              {/* Create Stock Form */}
              <div className="rounded-xl bg-[#0d111a] border border-[#1e2738] p-5">
                <h2 className="text-xs font-mono uppercase tracking-wider text-slate-400 mb-3 flex items-center gap-1.5">
                  <Plus className="w-3.5 h-3.5 text-emerald-400" />
                  List New Stock
                </h2>
                <form onSubmit={handleCreateStock} className="grid grid-cols-2 gap-3">
                  <input
                    type="text"
                    required
                    placeholder="Ticker (e.g. QUANTX)"
                    value={newStock.ticker}
                    onChange={(e) =>
                      setNewStock((p) => ({
                        ...p,
                        ticker: e.target.value.toUpperCase(),
                      }))
                    }
                    className="rounded-lg bg-[#07090e] border border-[#1e2738] px-3 py-2 text-xs font-mono text-slate-100"
                  />
                  <input
                    type="text"
                    required
                    placeholder="Company Name"
                    value={newStock.name}
                    onChange={(e) =>
                      setNewStock((p) => ({ ...p, name: e.target.value }))
                    }
                    className="rounded-lg bg-[#07090e] border border-[#1e2738] px-3 py-2 text-xs text-slate-100"
                  />
                  <input
                    type="text"
                    required
                    placeholder="Sector (e.g. Technology)"
                    value={newStock.sector}
                    onChange={(e) =>
                      setNewStock((p) => ({ ...p, sector: e.target.value }))
                    }
                    className="rounded-lg bg-[#07090e] border border-[#1e2738] px-3 py-2 text-xs text-slate-100"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      required
                      min={1}
                      step="0.01"
                      placeholder="Price (₹)"
                      value={newStock.initial_price}
                      onChange={(e) =>
                        setNewStock((p) => ({
                          ...p,
                          initial_price: e.target.value,
                        }))
                      }
                      className="rounded-lg bg-[#07090e] border border-[#1e2738] px-3 py-2 text-xs font-mono text-slate-100"
                    />
                    <input
                      type="number"
                      required
                      min={0}
                      max={25}
                      step="0.1"
                      placeholder="Vol %"
                      value={newStock.volatility_pct}
                      onChange={(e) =>
                        setNewStock((p) => ({
                          ...p,
                          volatility_pct: e.target.value,
                        }))
                      }
                      className="rounded-lg bg-[#07090e] border border-[#1e2738] px-3 py-2 text-xs font-mono text-slate-100"
                    />
                  </div>
                  <label className="col-span-2 flex items-center justify-between rounded-lg bg-[#07090e] border border-[#1e2738] px-3 py-2 text-xs text-slate-300 cursor-pointer">
                    <span>Allow Short-Selling on this stock</span>
                    <input
                      type="checkbox"
                      checked={newStock.allow_short}
                      onChange={(e) =>
                        setNewStock((p) => ({
                          ...p,
                          allow_short: e.target.checked,
                        }))
                      }
                      className="accent-amber-500 w-4 h-4"
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={busy}
                    className="col-span-2 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-mono font-bold text-xs"
                  >
                    Create Stock Listing
                  </button>
                </form>
              </div>
            </div>

            {/* Market Crash Buzzer & Pre-Crash Countdown */}
            <div className="rounded-xl bg-[#0d111a] border border-rose-500/30 p-5">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div>
                  <h2 className="text-xs font-mono uppercase tracking-wider text-rose-300 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-400" />
                    Market Crash Buzzer &amp; Pre-Crash Countdown
                  </h2>
                  <p className="text-xs text-slate-400 mt-1">
                    Sound an audible klaxon siren and flashing red countdown across all participant
                    terminals before triggering a big market drop.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => playCrashBuzzer()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#07090e] border border-[#1e2738] hover:border-slate-500 text-xs font-mono text-slate-300"
                  >
                    <Volume2 className="w-3.5 h-3.5 text-cyan-400" />
                    Test Buzzer Audio
                  </button>
                  {settings.crash_alert_id && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleClearCrashBuzzer}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-mono text-slate-200"
                    >
                      Clear Active Alert
                    </button>
                  )}
                </div>
              </div>

              <form
                onSubmit={handleTriggerCrashBuzzer}
                className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
              >
                <div className="md:col-span-5">
                  <label className="block text-[11px] font-mono text-slate-400 mb-1">
                    Warning Banner Message
                  </label>
                  <input
                    type="text"
                    required
                    value={crashBuzzerDraft.message}
                    onChange={(e) =>
                      setCrashBuzzerDraft((p) => ({
                        ...p,
                        message: e.target.value,
                      }))
                    }
                    className="w-full rounded-lg bg-[#07090e] border border-[#1e2738] px-3 py-2 text-xs text-slate-100"
                  />
                </div>

                <div className="md:col-span-2">
                  <label className="block text-[11px] font-mono text-slate-400 mb-1">
                    Buzzer Timer (sec)
                  </label>
                  <div className="space-y-1.5">
                    <input
                      type="number"
                      min={2}
                      max={120}
                      value={crashBuzzerDraft.warning_seconds}
                      onChange={(e) =>
                        setCrashBuzzerDraft((p) => ({
                          ...p,
                          warning_seconds: e.target.value,
                        }))
                      }
                      className="w-full rounded-lg bg-[#07090e] border border-[#1e2738] px-3 py-2 text-xs font-mono text-slate-100"
                    />
                    <div className="flex flex-wrap gap-1">
                      {[5, 8, 15, 30].map((sec) => (
                        <button
                          key={sec}
                          type="button"
                          onClick={() =>
                            setCrashBuzzerDraft((p) => ({
                              ...p,
                              warning_seconds: String(sec),
                            }))
                          }
                          className={`px-1.5 py-0.5 rounded text-[10px] font-mono border ${
                            Number(crashBuzzerDraft.warning_seconds) === sec
                              ? "bg-rose-500/20 text-rose-200 border-rose-400"
                              : "bg-[#07090e] text-slate-400 border-[#1e2738]"
                          }`}
                        >
                          {sec}s
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="md:col-span-3">
                  <label className="block text-[11px] font-mono text-slate-400 mb-1">
                    Market Drop After Buzzer
                  </label>
                  <select
                    value={crashBuzzerDraft.crash_pct}
                    onChange={(e) =>
                      setCrashBuzzerDraft((p) => ({
                        ...p,
                        crash_pct: e.target.value,
                      }))
                    }
                    className="w-full rounded-lg bg-[#07090e] border border-[#1e2738] px-3 py-2 text-xs font-mono text-slate-100"
                  >
                    <option value="0">Buzzer Warning Only (0%)</option>
                    <option value="-10">-10% Market Crash</option>
                    <option value="-15">-15% Market Crash</option>
                    <option value="-20">-20% Market Crash</option>
                    <option value="-30">-30% Severe Crash</option>
                  </select>
                </div>

                <div className="md:col-span-2">
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full py-2 px-3 rounded-lg bg-rose-500 hover:bg-rose-400 text-slate-950 font-mono font-bold text-xs flex items-center justify-center gap-1.5"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    Sound Buzzer
                  </button>
                </div>

                {Number(crashBuzzerDraft.crash_pct) < 0 && (
                  <div className="md:col-span-12 flex flex-wrap items-center gap-4 pt-1 text-xs text-slate-300">
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={crashBuzzerDraft.publish_news}
                        onChange={(e) =>
                          setCrashBuzzerDraft((p) => ({
                            ...p,
                            publish_news: e.target.checked,
                          }))
                        }
                        className="accent-rose-500"
                      />
                      <span>Also publish a BEARISH news flash for this crash</span>
                    </label>
                    <div className="inline-flex items-center gap-2">
                      <span className="text-slate-400 font-mono text-[11px]">
                        Drop Interpolation (sec):
                      </span>
                      <input
                        type="number"
                        min={2}
                        max={120}
                        value={crashBuzzerDraft.duration_seconds}
                        onChange={(e) =>
                          setCrashBuzzerDraft((p) => ({
                            ...p,
                            duration_seconds: e.target.value,
                          }))
                        }
                        className="w-16 rounded bg-[#07090e] border border-[#1e2738] px-2 py-1 text-xs font-mono text-slate-100"
                      />
                    </div>
                  </div>
                )}
              </form>
            </div>

            {/* Giant Screen (/display) Remote Control */}
            <div className="rounded-xl bg-[#0d111a] border border-cyan-500/30 p-5">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div>
                  <h2 className="text-xs font-mono uppercase tracking-wider text-cyan-300 flex items-center gap-2">
                    <Monitor className="w-4 h-4 text-cyan-400" />
                    Public Giant Screen (/display) Chart Control
                  </h2>
                  <p className="text-xs text-slate-400 mt-1">
                    Control what the auditorium / third-party market display screen charts in real time:
                    auto-rotate all stocks, auto-spotlight booming &amp; crashing movers, or pin any ticker.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      patchSettings(
                        { display_enabled: !settings.display_enabled },
                        `Public display screen turned ${
                          !settings.display_enabled ? "ON" : "OFF"
                        }.`
                      )
                    }
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-mono font-bold transition-colors ${
                      settings.display_enabled
                        ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25"
                        : "bg-rose-500/15 border-rose-500/40 text-rose-300 hover:bg-rose-500/25"
                    }`}
                  >
                    <Monitor className="w-3.5 h-3.5" />
                    {settings.display_enabled ? "Display Screen: ON" : "Display Screen: OFF"}
                  </button>
                  <a
                    href="/display"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500/15 border border-cyan-500/40 hover:bg-cyan-500/25 text-xs font-mono font-bold text-cyan-300"
                  >
                    <Monitor className="w-3.5 h-3.5" />
                    Open /display Screen
                  </a>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
                <div className="md:col-span-5">
                  <label className="block text-[11px] font-mono text-slate-400 mb-1.5">
                    Main Chart Mode
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: "AUTO_ROTATE", label: "Auto-Rotate" },
                        { id: "AUTO_MOVER", label: "Boom / Crash" },
                        { id: "PINNED", label: "Pin Stock" },
                      ] as Array<{ id: DisplayChartMode; label: string }>
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          patchSettings(
                            {
                              display_chart_mode: m.id,
                              ...(m.id === "PINNED" && !settings.display_pinned_ticker
                                ? { display_pinned_ticker: stocks[0]?.ticker ?? null }
                                : {}),
                            },
                            `Display chart mode set to ${m.label}.`
                          )
                        }
                        className={`py-2 px-2 rounded-lg text-xs font-mono font-bold border transition-colors ${
                          settings.display_chart_mode === m.id
                            ? "bg-cyan-500 text-slate-950 border-cyan-400"
                            : "bg-[#07090e] text-slate-400 border-[#1e2738] hover:text-slate-200"
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="md:col-span-4">
                  <label className="block text-[11px] font-mono text-slate-400 mb-1.5">
                    Rotation Speed (Seconds)
                  </label>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <input
                      type="number"
                      min={3}
                      max={120}
                      value={customRotateSec}
                      onChange={(e) => setCustomRotateSec(e.target.value)}
                      className="w-20 rounded-lg bg-[#07090e] border border-[#1e2738] px-2.5 py-1.5 text-xs font-mono text-slate-100"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        const sec = Math.round(Number(customRotateSec));
                        if (!Number.isFinite(sec) || sec < 3 || sec > 120) {
                          fail("Rotation speed must be between 3 and 120 seconds.");
                          return;
                        }
                        patchSettings(
                          { display_rotate_seconds: sec },
                          `Display rotation speed set to ${sec}s.`
                        );
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-mono font-bold text-xs"
                    >
                      Set
                    </button>
                    {[5, 10, 15, 30].map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setCustomRotateSec(String(sec));
                          patchSettings(
                            { display_rotate_seconds: sec },
                            `Display rotation speed set to ${sec}s.`
                          );
                        }}
                        className={`px-2 py-1.5 rounded-lg text-[11px] font-mono border ${
                          settings.display_rotate_seconds === sec
                            ? "bg-cyan-500/20 text-cyan-300 border-cyan-500/40"
                            : "bg-[#07090e] text-slate-400 border-[#1e2738]"
                        }`}
                      >
                        {sec}s
                      </button>
                    ))}
                  </div>
                </div>

                <div className="md:col-span-3">
                  <label className="block text-[11px] font-mono text-slate-400 mb-1.5">
                    Pin Specific Ticker
                  </label>
                  <select
                    value={settings.display_pinned_ticker ?? ""}
                    onChange={(e) => {
                      const ticker = e.target.value;
                      if (!ticker) {
                        patchSettings(
                          { display_chart_mode: "AUTO_ROTATE", display_pinned_ticker: null },
                          "Unpinned display chart; switched back to Auto-Rotate."
                        );
                      } else {
                        patchSettings(
                          { display_chart_mode: "PINNED", display_pinned_ticker: ticker },
                          `Pinned ${ticker} onto the /display main chart.`
                        );
                      }
                    }}
                    className="w-full rounded-lg bg-[#07090e] border border-[#1e2738] px-3 py-2 text-xs font-mono text-slate-100"
                  >
                    <option value="">-- Select to Pin Stock --</option>
                    {stocks.map((s) => (
                      <option key={s.id} value={s.ticker}>
                        {s.ticker} — {s.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="md:col-span-12 pt-1 flex flex-wrap items-center justify-between gap-4 border-t border-[#1e2738]/70 mt-1 pt-3">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.display_auto_mover_spotlight}
                      onChange={(e) =>
                        patchSettings(
                          { display_auto_mover_spotlight: e.target.checked },
                          `Auto boom/crash spotlight ${
                            e.target.checked ? "ENABLED" : "DISABLED"
                          } during rotation.`
                        )
                      }
                      className="accent-emerald-400"
                    />
                    <span>
                      Automatically interrupt rotation to spotlight Booming or Crashing stocks when
                      prices move sharply
                    </span>
                  </label>

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-mono text-slate-400">
                      Flash Wire Scroll (sec):
                    </span>
                    <input
                      type="number"
                      min={5}
                      max={120}
                      value={customFlashWireSpeed}
                      onChange={(e) => setCustomFlashWireSpeed(e.target.value)}
                      title="Lower seconds = faster scroll"
                      className="w-16 rounded-lg bg-[#07090e] border border-[#1e2738] px-2 py-1 text-xs font-mono text-slate-100"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        const sec = Math.round(Number(customFlashWireSpeed));
                        if (!Number.isFinite(sec) || sec < 5 || sec > 120) {
                          fail("Flash Wire scroll speed must be between 5 and 120 seconds.");
                          return;
                        }
                        patchSettings(
                          { flash_wire_speed_seconds: sec },
                          `Flash Wire scroll speed set to ${sec}s.`
                        );
                      }}
                      className="px-2.5 py-1 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-mono font-bold text-xs"
                    >
                      Set
                    </button>
                    {(
                      [
                        { sec: 15, label: "Fast (15s)" },
                        { sec: 35, label: "Normal (35s)" },
                        { sec: 55, label: "Slow (55s)" },
                      ] as const
                    ).map((preset) => (
                      <button
                        key={preset.sec}
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setCustomFlashWireSpeed(String(preset.sec));
                          patchSettings(
                            { flash_wire_speed_seconds: preset.sec },
                            `Flash Wire scroll speed set to ${preset.label}.`
                          );
                        }}
                        className={`px-2 py-1 rounded-lg text-[11px] font-mono border ${
                          settings.flash_wire_speed_seconds === preset.sec
                            ? "bg-cyan-500/20 text-cyan-300 border-cyan-500/40"
                            : "bg-[#07090e] text-slate-400 border-[#1e2738]"
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Stock Manager Table */}
            <div className="rounded-xl bg-[#0d111a] border border-[#1e2738] overflow-hidden">
              <div className="px-4 py-3 border-b border-[#1e2738] text-xs font-mono font-bold uppercase text-slate-300">
                Stock Manager &amp; Circuit Breakers ({stocks.length})
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-[#07090e] text-slate-400 font-mono uppercase text-[10px]">
                    <tr>
                      <th className="px-4 py-3">Ticker</th>
                      <th className="px-3 py-3">Company / Sector</th>
                      <th className="px-3 py-3 text-right">Initial</th>
                      <th className="px-3 py-3 text-right">Live Price</th>
                      <th className="px-3 py-3 text-right">Vol %</th>
                      <th className="px-3 py-3">Shorting</th>
                      <th className="px-3 py-3">Circuit Breaker</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1e2738]/70 font-mono tabular-nums">
                    {stocks.map((s) => (
                      <tr key={s.id} className="hover:bg-[#131926]/40">
                        <td className="px-4 py-3 font-bold text-slate-100">
                          {s.ticker}
                        </td>
                        <td className="px-3 py-3 font-sans">
                          <div className="text-slate-200">{s.name}</div>
                          <div className="text-[11px] text-slate-400">
                            {s.sector}
                          </div>
                        </td>
                        <td className="px-3 py-3 text-right text-slate-400">
                          {formatINR(s.initial_price)}
                        </td>
                        <td className="px-3 py-3 text-right font-bold text-slate-100">
                          {formatINR(s.current_price)}
                        </td>
                        <td className="px-3 py-3 text-right text-slate-300">
                          {s.volatility_pct}%
                        </td>
                        <td className="px-3 py-3">
                          <button
                            onClick={() => handleToggleStockShort(s)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[10px] font-bold border ${
                              s.allow_short
                                ? "bg-amber-500/15 text-amber-300 border-amber-500/40"
                                : "bg-[#07090e] text-slate-400 border-[#1e2738] hover:text-slate-200"
                            }`}
                          >
                            {s.allow_short ? "SHORT ON" : "NO SHORT"}
                          </button>
                        </td>
                        <td className="px-3 py-3">
                          <button
                            onClick={() => handleToggleFreeze(s)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[10px] font-bold border ${
                              s.is_frozen
                                ? "bg-cyan-500/20 text-cyan-300 border-cyan-500/40"
                                : "bg-[#07090e] text-slate-400 border-[#1e2738] hover:text-slate-200"
                            }`}
                          >
                            <Snowflake className="w-3 h-3" />
                            {s.is_frozen ? "FROZEN (UNFREEZE)" : "FREEZE"}
                          </button>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex gap-1.5">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                settings.display_chart_mode === "PINNED" &&
                                settings.display_pinned_ticker === s.ticker
                                  ? patchSettings(
                                      { display_chart_mode: "AUTO_ROTATE" },
                                      `Unpinned ${s.ticker}; display back to Auto-Rotate.`
                                    )
                                  : patchSettings(
                                      {
                                        display_chart_mode: "PINNED",
                                        display_pinned_ticker: s.ticker,
                                      },
                                      `Pinned ${s.ticker} on /display screen.`
                                    )
                              }
                              title={
                                settings.display_chart_mode === "PINNED" &&
                                settings.display_pinned_ticker === s.ticker
                                  ? "Unpin from /display screen"
                                  : "Pin to /display giant screen"
                              }
                              className={`p-1.5 rounded border ${
                                settings.display_chart_mode === "PINNED" &&
                                settings.display_pinned_ticker === s.ticker
                                  ? "bg-cyan-500 text-slate-950 border-cyan-400"
                                  : "bg-[#131926] border-[#1e2738] text-slate-300 hover:border-cyan-400 hover:text-cyan-300"
                              }`}
                            >
                              <Monitor className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => {
                                setEditingStock(s);
                                setStockEditDraft({
                                  name: s.name,
                                  sector: s.sector,
                                  current_price: String(s.current_price),
                                  volatility_pct: String(s.volatility_pct),
                                });
                              }}
                              className="p-1.5 rounded bg-[#131926] border border-[#1e2738] text-cyan-300 hover:bg-slate-700"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => handleDeleteStock(s)}
                              className="p-1.5 rounded bg-rose-500/10 border border-rose-500/30 text-rose-400 hover:bg-rose-500/20"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {/* TAB 3: NEWS & PRICE SHOCK ENGINE */}
        {tab === "news" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-6 rounded-xl bg-[#0d111a] border border-[#1e2738] p-5">
              <h2 className="text-xs font-mono uppercase tracking-wider text-slate-400 mb-4 flex items-center gap-2">
                <Zap className="w-4 h-4 text-amber-400" />
                Broadcast Breaking News &amp; Automated Price Shock
              </h2>

              <form onSubmit={handlePublishNews} className="space-y-4">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    Breaking Headline
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. RBI ANNOUNCES SURPRISE 50 BPS RATE CUT"
                    value={newsDraft.title}
                    onChange={(e) =>
                      setNewsDraft((p) => ({ ...p, title: e.target.value }))
                    }
                    className="w-full rounded-lg bg-[#07090e] border border-[#1e2738] px-3.5 py-2 text-sm text-slate-100"
                  />
                </div>

                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    Flash Details / Market Note
                  </label>
                  <textarea
                    rows={3}
                    placeholder="Optional detailed commentary displayed in participants' flash feed..."
                    value={newsDraft.body}
                    onChange={(e) =>
                      setNewsDraft((p) => ({ ...p, body: e.target.value }))
                    }
                    className="w-full rounded-lg bg-[#07090e] border border-[#1e2738] px-3.5 py-2 text-xs text-slate-100"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-slate-300 mb-1">
                      Sentiment Badge
                    </label>
                    <select
                      value={newsDraft.sentiment}
                      onChange={(e) =>
                        setNewsDraft((p) => ({
                          ...p,
                          sentiment: e.target.value as NewsSentiment,
                        }))
                      }
                      className="w-full rounded-lg bg-[#07090e] border border-[#1e2738] px-3 py-2 text-xs font-mono text-slate-100"
                    >
                      <option value="BULLISH">BULLISH</option>
                      <option value="BEARISH">BEARISH</option>
                      <option value="NEUTRAL">NEUTRAL</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs text-slate-300 mb-1">
                      Price Shock Target
                    </label>
                    <select
                      value={newsDraft.target_type}
                      onChange={(e) => {
                        const tt = e.target.value as ShockTargetType;
                        setNewsDraft((p) => updateNewsTargetType(p, tt));
                      }}
                      className="w-full rounded-lg bg-[#07090e] border border-[#1e2738] px-3 py-2 text-xs font-mono text-slate-100"
                    >
                      <option value="NONE">News Only (No Shock)</option>
                      <option value="STOCK">Specific Stock</option>
                      <option value="SECTOR">Selected Sector(s)</option>
                      <option value="ALL">All Market Stocks</option>
                    </select>
                  </div>
                </div>

                {renderShockTargetFields(
                  newsDraft,
                  setNewsDraft,
                  [12, 8, -10, -15],
                  true
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-mono font-bold text-xs"
                >
                  Broadcast Flash &amp; Trigger Shock
                </button>
              </form>
            </div>

            <div className="lg:col-span-6 space-y-4">
              {/* Active / Recent Shocks */}
              <div className="rounded-xl bg-[#0d111a] border border-[#1e2738] p-4">
                <h3 className="text-xs font-mono font-bold uppercase text-slate-300 mb-3">
                  Shock Interpolation Queue
                </h3>
                {shocks.length === 0 ? (
                  <p className="text-xs text-slate-500">No shocks triggered yet.</p>
                ) : (
                  <div className="space-y-2 max-h-52 overflow-y-auto">
                    {shocks.slice(0, 10).map((sh) => (
                      <div
                        key={sh.id}
                        className="rounded-lg bg-[#07090e] border border-[#1e2738] px-3 py-2 flex items-center justify-between text-xs font-mono"
                      >
                        <div>
                          <span className="font-bold text-slate-100">
                            {sh.ticker}
                          </span>{" "}
                          <span
                            className={
                              sh.target_pct >= 0
                                ? "text-emerald-400"
                                : "text-rose-400"
                            }
                          >
                            {sh.target_pct >= 0 ? "+" : ""}
                            {sh.target_pct.toFixed(1)}%
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400">
                          Applied {sh.applied_pct.toFixed(1)}% •{" "}
                          <span
                            className={
                              sh.completed
                                ? "text-slate-400"
                                : new Date(sh.started_at).getTime() > Date.now()
                                ? "text-rose-400"
                                : "text-amber-400"
                            }
                          >
                            {sh.completed
                              ? "COMPLETED"
                              : new Date(sh.started_at).getTime() > Date.now()
                              ? "ARMED (BUZZER)"
                              : "INTERPOLATING"}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Recent Broadcasts */}
              <div className="rounded-xl bg-[#0d111a] border border-[#1e2738] p-4">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <h3 className="text-xs font-mono font-bold uppercase text-slate-300 flex items-center gap-1.5">
                    <Newspaper className="w-3.5 h-3.5 text-cyan-400" />
                    Published News Feed ({news.length})
                  </h3>
                  <button
                    type="button"
                    disabled={busy || news.length === 0}
                    onClick={handleResetNews}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-rose-500/10 border border-rose-500/30 hover:bg-rose-500/20 disabled:opacity-40 text-[11px] font-mono text-rose-300"
                  >
                    <Trash2 className="w-3 h-3" />
                    Reset News
                  </button>
                </div>
                {news.length === 0 ? (
                  <p className="text-xs text-slate-500">No published news flashes.</p>
                ) : (
                  <div className="space-y-2.5 max-h-64 overflow-y-auto">
                    {news.map((n) => (
                      <div
                        key={n.id}
                        className="rounded-lg bg-[#07090e] border border-[#1e2738] p-3"
                      >
                        <div className="flex justify-between text-[10px] font-mono text-slate-400 mb-1">
                          <span>
                            {n.sentiment}{" "}
                            {n.target_type !== "NONE"
                              ? `• ${n.target_type} (${n.target_value || "ALL"}) ${
                                  n.shock_pct > 0 ? "+" : ""
                                }${n.shock_pct}%`
                              : ""}
                          </span>
                          <span>{formatTime(n.created_at)}</span>
                        </div>
                        <div className="text-xs font-semibold text-slate-100">
                          {n.title}
                        </div>
                        {n.body && (
                          <p className="text-[11px] text-slate-400 mt-0.5">
                            {n.body}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Dual Broadcast: Bullish + Bearish in One Go */}
            <div className="lg:col-span-12 rounded-xl bg-[#0d111a] border border-[#1e2738] p-5">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div>
                  <h2 className="text-xs font-mono uppercase tracking-wider text-slate-200 flex items-center gap-2">
                    <TrendingUp className="w-4 h-4 text-emerald-400" />
                    <TrendingDown className="w-4 h-4 text-rose-400 -ml-1" />
                    Dual Broadcast • Bullish &amp; Bearish in One Go
                  </h2>
                  <p className="text-xs text-slate-400 mt-1">
                    Publish one Bullish flash and one Bearish flash simultaneously with
                    independent stock or sector price shocks in a single atomic submission.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setDualNewsDraft({
                      bullish: createEmptyNewsDraft(
                        "BULLISH",
                        "12",
                        stocks[0]?.ticker ?? ""
                      ),
                      bearish: createEmptyNewsDraft(
                        "BEARISH",
                        "-12",
                        stocks[0]?.ticker ?? ""
                      ),
                    })
                  }
                  className="px-3 py-1.5 rounded-lg bg-[#07090e] border border-[#1e2738] hover:border-slate-500 text-[11px] font-mono text-slate-300"
                >
                  Clear Both Drafts
                </button>
              </div>

              <form onSubmit={handlePublishDualNews} className="space-y-4">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {(
                    [
                      {
                        key: "bullish",
                        label: "BULLISH FLASH (+)",
                        borderClass: "border-emerald-500/30 bg-emerald-500/5",
                        badgeClass:
                          "bg-emerald-500/15 text-emerald-300 border-emerald-500/40",
                        placeholder:
                          "e.g. CLEAN ENERGY SUBSIDY BOOSTS SOLAR & EV STOCKS",
                        presets: [5, 8, 12, 20],
                      },
                      {
                        key: "bearish",
                        label: "BEARISH FLASH (-)",
                        borderClass: "border-rose-500/30 bg-rose-500/5",
                        badgeClass:
                          "bg-rose-500/15 text-rose-300 border-rose-500/40",
                        placeholder:
                          "e.g. CRUDE SPIKE & TIGHT LIQUIDITY PRESSURES BANKING",
                        presets: [-5, -8, -12, -20],
                      },
                    ] as const
                  ).map((panel) => {
                    const draft = dualNewsDraft[panel.key];
                    const updateSide = (
                      updater: (prev: NewsDraftItem) => NewsDraftItem
                    ) =>
                      setDualNewsDraft((prev) => ({
                        ...prev,
                        [panel.key]: updater(prev[panel.key]),
                      }));

                    return (
                      <div
                        key={panel.key}
                        className={`rounded-xl border p-4 space-y-3 ${panel.borderClass}`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-mono font-bold border ${panel.badgeClass}`}
                          >
                            {panel.key === "bullish" ? (
                              <TrendingUp className="w-3.5 h-3.5" />
                            ) : (
                              <TrendingDown className="w-3.5 h-3.5" />
                            )}
                            {panel.label}
                          </span>
                          <span className="text-[10px] font-mono text-slate-400">
                            Published together atomically
                          </span>
                        </div>

                        <div>
                          <label className="block text-xs text-slate-300 mb-1">
                            Headline ({panel.key === "bullish" ? "Bullish" : "Bearish"})
                          </label>
                          <input
                            type="text"
                            required
                            placeholder={panel.placeholder}
                            value={draft.title}
                            onChange={(e) =>
                              updateSide((p) => ({ ...p, title: e.target.value }))
                            }
                            className="w-full rounded-lg bg-[#07090e] border border-[#1e2738] px-3 py-2 text-sm text-slate-100"
                          />
                        </div>

                        <div>
                          <label className="block text-xs text-slate-300 mb-1">
                            Flash Details / Market Note
                          </label>
                          <textarea
                            rows={2}
                            placeholder="Optional market note..."
                            value={draft.body}
                            onChange={(e) =>
                              updateSide((p) => ({ ...p, body: e.target.value }))
                            }
                            className="w-full rounded-lg bg-[#07090e] border border-[#1e2738] px-3 py-2 text-xs text-slate-100"
                          />
                        </div>

                        <div>
                          <label className="block text-xs text-slate-300 mb-1">
                            Price Shock Target
                          </label>
                          <select
                            value={draft.target_type}
                            onChange={(e) => {
                              const tt = e.target.value as ShockTargetType;
                              updateSide((p) => updateNewsTargetType(p, tt));
                            }}
                            className="w-full rounded-lg bg-[#07090e] border border-[#1e2738] px-3 py-2 text-xs font-mono text-slate-100"
                          >
                            <option value="NONE">News Only (No Shock)</option>
                            <option value="STOCK">Specific Stock</option>
                            <option value="SECTOR">Selected Sector(s)</option>
                            <option value="ALL">All Market Stocks</option>
                          </select>
                        </div>

                        {renderShockTargetFields(
                          draft,
                          updateSide,
                          [...panel.presets],
                          false
                        )}
                      </div>
                    );
                  })}
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-3 rounded-lg bg-gradient-to-r from-emerald-500 to-rose-500 hover:from-emerald-400 hover:to-rose-400 text-slate-950 font-mono font-bold text-xs tracking-wide transition-all disabled:opacity-50"
                >
                  Broadcast Both (Bullish + Bearish) in One Go
                </button>
              </form>
            </div>
          </div>
        )}

        {/* TAB 4: PRIVATE JUDGES' EVALUATION & EXPORT */}
        {tab === "judges" && (
          <div className="rounded-xl bg-[#0d111a] border border-[#1e2738] overflow-hidden">
            <div className="p-4 border-b border-[#1e2738] flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                  <Trophy className="w-4 h-4 text-amber-400" />
                  Confidential Final Standings (Admin &amp; Judges Only)
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Calculated live as Cash Balance + Current Value of Holdings.
                  Tap any team row to inspect full trading volume, positions,
                  and order history.
                </p>
              </div>
              <a
                href="/api/admin/export-csv"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-mono font-bold text-xs"
              >
                <Download className="w-4 h-4" />
                Export Final Standings to CSV
              </a>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#07090e] text-slate-400 font-mono uppercase text-[10px]">
                  <tr>
                    <th className="px-4 py-3">Rank</th>
                    <th className="px-3 py-3">Team Name</th>
                    <th className="px-3 py-3">College</th>
                    <th className="px-3 py-3">Status</th>
                    <th className="px-3 py-3 text-right">Cash Balance</th>
                    <th className="px-3 py-3 text-right">Holdings Value</th>
                    <th className="px-3 py-3 text-right">Total Net Worth</th>
                    <th className="px-3 py-3 text-right">Return %</th>
                    <th className="px-3 py-3 text-right">Traded Vol</th>
                    <th className="px-4 py-3 text-right">Trades</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1e2738]/70 font-mono tabular-nums">
                  {teams.map((t, index) => (
                    <tr
                      key={t.id}
                      onClick={() => openTeamDetails(t.id)}
                      className="hover:bg-[#131926]/70 cursor-pointer transition-colors"
                    >
                      <td className="px-4 py-3 font-bold text-amber-300">
                        #{index + 1}
                      </td>
                      <td className="px-3 py-3 font-sans">
                        <div className="font-semibold text-slate-100">
                          {t.team_name}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {t.participant_names}
                        </div>
                      </td>
                      <td className="px-3 py-3 font-sans text-slate-300">
                        {t.college}
                      </td>
                      <td className="px-3 py-3">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            t.status === "APPROVED"
                              ? "bg-emerald-500/15 text-emerald-400"
                              : t.status === "PENDING"
                              ? "bg-amber-500/15 text-amber-300"
                              : "bg-rose-500/15 text-rose-400"
                          }`}
                        >
                          {t.status}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-right text-slate-300">
                        {formatINR(t.cash_balance)}
                      </td>
                      <td className="px-3 py-3 text-right text-slate-300">
                        {formatINR(t.portfolio_value)}
                      </td>
                      <td className="px-3 py-3 text-right font-bold text-cyan-300">
                        {formatINR(t.total_net_worth)}
                      </td>
                      <td
                        className={`px-3 py-3 text-right font-semibold ${
                          t.return_pct >= 0
                            ? "text-emerald-400"
                            : "text-rose-400"
                        }`}
                      >
                        {formatPct(t.return_pct)}
                      </td>
                      <td className="px-3 py-3 text-right text-slate-300">
                        {formatINR(t.traded_volume)}
                      </td>
                      <td className="px-4 py-3 text-right text-slate-200">
                        <span className="inline-flex items-center gap-1">
                          <span>{t.trade_count}</span>
                          <ChevronRight className="w-3.5 h-3.5 text-slate-500" />
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>

      {/* Modal: Manual Add Team */}
      {showAddTeamModal && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-xl bg-[#0d111a] border border-[#1e2738] p-6">
            <h3 className="text-base font-bold text-slate-100 mb-1">
              Manual Add Team (Bypass Registration Window)
            </h3>
            <p className="text-xs text-slate-400 mb-4">
              Immediately creates an APPROVED team even when registration is CLOSED.
            </p>
            <form onSubmit={handleManualAddTeam} className="space-y-3">
              <input
                type="text"
                required
                placeholder="Team Name"
                value={newTeam.team_name}
                onChange={(e) =>
                  setNewTeam((p) => ({ ...p, team_name: e.target.value }))
                }
                className="w-full rounded-lg bg-[#07090e] border border-[#1e2738] px-3 py-2 text-xs text-slate-100"
              />
              <input
                type="text"
                required
                placeholder="Participant Names"
                value={newTeam.participant_names}
                onChange={(e) =>
                  setNewTeam((p) => ({ ...p, participant_names: e.target.value }))
                }
                className="w-full rounded-lg bg-[#07090e] border border-[#1e2738] px-3 py-2 text-xs text-slate-100"
              />
              <input
                type="text"
                required
                placeholder="College / Organization"
                value={newTeam.college}
                onChange={(e) =>
                  setNewTeam((p) => ({ ...p, college: e.target.value }))
                }
                className="w-full rounded-lg bg-[#07090e] border border-[#1e2738] px-3 py-2 text-xs text-slate-100"
              />
              <input
                type="text"
                required
                placeholder="Email / Username"
                value={newTeam.username}
                onChange={(e) =>
                  setNewTeam((p) => ({ ...p, username: e.target.value }))
                }
                className="w-full rounded-lg bg-[#07090e] border border-[#1e2738] px-3 py-2 text-xs text-slate-100"
              />
              <input
                type="password"
                required
                minLength={5}
                maxLength={12}
                placeholder="Password (5–12 chars)"
                value={newTeam.password}
                onChange={(e) =>
                  setNewTeam((p) => ({ ...p, password: e.target.value }))
                }
                className="w-full rounded-lg bg-[#07090e] border border-[#1e2738] px-3 py-2 text-xs text-slate-100"
              />
              <input
                type="number"
                required
                min={0}
                placeholder="Starting Cash (₹)"
                value={newTeam.cash_balance}
                onChange={(e) =>
                  setNewTeam((p) => ({ ...p, cash_balance: e.target.value }))
                }
                className="w-full rounded-lg bg-[#07090e] border border-[#1e2738] px-3 py-2 text-xs font-mono text-slate-100"
              />
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddTeamModal(false)}
                  className="px-4 py-2 rounded-lg border border-[#1e2738] text-xs text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 rounded-lg bg-cyan-500 text-slate-950 font-bold text-xs"
                >
                  Create Approved Team
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Edit Cash Balance */}
      {cashModalTeam && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-xl bg-[#0d111a] border border-[#1e2738] p-6">
            <h3 className="text-sm font-bold text-slate-100 mb-2">
              Edit Cash Balance — {cashModalTeam.team_name}
            </h3>
            <input
              type="number"
              min={0}
              step="any"
              value={cashEditValue}
              onChange={(e) => setCashEditValue(e.target.value)}
              className="w-full rounded-lg bg-[#07090e] border border-[#1e2738] px-3 py-2 text-sm font-mono text-slate-100 mb-4"
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setCashModalTeam(null)}
                className="px-3 py-1.5 rounded-lg border border-[#1e2738] text-xs text-slate-300"
              >
                Cancel
              </button>
              <button
                disabled={busy}
                onClick={async () => {
                  await handleTeamAction(
                    cashModalTeam.id,
                    { action: "EDIT_CASH", cash_balance: Number(cashEditValue) },
                    `Updated cash balance for ${cashModalTeam.team_name}.`
                  );
                  setCashModalTeam(null);
                }}
                className="px-4 py-1.5 rounded-lg bg-cyan-500 text-slate-950 font-bold text-xs"
              >
                Save Cash
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Reset Password */}
      {pwModalTeam && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-xl bg-[#0d111a] border border-[#1e2738] p-6">
            <h3 className="text-sm font-bold text-slate-100 mb-2">
              Reset Password — {pwModalTeam.team_name}
            </h3>
            <input
              type="password"
              minLength={5}
              maxLength={12}
              placeholder="New password (5–12 chars)"
              value={pwEditValue}
              onChange={(e) => setPwEditValue(e.target.value)}
              className="w-full rounded-lg bg-[#07090e] border border-[#1e2738] px-3 py-2 text-sm text-slate-100 mb-4"
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setPwModalTeam(null)}
                className="px-3 py-1.5 rounded-lg border border-[#1e2738] text-xs text-slate-300"
              >
                Cancel
              </button>
              <button
                disabled={busy || pwEditValue.length < 5 || pwEditValue.length > 12}
                onClick={async () => {
                  await handleTeamAction(
                    pwModalTeam.id,
                    { action: "RESET_PASSWORD", new_password: pwEditValue },
                    `Password reset for ${pwModalTeam.team_name}.`
                  );
                  setPwModalTeam(null);
                }}
                className="px-4 py-1.5 rounded-lg bg-amber-500 text-slate-950 font-bold text-xs disabled:opacity-50"
              >
                Reset Password
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Edit Stock */}
      {editingStock && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-xl bg-[#0d111a] border border-[#1e2738] p-6">
            <h3 className="text-sm font-bold text-slate-100 mb-3">
              Edit Stock — {editingStock.ticker}
            </h3>
            <form onSubmit={handleSaveStockEdit} className="space-y-3">
              <input
                type="text"
                required
                value={stockEditDraft.name}
                onChange={(e) =>
                  setStockEditDraft((p) => ({ ...p, name: e.target.value }))
                }
                placeholder="Name"
                className="w-full rounded-lg bg-[#07090e] border border-[#1e2738] px-3 py-2 text-xs text-slate-100"
              />
              <input
                type="text"
                required
                value={stockEditDraft.sector}
                onChange={(e) =>
                  setStockEditDraft((p) => ({ ...p, sector: e.target.value }))
                }
                placeholder="Sector"
                className="w-full rounded-lg bg-[#07090e] border border-[#1e2738] px-3 py-2 text-xs text-slate-100"
              />
              <input
                type="number"
                required
                min={1}
                step="0.01"
                value={stockEditDraft.current_price}
                onChange={(e) =>
                  setStockEditDraft((p) => ({
                    ...p,
                    current_price: e.target.value,
                  }))
                }
                placeholder="Current Price"
                className="w-full rounded-lg bg-[#07090e] border border-[#1e2738] px-3 py-2 text-xs font-mono text-slate-100"
              />
              <input
                type="number"
                required
                min={0}
                max={25}
                step="0.1"
                value={stockEditDraft.volatility_pct}
                onChange={(e) =>
                  setStockEditDraft((p) => ({
                    ...p,
                    volatility_pct: e.target.value,
                  }))
                }
                placeholder="Volatility %"
                className="w-full rounded-lg bg-[#07090e] border border-[#1e2738] px-3 py-2 text-xs font-mono text-slate-100"
              />
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingStock(null)}
                  className="px-3 py-1.5 rounded-lg border border-[#1e2738] text-xs text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-1.5 rounded-lg bg-cyan-500 text-slate-950 font-bold text-xs"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Team Detailed Trading Breakdown (Judges Evaluation) */}
      {(loadingTeamDetails || selectedTeamDetails) && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          onClick={() => {
            if (!loadingTeamDetails) setSelectedTeamDetails(null);
          }}
        >
          <div
            className="w-full max-w-4xl max-h-[90vh] rounded-xl bg-[#0d111a] border border-[#1e2738] flex flex-col overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {loadingTeamDetails || !selectedTeamDetails ? (
              <div className="p-10 text-center text-xs font-mono text-slate-300">
                Loading participant trading details...
              </div>
            ) : (
              <>
                <div className="px-6 py-4 border-b border-[#1e2738] flex items-start justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2.5">
                      <h3 className="text-base font-bold text-slate-100">
                        {selectedTeamDetails.team.team_name}
                      </h3>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold ${
                          selectedTeamDetails.team.status === "APPROVED"
                            ? "bg-emerald-500/15 text-emerald-400"
                            : selectedTeamDetails.team.status === "PENDING"
                            ? "bg-amber-500/15 text-amber-300"
                            : "bg-rose-500/15 text-rose-400"
                        }`}
                      >
                        {selectedTeamDetails.team.status}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {selectedTeamDetails.team.participant_names} •{" "}
                      {selectedTeamDetails.team.college} •{" "}
                      <span className="font-mono">
                        {selectedTeamDetails.team.username}
                      </span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedTeamDetails(null)}
                    className="p-1.5 rounded-lg bg-[#131926] border border-[#1e2738] text-slate-400 hover:text-slate-100"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="p-6 overflow-y-auto space-y-6">
                  {/* Top Summary Metrics */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                    <div className="rounded-lg bg-[#07090e] border border-[#1e2738] p-3">
                      <div className="text-[10px] font-mono uppercase text-slate-400">
                        Net Worth
                      </div>
                      <div className="text-sm font-mono font-bold text-cyan-300 mt-1 tabular-nums">
                        {formatINR(selectedTeamDetails.team.total_net_worth)}
                      </div>
                    </div>
                    <div className="rounded-lg bg-[#07090e] border border-[#1e2738] p-3">
                      <div className="text-[10px] font-mono uppercase text-slate-400">
                        Overall Return
                      </div>
                      <div
                        className={`text-sm font-mono font-bold mt-1 tabular-nums ${
                          selectedTeamDetails.team.return_pct >= 0
                            ? "text-emerald-400"
                            : "text-rose-400"
                        }`}
                      >
                        {formatPct(selectedTeamDetails.team.return_pct)}
                      </div>
                    </div>
                    <div className="rounded-lg bg-[#07090e] border border-[#1e2738] p-3">
                      <div className="text-[10px] font-mono uppercase text-slate-400">
                        Traded Volume
                      </div>
                      <div className="text-sm font-mono font-bold text-slate-100 mt-1 tabular-nums">
                        {formatINR(selectedTeamDetails.stats.total_traded_volume)}
                      </div>
                    </div>
                    <div className="rounded-lg bg-[#07090e] border border-[#1e2738] p-3">
                      <div className="text-[10px] font-mono uppercase text-slate-400">
                        Total Trades
                      </div>
                      <div className="text-sm font-mono font-bold text-slate-100 mt-1 tabular-nums">
                        {selectedTeamDetails.stats.total_trades}{" "}
                        <span className="text-[10px] text-slate-400 font-normal">
                          ({selectedTeamDetails.stats.total_shares_traded} sh)
                        </span>
                      </div>
                    </div>
                    <div className="rounded-lg bg-[#07090e] border border-[#1e2738] p-3">
                      <div className="text-[10px] font-mono uppercase text-slate-400">
                        Realized P&amp;L
                      </div>
                      <div
                        className={`text-sm font-mono font-bold mt-1 tabular-nums ${
                          selectedTeamDetails.stats.realized_pnl >= 0
                            ? "text-emerald-400"
                            : "text-rose-400"
                        }`}
                      >
                        {selectedTeamDetails.stats.realized_pnl >= 0 ? "+" : ""}
                        {formatINR(selectedTeamDetails.stats.realized_pnl)}
                      </div>
                    </div>
                    <div className="rounded-lg bg-[#07090e] border border-[#1e2738] p-3">
                      <div className="text-[10px] font-mono uppercase text-slate-400">
                        Unrealized P&amp;L
                      </div>
                      <div
                        className={`text-sm font-mono font-bold mt-1 tabular-nums ${
                          selectedTeamDetails.stats.unrealized_pnl >= 0
                            ? "text-emerald-400"
                            : "text-rose-400"
                        }`}
                      >
                        {selectedTeamDetails.stats.unrealized_pnl >= 0 ? "+" : ""}
                        {formatINR(selectedTeamDetails.stats.unrealized_pnl)}
                      </div>
                    </div>
                  </div>

                  {/* Order Type Breakdown */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
                    <div className="rounded-lg bg-[#07090e] border border-emerald-500/20 px-3 py-2 flex items-center justify-between">
                      <span className="text-emerald-400 font-bold">
                        BUY ({selectedTeamDetails.stats.buy_count})
                      </span>
                      <span className="text-slate-200 tabular-nums">
                        {formatINR(selectedTeamDetails.stats.buy_volume)}
                      </span>
                    </div>
                    <div className="rounded-lg bg-[#07090e] border border-rose-500/20 px-3 py-2 flex items-center justify-between">
                      <span className="text-rose-400 font-bold">
                        SELL ({selectedTeamDetails.stats.sell_count})
                      </span>
                      <span className="text-slate-200 tabular-nums">
                        {formatINR(selectedTeamDetails.stats.sell_volume)}
                      </span>
                    </div>
                    <div className="rounded-lg bg-[#07090e] border border-amber-500/20 px-3 py-2 flex items-center justify-between">
                      <span className="text-amber-300 font-bold">
                        SHORT ({selectedTeamDetails.stats.short_count})
                      </span>
                      <span className="text-slate-200 tabular-nums">
                        {formatINR(selectedTeamDetails.stats.short_volume)}
                      </span>
                    </div>
                    <div className="rounded-lg bg-[#07090e] border border-cyan-500/20 px-3 py-2 flex items-center justify-between">
                      <span className="text-cyan-300 font-bold">
                        COVER ({selectedTeamDetails.stats.cover_count})
                      </span>
                      <span className="text-slate-200 tabular-nums">
                        {formatINR(selectedTeamDetails.stats.cover_volume)}
                      </span>
                    </div>
                  </div>

                  {/* Per-Stock Activity */}
                  <div className="rounded-lg border border-[#1e2738] overflow-hidden">
                    <div className="px-4 py-2.5 bg-[#07090e] border-b border-[#1e2738] text-[11px] font-mono font-bold uppercase text-slate-300">
                      Per-Stock Trading Breakdown ({selectedTeamDetails.stockBreakdown.length})
                    </div>
                    {selectedTeamDetails.stockBreakdown.length === 0 ? (
                      <div className="p-4 text-xs text-slate-500">
                        This team has not traded any stocks yet.
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs text-left font-mono tabular-nums">
                          <thead className="bg-[#07090e]/60 text-slate-400 text-[10px] uppercase">
                            <tr>
                              <th className="px-4 py-2">Ticker</th>
                              <th className="px-3 py-2 text-right">Trades</th>
                              <th className="px-3 py-2 text-right">Shares Traded</th>
                              <th className="px-3 py-2 text-right">Traded Volume</th>
                              <th className="px-3 py-2 text-right">Open Qty</th>
                              <th className="px-3 py-2 text-right">Realized P&amp;L</th>
                              <th className="px-4 py-2 text-right">Unrealized P&amp;L</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#1e2738]/60">
                            {selectedTeamDetails.stockBreakdown.map((sb) => (
                              <tr key={sb.ticker}>
                                <td className="px-4 py-2 font-bold text-slate-100">
                                  {sb.ticker}
                                </td>
                                <td className="px-3 py-2 text-right text-slate-300">
                                  {sb.trades_count}
                                </td>
                                <td className="px-3 py-2 text-right text-slate-300">
                                  {sb.shares_traded}
                                </td>
                                <td className="px-3 py-2 text-right text-slate-100">
                                  {formatINR(sb.traded_volume)}
                                </td>
                                <td className="px-3 py-2 text-right text-cyan-300">
                                  {sb.current_qty}
                                </td>
                                <td
                                  className={`px-3 py-2 text-right ${
                                    sb.realized_pnl >= 0
                                      ? "text-emerald-400"
                                      : "text-rose-400"
                                  }`}
                                >
                                  {sb.realized_pnl >= 0 ? "+" : ""}
                                  {formatINR(sb.realized_pnl)}
                                </td>
                                <td
                                  className={`px-4 py-2 text-right ${
                                    sb.unrealized_pnl >= 0
                                      ? "text-emerald-400"
                                      : "text-rose-400"
                                  }`}
                                >
                                  {sb.unrealized_pnl >= 0 ? "+" : ""}
                                  {formatINR(sb.unrealized_pnl)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  {/* Open Holdings */}
                  <div className="rounded-lg border border-[#1e2738] overflow-hidden">
                    <div className="px-4 py-2.5 bg-[#07090e] border-b border-[#1e2738] text-[11px] font-mono font-bold uppercase text-slate-300">
                      Open Holdings ({selectedTeamDetails.holdings.length})
                    </div>
                    {selectedTeamDetails.holdings.length === 0 ? (
                      <div className="p-4 text-xs text-slate-500">
                        No open holdings.
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs text-left font-mono tabular-nums">
                          <thead className="bg-[#07090e]/60 text-slate-400 text-[10px] uppercase">
                            <tr>
                              <th className="px-4 py-2">Ticker</th>
                              <th className="px-3 py-2 text-right">Qty</th>
                              <th className="px-3 py-2 text-right">Avg Price</th>
                              <th className="px-3 py-2 text-right">LTP</th>
                              <th className="px-3 py-2 text-right">Market Value</th>
                              <th className="px-4 py-2 text-right">Unrealized P&amp;L</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#1e2738]/60">
                            {selectedTeamDetails.holdings.map((h) => (
                              <tr key={h.id}>
                                <td className="px-4 py-2 font-bold text-slate-100">
                                  {h.ticker}{" "}
                                  {h.quantity < 0 && (
                                    <span className="ml-1 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 text-[9px]">
                                      SHORT
                                    </span>
                                  )}
                                </td>
                                <td className="px-3 py-2 text-right text-slate-200">
                                  {h.quantity}
                                </td>
                                <td className="px-3 py-2 text-right text-slate-300">
                                  {formatINR(h.avg_price)}
                                </td>
                                <td className="px-3 py-2 text-right text-slate-100">
                                  {formatINR(h.current_price)}
                                </td>
                                <td className="px-3 py-2 text-right text-slate-200">
                                  {formatINR(h.market_value)}
                                </td>
                                <td
                                  className={`px-4 py-2 text-right font-semibold ${
                                    h.unrealized_pnl >= 0
                                      ? "text-emerald-400"
                                      : "text-rose-400"
                                  }`}
                                >
                                  {h.unrealized_pnl >= 0 ? "+" : ""}
                                  {formatINR(h.unrealized_pnl)} ({formatPct(h.unrealized_pnl_pct)})
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  {/* Full Order History */}
                  <div className="rounded-lg border border-[#1e2738] overflow-hidden">
                    <div className="px-4 py-2.5 bg-[#07090e] border-b border-[#1e2738] text-[11px] font-mono font-bold uppercase text-slate-300">
                      Executed Orders Ledger ({selectedTeamDetails.orders.length})
                    </div>
                    {selectedTeamDetails.orders.length === 0 ? (
                      <div className="p-4 text-xs text-slate-500">
                        No executed orders recorded.
                      </div>
                    ) : (
                      <div className="overflow-x-auto max-h-64 overflow-y-auto">
                        <table className="w-full text-xs text-left font-mono tabular-nums">
                          <thead className="bg-[#07090e]/60 text-slate-400 text-[10px] uppercase">
                            <tr>
                              <th className="px-4 py-2">Time</th>
                              <th className="px-3 py-2">Ticker</th>
                              <th className="px-3 py-2">Side</th>
                              <th className="px-3 py-2 text-right">Qty</th>
                              <th className="px-3 py-2 text-right">Price</th>
                              <th className="px-3 py-2 text-right">Total</th>
                              <th className="px-4 py-2 text-right">Realized P&amp;L</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#1e2738]/60">
                            {selectedTeamDetails.orders.map((o) => (
                              <tr key={o.id}>
                                <td className="px-4 py-2 text-slate-400">
                                  {formatTime(o.created_at)}
                                </td>
                                <td className="px-3 py-2 font-bold text-slate-100">
                                  {o.ticker}
                                </td>
                                <td className="px-3 py-2">
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                      o.side === "BUY" || o.side === "COVER"
                                        ? "bg-emerald-500/15 text-emerald-400"
                                        : "bg-rose-500/15 text-rose-400"
                                    }`}
                                  >
                                    {o.side}
                                  </span>
                                </td>
                                <td className="px-3 py-2 text-right text-slate-200">
                                  {o.quantity}
                                </td>
                                <td className="px-3 py-2 text-right text-slate-300">
                                  {formatINR(o.price)}
                                </td>
                                <td className="px-3 py-2 text-right text-slate-100">
                                  {formatINR(o.total_value)}
                                </td>
                                <td
                                  className={`px-4 py-2 text-right ${
                                    o.realized_pnl > 0
                                      ? "text-emerald-400"
                                      : o.realized_pnl < 0
                                      ? "text-rose-400"
                                      : "text-slate-500"
                                  }`}
                                >
                                  {o.realized_pnl === 0
                                    ? "—"
                                    : `${o.realized_pnl > 0 ? "+" : ""}${formatINR(o.realized_pnl)}`}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
