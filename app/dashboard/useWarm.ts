import { useEffect, useRef } from "react";

/** How many load at once, so they never get in the way of what is on the screen. */
const AT_ONCE = 4;

/**
 * Loads pictures into this device's cache while nothing else is going on, so an app opens with
 * them already there. They are kept for a year, so after the first time this costs nothing.
 */
export function useWarm(urls: string[], ready: boolean) {
  const seen = useRef(new Set<string>());
  const list = urls.join("\n");
  useEffect(() => {
    if (!ready || !list) return;
    let stopped = false;
    const queue = list.split("\n").filter((url) => !seen.current.has(url));
    const next = () => {
      const url = stopped ? undefined : queue.shift();
      if (!url) return;
      seen.current.add(url);
      const img = new Image();
      img.fetchPriority = "low";
      img.onload = img.onerror = next;
      img.src = url;
    };
    const timer = window.setTimeout(() => { for (let i = 0; i < AT_ONCE; i++) next(); }, 1500);
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [list, ready]);
}
