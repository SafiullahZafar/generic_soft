"use client";

import { useEffect, useRef, useState } from "react";
import { MessageSquare } from "lucide-react";
import { HEARTBEAT_MS } from "@/lib/presence";
import type { BusinessType, RecipeMode } from "@prisma/client";
import type { Feature } from "@/lib/access";

type Message = { id: number; message: string; createdAt: string };

/** Tells the server this page is open, and shows messages the super admin sent to this user. */
export default function Presence({ features, businessType, recipeMode }: { features: Feature[]; businessType: BusinessType; recipeMode: RecipeMode }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const readIds = useRef(new Set<number>());
  const loadedFeatures = features.join(",");

  useEffect(() => {
    let active = true;
    async function report() {
      const sending = [...readIds.current];
      try {
        const response = await fetch("/api/presence", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ readIds: sending }),
        });
        if (!active) return;
        if (response.status === 401) {
          // The account was switched off or its password changed.
          // A full page load also clears the shop data still on screen.
          // eslint-disable-next-line @next/next/no-location-assign-relative-destination
          window.location.assign("/login");
          return;
        }
        if (!response.ok) return;
        const body = await response.json() as { messages: Message[]; features: Feature[]; businessType: BusinessType; recipeMode: RecipeMode };
        if (!active) return;
        // The super admin changed what this user may open, or the kind of shop: load the software again.
        if (body.features.join(",") !== loadedFeatures || body.businessType !== businessType || body.recipeMode !== recipeMode) {
          window.location.reload();
          return;
        }
        setMessages(body.messages.filter((message) => !readIds.current.has(message.id)));
        for (const id of sending) readIds.current.delete(id);
      } catch {
        // Offline for a moment; the next report tries again.
      }
    }
    void report();
    const timer = window.setInterval(() => void report(), HEARTBEAT_MS);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [loadedFeatures, businessType, recipeMode]);

  if (!messages.length) return null;
  return <div className="user-messages" role="status">
    {messages.map((message) => <article key={message.id}>
      <MessageSquare size={17} />
      <div>
        <strong>Message from admin</strong>
        <p dir="auto">{message.message}</p>
        <small>{new Date(message.createdAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</small>
      </div>
      <button className="button button-accent" onClick={() => {
        readIds.current.add(message.id);
        setMessages((current) => current.filter((item) => item.id !== message.id));
      }}>OK</button>
    </article>)}
  </div>;
}
