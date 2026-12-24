import { colorOf } from "./city";
import { ICONS } from "./icons";
import { subjectOf } from "./logic";

/** A class on the map: its subject, in the colour of its part of the city, with a tick once it is passed. Grey until then. */
export default function ClassPin({ name, passed }: { name: string; passed: boolean }) {
  return (
    <svg viewBox="0 -1 43 47" className="sch-mark" data-passed={passed || undefined} aria-hidden>
      <path d="M9.9 2.2H30.1L37.9 9.8V24.6L31.3 33.2 26.5 35.4 20 44 13.5 35.4 8.7 33.2 2.1 24.6V9.8Z" fill={passed ? colorOf(name) : "#868d9c"} stroke="#07080d" strokeWidth="2.3" />
      <path d={ICONS[subjectOf(name)]} transform="translate(7.9 6.2) scale(.0945)" fill="#07080d" fillRule="evenodd" />
      {passed && (
        <>
          <circle cx="33.8" cy="8.2" r="7.3" fill="#fff" stroke="#07080d" strokeWidth="2" />
          <path d="M30.3 8.5 32.8 11 37.5 5.8" fill="none" stroke="#07080d" strokeWidth="2.5" strokeLinecap="round" />
        </>
      )}
    </svg>
  );
}
