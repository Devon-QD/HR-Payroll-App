"use client";

import { useRecordDeletionAllowed } from "@/src/core/providers/application-chrome-provider";
import { useEffect, useRef, useState } from "react";
import { Bell, MessageSquareText, Paperclip, Search, X } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { CalmCard } from "@/src/components/record/detail";
import { formatDisplayDate } from "@/src/lib/format";
import { useConfirm } from "@/src/components/app/overlays/confirm-dialog";
import { useToastAction } from "@/src/lib/use-toast-action";
import { addRecordComment, type CommentFormState, removeRecordComment, updateRecordComment } from "@/src/modules/admin/actions/record-comments";
import type { RecordCommentsData } from "@/src/modules/admin/data/get-record-comments";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const idle: CommentFormState = { status: "idle", message: "" };

function RemoveButton({ id, authorName }: { id: string; authorName: string }) {
  const [run, pending] = useToastAction(removeRecordComment, idle);
  const [confirm, confirmDialog] = useConfirm();
  // Settings → Security switches: no Delete while deleting is off.
  const deletionAllowed = useRecordDeletionAllowed();
  if (!deletionAllowed) return null;
  async function onRemove() {
    const ok = await confirm({
      title: `Delete the note by ${authorName}?`,
      description: "The note's text is cleared for good. This can't be undone.",
      confirmLabel: "Delete note",
      tone: "destructive",
    });
    if (!ok) return;
    const formData = new FormData();
    formData.set("commentId", id);
    run(formData);
  }
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={pending}
        className="h-6 px-2 text-xs"
        onClick={() => void onRemove()}
      >
        Delete
      </Button>
      {confirmDialog}
    </>
  );
}

/** The author's own note, corrected in place. */
function EditNote({ id, body, onDone }: { id: string; body: string; onDone: () => void }) {
  const [text, setText] = useState(body);
  const [run, pending] = useToastAction(updateRecordComment, idle, onDone);
  return (
    <form
      className="mt-1 flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        const formData = new FormData();
        formData.set("commentId", id);
        formData.set("body", text);
        run(formData);
      }}
    >
      <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={4000} aria-label="Edit your note" autoFocus />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending || !text.trim()}>
          {pending ? "Saving…" : "Save"}
        </Button>
        <Button type="button" size="sm" variant="outline" disabled={pending} onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

type Person = { id: string; name: string };

