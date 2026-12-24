import type { ReactNode } from "react";

/**
 * The body every app section sits in. The window already shows the app's name and
 * icon, so a section only says what it needs to: one line of context and its actions.
 */
export function AppPanel({ note, actions, children }: { note?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <div className="os-panel">
      {(note || actions) && (
        <div className="os-panel-bar">
          <p>{note}</p>
          {actions && <div className="os-panel-actions">{actions}</div>}
        </div>
      )}
      {children}
    </div>
  );
}

/** Profile photo with the crop saved in the photo editor. */
export function Avatar({ url, scale = 1, tx = 0, ty = 0, size }: { url?: string | null; scale?: number; tx?: number; ty?: number; size: number | string }) {
  return (
    <span className="os-avatar" style={{ width: size, height: size }}>
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" style={{ transform: `scale(${scale}) translate(${tx}%, ${ty}%)` }} />
      ) : (
        <span>I</span>
      )}
    </span>
  );
}

/** Ring gauge: a track, the part that is done, and a white tick at the value. */
export function Ring({ value, color, children }: { value: number; color: string; children: ReactNode }) {
  const v = Math.min(1, Math.max(0, value));
  return (
    <span className="os-ring" style={{ color, ["--v" as string]: v }}>
      <svg viewBox="0 0 64 64" aria-hidden>
        <circle cx="32" cy="32" r="26" className="os-ring-track" />
        <circle cx="32" cy="32" r="26" className="os-ring-fill" pathLength={1} style={{ strokeDasharray: `${v} 1`, opacity: v > 0 ? 0.75 : 0 }} />
        <line x1="32" y1="2.500" x2="32" y2="9.500" className="os-ring-tick" style={{ transform: `rotate(${v * 360}deg)` }} />
      </svg>
      <span className="os-ring-mid">{children}</span>
    </span>
  );
}

/** What sits in the middle of a ring. */
export const GLYPH = {
  heart: <path d="M12 20.500C5.500 16 3 12.700 3 9.100 3 6.200 5.200 4 7.900 4c1.600 0 3.100.800 4.100 2.100C13 4.800 14.500 4 16.100 4 18.800 4 21 6.200 21 9.100c0 3.600-2.500 6.900-9 11.400Z" />,
  bolt: <path d="M13.600 2.500 4.800 13.300a.900.900 0 0 0 .700 1.500h4.700l-1.500 6.300c-.200.900.900 1.500 1.500.800l8.900-10.800a.900.900 0 0 0-.700-1.500h-4.700l1.400-6.300c.200-.900-.900-1.500-1.500-.800Z" />,
  eye: <path fillRule="evenodd" d="M12 5c5 0 8.700 3.600 10 6.300.200.500.200.900 0 1.400C20.700 15.400 17 19 12 19s-8.700-3.600-10-6.300a1.700 1.700 0 0 1 0-1.400C3.300 8.600 7 5 12 5Zm0 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm0 2.200a1.800 1.800 0 1 1 0 3.600 1.800 1.800 0 0 1 0-3.600Z" />,
};
