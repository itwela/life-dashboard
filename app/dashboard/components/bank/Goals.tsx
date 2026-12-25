"use client";

import { useState } from "react";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import AddModal, { FormField, FormInput, FormTextarea } from "../AddModal";
import { CardSlot, GoalCard } from "./cards";
import { parseAmount } from "./logic";

interface Props {
  goals: Doc<"savingsGoals">[];
  addSavingsGoal: (args: {
    name: string;
    target?: number;
    current?: number;
    notes?: string;
  }) => Promise<unknown>;
  updateSavingsGoal: (args: {
    id: Id<"savingsGoals">;
    name?: string;
    target?: number | null;
    current?: number;
    notes?: string | null;
  }) => Promise<unknown>;
  deleteSavingsGoal: (args: { id: Id<"savingsGoals"> }) => Promise<unknown>;
}

export default function Goals({ goals, addSavingsGoal, updateSavingsGoal, deleteSavingsGoal }: Props) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Doc<"savingsGoals"> | null>(null);
  const [name, setName] = useState("");
  const [target, setTarget] = useState("");
  const [current, setCurrent] = useState("0");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [confirmModalDelete, setConfirmModalDelete] = useState(false);

  function openAdd() {
    setEditing(null);
    setConfirmModalDelete(false);
    setName("");
    setTarget("");
    setCurrent("0");
    setNotes("");
    setError(null);
    setOpen(true);
  }

  function openEdit(goal: Doc<"savingsGoals">) {
    setEditing(goal);
    setConfirmModalDelete(false);
    setName(goal.name);
    setTarget(goal.target == null ? "" : String(goal.target));
    setCurrent(String(goal.current));
    setNotes(goal.notes ?? "");
    setError(null);
    setOpen(true);
  }

  async function handleDelete(id: Id<"savingsGoals">) {
    try {
      await deleteSavingsGoal({ id });
    } catch {
      setError("That didn't delete. Try again.");
      return;
    }
    setConfirmModalDelete(false);
    setOpen(false);
  }

  async function handleSubmit() {
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError("Name is required");
      return;
    }
    const parsedTarget = parseAmount(target);
    const parsedCurrent = parseAmount(current);
    if (parsedTarget === "invalid" || parsedCurrent === "invalid") {
      setError("Enter a valid number, or leave target blank");
      return;
    }
    const currentValue = parsedCurrent ?? 0;
    const trimmedNotes = notes.trim();
    setError(null);
    try {
      if (editing) {
        await updateSavingsGoal({
          id: editing._id,
          name: trimmedName,
          target: parsedTarget,
          current: currentValue,
          notes: trimmedNotes.length > 0 ? trimmedNotes : null,
        });
      } else {
        await addSavingsGoal({
          name: trimmedName,
          current: currentValue,
          ...(parsedTarget != null ? { target: parsedTarget } : {}),
          ...(trimmedNotes ? { notes: trimmedNotes } : {}),
        });
      }
    } catch {
      setError("That didn't save. Try again.");
      return;
    }
    setOpen(false);
  }

  return (
    <section className="bk-goals-area">
      <header className="bk-head">
        <h2>Goals</h2>
        <button type="button" className="os-btn" data-quiet onClick={openAdd}>New goal</button>
      </header>
      {goals.length === 0 ? (
        <p className="bk-none">Nothing to save for yet.</p>
      ) : (
        <div className="bk-goals">
          {goals.map((goal) => <CardSlot key={goal._id} id={goal._id} name={goal.name}><GoalCard goal={goal} note onClick={() => openEdit(goal)} /></CardSlot>)}
        </div>
      )}

      <AddModal
        title={editing ? "Edit Goal" : "New Goal"}
        open={open}
        onClose={() => setOpen(false)}
        onSubmit={() => { void handleSubmit(); }}
        accentColor=""
        submitLabel={editing ? "Save" : "Add goal"}
      >
        <FormField label="Name">
          <FormInput value={name} onChange={setName} placeholder="Goal name" />
        </FormField>
        <FormField label="Target ($)">
          <FormInput value={target} onChange={setTarget} type="text" placeholder="Leave blank if TBD" />
        </FormField>
        <FormField label="Current ($)">
          <FormInput value={current} onChange={setCurrent} type="text" placeholder="0" />
        </FormField>
        <FormField label="Notes (optional)">
          <FormTextarea value={notes} onChange={setNotes} placeholder="Why this goal, or where the money lives" rows={3} />
        </FormField>
        {error && <p className="text-xs" style={{ color: "var(--os-bad)" }}>{error}</p>}
        {editing && (
          confirmModalDelete ? (
            <div className="flex items-center justify-between gap-2 pt-1">
              <p className="text-xs" style={{ color: "var(--os-bad)" }}>Delete “{editing.name}”?</p>
              <div className="flex gap-2 shrink-0">
                <button type="button" className="text-xs font-semibold px-2 py-1 rounded-lg text-[var(--os-ink-2)]" onClick={() => setConfirmModalDelete(false)}>Cancel</button>
                <button type="button" className="text-xs font-semibold px-2 py-1 rounded-lg text-white" style={{ background: "#dc2626" }} onClick={() => void handleDelete(editing._id)}>Delete</button>
              </div>
            </div>
          ) : (
            <button type="button" className="text-xs font-semibold text-left" style={{ color: "var(--os-bad)" }} onClick={() => setConfirmModalDelete(true)}>
              Delete goal
            </button>
          )
        )}
      </AddModal>
    </section>
  );
}
