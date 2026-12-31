"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { Check, Copy } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

type All = FunctionReturnType<typeof api.connections.list>;

const dayOf = (at: number) => new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric" });
function ago(at: number, now: number): string {
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 2) return "just now";
  if (minutes < 60) return `${minutes} minutes ago`;
  if (minutes < 120) return "an hour ago";
  return minutes < 24 * 60 ? `${Math.floor(minutes / 60)} hours ago` : `on ${dayOf(at)}`;
}

export function AIList({ all, now, disconnect }: { all: All; now: number; disconnect: (id: Id<"mcpConnections">) => void }) {
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);
  const copy = () => navigator.clipboard.writeText(all.address).then(() => setCopied("yes"), () => setCopied("no"));
  return (
    <section className="os-ai">
      <h2>Connected AIs</h2>
      <p>Add this address in Claude, ChatGPT or any other AI that takes an MCP server. It then sends you here to sign in and type your PIN.</p>
      <div className="os-ai-address">
        <code>{all.address}</code>
        <button type="button" className="os-btn" data-quiet onClick={copy}>{copied === "yes" ? <><Check size={16} /> Copied</> : <><Copy size={16} /> Copy</>}</button>
      </div>
      {copied === "no" && <p role="alert">It couldn&apos;t be copied. Select the address and copy it yourself.</p>}
      {all.connections.length > 0 ? (
        <ul>
          {all.connections.map((c) => (
            <li key={c._id}>
              <span><strong>{c.name}</strong><em>{c.host ?? "An app on your computer"}. Used {ago(c.usedAt, now)}. Needs your PIN again {dayOf(c.until)}.</em></span>
              <button type="button" className="os-btn" data-quiet onClick={() => disconnect(c._id)}>Disconnect</button>
            </li>
          ))}
        </ul>
      ) : <p>None yet.</p>}
      {all.changes.length > 0 && (
        <>
          <h3>What they changed</h3>
          <ul>
            {all.changes.map((c) => <li key={c.n}><span>{c.undone ? <s>{c.text}</s> : c.text}<em>{c.by}, {ago(c.at, now)}{c.undone && ", undone"}</em></span></li>)}
          </ul>
          <p>Tell any of them to undo something, and it goes back the way it was.</p>
        </>
      )}
    </section>
  );
}

/** In Settings: the address to give an AI, the ones that are in, and what they did. */
export default function ConnectedAIs({ now }: { now: number }) {
  const all = useQuery(api.connections.list);
  const disconnect = useMutation(api.connections.disconnect);
  return all ? <AIList all={all} now={now} disconnect={(id) => void disconnect({ id })} /> : null;
}
