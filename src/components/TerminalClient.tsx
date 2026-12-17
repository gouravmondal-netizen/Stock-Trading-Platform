"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Bell,
  Clock,
  Lock,
  LogOut,
  Newspaper,
  PauseCircle,
  Search,
  Snowflake,
  TrendingUp,
  Volume2,
  VolumeX,
  Zap,
} from "lucide-react";
import StockChart from "./StockChart";
import { playCrashBuzzer, unlockCrashBuzzerAudio } from "@/lib/crash-buzzer";
import { formatCountdown, formatINR, formatPct, formatTime } from "@/lib/format";
import { buildPortfolioView } from "@/lib/trade-math";
import type {
  NewsFlash,
  OrderRecord,
  ParticipantProfile,
  PricePoint,
  Stock,
  SystemSettings,
} from "@/lib/types";

interface TerminalClientProps {
  initialUser: ParticipantProfile;
  initialSettings: SystemSettings;
  initialStocks: Stock[];
  initialNews: NewsFlash[];
  initialHoldings: Array<{
    id: string;
    stock_id: string;
    quantity: number;
    avg_price: number;
  }>;
  initialOrders: OrderRecord[];
}

interface ToastItem {
  id: string;
  title: string;
  body?: string;
  tone: "bull" | "bear" | "info";
}

