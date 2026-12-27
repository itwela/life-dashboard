"use client";

import "./business/business.css";
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useConvex, useMutation } from "convex/react";
import { Check, ChevronDown, ChevronLeft, ExternalLink, FileText, Minus, Pencil, Plus } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { bestBuyer, GRADES, gradeName, isGrade, milesApart, payUpTo, phoneSums, priceOf, sameItem, sayFar, standing, type Grade, type Level } from "@/convex/bizLogic";
import { Amount, MoneyEye } from "@/components/money/Money";
import { useIsLaptop, useShortcuts } from "../os/hooks";
import BizMap, { MiniMap, type Aim, type MapHandle, type Pin } from "./business/BizMap";
import { BusinessForm, FactForm, MoveForm, PaperForm, PersonForm, PhoneForm, type Say } from "./business/forms";
import { along, bend, besideHome, cardSpot, dollars, homeOf, inCountry, SCREENS, shortDay, spotOf, type All, type Box, type Business, type Fact, type Paper, type Person, type Phone, type Screen } from "./business/logic";

interface Props {
  all: All | undefined;
  today: string;
  /** It is the app on the screen, with nothing over it. */
  open: boolean;
  say: Say;
  leave: () => void;
  generateUploadUrl: () => Promise<string>;
}

type Dialog =
  | { is: "business"; row?: Business } | { is: "person"; row?: Person } | { is: "paper"; row?: Paper } | { is: "fact"; row?: Fact }
  | { is: "move"; row?: All["moves"][number] } | { is: "phone"; row?: Phone; selling?: boolean };

const EMPTY: All = { businesses: [], people: [], papers: [], facts: [], moves: [], phones: [] };
const ICONS: Record<Screen, string> = {
  map: "M12 2a7.5 7.5 0 0 0-7.5 7.5C4.500 15 12 22 12 22s7.500-7 7.500-12.500A7.500 7.500 0 0 0 12 2Zm0 4.500a3 3 0 1 1 0 6 3 3 0 0 1 0-6Z",
  prices: "M3 3h9l9 9-9 9-9-9V3Zm4.500 2.500a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z",
  phones: "M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Zm0 3v12h8V5H8Z",
  money: "M2 6h20v12H2V6Zm10 2.500a3.500 3.500 0 1 0 0 7 3.500 3.500 0 0 0 0-7Z",
  papers: "M5 2h10l5 5v15H5V2Zm3 9v2h8v-2H8Zm0 4v2h8v-2H8Z",
  facts: "M2 5h20v14H2V5Zm6 3a2 2 0 1 0 0 4 2 2 0 0 0 0-4Zm-4 8h8c0-2-2-3-4-3s-4 1-4 3Zm10-7v2h6V9h-6Zm0 4v2h6v-2h-6Z",
  moves: "M5 2h2v2h13l-3 5 3 5H7v8H5V2Z",
};
const TONE: Record<Level, string> = { high: "good", medium: "wait", low: "low", "very low": "low" };
const ADDS: Record<Screen, { is: Dialog["is"]; says: string }> = {
  map: { is: "person", says: "client" }, prices: { is: "person", says: "buyer" }, phones: { is: "phone", says: "phone" }, money: { is: "phone", says: "phone" },
  papers: { is: "paper", says: "paper" }, facts: { is: "fact", says: "fact" }, moves: { is: "move", says: "move" },
};
/** The photo that shows with a phone, for the ones we have a photo of. */
const photoOf = (item: string) => (/^iphone 15 pro( max)?$/i.test(item.trim()) ? "/business/iphone-15-pro.webp" : null);

const Icon = ({ of }: { of: Screen }) => <svg viewBox="0 0 24 24" fill="currentColor" fillRule="evenodd" aria-hidden><path d={ICONS[of]} /></svg>;
const Diamond = () => <svg className="biz-dia" viewBox="0 0 20 20" aria-hidden><path d="M10 1L19 10L10 19L1 10Z" /></svg>;

function Row({ on, badge, live, warn, name, side, onClick }: { on?: boolean; badge?: string; live?: boolean; warn?: boolean; name: string; side?: ReactNode; onClick: () => void }) {
  return (
    <button type="button" className="biz-row" aria-current={on || undefined} onClick={onClick}>
      {badge && <b className="biz-badge" data-live={live || undefined}>{badge}</b>}
      {warn && <Diamond />}
      <span>{name}</span>
      {side && <em>{side}</em>}
    </button>
  );
}

