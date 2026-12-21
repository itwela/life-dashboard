"use client";

import { useEffect, useRef, useState } from "react";
import { useAction } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { Send } from "lucide-react";

export interface GardenMessage { role: "user" | "assistant"; text: string }

/** Held by the page, so a conversation and a reply on its way both survive switching apps. */
export function useGardenLog() {
  const [messages, setMessages] = useState<GardenMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const chat = useAction(api.aiAssistant.chat);

  async function send(raw: string) {
    const text = raw.trim();
    if (!text || loading) return;
    setMessages((m) => [...m, { role: "user", text }]);
    setLoading(true);
    try {
      const result = await chat({ message: text });
      setMessages((m) => [...m, { role: "assistant", text: result.text }]);
    } catch {
      setMessages((m) => [...m, { role: "assistant", text: "That didn't finish, or the answer got lost on the way. Some of it may have saved, so check Bank and your logs before sending it again." }]);
    } finally {
      setLoading(false);
    }
  }

  return { messages, loading, send };
}

const EXAMPLES = ["30 min run", "Add Chase checking $500", "Add book Clean Code"];

export default function AIAssistant({ log }: { log: ReturnType<typeof useGardenLog> }) {
  const [input, setInput] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight, behavior: "smooth" });
  }, [log.messages, log.loading]);

  return (
    <div className="os-chat">
      <div className="os-chat-log" ref={list} aria-live="polite">
        <div className="os-msg"><p>Tell me what you did or what to add, and I&apos;ll put it in the right place.</p></div>
        {log.messages.length === 0 && (
          <div className="os-chat-hints">
            {EXAMPLES.map((text) => (
              <button type="button" key={text} className="os-btn" data-quiet onClick={() => { setInput(text); field.current?.focus(); }}>{text}</button>
            ))}
          </div>
        )}
        {log.messages.map((msg, i) => (
          <div key={i} className="os-msg" data-mine={msg.role === "user" || undefined}>
            {msg.text.split("\n").map((line, j) => <p key={j}>{line}</p>)}
          </div>
        ))}
        {log.loading && <div className="os-msg" aria-label="Writing a reply"><span className="os-typing"><i /><i /><i /></span></div>}
      </div>
      <form onSubmit={(e) => { e.preventDefault(); if (!input.trim() || log.loading) return; void log.send(input); setInput(""); }}>
        <input ref={field} value={input} onChange={(e) => setInput(e.target.value)} placeholder="Log something" aria-label="Log something" />
        <button type="submit" disabled={log.loading || !input.trim()} aria-label="Send"><Send size={18} /></button>
      </form>
    </div>
  );
}
