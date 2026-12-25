"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useAction, useConvexConnectionState, useMutation, useQuery } from "convex/react";
import { ImagePlus, Images, Send, SquarePen, X } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { APP, AppIcon, type AppId } from "../os/apps";
import { useIsLaptop } from "../os/hooks";
import type { OpenApp } from "../os/types";
import { aroundLinks, nextToSend, shrink, turnsOf, wasCutOff, type Sent, type Turn } from "./sayless/logic";

const MOST_PHOTOS = 4;

/** Held by the page, so what is half written and what is on its way both survive switching apps. */
export function useSayLess(now: number) {
  const rows = useQuery(api.assistant.thread) ?? [];
  const chat = useAction(api.aiAssistant.chat);
  const startOver = useMutation(api.assistant.startOver);
  const [sent, setSent] = useState<Sent[]>([]);
  const [draft, setDraft] = useState("");
  const [photos, setPhotos] = useState<string[]>([]);
  const onTheWay = useRef(new Set<string>());

  const mark = (key: string, to: Partial<Sent>) => setSent((all) => all.map((s) => (s.key === key ? { ...s, ...to } : s)));
  const deliver = async ({ key, said, photos }: Sent): Promise<Partial<Sent>> => {
    try {
      const { success, text } = await chat({ message: said, photos, key, zone: Intl.DateTimeFormat().resolvedOptions().timeZone });
      return success ? { state: "sent" } : { state: "failed", why: text };
    } catch (e) {
      // Cut off, it stays as it is and goes again.
      return wasCutOff(e) ? {} : { state: "failed", why: "That didn't send. Check your connection." };
    }
  };

  useEffect(() => {
    const next = nextToSend(rows, sent);
    if (!next || onTheWay.current.has(next.key)) return;
    onTheWay.current.add(next.key);
    void deliver(next).then((end) => {
      onTheWay.current.delete(next.key);
      mark(next.key, end);
    });
  });

  return {
    turns: turnsOf(rows, sent, now),
    draft, setDraft, photos, setPhotos,
    send() {
      if (!draft.trim() && !photos.length) return;
      setSent((all) => [...all, { key: `${Date.now()}-${Math.random().toString(36).slice(2)}`, said: draft.trim(), photos, state: "waiting" }]);
      setDraft("");
      setPhotos([]);
    },
    retry: (key: string) => mark(key, { state: "waiting", why: undefined }),
    startOver() {
      const old = new Set(sent.map((s) => s.key));
      void startOver({}).then((done) => { if (done) setSent((all) => all.filter((s) => !old.has(s.key))); });
    },
  };
}

const EXAMPLES = ["What's on this week?", "Dentist Tuesday at 3", "I skipped the gym today", "How much did I make this month?"];

function Words({ text }: { text: string }) {
  return text.split("\n").filter(Boolean).map((line, i) => (
    <p key={i}>{aroundLinks(line).map((part, j) => (j % 2 ? <a key={j} href={part} target="_blank" rel="noopener noreferrer">{part}</a> : part))}</p>
  ));
}

