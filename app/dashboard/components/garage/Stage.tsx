"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import type { Body, Spot } from "./bodies";
import type { Shop } from "./scene";

interface Props {
  /** Filled with the running shop, so the page can zoom it. Empty while there is none. */
  shop: RefObject<Shop | null>;
  body: Body | null;
  paint: string;
  /** What its odometer reads, or nothing. */
  miles: string;
  spot: Spot;
  night: boolean;
  /** The Garage is on the screen. When it isn't, the 3D rests, and after a while it is closed and gives everything back. */
  open: boolean;
  /** Called each time a car is standing on the stage. */
  ready: () => void;
  /** Pixels the page covers on each side of the stage. */
  edges: { left: number; right: number; top: number; bottom: number };
}

/** How long the shop is kept, paused, after he leaves it, so that coming straight back is instant. */
const KEEP_MS = 120_000;
/** The window slides in first. Setting up the 3D at the same time would make it stutter. */
const SLIDE_MS = 380;

export default function Stage({ shop, body, paint, miles, spot, night, open, ready, edges }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"loading" | "ready" | "still">("loading");
  const [running, setRunning] = useState(open);
  if (open && !running) setRunning(true);
  useEffect(() => {
    if (open) return;
    const t = window.setTimeout(() => setRunning(false), KEEP_MS);
    return () => window.clearTimeout(t);
  }, [open]);

  // three.js is only fetched here, the first time the Garage opens.
  const now = useRef({ body, paint, miles, spot, night, edges, ready, open });
  now.current = { body, paint, miles, spot, night, edges, ready, open };
  useEffect(() => {
    if (!running) return;
    let gone = false;
    const fail = () => { if (!gone) { shop.current?.close(); shop.current = null; setState("still"); } };
    setState("loading");
    const slid = new Promise((done) => setTimeout(done, SLIDE_MS));
    Promise.all([import("./scene"), slid]).then(([{ openShop }]) => {
      if (gone || !host.current) return;
      const it = now.current;
      const calm = matchMedia("(prefers-reduced-motion: reduce)").matches, small = matchMedia("(max-width: 1023px)").matches;
      const made = (shop.current = openShop(host.current, { night: it.night, calm, small, lost: fail }));
      made.room(it.edges);
      made.miles(it.miles);
      made.look(it.spot, true);
      made.pause(document.hidden || !it.open);
      if (it.body) made.show(it.body, it.paint).then(() => { if (!gone) { setState("ready"); now.current.ready(); } }, fail);
      else setState("ready");
    }).catch(fail);
    const seen = () => shop.current?.pause(document.hidden || !now.current.open);
    document.addEventListener("visibilitychange", seen);
    return () => {
      gone = true;
      document.removeEventListener("visibilitychange", seen);
      shop.current?.close();
      shop.current = null;
    };
  }, [running, shop]);

  // Left: it rests once the window has slid away.
  useEffect(() => {
    if (open) return shop.current?.pause(document.hidden);
    const t = window.setTimeout(() => shop.current?.pause(true), SLIDE_MS);
    return () => window.clearTimeout(t);
  }, [open, shop]);

  const id = body?.id;
  const first = useRef(id);
  useEffect(() => {
    if (first.current === id) return;
    first.current = id;
    shop.current?.show(body, now.current.paint).then(() => { setState("ready"); now.current.ready(); }, () => setState("still"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  useEffect(() => shop.current?.paint(paint), [paint, shop]);
  useEffect(() => shop.current?.miles(miles), [miles, shop]);
  useEffect(() => shop.current?.night(night), [night, shop]);
  useEffect(() => shop.current?.look(spot), [spot, shop]);
  const { left, right, top, bottom } = edges;
  useEffect(() => shop.current?.room({ left, right, top, bottom }), [left, right, top, bottom, shop]);

  return (
    <div className="gar-stage" data-state={state} role="img" aria-label={body ? `${body.name} in the shop` : "The shop, empty"}>
      <div className="gar-3d" ref={host} />
      {body && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={night ? body.still.night : body.still.day} alt="" />
      )}
      {state === "loading" && <p role="status">Opening the shop</p>}
      {state === "still" && <p role="status">3D isn&apos;t running on this device, so here is a picture. Everything else works.</p>}
    </div>
  );
}
