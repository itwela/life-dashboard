"use client";

import dynamic from "next/dynamic";
import { Fragment, useState, useEffect, useMemo, useRef } from "react";
import { useQuery, useMutation, useAction } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { SIGN_OUT_FAILED, useSignOut } from "../useSignOut";
import { api } from "../../convex/_generated/api";
import type { Doc } from "../../convex/_generated/dataModel";
import { holidaysOf, photoOf } from "../../convex/holidays";
import { dueNext } from "../../convex/garageLogic";
import { bareTitle, isOpen, moneyOf, timeOf } from "../../convex/calendarLogic";
import { ChevronRight, Moon, Sun } from "lucide-react";
import { usePictures } from "./usePictures";
import { BODIES, bodyOf } from "./components/garage/bodies";
import { recordsOf } from "./components/garage/logic";
import { addUp, cardAmount, goalsInOrder, isInHand, withLive } from "./components/bank/logic";
import { CashForm } from "./components/bank/Banks";
import { inARow, sessionsOf, thisWeek, type FuelSession } from "./components/fitness/logic";
import { APP, APPS, AppIcon, type AppId } from "./os/apps";
import { clockText, dayKeyOf, useClock, useIsLaptop, useShortcuts } from "./os/hooks";
import Laptop, { type Prompt } from "./os/Laptop";
import ConnectedAIs from "./os/ConnectedAIs";
import LockScreen from "./os/LockScreen";
import { useLock } from "./os/useLock";
import Phone from "./os/Phone";
import { ReminderRow } from "./os/widgets";
import AppWindow from "./os/Window";
import { MoneyShown, useMoneyEye } from "@/components/money/Money";
import { Avatar } from "./os/ui";
import type { GaugeStat, HomeData, Reminder, TodayEvent } from "./os/types";
// Every app's styles, here and not in the apps: an app comes later than the page, and the order they load in decides which one wins.
import "./components/school/school.css";
import "@/components/money/money.css";
import "./components/bank/bank.css";
import "./components/progress/progress.css";
import "./components/reading/reading.css";
import "./components/fitness/fitness.css";
import "./components/garage/garage.css";
import "./components/business/business.css";
import "@/components/calendar/calendar.css";
import "./os/os.css";

// ── The apps ── each one's code comes on its own, so the home screen doesn't wait for all of them.
const code = {
  SchoolSection: () => import("./components/SchoolSection"),
  FinancesSection: () => import("./components/FinancesSection"),
  ReadingSection: () => import("./components/ReadingSection"),
  WorkoutsSection: () => import("./components/WorkoutsSection"),
  ProjectsSection: () => import("./components/ProjectsSection"),
  GarageSection: () => import("./components/GarageSection"),
  BusinessSection: () => import("./components/BusinessSection"),
  TodosSection: () => import("./components/TodosSection"),
  RecordsSection: () => import("./components/RecordsSection"),
  AvatarEditor: () => import("./components/AvatarEditor"),
  CheckInView: () => import("./components/CheckInView"),
  CalendarView: () => import("@/components/CalendarView"),
  DailyBriefingPanel: () => import("./components/DailyBriefingPanel"),
  Goals: () => import("./components/bank/Goals"),
  MoneyFlow: () => import("./components/bank/MoneyFlow"),
};
const SchoolSection = dynamic(code.SchoolSection, { ssr: false });
const FinancesSection = dynamic(code.FinancesSection, { ssr: false });
const ReadingSection = dynamic(code.ReadingSection, { ssr: false });
const WorkoutsSection = dynamic(code.WorkoutsSection, { ssr: false });
const ProjectsSection = dynamic(code.ProjectsSection, { ssr: false });
const GarageSection = dynamic(code.GarageSection, { ssr: false });
const BusinessSection = dynamic(code.BusinessSection, { ssr: false });
const TodosSection = dynamic(code.TodosSection, { ssr: false });
const RecordsSection = dynamic(code.RecordsSection, { ssr: false });
const AvatarEditor = dynamic(code.AvatarEditor, { ssr: false });
const CheckInView = dynamic(code.CheckInView, { ssr: false });
const CalendarView = dynamic(code.CalendarView, { ssr: false });
const DailyBriefingPanel = dynamic(code.DailyBriefingPanel, { ssr: false });
const Goals = dynamic(code.Goals, { ssr: false });
const MoneyFlow = dynamic(code.MoneyFlow, { ssr: false });

