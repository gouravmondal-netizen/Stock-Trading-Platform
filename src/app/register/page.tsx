"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Lock,
  TrendingUp,
  UserPlus,
} from "lucide-react";
import type { RegistrationState } from "@/lib/types";
import { formatINR } from "@/lib/format";

interface RegStatusPayload {
  registration_state: RegistrationState;
  registration_banner: string;
  registration_closes_at: string | null;
  default_starting_capital: number;
}

export default function RegisterPage() {
  const router = useRouter();
  const [status, setStatus] = useState<RegStatusPayload | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [connected, setConnected] = useState(false);

  const [teamName, setTeamName] = useState("");
  const [participantNames, setParticipantNames] = useState("");
  const [college, setCollege] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingSuccess, setPendingSuccess] = useState<string | null>(null);

  // Initial fetch + Real-time SSE subscription to system_settings
  useEffect(() => {
    let active = true;

    fetch("/api/system/registration-status", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data) setStatus(data);
      })
      .catch(() => undefined);

    const es = new EventSource("/api/stream?channel=registration");
    es.onopen = () => {
      if (active) setConnected(true);
    };
    es.addEventListener("settings", (event) => {
      if (!active) return;
      try {
        const parsed = JSON.parse((event as MessageEvent).data) as RegStatusPayload;
        setStatus(parsed);
        setConnected(true);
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
    };
  }, []);

  // Tick local clock every second for smooth countdown timer
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const countdown = useMemo(() => {
    if (!status?.registration_closes_at) return null;
    const target = new Date(status.registration_closes_at).getTime();
    const diff = target - nowMs;
    if (diff <= 0) return { expired: true, text: "00:00:00" };
    const totalSec = Math.floor(diff / 1000);
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    const pad = (n: number) => String(n).padStart(2, "0");
    return {
      expired: false,
      text: `${pad(hrs)}:${pad(mins)}:${pad(secs)}`,
    };
  }, [status?.registration_closes_at, nowMs]);

  const isClosed =
    !status ||
    status.registration_state === "CLOSED" ||
    Boolean(countdown?.expired);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isClosed) return;
    if (password.length < 5 || password.length > 12) {
      setError("Password must be between 5 and 12 characters.");
      return;
    }
    setSubmitting(true);
    setError(null);

    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          team_name: teamName,
          participant_names: participantNames,
          college,
          username,
          password,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Registration failed.");
        return;
      }

      if (data.status === "APPROVED") {
        router.push("/terminal");
        router.refresh();
      } else {
        setPendingSuccess(
          `Team "${data.team_name}" registered! Your account is currently PENDING Admin approval.`
        );
      }
    } catch {
      setError("Network error while submitting registration.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#07090e] flex flex-col">
      <header className="border-b border-[#1e2738] bg-[#0d111a] px-6 h-14 flex items-center justify-between">
        <Link href="/" className="flex items-center gap-2.5 text-slate-100">
          <TrendingUp className="w-5 h-5 text-emerald-400" />
          <span className="font-mono font-bold text-sm tracking-wider">
            MARKET RUSH
          </span>
        </Link>
        <div className="flex items-center gap-4 text-xs">
          <span className="inline-flex items-center gap-1.5 font-mono text-slate-400">
            <span
              className={`w-2 h-2 rounded-full ${
                connected ? "bg-emerald-400 animate-pulse" : "bg-amber-400"
              }`}
            />
            {connected ? "LIVE WINDOW SYNC" : "CONNECTING..."}
          </span>
          <Link
            href="/login"
            className="text-cyan-400 hover:text-cyan-300 font-medium"
          >
            Already registered? Login
          </Link>
        </div>
      </header>

      <div className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-lg rounded-2xl bg-[#0d111a] border border-[#1e2738] p-6 sm:p-8 shadow-2xl">
          <div className="flex items-center justify-between gap-3 mb-6">
            <div>
              <h1 className="text-xl font-bold text-slate-100 flex items-center gap-2">
                <UserPlus className="w-5 h-5 text-emerald-400" />
                Team Registration
              </h1>
              <p className="text-xs text-slate-400 mt-1">
                Dynamic Fest Entry Gatekeeper
              </p>
            </div>

            {status && (
              <span
                className={`px-2.5 py-1 rounded-md text-[11px] font-mono font-semibold border ${
                  isClosed
                    ? "bg-rose-500/10 text-rose-400 border-rose-500/30"
                    : status.registration_state === "OPEN"
                    ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/30"
                    : "bg-amber-500/10 text-amber-400 border-amber-500/30"
                }`}
              >
                {isClosed ? "CLOSED" : status.registration_state}
              </span>
            )}
          </div>

          {/* Countdown or Capital Strip */}
          {status && !isClosed && (
            <div className="mb-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-lg bg-[#131926] border border-[#1e2738] px-3.5 py-2.5">
                <div className="text-[10px] font-mono uppercase text-slate-400">
                  Starting Capital
                </div>
                <div className="text-sm font-mono font-bold text-emerald-400 tabular-nums mt-0.5">
                  {formatINR(status.default_starting_capital, 0)}
                </div>
              </div>
              {countdown && (
                <div className="rounded-lg bg-[#131926] border border-[#1e2738] px-3.5 py-2.5">
                  <div className="text-[10px] font-mono uppercase text-slate-400 flex items-center gap-1">
                    <Clock className="w-3 h-3 text-amber-400" />
                    Window Closes In
                  </div>
                  <div className="text-sm font-mono font-bold text-amber-300 tabular-nums mt-0.5">
                    {countdown.text}
                  </div>
                </div>
              )}
            </div>
          )}

          {pendingSuccess ? (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-5 text-center">
              <CheckCircle2 className="w-10 h-10 text-amber-400 mx-auto mb-3" />
              <h2 className="text-base font-semibold text-slate-100">
                Submission Received
              </h2>
              <p className="text-sm text-amber-200/90 mt-2">{pendingSuccess}</p>
              <Link
                href="/login"
                className="mt-5 inline-block px-5 py-2.5 rounded-lg bg-[#131926] border border-[#1e2738] hover:border-slate-500 text-xs font-semibold text-slate-200"
              >
                Go to Login Page
              </Link>
            </div>
          ) : isClosed ? (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-6 text-center">
              <Lock className="w-10 h-10 text-rose-400 mx-auto mb-3" />
              <h2 className="text-base font-semibold text-rose-200">
                Registration Window Locked
              </h2>
              <p className="text-sm text-rose-200/80 mt-2">
                {status?.registration_banner ||
                  "Registration window is currently closed."}
              </p>
              <p className="text-xs text-slate-400 mt-4">
                This screen updates automatically in real time as soon as the
                Admin opens registrations.
              </p>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {status?.registration_state === "APPROVAL_REQUIRED" && (
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
                  Admin approval is enabled. After registering, wait for a
                  coordinator to approve your team before signing in.
                </div>
              )}

              {error && (
                <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Team Name
                </label>
                <input
                  type="text"
                  required
                  value={teamName}
                  onChange={(e) => setTeamName(e.target.value)}
                  placeholder="e.g. Alpha Arbitrage"
                  className="w-full rounded-lg bg-[#07090e] border border-[#1e2738] px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Participant Names
                </label>
                <input
                  type="text"
                  required
                  value={participantNames}
                  onChange={(e) => setParticipantNames(e.target.value)}
                  placeholder="e.g. Aarav Sharma, Diya Nair"
                  className="w-full rounded-lg bg-[#07090e] border border-[#1e2738] px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  College / Organization
                </label>
                <input
                  type="text"
                  required
                  value={college}
                  onChange={(e) => setCollege(e.target.value)}
                  placeholder="e.g. IIM / SRCC / Christ University"
                  className="w-full rounded-lg bg-[#07090e] border border-[#1e2738] px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Email / Username
                  </label>
                  <input
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="team@college.edu"
                    className="w-full rounded-lg bg-[#07090e] border border-[#1e2738] px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-medium text-slate-300">
                      Password
                    </label>
                    <span
                      className={`text-[10px] font-mono tabular-nums ${
                        password.length >= 5 && password.length <= 12
                          ? "text-emerald-400"
                          : password.length > 0
                          ? "text-amber-400"
                          : "text-slate-500"
                      }`}
                    >
                      {password.length}/12
                    </span>
                  </div>
                  <div className="relative">
                    <input
                      type={showPassword ? "text" : "password"}
                      required
                      minLength={5}
                      maxLength={12}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="5–12 characters"
                      className="w-full rounded-lg bg-[#07090e] border border-[#1e2738] pl-3.5 pr-9 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>
              </div>

              <div className="rounded-lg bg-[#07090e] border border-[#1e2738] px-3.5 py-2.5 text-[11px] text-slate-400 space-y-1">
                <div className="font-mono font-semibold uppercase tracking-wider text-[10px] text-slate-300">
                  Password Requirements
                </div>
                <div
                  className={`flex items-center gap-1.5 ${
                    password.length >= 5 && password.length <= 12
                      ? "text-emerald-400"
                      : "text-slate-400"
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Must be between 5 and 12 characters long</span>
                </div>
                <div>
                  Letters, numbers, and special characters are allowed. Use a unique event
                  password (do not reuse personal bank/email passwords).
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold text-sm transition-colors"
              >
                {submitting ? "Creating Team Account..." : "Register Team & Continue"}
              </button>
            </form>
          )}
        </div>
      </div>
    </main>
  );
}
