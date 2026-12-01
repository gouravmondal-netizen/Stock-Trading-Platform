"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, LogIn, TrendingUp } from "lucide-react";

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Login failed.");
        return;
      }
      router.push("/terminal");
      router.refresh();
    } catch {
      setError("Network error while signing in.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#07090e] flex flex-col">
      <header className="border-b border-[#1e2738] bg-[#0d111a] px-6 h-14 flex items-center justify-between">
        <Link href="/" className="flex items-center gap-2.5 text-slate-100">
          <TrendingUp className="w-5 h-5 text-emerald-400" />
          <span className="font-mono font-bold text-sm tracking-wider">
            THE TRADING FLOOR
          </span>
        </Link>
        <Link
          href="/register"
          className="text-xs text-cyan-400 hover:text-cyan-300 font-medium"
        >
          Need a team account? Register
        </Link>
      </header>

      <div className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl bg-[#0d111a] border border-[#1e2738] p-6 sm:p-8 shadow-2xl">
          <h1 className="text-xl font-bold text-slate-100 flex items-center gap-2">
            <LogIn className="w-5 h-5 text-cyan-400" />
            Participant Terminal Login
          </h1>
          <p className="text-xs text-slate-400 mt-1 mb-6">
            Access your team&apos;s private portfolio and order execution desk.
          </p>

          {error && (
            <div className="mb-4 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Email / Username
              </label>
              <input
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Enter registered email or username"
                className="w-full rounded-lg bg-[#07090e] border border-[#1e2738] px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-cyan-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Password
              </label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="w-full rounded-lg bg-[#07090e] border border-[#1e2738] px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-cyan-500"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-semibold text-sm transition-colors"
            >
              {loading ? "Authenticating..." : "Launch Trading Terminal"}
            </button>
          </form>
        </div>
      </div>
    </main>
  );
}