/** What to fetch once home is up and the phone has nothing else to do, so that every app then opens at once. */
async function fetchApps() {
  for (const load of Object.values(code)) await load().catch(() => {});
}
/** Safari has no requestIdleCallback. */
const whenIdle = (run: () => void) => {
  const t = window.setTimeout(run, 900);
  return () => window.clearTimeout(t);
};

// ── Constants ─────────────────────────────────────────────────────────────────

const WGU_DEFAULTS = { totalCU: 0, earnedCU: 0, activeCount: 0, termsCompleted: 0, termsTotal: 0 };
/** The holiday photos whose licence asks for a credit: which day, who took it, its page and its licence. */
const HOLIDAY_PHOTOS = [
  ["Juneteenth", "2C2KPhotography", "Juneteenth_banner.jpg", "4.0"],
  ["Independence Day", "Anthony Quintano", "Washington_D.C._Fourth_of_July_Fireworks_Display_2015_Lincoln_Memorial.jpg", "2.0"],
  ["Halloween", "Douglas Paul Perkins", "Jackolanterns.jpg", "3.0"],
  ["Christmas Eve", "Jesse Collins", "White_Christmas_In_Woodstock_Vermont_(192715377).jpeg", "3.0"],
  ["Christmas", "John Morgan", "Silver_Snowflake_Ornament_(5299452346).jpg", "2.0"],
];
/** How long the lock screen stays up at most if a query is slow to answer. */
const MAX_LOADING_MS = 6000;
const MIN_LOADING_MS = 300;

// ── The lock screen, and what is behind it ────────────────────────────────────

/** While it is locked the dashboard isn't on the page at all, so nothing he had open is left in it. */
export default function DashboardPage() {
  const lock = useLock();
  const profile = useQuery(api.dashboard.getProfile);
  const [isDark, setIsDark] = useState(true);
  // Kept out here, so after the PIN he is back in the app he had open.
  const [app, setApp] = useState<AppId | null>(null);
  const [ready, setReady] = useState(false);
  const [changing, setChanging] = useState(false);
  const inside = lock.state === "open";
  if (!inside && (ready || changing)) { setReady(false); setChanging(false); }

  // ── Theme ── remembered on this device
  useEffect(() => {
    if (localStorage.getItem("dashboard-theme") === "day") setIsDark(false);
  }, []);
  const toggleTheme = () => setIsDark((dark) => {
    localStorage.setItem("dashboard-theme", dark ? "day" : "night");
    return !dark;
  });

  const isLaptop = useIsLaptop();
  const screen = !inside ? lock.state : changing ? "change" : ready && !lock.hidden ? "open" : "loading";
  const at = screen !== "open" ? "lock" : app ?? "home";
  // iPhones older than iOS 26 take the colours behind Safari's bars from here instead of from .os-edge.
  useEffect(() => {
    if (isLaptop) return;
    const [top, end] = Array.from(document.querySelectorAll(".os-edge"), (edge) => getComputedStyle(edge).backgroundColor);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", top);
    document.body.style.backgroundColor = end;
  }, [at, isDark, isLaptop]);
  return (
    <div className="os" data-theme={isDark ? "night" : "day"} data-at={at} aria-label={inside && app ? APP[app].name : "Life dashboard"}>
      {inside && (
        <div className="os-inside" inert={screen !== "open"}>
          <Dashboard profile={profile} app={app} setApp={setApp} isDark={isDark} toggleTheme={toggleTheme} up={screen === "open"} setReady={setReady} lock={() => lock.shut()} changePin={() => setChanging(true)} />
        </div>
      )}
      <LockScreen person={{ url: profile?.avatarUrl, scale: profile?.scale, tx: profile?.tx, ty: profile?.ty }} state={screen} lock={lock} done={() => setChanging(false)} />
      {/* Safari looks at these when they appear and not again, so each screen gets its own. */}
      <Fragment key={`${at} ${isDark}`}>
        <i className="os-edge" />
        <i className="os-edge" />
      </Fragment>
    </div>
  );
}

// ── The dashboard ─────────────────────────────────────────────────────────────

interface DashboardProps {
  profile: FunctionReturnType<typeof api.dashboard.getProfile> | undefined;
  app: AppId | null;
  setApp: (app: AppId | null) => void;
  isDark: boolean;
  toggleTheme: () => void;
  /** Nothing is over it. */
  up: boolean;
  setReady: (ready: boolean) => void;
  lock: () => void;
  changePin: () => void;
}

