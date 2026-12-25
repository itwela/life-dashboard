"use client";

import { useRef, type CSSProperties, type PointerEvent, type Ref } from "react";
import Jacket from "./Jacket";
import { jacketOf } from "./jackets";
import { titleOf, type Book } from "./logic";

/** How it rests: turned a little, so its spine shows. */
const REST = 24;

/**
 * The picked book, held up to look at. Drag it round, or tap it to turn it over for the notes.
 * `side` counts half turns: even is the front, odd is the back.
 */
export default function HeldBook({ ref, book, cover, side, onSide }: { ref: Ref<HTMLDivElement>; book: Book; cover: string; side: number; onSide: (side: number) => void }) {
  const drag = useRef<number | null>(null);
  const { ink } = jacketOf(book);

  const turnAt = (e: PointerEvent) => REST + side * 180 + (e.clientX - drag.current!) * 0.6;
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (drag.current !== null) e.currentTarget.style.setProperty("--turn", `${turnAt(e)}deg`);
  };
  const drop = (e: PointerEvent<HTMLDivElement>) => {
    if (drag.current === null) return;
    const tapped = e.type === "pointerup" && Math.abs(e.clientX - drag.current) < 4;
    const next = tapped ? side + 1 : Math.round((turnAt(e) - REST) / 180);
    drag.current = null;
    delete e.currentTarget.dataset.held;
    e.currentTarget.style.setProperty("--turn", `${REST + next * 180}deg`);
    onSide(next);
  };

  return (
    <div
      ref={ref} className="hb" data-real={cover ? "" : undefined} style={{ "--cover": cover ? `url("${cover}")` : undefined, "--turn": `${REST + side * 180}deg`, "--base": ink.base, "--text": ink.text } as CSSProperties}
      onPointerDown={(e) => { drag.current = e.clientX; e.currentTarget.setPointerCapture(e.pointerId); e.currentTarget.dataset.held = ""; }}
      onPointerMove={move} onPointerUp={drop} onPointerCancel={drop}
    >
      <div className="hb-book">
        <div className="hb-front" aria-hidden><Jacket title={book.title} author={book.author} cover={cover} /></div>
        <div className="hb-spine" aria-hidden><b>{titleOf(book.title).main}</b><i>{book.author}</i></div>
        <div className="hb-pages" /><div className="hb-top" />
        <div className="hb-back" aria-hidden={side % 2 === 0}><p>{book.notes || "No notes yet. Press Edit to write some."}</p><span /></div>
      </div>
    </div>
  );
}
