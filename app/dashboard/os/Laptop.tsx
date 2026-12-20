"use client";

import { useRef, useState, type ReactNode } from "react";
import { Lock, Moon, Search, Sun } from "lucide-react";
import { APP, APPS, AppIcon, PINNED, type AppId } from "./apps";
import { clockText } from "./hooks";
import { Avatar } from "./ui";
import { BankWidget, FitnessWidget, RemindersWidget, RowsWidget, SavingsWidget, TodayWidget, TodoWidget } from "./widgets";
import type { HomeData, OpenApp } from "./types";

export interface Prompt { label: string; keyText: string; run: () => void }

interface Props {
  data: HomeData;
  app: AppId | null;
  open: OpenApp;
  goHome: () => void;
  isDark: boolean;
  toggleTheme: () => void;
  lock: () => void;
  searchRef: React.RefObject<HTMLInputElement | null>;
  prompts: Prompt[];
  window: ReactNode;
  overlay: ReactNode;
}

export default function Laptop({ data, app, open, goHome, isDark, toggleTheme, lock, searchRef, prompts, window: appWindow, overlay }: Props) {
  return (
    <div className="os-room">
      <div className="os-lid">
        <i className="os-cam" aria-hidden />
        <div className="os-screen">
          <div className="os-track" data-open={app !== null}>
            <div className="os-pane os-home" inert={app !== null}>
              <div className="os-wall" />
              <div className="os-desk">
                <div className="os-col">
                  <RemindersWidget data={data} open={open} />
                  <TodoWidget data={data} open={open} />
                </div>
                <div className="os-col os-col-mid">
                  <TodayWidget data={data} open={open} />
                  <RowsWidget data={data} open={open} />
                </div>
                <div className="os-col">
                  <BankWidget data={data} open={open} />
                  <FitnessWidget data={data} open={open} />
                  <SavingsWidget data={data} open={open} />
                </div>
              </div>
            </div>
            <div className="os-pane os-app" inert={app === null}>{appWindow}</div>
          </div>
          <Taskbar data={data} app={app} open={open} goHome={goHome} isDark={isDark} toggleTheme={toggleTheme} lock={lock} searchRef={searchRef} />
          {overlay}
        </div>
      </div>
      <div className="os-hinge" aria-hidden />
      <div className="os-prompts">
        {prompts.map((p) => (
          <button type="button" key={p.label} onClick={p.run} tabIndex={-1}>{p.label}<kbd>{p.keyText}</kbd></button>
        ))}
      </div>
    </div>
  );
}

function Taskbar({ data, app, open, goHome, isDark, toggleTheme, lock, searchRef }: Omit<Props, "prompts" | "window" | "overlay">) {
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const q = query.trim().toLowerCase();
  const hits = APPS.filter((a) => a.name.toLowerCase().includes(q) || data.previews[a.id].toLowerCase().includes(q));
  // An open app that isn't pinned still gets a place in the bar while it is open.
  const shown = app && !PINNED.includes(app) ? [...PINNED, app] : PINNED;

  const close = () => { setSearching(false); setQuery(""); searchRef.current?.blur(); };
  const pick = (id: AppId) => { close(); open(id); };

  return (
    <div className="os-bar">
      <div
        className="os-bar-left"
        ref={box}
        onBlur={(e) => { if (!box.current?.contains(e.relatedTarget as Node | null)) { setSearching(false); setQuery(""); } }}
        onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } }}
      >
        <button type="button" className="os-start" onClick={goHome} aria-label="Desktop" title="Desktop"><Mark /></button>
        <label>
          <Search size={15} aria-hidden />
          <input
            ref={searchRef}
            value={query}
            placeholder="Search apps"
            aria-label="Search apps"
            onChange={(e) => setQuery(e.target.value)}
            onFocus={() => setSearching(true)}
            onKeyDown={(e) => { if (e.key === "Enter" && hits[0]) pick(hits[0].id); }}
          />
        </label>
        {searching && (
          <div className="os-launch">
            {hits.length === 0 && <p>No app matches “{query.trim()}”.</p>}
            {hits.map((a, i) => (
              <button type="button" key={a.id} data-first={(q !== "" && i === 0) || undefined} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(a.id)}>
                <AppIcon id={a.id} size={40} dot={data.dots[a.id]} />
                <span>{a.name}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="os-bar-apps">
        {shown.map((id) => (
          <button type="button" key={id} data-on={app === id || undefined} onClick={() => (app === id ? goHome() : open(id))} aria-label={APP[id].name} data-tip={APP[id].name}>
            <AppIcon id={id} square size={26} dot={data.dots[id]} />
          </button>
        ))}
      </div>
      <div className="os-bar-tray">
        <button type="button" onClick={toggleTheme} aria-label={isDark ? "Switch to day" : "Switch to night"} title={isDark ? "Switch to day" : "Switch to night"}>{isDark ? <Moon size={17} /> : <Sun size={17} />}</button>
        <button type="button" onClick={lock} aria-label="Lock screen" title="Lock screen"><Lock size={16} /></button>
        <span><b>{clockText(data.now)}</b>{data.now.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}</span>
        <button type="button" onClick={() => open("settings")} aria-label="Settings" title="Settings"><Avatar {...data.person} size={28} /></button>
      </div>
    </div>
  );
}

/** The dashboard's own mark: three rising bars, one for each gauge on the desktop. */
function Mark() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden>
      <rect x="3" y="12" width="5" height="9" rx="1.500" fill="#E07FB0" /><rect x="9.500" y="7.500" width="5" height="13.500" rx="1.500" fill="#2FBFA0" /><rect x="16" y="3" width="5" height="18" rx="1.500" fill="#8A66F0" />
    </svg>
  );
}
