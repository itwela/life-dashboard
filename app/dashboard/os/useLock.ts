import { useCallback, useEffect, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { idleWatch } from "@/convex/lockLogic";

const USE = ["pointerdown", "keydown", "input", "scroll"] as const;

/** The PIN on the whole dashboard, as this page sees it. The real lock is on the server (convex/lock.ts). */
export function useLock() {
  const status = useQuery(api.lock.status);
  const openIt = useMutation(api.lock.open);
  const chooseIt = useMutation(api.lock.choose);
  const shutIt = useMutation(api.lock.shut);
  const stay = useMutation(api.lock.stay);
  // What this page does before the server has answered: goes out of sight, or locks.
  const [ahead, setAhead] = useState<"hidden" | "locked" | null>(null);

  const shut = useCallback((idle?: boolean) => {
    // A tab nobody has used stays as it is if he turns out to be busy in another one, so it only
    // goes out of sight until the server says. With no answer, as after a night asleep, it locks.
    setAhead(idle ? "hidden" : "locked");
    const late = window.setTimeout(() => setAhead("locked"), 5_000);
    // By the time this answers, `status` says the same.
    shutIt({ idle }).then(() => setAhead(null), () => setAhead("locked")).finally(() => window.clearTimeout(late));
  }, [shutIt]);

  const state = status === undefined ? "loading" : !status.chosen ? "choose" : status.open && ahead !== "locked" ? "open" : "locked";

  useEffect(() => {
    if (state !== "open") return;
    const watch = idleWatch(() => shut(true), () => void stay({}).catch(() => {}));
    // A browser can send a move for a mouse that is lying still, when what is under it changes.
    let at = "";
    const moved = (e: PointerEvent) => {
      const to = `${e.screenX},${e.screenY}`;
      if (at && to !== at) watch.use();
      at = to;
    };
    const how = { capture: true, passive: true };
    watch.use();
    USE.forEach((name) => window.addEventListener(name, watch.use, how));
    window.addEventListener("pointermove", moved, how);
    document.addEventListener("visibilitychange", watch.look);
    const timer = window.setInterval(watch.look, 20_000);
    return () => {
      USE.forEach((name) => window.removeEventListener(name, watch.use, how));
      window.removeEventListener("pointermove", moved, how);
      document.removeEventListener("visibilitychange", watch.look);
      window.clearInterval(timer);
    };
  }, [state, shut, stay]);

  return {
    state,
    hidden: ahead === "hidden",
    waitUntil: status?.waitUntil ?? 0,
    shut,
    open: async (pin: string) => {
      const tried = await openIt({ pin });
      if (tried.ok) setAhead(null);
      return tried;
    },
    choose: (pin: string, current?: string) => chooseIt({ pin, current }),
  } as const;
}

export type Lock = ReturnType<typeof useLock>;
