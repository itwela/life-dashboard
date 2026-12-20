"use client";

import { useState, useEffect, useMemo, useRef } from "react";
import { useQuery, useMutation, useAction } from "convex/react";
import { SIGN_OUT_FAILED, useSignOut } from "../useSignOut";
import { api } from "../../convex/_generated/api";
import type { Doc } from "../../convex/_generated/dataModel";
import { prettyTime } from "../../convex/memberLogic";
import { ChevronRight, Moon, Sun } from "lucide-react";
import SchoolSection from "./components/SchoolSection";
import FinancesSection from "./components/FinancesSection";
import ReadingSection from "./components/ReadingSection";
import WorkoutsSection from "./components/WorkoutsSection";
import ContentSection from "./components/ContentSection";
import ProjectsSection from "./components/ProjectsSection";
import TodosSection from "./components/TodosSection";
import RecordsSection from "./components/RecordsSection";
import AvatarEditor from "./components/AvatarEditor";
import AIAssistant, { useGardenLog } from "./components/AIAssistant";
import CheckInView from "./components/CheckInView";
import CalendarView from "@/components/CalendarView";
import { JobLeadsFeed } from "@/components/JobLeadsFeed";
import DailyBriefingPanel from "./components/DailyBriefingPanel";
import ScheduleMemberPanel from "./members/schedule/ScheduleMemberPanel";
import TodosMemberPanel from "./members/todos/TodosMemberPanel";
import CheckinMemberPanel from "./members/checkin/CheckinMemberPanel";
import SavingsGoalsSection, { formatDollars, savingsProgress } from "./components/SavingsGoalsSection";
import { APP, APPS, AppIcon, type AppId } from "./os/apps";
import { dayKeyOf, useClock, useIsLaptop, useShortcuts } from "./os/hooks";
import Laptop, { type Prompt } from "./os/Laptop";
import LockScreen from "./os/LockScreen";
import Phone from "./os/Phone";
import { ReminderRow } from "./os/widgets";
import AppWindow from "./os/Window";
import { Avatar } from "./os/ui";
import type { GaugeStat, HomeData, Reminder, TodayEvent } from "./os/types";
import "./os/os.css";

// ── Constants ─────────────────────────────────────────────────────────────────

const WGU_DEFAULTS = { totalCU: 0, earnedCU: 0, activeCount: 0, termsCompleted: 0, termsTotal: 0 };
// The three assistants share one app, switched by these tabs.
type MemberTab = "schedule" | "todos" | "checkin";
const MEMBER_TABS: { tab: MemberTab; label: string }[] = [
  { tab: "schedule", label: "Schedule" },
  { tab: "todos", label: "To-Do" },
  { tab: "checkin", label: "Check-In" },
];

/** How long the sign-in screen stays up at most if a query is slow to answer. */
const MAX_LOADING_MS = 6000;
const MIN_LOADING_MS = 1100;

// ── Main page ─────────────────────────────────────────────────────────────────