export default function TerminalClient({
  initialUser,
  initialSettings,
  initialStocks,
  initialNews,
  initialHoldings,
  initialOrders,
}: TerminalClientProps) {
  const router = useRouter();
  const [user, setUser] = useState<ParticipantProfile>(initialUser);
  const [settings, setSettings] = useState<SystemSettings>(initialSettings);
  const [stocks, setStocks] = useState<Stock[]>(initialStocks);
  const [news, setNews] = useState<NewsFlash[]>(initialNews);
  const [rawHoldings, setRawHoldings] = useState(initialHoldings);
  const [orders, setOrders] = useState<OrderRecord[]>(initialOrders);

  const [selectedStockId, setSelectedStockId] = useState<string>(
    initialStocks[0]?.id ?? ""
  );
  const [chartHistory, setChartHistory] = useState<PricePoint[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeTab, setActiveTab] = useState<"holdings" | "orders">("holdings");
  const [connected, setConnected] = useState(false);

  // Order ticket state
  const [orderAction, setOrderAction] = useState<"BUY" | "SELL" | "SHORT">("BUY");
  const [orderMode, setOrderMode] = useState<"SHARES" | "AMOUNT">("SHARES");
  const [quantityInput, setQuantityInput] = useState("10");
  const [amountInput, setAmountInput] = useState("25000");
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [orderError, setOrderError] = useState<string | null>(null);

  // Price flash highlights & Toast queue
  const prevPricesRef = useRef<Record<string, number>>(
    Object.fromEntries(initialStocks.map((s) => [s.id, s.current_price]))
  );
  const [priceFlash, setPriceFlash] = useState<Record<string, "up" | "down">>({});
  const seenNewsIdsRef = useRef<Set<string>>(new Set(initialNews.map((n) => n.id)));
  const seenCrashAlertIdRef = useRef<string | null>(
    initialSettings.crash_alert_until &&
      new Date(initialSettings.crash_alert_until).getTime() > Date.now()
      ? null
      : initialSettings.crash_alert_id ?? null
  );
  const [audioMuted, setAudioMuted] = useState(false);
  const audioMutedRef = useRef(false);
  const [audioNeedsTap, setAudioNeedsTap] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  useEffect(() => {
    audioMutedRef.current = audioMuted;
  }, [audioMuted]);

  const pushToast = useCallback((toast: Omit<ToastItem, "id">) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [{ ...toast, id }, ...prev].slice(0, 4));
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5500);
  }, []);

  const handleCrashAlert = useCallback(
    async (incoming: SystemSettings) => {
      if (!incoming.crash_alert_id || !incoming.crash_alert_until) return;
      const untilMs = new Date(incoming.crash_alert_until).getTime();
      if (!Number.isFinite(untilMs) || untilMs <= Date.now()) return;
      if (seenCrashAlertIdRef.current === incoming.crash_alert_id) return;

      seenCrashAlertIdRef.current = incoming.crash_alert_id;
      setNowMs(Date.now());
      pushToast({
        title: "MARKET CRASH BUZZER ACTIVE",
        body:
          incoming.crash_alert_message ||
          "Prepare positions — sharp downward move imminent!",
        tone: "bear",
      });

      if (!audioMutedRef.current) {
        const played = await playCrashBuzzer();
        setAudioNeedsTap(!played);
      }
    },
    [pushToast]
  );

  // Unlock browser Web Audio on first user interaction + check initial alert
  useEffect(() => {
    const unlock = () => {
      unlockCrashBuzzerAudio().then((ready) => {
        if (ready) setAudioNeedsTap(false);
      });
    };
    window.addEventListener("pointerdown", unlock, { passive: true });
    window.addEventListener("keydown", unlock, { passive: true });
    handleCrashAlert(initialSettings);

    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, [handleCrashAlert, initialSettings]);

  const crashUntilMs = settings.crash_alert_until
    ? new Date(settings.crash_alert_until).getTime()
    : 0;
  const crashRemainingSec =
    settings.crash_alert_id && crashUntilMs > nowMs
      ? Math.ceil((crashUntilMs - nowMs) / 1000)
      : 0;

  const roundEndsAtMs = settings.round_ends_at
    ? new Date(settings.round_ends_at).getTime()
    : 0;
  const roundRemainingSec =
    settings.round_ends_at && roundEndsAtMs > nowMs
      ? Math.ceil((roundEndsAtMs - nowMs) / 1000)
      : 0;

  // Live ticker while either crash buzzer or trading round countdown is active
  useEffect(() => {
    const crashTarget =
      settings.crash_alert_id && settings.crash_alert_until
        ? new Date(settings.crash_alert_until).getTime()
        : 0;
    const roundTarget = settings.round_ends_at
      ? new Date(settings.round_ends_at).getTime()
      : 0;
    const maxTarget = Math.max(
      Number.isFinite(crashTarget) ? crashTarget : 0,
      Number.isFinite(roundTarget) ? roundTarget : 0
    );
    if (maxTarget <= Date.now()) return;

    setNowMs(Date.now());
    const timer = setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      if (current >= maxTarget + 1000) {
        clearInterval(timer);
      }
    }, 500);

    return () => clearInterval(timer);
  }, [settings.crash_alert_id, settings.crash_alert_until, settings.round_ends_at]);

  const refreshPortfolio = useCallback(async () => {
    try {
      const res = await fetch("/api/portfolio", { cache: "no-store" });
      if (res.status === 401) {
        router.push("/login");
        router.refresh();
        return;
      }
      if (!res.ok) return;
      const data = await res.json();
      setUser(data.user);
      setRawHoldings(
        (data.holdings || []).map(
          (h: { id: string; stock_id: string; quantity: number; avg_price: number }) => ({
            id: h.id,
            stock_id: h.stock_id,
            quantity: h.quantity,
            avg_price: h.avg_price,
          })
        )
      );
      setOrders(data.orders || []);
    } catch {
      // Ignore transient refresh failure
    }
  }, [router]);

  // Real-time SSE market stream subscription
  useEffect(() => {
    let active = true;
    const es = new EventSource("/api/stream?channel=terminal");

    es.onopen = () => {
      if (active) setConnected(true);
    };

    es.addEventListener("market", (event) => {
      if (!active) return;
      try {
        const payload = JSON.parse((event as MessageEvent).data) as {
          settings: SystemSettings;
          stocks: Stock[];
          news: NewsFlash[];
        };

        setSettings(payload.settings);
        setStocks(payload.stocks);
        setConnected(true);
        handleCrashAlert(payload.settings);

        // Detect price flashes
        const nextFlashes: Record<string, "up" | "down"> = {};
        for (const s of payload.stocks) {
          const prev = prevPricesRef.current[s.id];
          if (prev !== undefined && s.current_price !== prev) {
            nextFlashes[s.id] = s.current_price > prev ? "up" : "down";
          }
          prevPricesRef.current[s.id] = s.current_price;
        }
        if (Object.keys(nextFlashes).length > 0) {
          setPriceFlash(nextFlashes);
          setTimeout(() => {
            if (active) setPriceFlash({});
          }, 600);
        }

        // Detect newly published Admin news flashes -> trigger live toast
        setNews(payload.news);
        for (const item of payload.news) {
          if (!seenNewsIdsRef.current.has(item.id)) {
            seenNewsIdsRef.current.add(item.id);
            pushToast({
              title: `MARKET FLASH: ${item.title}`,
              body: item.body || undefined,
              tone:
                item.sentiment === "BULLISH"
                  ? "bull"
                  : item.sentiment === "BEARISH"
                  ? "bear"
                  : "info",
            });
          }
        }
      } catch {
        // Ignore malformed frame
      }
    });

    es.onerror = () => {
      if (active) setConnected(false);
    };

    // Periodic account/status check every 15s (enforces live Admin suspension / cash edits)
    const statusTimer = setInterval(() => {
      refreshPortfolio();
    }, 15_000);

    return () => {
      active = false;
      es.close();
      clearInterval(statusTimer);
    };
  }, [handleCrashAlert, pushToast, refreshPortfolio]);

  // Fetch historical chart series whenever selected stock changes
  useEffect(() => {
    if (!selectedStockId) return;
    let active = true;
    fetch(`/api/stocks/${selectedStockId}/history`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data?.points) {
          setChartHistory(data.points);
        }
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, [selectedStockId]);

  const selectedStock = useMemo(
    () => stocks.find((s) => s.id === selectedStockId) ?? stocks[0] ?? null,
    [stocks, selectedStockId]
  );

  const { holdings, summary } = useMemo(
    () =>
      buildPortfolioView(
        user.cash_balance,
        user.starting_capital,
        rawHoldings,
        stocks
      ),
    [user.cash_balance, user.starting_capital, rawHoldings, stocks]
  );

  const selectedHolding = useMemo(
    () => holdings.find((h) => h.stock_id === selectedStock?.id) ?? null,
    [holdings, selectedStock?.id]
  );

  const filteredStocks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return stocks;
    return stocks.filter(
      (s) =>
        s.ticker.toLowerCase().includes(q) ||
        s.name.toLowerCase().includes(q) ||
        s.sector.toLowerCase().includes(q)
    );
  }, [stocks, searchQuery]);

  const estimatedShares = useMemo(() => {
    if (!selectedStock) return 0;
    if (orderMode === "SHARES") {
      const q = Math.floor(Number(quantityInput));
      return Number.isFinite(q) && q > 0 ? q : 0;
    }
    const amt = Number(amountInput);
    if (!Number.isFinite(amt) || amt <= 0) return 0;
    return Math.floor(amt / selectedStock.current_price);
  }, [orderMode, quantityInput, amountInput, selectedStock]);

  const estimatedOrderValue = selectedStock
    ? estimatedShares * selectedStock.current_price
    : 0;

  async function handleExecuteOrder(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedStock) return;
    setOrderError(null);
    setSubmittingOrder(true);

    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          stockId: selectedStock.id,
          action: orderAction,
          orderMode,
          quantity: orderMode === "SHARES" ? Number(quantityInput) : undefined,
          amount: orderMode === "AMOUNT" ? Number(amountInput) : undefined,
          allowShort: orderAction === "SHORT",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setOrderError(data.error || "Order rejected.");
        return;
      }

      await refreshPortfolio();
      pushToast({
        title: `${data.order.side} ${data.order.quantity} ${data.order.ticker}`,
        body: `Executed @ ${formatINR(data.order.price)} (${formatINR(data.order.total_value)})`,
        tone:
          data.order.side === "BUY" || data.order.side === "COVER"
            ? "bull"
            : "bear",
      });
    } catch {
      setOrderError("Network error submitting order.");
    } finally {
      setSubmittingOrder(false);
    }
  }

  async function handleQuickClose(stockId: string, currentQty: number) {
    setOrderError(null);
    setSubmittingOrder(true);
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          stockId,
          action: currentQty > 0 ? "SELL" : "BUY",
          orderMode: "SHARES",
          quantity: Math.abs(currentQty),
          allowShort: false,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast({
          title: "Close Position Failed",
          body: data.error || "Unable to close position.",
          tone: "bear",
        });
        return;
      }
      await refreshPortfolio();
      pushToast({
        title: `Closed ${data.order.ticker} position`,
        body: `${data.order.side} ${data.order.quantity} @ ${formatINR(data.order.price)}`,
        tone: "info",
      });
    } finally {
      setSubmittingOrder(false);
    }
  }

  async function handleSignOut() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  const tradingBlockedReason =
    settings.market_state !== "ACTIVE"
      ? settings.market_state === "WAITING"
        ? "Market is in PRE-MARKET (WAITING) state."
        : settings.market_state === "PAUSED"
        ? "Market trading is currently PAUSED by Admin."
        : "Trading round has ENDED. Terminal is locked."
      : selectedStock?.is_frozen
      ? `${selectedStock.ticker} is halted (Circuit Breaker active).`
      : orderAction === "BUY" && !settings.buy_enabled
      ? "Buying is currently disabled by the Admin."
      : orderAction === "SELL" && !settings.sell_enabled
      ? "Selling is currently disabled by the Admin."
      : orderAction === "SELL" && (!selectedHolding || selectedHolding.quantity <= 0)
      ? "No long shares held to sell. Switch to SHORT to short-sell."
      : orderAction === "SHORT" && !settings.short_selling_enabled
      ? "Short-selling is currently disabled by the Admin."
      : orderAction === "SHORT" && selectedStock && !selectedStock.allow_short
      ? `Short-selling is disabled for ${selectedStock.ticker} by the Admin.`
      : orderAction === "SHORT" && selectedHolding && selectedHolding.quantity > 0
      ? "Close your long position first (SELL) before opening a SHORT."
      : null;

  const renderSentimentBadge = (sentiment: NewsFlash["sentiment"]) => {
    if (sentiment === "BULLISH") {
      return (
        <span
          title="Bullish"
          aria-label="Bullish"
          className="inline-flex items-center justify-center px-1.5 py-1 rounded bg-emerald-500/15"
        >
          <svg
            viewBox="0 0 12 12"
            className="w-3 h-3 fill-emerald-400"
            aria-hidden="true"
          >
            <polygon points="6,1 11.5,11 0.5,11" />
          </svg>
        </span>
      );
    }
    if (sentiment === "BEARISH") {
      return (
        <span
          title="Bearish"
          aria-label="Bearish"
          className="inline-flex items-center justify-center px-1.5 py-1 rounded bg-rose-500/15"
        >
          <svg
            viewBox="0 0 12 12"
            className="w-3 h-3 fill-rose-500"
            aria-hidden="true"
          >
            <polygon points="0.5,1 11.5,1 6,11" />
          </svg>
        </span>
      );
    }
    return (
      <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-slate-700/50 text-slate-300">
        {sentiment}
      </span>
    );
  };

  if (!settings.terminal_enabled) {
    return (
      <div className="min-h-screen bg-[#07090e] text-slate-200 flex flex-col">
        <header className="border-b border-[#1e2738] bg-[#0d111a] px-6 py-4">
          <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-slate-800 border border-[#1e2738] flex items-center justify-center text-slate-400">
                <TrendingUp className="w-5 h-5" />
              </div>
              <div>
                <div className="font-mono font-bold text-sm text-slate-100">
                  {user.team_name}
                </div>
                <div className="text-[11px] font-mono text-slate-400">
                  MARKET RUSH • {settings.market_state}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <a
                href="/"
                className="px-3 py-1.5 rounded-lg border border-[#1e2738] text-xs font-mono text-slate-300 hover:border-slate-500"
              >
                Home
              </a>
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#1e2738] text-xs text-slate-300 hover:text-white hover:border-slate-500"
              >
                <LogOut className="w-3.5 h-3.5" />
                Logout
              </button>
            </div>
          </div>
        </header>
        <main className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-lg w-full rounded-2xl bg-[#0d111a] border border-[#1e2738] p-8 text-center">
            <div className="w-14 h-14 rounded-2xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-400 mx-auto mb-4">
              <Lock className="w-7 h-7" />
            </div>
            <div className="text-xs font-mono uppercase tracking-widest text-rose-400 mb-2">
              TERMINAL ACCESS PAUSED
            </div>
            <h1 className="text-xl font-bold text-slate-100">
              Participant Trading Screen is Turned Off
            </h1>
            <p className="text-sm text-slate-400 mt-2 leading-relaxed">
              The event Admin has turned off the participant trading screen following the round.
              If re-enabled by the organizers, your terminal will resume automatically.
            </p>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#07090e] text-slate-200 flex flex-col">
      {/* Toast Notifications */}
      {toasts.length > 0 && (
        <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`pointer-events-auto rounded-xl border p-3.5 shadow-2xl backdrop-blur bg-[#0d111a]/95 ${
                t.tone === "bull"
                  ? "border-emerald-500/40"
                  : t.tone === "bear"
                  ? "border-rose-500/40"
                  : "border-cyan-500/40"
              }`}
            >
              <div className="flex items-center gap-2 text-xs font-bold text-slate-100">
                {t.tone === "bull" ? (
                  <svg
                    viewBox="0 0 12 12"
                    className="w-3.5 h-3.5 shrink-0 fill-emerald-400"
                    aria-label="Bullish"
                  >
                    <polygon points="6,1 11.5,11 0.5,11" />
                  </svg>
                ) : t.tone === "bear" ? (
                  <svg
                    viewBox="0 0 12 12"
                    className="w-3.5 h-3.5 shrink-0 fill-rose-500"
                    aria-label="Bearish"
                  >
                    <polygon points="0.5,1 11.5,1 6,11" />
                  </svg>
                ) : (
                  <Bell className="w-3.5 h-3.5 shrink-0 text-cyan-400" />
                )}
                <span>{t.title}</span>
              </div>
              {t.body && (
                <p className="text-[11px] text-slate-300 mt-1 leading-relaxed">
                  {t.body}
                </p>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Live Scrolling News Ticker */}
      <div className="h-12 bg-[#0a0e17] border-b border-[#1e2738] overflow-hidden flex items-center">
        <div className="px-4 h-full bg-cyan-500/15 border-r border-[#1e2738] flex items-center gap-2 text-xs font-mono font-bold tracking-wider text-cyan-400 shrink-0 z-10">
          <Zap className="w-4 h-4" />
          FLASH WIRE
        </div>
        <div className="flex-1 overflow-hidden whitespace-nowrap">
          <div
            className="inline-flex animate-marquee gap-12 text-sm font-mono text-slate-300 pl-4"
            style={{
              animationDuration: `${Math.max(
                5,
                settings.flash_wire_speed_seconds || 35
              )}s`,
            }}
          >
            {news.length === 0 ? (
              <span className="text-slate-500">
                MARKET RUSH LIVE WIRE • AWAITING NEWS FLASHES FROM ADMIN DESK
              </span>
            ) : (
              [...news, ...news].slice(0, 12).map((item, i) => (
                <span key={`${item.id}-${i}`} className="inline-flex items-center gap-2">
                  {renderSentimentBadge(item.sentiment)}
                  <span className="text-slate-100 font-semibold">{item.title}</span>
                  {item.body && <span className="text-slate-400">— {item.body}</span>}
                </span>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Market Crash Warning Buzzer Banner */}
      {crashRemainingSec > 0 && (
        <div className="bg-gradient-to-r from-rose-950 via-rose-900/95 to-rose-950 border-b border-rose-500/70 px-4 lg:px-6 py-2.5 animate-pulse">
          <div className="max-w-[1600px] mx-auto flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-rose-500 text-slate-950 shrink-0">
                <AlertTriangle className="w-4 h-4" />
              </span>
              <div>
                <div className="text-xs font-mono font-bold uppercase tracking-wider text-rose-100">
                  MARKET CRASH BUZZER • DROP IN {crashRemainingSec}s
                </div>
                <div className="text-xs text-rose-200">
                  {settings.crash_alert_message ||
                    "MARKET CRASH WARNING — SHARP SELL-OFF IMMINENT"}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {(audioNeedsTap || audioMuted) && (
                <button
                  type="button"
                  onClick={async () => {
                    setAudioMuted(false);
                    setAudioNeedsTap(false);
                    await unlockCrashBuzzerAudio();
                    await playCrashBuzzer();
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-rose-500 hover:bg-rose-400 text-slate-950 font-mono font-bold text-[11px]"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  Sound Siren
                </button>
              )}
              <span className="px-3 py-1 rounded bg-slate-950/70 border border-rose-400/50 font-mono font-bold text-sm text-rose-200 tabular-nums">
                -{crashRemainingSec}s
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Top Navigation & Private Portfolio Summary Bar */}
      <header className="border-b border-[#1e2738] bg-[#0d111a] px-4 lg:px-6 py-3">
        <div className="max-w-[1600px] mx-auto flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          {/* Brand + Team + Market State */}
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
                <TrendingUp className="w-5 h-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-bold text-sm text-slate-100 tracking-wide">
                    {user.team_name}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${
                      settings.market_state === "ACTIVE"
                        ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                        : settings.market_state === "PAUSED"
                        ? "bg-amber-500/15 text-amber-400 border-amber-500/30"
                        : settings.market_state === "ENDED"
                        ? "bg-rose-500/15 text-rose-400 border-rose-500/30"
                        : "bg-slate-700/40 text-slate-300 border-slate-600"
                    }`}
                  >
                    {settings.market_state}
                  </span>
                  {roundRemainingSec > 0 && (
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono font-bold border tabular-nums ${
                        roundRemainingSec <= 60
                          ? "bg-rose-500/20 text-rose-300 border-rose-500/40 animate-pulse"
                          : roundRemainingSec <= 180
                          ? "bg-amber-500/20 text-amber-300 border-amber-500/40"
                          : "bg-cyan-500/15 text-cyan-300 border-cyan-500/30"
                      }`}
                    >
                      <Clock className="w-3 h-3" />
                      {formatCountdown(roundRemainingSec)}
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-slate-400 flex items-center gap-2 mt-0.5">
                  <span className="inline-flex items-center gap-1 font-mono">
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        connected ? "bg-emerald-400 animate-pulse" : "bg-amber-400"
                      }`}
                    />
                    {connected ? "LIVE FEED" : "RECONNECTING"}
                  </span>
                  <span>•</span>
                  <span className="truncate max-w-[200px]">{user.college}</span>
                  <span>•</span>
                  <button
                    type="button"
                    onClick={async () => {
                      const nextMuted = !audioMuted;
                      setAudioMuted(nextMuted);
                      if (!nextMuted) {
                        const ready = await unlockCrashBuzzerAudio();
                        setAudioNeedsTap(!ready);
                      }
                    }}
                    title="Toggle market crash buzzer audio alerts"
                    className="inline-flex items-center gap-1 font-mono text-[10px] px-1.5 py-0.5 rounded bg-[#07090e] border border-[#1e2738] text-slate-300 hover:border-slate-500"
                  >
                    {audioMuted ? (
                      <>
                        <VolumeX className="w-3 h-3 text-slate-500" />
                        MUTED
                      </>
                    ) : (
                      <>
                        <Volume2 className="w-3 h-3 text-cyan-400" />
                        BUZZER ON
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>

            <button
              onClick={handleSignOut}
              className="xl:hidden inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#1e2738] text-xs text-slate-300 hover:text-white hover:border-slate-500"
            >
              <LogOut className="w-3.5 h-3.5" />
              Logout
            </button>
          </div>

          {/* Strictly Private Financial Metrics */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 flex-1 xl:max-w-4xl">
            <div className="rounded-lg bg-[#07090e] border border-[#1e2738] px-3 py-2">
              <div className="text-[10px] font-mono uppercase text-slate-400">
                Available Cash
              </div>
              <div className="text-sm font-mono font-bold text-slate-100 tabular-nums mt-0.5">
                {formatINR(summary.cash_balance)}
              </div>
              {summary.locked_short_margin > 0 && (
                <div className="text-[10px] font-mono text-amber-400">
                  Free Margin: {formatINR(summary.available_margin)}
                </div>
              )}
            </div>

            <div className="rounded-lg bg-[#07090e] border border-[#1e2738] px-3 py-2">
              <div className="text-[10px] font-mono uppercase text-slate-400">
                Invested Value
              </div>
              <div className="text-sm font-mono font-bold text-slate-100 tabular-nums mt-0.5">
                {formatINR(summary.invested_value)}
              </div>
            </div>

            <div className="rounded-lg bg-[#07090e] border border-[#1e2738] px-3 py-2">
              <div className="text-[10px] font-mono uppercase text-slate-400">
                Portfolio Value
              </div>
              <div className="text-sm font-mono font-bold text-slate-100 tabular-nums mt-0.5">
                {formatINR(summary.current_portfolio_value)}
              </div>
            </div>

            <div className="rounded-lg bg-[#07090e] border border-cyan-500/30 px-3 py-2">
              <div className="text-[10px] font-mono uppercase text-cyan-400">
                Total Net Worth
              </div>
              <div className="text-sm font-mono font-bold text-cyan-300 tabular-nums mt-0.5">
                {formatINR(summary.total_net_worth)}
              </div>
            </div>

            <div className="col-span-2 sm:col-span-1 rounded-lg bg-[#07090e] border border-[#1e2738] px-3 py-2">
              <div className="text-[10px] font-mono uppercase text-slate-400">
                Unrealized P&amp;L
              </div>
              <div
                className={`text-sm font-mono font-bold tabular-nums mt-0.5 ${
                  summary.unrealized_pnl >= 0
                    ? "text-emerald-400"
                    : "text-rose-400"
                }`}
              >
                {summary.unrealized_pnl >= 0 ? "+" : ""}
                {formatINR(summary.unrealized_pnl)}{" "}
                <span className="text-[11px]">
                  ({formatPct(summary.unrealized_pnl_pct)})
                </span>
              </div>
            </div>
          </div>

          <button
            onClick={handleSignOut}
            className="hidden xl:inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#1e2738] text-xs text-slate-300 hover:text-white hover:border-slate-500 shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" />
            Logout
          </button>
        </div>
      </header>

      {/* Main 3-Column Trading Desk */}
      <div className="flex-1 max-w-[1600px] w-full mx-auto p-4 grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Market Watch */}
        <aside className="lg:col-span-3 rounded-xl bg-[#0d111a] border border-[#1e2738] flex flex-col overflow-hidden">
          <div className="p-3.5 border-b border-[#1e2738]">
            <div className="flex items-center justify-between mb-2.5">
              <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-cyan-400" />
                Market Watch ({stocks.length})
              </h2>
            </div>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter ticker or sector..."
                className="w-full rounded-lg bg-[#07090e] border border-[#1e2738] pl-8 pr-3 py-1.5 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-cyan-500"
              />
            </div>
          </div>

          <div className="divide-y divide-[#1e2738]/70 overflow-y-auto max-h-[640px]">
            {filteredStocks.map((stock) => {
              const change = stock.current_price - stock.previous_close;
              const changePct =
                stock.previous_close > 0
                  ? (change / stock.previous_close) * 100
                  : 0;
              const isSelected = selectedStock?.id === stock.id;
              const flash = priceFlash[stock.id];

              return (
                <button
                  key={stock.id}
                  onClick={() => setSelectedStockId(stock.id)}
                  className={`w-full text-left px-3.5 py-3 transition-colors flex items-center justify-between gap-2 ${
                    isSelected
                      ? "bg-[#131926] border-l-2 border-l-cyan-400"
                      : "hover:bg-[#131926]/50"
                  } ${
                    flash === "up"
                      ? "bg-emerald-500/10"
                      : flash === "down"
                      ? "bg-rose-500/10"
                      : ""
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono font-bold text-sm text-slate-100">
                        {stock.ticker}
                      </span>
                      {stock.is_frozen && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-cyan-500/15 border border-cyan-500/30 text-[9px] font-mono text-cyan-300">
                          <Snowflake className="w-2.5 h-2.5" />
                          FROZEN
                        </span>
                      )}
                      {!stock.allow_short && (
                        <span className="inline-flex items-center px-1 py-0.5 rounded bg-slate-800 border border-[#1e2738] text-[9px] font-mono text-slate-400">
                          NO SHORT
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">
                      {stock.name}
                    </div>
                    <div className="text-[10px] font-mono text-slate-500">
                      {stock.sector}
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div className="font-mono font-bold text-sm text-slate-100 tabular-nums">
                      {formatINR(stock.current_price)}
                    </div>
                    <div
                      className={`inline-flex items-center gap-0.5 text-[11px] font-mono font-semibold tabular-nums ${
                        change >= 0 ? "text-emerald-400" : "text-rose-400"
                      }`}
                    >
                      {change >= 0 ? (
                        <ArrowUpRight className="w-3 h-3" />
                      ) : (
                        <ArrowDownRight className="w-3 h-3" />
                      )}
                      {formatPct(changePct)}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Center: Interactive Chart + Holdings / Trade History */}
        <section className="lg:col-span-6 flex flex-col gap-4">
          {selectedStock && (
            <div className="rounded-xl bg-[#0d111a] border border-[#1e2738] p-4">
              <div className="flex flex-wrap items-start justify-between gap-4 mb-3">
                <div>
                  <div className="flex items-center gap-2.5">
                    <h1 className="text-lg font-mono font-bold text-slate-100">
                      {selectedStock.ticker}
                    </h1>
                    <span className="px-2 py-0.5 rounded bg-[#131926] border border-[#1e2738] text-[11px] font-mono text-slate-300">
                      {selectedStock.sector}
                    </span>
                    {selectedStock.is_frozen && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-cyan-500/15 border border-cyan-500/30 text-[11px] font-mono text-cyan-300">
                        <Snowflake className="w-3 h-3" />
                        CIRCUIT BREAKER ACTIVE
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {selectedStock.name}
                  </p>
                </div>

                <div className="text-right">
                  <div className="text-2xl font-mono font-bold text-slate-100 tabular-nums">
                    {formatINR(selectedStock.current_price)}
                  </div>
                  {(() => {
                    const diff =
                      selectedStock.current_price - selectedStock.previous_close;
                    const pct =
                      selectedStock.previous_close > 0
                        ? (diff / selectedStock.previous_close) * 100
                        : 0;
                    return (
                      <div
                        className={`text-xs font-mono font-semibold tabular-nums ${
                          diff >= 0 ? "text-emerald-400" : "text-rose-400"
                        }`}
                      >
                        {diff >= 0 ? "+" : ""}
                        {formatINR(diff)} ({formatPct(pct)})
                      </div>
                    );
                  })()}
                </div>
              </div>

              <StockChart
                stockId={selectedStock.id}
                ticker={selectedStock.ticker}
                history={chartHistory}
                livePrice={selectedStock.current_price}
                isPositive={
                  selectedStock.current_price >= selectedStock.previous_close
                }
              />
            </div>
          )}

          {/* Holdings & Trade History Tabs */}
          <div className="rounded-xl bg-[#0d111a] border border-[#1e2738] flex-1 flex flex-col overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#1e2738] px-4">
              <div className="flex gap-1">
                <button
                  onClick={() => setActiveTab("holdings")}
                  className={`px-4 py-3 text-xs font-mono font-semibold border-b-2 transition-colors ${
                    activeTab === "holdings"
                      ? "border-cyan-400 text-cyan-300"
                      : "border-transparent text-slate-400 hover:text-slate-200"
                  }`}
                >
                  OPEN HOLDINGS ({holdings.length})
                </button>
                <button
                  onClick={() => setActiveTab("orders")}
                  className={`px-4 py-3 text-xs font-mono font-semibold border-b-2 transition-colors ${
                    activeTab === "orders"
                      ? "border-cyan-400 text-cyan-300"
                      : "border-transparent text-slate-400 hover:text-slate-200"
                  }`}
                >
                  TRADE LEDGER ({orders.length})
                </button>
              </div>
            </div>

            <div className="overflow-x-auto flex-1">
              {activeTab === "holdings" ? (
                holdings.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    No open positions yet. Select a stock and place an order to
                    build your portfolio.
                  </div>
                ) : (
                  <table className="w-full text-xs text-left">
                    <thead className="bg-[#07090e] text-slate-400 font-mono uppercase text-[10px]">
                      <tr>
                        <th className="px-4 py-2.5">Ticker</th>
                        <th className="px-3 py-2.5 text-right">Qty</th>
                        <th className="px-3 py-2.5 text-right">Avg Price</th>
                        <th className="px-3 py-2.5 text-right">LTP</th>
                        <th className="px-3 py-2.5 text-right">Unrealized P&amp;L</th>
                        <th className="px-4 py-2.5 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1e2738]/60 font-mono tabular-nums">
                      {holdings.map((h) => (
                        <tr
                          key={h.id}
                          onClick={() => setSelectedStockId(h.stock_id)}
                          className="hover:bg-[#131926]/50 cursor-pointer"
                        >
                          <td className="px-4 py-2.5 font-bold text-slate-100">
                            <div className="flex items-center gap-1.5">
                              <span>{h.ticker}</span>
                              {h.quantity < 0 && (
                                <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 text-[9px]">
                                  SHORT
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-right text-slate-200">
                            {h.quantity}
                          </td>
                          <td className="px-3 py-2.5 text-right text-slate-300">
                            {formatINR(h.avg_price)}
                          </td>
                          <td className="px-3 py-2.5 text-right text-slate-100">
                            {formatINR(h.current_price)}
                          </td>
                          <td
                            className={`px-3 py-2.5 text-right font-semibold ${
                              h.unrealized_pnl >= 0
                                ? "text-emerald-400"
                                : "text-rose-400"
                            }`}
                          >
                            {h.unrealized_pnl >= 0 ? "+" : ""}
                            {formatINR(h.unrealized_pnl)}{" "}
                            <span className="text-[10px]">
                              ({formatPct(h.unrealized_pnl_pct)})
                            </span>
                          </td>
                          <td
                            className="px-4 py-2.5 text-right"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              disabled={
                                submittingOrder ||
                                settings.market_state !== "ACTIVE" ||
                                h.is_frozen ||
                                (h.quantity > 0 && !settings.sell_enabled) ||
                                (h.quantity < 0 && !settings.buy_enabled)
                              }
                              onClick={() => handleQuickClose(h.stock_id, h.quantity)}
                              className="px-2.5 py-1 rounded bg-[#131926] hover:bg-slate-700 border border-[#1e2738] disabled:opacity-40 text-[10px] text-slate-200"
                            >
                              {h.quantity > 0 ? "Sell All" : "Cover"}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )
              ) : orders.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  No executed orders yet.
                </div>
              ) : (
                <table className="w-full text-xs text-left">
                  <thead className="bg-[#07090e] text-slate-400 font-mono uppercase text-[10px]">
                    <tr>
                      <th className="px-4 py-2.5">Time</th>
                      <th className="px-3 py-2.5">Ticker</th>
                      <th className="px-3 py-2.5">Side</th>
                      <th className="px-3 py-2.5 text-right">Qty</th>
                      <th className="px-3 py-2.5 text-right">Exec Price</th>
                      <th className="px-4 py-2.5 text-right">Total Value</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1e2738]/60 font-mono tabular-nums">
                    {orders.map((o) => (
                      <tr key={o.id} className="hover:bg-[#131926]/40">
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
                        <td className="px-4 py-2 text-right text-slate-100">
                          {formatINR(o.total_value)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </section>

        {/* Right: Order Execution Ticket + Live News Flashes */}
        <aside className="lg:col-span-3 flex flex-col gap-4">
          {/* Order Ticket */}
          <div className="rounded-xl bg-[#0d111a] border border-[#1e2738] p-4">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-slate-300">
                Order Ticket {selectedStock ? `• ${selectedStock.ticker}` : ""}
              </h2>
              {selectedHolding && (
                <span className="text-[11px] font-mono text-cyan-400">
                  Pos: {selectedHolding.quantity}
                </span>
              )}
            </div>

            {tradingBlockedReason && (
              <div className="mb-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200 flex items-start gap-2">
                {settings.market_state === "ENDED" ? (
                  <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                ) : (
                  <PauseCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                )}
                <span>{tradingBlockedReason}</span>
              </div>
            )}

            {/* BUY / SELL / SHORT Selector */}
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-lg bg-[#07090e] border border-[#1e2738] mb-3">
              <button
                type="button"
                onClick={() => {
                  setOrderAction("BUY");
                  setOrderError(null);
                }}
                className={`py-2 rounded-md text-xs font-mono font-bold transition-colors ${
                  orderAction === "BUY"
                    ? "bg-emerald-500 text-slate-950"
                    : "text-slate-400 hover:text-slate-200"
                } ${!settings.buy_enabled ? "opacity-50" : ""}`}
              >
                {!settings.buy_enabled
                  ? "BUY (OFF)"
                  : selectedHolding && selectedHolding.quantity < 0
                  ? "BUY / COVER"
                  : "BUY"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setOrderAction("SELL");
                  setOrderError(null);
                }}
                className={`py-2 rounded-md text-xs font-mono font-bold transition-colors ${
                  orderAction === "SELL"
                    ? "bg-rose-500 text-white"
                    : "text-slate-400 hover:text-slate-200"
                } ${!settings.sell_enabled ? "opacity-50" : ""}`}
              >
                {settings.sell_enabled ? "SELL" : "SELL (OFF)"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setOrderAction("SHORT");
                  setOrderError(null);
                }}
                className={`py-2 rounded-md text-xs font-mono font-bold transition-colors ${
                  orderAction === "SHORT"
                    ? "bg-amber-500 text-slate-950"
                    : "text-slate-400 hover:text-slate-200"
                } ${
                  !settings.short_selling_enabled ||
                  (selectedStock && !selectedStock.allow_short)
                    ? "opacity-50"
                    : ""
                }`}
              >
                {!settings.short_selling_enabled ||
                (selectedStock && !selectedStock.allow_short)
                  ? "SHORT (OFF)"
                  : "SHORT"}
              </button>
            </div>

            <form onSubmit={handleExecuteOrder} className="space-y-3">
              {/* Quantity vs INR Amount Toggle */}
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-400 font-mono">Order Mode</span>
                <div className="inline-flex rounded border border-[#1e2738] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setOrderMode("SHARES")}
                    className={`px-2.5 py-1 font-mono ${
                      orderMode === "SHARES"
                        ? "bg-[#131926] text-cyan-300"
                        : "bg-[#07090e] text-slate-400"
                    }`}
                  >
                    Shares
                  </button>
                  <button
                    type="button"
                    onClick={() => setOrderMode("AMOUNT")}
                    className={`px-2.5 py-1 font-mono ${
                      orderMode === "AMOUNT"
                        ? "bg-[#131926] text-cyan-300"
                        : "bg-[#07090e] text-slate-400"
                    }`}
                  >
                    ₹ Amount
                  </button>
                </div>
              </div>

              {orderMode === "SHARES" ? (
                <div>
                  <label className="block text-[11px] font-mono text-slate-400 mb-1">
                    Quantity (Shares)
                  </label>
                  <input
                    type="number"
                    min={1}
                    step={1}
                    value={quantityInput}
                    onChange={(e) => setQuantityInput(e.target.value)}
                    className="w-full rounded-lg bg-[#07090e] border border-[#1e2738] px-3 py-2 text-sm font-mono text-slate-100 focus:outline-none focus:border-cyan-500"
                  />
                  <div className="grid grid-cols-4 gap-1.5 mt-1.5">
                    {[10, 25, 50, 100].map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => setQuantityInput(String(q))}
                        className="py-1 rounded bg-[#131926] hover:bg-slate-800 border border-[#1e2738] text-[10px] font-mono text-slate-300"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div>
                  <label className="block text-[11px] font-mono text-slate-400 mb-1">
                    Allocation Amount (₹)
                  </label>
                  <input
                    type="number"
                    min={1}
                    step="any"
                    value={amountInput}
                    onChange={(e) => setAmountInput(e.target.value)}
                    className="w-full rounded-lg bg-[#07090e] border border-[#1e2738] px-3 py-2 text-sm font-mono text-slate-100 focus:outline-none focus:border-cyan-500"
                  />
                  <div className="grid grid-cols-3 gap-1.5 mt-1.5">
                    {[25000, 100000, 250000].map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => setAmountInput(String(amt))}
                        className="py-1 rounded bg-[#131926] hover:bg-slate-800 border border-[#1e2738] text-[10px] font-mono text-slate-300"
                      >
                        ₹{(amt / 1000).toFixed(0)}K
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Short-Sell Collateral Note */}
              {orderAction === "SHORT" &&
                settings.short_selling_enabled &&
                selectedStock?.allow_short && (
                  <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 px-3 py-2 text-[11px] text-amber-200">
                    Short-selling locks 100% cash collateral against short
                    liability. Use <span className="font-mono font-bold">BUY / COVER</span> to
                    close a short position.
                  </div>
                )}

              {/* Order Summary Box */}
              <div className="rounded-lg bg-[#07090e] border border-[#1e2738] p-3 space-y-1.5 text-xs font-mono">
                <div className="flex justify-between text-slate-400">
                  <span>Exec LTP</span>
                  <span className="text-slate-200 tabular-nums">
                    {selectedStock ? formatINR(selectedStock.current_price) : "—"}
                  </span>
                </div>
                <div className="flex justify-between text-slate-400">
                  <span>Est. Shares</span>
                  <span className="text-slate-200 tabular-nums">
                    {estimatedShares}
                  </span>
                </div>
                <div className="flex justify-between text-slate-300 font-semibold pt-1 border-t border-[#1e2738]">
                  <span>Order Value</span>
                  <span className="tabular-nums">
                    {formatINR(estimatedOrderValue)}
                  </span>
                </div>
              </div>

              {orderError && (
                <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-300 flex items-start gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{orderError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={
                  submittingOrder ||
                  Boolean(tradingBlockedReason) ||
                  estimatedShares < 1
                }
                className={`w-full py-3 rounded-lg font-mono font-bold text-xs tracking-wide transition-colors disabled:opacity-40 ${
                  orderAction === "BUY"
                    ? "bg-emerald-500 hover:bg-emerald-400 text-slate-950"
                    : orderAction === "SHORT"
                    ? "bg-amber-500 hover:bg-amber-400 text-slate-950"
                    : "bg-rose-500 hover:bg-rose-400 text-white"
                }`}
              >
                {submittingOrder
                  ? "EXECUTING ATOMIC ORDER..."
                  : `${orderAction} ${estimatedShares} ${selectedStock?.ticker ?? ""}`}
              </button>
            </form>
          </div>

          {/* Live News & Market Flashes Feed */}
          <div className="rounded-xl bg-[#0d111a] border border-[#1e2738] flex-1 flex flex-col overflow-hidden">
            <div className="px-4 py-3 border-b border-[#1e2738] flex items-center justify-between">
              <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                <Newspaper className="w-3.5 h-3.5 text-cyan-400" />
                Live News Flashes
              </h2>
              <span className="text-[10px] font-mono text-slate-500">
                REAL-TIME
              </span>
            </div>

            <div className="divide-y divide-[#1e2738]/60 overflow-y-auto max-h-[340px]">
              {news.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  No active news flashes.
                </div>
              ) : (
                news.map((item) => (
                  <div key={item.id} className="p-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2 min-w-0">
                        <span
                          className={`shrink-0 mt-0.5 px-1.5 py-0.5 rounded text-[10px] font-mono font-bold ${
                            item.sentiment === "BULLISH"
                              ? "bg-emerald-500/15 text-emerald-400"
                              : item.sentiment === "BEARISH"
                              ? "bg-rose-500/15 text-rose-400"
                              : "bg-slate-700/50 text-slate-300"
                          }`}
                        >
                          {item.sentiment}
                        </span>
                        <div className="text-xs font-semibold text-slate-100 leading-snug">
                          {item.title}
                        </div>
                      </div>
                      <span className="text-[10px] font-mono text-slate-500 shrink-0 mt-0.5">
                        {formatTime(item.created_at)}
                      </span>
                    </div>
                    {item.body && (
                      <p className="text-[11px] text-slate-400 mt-1.5 leading-relaxed">
                        {item.body}
                      </p>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
