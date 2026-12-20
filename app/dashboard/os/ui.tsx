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
