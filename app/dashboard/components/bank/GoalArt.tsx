import { useId, type ReactNode } from "react";
import { goalKind, goalMood, type GoalKind, type Mood } from "./logic";

/**
 * The character on a savings goal: the thing itself, cut from a thick block, with a face
 * that starts out crying and cheers up as the goal fills.
 */

interface Body {
  /** Front outline, centred on 0,0. The block behind it is this same outline, repeated. */
  shape: string;
  /** Where the bottom of the shape touches the ground. */
  foot: number;
  behind?: ReactNode;
  front?: ReactNode;
  eyes: { dx: number; y: number; r: number };
  mouth: { y: number; size: number };
}

const BODIES: Record<GoalKind, Body> = {
  car: {
    shape: "M-41-48C-34-52 34-52 41-48C49-43 56-24 59-13C72-9 78 0 79 12V31C79 38 74 42 67 42H-67C-74 42-79 38-79 31V12C-78 0-72-9-59-13C-56-24-49-43-41-48Z",
    foot: 54,
    behind: <path d="M-66 34h25v14a6 6 0 0 1-6 6h-13a6 6 0 0 1-6-6ZM41 34h25v14a6 6 0 0 1-6 6H47a6 6 0 0 1-6-6Z" className="ga-dark" />,
    front: (
      <>
        <path d="M-35-40C-28-43 28-43 35-40C41-36 46-22 48-13H-48C-46-22-41-36-35-40Z" className="ga-trim" />
        <path d="M-22-41.500-30-13h13l8-28.900Z" fill="#fff" opacity="0.4" />
      </>
    ),
    eyes: { dx: 47, y: 10, r: 17 },
    mouth: { y: 22, size: 1.05 },
  },
  coupe: {
    shape: "M-32-31C-26-34 26-34 32-31C41-27 50-17 56-9C64-12 79-12 88-7C94-4 96 2 96 9V31C96 38 91 42 84 42H-84C-91 42-96 38-96 31V9C-96 2-94-4-88-7C-79-12-64-12-56-9C-50-17-41-27-32-31Z",
    foot: 54,
    behind: (
      <g className="ga-dark">
        <path d="M-84 34h33v14a6 6 0 0 1-6 6h-21a6 6 0 0 1-6-6ZM51 34h33v14a6 6 0 0 1-6 6H57a6 6 0 0 1-6-6Z" />
        <rect x="-88" y="36" width="176" height="11" rx="4" />
        <path d="M-74-25h148a3 3 0 0 1 0 7h-9l-5 12h-8l4-12H-60l4 12h-8l-5-12h-5a3 3 0 0 1 0-7Z" />
      </g>
    ),
    front: (
      <>
        <path d="M-27-25.500C-21-27.800 21-27.800 27-25.500C34-21.500 41-14 45-8.500H-45C-41-14-34-21.500-27-25.500Z" className="ga-trim" />
        <path d="M-13-27.200-22-8.500h13l7-18.700Z" fill="#fff" opacity="0.4" />
        <path d="M-12-4H12L16 2H-16Z" className="ga-dark" />
        <rect x="-45" y="6" width="90" height="12" rx="2" className="ga-dark" />
      </>
    ),
    eyes: { dx: 60, y: 11, r: 15 },
    mouth: { y: 28, size: 0.8 },
  },
  home: {
    shape: "M-7-66Q0-72 7-66L18-57V-67Q18-70 21-70H32Q35-70 35-67V-43L73-12Q79-5 69-4H58V46Q58 54 50 54H-50Q-58 54-58 46V-4H-69Q-79-5-73-12Z",
    foot: 54,
    front: <path d="M-7-66Q0-72 7-66L18-57V-67Q18-70 21-70H32Q35-70 35-67V-43L73-12Q79-5 69-4H-69Q-79-5-73-12Z" className="ga-trim" />,
    eyes: { dx: 24, y: 15, r: 15 },
    mouth: { y: 38, size: 0.95 },
  },
  bill: {
    shape: "M-50-68Q-50-74-44-74H44Q50-74 50-68V50L37.500 60 25 50 12.500 60 0 50-12.500 60-25 50-37.500 60-50 50Z",
    foot: 60,
    front: (
      <g className="ga-trim">
        <rect x="-35" y="-59" width="34" height="7" rx="3.500" />
        <rect x="17" y="-59" width="18" height="7" rx="3.500" />
        <rect x="-35" y="-45" width="24" height="7" rx="3.500" />
        <rect x="17" y="-45" width="18" height="7" rx="3.500" />
      </g>
    ),
    eyes: { dx: 20, y: -7, r: 15 },
    mouth: { y: 25, size: 1.05 },
  },
  coin: {
    shape: "M0-64A62 62 0 1 1 0 60A62 62 0 1 1 0-64Z",
    foot: 60,
    front: <circle cy="-2" r="50" className="ga-ring" />,
    eyes: { dx: 20, y: -9, r: 15 },
    mouth: { y: 23, size: 1.05 },
  },
};

const DEPTH = 19;

