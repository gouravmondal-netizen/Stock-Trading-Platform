"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Bell,
  Clock,
  Flame,
  Maximize2,
  Minimize2,
  Monitor,
  Newspaper,
  PauseCircle,
  Snowflake,
  TrendingDown,
  TrendingUp,
  Zap,
} from "lucide-react";
import StockChart from "./StockChart";
import { formatCountdown, formatINR, formatPct, formatTime } from "@/lib/format";
import type {
  MarketState,
  NewsFlash,
  PricePoint,
  Stock,
  SystemSettings,
} from "@/lib/types";

interface DisplayClientProps {
  initialSettings: SystemSettings;
  initialStocks: Stock[];
  initialNews: NewsFlash[];
}

interface SpotlightLatch {
  stockId: string;
  direction: "BOOM" | "CRASH";
  movePct: number;
  untilMs: number;
}

interface BellBanner {
  type: "OPENING" | "CLOSING";
  title: string;
  subtitle: string;
}

const BURST_TRIGGER_PCT = 0.8;

function SolidTriangle({ up }: { up: boolean }) {
  return (
    <svg
      viewBox="0 0 12 12"
      className={`w-3 h-3 shrink-0 ${up ? "fill-emerald-400" : "fill-rose-500"}`}
      aria-hidden="true"
    >
      {up ? (
        <polygon points="6,1 11.5,11 0.5,11" />
      ) : (
        <polygon points="0.5,1 11.5,1 6,11" />
      )}
    </svg>
  );
}

