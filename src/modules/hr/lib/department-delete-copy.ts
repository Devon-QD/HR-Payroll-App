/** Confirmation text for deleting an empty, unused department. */
export function departmentDeleteConfirmMessage(name: string, removes: string[]): string {
  const lines = [`Permanently delete department “${name}”?`, ""];
  if (removes.length > 0) {
    lines.push("This also removes:", ...removes.map((item) => `• ${item}`), "");
  }
  lines.push("Nobody has worked in it and nothing else uses it. This cannot be undone.");
  return lines.join("\n");
}