function Dashboard({ profile, app, setApp, isDark, toggleTheme, up, setReady, lock, changePin }: DashboardProps) {
  // The window slides away with its contents, so it keeps the last app it showed.
  const [lastApp, setLastApp] = useState<AppId>("reminders");
  if (app !== null && app !== lastApp) setLastApp(app);
  const shownApp = app ?? lastApp;
  const [showAvatarEditor, setShowAvatarEditor] = useState(false);
  const [toast, setToast] = useState<{ key: number; app: AppId; name: string; text: string; undo?: () => void } | null>(null);
  const isLaptop = useIsLaptop();
  const now = useClock();
  const searchRef = useRef<HTMLInputElement>(null);
  const { leave, failed: signOutFailed } = useSignOut();
  const money = useMoneyEye();
  const [cashOpen, setCashOpen] = useState(false);
  /**
   * Id of the to-do currently showing its completion tick. The row leaves the
   * list the moment the mutation lands (todosSorted is open-only), so without
   * this the click got no acknowledgement at all. 160ms is the press-feedback
   * budget — long enough to read, short enough to still feel immediate.
   */
  const [tickingTodoId, setTickingTodoId] = useState<string | null>(null);

  // ── Convex data ──
  // Today as a local "YYYY-MM-DD" key (never toISOString — that shifts timezone).
  // A string, so queries keep a stable argument all day and move on at midnight.
  const dayKey = dayKeyOf(now);

  const accountsQuery     = useQuery(api.dashboard.getAccounts);
  const todosQuery        = useQuery(api.dashboard.getTodos);
  const banks             = useQuery(api.banks.getBanks);
  const accounts          = withLive(accountsQuery ?? [], banks?.accounts ?? []);
  const financeFiles      = useQuery(api.dashboard.getFinanceFiles)       ?? [];
  const courses           = useQuery(api.dashboard.getCourses)            ?? [];
  const schoolProgress    = useQuery(api.dashboard.getSchoolProgress);
  const booksQuery        = useQuery(api.dashboard.getBooks);
  const workouts          = useQuery(api.dashboard.getWorkouts)           ?? [];
  const workoutSchedule   = useQuery(api.dashboard.getWorkoutSchedule)    ?? [1, 3, 5];
  const workoutMissedDays = useQuery(api.dashboard.getWorkoutMissedDays)  ?? [];
  const projectsQuery     = useQuery(api.dashboard.getProjects);
  const todos             = todosQuery ?? [];
  const documents         = useQuery(api.dashboard.getDocuments)          ?? [];
  const savingsGoals      = goalsInOrder(useQuery(api.savingsGoals.getSavingsGoals) ?? []);

  const garage            = useQuery(api.garage.getGarage);
  const business          = useQuery(api.biz.getAll);

  const allCalendarEvents = useQuery(api.dashboard.getCalendarEvents)     ?? [];
  const moneyRules        = useQuery(api.money.getRules)                  ?? [];
  const checkInBoard      = useQuery(api.memberData.getCheckInBoard, { today: dayKey });
  const memberBriefing    = useQuery(api.memberData.getBriefing, { today: dayKey });

  const upsertAccount     = useMutation(api.dashboard.upsertAccount);
  const setAccountRemoved = useMutation(api.dashboard.setAccountRemoved);
  const generateUploadUrl = useMutation(api.dashboard.generateUploadUrl);
  const saveFinanceFile   = useMutation(api.dashboard.saveFinanceFile);
  const deleteFinanceFile = useMutation(api.dashboard.deleteFinanceFile);
  const upsertCourse      = useMutation(api.dashboard.upsertCourse);
  const setSchoolProgress = useMutation(api.dashboard.setSchoolProgress);
  const upsertBook        = useMutation(api.dashboard.upsertBook);
  const keepCover         = useAction(api.covers.keep);
  const logWorkout        = useMutation(api.dashboard.logWorkout);
  const addMissedDay      = useMutation(api.dashboard.addMissedDay);
  const removeMissedDay   = useMutation(api.dashboard.removeMissedDay);
  const upsertProject     = useMutation(api.dashboard.upsertProject);
  const deleteProject     = useMutation(api.dashboard.deleteProject);
  const toggleTodo        = useMutation(api.dashboard.toggleTodo);
  const updateTodo        = useMutation(api.dashboard.updateTodo);
  const deleteTodo        = useMutation(api.dashboard.deleteTodo);
  const reorderTodos      = useMutation(api.dashboard.reorderTodos);
  const saveDocument      = useMutation(api.dashboard.saveDocument);
  const deleteDocument    = useMutation(api.dashboard.deleteDocument);
  const updateDocument    = useMutation(api.dashboard.updateDocument);
  const setAvatar         = useMutation(api.dashboard.setAvatar);
  const updateAvatarTransform = useMutation(api.dashboard.updateAvatarTransform);
  const addSavingsGoal    = useMutation(api.savingsGoals.addSavingsGoal);
  const updateSavingsGoal = useMutation(api.savingsGoals.updateSavingsGoal);
  const deleteSavingsGoal = useMutation(api.savingsGoals.deleteSavingsGoal);
  const saveMoneyRule     = useMutation(api.money.saveRule);
  const deleteMoneyRule   = useMutation(api.money.deleteRule);

  const addTodo           = useMutation(api.memberData.addTodoDetailed);
  const setTodoMeta       = useMutation(api.memberData.setTodoMeta);

  // Covers and project pictures come together while home is opening, so those apps have them from the start.
  // Asked for only once both lists are in: one that is not on them is taken off this device.
  const shown = usePictures(!projectsQuery || !booksQuery || isLaptop === null ? [] : [
    ...projectsQuery.flatMap((p) => ("picture" in p ? (isLaptop ? [p.picture.wide] : [p.picture.wide, p.picture.tall]) : [])),
    ...booksQuery.flatMap((b) => (b.cover ? [b.cover] : [])),
  ]);
  const books = useMemo(() => (booksQuery ?? []).map((b) => (b.cover ? { ...b, cover: shown(b.cover) } : b)), [booksQuery, shown]);
  const projects = useMemo(() => (projectsQuery ?? []).map((p) => ("picture" in p ? { ...p, picture: { wide: shown(p.picture.wide), tall: isLaptop ? p.picture.tall : shown(p.picture.tall) } } : p)), [projectsQuery, shown, isLaptop]);

  // The calendar's holiday photos too, once home is up: the small ones come to 130 KB in all.
  useEffect(() => {
    if (!up) return;
    return whenIdle(() => {
      void fetchApps();
      // A phone fetches a big one when he opens that day.
      for (const size of isLaptop ? (["s", "l"] as const) : (["s"] as const)) {
        for (const { id } of holidaysOf(new Date().getFullYear())) Object.assign(new Image(), { fetchPriority: "low", src: photoOf(id, size) });
      }
    });
  }, [up, isLaptop]);

  // And what the Garage is made of, about 1 MB, which then stays on the device for a month.
  const carBody = garage?.cars.length ? garage.cars[0].body : null;
  useEffect(() => {
    if (!up || carBody === null || isLaptop === null) return;
    if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
    const t = window.setTimeout(() => void import("./components/garage/scene").then(({ fetchShop }) => fetchShop(bodyOf(carBody), isDark, !isLaptop), () => {}), 2_500);
    return () => window.clearTimeout(t);
  }, [up, carBody, isDark, isLaptop]);

  // ── Derived data ──
  const sums                = addUp(accounts);
  const cashAccount         = accountsQuery?.find((a) => a.type !== "debt" && isInHand(a));
  const earnedCU            = courses.filter(c=>c.status==="completed").reduce((s,c)=>s+c.creditUnits,0);
  const activeCourseCount   = courses.filter(c=>c.status==="in_progress").length;
  const completedCourseCount = courses.filter(c=>c.status==="completed").length;
  const booksRead           = books.filter(b=>b.status==="completed").length;
  const booksReading        = books.filter(b=>b.status==="reading").length;
  const booksQueued         = books.filter(b=>b.status==="want_to_read").length;
  const activeProjects      = projects.filter(p=>p.status==="active").length;
  const shippedProjects     = projects.filter(p=>p.status==="shipped").length;
  const todosOpen           = todos.filter(t=>!t.done);
  const todosDone           = todos.length - todosOpen.length;
  const TODO_CAT_PRIORITY   = ["Today","Work","Creative","Care","Morning","Mechanics","Content"];
  const todosSorted         = [...todosOpen].sort((a,b)=>{
    const pa = TODO_CAT_PRIORITY.indexOf(a.category); const pb = TODO_CAT_PRIORITY.indexOf(b.category);
    return (pa<0?99:pa)-(pb<0?99:pb) || a.order-b.order;
  });
  const wgu                 = schoolProgress && "totalCU" in schoolProgress ? schoolProgress : WGU_DEFAULTS;
  const wguPct              = wgu.totalCU > 0 ? Math.round((earnedCU/wgu.totalCU)*100) : 0;
  const wguCuLeft           = Math.max(0, wgu.totalCU - earnedCU);

  const todayStart = useMemo(() => new Date(`${dayKey}T00:00:00`), [dayKey]);

  // Workouts come from FuelLog (where Itwela actually logs sessions) together with any
  // logged here. FuelLog is fetched once on mount via a server-side action so the API key
  // stays off the client.
  const getFuelWorkoutDays = useAction(api.fuel.getWorkoutDays);
  const [fuelSessions, setFuelSessions] = useState<FuelSession[]>([]);
  useEffect(() => {
    getFuelWorkoutDays({ zone: Intl.DateTimeFormat().resolvedOptions().timeZone })
      .then((r) => setFuelSessions(r.sessions))
      .catch(() => setFuelSessions([]));
  }, [getFuelWorkoutDays]);
  const sessions = useMemo(() => sessionsOf(workouts, fuelSessions), [workouts, fuelSessions]);

  // Today's calendar slice: an event belongs to today if its start date is today,
  // or if a multi-day span (date → endDate) covers today.
  const todaysEvents = useMemo(() => allCalendarEvents.filter((e) => {
    if (e.date === dayKey) return true;
    return !!e.endDate && e.endDate > e.date && e.date < dayKey && dayKey <= e.endDate;
  }), [allCalendarEvents, dayKey]);

  // ── Home screen ──
  const daysAgo = (n: number) => { const d = new Date(todayStart); d.setDate(d.getDate() - n); return d; };
  const trained = sessions.map((s) => s.day);
  const workoutDays = Array.from({ length: 30 }, (_, i) => trained.includes(dayKeyOf(daysAgo(29 - i))));
  const strengthThisWeek = thisWeek(sessions.filter((s) => s.kind === "strength").map((s) => s.day), dayKey);
  const workoutRow = inARow(workoutSchedule, dayKey, trained);
  const checkedInDates = new Set((checkInBoard?.checkIns ?? []).map((c) => c.date));
  const checkedInWeek = Array.from({ length: 7 }, (_, i) => checkedInDates.has(dayKeyOf(daysAgo(6 - i))));
  const checkInsThisWeek = checkedInWeek.filter(Boolean).length;
  const checkedInToday = checkedInDates.has(dayKey);

  const shortDay = (key: string) => new Date(`${key}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const clockOf = (min: number) => clockText(new Date(2000, 0, 1, 0, min));

  // Timed ones first, in order, then whatever has no time.
  const events: TodayEvent[] = todaysEvents
    .filter(isOpen)
    .map((e) => {
      const at = timeOf(e);
      return { id: e._id, title: e.title, name: bareTitle(e.title), time: at ? clockOf(at.start) : "All day", start: at?.start, end: at?.end, location: e.location, money: moneyOf(e, moneyRules) };
    })
    .sort((a, b) => (a.start ?? Infinity) - (b.start ?? Infinity));

  const reminders: Reminder[] = [
    ...todosOpen.filter((t) => t.dueDate && t.dueDate < dayKey).map((t) => ({ id: t._id, app: "todos" as AppId, title: t.text, detail: `Overdue since ${shortDay(t.dueDate!)}` })),
    ...todosOpen.filter((t) => t.dueDate === dayKey).map((t) => ({ id: t._id, app: "todos" as AppId, title: t.text, detail: "Due today" })),
    ...(checkInBoard && !checkedInToday ? [{ id: "checkin", app: "checkin" as AppId, title: "Check in", detail: checkInBoard.streak.current > 0 ? `Keep your ${checkInBoard.streak.current}-day streak going` : "Nothing logged today" }] : []),
    ...events.map((e) => ({ id: e.id, app: "calendar" as AppId, title: e.name, detail: e.location ? `${e.time}, ${e.location}` : e.time })),
  ];

  // What needs doing now, on any of his cars.
  const carsDue = useMemo(() => (garage?.cars ?? []).reduce((n, car) => n + dueNext(recordsOf(garage!, car), dayKey).filter((w) => w.state === "now").length, 0), [garage, dayKey]);

  // The first thing waiting in any of his businesses.
  const nextMove = business?.businesses.flatMap((b) => business.moves.filter((m) => m.biz === b._id && !m.doneAt))[0];

  const minutes = now.getHours() * 60 + now.getMinutes();
  // With no end written down, it is taken to last an hour.
  const nextEvent = events.find((e) => e.start !== undefined && (e.end ?? e.start + 60) >= minutes);

  const nextGoal = savingsGoals.find((g) => g.target && g.current < g.target) ?? savingsGoals[0];
  const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
  const overdue = todosOpen.filter((t) => t.dueDate && t.dueDate < dayKey).length;

  const gauges: GaugeStat[] = [
    { app: "fitness", title: "Strength workout", detail: workoutSchedule.length ? `${strengthThisWeek} of ${workoutSchedule.length} this week` : `${strengthThisWeek} this week`, value: workoutSchedule.length ? strengthThisWeek / workoutSchedule.length : 0, color: "var(--os-pink)" },
    { app: "school", title: "WGU degree", detail: `${wguPct}%, ${wguCuLeft} CU left`, value: wgu.totalCU > 0 ? earnedCU / wgu.totalCU : 0, color: "var(--os-mint)" },
    { app: "checkin", title: "Check-ins", detail: `${checkInsThisWeek} of the last 7 days`, value: checkInsThisWeek / 7, color: "var(--os-violet)" },
  ];

  const completeTodo = (t: Doc<"todos">) => {
    if (tickingTodoId === t._id) return; // ignore double-clicks mid-tick
    setTickingTodoId(t._id);
    window.setTimeout(() => {
      toggleTodo({ id: t._id, done: true });
      setTickingTodoId(null);
      setToast({ key: Date.now(), app: "todos", name: "To-Do", text: "marked done", undo: () => toggleTodo({ id: t._id, done: false }) });
    }, 160);
  };

  const data: HomeData = {
    now,
    person: { url: profile?.avatarUrl, scale: profile?.scale, tx: profile?.tx, ty: profile?.ty },
    reminders,
    todos: todosSorted,
    todosDone,
    tickingTodoId,
    completeTodo,
    events,
    bank: { inBank: cardAmount(sums.bank), cash: cashAccount ? cardAmount(sums.inHand) : null, owed: cardAmount(sums.owed), editCash: () => setCashOpen(true) },
    gauges,
    workoutDays,
    goal: nextGoal ?? null,
    previews: {
      checkin: checkedInToday ? "Logged today" : "Nothing logged today",
      calendar: events[0] ? `${events[0].time}: ${events[0].name}` : "Nothing planned today",
      todos: overdue > 0 ? `${todosOpen.length} open, ${overdue} overdue` : `${todosOpen.length} open, ${todosDone} done`,
      finances: savingsGoals.length ? `${plural(accounts.length, "account")}, ${plural(savingsGoals.length, "goal")}` : plural(accounts.length, "account"),
      fitness: workoutRow > 1 ? `${workoutRow} workout days in a row` : `${plural(workoutDays.filter(Boolean).length, "workout")} in 30 days`,
      school: `${wguPct}%, ${activeCourseCount} active, ${completedCourseCount} done`,
      reading: `${booksReading} open, ${booksQueued} queued, ${booksRead} read`,
      projects: `${activeProjects} active, ${shippedProjects} shipped`,
      garage: !garage?.cars.length ? "No car yet" : carsDue ? `${carsDue} due now` : garage.cars.length > 1 ? plural(garage.cars.length, "car") : garage.cars[0].name,
      business: nextMove?.title ?? (business?.businesses.map((b) => b.name).join(", ") || "Nothing here yet"),
      records: `${documents.length} on file`,
      reminders: reminders.length ? plural(reminders.length, "notification") : "Nothing waiting",
      settings: isDark ? "Night" : "Day",
    },
    dots: {
      reminders: reminders.length > 0,
      todos: overdue > 0,
      checkin: !!checkInBoard && !checkedInToday,
      garage: carsDue > 0,
    },
  };

  // ── Moving around ──
  const open = (id: AppId) => setApp(id);
  const goHome = () => setApp(null);
  const step = (by: number) => {
    const at = APPS.findIndex((a) => a.id === app);
    open(APPS[app === null ? (by > 0 ? 0 : APPS.length - 1) : (at + by + APPS.length) % APPS.length].id);
  };
  const search = () => searchRef.current?.focus();
  const prompts: Prompt[] = app === null
    ? [{ label: "Check in", keyText: "C", run: () => open("checkin") }, { label: "Search", keyText: "/", run: search }]
    : [{ label: "Prev", keyText: "[", run: () => step(-1) }, { label: "Next", keyText: "]", run: () => step(1) }, { label: "Home", keyText: "esc", run: goHome }];
  useShortcuts({ "[": () => step(-1), "]": () => step(1), "/": search, c: () => open("checkin"), Escape: goHome }, up && isLaptop === true && !showAvatarEditor);

  // The lock screen stays up through the first load, so nothing pops in half filled.
  const loaded = accountsQuery !== undefined && banks !== undefined && todosQuery !== undefined && checkInBoard !== undefined && profile !== undefined && isLaptop !== null;
  useEffect(() => {
    const wait = loaded ? Math.max(0, MIN_LOADING_MS - performance.now()) : MAX_LOADING_MS;
    const t = window.setTimeout(() => setReady(true), wait);
    return () => window.clearTimeout(t);
  }, [loaded, setReady]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 6000);
    return () => window.clearTimeout(t);
  }, [toast]);

  const appWindow = (
    <AppWindow app={shownApp} data={data} open={open} goHome={goHome}>
      {shownApp === "finances" && (
        <FinancesSection
          accounts={accounts} typed={accountsQuery ?? []} banks={banks} now={now.getTime()} setAccountRemoved={setAccountRemoved}
          takenOff={(name, how, putBack) => setToast({ key: Date.now(), app: "finances", name, text: how, undo: putBack })}
          financeFiles={financeFiles} upsertAccount={upsertAccount} generateUploadUrl={generateUploadUrl} saveFinanceFile={saveFinanceFile} deleteFinanceFile={deleteFinanceFile}
          goals={<Goals goals={savingsGoals} addSavingsGoal={addSavingsGoal} updateSavingsGoal={updateSavingsGoal} deleteSavingsGoal={deleteSavingsGoal} />}
          money={<MoneyFlow events={allCalendarEvents} rules={moneyRules} today={dayKey} saveRule={saveMoneyRule} deleteRule={deleteMoneyRule} />}
        />
      )}
      {shownApp === "school"   && <SchoolSection courses={courses} upsertCourse={upsertCourse} schoolProgress={wgu} setSchoolProgress={setSchoolProgress} events={allCalendarEvents} today={dayKey} />}
      {shownApp === "fitness"  && <WorkoutsSection now={now} today={dayKey} sessions={sessions} plan={workoutSchedule} missedDays={workoutMissedDays} checkedIn={checkedInWeek} openCheckIn={() => open("checkin")} logWorkout={logWorkout} addMissedDay={addMissedDay} removeMissedDay={removeMissedDay} />}
      {shownApp === "reading"  && <ReadingSection books={books} upsertBook={upsertBook} keepCover={keepCover} />}
      {shownApp === "projects" && <ProjectsSection projects={projects} upsertProject={upsertProject} deleteProject={deleteProject} now={now.getTime()} />}
      {shownApp === "garage"   && <GarageSection leave={goHome} garage={garage} today={dayKey} isDark={isDark} open={app === "garage"} say={(text, undo) => setToast({ key: Date.now(), app: "garage", name: "Garage", text, undo })} />}
      {shownApp === "business" && <BusinessSection leave={goHome} all={business} today={dayKey} open={app === "business"} generateUploadUrl={generateUploadUrl} say={(text, undo) => setToast({ key: Date.now(), app: "business", name: "Business", text, undo })} />}
      {shownApp === "todos"    && <TodosSection isDark={isDark} todos={todos} toggleTodo={toggleTodo} updateTodo={updateTodo} deleteTodo={deleteTodo} reorderTodos={reorderTodos} addTodo={addTodo} setTodoMeta={setTodoMeta} dayKey={dayKey} />}
      {shownApp === "records"  && <RecordsSection isDark={isDark} documents={documents} generateUploadUrl={generateUploadUrl} saveDocument={saveDocument} updateDocument={updateDocument} deleteDocument={deleteDocument} />}
      {shownApp === "checkin"  && <CheckInView />}
      {shownApp === "calendar" && <CalendarView rules={moneyRules} openBank={() => open("finances")} onCheckIn={() => open("checkin")} />}
      {shownApp === "reminders" && (
        <div className="os-rem-app">
          <div>
            <section>
              <h2>Reminders ({reminders.length})</h2>
              <div className="os-rem-list">
                {reminders.map((r) => <ReminderRow key={r.id} item={r} open={open} />)}
              </div>
            </section>
            {/* The list is always the phone's dark surface, so the briefing on it is too. */}
            <div className="os-brief">
              <DailyBriefingPanel briefing={memberBriefing && { ...memberBriefing, workedOutToday: trained.includes(dayKey), workoutDaysLast30: workoutDays.filter(Boolean).length }} next={nextEvent} variant="full" />
            </div>
          </div>
        </div>
      )}
      {shownApp === "settings" && (
        <div className="os-set">
          <div className="os-set-me">
            <Avatar {...data.person} size={74} />
            <span><strong>Itwela</strong><em>Life dashboard</em></span>
          </div>
          <button type="button" onClick={() => setShowAvatarEditor(true)}>Profile photo <em>Change <ChevronRight size={17} /></em></button>
          <button type="button" onClick={toggleTheme}>Theme <em>{isDark ? <><Moon size={16} /> Night</> : <><Sun size={16} /> Day</>}</em></button>
          <button type="button" onClick={changePin}>PIN <em>Change <ChevronRight size={17} /></em></button>
          <button type="button" onClick={lock}>Lock now <em><ChevronRight size={17} /></em></button>
          <button type="button" onClick={() => void leave()}>Sign out <em><ChevronRight size={17} /></em></button>
          {signOutFailed && <p role="alert" style={{ color: "var(--os-bad)" }}>{SIGN_OUT_FAILED}</p>}
          <ConnectedAIs now={now.getTime()} />
          <p>
            Laptop wallpapers from Unsplash: downtown Miami by <a href="https://unsplash.com/photos/-oIZoJtD0Ac" target="_blank" rel="noopener noreferrer">Austin Hervias</a> by day
            and <a href="https://unsplash.com/photos/SHMLtIv2dDQ" target="_blank" rel="noopener noreferrer">Rolando Yera</a> at dusk.
            A project without a picture of its own gets an Unsplash photo, with its photographer&apos;s name in Projects.
            Holiday photos, darkened and cropped: {HOLIDAY_PHOTOS.map(([name, by, page, licence], i) => <Fragment key={name}>{i > 0 && ", "}{name} by <a href={`https://commons.wikimedia.org/wiki/File:${page}`} target="_blank" rel="noopener noreferrer">{by}</a> (<a href={`https://creativecommons.org/licenses/by/${licence}/`} target="_blank" rel="noopener noreferrer">CC BY {licence}</a>)</Fragment>)}.
            The rest are in the public domain, from Rawpixel, StockSnap, the Smithsonian, the White House and US Customs and Border Protection.
            Class icons from <a href="https://phosphoricons.com" target="_blank" rel="noopener noreferrer">Phosphor Icons</a>, and book covers from <a href="https://openlibrary.org" target="_blank" rel="noopener noreferrer">Open Library</a> and Apple Books.
            The street outside the Garage is a photo by <a href="https://polyhaven.com/a/wide_street_02" target="_blank" rel="noopener noreferrer">Sergej Majboroda</a> from Poly Haven, in the public domain.
            The maps in Business are drawn from <a href="https://www.naturalearthdata.com" target="_blank" rel="noopener noreferrer">Natural Earth</a>, in the public domain. Its phone photo is &ldquo;<a href="https://commons.wikimedia.org/wiki/File:Back_camera_of_iPhone_15_Pro.jpg" target="_blank" rel="noopener noreferrer">Back camera of iPhone 15 Pro</a>&rdquo; by Kyu3 (<a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener noreferrer">CC BY-SA 4.0</a>), cropped.
            {BODIES.map(({ credit: c }) => c && <Fragment key={c.link}> Its car is &ldquo;<a href={c.link} target="_blank" rel="noopener noreferrer">{c.title}</a>&rdquo; by {c.by} (<a href={c.licenceLink} target="_blank" rel="noopener noreferrer">{c.licence}</a>), {c.changes}.</Fragment>)}
          </p>
        </div>
      )}
      {showAvatarEditor && (
        <AvatarEditor
          isDark={isDark}
          currentUrl={profile?.avatarUrl ?? null}
          currentScale={profile?.scale ?? 1}
          currentTx={profile?.tx ?? 0}
          currentTy={profile?.ty ?? 0}
          generateUploadUrl={generateUploadUrl}
          setAvatar={setAvatar}
          updateAvatarTransform={updateAvatarTransform}
          onClose={() => setShowAvatarEditor(false)}
        />
      )}
    </AppWindow>
  );

  const overlay = (
    <>
      {cashOpen && <div className="bk-skin"><CashForm account={cashAccount} save={upsertAccount} close={() => setCashOpen(false)} /></div>}
      {toast && (
        <div className="os-toast" role="status" key={toast.key}>
          <AppIcon id={toast.app} size={30} />
          <span><strong>{toast.name}</strong> {toast.text}</span>
          {toast.undo && <button type="button" onClick={() => { toast.undo?.(); setToast(null); }}>Undo</button>}
        </div>
      )}
    </>
  );

  return (
    <MoneyShown.Provider value={money}>
      {isLaptop === true && <Laptop data={data} app={app} open={open} goHome={goHome} isDark={isDark} toggleTheme={toggleTheme} lock={lock} searchRef={searchRef} prompts={up ? prompts : []} window={appWindow} overlay={overlay} />}
      {isLaptop === false && <Phone data={data} app={app} open={open} window={appWindow} overlay={overlay} />}
    </MoneyShown.Provider>
  );
}
