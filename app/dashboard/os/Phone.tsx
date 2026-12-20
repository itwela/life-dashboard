"use client";

import { useState, type ReactNode } from "react";
import { APP, APPS, AppIcon, type AppId } from "./apps";
import { clockText } from "./hooks";
import { BankWidget, FitnessWidget, RemindersCard, RowsWidget, SavingsWidget, TodayWidget, TodoWidget } from "./widgets";
import type { HomeData, OpenApp } from "./types";

/** On a phone the browser already is the phone, so this is the screen without a drawn case. */
export default function Phone({ data, app, open, window: appWindow, overlay }: { data: HomeData; app: AppId | null; open: OpenApp; window: ReactNode; overlay: ReactNode }) {
  const [held, setHeld] = useState<AppId | null>(null);
  return (
    <div className="os-phone">
      <div className="os-track" data-open={app !== null}>
        <div className="os-pane os-home" inert={app !== null}>
          <div className="os-wall" />
          <div className="os-ph-scroll hide-scrollbar">
            <div className="os-ph-status">
              <time>{clockText(data.now)}</time>
              <span>{data.now.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}</span>
            </div>
            <div className="os-ph-main">
              <RemindersCard data={data} open={open} />
              <div className="os-grid" onPointerLeave={() => setHeld(null)} onPointerUp={() => setHeld(null)} onPointerCancel={() => setHeld(null)}>
                {APPS.map((a) => (
                  <button type="button" key={a.id} onClick={() => open(a.id)} onPointerDown={() => setHeld(a.id)} onFocus={(e) => e.currentTarget.matches(":focus-visible") && setHeld(a.id)} onBlur={() => setHeld(null)}>
                    <AppIcon id={a.id} dot={data.dots[a.id]} />
                    <span>{a.name}</span>
                  </button>
                ))}
              </div>
            </div>
            <div className="os-ph-widgets">
              <TodayWidget data={data} open={open} limit={4} />
              <TodoWidget data={data} open={open} limit={5} />
              <BankWidget data={data} open={open} />
              <FitnessWidget data={data} open={open} />
              <SavingsWidget data={data} open={open} />
              <RowsWidget data={data} open={open} />
            </div>
          </div>
          {held && <div className="os-ph-name" aria-hidden>{APP[held].name}</div>}
        </div>
        <div className="os-pane os-app" inert={app === null}>{appWindow}</div>
      </div>
      {overlay}
    </div>
  );
}
