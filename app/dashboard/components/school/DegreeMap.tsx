import type { ReactNode } from "react";
import ClassPin from "./ClassPin";
import { MAP, type Block, type District, type Pt } from "./city";

interface Props {
  city: District[];
  nameOf: (id: string) => string;
  /** The code on the pin of a class going now. */
  codeOf: (id: string) => string;
  /** The block pointed at, here or in the list. */
  at: string | null;
  /** The class to go after next. */
  next: string | null;
  onPoint: (id: string | null) => void;
  onPick: (id: string) => void;
  /** What to say about the block pointed at. Nothing while it is the list that points. */
  card: ReactNode;
}

const path = (points: Pt[]) => points.map((p) => p.join(",")).join(" ");
const spot = ([x, y]: Pt) => ({ left: `${(x / MAP.width) * 100}%`, top: `${((y - MAP.top) / MAP.height) * 100}%` });
/** The block and the streets around it. */
const grown = (b: Block, by: number): Pt[] => b.shape.map(([x, y]) => {
  const dx = x - b.middle[0], dy = y - b.middle[1], far = Math.hypot(dx, dy);
  return [Math.round(x + (dx / far) * by), Math.round(y + (dy / far) * by)];
});

const MAINLAND = "M-900-300H894C912 40 886 110 898 190 906 250 900 300 893 352L872 372 866 596 836 610 838 650 818 676 812 900C804 962 768 984 744 1300H-900Z";
const SAND = "M946 62C974 26 1086 34 1110 66 1142 180 1138 430 1114 598 1098 646 984 642 936 592 912 540 932 200 946 62Z";
const ISLAND = "M944 68C972 38 1064 44 1088 74 1112 180 1110 430 1090 594 1072 628 986 626 942 586 920 540 938 200 944 68Z";
const KEY_SAND = "M946 742C966 702 1092 692 1116 730 1140 780 1134 852 1108 886 1066 914 978 908 950 876 926 832 928 780 946 742Z";
const KEY = "M952 744C972 712 1078 704 1100 736 1118 780 1112 846 1092 874 1056 896 984 892 958 866 938 830 938 780 952 744Z";
const NORTH_SOUTH = "M340-300C360 90 372 230 376 322 386 372 496 330 516 410 524 500 512 640 520 740 526 860 516 950 524 1300";
const EAST_WEST = "M-900 392C-560 380-260 368-60 362 120 350 250 352 376 344 520 334 610 340 690 342 780 346 850 354 950 344";
const SHORE_ROAD = "M962 112C948 180 942 260 946 344 944 440 938 500 948 562";
const CAUSEWAY = "M806 780C856 792 900 812 962 812";
const ROADS = [NORTH_SOUTH, SHORE_ROAD, EAST_WEST, CAUSEWAY];
const STREETS = "M700 342 700 392M784 342 786 396M520 900 566 898M694 330 684-300M-900 240 88 210M-900 580 86 552M812 660 806 780M300 718 306 1300M94 730 520 706M300 860 520 850M60-300 80 1300M-160-300-130 1300";
/** The edge of the map, which nobody has been to. */
const BEYOND = ["-900,-300 30,-300 52,40 22,330 58,560 34,790 70,1300 -900,1300", "-900,842 110,872 250,958 470,946 570,984 780,966 960,1300 -900,1300", "-900,-300 1260,-300 1130,-20 930,14 700,-4 390,16 130,0 -900,30", "1190,-300 2100,-300 2100,1300 1130,1300 1206,900 1180,640 1212,300"];

/** His degree as the city map from the game: passing a class lifts the fog off its block. */
export default function DegreeMap({ city, nameOf, codeOf, at, next, onPoint, onPick, card }: Props) {
  const blocks = city.flatMap((d) => d.blocks);
  const pointed = blocks.find((b) => b.id === at);
  const touched = (e: { nativeEvent: Event }) => (e.nativeEvent as PointerEvent).pointerType === "touch";

  return (
    // The list beside the map holds the same classes, so a screen reader gets those instead.
    <div className="sch-map" aria-hidden onMouseLeave={() => onPoint(null)}>
      <div>
        <svg viewBox={`0 ${MAP.top} ${MAP.width} ${MAP.height}`}>
          <defs>
            <filter id="sch-fog" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="4.5" /></filter>
          </defs>
          <rect className="sch-sea" x="-900" y="-300" width="3000" height="1600" />
          <g className="sch-shallow"><path d={MAINLAND} /><path d={SAND} /><path d={KEY_SAND} /></g>
          <path className="sch-land" d={MAINLAND} />
          <path className="sch-sand" d={SAND} /><path className="sch-land" d={ISLAND} />
          <path className="sch-sand" d={KEY_SAND} /><path className="sch-land" d={KEY} />

          <path className="sch-park" d="M82 728 506 706 510 960 110 990Z" />
          <path className="sch-park" d="M688 352 760 350 758 384 690 386ZM886 90 896 190 892 330 880 330 880 90Z" />
          <g className="sch-track"><ellipse cx="196" cy="822" rx="74" ry="46" transform="rotate(-6 196 822)" /><ellipse cx="196" cy="822" rx="56" ry="29" transform="rotate(-6 196 822)" /></g>
          <path className="sch-canal" d="M890 630C780 634 620 622 530 634 456 648 452 700 440 760" />
          <path className="sch-lake" d="M392 762C432 734 486 756 482 802 478 850 414 862 384 836 356 812 360 784 392 762Z" />

          <path className="sch-street" d={STREETS} />
          <g className="sch-road-edge">{ROADS.map((d) => <path key={d} d={d} />)}</g>
          <g className="sch-road">{ROADS.map((d) => <path key={d} d={d} />)}</g>

          {blocks.map((b) => (
            <g key={b.id}>
              <polygon className="sch-block" points={path(b.shape)} />
              {b.lots.map((l, i) => <polygon key={i} className="sch-lot" data-tone={l.tone} points={path(l.shape)} />)}
            </g>
          ))}
          <g className="sch-fog" filter="url(#sch-fog)">
            {BEYOND.map((points) => <polygon key={points} points={points} />)}
            {city.filter((d) => !d.open).map((d) => <polygon key={d.name} points={path(d.fog)} />)}
            {blocks.map((b) => b.fog && <polygon key={b.id} points={path(b.fog)} />)}
          </g>
          {pointed && <polygon className="sch-at" points={path(grown(pointed, 4))} />}
          {blocks.map((b) => (
            <polygon key={b.id} className="sch-hit" points={path(grown(b, 6))} onMouseEnter={() => onPoint(b.id)} onClick={(e) => (touched(e) ? onPoint(b.id) : onPick(b.id))} />
          ))}
        </svg>
        {city.filter((d) => d.blocks.length).map((d) => <span key={d.name} className="sch-place" data-dark={!d.open || undefined} style={spot(d.label)}>{d.name}</span>)}
        {blocks.map((b) => b.status === "completed"
          ? <span key={b.id} className="sch-passed" style={spot(b.middle)}><ClassPin name={nameOf(b.id)} passed /></span>
          : b.status === "in_progress" && <span key={b.id} className="sch-pin" data-next={b.id === next || undefined} style={spot(b.middle)}>{codeOf(b.id)}</span>)}
        {pointed && card && <div className="sch-tip" onClick={() => onPoint(null)} data-left={pointed.middle[0] > MAP.width * 0.55 || undefined} data-up={pointed.middle[1] - MAP.top > MAP.height * 0.5 || undefined} style={spot(pointed.middle)}>{card}</div>}
      </div>
    </div>
  );
}
