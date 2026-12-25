"use client";

import { FormEvent, useState } from "react";
import { Dialog, problemText } from "../control/shared";
import type { Health } from "./shared";

export function HealthTag({ health }: { health: Health }) {
  if (health === "loss") return <span className="health-tag health-loss">Loss</span>;
  if (health === "low") return <span className="health-tag health-low">Low profit</span>;
  if (health === "unknown") return <span className="health-tag">No cost yet</span>;
  return null;
}

/** Shown until a raw material was finished once and its use is known. */
export function LearningTag() {
  return <span className="health-tag health-learning" title="Known after the raw material is finished once">Learning</span>;
}

/** A dialog with a form: shows the server's answer when saving fails, and closes through onSave. */
export function FormDialog({ title, action, danger = false, onClose, onSave, children }: {
  title: string;
  action: string;
  danger?: boolean;
  onClose: () => void;
  onSave: () => Promise<void>;
  children: React.ReactNode;
}) {
  const [problem, setProblem] = useState("");
  const [saving, setSaving] = useState(false);
  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setProblem("");
    try {
      await onSave();
    } catch (error) {
      setProblem(problemText(error));
      setSaving(false);
    }
  }
  return <Dialog title={title} onClose={onClose}>
    <form className="product-form" onSubmit={save}>
      {children}
      {problem && <p className="form-error" role="alert">{problem}</p>}
      <div className="modal-actions">
        <button type="button" className="button button-outline" onClick={onClose}>Cancel</button>
        <button className={`button ${danger ? "button-danger" : "button-accent"}`} disabled={saving}>{saving ? "Saving…" : action}</button>
      </div>
    </form>
  </Dialog>;
}
