"use client";

import { ReactNode, useEffect } from "react";
import { X } from "lucide-react";

interface AddModalProps {
  title: string;
  open: boolean;
  onClose: () => void;
  onSubmit: () => void;
  accentColor: string;
  children: ReactNode;
  submitLabel?: string;
  size?: "md" | "lg";
  isDark?: boolean;
}

export default function AddModal({
  title,
  open,
  onClose,
  onSubmit,
  accentColor,
  children,
  submitLabel = "Save",
  size = "md",
}: AddModalProps) {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // The app listens for Escape too. Once this dialog is gone it would close as well.
      e.stopImmediatePropagation();
      onClose();
    };
    if (open) window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="os-dlg" data-os-dialog onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="os-dlg-box" data-size={size} role="dialog" aria-modal="true" aria-label={title}>
        <header>
          <h2>{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </header>
        <div className="os-dlg-body">{children}</div>
        <footer>
          <button type="button" className="os-btn" data-quiet onClick={onClose}>Cancel</button>
          <button type="button" className="os-btn" onClick={onSubmit}>{submitLabel}</button>
        </footer>
      </div>
    </div>
  );
}

// Reusable form field components
export function FormField({ label, children }: { label: string; children: ReactNode; isDark?: boolean }) {
  return (
    <div className="space-y-1.5">
      <label className="os-label">{label}</label>
      {children}
    </div>
  );
}

export function FormInput({
  value,
  onChange,
  placeholder,
  type = "text",
}: {
  value: string | number;
  onChange: (v: string) => void;
  placeholder?: string;
  type?: string;
  isDark?: boolean;
}) {
  return (
    <input
      type={type}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className="os-field"
    />
  );
}

export function FormTextarea({
  value,
  onChange,
  placeholder,
  rows = 3,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  rows?: number;
  isDark?: boolean;
}) {
  return (
    <textarea
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      rows={rows}
      className="os-field"
    />
  );
}

export function FormSelect({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  isDark?: boolean;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="os-field"
    >
      {options.map((opt) => (
        <option
          key={opt.value}
          value={opt.value}
        >
          {opt.label}
        </option>
      ))}
    </select>
  );
}