function Eye({ side, eyes: { dx, y, r }, mood, clip }: { side: -1 | 1; eyes: Body["eyes"]; mood: Mood; clip: string }) {
  const x = side * dx;
  // Made it: eyes squeezed shut with joy.
  if (mood === 4) return <path d={`M${x - r * 0.75} ${y + r * 0.3}Q${x} ${y - r}  ${x + r * 0.75} ${y + r * 0.3}`} className="ga-line" />;
  const sad = mood <= 1;
  // The lid drops at the outer corner when sad, and sits level when not.
  const lid = [0.4, 0.34, 0.24, 0.12][mood] * r * 2;
  return (
    <>
      <circle cx={x} cy={y} r={r} fill="#fff" />
      <g clipPath={`url(#${clip})`}>
        <circle cx={x - side * r * 0.12} cy={y + r * (sad ? 0.28 : 0.08)} r={r * 0.56} className="ga-ink" />
        <circle cx={x - side * r * 0.12 + r * 0.22} cy={y + r * (sad ? 0.05 : -0.14)} r={r * 0.19} fill="#fff" />
        {/* Tears welling up along the bottom lid. */}
        {mood === 0 && <ellipse cx={x} cy={y + r} rx={r} ry={r * 0.42} className="ga-tear" />}
        <rect x={x - r * 1.8} y={y - r * 2.2} width={r * 3.6} height={r * 1.2 + lid} transform={`rotate(${side * (sad ? 20 : 0)} ${x} ${y})`} className="ga-lid" />
      </g>
      <circle cx={x} cy={y} r={r} className="ga-rim" />
      {sad && <path d={`M${x + side * r * 0.95} ${y - r * 1.12}L${x - side * r * 0.7} ${y - r * 1.62}`} className="ga-line" />}
    </>
  );
}

const TEAR = "M0-9C5-1 7 3 7 7A7 7 0 0 1-7 7C-7 3-5-1 0-9Z";

function Mouth({ mood, y, size }: { mood: Mood; y: number; size: number }) {
  return (
    <g transform={`translate(0 ${y}) scale(${size})`}>
      {mood === 0 && <path d="M-12 6Q0-9 12 6" className="ga-line" />}
      {mood === 1 && <path d="M-12 2q4-6 8 0t8 0 8 0" className="ga-line" />}
      {mood === 2 && <path d="M-10-1Q0 7 10-1" className="ga-line" />}
      {mood === 3 && <path d="M-14-4Q0 13 14-4" className="ga-line" />}
      {mood === 4 && <><path d="M-16-5H16Q15 14 0 14T-16-5Z" className="ga-ink" /><path d="M-9 9Q0 2 9 9Q5 14 0 14T-9 9Z" fill="#f28bc0" /></>}
    </g>
  );
}

export default function GoalArt({ name, pct }: { name: string; pct: number | null }) {
  const id = `ga${useId().replace(/[^a-z0-9]/gi, "")}`;
  const mood = goalMood(pct);
  const { shape, foot, behind, front, eyes, mouth } = BODIES[goalKind(name)];
  return (
    <svg viewBox="0 0 320 180" className="ga" aria-hidden>
      <defs>
        <pattern id={`${id}d`} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(30)"><circle cx="2.500" cy="2.500" r="1.050" className="ga-dot" /></pattern>
        <linearGradient id={`${id}f`} x1="0.1" y1="1" x2="0.75" y2="0.1"><stop offset="0" stopColor="#fff" /><stop offset="0.62" stopColor="#fff" stopOpacity="0" /></linearGradient>
        <mask id={`${id}m`} maskContentUnits="objectBoundingBox"><rect width="1" height="1" fill={`url(#${id}f)`} /></mask>
        <radialGradient id={`${id}s`}><stop offset="0" stopColor="#140a2e" stopOpacity="0.5" /><stop offset="1" stopColor="#140a2e" stopOpacity="0" /></radialGradient>
        <clipPath id={`${id}l`}><circle cx={-eyes.dx} cy={eyes.y} r={eyes.r} /></clipPath>
        <clipPath id={`${id}r`}><circle cx={eyes.dx} cy={eyes.y} r={eyes.r} /></clipPath>
      </defs>
      <g transform={`translate(${160 + DEPTH / 2} ${162 - foot})`}>
        <ellipse cx={-DEPTH / 2} cy={foot + 1} rx="104" ry="11" fill={`url(#${id}s)`} />
        {behind}
        {/* The side of the block: the outline pulled back to the left. */}
        <g className="ga-side">{Array.from({ length: DEPTH }, (_, i) => <path key={i} d={shape} transform={`translate(${i - DEPTH})`} />)}</g>
        <path d={shape} className="ga-front" />
        {front}
        <path d={shape} fill={`url(#${id}d)`} mask={`url(#${id}m)`} />
        <Eye side={-1} eyes={eyes} mood={mood} clip={`${id}l`} />
        <Eye side={1} eyes={eyes} mood={mood} clip={`${id}r`} />
        <Mouth mood={mood} {...mouth} />
        {mood >= 3 && [-1, 1].map((s) => <ellipse key={s} cx={s * (eyes.dx + 3)} cy={eyes.y + eyes.r + 6} rx="8" ry="4.500" fill="#f28bc0" opacity="0.6" />)}
        {mood === 0 && (
          <>
            <path d={TEAR} transform={`translate(${eyes.dx + 4} ${eyes.y + eyes.r + 11})`} className="ga-tear" />
            <path d={TEAR} transform={`translate(${-eyes.dx - 2} ${eyes.y + eyes.r + 20}) scale(0.72)`} className="ga-tear" />
          </>
        )}
        {mood === 1 && <path d={TEAR} transform={`translate(${eyes.dx + eyes.r + 9} ${eyes.y - eyes.r - 6}) scale(0.8)`} className="ga-tear" />}
      </g>
      {mood === 4 && [[52, 46, 1], [272, 38, 1.25], [286, 112, 0.7], [38, 108, 0.75]].map(([x, y, k]) => (
        <path key={x} d="M0-13C1.500-4 4-1.500 13 0 4 1.500 1.500 4 0 13-1.500 4-4 1.500-13 0-4-1.500-1.500-4 0-13Z" transform={`translate(${x} ${y}) scale(${k})`} className="ga-spark" />
      ))}
    </svg>
  );
}
