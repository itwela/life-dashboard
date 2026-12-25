import { memo, type CSSProperties, type ReactNode } from "react";
import { jacketOf, type Look } from "./jackets";
import { titleOf } from "./logic";

const range = (n: number) => Array.from({ length: n }, (_, i) => i);

/** What is printed on the lower half of each jacket, on a 200 by 300 box. */
const ART: Record<Look, ReactNode> = {
  sun: <><circle cx="100" cy="266" r="84" />{[[226, 4], [241, 6], [258, 8], [277, 10]].map(([y, h]) => <rect key={y} x="0" y={y} width="200" height={h} fill="var(--base)" />)}</>,
  steps: range(5).map((i) => <rect key={i} x={14 + i * 35} y={274 - i * 25} width="30" height={40 + i * 25} />),
  rings: <g fill="none" stroke="var(--accent)" strokeWidth="11">{range(6).map((i) => <circle key={i} cx="200" cy="300" r={18 + i * 23} />)}</g>,
  stripes: range(4).map((i) => <path key={i} d={`M-10 ${302 - i * 27}L210 ${222 - i * 27}V${236 - i * 27}L-10 ${316 - i * 27}Z`} />),
  arrow: <path d="M22 286 118 190H70V166H160V256H136V208L40 304Z" />,
  dots: range(6).flatMap((y) => range(10).map((x) => <circle key={`${x}-${y}`} cx={10 + x * 20} cy={186 + y * 20} r={2 + y * 1.5} />)),
  peaks: <><path d="M-10 310 66 186 118 268 146 226 210 310Z" /><path fill="var(--text)" d="M66 186 87 219 75 214 66 224 56 214 46 219Z" /></>,
  waves: range(3).map((i) => <path key={i} opacity={0.4 + i * 0.3} d={`M0 ${206 + i * 32}C34 ${184 + i * 32} 66 ${184 + i * 32} 100 ${206 + i * 32}S166 ${228 + i * 32} 200 ${206 + i * 32}V310H0Z`} />),
};

/** Shows a cover once it is here. One much wider than a book is shown whole, on the colour of its left edge. */
function arrived(img: HTMLImageElement) {
  const wide = img.naturalWidth / img.naturalHeight > 0.77;
  if (wide) img.parentElement!.style.setProperty("--wide", `url("${img.src}")`);
  img.dataset.in = wide ? "whole" : "";
}

/** A book's front: the real cover when there is one, and always our own jacket under it. */
export default memo(function Jacket({ title, author, cover }: { title: string; author: string; cover: string }) {
  const { look, ink, size } = jacketOf({ title, author });
  return (
    <span className="jk" style={{ "--base": ink.base, "--text": ink.text, "--accent": ink.accent } as CSSProperties}>
      <svg viewBox="0 0 200 300" preserveAspectRatio="xMidYMax slice" fill="var(--accent)" aria-hidden>{ART[look]}</svg>
      <b style={{ fontSize: `${size}cqi` }}>{titleOf(title).main}</b>
      <i>{author}</i>
      {cover && <u aria-hidden />}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {cover && <img key={cover} src={cover} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onLoad={(e) => arrived(e.currentTarget)} />}
    </span>
  );
});
