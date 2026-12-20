"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { ChevronLeft } from "lucide-react";
import { APP, APPS, AppIcon, type AppId } from "./apps";
import { Avatar } from "./ui";
import { AppRow } from "./widgets";
import type { HomeData, OpenApp } from "./types";

interface Props {
  app: AppId;
  data: HomeData;
  open: OpenApp;
  goHome: () => void;
  /** Extra controls for the title row, such as the assistants' tabs. */
  tabs?: ReactNode;
  children: ReactNode;
}

/**
 * One app, open. On the laptop the app list stays down the left and the app fills
 * the rest; on the phone the same window is a full screen with a home button.
 */
export default function AppWindow({ app, data, open, goHome, tabs, children }: Props) {
  const body = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLElement>(null);
  useEffect(() => {
    body.current?.scrollTo(0, 0);
    list.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest" });
  }, [app]);

  return (
    <div className="os-win" data-app={app} data-wide={APP[app].wide || undefined}>
      <nav className="os-win-list hide-scrollbar" aria-label="Apps" ref={list}>
        {APPS.map((a) => (
          <AppRow key={a.id} id={a.id} preview={data.previews[a.id]} dot={data.dots[a.id]} selected={a.id === app} onClick={() => open(a.id)} />
        ))}
      </nav>
      <div className="os-win-main">
        <header className="os-win-head">
          <button type="button" onClick={goHome} aria-label="Back to home" title="Back to home"><ChevronLeft size={26} /></button>
          <h1><AppIcon id={app} size={24} />{APP[app].name}</h1>
          <button type="button" onClick={() => open("settings")} aria-label="Settings" title="Settings"><Avatar {...data.person} size={32} /></button>
          {tabs}
        </header>
        {/* key: a fresh fade per app, with no slide when moving between apps */}
        <main key={app} className="os-win-body" ref={body}>{children}</main>
        <button type="button" className="os-homebar" onClick={goHome} aria-label="Home"><i /></button>
      </div>
    </div>
  );
}