export function ChatLog({ turns, offline, open, retry }: { turns: Turn[]; offline: boolean; open: OpenApp; retry: (key: string) => void }) {
  const working = turns.find((t) => t.busy);
  return turns.map((t) => (
    <div className="os-turn" key={t.key}>
      <div className="os-msg" data-mine>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {t.thumbs.length > 0 && <span className="os-msg-photos">{t.thumbs.map((src, i) => <img key={i} src={src} alt="" />)}</span>}
        {t.photos > 0 && !t.thumbs.length && <span className="os-msg-had"><Images size={15} aria-hidden />{t.photos === 1 ? "1 photo" : `${t.photos} photos`}</span>}
        {t.said && <Words text={t.said} />}
      </div>
      {t.failed && <p className="os-msg-failed" role="alert">{t.failed} <button type="button" onClick={() => retry(t.key)}>Try again</button></p>}
      {t.reply && <div className="os-msg"><Words text={t.reply} /></div>}
      {t.did.length > 0 && (
        <ul className="os-did">
          {t.did.map(({ app, text, undone }, i) => (
            <li key={i}>
              <button type="button" onClick={() => open(app as AppId)} aria-label={`${text}${undone ? ", undone" : ""}. Open ${APP[app as AppId].name}`}>
                <AppIcon id={app as AppId} size={26} /><span>{undone ? <s>{text}</s> : text}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {t.busy && <div className="os-msg" data-busy><span className="os-typing" aria-hidden><i /><i /><i /></span><span>{offline ? "Waiting for a connection" : t.doing ?? (t === working ? "Thinking" : "Up next")}</span></div>}
    </div>
  ));
}

export default function AIAssistant({ log, open }: { log: ReturnType<typeof useSayLess>; open: OpenApp }) {
  const { turns, draft, setDraft, photos, setPhotos, send } = log;
  const isLaptop = useIsLaptop();
  const { isWebSocketConnected } = useConvexConnectionState();
  const list = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const [odd, setOdd] = useState("");

  // Stays at the end as things come in. The first time it is simply there, without a slide.
  const end = turns.at(-1);
  const at = end ? `${turns.length} ${end.did.length} ${end.doing} ${end.busy} ${end.failed}` : "";
  const settled = useRef(false);
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight, behavior: settled.current ? "smooth" : "auto" });
    if (at) settled.current = true;
  }, [at]);

  // Stays there too when photos, a longer message or the phone's keyboard leave it less room. Not when he scrolled up to read.
  const atEnd = useRef(true);
  useEffect(() => {
    const log = list.current;
    if (!log) return;
    const watch = new ResizeObserver(() => { if (atEnd.current) log.scrollTop = log.scrollHeight; });
    watch.observe(log);
    return () => watch.disconnect();
  }, []);

  // Grows with what is written, up to the limit in the styles.
  useEffect(() => {
    if (!field.current) return;
    field.current.style.height = "auto";
    field.current.style.height = `${field.current.scrollHeight}px`;
  }, [draft]);

  async function addPhotos(files: FileList | null) {
    const picked = [...(files ?? [])];
    const room = MOST_PHOTOS - photos.length;
    const read = await Promise.allSettled(picked.slice(0, room).map(shrink));
    setPhotos((now) => [...now, ...read.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []))].slice(0, MOST_PHOTOS));
    setOdd(picked.length > room ? `${MOST_PHOTOS} photos at a time.` : read.some((r) => r.status === "rejected") ? "That one couldn't be opened. A screenshot or a JPEG works." : "");
  }

  function submit(e?: FormEvent) {
    e?.preventDefault();
    setOdd("");
    send();
  }

  return (
    <div className="os-chat">
      {turns.length > 0 && <div className="os-chat-top"><button type="button" className="os-btn os-chat-new" data-quiet onClick={log.startOver} disabled={turns.some((t) => t.busy)}><SquarePen size={15} aria-hidden />New chat</button></div>}
      <div className="os-chat-log" ref={list} aria-live="polite" onScroll={({ currentTarget: l }) => { atEnd.current = l.scrollHeight - l.scrollTop - l.clientHeight < 40; }}>
        {turns.length === 0 ? (
          <>
            <div className="os-msg"><p>Tell me what you did, what&apos;s coming up, or ask me anything about your stuff. Say it however you want. Photos work too.</p></div>
            <div className="os-chat-hints">
              {EXAMPLES.map((text) => (
                <button type="button" key={text} className="os-btn" data-quiet onClick={() => { setDraft(text); field.current?.focus(); }}>{text}</button>
              ))}
            </div>
          </>
        ) : (
          <ChatLog turns={turns} offline={!isWebSocketConnected} open={open} retry={log.retry} />
        )}
      </div>
      <form onSubmit={submit}>
        {odd && <p role="alert">{odd}</p>}
        {photos.length > 0 && (
          <div className="os-chat-photos">
            {photos.map((src, i) => (
              // eslint-disable-next-line @next/next/no-img-element
              <span key={i}><img src={src} alt={`Photo ${i + 1}`} /><button type="button" onClick={() => setPhotos((all) => all.filter((_, j) => j !== i))} aria-label={`Take off photo ${i + 1}`}><X size={13} /></button></span>
            ))}
          </div>
        )}
        <input ref={file} type="file" accept="image/*" multiple hidden onChange={(e) => { void addPhotos(e.target.files).finally(() => { if (file.current) file.current.value = ""; }); }} />
        <button type="button" data-quiet onClick={() => file.current?.click()} disabled={photos.length >= MOST_PHOTOS} aria-label="Add photos" title="Add photos"><ImagePlus size={20} /></button>
        <textarea
          ref={field} rows={1} value={draft} placeholder="Say it however you want" aria-label="Message"
          onChange={(e) => setDraft(e.target.value)}
          onPaste={(e) => { if (e.clipboardData.files.length) { e.preventDefault(); void addPhotos(e.clipboardData.files); } }}
          // On a phone, return starts a new line, like in any other chat there.
          onKeyDown={(e) => { if (e.key === "Enter" && isLaptop && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }}
        />
        <button type="submit" disabled={!draft.trim() && !photos.length} aria-label="Send" title="Send"><Send size={18} /></button>
      </form>
    </div>
  );
}
