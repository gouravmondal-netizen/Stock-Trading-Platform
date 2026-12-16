"use client";

import { useEffect, useRef } from "react";
import {
  ColorType,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
} from "lightweight-charts";
import type { PricePoint } from "@/lib/types";

interface StockChartProps {
  stockId: string;
  ticker: string;
  history: PricePoint[];
  livePrice: number;
  isPositive: boolean;
  height?: number;
}

export default function StockChart({
  stockId,
  history,
  livePrice,
  isPositive,
  height = 320,
}: StockChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<"Area"> | null>(null);
  const lastTimeRef = useRef<number>(0);
  const initialHeightRef = useRef<number>(height);

  // Initialize chart instance once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const chart = createChart(container, {
      layout: {
        background: { type: ColorType.Solid, color: "#07090e" },
        textColor: "#94a3b8",
        fontFamily: "var(--font-mono), monospace",
      },
      grid: {
        vertLines: { color: "#111827" },
        horzLines: { color: "#111827" },
      },
      crosshair: {
        vertLine: { color: "#334155", labelBackgroundColor: "#1e293b" },
        horzLine: { color: "#334155", labelBackgroundColor: "#1e293b" },
      },
      rightPriceScale: {
        borderColor: "#1e2738",
      },
      timeScale: {
        borderColor: "#1e2738",
        timeVisible: true,
        secondsVisible: true,
      },
      width: container.clientWidth,
      height: initialHeightRef.current,
    });

    const series = chart.addAreaSeries({
      lineColor: "#10b981",
      topColor: "rgba(16, 185, 129, 0.28)",
      bottomColor: "rgba(16, 185, 129, 0.02)",
      lineWidth: 2,
      priceFormat: {
        type: "price",
        precision: 2,
        minMove: 0.01,
      },
    });

    chartRef.current = chart;
    seriesRef.current = series;

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.width > 0) {
          chart.applyOptions({ width: entry.contentRect.width });
        }
      }
    });
    ro.observe(container);

    return () => {
      ro.disconnect();
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
    };
  }, []);

  useEffect(() => {
    chartRef.current?.applyOptions({ height });
  }, [height]);

  // Update series color dynamically when bull/bear flips
  useEffect(() => {
    if (!seriesRef.current) return;
    if (isPositive) {
      seriesRef.current.applyOptions({
        lineColor: "#10b981",
        topColor: "rgba(16, 185, 129, 0.28)",
        bottomColor: "rgba(16, 185, 129, 0.02)",
      });
    } else {
      seriesRef.current.applyOptions({
        lineColor: "#ef4444",
        topColor: "rgba(239, 68, 68, 0.28)",
        bottomColor: "rgba(239, 68, 68, 0.02)",
      });
    }
  }, [isPositive]);

  // Load historical dataset whenever stockId or history changes
  useEffect(() => {
    if (!seriesRef.current || !chartRef.current) return;
    if (history.length === 0) {
      seriesRef.current.setData([]);
      lastTimeRef.current = 0;
      return;
    }

    const normalized = history.map((pt) => ({
      time: pt.time as UTCTimestamp,
      value: pt.value,
    }));
    lastTimeRef.current = history[history.length - 1].time;
    seriesRef.current.setData(normalized);
    chartRef.current.timeScale().fitContent();
  }, [stockId, history]);

  // Append live price ticks cleanly
  useEffect(() => {
    if (!seriesRef.current || !Number.isFinite(livePrice) || livePrice <= 0) {
      return;
    }
    const nowSec = Math.floor(Date.now() / 1000);
    const nextTime =
      nowSec > lastTimeRef.current ? nowSec : lastTimeRef.current + 1;
    lastTimeRef.current = nextTime;

    seriesRef.current.update({
      time: nextTime as UTCTimestamp,
      value: livePrice,
    });
  }, [livePrice, stockId]);

  return (
    <div
      ref={containerRef}
      style={{ height }}
      className="w-full rounded-lg overflow-hidden border border-[#1e2738] bg-[#07090e]"
    />
  );
}