export default function DisplayClient({
  initialSettings,
  initialStocks,
  initialNews,
}: DisplayClientProps) {
  const [settings, setSettings] = useState<SystemSettings>(initialSettings);
  const [stocks, setStocks] = useState<Stock[]>(initialStocks);
  const [news, setNews] = useState<NewsFlash[]>(initialNews);
  const [connected, setConnected] = useState(false);
  const [chartHistory, setChartHistory] = useState<PricePoint[]>([]);
  const [rotateIndex, setRotateIndex] = useState(0);
  const [cycleSecondsLeft, setCycleSecondsLeft] = useState(
    Math.max(3, initialSettings.display_rotate_seconds || 10)
  );
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [bellBanner, setBellBanner] = useState<BellBanner | null>(null);
  const [breakingToast, setBreakingToast] = useState<NewsFlash | null>(null);

  // Rolling recent prices (~8-10s window) to spot sudden booming or crashing stocks
  const rollingPricesRef = useRef<Record<string, number[]>>(
    Object.fromEntries(initialStocks.map((s) => [s.id, [s.current_price]]))
  );
  const prevPricesRef = useRef<Record<string, number>>(
    Object.fromEntries(initialStocks.map((s) => [s.id, s.current_price]))
  );
  const [priceFlash, setPriceFlash] = useState<Record<string, "up" | "down">>({});
  const [burstByStockId, setBurstByStockId] = useState<Record<string, number>>({});
  const [autoSpotlight, setAutoSpotlight] = useState<SpotlightLatch | null>(null);

  const prevMarketStateRef = useRef<MarketState>(initialSettings.market_state);
  const seenNewsIdsRef = useRef<Set<string>>(new Set(initialNews.map((n) => n.id)));
  const bellTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Sync live market snapshot via SSE (no audio, strictly public data)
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

        // Detect Opening Bell & Closing Bell transitions
        const prevState = prevMarketStateRef.current;
        const nextState = payload.settings.market_state;
        if (prevState !== nextState) {
          prevMarketStateRef.current = nextState;
          if (nextState === "ACTIVE") {
            setBellBanner({
              type: "OPENING",
              title: "OPENING BELL RUNG • MARKET IS LIVE",
              subtitle:
                prevState === "PAUSED"
                  ? "Trading has resumed across all listed equities."
                  : "Live equity trading is now open.",
            });
            if (bellTimerRef.current) clearTimeout(bellTimerRef.current);
            bellTimerRef.current = setTimeout(() => {
              if (active) setBellBanner(null);
            }, 9000);
          } else if (nextState === "ENDED") {
            setBellBanner({
              type: "CLOSING",
              title: "CLOSING BELL RUNG • SESSION ENDED",
              subtitle:
                "Trading floor is now closed. Final closing prices locked.",
            });
            if (bellTimerRef.current) clearTimeout(bellTimerRef.current);
            bellTimerRef.current = setTimeout(() => {
              if (active) setBellBanner(null);
            }, 12000);
          }
        }

        // Detect per-tick flashes and rolling 10s boom/crash movers
        const nextFlashes: Record<string, "up" | "down"> = {};
        const nextBursts: Record<string, number> = {};
        let strongestBurstStock: {
          stock: Stock;
          burstPct: number;
          absBurst: number;
        } | null = null;

        for (const s of payload.stocks) {
          const prev = prevPricesRef.current[s.id];
          if (prev !== undefined && s.current_price !== prev) {
            nextFlashes[s.id] = s.current_price > prev ? "up" : "down";
          }
          prevPricesRef.current[s.id] = s.current_price;

          const history = rollingPricesRef.current[s.id] ?? [s.current_price];
          const updated = [...history, s.current_price].slice(-5);
          rollingPricesRef.current[s.id] = updated;
          const baseline = updated[0] || s.initial_price;
          const burstPct =
            baseline > 0 ? ((s.current_price - baseline) / baseline) * 100 : 0;
          nextBursts[s.id] = burstPct;

          const absBurst = Math.abs(burstPct);
          if (
            absBurst >= BURST_TRIGGER_PCT &&
            (!strongestBurstStock || absBurst > strongestBurstStock.absBurst)
          ) {
            strongestBurstStock = { stock: s, burstPct, absBurst };
          }
        }

        setBurstByStockId(nextBursts);

        if (Object.keys(nextFlashes).length > 0) {
          setPriceFlash(nextFlashes);
          setTimeout(() => {
            if (active) setPriceFlash({});
          }, 700);
        }

        if (
          payload.settings.display_auto_mover_spotlight &&
          strongestBurstStock
        ) {
          const holdMs =
            Math.max(10, payload.settings.display_rotate_seconds || 10) * 1000;
          setAutoSpotlight({
            stockId: strongestBurstStock.stock.id,
            direction: strongestBurstStock.burstPct >= 0 ? "BOOM" : "CRASH",
            movePct: strongestBurstStock.burstPct,
            untilMs: Date.now() + holdMs,
          });
        }

        // Track breaking news flashes
        setNews(payload.news);
        for (const item of payload.news) {
          if (!seenNewsIdsRef.current.has(item.id)) {
            seenNewsIdsRef.current.add(item.id);
            setBreakingToast(item);
            if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
            toastTimerRef.current = setTimeout(() => {
              if (active) setBreakingToast(null);
            }, 8000);
            break;
          }
        }
      } catch {
        // Ignore malformed frame
      }
    });

    es.onerror = () => {
      if (active) setConnected(false);
    };

    return () => {
      active = false;
      es.close();
      if (bellTimerRef.current) clearTimeout(bellTimerRef.current);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  // 1-second timer for round countdown, crash warning countdown, & auto-rotation
  const rotateDuration = Math.max(3, settings.display_rotate_seconds || 10);

  useEffect(() => {
    const timer = setInterval(() => {
      const now = Date.now();
      setNowMs(now);

      setAutoSpotlight((prev) => (prev && prev.untilMs > now ? prev : null));

      if (settings.display_chart_mode === "AUTO_ROTATE" && stocks.length > 1) {
        setCycleSecondsLeft((prev) => {
          if (prev <= 1) {
            setRotateIndex((idx) => (idx + 1) % stocks.length);
            return rotateDuration;
          }
          return prev - 1;
        });
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [settings.display_chart_mode, rotateDuration, stocks.length]);

  useEffect(() => {
    setCycleSecondsLeft(rotateDuration);
  }, [rotateDuration, settings.display_chart_mode]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  async function toggleFullscreen() {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen denial
    }
  }

  // Market breadth & top booming / crashing metrics
  const marketStats = useMemo(() => {
    if (stocks.length === 0) {
      return {
        avgChangePct: 0,
        advancing: 0,
        declining: 0,
        unchanged: 0,
        frozen: 0,
        topBooming: null as { stock: Stock; pct: number } | null,
        topCrashing: null as { stock: Stock; pct: number } | null,
        biggestAbsMover: null as { stock: Stock; pct: number } | null,
      };
    }

    let sumPct = 0;
    let advancing = 0;
    let declining = 0;
    let unchanged = 0;
    let frozen = 0;
    let topBooming: { stock: Stock; pct: number } | null = null;
    let topCrashing: { stock: Stock; pct: number } | null = null;
    let biggestAbsMover: { stock: Stock; pct: number } | null = null;

    for (const s of stocks) {
      const pct =
        s.initial_price > 0
          ? ((s.current_price - s.initial_price) / s.initial_price) * 100
          : 0;
      sumPct += pct;
      if (s.is_frozen) frozen++;
      if (pct > 0.005) advancing++;
      else if (pct < -0.005) declining++;
      else unchanged++;

      if (!topBooming || pct > topBooming.pct) {
        topBooming = { stock: s, pct };
      }
      if (!topCrashing || pct < topCrashing.pct) {
        topCrashing = { stock: s, pct };
      }
      if (!biggestAbsMover || Math.abs(pct) > Math.abs(biggestAbsMover.pct)) {
        biggestAbsMover = { stock: s, pct };
      }
    }

    return {
      avgChangePct: sumPct / stocks.length,
      advancing,
      declining,
      unchanged,
      frozen,
      topBooming,
      topCrashing,
      biggestAbsMover,
    };
  }, [stocks]);

  // Determine featured stock on the main giant chart
  const { featuredStock, spotlightModeLabel, spotlightTone } = useMemo(() => {
    if (stocks.length === 0) {
      return {
        featuredStock: null as Stock | null,
        spotlightModeLabel: "NO STOCKS",
        spotlightTone: "neutral" as "boom" | "crash" | "pinned" | "rotate" | "neutral",
      };
    }

    // 1. Admin pinned specific stock
    if (
      settings.display_chart_mode === "PINNED" &&
      settings.display_pinned_ticker
    ) {
      const pinned = stocks.find(
        (s) =>
          s.ticker.toUpperCase() === settings.display_pinned_ticker?.toUpperCase()
      );
      if (pinned) {
        return {
          featuredStock: pinned,
          spotlightModeLabel: "ADMIN PINNED",
          spotlightTone: "pinned" as const,
        };
      }
    }

    // 2. Admin set Auto Boomer / Crasher Mover Mode
    if (settings.display_chart_mode === "AUTO_MOVER") {
      if (autoSpotlight && autoSpotlight.untilMs > nowMs) {
        const latched = stocks.find((s) => s.id === autoSpotlight.stockId);
        if (latched) {
          return {
            featuredStock: latched,
            spotlightModeLabel:
              autoSpotlight.direction === "BOOM"
                ? `BOOMING SURGE (${formatPct(autoSpotlight.movePct)})`
                : `CRASHING DROP (${formatPct(autoSpotlight.movePct)})`,
            spotlightTone:
              autoSpotlight.direction === "BOOM"
                ? ("boom" as const)
                : ("crash" as const),
          };
        }
      }
      const leader = marketStats.biggestAbsMover;
      if (leader) {
        return {
          featuredStock: leader.stock,
          spotlightModeLabel:
            leader.pct >= 0
              ? `TOP BOOMING (${formatPct(leader.pct)})`
              : `TOP CRASHING (${formatPct(leader.pct)})`,
          spotlightTone: leader.pct >= 0 ? ("boom" as const) : ("crash" as const),
        };
      }
    }

    // 3. Auto-Rotate with optional Smart Boom/Crash Auto-Spotlight
    if (
      settings.display_auto_mover_spotlight &&
      autoSpotlight &&
      autoSpotlight.untilMs > nowMs
    ) {
      const latched = stocks.find((s) => s.id === autoSpotlight.stockId);
      if (latched) {
        return {
          featuredStock: latched,
          spotlightModeLabel:
            autoSpotlight.direction === "BOOM"
              ? `AUTO BOOM SPOTLIGHT (${formatPct(autoSpotlight.movePct)})`
              : `AUTO CRASH SPOTLIGHT (${formatPct(autoSpotlight.movePct)})`,
          spotlightTone:
            autoSpotlight.direction === "BOOM"
              ? ("boom" as const)
              : ("crash" as const),
        };
      }
    }

    const safeIdx = rotateIndex % stocks.length;
    return {
      featuredStock: stocks[safeIdx],
      spotlightModeLabel: `AUTO-ROTATE (${safeIdx + 1}/${stocks.length} • ${cycleSecondsLeft}s)`,
      spotlightTone: "rotate" as const,
    };
  }, [
    stocks,
    settings.display_chart_mode,
    settings.display_pinned_ticker,
    settings.display_auto_mover_spotlight,
    autoSpotlight,
    nowMs,
    marketStats.biggestAbsMover,
    rotateIndex,
    cycleSecondsLeft,
  ]);

  const featuredStockId = featuredStock?.id ?? "";

  useEffect(() => {
    if (!featuredStockId) return;
    let active = true;
    fetch(`/api/stocks/${featuredStockId}/history`, { cache: "no-store" })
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
  }, [featuredStockId]);

  const roundEndsAtMs = settings.round_ends_at
    ? new Date(settings.round_ends_at).getTime()
    : 0;
  const roundRemainingSec =
    settings.round_ends_at && roundEndsAtMs > nowMs
      ? Math.ceil((roundEndsAtMs - nowMs) / 1000)
      : 0;

  const crashUntilMs = settings.crash_alert_until
    ? new Date(settings.crash_alert_until).getTime()
    : 0;
  const crashRemainingSec =
    settings.crash_alert_id && crashUntilMs > nowMs
      ? Math.ceil((crashUntilMs - nowMs) / 1000)
      : 0;

  const featuredPct =
    featuredStock && featuredStock.initial_price > 0
      ? ((featuredStock.current_price - featuredStock.initial_price) /
          featuredStock.initial_price) *
        100
      : 0;
  const featuredDiff = featuredStock
    ? featuredStock.current_price - featuredStock.initial_price
    : 0;

  if (!settings.display_enabled) {
    return (
      <div className="min-h-screen bg-[#05070b] text-slate-200 flex flex-col">
        <header className="border-b border-[#1e2738] bg-[#0b0f18] px-6 py-4">
          <div className="max-w-[1720px] mx-auto flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-slate-800 border border-[#1e2738] flex items-center justify-center text-slate-400">
                <Monitor className="w-5 h-5" />
              </div>
              <div>
                <h1 className="font-mono font-bold text-base sm:text-lg tracking-wider text-slate-100">
                  MARKET RUSH • LIVE EXCHANGE DISPLAY
                </h1>
                <p className="text-xs text-slate-400">
                  ASPIRE • BILLIONS • Public Market Wallboard
                </p>
              </div>
            </div>
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#131926] border border-[#1e2738] hover:border-slate-500 text-xs font-mono text-slate-300"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Home
            </Link>
          </div>
        </header>
        <main className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-lg w-full rounded-2xl bg-[#0d111a] border border-[#1e2738] p-8 text-center">
            <div className="w-14 h-14 rounded-2xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-400 mx-auto mb-4">
              <PauseCircle className="w-7 h-7" />
            </div>
            <div className="text-xs font-mono uppercase tracking-widest text-rose-400 mb-2">
              DISPLAY SCREEN OFFLINE
            </div>
            <h2 className="text-xl font-bold text-slate-100">
              Live Market Display is Currently Turned Off
            </h2>
            <p className="text-sm text-slate-400 mt-2 leading-relaxed">
              The event organizers have turned off the public display screen. If re-enabled from
              the Admin Desk, this screen will resume automatically.
            </p>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#05070b] text-slate-100 flex flex-col">
      {/* Live Scrolling News Ticker */}
      <div className="h-14 bg-[#0a0e17] border-b border-[#1e2738] overflow-hidden flex items-center">
        <div className="px-5 h-full bg-cyan-500/15 border-r border-[#1e2738] flex items-center gap-2.5 text-sm font-mono font-bold tracking-wider text-cyan-400 shrink-0 z-10">
          <Zap className="w-5 h-5" />
          FLASH WIRE
        </div>
        <div className="flex-1 overflow-hidden whitespace-nowrap">
          <div
            className="inline-flex animate-marquee gap-14 text-base sm:text-lg font-mono text-slate-300 pl-5"
            style={{
              animationDuration: `${Math.max(
                5,
                settings.flash_wire_speed_seconds || 35
              )}s`,
            }}
          >
            {news.length === 0 ? (
              <span className="text-slate-500">
                MARKET RUSH LIVE EXCHANGE BOARD • AWAITING BREAKING NEWS FROM ADMIN DESK
              </span>
            ) : (
              [...news, ...news].slice(0, 12).map((item, i) => (
                <span key={`${item.id}-${i}`} className="inline-flex items-center gap-2.5">
                  {item.sentiment === "BULLISH" ? (
                    <span className="inline-flex items-center justify-center px-1.5 py-1 rounded bg-emerald-500/15">
                      <SolidTriangle up />
                    </span>
                  ) : item.sentiment === "BEARISH" ? (
                    <span className="inline-flex items-center justify-center px-1.5 py-1 rounded bg-rose-500/15">
                      <SolidTriangle up={false} />
                    </span>
                  ) : (
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-700/50 text-slate-300">
                      NEUTRAL
                    </span>
                  )}
                  <span className="text-slate-100 font-semibold">{item.title}</span>
                  {item.body && <span className="text-slate-400">— {item.body}</span>}
                </span>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Visual Crash Warning Countdown Banner (No Audio) */}
      {crashRemainingSec > 0 && (
        <div className="bg-gradient-to-r from-rose-950 via-rose-900/95 to-rose-950 border-b border-rose-500/70 px-6 py-2.5 animate-pulse">
          <div className="max-w-[1720px] mx-auto flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-rose-500 text-slate-950 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </span>
              <div>
                <div className="text-xs font-mono font-bold uppercase tracking-wider text-rose-100">
                  MARKET CRASH ALERT • DROP IN {crashRemainingSec}s
                </div>
                <div className="text-sm font-semibold text-rose-200">
                  {settings.crash_alert_message ||
                    "MARKET CRASH WARNING — SHARP SELL-OFF IMMINENT"}
                </div>
              </div>
            </div>
            <span className="px-4 py-1 rounded-lg bg-slate-950/75 border border-rose-400/60 font-mono font-bold text-lg text-rose-200 tabular-nums">
              -{crashRemainingSec}s
            </span>
          </div>
        </div>
      )}

      {/* Visual Opening / Closing Bell Transition Overlay */}
      {bellBanner && (
        <div
          className={`px-6 py-4 border-b ${
            bellBanner.type === "OPENING"
              ? "bg-emerald-500/20 border-emerald-400/60 text-emerald-100"
              : "bg-rose-500/20 border-rose-400/60 text-rose-100"
          }`}
        >
          <div className="max-w-[1720px] mx-auto flex items-center justify-center gap-3 text-center">
            <Bell className="w-6 h-6 shrink-0 animate-bounce" />
            <div>
              <div className="font-mono font-bold text-base sm:text-lg tracking-wider uppercase">
                {bellBanner.title}
              </div>
              <div className="text-xs opacity-90">{bellBanner.subtitle}</div>
            </div>
          </div>
        </div>
      )}

      {/* Top Exchange Display Header */}
      <header className="border-b border-[#1e2738] bg-[#0b0f18] px-6 py-3">
        <div className="max-w-[1720px] mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-400 shrink-0">
              <Monitor className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="font-mono font-bold text-base sm:text-lg tracking-wider text-slate-100">
                  MARKET RUSH • LIVE EXCHANGE DISPLAY
                </h1>
                <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-slate-300 px-2 py-0.5 rounded bg-[#131926] border border-[#1e2738]">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      connected ? "bg-emerald-400 animate-pulse" : "bg-amber-400"
                    }`}
                  />
                  {connected ? "LIVE STREAM" : "RECONNECTING"}
                </span>
              </div>
              <p className="text-xs text-slate-400">
                ASPIRE • BILLIONS • Public Market Wallboard
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Opening / Closing Bell State Pill */}
            <div
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border font-mono font-bold text-xs tracking-wider ${
                settings.market_state === "ACTIVE"
                  ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                  : settings.market_state === "PAUSED"
                  ? "bg-amber-500/15 border-amber-500/40 text-amber-300"
                  : settings.market_state === "ENDED"
                  ? "bg-rose-500/15 border-rose-500/40 text-rose-300"
                  : "bg-slate-800/80 border-slate-600 text-slate-200"
              }`}
            >
              {settings.market_state === "PAUSED" ? (
                <PauseCircle className="w-4 h-4" />
              ) : (
                <Bell className="w-4 h-4" />
              )}
              {settings.market_state === "WAITING"
                ? "PRE-MARKET • AWAITING OPENING BELL"
                : settings.market_state === "ACTIVE"
                ? "OPENING BELL • TRADING LIVE"
                : settings.market_state === "PAUSED"
                ? "TRADING HALTED"
                : "CLOSING BELL • SESSION ENDED"}
            </div>

            {roundRemainingSec > 0 && (
              <div
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border font-mono font-bold text-sm tabular-nums ${
                  roundRemainingSec <= 60
                    ? "bg-rose-500/20 border-rose-500/50 text-rose-200 animate-pulse"
                    : roundRemainingSec <= 180
                    ? "bg-amber-500/20 border-amber-500/40 text-amber-200"
                    : "bg-cyan-500/15 border-cyan-500/40 text-cyan-200"
                }`}
              >
                <Clock className="w-4 h-4" />
                {formatCountdown(roundRemainingSec)}
              </div>
            )}

            <button
              type="button"
              onClick={toggleFullscreen}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#131926] border border-[#1e2738] hover:border-slate-500 text-xs font-mono text-slate-300"
              title="Toggle Fullscreen"
            >
              {isFullscreen ? (
                <Minimize2 className="w-4 h-4" />
              ) : (
                <Maximize2 className="w-4 h-4" />
              )}
              <span className="hidden sm:inline">
                {isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
              </span>
            </button>

            <Link
              href="/"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#131926] border border-[#1e2738] hover:border-slate-500 text-xs font-mono text-slate-300"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Home
            </Link>
          </div>
        </div>
      </header>

      {/* Main Giant Display Workspace */}
      <main className="max-w-[1720px] w-full mx-auto px-6 py-5 flex-1 flex flex-col gap-5">
        {/* Market Breadth & Movers Bar */}
        <section className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="rounded-xl bg-[#0d111a] border border-[#1e2738] px-4 py-3">
            <div className="text-[11px] font-mono uppercase text-slate-400">
              Market Index Move
            </div>
            <div
              className={`mt-1 text-xl font-mono font-bold tabular-nums flex items-center gap-2 ${
                marketStats.avgChangePct >= 0
                  ? "text-emerald-400"
                  : "text-rose-400"
              }`}
            >
              <SolidTriangle up={marketStats.avgChangePct >= 0} />
              {formatPct(marketStats.avgChangePct)}
            </div>
          </div>

          <div className="rounded-xl bg-[#0d111a] border border-[#1e2738] px-4 py-3">
            <div className="text-[11px] font-mono uppercase text-slate-400">
              Market Breadth
            </div>
            <div className="mt-1 flex items-center gap-3 text-sm font-mono font-bold tabular-nums">
              <span className="inline-flex items-center gap-1 text-emerald-400">
                <SolidTriangle up />
                {marketStats.advancing} Up
              </span>
              <span className="inline-flex items-center gap-1 text-rose-400">
                <SolidTriangle up={false} />
                {marketStats.declining} Down
              </span>
              {marketStats.frozen > 0 && (
                <span className="text-cyan-300 text-xs">
                  {marketStats.frozen} Halted
                </span>
              )}
            </div>
          </div>

          <div className="rounded-xl bg-[#0d111a] border border-emerald-500/30 px-4 py-3">
            <div className="text-[11px] font-mono uppercase text-emerald-400 flex items-center gap-1.5">
              <TrendingUp className="w-3.5 h-3.5" />
              Top Booming Stock
            </div>
            {marketStats.topBooming ? (
              <div className="mt-1 flex items-baseline justify-between gap-2 font-mono tabular-nums">
                <span className="text-base font-bold text-slate-100">
                  {marketStats.topBooming.stock.ticker}
                </span>
                <span className="text-sm font-bold text-emerald-400">
                  {formatPct(marketStats.topBooming.pct)}
                </span>
              </div>
            ) : (
              <div className="mt-1 text-xs text-slate-500">—</div>
            )}
          </div>

          <div className="rounded-xl bg-[#0d111a] border border-rose-500/30 px-4 py-3">
            <div className="text-[11px] font-mono uppercase text-rose-400 flex items-center gap-1.5">
              <TrendingDown className="w-3.5 h-3.5" />
              Top Crashing Stock
            </div>
            {marketStats.topCrashing ? (
              <div className="mt-1 flex items-baseline justify-between gap-2 font-mono tabular-nums">
                <span className="text-base font-bold text-slate-100">
                  {marketStats.topCrashing.stock.ticker}
                </span>
                <span className="text-sm font-bold text-rose-400">
                  {formatPct(marketStats.topCrashing.pct)}
                </span>
              </div>
            ) : (
              <div className="mt-1 text-xs text-slate-500">—</div>
            )}
          </div>

          <div className="col-span-2 lg:col-span-1 rounded-xl bg-[#0d111a] border border-[#1e2738] px-4 py-3">
            <div className="text-[11px] font-mono uppercase text-slate-400">
              Chart Spotlight
            </div>
            <div
              className={`mt-1 text-xs font-mono font-bold truncate ${
                spotlightTone === "boom"
                  ? "text-emerald-300"
                  : spotlightTone === "crash"
                  ? "text-rose-300"
                  : spotlightTone === "pinned"
                  ? "text-amber-300"
                  : "text-cyan-300"
              }`}
            >
              {spotlightModeLabel}
            </div>
          </div>
        </section>

        {/* Featured Live Stock Chart + Breaking News Feed */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Featured Chart Spotlight */}
          <div
            className={`lg:col-span-8 rounded-2xl bg-[#0d111a] border p-5 transition-colors ${
              spotlightTone === "boom"
                ? "border-emerald-500/50 shadow-[0_0_30px_rgba(16,185,129,0.12)]"
                : spotlightTone === "crash"
                ? "border-rose-500/50 shadow-[0_0_30px_rgba(244,63,94,0.12)]"
                : spotlightTone === "pinned"
                ? "border-amber-500/40"
                : "border-[#1e2738]"
            }`}
          >
            {featuredStock ? (
              <>
                <div className="flex flex-wrap items-start justify-between gap-4 mb-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="text-2xl sm:text-3xl font-mono font-bold text-slate-100">
                        {featuredStock.ticker}
                      </span>
                      <span className="px-2.5 py-0.5 rounded bg-[#131926] border border-[#1e2738] text-xs font-mono text-slate-300">
                        {featuredStock.sector}
                      </span>
                      {spotlightTone === "boom" && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-500/40 text-xs font-mono font-bold text-emerald-300 animate-pulse">
                          <Flame className="w-3.5 h-3.5" />
                          BOOMING NOW
                        </span>
                      )}
                      {spotlightTone === "crash" && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded bg-rose-500/20 border border-rose-500/40 text-xs font-mono font-bold text-rose-300 animate-pulse">
                          <TrendingDown className="w-3.5 h-3.5" />
                          CRASHING NOW
                        </span>
                      )}
                      {featuredStock.is_frozen && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded bg-cyan-500/20 border border-cyan-500/40 text-xs font-mono font-bold text-cyan-300">
                          <Snowflake className="w-3.5 h-3.5" />
                          HALTED
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-slate-400 mt-0.5">
                      {featuredStock.name}
                    </p>
                  </div>

                  <div className="text-right">
                    <div className="text-3xl sm:text-4xl font-mono font-bold text-slate-100 tabular-nums">
                      {formatINR(featuredStock.current_price)}
                    </div>
                    <div
                      className={`text-sm font-mono font-bold tabular-nums inline-flex items-center gap-1.5 mt-1 ${
                        featuredDiff >= 0 ? "text-emerald-400" : "text-rose-400"
                      }`}
                    >
                      <SolidTriangle up={featuredDiff >= 0} />
                      <span>
                        {featuredDiff >= 0 ? "+" : ""}
                        {formatINR(featuredDiff)} ({formatPct(featuredPct)})
                      </span>
                    </div>
                  </div>
                </div>

                <StockChart
                  stockId={featuredStock.id}
                  ticker={featuredStock.ticker}
                  history={chartHistory}
                  livePrice={featuredStock.current_price}
                  isPositive={featuredDiff >= 0}
                  height={360}
                />

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-slate-400">
                  <div className="flex items-center gap-4">
                    <span>Open: {formatINR(featuredStock.initial_price)}</span>
                    <span>Vol: {featuredStock.volatility_pct}%</span>
                  </div>
                  <span>{spotlightModeLabel}</span>
                </div>
              </>
            ) : (
              <div className="h-[420px] flex items-center justify-center text-slate-500 font-mono text-sm">
                No stocks listed on the exchange yet.
              </div>
            )}
          </div>

          {/* Live News Flashes Feed */}
          <div className="lg:col-span-4 rounded-2xl bg-[#0d111a] border border-[#1e2738] flex flex-col overflow-hidden">
            <div className="px-4 py-3.5 border-b border-[#1e2738] flex items-center justify-between">
              <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-slate-200 flex items-center gap-2">
                <Newspaper className="w-4 h-4 text-cyan-400" />
                Live News Flashes
              </h2>
              <span className="text-[10px] font-mono text-cyan-400 flex items-center gap-1">
                <Activity className="w-3 h-3" />
                REAL-TIME
              </span>
            </div>

            {breakingToast && (
              <div
                className={`mx-3 mt-3 rounded-xl border p-3 ${
                  breakingToast.sentiment === "BULLISH"
                    ? "bg-emerald-500/15 border-emerald-500/40"
                    : breakingToast.sentiment === "BEARISH"
                    ? "bg-rose-500/15 border-rose-500/40"
                    : "bg-cyan-500/15 border-cyan-500/40"
                }`}
              >
                <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-amber-300 mb-1">
                  BREAKING FLASH JUST IN
                </div>
                <div className="flex items-start gap-2">
                  <span
                    className={`shrink-0 mt-0.5 px-1.5 py-0.5 rounded text-[10px] font-mono font-bold ${
                      breakingToast.sentiment === "BULLISH"
                        ? "bg-emerald-500/20 text-emerald-300"
                        : breakingToast.sentiment === "BEARISH"
                        ? "bg-rose-500/20 text-rose-300"
                        : "bg-slate-700/60 text-slate-200"
                    }`}
                  >
                    {breakingToast.sentiment}
                  </span>
                  <div className="text-xs font-bold text-slate-100">
                    {breakingToast.title}
                  </div>
                </div>
                {breakingToast.body && (
                  <p className="text-[11px] text-slate-300 mt-1">
                    {breakingToast.body}
                  </p>
                )}
              </div>
            )}

            <div className="divide-y divide-[#1e2738]/70 overflow-y-auto flex-1 max-h-[420px]">
              {news.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  No news flashes broadcast yet.
                </div>
              ) : (
                news.map((item) => (
                  <div key={item.id} className="p-4">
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
                        <div className="text-xs sm:text-sm font-semibold text-slate-100 leading-snug">
                          {item.title}
                        </div>
                      </div>
                      <span className="text-[10px] font-mono text-slate-500 shrink-0 mt-0.5">
                        {formatTime(item.created_at)}
                      </span>
                    </div>
                    {item.body && (
                      <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                        {item.body}
                      </p>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </section>

        {/* Full-Market Ups & Downs Ticker Board */}
        <section className="rounded-2xl bg-[#0d111a] border border-[#1e2738] p-4">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-slate-300">
              All Listed Equities — Live Ups &amp; Downs ({stocks.length})
            </h2>
            <span className="text-[11px] font-mono text-slate-400">
              Click any stock card to preview locally on screen
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {stocks.map((stock, idx) => {
              const diff = stock.current_price - stock.initial_price;
              const pct =
                stock.initial_price > 0 ? (diff / stock.initial_price) * 100 : 0;
              const isUp = diff >= 0;
              const isFeatured = featuredStock?.id === stock.id;
              const flash = priceFlash[stock.id];
              const burst = burstByStockId[stock.id] ?? 0;
              const isBoomingNow = burst >= BURST_TRIGGER_PCT;
              const isCrashingNow = burst <= -BURST_TRIGGER_PCT;

              return (
                <button
                  key={stock.id}
                  type="button"
                  onClick={() => {
                    setAutoSpotlight(null);
                    setRotateIndex(idx);
                    setCycleSecondsLeft(rotateDuration);
                  }}
                  className={`text-left rounded-xl border p-3.5 transition-all ${
                    isFeatured
                      ? "bg-[#131b2c] border-cyan-400/60"
                      : "bg-[#07090e] border-[#1e2738] hover:border-slate-600"
                  } ${
                    flash === "up"
                      ? "ring-1 ring-emerald-500/40"
                      : flash === "down"
                      ? "ring-1 ring-rose-500/40"
                      : ""
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-mono font-bold text-base text-slate-100">
                          {stock.ticker}
                        </span>
                        {stock.is_frozen && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-cyan-500/15 text-[9px] font-mono text-cyan-300">
                            <Snowflake className="w-2.5 h-2.5" />
                            FROZEN
                          </span>
                        )}
                        {isBoomingNow && (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-[9px] font-mono font-bold text-emerald-300">
                            BOOMING
                          </span>
                        )}
                        {isCrashingNow && (
                          <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-[9px] font-mono font-bold text-rose-300">
                            CRASHING
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 truncate max-w-[170px]">
                        {stock.name} • {stock.sector}
                      </div>
                    </div>

                    <div className="text-right font-mono tabular-nums">
                      <div className="text-base font-bold text-slate-100">
                        {formatINR(stock.current_price)}
                      </div>
                      <div
                        className={`text-xs font-bold inline-flex items-center gap-1 ${
                          isUp ? "text-emerald-400" : "text-rose-400"
                        }`}
                      >
                        <SolidTriangle up={isUp} />
                        {formatPct(pct)}
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      </main>
    </div>
  );
}
