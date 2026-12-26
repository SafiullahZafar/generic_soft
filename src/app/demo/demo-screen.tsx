"use client";

import type { BusinessType } from "@prisma/client";
import { CookingPot, ShieldCheck, ShoppingBag } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import AuthBrand from "../auth/auth-brand";

type DemoStatus = "loading" | "open" | "closed" | "failed";
type SignedIn = { name: string; isDemo: boolean };

const choices = [
  { type: "MART", title: "Mart demo", text: "Shop selling ready products, like soap and drinks.", Icon: ShoppingBag },
  { type: "KITCHEN", title: "Kitchen demo", text: "Food business with recipes and raw materials.", Icon: CookingPot },
] as const;

async function readJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error("Request failed");
  return response.json() as Promise<T>;
}

export default function DemoScreen() {
  const [status, setStatus] = useState<DemoStatus>("loading");
  const [signedIn, setSignedIn] = useState<SignedIn | null>(null);
  const [opening, setOpening] = useState<BusinessType | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    Promise.all([
      readJson<{ enabled: boolean }>("/api/auth/demo"),
      readJson<{ user: SignedIn | null }>("/api/auth/session"),
    ])
      .then(([demo, session]) => {
        if (!active) return;
        setSignedIn(session.user);
        setStatus(demo.enabled ? "open" : "closed");
      })
      .catch(() => { if (active) setStatus("failed"); });
    return () => { active = false; };
  }, []);

  async function openDemo(type: BusinessType) {
    setOpening(type);
    setError("");
    try {
      const response = await fetch("/api/auth/demo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type }),
      });
      const body = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(body.error || "Unable to open the demo.");
      // A full page load, so nothing from an earlier account stays in memory.
      window.location.assign("/dashboard");
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Unable to open the demo.");
      setOpening(null);
    }
  }

  const staff = signedIn && !signedIn.isDemo ? signedIn : null;

  return (
    <main className="auth-screen">
      <div className="auth-layout">
        <div className="auth-left">
          <AuthBrand />
          <div className="auth-left-bottom">
            <h2 className="auth-left-tagline">Try it before<br />you decide.</h2>
          </div>
        </div>
        <div className="auth-right">
          <div className="auth-card">
            <div className="auth-heading">
              <h1>Try the demo</h1>
              <p>Pick the kind of business you run. No account needed.</p>
            </div>

            {status === "loading" && <p className="demo-status" role="status">Loading…</p>}
            {status === "closed" && <p className="demo-status" role="status">The demo is closed at the moment. Please come back later.</p>}
            {status === "failed" && (
              <div className="auth-error" role="alert">
                <ShieldCheck size={14} /><span>Could not load the demo. Check your connection and refresh the page.</span>
              </div>
            )}

            {status === "open" && (
              <>
                {staff && (
                  <p className="demo-warning">You are signed in as <strong>{staff.name}</strong>. Opening the demo signs you out of that account.</p>
                )}
                <div className="demo-cards">
                  {choices.map(({ type, title, text, Icon }) => (
                    <button key={type} type="button" className="demo-card" disabled={opening !== null} onClick={() => void openDemo(type)}>
                      <span className="auth-left-logo" aria-hidden="true"><Icon size={18} strokeWidth={2.2} /></span>
                      <span><strong>{opening === type ? "Opening…" : title}</strong><small>{text}</small></span>
                    </button>
                  ))}
                </div>
                {error && <div className="auth-error" role="alert"><ShieldCheck size={14} /><span>{error}</span></div>}
                <p className="demo-status">You get your own private demo shop. Come back in this browser to continue it.</p>
              </>
            )}

            <Link className="demo-back" href={staff ? "/dashboard" : "/login"}>{staff ? "Back to my shop" : "Have an account? Sign in"}</Link>
          </div>
        </div>
      </div>
    </main>
  );
}