export default function DashboardPage() {
  const [isDark, setIsDark] = useState(true);
  const [app, setApp] = useState<AppId | null>(null);
  // The window slides away with its contents, so it keeps the last app it showed.
  const [lastApp, setLastApp] = useState<AppId>("reminders");
  if (app !== null && app !== lastApp) setLastApp(app);
  const shownApp = app ?? lastApp;
  const [memberTab, setMemberTab] = useState<MemberTab>("schedule");
  const [showAvatarEditor, setShowAvatarEditor] = useState(false);
  const [screen, setScreen] = useState<"loading" | "locked" | "open">("loading");
  const [toast, setToast] = useState<{ key: number; app: AppId; name: string; text: string; undo?: () => void } | null>(null);
  const isLaptop = useIsLaptop();
  const now = useClock();
  const searchRef = useRef<HTMLInputElement>(null);
  const gardenLog = useGardenLog();
  const { leave, failed: signOutFailed } = useSignOut();
  const [netWorthHidden, setNetWorthHidden] = useState(true);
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
  const accounts          = accountsQuery ?? [];
  const financeFiles      = useQuery(api.dashboard.getFinanceFiles)       ?? [];
  const courses           = useQuery(api.dashboard.getCourses)            ?? [];
  const schoolProgress    = useQuery(api.dashboard.getSchoolProgress);
  const books             = useQuery(api.dashboard.getBooks)              ?? [];
  const workouts          = useQuery(api.dashboard.getWorkouts)           ?? [];
  const workoutSchedule   = useQuery(api.dashboard.getWorkoutSchedule)    ?? [1, 3, 5];
  const workoutMissedDays = useQuery(api.dashboard.getWorkoutMissedDays)  ?? [];
  const contentPosts      = useQuery(api.dashboard.getContentPosts)       ?? [];
  const projects          = useQuery(api.dashboard.getProjects)           ?? [];
  const todos             = todosQuery ?? [];
  const jobLeads          = useQuery(api.jobLeads.list, {})               ?? [];
  const documents         = useQuery(api.dashboard.getDocuments)          ?? [];
  const profile           = useQuery(api.dashboard.getProfile);
  const savingsGoals      = useQuery(api.savingsGoals.getSavingsGoals)   ?? [];

  // ── Assistant members ──
  const allCalendarEvents = useQuery(api.dashboard.getCalendarEvents)     ?? [];
  const routines          = useQuery(api.memberData.getRoutines)          ?? [];
  const recurringEvents   = useQuery(api.memberData.getRecurringEvents)   ?? [];
  const checkInBoard      = useQuery(api.memberData.getCheckInBoard, { today: dayKey });
  const memberBriefing    = useQuery(api.memberData.getBriefing, { today: dayKey });

  const upsertAccount     = useMutation(api.dashboard.upsertAccount);
  const generateUploadUrl = useMutation(api.dashboard.generateUploadUrl);
  const saveFinanceFile   = useMutation(api.dashboard.saveFinanceFile);
  const deleteFinanceFile = useMutation(api.dashboard.deleteFinanceFile);
  const upsertCourse      = useMutation(api.dashboard.upsertCourse);
  const setSchoolProgress = useMutation(api.dashboard.setSchoolProgress);
  const upsertBook        = useMutation(api.dashboard.upsertBook);
  const logWorkout        = useMutation(api.dashboard.logWorkout);
  const addMissedDay      = useMutation(api.dashboard.addMissedDay);
  const removeMissedDay   = useMutation(api.dashboard.removeMissedDay);
  const addContentPost    = useMutation(api.dashboard.addContentPost);
  const updateContentPost = useMutation(api.dashboard.updateContentPost);
  const expandContentIdea = useAction(api.aiAssistant.expandContentIdea);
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

  // ── Assistant member mutations ──
  const addTodoDetailed     = useMutation(api.memberData.addTodoDetailed);
  const setTodoDoneDetailed = useMutation(api.memberData.setTodoDoneDetailed);
  const setTodoMeta         = useMutation(api.memberData.setTodoMeta);
  const logRoutinesToToday  = useMutation(api.memberData.logRoutinesToToday);
  const setRoutineActive    = useMutation(api.memberData.setRoutineActive);
  const deleteRoutine       = useMutation(api.memberData.deleteRoutine);
  const saveCheckInRoutine  = useMutation(api.memberData.saveCheckInRoutine);
  const materializeRecurring = useMutation(api.memberData.materializeRecurring);

  /**
   * Extend every active weekly series by six months from today. Idempotent —
   * already-materialized occurrences are skipped server-side, so tapping this
   * twice is harmless.
   */
  const extendRecurring = async () => {
    const from = new Date();
    from.setHours(0, 0, 0, 0);
    const to = new Date(from);
    to.setMonth(to.getMonth() + 6);
    const iso = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    await materializeRecurring({ from: iso(from), to: iso(to) });
  };

  // ── Derived data ──
  const financesCash        = accounts.filter(a => a.type==="checking"||a.type==="savings").reduce((s,a)=>s+a.balance,0);
  const financesInvestments = accounts.filter(a=>a.type==="investment").reduce((s,a)=>s+a.balance,0);
  const financesDebt        = accounts.filter(a=>a.type==="debt").reduce((s,a)=>s+a.balance,0);
  const netWorth            = financesCash + financesInvestments - financesDebt + accounts.filter(a=>a.type==="other").reduce((s,a)=>s+a.balance,0);
  const earnedCU            = courses.filter(c=>c.status==="completed").reduce((s,c)=>s+c.creditUnits,0);
  const activeCourseCount   = courses.filter(c=>c.status==="in_progress").length;
  const completedCourseCount = courses.filter(c=>c.status==="completed").length;
  const booksRead           = books.filter(b=>b.status==="completed").length;
  const booksReading        = books.filter(b=>b.status==="reading").length;
  const booksQueued         = books.filter(b=>b.status==="want_to_read").length;
  const ideas               = contentPosts.filter(p=>p.status==="idea").length;
  const inProgressContent   = contentPosts.filter(p=>p.status==="in_progress").length;
  const published           = contentPosts.filter(p=>p.status==="published").length;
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

  // Workout days come from FuelLog (where Itwela actually logs sessions) merged with any
  // locally-logged dashboard workouts. FuelLog is fetched once on mount via a server-side
  // action so the API key stays off the client.
  const getFuelWorkoutDays = useAction(api.fuel.getWorkoutDays);
  const [fuelWorkoutDays, setFuelWorkoutDays] = useState<string[]>([]);
  useEffect(() => {
    getFuelWorkoutDays({})
      .then((r) => setFuelWorkoutDays(r.days))
      .catch(() => setFuelWorkoutDays([]));
  }, [getFuelWorkoutDays]);

  const workedOutDays = useMemo(() => {
    const set = new Set<number>();
    for (const w of workouts) { const d=new Date(w.date); d.setHours(0,0,0,0); set.add(d.getTime()); }
    for (const iso of fuelWorkoutDays) { const d=new Date(iso+"T12:00:00"); d.setHours(0,0,0,0); set.add(d.getTime()); }
    return set;
  }, [workouts, fuelWorkoutDays]);

  let streak = 0;
  for (let i=0; i<365; i++) {
    const check = new Date(todayStart); check.setDate(todayStart.getDate()-i);
    if (workedOutDays.has(check.getTime())) streak++;
    else break;
  }

  const fmt = (n: number) =>
    new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",notation:"compact",maximumFractionDigits:0}).format(n);

  const activeJobLeads    = jobLeads.filter((l) => !l.archived);
  const sortedJobLeads    = [...activeJobLeads].sort((a, b) => b.updatedAt - a.updatedAt);
  const mostRecentLead    = sortedJobLeads[0];
  const RECENT_MS         = 14 * 24 * 60 * 60 * 1000;
  const recentSentLeads   = activeJobLeads.filter(
    (l) => (l.status === "sent" || l.status === "followed_up") && Date.now() - l.updatedAt < RECENT_MS
  ).length;
  const recentRepliedLeads = activeJobLeads.filter(
    (l) => l.status === "replied" && Date.now() - l.updatedAt < RECENT_MS
  ).length;

  // ── Derived assistant-member data ──
  // Today's calendar slice: an event belongs to today if its start date is today,
  // or if a multi-day span (date → endDate) covers today. Done events are kept —
  // the Schedule panel strikes them through rather than hiding them.
  const todaysEvents = useMemo(() => allCalendarEvents.filter((e) => {
    if (e.date === dayKey) return true;
    return !!e.endDate && e.endDate > e.date && e.date < dayKey && dayKey <= e.endDate;
  }), [allCalendarEvents, dayKey]);

  // ── Home screen ──
  const daysAgo = (n: number) => { const d = new Date(todayStart); d.setDate(d.getDate() - n); return d; };
  const workoutDays = Array.from({ length: 30 }, (_, i) => workedOutDays.has(daysAgo(29 - i).getTime()));
  const workoutsThisWeek = Array.from({ length: todayStart.getDay() + 1 }, (_, i) => workedOutDays.has(daysAgo(i).getTime())).filter(Boolean).length;
  const checkedInDates = new Set((checkInBoard?.checkIns ?? []).map((c) => c.date));
  const checkInsThisWeek = Array.from({ length: 7 }, (_, i) => checkedInDates.has(dayKeyOf(daysAgo(i)))).filter(Boolean).length;
  const checkedInToday = checkedInDates.has(dayKey);

  const shortDay = (key: string) => new Date(`${key}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const minutesOf = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };

  const events: TodayEvent[] = todaysEvents
    .filter((e) => !e.done && e.status !== "done")
    .sort((a, b) => (a.startTime ?? "99").localeCompare(b.startTime ?? "99"))
    .map((e) => ({
      id: e._id,
      title: e.title,
      time: e.startTime ? prettyTime(e.startTime) : "All day",
      start: e.startTime ? minutesOf(e.startTime) : undefined,
      end: e.startTime && e.endTime ? minutesOf(e.endTime) : undefined,
      location: e.location,
    }));

  const reminders: Reminder[] = [
    ...todosOpen.filter((t) => t.dueDate && t.dueDate < dayKey).map((t) => ({ id: t._id, app: "todos" as AppId, title: t.text, detail: `Overdue since ${shortDay(t.dueDate!)}` })),
    ...todosOpen.filter((t) => t.dueDate === dayKey).map((t) => ({ id: t._id, app: "todos" as AppId, title: t.text, detail: "Due today" })),
    ...(checkInBoard && !checkedInToday ? [{ id: "checkin", app: "checkin" as AppId, title: "Check in", detail: checkInBoard.streak.current > 0 ? `Keep your ${checkInBoard.streak.current}-day streak going` : "Nothing logged today" }] : []),
    ...events.map((e) => ({ id: e.id, app: "calendar" as AppId, title: e.title, detail: e.location ? `${e.time}, ${e.location}` : e.time })),
  ];

  const nextGoal = savingsGoals.find((g) => g.target && g.current < g.target) ?? savingsGoals[0];
  const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
  const overdue = todosOpen.filter((t) => t.dueDate && t.dueDate < dayKey).length;

  const gauges: GaugeStat[] = [
    { app: "fitness", title: "Workouts", detail: workoutSchedule.length ? `${workoutsThisWeek} of ${workoutSchedule.length} this week` : `${workoutsThisWeek} this week`, value: workoutSchedule.length ? workoutsThisWeek / workoutSchedule.length : 0, color: "var(--os-pink)" },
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
    bank: { total: fmt(netWorth), cash: fmt(financesCash), invested: fmt(financesInvestments), debt: fmt(financesDebt), accounts: accounts.length, hidden: netWorthHidden, toggle: () => setNetWorthHidden((h) => !h) },
    gauges,
    workoutDays,
    goal: nextGoal ? {
      id: nextGoal._id,
      name: nextGoal.name,
      saved: formatDollars(nextGoal.current),
      left: nextGoal.target ? `${formatDollars(Math.max(0, nextGoal.target - nextGoal.current))} to go` : null,
      pct: savingsProgress(nextGoal.current, nextGoal.target),
      count: savingsGoals.length,
    } : null,
    previews: {
      checkin: checkedInToday ? "Logged today" : "Nothing logged today",
      calendar: events[0] ? `${events[0].time}: ${events[0].title}` : "Nothing planned today",
      todos: overdue > 0 ? `${todosOpen.length} open, ${overdue} overdue` : `${todosOpen.length} open, ${todosDone} done`,
      finances: plural(accounts.length, "account"),
      fitness: streak > 0 ? `${streak}-day streak` : `${workoutDays.filter(Boolean).length} workouts in 30 days`,
      school: `${wguPct}%, ${activeCourseCount} active, ${completedCourseCount} done`,
      reading: `${booksReading} open, ${booksQueued} queued, ${booksRead} read`,
      projects: `${activeProjects} active, ${shippedProjects} shipped`,
      content: [ideas && plural(ideas, "idea"), inProgressContent && `${inProgressContent} in progress`, published && `${published} published`].filter(Boolean).join(", ") || "No ideas yet",
      leads: mostRecentLead ? `${activeJobLeads.length} active, latest ${mostRecentLead.company}` : "No active leads",
      savings: savingsGoals.length ? plural(savingsGoals.length, "goal") : "No goals yet",
      records: `${documents.length} on file`,
      team: `${events.length} on today's schedule`,
      garden: gardenLog.messages.at(-1)?.text ?? "Log anything in plain words",
      reminders: reminders.length ? plural(reminders.length, "notification") : "Nothing waiting",
      settings: isDark ? "Night" : "Day",
    },
    dots: {
      reminders: reminders.length > 0,
      todos: overdue > 0,
      checkin: !!checkInBoard && !checkedInToday,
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
    ? [{ label: "Next app", keyText: "]", run: () => step(1) }, { label: "Check in", keyText: "C", run: () => open("checkin") }, { label: "Search", keyText: "/", run: search }]
    : [{ label: "Previous app", keyText: "[", run: () => step(-1) }, { label: "Next app", keyText: "]", run: () => step(1) }, { label: "Search", keyText: "/", run: search }, { label: "Home", keyText: "esc", run: goHome }];
  useShortcuts({ "[": () => step(-1), "]": () => step(1), "/": search, c: () => open("checkin"), Escape: goHome }, screen === "open" && isLaptop === true && !showAvatarEditor);

  // ── Theme ── the choice is remembered on this device
  useEffect(() => {
    if (localStorage.getItem("dashboard-theme") === "day") setIsDark(false);
  }, []);
  const toggleTheme = () => setIsDark((dark) => {
    localStorage.setItem("dashboard-theme", dark ? "day" : "night");
    return !dark;
  });

  // ── Sign-in screen ── covers the first load, so nothing pops in half filled
  const loaded = accountsQuery !== undefined && todosQuery !== undefined && checkInBoard !== undefined && profile !== undefined && isLaptop !== null;
  useEffect(() => {
    if (screen !== "loading") return;
    const wait = loaded ? Math.max(0, MIN_LOADING_MS - performance.now()) : MAX_LOADING_MS;
    const t = window.setTimeout(() => setScreen("open"), wait);
    return () => window.clearTimeout(t);
  }, [loaded, screen]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 6000);
    return () => window.clearTimeout(t);
  }, [toast]);

  const tabs = shownApp === "team" && (
    <div className="os-tabs" role="tablist">
      {MEMBER_TABS.map((t) => (
        <button type="button" key={t.tab} role="tab" aria-selected={memberTab === t.tab} onClick={() => setMemberTab(t.tab)}>{t.label}</button>
      ))}
    </div>
  );

  const appWindow = (
    <AppWindow app={shownApp} data={data} open={open} goHome={goHome} tabs={tabs}>
      {shownApp === "finances" && <FinancesSection isDark={isDark} accounts={accounts} financeFiles={financeFiles} upsertAccount={upsertAccount} generateUploadUrl={generateUploadUrl} saveFinanceFile={saveFinanceFile} deleteFinanceFile={deleteFinanceFile} />}
      {shownApp === "school"   && <SchoolSection isDark={isDark} courses={courses} upsertCourse={upsertCourse} schoolProgress={wgu} setSchoolProgress={setSchoolProgress} />}
      {shownApp === "fitness"  && <WorkoutsSection isDark={isDark} workouts={workouts} logWorkout={logWorkout} workoutSchedule={workoutSchedule} workoutMissedDays={workoutMissedDays} addMissedDay={addMissedDay} removeMissedDay={removeMissedDay} />}
      {shownApp === "reading"  && <ReadingSection isDark={isDark} books={books} upsertBook={upsertBook} />}
      {shownApp === "projects" && <ProjectsSection isDark={isDark} projects={projects} upsertProject={upsertProject} deleteProject={deleteProject} />}
      {shownApp === "content"  && <ContentSection isDark={isDark} posts={contentPosts} addContentPost={addContentPost} updateContentPost={updateContentPost} expandContentIdea={expandContentIdea} />}
      {shownApp === "todos"    && <TodosSection isDark={isDark} todos={todos} toggleTodo={toggleTodo} updateTodo={updateTodo} deleteTodo={deleteTodo} reorderTodos={reorderTodos} />}
      {shownApp === "leads"    && <JobLeadsFeed isDark={isDark} />}
      {shownApp === "records"  && <RecordsSection isDark={isDark} documents={documents} generateUploadUrl={generateUploadUrl} saveDocument={saveDocument} updateDocument={updateDocument} deleteDocument={deleteDocument} />}
      {shownApp === "savings"  && <SavingsGoalsSection isDark={isDark} goals={savingsGoals} addSavingsGoal={addSavingsGoal} updateSavingsGoal={updateSavingsGoal} deleteSavingsGoal={deleteSavingsGoal} />}
      {shownApp === "checkin"  && <CheckInView />}
      {shownApp === "calendar" && <CalendarView onCheckIn={() => open("checkin")} />}
      {shownApp === "garden"   && <AIAssistant log={gardenLog} />}
      {shownApp === "team" && memberTab === "schedule" && (
        <ScheduleMemberPanel
          dayKey={dayKey}
          isDark={isDark}
          events={todaysEvents}
          routines={routines}
          recurringEvents={recurringEvents}
          onExtendRecurring={extendRecurring}
          logRoutinesToToday={logRoutinesToToday}
          setRoutineActive={setRoutineActive}
          deleteRoutine={deleteRoutine}
          onAddEvent={() => open("calendar")}
        />
      )}
      {shownApp === "team" && memberTab === "todos" && (
        <TodosMemberPanel
          dayKey={dayKey}
          isDark={isDark}
          todos={todos}
          addTodoDetailed={addTodoDetailed}
          setTodoDone={setTodoDoneDetailed}
          setTodoMeta={setTodoMeta}
          deleteTodo={deleteTodo}
        />
      )}
      {shownApp === "team" && memberTab === "checkin" && (
        <CheckinMemberPanel
          dayKey={dayKey}
          isDark={isDark}
          // The board keys check-ins by date (mutations take a date, not an
          // id), so `_id` is not a real Id<"checkIns">. The panel only reads
          // it as a React list key, so the assertion is display-only.
          checkIns={(checkInBoard?.checkIns ?? []) as unknown as Doc<"checkIns">[]}
          streak={checkInBoard?.streak ?? { current: 0, longest: 0, status: "no_history" }}
          routine={checkInBoard?.routine ?? { morningTime: "08:00", afternoonTime: "14:00", nightTime: "21:00", nudgesEnabled: true }}
          briefing={memberBriefing}
          saveCheckInRoutine={saveCheckInRoutine}
          onOpenCheckIn={() => open("checkin")}
        />
      )}
      {shownApp === "reminders" && (
        <div className="os-rem-app">
          <div>
            <h2>Reminders ({reminders.length})</h2>
            <div className="os-rem-list">
              {reminders.map((r) => <ReminderRow key={r.id} item={r} open={open} />)}
            </div>
            {/* The list is always the phone's dark surface, so the briefing on it is too. */}
            <div className="os-brief">
              <DailyBriefingPanel briefing={memberBriefing} variant="full" />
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
          <button type="button" onClick={() => setNetWorthHidden((h) => !h)}>Balance on the home screen <em>{netWorthHidden ? "Hidden" : "Shown"}</em></button>
          <button type="button" onClick={() => setScreen("locked")}>Lock screen <em><ChevronRight size={17} /></em></button>
          <button type="button" onClick={() => void leave()}>Sign out <em><ChevronRight size={17} /></em></button>
          {signOutFailed && <p role="alert" className="text-sm" style={{ color: "var(--os-bad)" }}>{SIGN_OUT_FAILED}</p>}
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
      {toast && (
        <div className="os-toast" role="status" key={toast.key}>
          <AppIcon id={toast.app} size={30} />
          <span><strong>{toast.name}</strong> {toast.text}</span>
          {toast.undo && <button type="button" onClick={() => { toast.undo?.(); setToast(null); }}>Undo</button>}
        </div>
      )}
      <LockScreen person={data.person} state={screen} onUnlock={() => setScreen("open")} />
    </>
  );

  return (
    <div className="os" data-theme={isDark ? "night" : "day"} aria-label={app ? APP[app].name : "Life dashboard"}>
      {isLaptop === null && overlay}
      {isLaptop === true && (
        <Laptop data={data} app={app} open={open} goHome={goHome} isDark={isDark} toggleTheme={toggleTheme} lock={() => setScreen("locked")} searchRef={searchRef} prompts={screen === "open" ? prompts : []} window={appWindow} overlay={overlay} />
      )}
      {isLaptop === false && <Phone data={data} app={app} open={open} window={appWindow} overlay={overlay} />}
    </div>
  );
}
