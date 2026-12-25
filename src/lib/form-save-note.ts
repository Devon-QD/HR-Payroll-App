export type FormSaveNote = { text: string; tone: "muted" | "warning" | "destructive" };

/** What the bar under a long form says. */
export function formSaveNote(status: string | undefined, dirty: boolean): FormSaveNote {
  if (status === "error") return { text: "Not saved. What you typed is still here.", tone: "destructive" };
  if (dirty) return { text: "You have unsaved changes", tone: "warning" };
  if (status === "success") return { text: "Saved", tone: "muted" };
  return { text: "No changes yet", tone: "muted" };
}
