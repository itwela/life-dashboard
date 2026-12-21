"use client";

import { AppPanel } from "@/app/dashboard/os/ui";
import { useEffect, useRef, useState } from "react";
import { Clapperboard, FileText, Music, Shapes, X } from "lucide-react";
import { Doc, Id } from "../../../convex/_generated/dataModel";
import AddModal, { FormField, FormInput, FormSelect, FormTextarea } from "./AddModal";

const ACCENT = "#1497ab";

interface Props {
  posts: Doc<"contentPosts">[];
  addContentPost: (args: { title: string; platform: string; type: "beat" | "video" | "article" | "other"; status: "idea" | "in_progress" | "published" }) => Promise<unknown>;
  updateContentPost: (args: { id: Id<"contentPosts">; status: "idea" | "in_progress" | "published"; publishedDate?: number; title?: string; notes?: string }) => Promise<unknown>;
  expandContentIdea: (args: { title: string; platform: string; type: string; brainstorm: string }) => Promise<{ ok: true; betterTitle: string; plan: string } | { ok: false; error: string }>;
  isDark?: boolean;
}

const statusColors = {
  idea:        { label: "Idea",        color: "var(--os-ink-2)", bg: "rgba(148,163,184,0.12)" },
  in_progress: { label: "In Progress", color: "var(--os-info)", bg: "rgba(34,211,238,0.12)" },
  published:   { label: "Published",   color: "var(--os-good)", bg: "rgba(74,222,128,0.12)" },
};

const typeIcons = { beat: <Music size={16} />, video: <Clapperboard size={16} />, article: <FileText size={16} />, other: <Shapes size={16} /> };

const platformColors: Record<string, string> = {
  youtube: "#ff4444", instagram: "#e1306c", twitter: "#1da1f2", tiktok: "#69c9d0",
  x: "#e7e9ea", linkedin: "#0a66c2", spotify: "#1db954", soundcloud: "#ff5500",
  medium: "#00ab6c", substack: "#ff6719", other: "var(--os-ink-2)",
};