/** One thing to remember. A private one comes from the server only when he asks for it. */
function FactRow({ fact, edit, say }: { fact: Fact; edit: () => void; say: Say }) {
  const convex = useConvex();
  const [seen, setSeen] = useState<string | null>(null);
  const secret = "kept" in fact, has = secret ? fact.kept : !!(fact as { value?: string }).value;
  const value = secret ? seen : (fact as { value?: string }).value;
  const read = async () => (secret ? (await convex.query(api.biz.getFact, { id: fact._id })) ?? "" : value ?? "");
  const copy = () => {
    // Handed over as a promise: Safari only allows a copy that starts with the press itself.
    navigator.clipboard.write([new ClipboardItem({ "text/plain": read().then((t) => new Blob([t], { type: "text/plain" })) })])
      .then(() => say(`${fact.label} copied`), () => say("That didn't copy. Try again."));
  };
  return (
    <div className="biz-fact">
      <div><small>{fact.label}</small>{has ? <strong>{value ?? <span aria-label="Hidden">•• •••••••</span>}</strong> : <strong data-none>Not written down</strong>}</div>
      {has && secret && <button type="button" onClick={() => (seen === null ? read().then(setSeen, () => say("That didn't load. Try again.")) : setSeen(null))}>{seen === null ? "Show" : "Hide"}</button>}
      {has && <button type="button" onClick={copy}>Copy</button>}
      {!has && <button type="button" onClick={edit}>Add</button>}
    </div>
  );
}

function BrandCard({ biz, facts, edit, say, change }: { biz: Business; facts: Fact[]; edit: (f: Fact) => void; say: Say; change: () => void }) {
  return (
    <section className="biz-card biz-brand">
      <button type="button" className="biz-art" onClick={change} aria-label="Change the logo">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {biz.logoUrl ? <img src={biz.logoUrl} alt="" /> : <span>Add your logo</span>}
      </button>
      <h3>{biz.name}</h3>
      {facts.map((f) => <FactRow key={f._id} fact={f} say={say} edit={() => edit(f)} />)}
      {!facts.length && <p>Nothing written down yet.</p>}
    </section>
  );
}

/** The paper itself. A photo shows; anything else opens in its own tab. */
function Sheet({ paper, edit }: { paper: Paper; edit: () => void }) {
  const [broken, setBroken] = useState(false);
  const photo = paper.url && paper.mimeType?.startsWith("image/") && !broken;
  return (
    <section className="biz-sheet" data-photo={photo || undefined}>
      <a className="biz-page" href={paper.url ?? undefined} target="_blank" rel="noopener noreferrer" aria-label={paper.url ? `Open ${paper.title}` : undefined}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {photo ? <img src={paper.url} alt={paper.title} onError={() => setBroken(true)} /> : <><FileText /><b>{paper.title}</b><span>{paper.url ? "Open it" : "No file here yet"}</span></>}
      </a>
      {paper.note && <p data-tone={paper.state === "have" ? undefined : "wait"}>{paper.note}</p>}
      <div className="biz-acts">
        {paper.url && <a href={paper.url} target="_blank" rel="noopener noreferrer"><ExternalLink /> Open</a>}
        <button type="button" onClick={edit}><Pencil /> {paper.url ? "Change" : "Add the file"}</button>
      </div>
    </section>
  );
}

