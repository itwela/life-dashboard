import { useEffect, useState, useSyncExternalStore, type RefObject } from "react";

/** The laptop takes over once there is room for it; below this the dashboard is the phone. */
const LAPTOP_QUERY = "(min-width: 1024px)";

/** null until the browser has answered, so the server never guesses a device. */
export function useIsLaptop(): boolean | null {
  return useSyncExternalStore(
    (notify) => {
      const mq = window.matchMedia(LAPTOP_QUERY);
      mq.addEventListener("change", notify);
      return () => mq.removeEventListener("change", notify);
    },
    () => window.matchMedia(LAPTOP_QUERY).matches as boolean | null,
    () => null,
  );
}

/** Current time, refreshed on the minute. */
export function useClock(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer = 0;
    const tick = () => {
      setNow(new Date());
      timer = window.setTimeout(tick, 60_000 - (Date.now() % 60_000) + 50);
    };
    tick();
    // Background tabs throttle timers, so catch up as soon as the tab is looked at again.
    const onVisible = () => document.visibilityState === "visible" && setNow(new Date());
    document.addEventListener("visibilitychange", onVisible);
    return () => { window.clearTimeout(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, []);
  return now;
}

export const clockText = (d: Date) =>
  d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).toLowerCase();

/** "YYYY-MM-DD" in local time. toISOString would shift the day by timezone. */
export const dayKeyOf = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/**
 * Window-level shortcuts. Ignored while typing, with a modifier held, or while a
 * dialog is open, so a shortcut can never throw away something half written.
 * An app passes its own element as `within`: its keys rest while it is slid away or locked.
 * With `first` they are heard before the window's own, so an app can use Escape for a step back.
 */
export function useShortcuts(map: Record<string, () => void>, enabled: boolean, within?: RefObject<HTMLElement | null>, first = false) {
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
      const el = e.target as HTMLElement | null;
      if (el?.closest("input, textarea, select, [contenteditable='true']")) return;
      if (document.querySelector("[data-os-dialog]") || within?.current?.closest("[inert]")) return;
      const run = map[e.key.length === 1 ? e.key.toLowerCase() : e.key];
      if (!run) return;
      e.preventDefault();
      run();
    };
    window.addEventListener("keydown", onKey, first);
    return () => window.removeEventListener("keydown", onKey, first);
  }, [map, enabled, within, first]);
}