/** "Notify…" button: choose people in a dialog; the choice goes with the note as hidden inputs. */
function NotifyPicker({ people, selected, onChange }: { people: Person[]; selected: string[]; onChange: (ids: string[]) => void }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string[]>(selected);
  const [query, setQuery] = useState("");
  const names = new Map(people.map((p) => [p.id, p.name]));
  const needle = query.trim().toLowerCase();
  const shown = needle ? people.filter((p) => p.name.toLowerCase().includes(needle)) : people;
  const toggle = (id: string) => setDraft((current) => (current.includes(id) ? current.filter((x) => x !== id) : [...current, id]));
  const label =
    selected.length === 0
      ? "Notify…"
      : selected.length === 1
        ? `Notify ${names.get(selected[0]!) ?? "1 person"}`
        : `Notify ${selected.length} people`;
  return (
    <>
      {selected.map((id) => (
        <input key={id} type="hidden" name="notify" value={id} />
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => {
          setDraft(selected);
          setQuery("");
          setOpen(true);
        }}
        data-testid="record-comment-notify"
      >
        <Bell />
        {label}
      </Button>
      {selected.length ? (
        <Button type="button" variant="ghost" size="sm" className="h-8 px-1.5" onClick={() => onChange([])} aria-label="Notify nobody">
          <X />
        </Button>
      ) : null}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-sm" data-testid="record-comment-notify-dialog">
          <DialogHeader>
            <DialogTitle>Who should be notified?</DialogTitle>
            <DialogDescription>They get an in-app notification with a link to this note.</DialogDescription>
          </DialogHeader>
          {people.length > 6 ? (
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search people" aria-label="Search people" className="pl-8" />
            </div>
          ) : null}
          <ul className="max-h-72 space-y-1 overflow-y-auto">
            {shown.map((person) => (
              <li key={person.id}>
                <label className="flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-sm hover:bg-muted">
                  <input type="checkbox" checked={draft.includes(person.id)} onChange={() => toggle(person.id)} className="size-4" />
                  {person.name}
                </label>
              </li>
            ))}
            {shown.length === 0 ? <li className="px-2 py-1.5 text-sm text-muted-foreground">Nobody matches.</li> : null}
          </ul>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDraft([])} disabled={!draft.length}>
              Clear
            </Button>
            <Button
              type="button"
              onClick={() => {
                onChange(draft);
                setOpen(false);
              }}
              data-testid="record-comment-notify-done"
            >
              {draft.length ? `Notify ${draft.length === 1 ? "1 person" : `${draft.length} people`}` : "Notify nobody"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Attach-a-file button with the chosen file's name (instead of the bare browser control). */
function AttachButton({ resetKey }: { resetKey: number }) {
  const [fileName, setFileName] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const [lastReset, setLastReset] = useState(resetKey);
  if (lastReset !== resetKey) {
    setLastReset(resetKey);
    setFileName("");
  }
  return (
    <>
      <input
        ref={inputRef}
        type="file"
        name="attachment"
        aria-label="Attach a file"
        accept=".pdf,.doc,.docx,image/png,image/jpeg,image/webp"
        className="sr-only"
        onChange={(e) => setFileName(e.target.files?.[0]?.name ?? "")}
        data-testid="record-comment-file"
      />
      <Button type="button" variant="outline" size="sm" onClick={() => inputRef.current?.click()} className="max-w-56">
        <Paperclip />
        <span className="truncate">{fileName || "Attach file"}</span>
      </Button>
    </>
  );
}

/** Notes on a record. `title` and `selfService` set the wording for /me. */
export function RecordComments({
  data,
  title = "Notes",
  selfService = false,
}: {
  data: RecordCommentsData;
  title?: string;
  selfService?: boolean;
}) {
  const [state, action, pending] = useKeepValuesFormAction(addRecordComment, idle);
  const [visibility, setVisibility] = useState(data.writable[0] ?? "INTERNAL");
  const [notify, setNotify] = useState<string[]>([]);
  const [resetKey, setResetKey] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.status === "success") {
      toast.success(state.message);
      formRef.current?.reset();
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clear the picked people and file after a saved note
      setNotify([]);
      setResetKey((k) => k + 1);
    } else if (state.status === "error") toast.error(state.message);
  }, [state]);

  const [editing, setEditing] = useState<string | null>(null);
  const showBadges = data.entity === "EMPLOYEE" && !selfService;
  return (
    <CalmCard icon={MessageSquareText} title={title} id="comments">
      <div className="flex flex-col gap-3" data-testid="record-comments">
        {data.comments.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {selfService ? "Notes you and HR share about your record show here." : "No notes yet."}
          </p>
        ) : (
          <ul className="flex flex-col gap-2.5">
            {data.comments.map((comment) => (
              <li key={comment.id} className="rounded-lg border p-2.5 text-sm" data-testid="record-comment">
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span className="font-medium text-foreground">{comment.authorName}</span>
                  <span>{formatDisplayDate(comment.createdAt)}</span>
                  {showBadges ? (
                    <Badge variant={comment.visibility === "INTERNAL" ? "outline" : "secondary"}>
                      {comment.visibility === "INTERNAL" ? "HR only" : "Shared with employee"}
                    </Badge>
                  ) : null}
                  {comment.editedAt ? <span title={`Edited ${formatDisplayDate(comment.editedAt)}`}>(edited)</span> : null}
                  {comment.canEdit || comment.canRemove ? (
                    <span className="ml-auto flex items-center gap-1">
                      {comment.canEdit && editing !== comment.id ? (
                        <Button type="button" variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={() => setEditing(comment.id)}>
                          Edit
                        </Button>
                      ) : null}
                      {comment.canRemove ? <RemoveButton id={comment.id} authorName={comment.authorName} /> : null}
                    </span>
                  ) : null}
                </div>
                {comment.removed ? (
                  <p className="mt-1 italic text-muted-foreground">Note deleted.</p>
                ) : editing === comment.id ? (
                  <EditNote id={comment.id} body={comment.body ?? ""} onDone={() => setEditing(null)} />
                ) : (
                  <p className="mt-1 whitespace-pre-wrap">{comment.body}</p>
                )}
                {comment.attachment ? (
                  <a
                    href={comment.attachment.href}
                    className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                    target="_blank"
                    rel="noopener"
                    data-testid="record-comment-attachment"
                  >
                    <Paperclip className="size-3.5" aria-hidden />
                    {comment.attachment.name}
                  </a>
                ) : null}
              </li>
            ))}
          </ul>
        )}

        {data.writable.length > 0 ? (
          <form ref={formRef} onSubmit={action} className="flex flex-col gap-2" data-testid="record-comment-form">
            <input type="hidden" name="entity" value={data.entity} />
            <input type="hidden" name="entityId" value={data.entityId} />
            <Textarea name="body" rows={2} aria-label="New note" placeholder={selfService ? "Write to HR" : "Add a note"} maxLength={4000} />
            <div className="flex flex-wrap items-center gap-2">
              {data.writable.length > 1 ? (
                <select
                  name="visibility"
                  aria-label="Who can see it"
                  value={visibility}
                  onChange={(event) => setVisibility(event.target.value as typeof visibility)}
                  className="h-8 rounded-md border border-input bg-transparent px-2 text-sm"
                >
                  <option value="INTERNAL">HR only</option>
                  <option value="EMPLOYEE">Shared with the employee</option>
                </select>
              ) : (
                <input type="hidden" name="visibility" value={data.writable[0]} />
              )}
              {data.notifiable.length > 0 ? <NotifyPicker people={data.notifiable} selected={notify} onChange={setNotify} /> : null}
              <AttachButton resetKey={resetKey} />
              <Button type="submit" size="sm" disabled={pending} className="ml-auto">
                {pending ? "Adding…" : "Add note"}
              </Button>
            </div>
          </form>
        ) : null}
      </div>
    </CalmCard>
  );
}
