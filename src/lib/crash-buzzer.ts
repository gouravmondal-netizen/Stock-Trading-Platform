/**
 * Synthesizes an urgent trading-floor crash warning buzzer using the browser's
 * Web Audio API so zero external audio files are needed.
 */

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctor();
  }
  return sharedAudioCtx;
}

export async function unlockCrashBuzzerAudio(): Promise<boolean> {
  const ctx = getAudioContext();
  if (!ctx) return false;
  try {
    if (ctx.state === "suspended") {
      await ctx.resume();
    }
    return ctx.state === "running";
  } catch {
    return false;
  }
}

export function isCrashBuzzerAudioReady(): boolean {
  return sharedAudioCtx?.state === "running";
}

/**
 * Plays a ~3-second multi-pulse klaxon crash warning buzzer.
 * Returns true if audio played, false if the browser blocked autoplay.
 */
export async function playCrashBuzzer(): Promise<boolean> {
  const ctx = getAudioContext();
  if (!ctx) return false;

  try {
    if (ctx.state === "suspended") {
      await ctx.resume();
    }
    if (ctx.state !== "running") {
      return false;
    }

    const now = ctx.currentTime;
    const pulseCount = 4;
    const pulseDuration = 0.55;
    const pulseGap = 0.15;

    for (let i = 0; i < pulseCount; i++) {
      const start = now + i * (pulseDuration + pulseGap);
      const end = start + pulseDuration;

      const oscHigh = ctx.createOscillator();
      const oscLow = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      oscHigh.type = "sawtooth";
      oscLow.type = "square";

      // Urgent alternating klaxon drop
      oscHigh.frequency.setValueAtTime(880, start);
      oscHigh.frequency.linearRampToValueAtTime(620, start + pulseDuration * 0.5);
      oscHigh.frequency.setValueAtTime(840, start + pulseDuration * 0.52);
      oscHigh.frequency.linearRampToValueAtTime(520, end);

      oscLow.frequency.setValueAtTime(220, start);
      oscLow.frequency.linearRampToValueAtTime(140, end);

      filter.type = "lowpass";
      filter.frequency.setValueAtTime(2200, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.24, start + 0.03);
      gain.gain.setValueAtTime(0.22, end - 0.06);
      gain.gain.exponentialRampToValueAtTime(0.0001, end);

      oscHigh.connect(filter);
      oscLow.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);

      oscHigh.start(start);
      oscLow.start(start);
      oscHigh.stop(end + 0.02);
      oscLow.stop(end + 0.02);
    }

    return true;
  } catch {
    return false;
  }
}
