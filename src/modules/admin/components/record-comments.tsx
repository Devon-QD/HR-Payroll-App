"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { MessageSquareText, Paperclip } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { CalmCard } from "@/src/components/record/detail";
import { formatDisplayDate } from "@/src/lib/format";
import { useToastAction } from "@/src/lib/use-toast-action";
import { addRecordComment, type CommentFormState, removeRecordComment } from "@/src/modules/admin/actions/record-comments";
import type { RecordCommentsData } from "@/src/modules/admin/data/get-record-comments";

const idle: CommentFormState = { status: "idle", message: "" };

function RemoveButton({ id }: { id: string }) {
  const [action, pending] = useToastAction(removeRecordComment, idle);
  return (
    <form action={action}>
      <input type="hidden" name="commentId" value={id} />
      <Button type="submit" variant="ghost" size="sm" disabled={pending} className="h-6 px-2 text-xs">
        Remove
      </Button>
    </form>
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
  const [state, action, pending] = useActionState(addRecordComment, idle);
  const [visibility, setVisibility] = useState(data.writable[0] ?? "INTERNAL");
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.status === "success") {
      toast.success(state.message);
      formRef.current?.reset();
    } else if (state.status === "error") toast.error(state.message);
  }, [state]);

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
                  {comment.canRemove ? <span className="ml-auto"><RemoveButton id={comment.id} /></span> : null}
                </div>
                {comment.removed ? (
                  <p className="mt-1 italic text-muted-foreground">Note removed.</p>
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
          <form ref={formRef} action={action} className="flex flex-col gap-2" data-testid="record-comment-form">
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
              {data.notifiable.length > 0 ? (
                <select name="notify" multiple aria-label="Notify" className="h-8 min-w-40 rounded-md border border-input bg-transparent px-2 text-sm" title="Hold Ctrl to choose several">
                  {data.notifiable.map((person) => (
                    <option key={person.id} value={person.id}>
                      Notify {person.name}
                    </option>
                  ))}
                </select>
              ) : null}
              <input
                type="file"
                name="attachment"
                aria-label="Attach a file"
                accept=".pdf,.doc,.docx,image/png,image/jpeg,image/webp"
                className="max-w-56 text-xs"
              />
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
