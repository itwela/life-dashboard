// components/JobLeadsFeed.tsx
"use client";

import { AppPanel } from "@/app/dashboard/os/ui";
import { useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Archive, ArchiveRestore, Search } from "lucide-react";

const ACCENT = "#2f8ac6";

const STATUS_LABELS: Record<string, string> = {
  pending_approval: "pending",
  sending: "sending",
  sent: "sent",
  followed_up: "followed up",
  replied: "replied",
  extracted: "listing",
  new: "new",
  promoted: "promoted",
  closed: "closed",
};

const STATUS_COLORS: Record<string, string> = {
  pending_approval: "var(--os-warn)",
  sending: "#3b82f6",
  sent: "var(--os-good)",
  followed_up: "var(--os-good)",
  replied: "var(--os-alt)",
  extracted: "var(--os-ink-2)",
  new: "var(--os-ink-2)",
  promoted: "#4a90c4",
  closed: "#6b7280",
};

type StatusFilter = "all" | "pending_approval" | "extracted" | "sent" | "replied";
type SourceFilter = "all" | "personal_outreach" | "digest_listing";

export function JobLeadsFeed({ isDark = true }: { isDark?: boolean }) {
  const leads = useQuery(api.jobLeads.list, {});
  const setArchived = useMutation(api.jobLeads.setArchived);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [source, setSource] = useState<SourceFilter>("all");
  const [showArchived, setShowArchived] = useState(false);

  const textMain = "text-[var(--os-ink)]";
  const text40 = "text-[var(--os-ink-2)]";
  const text60 = "text-[var(--os-ink-2)]";
  const rowFill = "var(--os-card)";
  const rowBorder = "1px solid var(--os-line)";
  const mutedText = "var(--os-ink-2)";

  if (leads === undefined) {
    return <div className={`text-sm ${text40}`}>Loading...</div>;
  }

  const activeLeads = leads.filter((l) => !l.archived);
  const archivedLeads = leads.filter((l) => !!l.archived);
  const pendingCount = activeLeads.filter((l) => l.status === "pending_approval").length;
  const pool = showArchived ? archivedLeads : activeLeads;

  const query = q.trim().toLowerCase();
  const statusMatches = (s: string) =>
    status === "all" ||
    (status === "sent" ? s === "sent" || s === "followed_up" : s === status);

  const visible = [...pool]
    .filter(
      (l) =>
        statusMatches(l.status) &&
        (source === "all" || l.sourceType === source) &&
        (!query ||
          l.company.toLowerCase().includes(query) ||
          l.role.toLowerCase().includes(query) ||
          (l.accountEmail ?? "").toLowerCase().includes(query))
    )
    .sort((a, b) => (b.emailReceivedAt ?? b.updatedAt) - (a.emailReceivedAt ?? a.updatedAt));

  const segBtn = (active: boolean): React.CSSProperties => ({
    padding: "7px 12px",
    fontSize: "0.75rem",
    fontWeight: 600,
    cursor: "pointer",
    whiteSpace: "nowrap",
    color: active ? "#fff" : mutedText,
    background: active ? ACCENT : "transparent",
    transition: "background 0.2s ease, color 0.2s ease",
  });

  return (
    <AppPanel
      note={showArchived ? `${archivedLeads.length} archived. They stay saved and don't count on the home screen.` : `${activeLeads.length} active, ${pendingCount} waiting for approval. Found in Gmail by the JobKompass email agent.`}
    >
      {/* Search + filters */}
      <div className="shrink-0 flex flex-wrap items-center gap-2 mb-3">
        <div className="relative flex-1 min-w-[180px]">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: mutedText }} />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search company, role, inbox…"
            className={`w-full pl-9 pr-3 py-2 rounded-xl text-sm outline-none ${textMain}`}
            style={{ background: rowFill, border: rowBorder }}
          />
        </div>
        <div className="flex rounded-xl overflow-x-auto hide-scrollbar max-w-full shrink-0" style={{ border: rowBorder }}>
          {(
            [
              ["all", "All"],
              ["pending_approval", "Pending"],
              ["extracted", "Listings"],
              ["sent", "Sent"],
              ["replied", "Replied"],
            ] as [StatusFilter, string][]
          ).map(([key, label]) => (
            <button key={key} style={segBtn(status === key)} onClick={() => setStatus(key)}>
              {label}
            </button>
          ))}
        </div>
        <div className="flex rounded-xl overflow-x-auto hide-scrollbar max-w-full shrink-0" style={{ border: rowBorder }}>
          {(
            [
              ["all", "Both"],
              ["personal_outreach", "Outreach"],
              ["digest_listing", "Digests"],
            ] as [SourceFilter, string][]
          ).map(([key, label]) => (
            <button key={key} style={segBtn(source === key)} onClick={() => setSource(key)}>
              {label}
            </button>
          ))}
        </div>
        <div className="flex rounded-xl overflow-x-auto hide-scrollbar max-w-full shrink-0" style={{ border: rowBorder }}>
          <button type="button" style={segBtn(!showArchived)} onClick={() => setShowArchived(false)}>
            Active
          </button>
          <button type="button" style={segBtn(showArchived)} onClick={() => setShowArchived(true)}>
            Archived{archivedLeads.length ? ` ${archivedLeads.length}` : ""}
          </button>
        </div>
      </div>

      {/* List */}
      <div className="flex-1 min-h-0 overflow-y-auto pr-1 space-y-1.5">
        {visible.length === 0 ? (
          <p className={`text-sm ${text40} py-6 text-center`}>
            {pool.length === 0
              ? showArchived
                ? "No archived leads."
                : "No active job leads."
              : "Nothing matches that filter."}
          </p>
        ) : (
          visible.map((lead) => {
            const color = STATUS_COLORS[lead.status] ?? "var(--os-ink-2)";
            return (
              <div
                key={lead._id}
                className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl"
                style={{ background: rowFill, border: rowBorder }}
              >
                <div className="min-w-0 flex-1">
                  <p className={`text-sm font-semibold truncate ${textMain}`} title={`${lead.company} — ${lead.role}`}>
                    {lead.company}
                    <span className={`font-normal ${text60}`}> — {lead.role}</span>
                  </p>
                  <p className={`text-[11px] truncate ${text40}`}>
                    {lead.sourceType === "personal_outreach" ? "Direct outreach" : "Job digest"}
                    {lead.accountEmail ? ` · ${lead.accountEmail}` : ""}
                  </p>
                </div>
                <span
                  className="shrink-0 text-[11px] font-semibold px-2 py-0.5 rounded-full"
                  style={{ color, background: `color-mix(in srgb, ${color} 13%, transparent)`, border: `1px solid color-mix(in srgb, ${color} 27%, transparent)` }}
                >
                  {STATUS_LABELS[lead.status] ?? lead.status}
                </span>
                <span className={`shrink-0 text-xs tabular-nums ${text40}`} style={{ minWidth: 44, textAlign: "right" }}>
                  {new Date(lead.emailReceivedAt ?? lead.updatedAt).toLocaleDateString("en-US", {
                    month: "short",
                    day: "numeric",
                  })}
                </span>
                <button
                  type="button"
                  className="shrink-0 p-1 rounded-lg"
                  style={{ color: mutedText }}
                  title={lead.archived ? "Unarchive" : "Archive (hides from dashboard counts)"}
                  onClick={() => void setArchived({ id: lead._id, archived: !lead.archived })}
                >
                  {lead.archived ? <ArchiveRestore size={15} /> : <Archive size={15} />}
                </button>
              </div>
            );
          })
        )}
      </div>
    </AppPanel>
  );
}
