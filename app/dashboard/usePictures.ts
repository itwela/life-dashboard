import { useCallback, useEffect, useRef, useState } from "react";
import { MAX_PICTURES, unpack } from "@/lib/pictureBundle";

const KEPT = "dashboard-pictures";
/** After this long without the rest, whatever is missing loads by its own address. */
const PATIENCE_MS = 20_000;

/** Takes his pictures off this device, for when he signs out. */
export const forgetPictures = async () => { try { await caches.delete(KEPT); } catch { /* This browser keeps none. */ } };

/**
 * His own pictures, all fetched in one go and then kept on this device, so an app opens with
 * them already there. The version in an address changes with its picture, so one that is kept never goes stale.
 * Gives back a function from a picture's address to what to show: "" while it is on its way,
 * and the address itself for one that isn't his own or didn't come.
 */
export function usePictures(urls: string[]): (url: string) => string {
  /** By address: a link to the copy in memory, or the address itself when that failed. */
  const [here, setHere] = useState<ReadonlyMap<string, string>>(new Map());
  const asked = useRef(new Set<string>());
  const stop = useRef<AbortController>(null);
  const wanted = [...new Set(urls)].filter((url) => url.startsWith("/api/files/")).sort().join("\n");

  // Runs before the one below, so that always has something to stop it.
  useEffect(() => {
    const made: string[] = [];
    stop.current = Object.assign(new AbortController(), { made });
    const seen = asked.current;
    return () => {
      stop.current?.abort();
      made.forEach((link) => URL.revokeObjectURL(link));
      seen.clear();
      setHere(new Map());
    };
  }, []);

  useEffect(() => {
    const all = wanted ? wanted.split("\n") : [];
    const fresh = all.filter((url) => !asked.current.has(url));
    if (!fresh.length || !stop.current) return;
    fresh.forEach((url) => asked.current.add(url));
    const { signal, made } = stop.current as AbortController & { made: string[] };

    // Many land at the same moment, so they are shown a handful of times, not once each.
    let landed: [string, string][] = [];
    let timer = 0;
    const show = () => {
      window.clearTimeout(timer);
      timer = 0;
      const now = landed;
      landed = [];
      if (now.length && !signal.aborted) setHere((before) => new Map([...before, ...now]));
    };
    const land = (url: string, picture: Blob) => {
      if (signal.aborted) return;
      const link = URL.createObjectURL(picture);
      made.push(link);
      landed.push([url, link]);
      timer ||= window.setTimeout(show, 80);
    };

    void (async () => {
      const missing = new Set(fresh);
      let kept: Cache | null = null;
      try {
        kept = await caches.open(KEPT);
        await Promise.all(fresh.map(async (url) => {
          const copy = await kept!.match(url);
          if (!copy) return;
          land(url, await copy.blob());
          missing.delete(url);
        }));
      } catch { /* Nothing can be kept here, as in a private window. They are fetched each time. */ }
      show();

      const ask = [...missing];
      for (let i = 0; i < ask.length && !signal.aborted; i += MAX_PICTURES) {
        const part = ask.slice(i, i + MAX_PICTURES);
        try {
          const res = await fetch("/api/files/pictures", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(part.map((url) => url.slice("/api/files/".length).split("?")[0])),
            signal: AbortSignal.any([signal, AbortSignal.timeout(PATIENCE_MS)]),
          });
          if (!res.ok || !res.body) throw new Error(String(res.status));
          await unpack(res.body, (at, picture) => {
            const url = part[at];
            land(url, picture);
            missing.delete(url);
            // Kept behind the scenes. A full device just means it is fetched again next time.
            if (!signal.aborted) kept?.put(url, new Response(picture)).catch(() => {});
          });
        } catch { /* The ones that did not come are dealt with below. */ }
      }
      missing.forEach((url) => landed.push([url, url]));
      show();

      // Pictures that have since been replaced or deleted.
      try {
        for (const { url } of (await kept?.keys()) ?? []) {
          const { pathname, search } = new URL(url);
          if (!signal.aborted && !asked.current.has(pathname + search)) await kept!.delete(url);
        }
      } catch { /* Tried again next time. */ }
    })();
  }, [wanted]);

  return useCallback((url: string) => (url.startsWith("/api/files/") ? here.get(url) ?? "" : url), [here]);
}
