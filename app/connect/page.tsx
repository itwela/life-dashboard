"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useAction, useConvexAuth, useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { backTo, readAsked } from "@/convex/mcpLogic";
import { Pin } from "../dashboard/os/LockScreen";
import { Avatar } from "../dashboard/os/ui";
import "../dashboard/os/os.css";

type Asking = { name: string; host: string | null } | { why: string };

/** Where an AI sends him to be let in. It is the lock screen, with who is asking on it, and it always takes the PIN. */
function Connect() {
  const params = useSearchParams();
  const read = useMemo(() => readAsked((name) => params.get(name)), [params]);
  const { isAuthenticated } = useConvexAuth();
  const profile = useQuery(api.dashboard.getProfile, isAuthenticated ? {} : "skip");
  const status = useQuery(api.lock.status, isAuthenticated ? {} : "skip");
  const who = useAction(api.connections.who);
  const allow = useMutation(api.connections.allow);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [leaving, setLeaving] = useState(false);
  const to = useRef("");

  useEffect(() => {
    if (!read.ok || !isAuthenticated) return;
    let here = true;
    who(read.asked).then((a) => { if (here) setAsking(a); }, () => { if (here) setAsking({ why: "That didn't go through. Load this page again." }); });
    return () => { here = false; };
  }, [read, isAuthenticated, who]);

  const go = (address: string) => { setLeaving(true); window.location.assign(address); };
  const why = !read.ok ? read.why : asking && "why" in asking ? asking.why : status && !status.chosen ? "Choose a PIN on the dashboard first. Then connect this again." : null;

  return (
    <div className="os-lock-body">
      <div className="os-lock-who">
        <Avatar url={profile?.avatarUrl} scale={profile?.scale} tx={profile?.tx} ty={profile?.ty} size="clamp(64px, 10vh, 92px)" />
        {why ? <p role="alert">{why}</p> : !asking || "why" in asking || !status || leaving ? <p role="status">{leaving ? "Going back" : "Loading"}</p> : (
          <div className="os-ask">
            <h1>Connect {asking.name}?</h1>
            <p>For 30 days it can see and change everything here, balances and journal too.</p>
            <p>{asking.host ? <>You go back to <b>{asking.host}</b>.</> : <>It is an app <b>on this device</b>.</>} Only go on if you started this.</p>
          </div>
        )}
      </div>
      {why ? <a className="os-lock-cancel" href="/dashboard">Open the dashboard</a> : read.ok && asking && "name" in asking && status && !leaving && (
        <Pin
          state="locked"
          lock={{
            waitUntil: status.waitUntil ?? 0,
            choose: async () => ({ ok: true }),
            open: async (pin) => {
              const tried = await allow({ ...read.asked, pin });
              if (tried.ok) to.current = tried.to;
              else if ("why" in tried) { setAsking({ why: tried.why }); return { ok: false, left: 0, waitUntil: null }; }
              return tried.ok ? { ok: true } : tried;
            },
          }}
          done={() => go(to.current)}
          cancel={() => go(backTo(read.asked.redirectUri, { error: "access_denied", state: read.asked.state }))}
        />
      )}
    </div>
  );
}

export default function Page() {
  return (
    <main className="os" data-theme="night" data-at="lock">
      <div className="os-lock" data-state="locked">
        <div className="os-lock-blur" />
        <Suspense><Connect /></Suspense>
      </div>
    </main>
  );
}
