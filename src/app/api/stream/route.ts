import {
  getNewsFlashes,
  getStocks,
  getSystemSettings,
  runMarketTickIfNeeded,
} from "@/lib/market-engine";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const channel = searchParams.get("channel") === "registration" ? "registration" : "terminal";
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const sendEvent = (event: string, data: unknown) => {
        if (request.signal.aborted) return;
        const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
        controller.enqueue(encoder.encode(payload));
      };

      try {
        controller.enqueue(encoder.encode("retry: 1500\n\n"));
        const startedAt = Date.now();
        // Keep each SSE connection under 20s so it works reliably within Vercel serverless limits
        const maxDurationMs = 20_000;

        while (!request.signal.aborted && Date.now() - startedAt < maxDurationMs) {
          if (channel === "registration") {
            const settings = await getSystemSettings();
            sendEvent("settings", {
              registration_state: settings.registration_state,
              registration_banner: settings.registration_banner,
              registration_closes_at: settings.registration_closes_at,
              default_starting_capital: settings.default_starting_capital,
            });
          } else {
            await runMarketTickIfNeeded();
            const [settings, stocks, news] = await Promise.all([
              getSystemSettings(),
              getStocks(),
              getNewsFlashes(25),
            ]);
            sendEvent("market", { settings, stocks, news });
          }

          await sleep(2000, request.signal);
        }
      } catch (error) {
        if (!request.signal.aborted) {
          console.error("SSE stream error:", error);
        }
      } finally {
        try {
          controller.close();
        } catch {
          // Stream already closed
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
