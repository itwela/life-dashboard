import type { ReactNode } from "react";

export type AppId =
  | "reminders" | "checkin" | "calendar" | "todos"
  | "finances" | "savings" | "fitness" | "school"
  | "reading" | "projects" | "content" | "leads"
  | "records" | "team" | "garden" | "settings";

export interface AppDef {
  id: AppId;
  name: string;
  /** Icon background. */
  fill: string;
  /** Solid glyph on a 24-unit box, drawn in currentColor unless it carries its own colours. */
  glyph: ReactNode;
  glyphColor?: string;
  /** Needs the whole window, so the app list folds down to a rail of icons. */
  wide?: boolean;
}

const petals = [0, 60, 120, 180, 240, 300];

/** One registry drives the phone grid, the taskbar, the launcher and the app list. */
export const APPS: AppDef[] = [
  {
    id: "checkin", name: "Check-In", fill: "linear-gradient(145deg,#FF8A3D,#FFC23C)", wide: true,
    glyph: <path fillRule="evenodd" d="M7.5 3h9A4.5 4.5 0 0 1 21 7.5v9a4.5 4.5 0 0 1-4.5 4.5h-9A4.5 4.5 0 0 1 3 16.500v-9A4.500 4.500 0 0 1 7.500 3Zm1.400 5.200a1.400 1.400 0 1 0 0 2.800 1.400 1.400 0 0 0 0-2.800Zm6.200 0a1.400 1.400 0 1 0 0 2.800 1.400 1.400 0 0 0 0-2.800ZM7.700 13.600c.700 2.300 2.300 3.500 4.300 3.500s3.600-1.200 4.300-3.500c.200-.700-.500-1.200-1.100-.900-1 .500-2 .700-3.200.700s-2.200-.200-3.200-.700c-.600-.300-1.300.200-1.100.900Z" />,
  },
  {
    id: "calendar", name: "Calendar", fill: "#D8232F", wide: true,
    glyph: <path fillRule="evenodd" d="M8 2.500c.600 0 1 .400 1 1V5h6V3.500a1 1 0 1 1 2 0V5h.500A2.500 2.500 0 0 1 20 7.500v11a2.500 2.500 0 0 1-2.500 2.500h-11A2.500 2.500 0 0 1 4 18.500v-11A2.500 2.500 0 0 1 6.500 5H7V3.500c0-.600.400-1 1-1ZM6 10v8.500c0 .300.200.500.500.500h11c.300 0 .500-.200.500-.500V10H6Zm2 2h3v3H8v-3Zm5 0h3v3h-3v-3Z" />,
  },
  {
    id: "todos", name: "To-Do", fill: "linear-gradient(160deg,#2FB4EE,#0B7CC9)",
    glyph: <path fillRule="evenodd" d="M12 2.600a9.400 9.400 0 1 0 0 18.800 9.400 9.400 0 0 0 0-18.800Zm5 7-5.800 6.200a1.300 1.300 0 0 1-1.900 0L6.900 13.200a1.200 1.200 0 1 1 1.800-1.700l1.600 1.700 4.900-5.200A1.200 1.200 0 1 1 17 9.600Z" />,
  },
  {
    id: "finances", name: "Bank", fill: "linear-gradient(150deg,#5B23D6,#8E2BD9)",
    glyph: <path fillRule="evenodd" d="M12 2.200c.700 0 1.200.500 1.200 1.200v1.300c2.500.400 4.300 1.900 4.700 4a1.200 1.200 0 1 1-2.400.500c-.300-1.300-1.600-2.200-3.500-2.200-2.200 0-3.500 1-3.500 2.200 0 1.300 1.100 1.800 3.800 2.300 3.200.600 6 1.500 6 4.600 0 2.400-2 4.200-5.100 4.600v1a1.200 1.200 0 1 1-2.400 0v-1c-2.800-.400-4.800-2-5.200-4.300a1.200 1.200 0 1 1 2.400-.500c.300 1.500 1.800 2.500 4 2.500s3.800-.900 3.800-2.300c0-1.400-1.300-1.800-4.100-2.300-3-.600-5.700-1.500-5.700-4.600 0-2.200 1.800-4 4.800-4.500V3.400c0-.700.500-1.200 1.200-1.200Z" />,
  },
  {
    id: "fitness", name: "Fitness", fill: "#12107A",
    glyph: (
      <g strokeWidth="3.200" strokeLinecap="round" fill="none">
        <path d="M4.500 6.500h11" stroke="#EEA5C3" /><path d="M8 12h11.500" stroke="#83F9D7" /><path d="M4.500 17.500h9" stroke="#A082FF" />
      </g>
    ),
  },
  {
    id: "school", name: "School", fill: "linear-gradient(160deg,#4C8DF6,#1F55D0)",
    glyph: <path d="M11.300 4.200 1.900 8.500c-.800.400-.800 1.500 0 1.800l9.400 4.300c.400.200 1 .200 1.400 0l7-3.200v4.400a1 1 0 1 0 2 0V9.900a1.200 1.200 0 0 0-.700-1.400l-8.300-4.300c-.400-.200-1-.200-1.400 0ZM6 14.400v2.900c0 .400.200.800.600 1 1.700.900 3.500 1.300 5.400 1.300s3.700-.400 5.400-1.300c.400-.200.600-.600.600-1v-2.900l-4.500 2c-1 .500-2 .500-3 0l-4.500-2Z" />,
  },
  {
    id: "reading", name: "Reading", fill: "linear-gradient(160deg,#17A398,#0B6E74)",
    glyph: <path d="M11 6.200C9 4.800 6.500 4.200 3.700 4.300c-.700 0-1.200.600-1.200 1.200v11.800c0 .700.600 1.200 1.200 1.200 2.800-.100 5.200.500 7.300 2V6.200Zm2 0v14.300c2.100-1.500 4.500-2.100 7.300-2 .600 0 1.200-.500 1.200-1.200V5.500c0-.600-.500-1.200-1.200-1.200-2.800-.100-5.300.500-7.300 1.900Z" />,
  },
  {
    id: "projects", name: "Projects", fill: "#2B2E36",
    glyph: <path d="M13.600 2.300 4.800 13.100c-.500.600 0 1.500.700 1.500h5l-1.200 6.500c-.200 1 1 1.500 1.600.800l8.500-11c.500-.700 0-1.500-.700-1.500h-4.600l1.100-6.300c.200-.900-1-1.500-1.600-.800Z" />,
  },
  {
    id: "content", name: "Content", fill: "#F2F3F6",
    glyph: (
      <>
        <path d="M6 4.400v15.200L12 12 6 4.400Z" fill="#E5447A" /><path d="M6 4.400c0-.900 1-1.500 1.800-1L14 7.200 12 12 6 4.400Z" fill="#F59B23" />
        <path d="M6 19.600c0 .900 1 1.500 1.800 1l6.200-3.800L12 12l-6 7.600Z" fill="#7B3FE4" /><path d="m14 7.200 6 3.800c.700.400.700 1.500 0 2l-6 3.800L12 12l2-4.800Z" fill="#14A7B5" />
      </>
    ),
  },
  {
    id: "leads", name: "Job Leads", fill: "linear-gradient(160deg,#3A9AD9,#23588F)",
    glyph: <path fillRule="evenodd" d="M9.500 3h5A2.500 2.500 0 0 1 17 5.500V7h2a2.500 2.500 0 0 1 2.500 2.500v2.100c-2.800 1.200-6 1.900-9.500 1.900s-6.700-.700-9.500-1.900V9.500A2.500 2.500 0 0 1 5 7h2V5.500A2.500 2.500 0 0 1 9.500 3Zm0 2a.500.500 0 0 0-.500.500V7h6V5.500a.500.500 0 0 0-.500-.500h-5Zm-7 8.800c2.200.900 4.700 1.400 7.300 1.600v.600c0 .600.500 1 1 1h2.400c.500 0 1-.400 1-1v-.600c2.600-.200 5.100-.700 7.300-1.600v3.700a2.500 2.500 0 0 1-2.500 2.500H5a2.500 2.500 0 0 1-2.500-2.500v-3.700Z" />,
  },
  {
    id: "savings", name: "Savings", fill: "linear-gradient(160deg,#12B76A,#087A4B)",
    glyph: <path d="M6 2.500c.700 0 1.200.500 1.200 1.200v.600c3.700-1.400 6.400 1.500 11.300.300.700-.200 1.500.400 1.500 1.200v8.400c0 .600-.400 1-.900 1.200-4.900 1.200-7.700-1.700-11.900-.300v5.200a1.200 1.200 0 1 1-2.400 0V3.700c0-.700.500-1.200 1.200-1.200Z" />,
  },
  {
    id: "records", name: "Records", fill: "linear-gradient(160deg,#7B8798,#4B5567)",
    glyph: <path fillRule="evenodd" d="M5 4.500h14A2.500 2.500 0 0 1 21.500 7v10a2.500 2.500 0 0 1-2.500 2.500H5A2.500 2.500 0 0 1 2.500 17V7A2.500 2.500 0 0 1 5 4.500Zm3.500 3.700a2.200 2.200 0 1 0 0 4.400 2.200 2.200 0 0 0 0-4.400ZM5 16.200c0 .300.200.600.600.600h5.800c.400 0 .600-.300.600-.600 0-1.600-1.600-2.700-3.500-2.700S5 14.600 5 16.200ZM14.500 9a1 1 0 1 0 0 2h4a1 1 0 1 0 0-2h-4Zm0 4a1 1 0 1 0 0 2h4a1 1 0 1 0 0-2h-4Z" />,
  },
  {
    id: "team", name: "Assistants", fill: "linear-gradient(160deg,#F0609E,#B02A78)",
    glyph: <path d="M8.600 4a3.700 3.700 0 1 0 0 7.400 3.700 3.700 0 0 0 0-7.400Zm7.800 1.300a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM2 18.400c0-3 2.900-5.200 6.600-5.200s6.600 2.200 6.600 5.200c0 .800-.600 1.300-1.300 1.300H3.300c-.700 0-1.300-.500-1.300-1.300Zm14.900 1.100h4c.600 0 1.100-.500 1.100-1.100 0-2.700-2.400-4.800-5.600-4.800-.600 0-1.200.100-1.700.200 1.500 1.200 2.400 2.800 2.400 4.700 0 .300 0 .700-.200 1Z" />,
  },
  {
    id: "garden", name: "Garden Log", fill: "linear-gradient(160deg,#35C45A,#128A3C)",
    glyph: <path d="M20.700 3.300C12 2.600 5 5.600 4.200 12.200c-.200 1.500 0 2.800.600 4-.800 1-1.400 2.100-1.900 3.300a1.100 1.100 0 1 0 2 .900c.400-1 .900-1.900 1.500-2.700 1.200.800 2.600 1.200 4.200 1.100 7-.300 10.200-6.700 10.900-14.700a.800.800 0 0 0-.800-.800ZM15.900 9.100c-3.500 1.300-6.200 3.300-8.300 5.900-.300-.800-.400-1.600-.300-2.500.500-3.800 3.900-6.100 9.300-6.800.700-.100 1 .600.600 1-.400.800-.800 1.600-1.300 2.400Z" />,
  },
  {
    id: "reminders", name: "Reminders", fill: "linear-gradient(200deg,#2BB7C4,#7A3FB5 55%,#E0418D)",
    glyph: (
      <>
        {petals.map((a) => (
          <path key={a} transform={`rotate(${a} 12 12)`} d="M12 10.300c-1.300-1.500-1.900-3-1.900-4.500 0-1.300.700-2.500 1.900-3.700 1.200 1.200 1.900 2.400 1.900 3.700 0 1.500-.600 3-1.900 4.500Z" />
        ))}
      </>
    ),
  },
  {
    id: "settings", name: "Settings", fill: "linear-gradient(160deg,#82858E,#55585F)",
    glyph: <path fillRule="evenodd" d="M10.300 2.800h3.400l.600 2.600c.600.200 1.100.500 1.600.800l2.500-.800 1.700 3-2 1.800a7 7 0 0 1 0 1.800l2 1.800-1.700 3-2.500-.800c-.500.300-1 .600-1.600.800l-.600 2.600h-3.400l-.600-2.600a7 7 0 0 1-1.600-.800l-2.500.800-1.700-3 2-1.800a7 7 0 0 1 0-1.800l-2-1.800 1.700-3 2.500.800c.500-.300 1-.600 1.600-.800l.600-2.600ZM12 8.300a2.800 2.800 0 1 0 0 5.600 2.800 2.800 0 0 0 0-5.600Z" />,
  },
];

export const APP: Record<AppId, AppDef> = Object.fromEntries(APPS.map((a) => [a.id, a])) as Record<AppId, AppDef>;

/** Kept on the laptop's taskbar. Everything else is one step away in search and in the app list. */
export const PINNED: AppId[] = ["reminders", "checkin", "calendar", "todos", "finances", "fitness", "school", "garden"];

export function AppIcon({ id, size, square = false, dot = false }: { id: AppId; size?: number; square?: boolean; dot?: boolean }) {
  const app = APP[id];
  return (
    <span className="os-icon" data-square={square || undefined} style={size ? { width: size, height: size } : undefined}>
      <span className="os-icon-face" style={{ background: app.fill }}>
        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden>{app.glyph}</svg>
      </span>
      {dot && <span className="os-dot" aria-hidden />}
    </span>
  );
}
