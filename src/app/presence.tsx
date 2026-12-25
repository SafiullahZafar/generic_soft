"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { MessageSquare } from "lucide-react";
import { HEARTBEAT_MS } from "@/lib/presence";
import type { BusinessType, RecipeMode } from "@prisma/client";
import type { Feature } from "@/lib/access";

type Message = { id: number; message: string; createdAt: string };

// Every page of the app has its own Presence, so what was read is kept here for all of them.
let read: ReadonlySet<number> = new Set();
/** Read, but the server has not confirmed it yet. */
const unsent = new Set<number>();
const listeners = new Set<() => void>();
const currentRead = () => read;
function onRead(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

async function sendPresence() {
  const readIds = [...unsent];
  const response = await fetch("/api/presence", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ readIds }),
    // Still arrives when the user opens another page right after pressing OK.
    keepalive: true,
  });
  if (response.ok) for (const id of readIds) unsent.delete(id);
  return response;
}

function markRead(id: number) {
  read = new Set([...read, id]);
  unsent.add(id);
  for (const listener of listeners) listener();
  // When this fails, the next report sends it again.
  void sendPresence().catch(() => undefined);
}

/** Tells the server this page is open, and shows messages the super admin sent to this user. */
export default function Presence({ features, businessType, recipeMode }: { features: Feature[]; businessType: BusinessType; recipeMode: RecipeMode }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const readIds = useSyncExternalStore(onRead, currentRead, currentRead);
  const loadedFeatures = features.join(",");

  useEffect(() => {
    let active = true;
    async function report() {
      try {
        const response = await sendPresence();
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
        setMessages(body.messages);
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

  const unread = messages.filter((message) => !readIds.has(message.id));
  if (!unread.length) return null;
  return <div className="user-messages" role="status">
    {unread.map((message) => <article key={message.id}>
      <MessageSquare size={17} />
      <div>
        <strong>Message from admin</strong>
        <p dir="auto">{message.message}</p>
        <small>{new Date(message.createdAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</small>
      </div>
      <button className="button button-accent" onClick={() => markRead(message.id)}>OK</button>
    </article>)}
  </div>;
}