export default function BusinessSection({ all, today, open, say, leave, generateUploadUrl }: Props) {
  const laptop = useIsLaptop() === true;
  const { businesses, people, papers, facts, moves, phones } = all ?? EMPTY;
  const [at, setAt] = useState<Id<"businesses"> | null>(null);
  const [screens, setScreens] = useState<Record<string, Screen>>({});
  /** What is picked on each screen of each business. */
  const [picks, setPicks] = useState<Record<string, string>>({});
  const [grade, setGrade] = useState<Grade>("good");
  const [world, setWorld] = useState(false);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const saveMove = useMutation(api.biz.saveMove);

  const root = useRef<HTMLDivElement>(null), card = useRef<HTMLElement>(null), menu = useRef<HTMLElement>(null), map = useRef<MapHandle>(null);
  const [aim, setAim] = useState<Aim | null>(null);
  const [spot, setSpot] = useState<{ left: number; top: number } | null>(null);

  const biz = businesses.find((b) => b._id === at) ?? businesses[0];
  const flip = biz?.kind === "flip";
  const screen: Screen = (biz && screens[biz._id]) || "map";
  const mine = <T extends { biz: string }>(list: T[]) => list.filter((r) => r.biz === biz?._id);
  const folk = mine(people), sheets = mine(papers), known = mine(facts), todo = mine(moves), stock = mine(phones);
  const home = biz ? homeOf(biz) : null;

  const pickKey = (s: Screen) => `${biz?._id} ${s}`;
  const pick = (id: string, s: Screen = screen) => setPicks((p) => ({ ...p, [pickKey(s)]: id }));
  const go = (s: Screen) => biz && setScreens((all) => ({ ...all, [biz._id]: s }));
  const turn = (to: Business) => { setAt(to._id); setWorld(false); };
  const chosen = <T extends { _id: string }>(list: T[], s: Screen): T | undefined => list.find((r) => r._id === picks[pickKey(s)]) ?? list[0];

  // ── The lists ──
  const placed = folk.filter((p) => (flip ? spotOf(p) : spotOf(p) || p.pays));
  const rest = folk.filter((p) => !placed.includes(p));
  const person = chosen([...placed, ...rest], "map");
  const models = folk.flatMap((p) => p.prices ?? []).map((p) => p.item).filter((m, i, list) => list.findIndex((o) => sameItem(o, m)) === i);
  // A phone picked on the map is the one in Prices too.
  const model = models.find((m) => m === picks[pickKey("prices")]) ?? models.find((m) => priceOf(person?.prices, m)?.[grade] !== undefined) ?? models[0];
  const has = sheets.filter((p) => p.state !== "need"), needs = sheets.filter((p) => p.state === "need");
  const paper = chosen([...has, ...needs], "papers");
  const doing = todo.filter((m) => !m.doneAt), done = todo.filter((m) => m.doneAt).sort((a, b) => b.doneAt! - a.doneAt!);
  const move = chosen([...doing, ...done], "moves");
  const onHand = stock.filter((p) => !p.soldOn), sold = stock.filter((p) => p.soldOn).sort((a, b) => b.soldOn!.localeCompare(a.soldOn!));
  const phone = chosen([...onHand, ...sold], "phones");
  const sums = phoneSums(stock);

  const list: string[] = screen === "map" ? [...placed, ...rest].map((p) => p._id) : screen === "prices" ? models : screen === "papers" ? [...has, ...needs].map((p) => p._id)
    : screen === "moves" ? [...doing, ...done].map((m) => m._id) : screen === "phones" ? [...onHand, ...sold].map((p) => p._id) : [];
  const current = screen === "map" ? person?._id : screen === "prices" ? model : screen === "papers" ? paper?._id : screen === "moves" ? move?._id : screen === "phones" ? phone?._id : undefined;

  // ── The map ──
  const to = person ? spotOf(person) : null;
  const abroad = (to && !inCountry(to)) || (home && !inCountry(home));
  const sheet = world || abroad ? "world" : "us";
  const pins: Pin[] = placed.flatMap((p) => { const s = spotOf(p); return s ? [{ id: p._id, code: p.code, name: p.name, at: s, live: !!p.pays || !!p.prices?.length }] : []; });
  const far = to && home ? sayFar(milesApart(home, to)) : null;
  // Buyers are looked at together, to see who is near. A client is looked at alone.
  const focus = flip || sheet === "world" || !to ? [...(home ? [home] : []), ...pins.map((p) => p.at)] : [...(home ? [home] : []), to];
  const allSpots = useMemo(() => people.flatMap((p) => spotOf(p) ?? []), [people]);
  const behind = screen !== "map";

  const edge = (sel: string, side: keyof DOMRect, or: number) => (root.current?.querySelector(sel)?.getBoundingClientRect()[side] as number | undefined) ?? or;
  const off = () => { const r = root.current?.querySelector(".biz-map")?.getBoundingClientRect(); return [r?.left ?? 0, r?.top ?? 0]; };
  /** The part of the map that nothing lies on. */
  const free = (width: number, height: number): Box => {
    if (!laptop) return { left: flip || sheet === "world" ? 44 : 92, top: 60, right: width - 44, bottom: height - 84 };
    const [x, y] = off(), left = edge(".biz-menu", "right", x) - x, wide = width - left;
    const top = edge(".biz-top", "bottom", y) - y, low = edge(".biz-hints", "top", y + height - 80) - y - edge(".biz-pin", "width", 40), two = !flip && sheet === "us" && !!to;
    return two
      ? { left: left + wide * 0.2, top: top + (height - top) * 0.2, right: width - wide * 0.32, bottom: low }
      : { left: left + wide * 0.06, top: top + (height - top) * 0.2, right: width - wide * 0.07, bottom: low };
  };
  const onAim = useCallback((a: Aim) => setAim(a), []);

  // The card finds itself a place where it hides the least.
  const cardKey = `${person?._id} ${flip} ${sheet} ${laptop} ${JSON.stringify([person?.prices?.length, person?.lines, person?.about])}`;
  useLayoutEffect(() => {
    const el = card.current;
    if (!laptop || !aim || !el || behind) return;
    const [x, y] = off(), size = edge(".biz-pin", "width", 40);
    const box = { left: edge(".biz-menu", "right", x) - x + 20, top: edge(".biz-top", "bottom", y) - y + 20, right: aim.width - 28, bottom: edge(".biz-hints", "top", y + aim.height) - y - 14 };
    const around = ([px, py]: readonly [number, number], r: number): Box => ({ left: px - r, top: py - r, right: px + r, bottom: py + r });
    const beside = besideHome(pins, home);
    const busy = pins.map((p) => ({ box: around(aim.put(p.at).map((n, i) => n + (beside.get(p.id)?.[i] ?? 0) * size) as [number, number], size * 0.75), costs: p.id === person?._id ? 40 : 10 }));
    if (home) busy.push({ box: around(aim.put(home), size * 0.9), costs: 20 });
    if (home && to && !beside.has(person!._id)) { const [a, b] = [aim.put(home), aim.put(to)], c = bend(a, b); for (let i = 1; i < 24; i++) busy.push({ box: around(along(a, c, b, i / 24), 8), costs: 2 }); }
    const mini = root.current?.querySelector(".biz-mini")?.getBoundingClientRect();
    if (mini) busy.push({ box: { left: mini.left - x - 12, top: mini.top - y - 12, right: mini.right - x, bottom: mini.bottom - y + 12 }, costs: 30 });
    const [left, top] = cardSpot({ width: el.offsetWidth, height: el.offsetHeight }, box, flip ? [box.left + (box.right - box.left) * 0.26, box.top] : [box.right - el.offsetWidth, box.top + (box.bottom - box.top) * 0.4], busy);
    setSpot({ left, top });
    // Only when it is somebody else, or the map has a new aim: never while he moves the map himself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aim, cardKey, behind]);

  useLayoutEffect(() => map.current?.tidy(), [spot]);

  // ── Keys ──
  const step = (by: number) => { if (businesses.length > 1) turn(businesses[(businesses.findIndex((b) => b._id === biz._id) + by + businesses.length) % businesses.length]); };
  const along2 = (by: number) => { const i = list.indexOf(current ?? ""); if (list.length) pick(list[(i + by + list.length) % list.length]); };
  const add = () => setDialog({ is: biz ? ADDS[screen].is : "business" } as Dialog);
  const second: Screen = flip ? "prices" : "papers";
  const back = () => (behind ? go("map") : world ? setWorld(false) : leave());
  const openIt = () => {
    if (screen === "map" && person) setDialog({ is: "person", row: person });
    if (screen === "papers" && paper) { if (paper.url) window.open(paper.url, "_blank", "noopener"); else setDialog({ is: "paper", row: paper }); }
    if (screen === "moves" && move) setDialog({ is: "move", row: move });
    if (screen === "phones" && phone) setDialog({ is: "phone", row: phone });
  };
  useShortcuts({
    q: () => step(-1), e: () => step(1), n: add, Escape: back,
    ...(biz && { p: () => go(behind && screen === second ? "map" : second), ArrowDown: () => along2(1), ArrowUp: () => along2(-1) }),
    ...(biz && !behind && { m: () => setWorld((w) => !w), "+": () => map.current?.zoom(1.5), "=": () => map.current?.zoom(1.5), "-": () => map.current?.zoom(1 / 1.5), "0": () => map.current?.reset() }),
  }, open && laptop, root, true);

  if (!all) return <div className="biz" ref={root} />;

  const heading = (name: string, plus?: string) => <h2>{name}{plus && <button type="button" onClick={add} aria-label={`Add a ${plus}`} title={`Add a ${plus}`}><Plus /></button>}</h2>;
  /** On a phone the map is above the list, so picking somebody goes back up to it. */
  const choose = (id: string) => { pick(id); if (!laptop) root.current?.querySelector(".biz-body")?.scrollTo({ top: 0, behavior: "smooth" }); };
  const personRow = (p: Person, side: ReactNode) => <Row key={p._id} on={p === person} badge={p.code} live={!!p.pays || !!p.prices?.length} name={p.name} side={side} onClick={() => choose(p._id)} />;
  const setDone = (m: All["moves"][number], isDone: boolean) => {
    void saveMove({ id: m._id, biz: m.biz, done: isDone }).then(() => say(isDone ? "move done" : "move is back", () => void saveMove({ id: m._id, biz: m.biz, done: !isDone })), () => say("that didn't save. Try again."));
  };

  // ── What it says for the phone picked at this buyer ──
  const offer = person?.prices && model ? priceOf(person.prices, model) : undefined;
  const most = payUpTo(offer, grade), pays = offer?.[grade];
  const others = (p: Person) => folk.filter((o) => o !== p).map((o) => o.prices);
  const level = (p: Person, item: string) => { const s = standing(p.prices, others(p), item); return s && <span className="biz-level" data-tone={TONE[s.level]}>{s.level}</span>; };

  const menus: Record<Screen, () => ReactNode> = {
    map: () => (
      <>
        {heading(flip ? "Buyers" : "Clients", flip ? "buyer" : "client")}
        {placed.map((p) => { const s = spotOf(p); return personRow(p, flip ? (s && home ? sayFar(milesApart(home, s)) : s?.place) : p.place ?? p.hint); })}
        {rest.length > 0 && <h3>{flip ? "Online only" : "Not on the map yet"}</h3>}
        {rest.map((p) => personRow(p, p.hint ?? (flip ? undefined : "Add a place")))}
        {!folk.length && <p className="biz-none">{flip ? "Add the first company that buys phones." : "Add the first person you work for."}</p>}
        {!flip && doing[0] && (
          <>
            <h3>Next move</h3>
            <button type="button" className="biz-next" onClick={() => { pick(doing[0]._id, "moves"); go("moves"); }}><b>{doing[0].title}</b>{doing[0].note && <span>{doing[0].note}</span>}</button>
          </>
        )}
      </>
    ),
    prices: () => (
      <>
        {heading("Prices", "buyer")}
        {models.map((m) => { const best = Math.max(...folk.map((p) => priceOf(p.prices, m)?.[grade] ?? -1)); return <Row key={m} on={m === model} name={m} side={best >= 0 ? `Up to ${dollars(best)}` : undefined} onClick={() => choose(m)} />; })}
        {!models.length && <p className="biz-none">No price lists yet. Open a buyer and type in what they pay.</p>}
      </>
    ),
    phones: () => (
      <>
        {heading("Your phones", "phone")}
        {onHand.map((p) => <Row key={p._id} on={p === phone} name={p.model} side={p.paid === undefined ? "Price not written" : <Amount>{dollars(p.paid)}</Amount>} onClick={() => choose(p._id)} />)}
        {!onHand.length && <p className="biz-none">No phones on hand.</p>}
        {sold.length > 0 && <h3>Sold</h3>}
        {sold.map((p) => <Row key={p._id} on={p === phone} name={p.model} side={shortDay(p.soldOn!)} onClick={() => choose(p._id)} />)}
      </>
    ),
    money: () => (
      <>
        {heading("Money")}
        <dl className="biz-sums">
          <div><dt>Made so far</dt><dd data-tone={sums.made < 0 ? "low" : "good"}><Amount>{dollars(sums.made)}</Amount></dd></div>
          <div><dt>Tied up in phones</dt><dd><Amount>{dollars(sums.tiedUp)}</Amount></dd></div>
          <div><dt>Phones sold</dt><dd>{sums.sold}</dd></div>
        </dl>
        <MoneyEye of="your phone money" />
        {sums.unknown > 0 && <p className="biz-none">{sums.unknown === 1 ? "One phone is" : `${sums.unknown} phones are`} missing a price, so {sums.unknown === 1 ? "it isn't" : "they aren't"} counted.</p>}
      </>
    ),
    papers: () => (
      <>
        {heading("Papers", "paper")}
        {has.map((p) => <Row key={p._id} on={p === paper} warn={p.state === "fix"} name={p.title} side={p.hint} onClick={() => choose(p._id)} />)}
        {needs.length > 0 && <h3>Still need</h3>}
        {needs.map((p) => <Row key={p._id} on={p === paper} warn={!!p.note} name={p.title} side={p.hint ?? "Add"} onClick={() => choose(p._id)} />)}
        {!sheets.length && <p className="biz-none">Add the papers you don&apos;t want to lose.</p>}
      </>
    ),
    facts: () => (
      <>
        {heading("Facts", "fact")}
        {known.map((f) => <Row key={f._id} name={f.label} side="Change" onClick={() => setDialog({ is: "fact", row: f })} />)}
        {!known.length && <p className="biz-none">Names, numbers and dates that forms ask for.</p>}
      </>
    ),
    moves: () => (
      <>
        {heading("Next moves", "move")}
        {doing.map((m) => <Row key={m._id} on={m === move} name={m.title} onClick={() => choose(m._id)} />)}
        {!doing.length && <p className="biz-none">Nothing waiting on you.</p>}
        {done.length > 0 && <h3>Done</h3>}
        {done.map((m) => <Row key={m._id} on={m === move} name={m.title} side={new Date(m.doneAt!).toLocaleDateString("en-US", { month: "short", day: "numeric" })} onClick={() => choose(m._id)} />)}
      </>
    ),
  };

  const best = phone && !phone.soldOn ? bestBuyer(folk, phone) : null;
  const panels: Partial<Record<Screen, () => ReactNode>> = {
    prices: () => model && (
      <section className="biz-panel">
        <header><h3>{model}</h3><span>What each buyer pays</span></header>
        <table>
          <thead><tr><th scope="col">Buyer</th>{GRADES.map((g) => <th scope="col" key={g} data-on={g === grade || undefined}><button type="button" onClick={() => setGrade(g)} aria-pressed={g === grade}>{gradeName(g)}</button></th>)}<th scope="col"><span className="sr-only">High or low</span></th></tr></thead>
          <tbody>
            {folk.filter((p) => priceOf(p.prices, model)).sort((a, b) => (priceOf(b.prices, model)![grade] ?? -1) - (priceOf(a.prices, model)![grade] ?? -1)).map((p) => (
              <tr key={p._id}><th scope="row"><button type="button" onClick={() => { pick(p._id, "map"); go("map"); }}>{p.name}</button></th>{GRADES.map((g) => <td key={g} data-on={g === grade || undefined}>{priceOf(p.prices, model)![g] === undefined ? <i aria-label="No price">–</i> : dollars(priceOf(p.prices, model)![g]!)}</td>)}<td>{level(p, model)}</td></tr>
            ))}
          </tbody>
        </table>
        <p>High means close to the best price on your lists. Buyers who only give quotes aren&apos;t in here.</p>
      </section>
    ),
    phones: () => (phone ? (
      <section className="biz-panel" data-small>
        <header><h3>{phone.model}</h3><span>{[isGrade(phone.grade) && gradeName(phone.grade), phone.storage, phone.boughtOn && `bought ${shortDay(phone.boughtOn)}`].filter(Boolean).join(", ")}</span></header>
        <div className="biz-line"><span>You paid</span><b>{phone.paid === undefined ? "Not written down" : <Amount>{dollars(phone.paid)}</Amount>}</b></div>
        {phone.soldOn ? (
          <>
            <div className="biz-line"><span>Sold{phone.soldTo && ` to ${phone.soldTo}`}</span><b data-tone="good">{phone.soldFor === undefined ? "Price not written" : <Amount>{dollars(phone.soldFor)}</Amount>}</b></div>
            {phone.paid !== undefined && phone.soldFor !== undefined && <div className="biz-line"><span>You made</span><b data-tone={phone.soldFor < phone.paid ? "low" : "good"}><Amount>{dollars(phone.soldFor - phone.paid)}</Amount></b></div>}
          </>
        ) : best ? (
          <>
            <div className="biz-line"><span>{best.buyer.name} pays most</span><b data-tone="good">{dollars(best.price)}</b></div>
            {phone.paid !== undefined && <div className="biz-line"><span>You&apos;d make</span><b data-tone={best.price < phone.paid ? "low" : "good"}><Amount>{dollars(best.price - phone.paid)}</Amount></b></div>}
          </>
        ) : <p>None of your price lists has this phone in this condition.</p>}
        {phone.notes && <p>{phone.notes}</p>}
        <div className="biz-acts">
          {!phone.soldOn && <button type="button" data-main onClick={() => setDialog({ is: "phone", row: phone, selling: true })}><Check /> Mark it sold</button>}
          {best && <button type="button" onClick={() => { pick(best.buyer._id, "map"); go("map"); }}>See the buyer</button>}
          <button type="button" onClick={() => setDialog({ is: "phone", row: phone })}><Pencil /> Change</button>
          <MoneyEye of="your phone money" />
        </div>
      </section>
    ) : (
      <section className="biz-panel" data-small><header><h3>No phones yet</h3></header><p>When you buy one, put it here with what you paid. It will tell you who pays the most for it.</p><div className="biz-acts"><button type="button" data-main onClick={add}><Plus /> Add a phone</button></div></section>
    )),
    money: () => (
      <section className="biz-panel">
        <header><h3>Sales</h3></header>
        {sold.length ? (
          <table data-sales>
            <thead><tr><th scope="col">Phone</th><th scope="col">Paid</th><th scope="col">Sold for</th><th scope="col">Made</th></tr></thead>
            <tbody>{sold.map((p) => (
              <tr key={p._id}><th scope="row"><button type="button" onClick={() => { pick(p._id, "phones"); go("phones"); }}>{p.model}<small>{shortDay(p.soldOn!)}</small></button></th>
                {[p.paid, p.soldFor, p.paid !== undefined && p.soldFor !== undefined ? p.soldFor - p.paid : undefined].map((n, i) => <td key={i} data-on={i === 2 || undefined}>{n === undefined ? <i aria-label="Not written down">–</i> : <Amount>{dollars(n)}</Amount>}</td>)}</tr>
            ))}</tbody>
          </table>
        ) : <p>Your first sale will show here, with what you made on it.</p>}
      </section>
    ),
    papers: () => <>{paper && <Sheet key={`${paper._id} ${paper.url} ${paper.updatedAt}`} paper={paper} edit={() => setDialog({ is: "paper", row: paper })} />}<BrandCard biz={biz} facts={known} say={say} edit={(row) => setDialog({ is: "fact", row })} change={() => setDialog({ is: "business", row: biz })} /></>,
    facts: () => <BrandCard biz={biz} facts={known} say={say} edit={(row) => setDialog({ is: "fact", row })} change={() => setDialog({ is: "business", row: biz })} />,
    moves: () => move && (
      <section className="biz-panel" data-small key={move._id}>
        <header><h3>{move.title}</h3></header>
        {move.note && <p className="biz-note">{move.note}</p>}
        <div className="biz-acts">
          <button type="button" data-main onClick={() => setDone(move, !move.doneAt)}>{move.doneAt ? "Not done after all" : <><Check /> Mark it done</>}</button>
          <button type="button" onClick={() => setDialog({ is: "move", row: move })}><Pencil /> Change</button>
        </div>
      </section>
    ),
  };

  const cardStyle: CSSProperties | undefined = laptop ? (spot ? { left: spot.left, top: spot.top } : { visibility: "hidden" }) : undefined;
  const rock = screen === "papers" || screen === "facts" || screen === "moves";
  const hint = (says: string, key: string, run: () => void, off?: string) => <button type="button" onClick={run} aria-label={off}>{says}<kbd>{key}</kbd></button>;

  return (
    <div className="biz" ref={root} data-screen={screen} data-kind={biz?.kind}>
      <header className="biz-top">
        <button type="button" className="biz-back" onClick={leave} aria-label="Back to home"><ChevronLeft /></button>
        <h1>Business</h1>
        <nav aria-label="Businesses">
          {businesses.length > 1 && <kbd aria-hidden>Q</kbd>}
          {businesses.map((b) => (
            <span key={b._id} data-on={b === biz || undefined}>
              <button type="button" aria-current={b === biz || undefined} onClick={() => turn(b)}>{b.name}</button>
              {b === biz && <button type="button" className="biz-pen" onClick={() => setDialog({ is: "business", row: b })} aria-label={`Change ${b.name}`}><Pencil /></button>}
            </span>
          ))}
          <button type="button" className="biz-plus" onClick={() => setDialog({ is: "business" })} aria-label="Add a business"><Plus /></button>
          {businesses.length > 1 && <kbd aria-hidden>E</kbd>}
        </nav>
        {flip && <button type="button" className="biz-count" onClick={() => go("phones")}>{sums.onHand} phone{sums.onHand === 1 ? "" : "s"} on hand</button>}
      </header>

      {!biz ? (
        <div className="biz-start"><h2>Your businesses</h2><p>The people, the papers and the money for each one, in one place.</p><button type="button" onClick={add}><Plus /> Add a business</button></div>
      ) : (
        <>
          <nav className="biz-rail" aria-label={biz.name}>
            {SCREENS[biz.kind].map((s) => <button type="button" key={s.id} aria-current={s.id === screen || undefined} onClick={() => go(s.id)} aria-label={s.name} title={s.name}><Icon of={s.id} /></button>)}
          </nav>
          <div className="biz-body">
            <div className="biz-stage" data-rock={rock || undefined}>
              {(laptop || !behind) && !rock && <BizMap sheet={sheet} home={home} pins={pins} picked={to && !behind ? person!._id : null} caption={flip ? far ?? undefined : to?.place === home?.place ? undefined : to?.place.split(",")[0]} focus={focus} free={free} quiet={behind} onPick={(id) => pick(id)} onAim={onAim} handle={map} />}
              {!behind && laptop && <MiniMap world={sheet === "world"} pins={allSpots} toggle={() => setWorld((w) => !w)} />}
              {!behind && !laptop && (
                <div className="biz-zoom">
                  <button type="button" onClick={() => map.current?.zoom(1.6)} aria-label="Closer"><Plus /></button>
                  <button type="button" onClick={() => map.current?.zoom(1 / 1.6)} aria-label="Further away"><Minus /></button>
                  <button type="button" onClick={() => setWorld((w) => !w)} aria-pressed={sheet === "world"}>{sheet === "world" ? "Country" : "World"}</button>
                </div>
              )}
            </div>

            {!behind && person && (
              <article className="biz-card biz-who" ref={card} style={cardStyle} key={person._id}>
                <header>
                  <b className="biz-badge" data-live>{person.code}</b><h3>{person.name}</h3>
                  {person.link && <a href={person.link} target="_blank" rel="noopener noreferrer" aria-label={`Open ${person.name}'s website`} title="Open the website"><ExternalLink /></a>}
                  <button type="button" onClick={() => setDialog({ is: "person", row: person })} aria-label={`Change ${person.name}`} title="Change"><Pencil /></button>
                </header>
                {person.what && <p className="biz-what" data-live={person.pays || person.prices?.length ? true : undefined}>{(person.pays || !!person.prices?.length) && <i aria-hidden>$</i>}{person.what}</p>}
                {person.about && <p>{person.about}</p>}
                {person.lines?.map((l) => <div className="biz-line" key={l.label}><span>{l.label}</span><b data-tone={l.tone}>{l.value}</b></div>)}
                {!!person.prices?.length && (
                  <>
                    <div className="biz-prices">
                      {person.prices.map((p) => (
                        <button type="button" key={p.item} aria-pressed={p.item === model} onClick={() => pick(models.find((m) => sameItem(m, p.item))!, "prices")}>
                          <span>{p.item}</span><b>{p[grade] === undefined ? "–" : dollars(p[grade]!)}</b>{level(person, p.item) ?? <span className="biz-level" />}
                        </button>
                      ))}
                    </div>
                    <p className="biz-small">{[`${gradeName(grade)} condition`, person.priceNote?.toLowerCase(), person.pricedOn && `checked ${shortDay(person.pricedOn)}`].filter(Boolean).join(", ")}. High means close to the best price on your lists.</p>
                  </>
                )}
                {flip && !person.prices?.length && <p className="biz-small">No price list yet. They give a price for each phone.</p>}
              </article>
            )}

            {!behind && flip && offer && pays !== undefined && (
              <aside className="biz-deal" aria-label="What to pay">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {photoOf(offer.item) && <img src={photoOf(offer.item)!} alt="" />}
                <div>
                  <h3>{offer.item}, <label>{gradeName(grade)}<ChevronDown aria-hidden /><select aria-label="Condition" value={grade} onChange={(e) => setGrade(e.target.value as Grade)}>{GRADES.map((g) => <option key={g} value={g}>{gradeName(g)}</option>)}</select></label></h3>
                  {most === null || most >= pays ? <p>Their list has no lower price to fall back on, so there&apos;s no safe amount to pay.</p> : (
                    <dl><div><dt>Pay up to</dt><dd>{dollars(most)}</dd></div><div><dt>You make</dt><dd>{dollars(pays - most)}</dd></div></dl>
                  )}
                </div>
              </aside>
            )}

            <aside className="biz-menu" ref={menu}>{menus[screen]()}</aside>
            {behind && <main className="biz-main">{panels[screen]?.()}</main>}
          </div>
          <div className="biz-hints">
            {screen !== "money" && hint(`Add ${screen === "map" && flip ? "buyer" : ADDS[screen].says}`, "N", add)}
            {behind ? hint("Map", "esc", () => go("map")) : hint(flip ? "All prices" : "Papers", "P", () => go(second))}
            {!behind && <span>Zoom<button type="button" onClick={() => map.current?.zoom(1.5)} aria-label="Closer"><kbd>+</kbd></button><button type="button" onClick={() => map.current?.zoom(1 / 1.5)} aria-label="Further away"><kbd>−</kbd></button></span>}
            {!behind && hint(world ? "Country" : "Home", "esc", back)}
          </div>
        </>
      )}

      {dialog?.is === "business" && <BusinessForm business={dialog.row} added={(id) => { setAt(id); setWorld(false); }} generateUploadUrl={generateUploadUrl} say={say} close={() => setDialog(null)} />}
      {biz && dialog?.is === "person" && <PersonForm biz={biz} person={dialog.row} today={today} added={(id) => { pick(id, "map"); if (screen === "prices") go("map"); }} say={say} close={() => setDialog(null)} />}
      {biz && dialog?.is === "paper" && <PaperForm biz={biz} paper={dialog.row} generateUploadUrl={generateUploadUrl} say={say} close={() => setDialog(null)} />}
      {biz && dialog?.is === "fact" && <FactForm biz={biz} fact={dialog.row} say={say} close={() => setDialog(null)} />}
      {biz && dialog?.is === "move" && <MoveForm biz={biz} move={dialog.row} say={say} close={() => setDialog(null)} />}
      {biz && dialog?.is === "phone" && <PhoneForm biz={biz} phone={dialog.row} selling={dialog.selling} models={models} buyers={folk.map((p) => p.name)} today={today} added={(id) => { pick(id, "phones"); go("phones"); }} say={say} close={() => setDialog(null)} />}
    </div>
  );
}