export default function ContentSection({ posts, addContentPost, updateContentPost, expandContentIdea, isDark = true }: Props) {
  const [addOpen, setAddOpen]         = useState(false);
  const [editOpen, setEditOpen]       = useState(false);
  const [viewOpen, setViewOpen]       = useState(false);
  const [editingPost, setEditingPost] = useState<Doc<"contentPosts"> | null>(null);
  const [viewingPost, setViewingPost] = useState<Doc<"contentPosts"> | null>(null);

  // Add form
  const [title, setTitle]       = useState("");
  const [platform, setPlatform] = useState("");
  const [type, setType]         = useState<"beat" | "video" | "article" | "other">("video");
  const [status, setStatus]     = useState<"idea" | "in_progress" | "published">("idea");

  // Edit form
  const [editTitle, setEditTitle]   = useState("");
  const [editNotes, setEditNotes]   = useState("");
  const [editStatus, setEditStatus] = useState<"idea" | "in_progress" | "published">("idea");

  // Brainstorm
  const [brainstorm, setBrainstorm] = useState("");
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError]     = useState("");
  const [addError, setAddError]     = useState("");
  const addSession = useRef(0);
  const savingAdd = useRef<number | null>(null);
  // The add form as it is now, for a save that finishes later.
  const addForm = useRef({ title: "", platform: "", type: "video", status: "idea" });
  // Which save of each post is the latest. Only that one's failure may bring text back.
  const editRevision = useRef(new Map<string, number>());
  const editForm = useRef({ title: "", notes: "", status: "idea" });
  // About a save that failed after its dialog was gone.
  const [notice, setNotice] = useState("");
  // Edits that did not save, by post, so opening the post again brings them back.
  const unsaved = useRef(new Map<string, { title: string; notes: string; status: Doc<"contentPosts">["status"] }>());
  // Which opening of the editor a reply belongs to. A late one must not land on another post.
  const editSession = useRef(0);

  const textMain  = "text-[var(--os-ink)]";
  const text80    = "text-[var(--os-ink)]";
  const text75    = "text-[var(--os-ink)]";
  const text50    = "text-[var(--os-ink-2)]";
  const text40    = "text-[var(--os-ink-2)]";
  const text35    = "text-[var(--os-ink-2)]";
  const text30    = "text-[var(--os-ink-2)]";
  const text25    = "text-[var(--os-ink-2)]";
  const softFill  = "var(--os-card)";
  const softBorder = "1px solid var(--os-line)";
  const editBtnCls = isDark
    ? { color: "rgba(255,255,255,0.5)", background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.1)" }
    : { color: "rgba(0,0,0,0.5)", background: "rgba(0,0,0,0.04)", border: "1px solid rgba(0,0,0,0.1)" };
  const detailBorder = "border-b border-[var(--os-line)]";
  const detailBorderT = "border-t border-[var(--os-line)]";
  const closeBtnCls = "text-[var(--os-ink-2)] hover:text-[var(--os-ink)] hover:bg-[var(--os-line)]";

  const ideas      = posts.filter((p) => p.status === "idea").length;
  const inProgress = posts.filter((p) => p.status === "in_progress").length;
  const published  = posts.filter((p) => p.status === "published").length;

  const recent = [...posts].sort((a, b) => b._creationTime - a._creationTime);

  useEffect(() => {
    addForm.current = { title, platform, type, status };
  }, [title, platform, type, status]);
  useEffect(() => {
    editForm.current = { title: editTitle, notes: editNotes, status: editStatus };
  }, [editTitle, editNotes, editStatus]);

  function openAdd() {
    addSession.current++;
    setNotice("");
    setAddOpen(true); setAddError(""); setTitle(""); setPlatform(""); setType("video"); setStatus("idea");
  }

  async function handleAdd() {
    const session = addSession.current;
    if (!title.trim() || savingAdd.current === session) return;
    savingAdd.current = session;
    setAddError("");
    const sent = { title: title.trim(), platform: platform || "Other", type, status };
    try {
      await addContentPost(sent);
      // Another one may be half typed by now. Saving this one must not close or clear it.
      const form = addForm.current;
      if (session !== addSession.current) return;
      if (form.title.trim() === sent.title && (form.platform || "Other") === sent.platform && form.type === sent.type && form.status === sent.status) setAddOpen(false);
      else setAddError(`Saved "${sent.title}". What you changed since is still here: Save adds it as a new post.`);
    } catch {
      if (session === addSession.current) {
        setAddOpen(true);
        setAddError("That didn't save. Try again.");
      } else setNotice(`"${title.trim()}" didn't save. Add it again.`);
    } finally {
      if (savingAdd.current === session) savingAdd.current = null;
    }
  }

  function openView(p: Doc<"contentPosts">) {
    setViewingPost(p);
    setViewOpen(true);
  }

  function openEdit(p: Doc<"contentPosts">) {
    editSession.current++;
    setGenerating(false);
    setEditingPost(p);
    const draft = unsaved.current.get(p._id);
    setEditTitle(draft?.title ?? p.title);
    setEditNotes(draft?.notes ?? p.notes ?? "");
    setEditStatus(draft?.status ?? p.status);
    setBrainstorm("");
    setGenError("");
    setEditOpen(true);
  }

  async function handleEdit() {
    if (!editingPost) return;
    const session = editSession.current;
    setGenError("");
    setNotice("");
    unsaved.current.delete(editingPost._id);
    const revision = (editRevision.current.get(editingPost._id) ?? 0) + 1;
    editRevision.current.set(editingPost._id, revision);
    try {
      await updateContentPost({
        id: editingPost._id,
        status: editStatus,
        publishedDate: editStatus === "published" ? Date.now() : undefined,
        title: editTitle.trim() || editingPost.title,
        notes: editNotes,
      });
      // Another post may be open by now, or this one typed into: neither gets closed.
      const now = editForm.current;
      if (session !== editSession.current) return;
      if (now.title === editTitle && now.notes === editNotes && now.status === editStatus) setEditOpen(false);
      else setGenError("Saved what you had. Your newer changes aren't saved yet.");
    } catch {
      if (editRevision.current.get(editingPost._id) !== revision) return;
      if (session !== editSession.current) {
        unsaved.current.set(editingPost._id, { title: editTitle, notes: editNotes, status: editStatus });
        setNotice(`"${editingPost.title}" didn't save. Open it again to get your changes back.`);
        return;
      }
      setEditOpen(true);
      setGenError("That didn't save. Try again.");
    }
  }

  async function handleGenerate() {
    if (!editingPost || !brainstorm.trim()) return;
    const session = editSession.current;
    const stale = () => session !== editSession.current;
    setGenerating(true);
    setGenError("");
    try {
      const result = await expandContentIdea({
        title: editTitle || editingPost.title,
        platform: editingPost.platform,
        type: editingPost.type,
        brainstorm: brainstorm.trim(),
      });
      if (stale()) return;
      if (!result.ok) { setGenError(result.error); return; }
      // Anything typed during the wait stays.
      setEditTitle((now) => (now === editTitle ? result.betterTitle : now));
      setEditNotes((now) => (now === editNotes ? result.plan : `${now}\n\n${result.plan}`));
      setBrainstorm((now) => (now === brainstorm ? "" : now));
    } catch {
      if (!stale()) setGenError("Failed to generate. Try again.");
    } finally {
      if (!stale()) setGenerating(false);
    }
  }

  const getPlatformColor = (pl: string) => platformColors[pl.toLowerCase()] ?? platformColors.other;

  return (
    <AppPanel
      note={`${ideas} idea${ideas === 1 ? "" : "s"}, ${inProgress} in progress, ${published} published`}
      actions={<button type="button" className="os-btn" onClick={openAdd}>Add content</button>}
    >
      {notice && <p role="alert" className="text-sm text-[var(--os-bad)]">{notice}</p>}
      {/* 2-col layout */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:flex-1 md:min-h-0">

        {/* Left: stats */}
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-1 gap-3">
            {[
              { label: "Ideas",       value: ideas,      color: "var(--os-ink-2)", sub: "waiting to be made" },
              { label: "In Progress", value: inProgress, color: ACCENT,     sub: "being built right now" },
              { label: "Published",   value: published,  color: "var(--os-good)",  sub: "shipped to the world" },
            ].map((s) => (
              <div key={s.label} className="rounded-xl p-4 flex items-center gap-4"
                style={{ background: `rgba(${s.color === "var(--os-ink-2)" ? "148,163,184" : s.color === ACCENT ? "34,211,238" : "74,222,128"},0.07)`, border: `1px solid color-mix(in srgb, ${s.color} 15%, transparent)` }}>
                <p className="text-3xl font-semibold" style={{ color: s.color }}>{s.value}</p>
                <div>
                  <p className={`text-sm font-semibold ${textMain}`}>{s.label}</p>
                  <p className={`text-xs ${text35}`}>{s.sub}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Right: content list */}
        <div className="flex flex-col min-h-0">
          <p className={`text-xs ${text40} uppercase tracking-wider mb-2 shrink-0`}>All Content</p>
          {posts.length === 0 ? (
            <div className="flex-1 flex items-center justify-center">
              <p className={`text-sm ${text25} text-center`}>No content yet. Start with an idea.</p>
            </div>
          ) : (
            <div className="md:flex-1 md:min-h-0 md:overflow-y-auto space-y-2 pr-1">
              {recent.map((p) => {
                const sm     = statusColors[p.status];
                const icon   = typeIcons[p.type];
                const pColor = getPlatformColor(p.platform);
                return (
                  <div key={p._id} className="os-post flex items-center gap-3 px-3 py-2.5 rounded-xl"
                    style={{ background: softFill, border: softBorder }}>
                    <span className="text-base shrink-0">{icon}</span>
                    <div className="flex-1 min-w-0">
                      <p className={`text-sm ${text80} truncate`}>{p.title}</p>
                      <div className="flex items-center gap-2 mt-0.5">
                        <span className="text-xs px-1.5 py-0.5 rounded-full" style={{ color: pColor, background: `color-mix(in srgb, ${pColor} 9%, transparent)` }}>{p.platform}</span>
                        {p.notes && <span className={`text-xs whitespace-nowrap ${text25}`}>· has plan</span>}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <span className="text-xs px-2.5 py-1 rounded-full whitespace-nowrap" style={{ color: sm.color, background: sm.bg }}>{sm.label}</span>
                      {p.notes && (
                        <button
                          type="button"
                          onClick={() => openView(p)}
                          className="ml-1 px-2 py-1 rounded-lg text-xs font-medium transition-colors"
                          style={{ color: ACCENT, background: "rgba(34,211,238,0.1)", border: "1px solid rgba(34,211,238,0.2)" }}
                        >
                          View
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openEdit(p)}
                        className="px-2 py-1 rounded-lg text-xs font-medium transition-colors"
                        style={editBtnCls}
                      >
                        Edit
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Detail View Modal */}
      {viewOpen && viewingPost && (
        <div
          data-os-dialog
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          onClick={(e) => e.target === e.currentTarget && setViewOpen(false)}
        >
          <div className="absolute inset-0 bg-black/55" />
          <div
            className="relative w-full max-w-xl rounded-2xl overflow-hidden shadow-2xl flex flex-col"
            style={{
              background: "var(--os-win)",
              border: "1px solid var(--os-line)",
              maxHeight: "100%",
            }}
          >

            {/* Header */}
            <div className={`px-6 py-4 flex items-start justify-between gap-4 shrink-0 ${detailBorder}`}>
              <div className="flex-1 min-w-0">
                <p className={`text-xs ${text40} uppercase tracking-wider mb-1`}>{viewingPost.type} · {viewingPost.platform}</p>
                <h2 className={`text-base font-bold ${textMain} leading-snug`}>{viewingPost.title}</h2>
                <span
                  className="inline-block mt-2 text-xs px-2.5 py-0.5 rounded-full"
                  style={{ color: statusColors[viewingPost.status].color, background: statusColors[viewingPost.status].bg }}
                >
                  {statusColors[viewingPost.status].label}
                </span>
              </div>
              <button
                onClick={() => setViewOpen(false)}
                className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors shrink-0 ${closeBtnCls}`}
                aria-label="Close"
              >
                <X size={17} />
              </button>
            </div>

            {/* Plan body */}
            <div className="flex-1 min-h-0 overflow-y-auto px-6 py-5">
              {viewingPost.notes ? (
                <div className="space-y-1">
                  {viewingPost.notes.split("\n").map((line, i) => {
                    const isSection = /^(HOOK|CORE MESSAGE|KEY POINTS|CALL TO ACTION|PERSONAL NOTES):?/.test(line.trim());
                    const isBullet  = line.trim().startsWith("- ");
                    if (!line.trim()) return <div key={i} className="h-2" />;
                    if (isSection) return (
                      <p key={i} className="text-sm font-semibold leading-relaxed mt-4 mb-1" style={{ color: ACCENT }}>
                        {line.replace(/:$/, "")}
                      </p>
                    );
                    if (isBullet) return (
                      <p key={i} className={`text-sm ${text75} pl-3 before:content-['·'] before:mr-2 ${"before:text-[var(--os-ink-2)]"}`}>
                        {line.replace(/^-\s*/, "")}
                      </p>
                    );
                    return <p key={i} className={`text-sm ${text80} leading-relaxed`}>{line}</p>;
                  })}
                </div>
              ) : (
                <p className={`text-sm ${text30} text-center py-8`}>No plan yet. Hit Edit to add one or generate with AI.</p>
              )}
            </div>

            {/* Footer */}
            <div className={`px-6 pb-5 pt-3 flex justify-end gap-3 shrink-0 ${detailBorderT}`}>
              <button
                onClick={() => setViewOpen(false)}
                className="os-btn"
                data-quiet
              >
                Close
              </button>
              <button
                onClick={() => { setViewOpen(false); openEdit(viewingPost); }}
                className="os-btn"
              >
                Edit
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Modal */}
      <AddModal title="Add Content" open={addOpen} onClose={() => setAddOpen(false)} onSubmit={handleAdd} accentColor={ACCENT} isDark={isDark}>
        <FormField label="Title" isDark={isDark}><FormInput value={title} onChange={setTitle} placeholder="e.g. How I Built My Wealth Dashboard" isDark={isDark} /></FormField>
        <FormField label="Platform" isDark={isDark}><FormInput value={platform} onChange={setPlatform} placeholder="YouTube, TikTok, LinkedIn..." isDark={isDark} /></FormField>
        <FormField label="Type" isDark={isDark}><FormSelect value={type} onChange={(v) => setType(v as typeof type)} options={[{ value: "beat", label: "Beat" }, { value: "video", label: "Video" }, { value: "article", label: "Article" }, { value: "other", label: "Other" }]} isDark={isDark} /></FormField>
        <FormField label="Status" isDark={isDark}><FormSelect value={status} onChange={(v) => setStatus(v as typeof status)} options={[{ value: "idea", label: "Idea" }, { value: "in_progress", label: "In Progress" }, { value: "published", label: "Published" }]} isDark={isDark} /></FormField>
        {addError && <p role="alert" className="text-xs text-[var(--os-bad)] mt-1">{addError}</p>}
      </AddModal>

      {/* Edit / Brainstorm Modal */}
      <AddModal title="Develop Idea" open={editOpen} onClose={() => setEditOpen(false)} onSubmit={handleEdit} accentColor={ACCENT} submitLabel="Save" size="lg" isDark={isDark}>
        {editingPost && (
          <>
            <FormField label="Title" isDark={isDark}>
              <FormInput value={editTitle} onChange={setEditTitle} placeholder="Give it a compelling title..." isDark={isDark} />
            </FormField>

            <FormField label="Status" isDark={isDark}>
              <FormSelect value={editStatus} onChange={(v) => setEditStatus(v as typeof editStatus)} options={[{ value: "idea", label: "Idea" }, { value: "in_progress", label: "In Progress" }, { value: "published", label: "Published" }]} isDark={isDark} />
            </FormField>

            <FormField label="Plan / Notes" isDark={isDark}>
              <FormTextarea
                value={editNotes}
                onChange={setEditNotes}
                placeholder="Your content plan will appear here after you generate it, or write one yourself..."
                rows={4}
                isDark={isDark}
              />
            </FormField>

            {/* Brainstorm section */}
            <div className={`pt-1 ${"border-t border-[var(--os-line)]"}`}>
              <p className={`text-xs ${text40} uppercase tracking-wider mb-3`}>Generate Plan with AI</p>
              <FormField label="Tell me about this idea" isDark={isDark}>
                <FormTextarea
                  value={brainstorm}
                  onChange={setBrainstorm}
                  placeholder="Just talk — what's this about? What happened? What do you want people to feel? The more you share, the better the plan..."
                  rows={3}
                  isDark={isDark}
                />
              </FormField>
              {genError && <p role="alert" className="text-xs text-[var(--os-bad)] mt-1">{genError}</p>}
              <button
                type="button"
                onClick={handleGenerate}
                disabled={generating || !brainstorm.trim()}
                className="mt-3 w-full py-2 rounded-xl text-sm font-semibold text-white transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                style={{
                  background: generating
                    ? "rgba(34,211,238,0.15)"
                    : "rgba(34,211,238,0.35)",
                  border: "1px solid rgba(34,211,238,0.4)",
                }}
              >
                {generating ? "Writing the plan…" : "Write a plan"}
              </button>
            </div>
          </>
        )}
      </AddModal>
    </AppPanel>
  );
}
