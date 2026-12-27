import type { ReactNode } from "react";
import { BankMark } from "@/components/money/Money";

export type AppId =
  | "reminders" | "checkin" | "calendar" | "todos"
  | "finances" | "fitness" | "school"
  | "reading" | "projects" | "garage" | "business" | "records" | "sayless" | "settings";

export interface AppDef {
  id: AppId;
  name: string;
  /** Icon background. */
  fill: string;
  /** Solid glyph on a 24-unit box, drawn in currentColor unless it carries its own colours. */
  glyph: ReactNode;
  glyphColor?: string;
  /** Fills more of its tile than the rest do. */
  big?: boolean;
  /** Needs the whole window, so the app list folds down to a rail of icons. */
  wide?: boolean;
}

const petals = [0, 60, 120, 180, 240, 300];

/** One registry drives the phone grid, the taskbar, the launcher and the app list. */
export const APPS: AppDef[] = [
  {
    id: "checkin", name: "Check-In", fill: "linear-gradient(145deg,#FF8A3D,#FFC23C)", wide: true,
    glyph: <path fillRule="evenodd" d="M7.5 3h9A4.5 4.5 0 0 1 21 7.5v9a4.5 4.5 0 0 1-4.5 4.5h-9A4.5 4.5 0 0 1 3 16.5v-9A4.5 4.5 0 0 1 7.5 3Zm1.4 5.2a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 0 0 0-2.8Zm6.2 0a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 0 0 0-2.8ZM7.7 13.6c.7 2.3 2.3 3.5 4.3 3.5s3.6-1.2 4.3-3.5c.2-.7-.5-1.2-1.1-.9-1 .5-2 .7-3.2.7s-2.2-.2-3.2-.7c-.6-.3-1.3.2-1.1.9Z" />,
  },
  {
    id: "calendar", name: "Calendar", fill: "#D8232F", wide: true,
    glyph: <path fillRule="evenodd" d="M8 2.5c.6 0 1 .4 1 1V5h6V3.5a1 1 0 1 1 2 0V5h.5A2.5 2.5 0 0 1 20 7.5v11a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 18.5v-11A2.5 2.5 0 0 1 6.5 5H7V3.5c0-.6.4-1 1-1ZM6 10v8.5c0 .3.2.5.5.5h11c.3 0 .5-.2.5-.5V10H6Zm2 2h3v3H8v-3Zm5 0h3v3h-3v-3Z" />,
  },
  {
    id: "todos", name: "To-Do", fill: "linear-gradient(160deg,#2FB4EE,#0B7CC9)",
    glyph: <path fillRule="evenodd" d="M12 2.6a9.4 9.4 0 1 0 0 18.8 9.4 9.4 0 0 0 0-18.8Zm5 7-5.8 6.2a1.3 1.3 0 0 1-1.9 0L6.9 13.2a1.2 1.2 0 1 1 1.8-1.7l1.6 1.7 4.9-5.2A1.2 1.2 0 1 1 17 9.6Z" />,
  },
  {
    id: "finances", name: "Bank", fill: "#6A35C4", wide: true,
    glyph: <BankMark transform="translate(1.2 -.6) scale(.221)" />,
  },
  {
    id: "fitness", name: "Fitness", fill: "#12107A", wide: true,
    glyph: (
      <g strokeWidth="3.2" strokeLinecap="round" fill="none">
        <path d="M4.5 6.5h11" stroke="#EEA5C3" /><path d="M8 12h11.5" stroke="#83F9D7" /><path d="M4.5 17.5h9" stroke="#A082FF" />
      </g>
    ),
  },
  {
    id: "school", name: "School", wide: true, fill: "linear-gradient(160deg,#4C8DF6,#1F55D0)",
    glyph: <path d="M11.3 4.2 1.9 8.5c-.8.4-.8 1.5 0 1.8l9.4 4.3c.4.2 1 .2 1.4 0l7-3.2v4.4a1 1 0 1 0 2 0V9.9a1.2 1.2 0 0 0-.7-1.4l-8.3-4.3c-.4-.2-1-.2-1.4 0ZM6 14.4v2.9c0 .4.2.8.6 1 1.7.9 3.5 1.3 5.4 1.3s3.7-.4 5.4-1.3c.4-.2.6-.6.6-1v-2.9l-4.5 2c-1 .5-2 .5-3 0l-4.5-2Z" />,
  },
  {
    id: "reading", name: "Reading", wide: true, fill: "linear-gradient(160deg,#17A398,#0B6E74)",
    glyph: <path d="M11 6.2C9 4.8 6.5 4.2 3.7 4.3c-.7 0-1.2.6-1.2 1.2v11.8c0 .7.6 1.2 1.2 1.2 2.8-.1 5.2.5 7.3 2V6.2Zm2 0v14.3c2.1-1.5 4.5-2.1 7.3-2 .6 0 1.2-.5 1.2-1.2V5.5c0-.6-.5-1.2-1.2-1.2-2.8-.1-5.3.5-7.3 1.9Z" />,
  },
  {
    id: "projects", name: "Projects", wide: true, fill: "#2B2E36",
    glyph: <path d="M13.6 2.3 4.8 13.1c-.5.6 0 1.5.7 1.5h5l-1.2 6.5c-.2 1 1 1.5 1.6.8l8.5-11c.5-.7 0-1.5-.7-1.5h-4.6l1.1-6.3c.2-.9-1-1.5-1.6-.8Z" />,
  },
  {
    // The way the game marks a mod shop on its map: a car inside a black gear, on a pale tile. Our own drawing.
    id: "garage", name: "Garage", wide: true, fill: "#F6DDD8", big: true,
    glyph: <><path fill="#17111C" d="M8.28 2.82L9.40 0.39L14.60 0.39L15.72 2.82L15.86 2.88L18.38 1.95L22.05 5.62L21.12 8.14L21.18 8.28L23.61 9.40L23.61 14.60L21.18 15.72L21.12 15.86L22.05 18.38L18.38 22.05L15.86 21.12L15.72 21.18L14.60 23.61L9.40 23.61L8.28 21.18L8.14 21.12L5.62 22.05L1.95 18.38L2.88 15.86L2.82 15.72L0.39 14.60L0.39 9.40L2.82 8.28L2.88 8.14L1.95 5.62L5.62 1.95L8.14 2.88Z" /><path fill="#F6DDD8" fillRule="evenodd" d="M8.9 7.1h6.200c.700 0 1.300.450 1.500 1.100l.900 2.600c.700.350 1.200 1.050 1.200 1.900v3.900c0 .500-.400.900-.900.900h-1c-.500 0-.900-.400-.900-.900v-.700H8.100v.700c0 .500-.400.900-.900.900h-1c-.500 0-.900-.400-.900-.900v-3.900c0-.850.500-1.550 1.200-1.900l.900-2.600c.200-.650.800-1.100 1.500-1.100Zm.350 1.500-.750 2.100h7l-.750-2.100h-5.500ZM7.900 12.200a1.050 1.050 0 1 0 0 2.100 1.050 1.050 0 0 0 0-2.100Zm8.200 0a1.050 1.050 0 1 0 0 2.100 1.050 1.050 0 0 0 0-2.100Z" /></>,
  },
  {
    id: "business", name: "Business", fill: "linear-gradient(155deg,#6A55D9,#3A2C8C)", wide: true,
    // A pin on a folded map.
    glyph: <path fillRule="evenodd" d="M12 2.2a5.6 5.6 0 0 1 5.6 5.6c0 3.900-5.600 9.200-5.600 9.200S6.400 11.700 6.400 7.800A5.600 5.600 0 0 1 12 2.200Zm0 3.500a2.200 2.200 0 1 0 0 4.400 2.200 2.200 0 0 0 0-4.400ZM5.200 12.200c.900 2 2.300 3.900 3.700 5.400v3.900l-5.600-1.900c-.500-.200-.800-.600-.800-1.100v-4.600c0-.500.300-.900.800-1.100l1.900-.600Zm13.600 0 1.900.600c.500.200.800.600.800 1.100v4.600c0 .500-.300.900-.800 1.100l-5.600 1.900v-3.900c1.400-1.500 2.800-3.400 3.700-5.400ZM10.400 19l1.600 1.400 1.600-1.400v2.600h-3.200V19Z" />,
  },
  {
    id: "records", name: "Records", fill: "linear-gradient(160deg,#7B8798,#4B5567)",
    glyph: <path fillRule="evenodd" d="M5 4.5h14A2.5 2.5 0 0 1 21.5 7v10a2.5 2.5 0 0 1-2.5 2.5H5A2.5 2.5 0 0 1 2.5 17V7A2.5 2.5 0 0 1 5 4.5Zm3.5 3.7a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4ZM5 16.2c0 .3.2.6.6.6h5.8c.4 0 .6-.3.6-.6 0-1.6-1.6-2.7-3.5-2.7S5 14.6 5 16.2ZM14.5 9a1 1 0 1 0 0 2h4a1 1 0 1 0 0-2h-4Zm0 4a1 1 0 1 0 0 2h4a1 1 0 1 0 0-2h-4Z" />,
  },
  {
    id: "sayless", name: "Say Less", fill: "linear-gradient(160deg,#35C45A,#128A3C)",
    glyph: <path fillRule="evenodd" d="M12 3.2c5.3 0 9.4 3.4 9.4 7.9s-4.1 7.9-9.4 7.9c-.7 0-1.4-.1-2.1-.2L5.8 21c-.7.4-1.5-.2-1.4-1l.5-3.3c-1.5-1.4-2.3-3.4-2.3-5.6 0-4.5 4.1-7.9 9.4-7.9ZM9.3 9.7a1.45 1.45 0 1 0 0 2.9h5.4a1.45 1.45 0 1 0 0-2.9H9.3Z" />,
  },
  {
    id: "reminders", name: "Reminders", fill: "linear-gradient(200deg,#2BB7C4,#7A3FB5 55%,#E0418D)",
    glyph: (
      <>
        {petals.map((a) => (
          <path key={a} transform={`rotate(${a} 12 12)`} d="M12 10.3c-1.3-1.5-1.9-3-1.9-4.5 0-1.3.7-2.5 1.9-3.7 1.2 1.2 1.9 2.4 1.9 3.7 0 1.5-.6 3-1.9 4.5Z" />
        ))}
      </>
    ),
  },
  {
    id: "settings", name: "Settings", fill: "linear-gradient(160deg,#82858E,#55585F)",
    glyph: <path fillRule="evenodd" d="M10.3 2.8h3.4l.6 2.6c.6.2 1.1.5 1.6.8l2.5-.8 1.7 3-2 1.8a7 7 0 0 1 0 1.8l2 1.8-1.7 3-2.5-.8c-.5.3-1 .6-1.6.8l-.6 2.6h-3.4l-.6-2.6a7 7 0 0 1-1.6-.8l-2.5.8-1.7-3 2-1.8a7 7 0 0 1 0-1.8l-2-1.8 1.7-3 2.5.8c.5-.3 1-.6 1.6-.8l.6-2.6ZM12 8.3a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6Z" />,
  },
];

export const APP: Record<AppId, AppDef> = Object.fromEntries(APPS.map((a) => [a.id, a])) as Record<AppId, AppDef>;

/** Kept on the laptop's taskbar: all of them, his ask. */
export const PINNED: AppId[] = ["reminders", "checkin", "calendar", "todos", "finances", "fitness", "school", "sayless", "garage", "reading", "projects", "business", "records", "settings"];

export function AppIcon({ id, size, square = false, dot = false }: { id: AppId; size?: number; square?: boolean; dot?: boolean }) {
  const app = APP[id];
  return (
    <span className="os-icon" data-square={square || undefined} data-big={app.big || undefined} style={size ? { width: size, height: size } : undefined}>
      <span className="os-icon-face" style={{ background: app.fill }}>
        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden>{app.glyph}</svg>
      </span>
      {dot && <span className="os-dot" aria-hidden />}
    </span>
  );
}
