"use client";

import { useActionState, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Bold, Eye, Heading2, Italic, Link2, List, ListOrdered, PencilLine, Send } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { useConfirmSubmit } from "@/src/components/app/overlays/confirm-dialog";
import {
  type AnnouncementFormState,
  previewAnnouncementAudience,
  publishAnnouncement,
  saveAnnouncement,
} from "@/src/modules/communication/announcements/actions/manage-announcements";
import { AnnouncementBody } from "@/src/modules/communication/announcements/components/announcement-body";
import {
  ANNOUNCEMENT_BODY_MAX_LENGTH,
  ANNOUNCEMENT_TITLE_MAX_LENGTH,
  renderAnnouncementMarkdown,
} from "@/src/modules/communication/announcements/lib/announcement-markdown";
import { AUDIENCE_KIND_LABEL, type AnnouncementKind } from "@/src/modules/communication/announcements/lib/announcement-rules";

const idle: AnnouncementFormState = { status: "idle", message: "" };

export type AudienceOption = { id: string; label: string; count: number };

export type EditorInitial = {
  id: string | null;
  title: string;
  body: string;
  audienceKind: AnnouncementKind;
  audienceIds: string[];
  requiresAcknowledgement: boolean;
  acknowledgeBy: string | null;
  pinned: boolean;
  /** Published before: publishing again makes a new version. */
  publishedVersion: number | null;
  /** Version the next publish creates or publishes. */
  nextVersion: number;
  canPublish: boolean;
  canSchedule: boolean;
};

const fieldLabel = "text-sm font-medium text-foreground";
const help = "mt-1 text-xs text-muted-foreground";
const selectClass = "mt-1.5 h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm text-foreground";

function wrapSelection(el: HTMLTextAreaElement, before: string, after: string, placeholder: string) {
  const { selectionStart: s, selectionEnd: e, value } = el;
  const selected = value.slice(s, e) || placeholder;
  const next = `${value.slice(0, s)}${before}${selected}${after}${value.slice(e)}`;
  return { next, cursor: [s + before.length, s + before.length + selected.length] as const };
}

function prefixLines(el: HTMLTextAreaElement, prefix: (i: number) => string) {
  const { selectionStart: s, selectionEnd: e, value } = el;
  const lineStart = value.lastIndexOf("\n", s - 1) + 1;
  const block = value.slice(lineStart, e) || "Item";
  const lines = block.split("\n").map((line, i) => `${prefix(i)}${line.replace(/^(\s*([-*]|\d+[.)])\s+|#{1,3}\s+)/, "")}`);
  const replaced = lines.join("\n");
  return { next: `${value.slice(0, lineStart)}${replaced}${value.slice(e)}`, cursor: [lineStart, lineStart + replaced.length] as const };
}

export function AnnouncementEditor({
  initial,
  options,
  allCount,
}: {
  initial: EditorInitial;
  options: { DEPARTMENT: AudienceOption[]; LOCATION: AudienceOption[]; ROLE: AudienceOption[] };
  allCount: number;
}) {
  const router = useRouter();
  const [saveState, saveAction, saving] = useActionState(saveAnnouncement, idle);
  const [publishState, publishAction, publishing] = useActionState(publishAnnouncement, idle);
  const confirmSubmit = useConfirmSubmit();
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  const [title, setTitle] = useState(initial.title);
  const [body, setBody] = useState(initial.body);
  const [preview, setPreview] = useState(false);
  const [kind, setKind] = useState<AnnouncementKind>(initial.audienceKind);
  const [ids, setIds] = useState<string[]>(initial.audienceIds);
  const [requiresAck, setRequiresAck] = useState(initial.requiresAcknowledgement);
  const [when, setWhen] = useState<"now" | "schedule">("now");
  const [audienceCount, setAudienceCount] = useState<number | null>(initial.audienceKind === "ALL" ? allCount : null);
  const [, startCount] = useTransition();

  useEffect(() => {
    startCount(async () => {
      if (kind === "ALL") return setAudienceCount(allCount);
      if (ids.length === 0) return setAudienceCount(0);
      setAudienceCount(await previewAnnouncementAudience(kind, ids));
    });
  }, [kind, ids, allCount]);

  useEffect(() => {
    for (const state of [saveState, publishState]) {
      if (state.status === "error") toast.error(state.message);
    }
    const done = publishState.status === "success" ? publishState : saveState.status === "success" ? saveState : null;
    if (done) toast.success(done.message);
    // A new announcement exists once saved (even if publishing then failed):
    // continue on its own page so a retry never creates a duplicate.
    const createdId = publishState.id ?? saveState.id;
    if (!initial.id && createdId) router.push(`/announcements/${createdId}`);
    else if (done) router.refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saveState, publishState]);

  const html = useMemo(() => (preview ? renderAnnouncementMarkdown(body) : ""), [preview, body]);

  type ToolAction = (el: HTMLTextAreaElement) => { next: string; cursor: readonly [number, number] };
  const runTool = (action: ToolAction) => {
    const el = bodyRef.current;
    if (!el) return;
    const result = action(el);
    setBody(result.next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(result.cursor[0], result.cursor[1]);
    });
  };

  const tools: { label: string; icon: typeof Bold; action: ToolAction }[] = [
    { label: "Bold", icon: Bold, action: (el) => wrapSelection(el, "**", "**", "bold text") },
    { label: "Italic", icon: Italic, action: (el) => wrapSelection(el, "*", "*", "italic text") },
    { label: "Heading", icon: Heading2, action: (el) => prefixLines(el, () => "## ") },
    { label: "Bulleted list", icon: List, action: (el) => prefixLines(el, () => "- ") },
    { label: "Numbered list", icon: ListOrdered, action: (el) => prefixLines(el, (i) => `${i + 1}. `) },
    { label: "Link", icon: Link2, action: (el) => wrapSelection(el, "[", "](https://)", "link text") },
  ];

  const kindOptions = (["DEPARTMENT", "LOCATION", "ROLE"] as const).filter((k) => options[k].length > 0);
  const pending = saving || publishing;
  const isRepublish = initial.publishedVersion != null;

  return (
    <form
      action={saveAction}
      className="space-y-5"
      data-testid="announcement-editor"
      onSubmit={confirmSubmit.handler((event) => {
        const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
        if (submitter?.dataset.intent !== "publish") return null;
        const people = audienceCount == null ? "everyone in the audience" : `${audienceCount} ${audienceCount === 1 ? "person" : "people"}`;
        const material = (event.currentTarget.elements.namedItem("materialChange") as HTMLInputElement | null)?.checked;
        return {
          title:
            when === "schedule"
              ? "Schedule this announcement?"
              : isRepublish
                ? `Publish version ${initial.nextVersion}?`
                : "Publish this announcement?",
          description: [
            when === "schedule"
              ? `It will be published to ${people} at the time you chose.`
              : `${people[0]!.toUpperCase()}${people.slice(1)} will see it now, in the app and by email if they have email on.`,
            "Board members are always excluded.",
            isRepublish
              ? material && requiresAck
                ? "Marked as a material change: everyone is asked to acknowledge again."
                : "Not a material change: existing acknowledgements still count."
              : requiresAck
                ? "They will be asked to acknowledge it."
                : null,
          ]
            .filter(Boolean)
            .join(" "),
          confirmLabel: when === "schedule" ? "Schedule" : "Publish",
        };
      })}
    >
      {confirmSubmit.dialog}
      {initial.id ? <input type="hidden" name="announcementId" value={initial.id} /> : null}

      <div>
        <label htmlFor="announcement-title" className={fieldLabel}>
          Title
        </label>
        <Input
          id="announcement-title"
          name="title"
          required
          maxLength={ANNOUNCEMENT_TITLE_MAX_LENGTH}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="mt-1.5"
        />
      </div>

      <div>
        <span className={fieldLabel} id="announcement-body-label">
          Message
        </span>
        <div className="mt-1.5 overflow-hidden rounded-lg border border-input bg-card focus-within:ring-3 focus-within:ring-[var(--focus-ring)]">
          <div className="flex flex-wrap items-center gap-0.5 border-b border-border bg-muted/40 px-1.5 py-1" role="toolbar" aria-label="Formatting">
            {tools.map((t) => (
              <Button
                key={t.label}
                type="button"
                variant="ghost"
                size="icon-sm"
                title={t.label}
                aria-label={t.label}
                disabled={preview}
                onClick={() => runTool(t.action)}
              >
                <t.icon />
              </Button>
            ))}
            <span className="ml-auto" />
            <Button type="button" variant="ghost" size="sm" onClick={() => setPreview((p) => !p)} aria-pressed={preview}>
              {preview ? <PencilLine /> : <Eye />}
              {preview ? "Write" : "Preview"}
            </Button>
          </div>
          {preview ? (
            <AnnouncementBody html={html || "<p></p>"} className="min-h-56 p-4" />
          ) : null}
          <Textarea
            ref={bodyRef}
            id="announcement-body"
            name="body"
            aria-labelledby="announcement-body-label"
            rows={12}
            maxLength={ANNOUNCEMENT_BODY_MAX_LENGTH}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            className={cn("min-h-56 rounded-none border-0 font-mono text-[0.8125rem] leading-relaxed shadow-none focus-visible:ring-0", preview && "hidden")}
            placeholder={"## What’s changing\nFrom 1 February, …\n\n## What you need to do\n- Read the policy (attached)\n- Acknowledge below"}
          />
        </div>
        <p className={help}>**bold**, *italic*, ## heading, - list, 1. list, [link](https://…). Formatting only; HTML is shown as text.</p>
      </div>

      <div className="grid gap-5 md:grid-cols-2">
        <fieldset>
          <legend className={fieldLabel}>Audience</legend>
          <select
            name="audienceKind"
            value={kind}
            onChange={(e) => {
              setKind(e.target.value as AnnouncementKind);
              setIds([]);
            }}
            className={selectClass}
            aria-label="Audience"
          >
            <option value="ALL">{AUDIENCE_KIND_LABEL.ALL}</option>
            {kindOptions.map((k) => (
              <option key={k} value={k}>
                {AUDIENCE_KIND_LABEL[k]}
              </option>
            ))}
          </select>
          {kind !== "ALL" ? (
            <div className="mt-2 max-h-48 space-y-1 overflow-y-auto rounded-md border border-border p-2" data-testid="audience-options">
              {options[kind].map((o) => (
                <label key={o.id} className="flex items-center gap-2 rounded px-1.5 py-1 text-sm hover:bg-muted/60">
                  <input
                    type="checkbox"
                    name="audienceIds"
                    value={o.id}
                    checked={ids.includes(o.id)}
                    onChange={(e) => setIds((prev) => (e.target.checked ? [...prev, o.id] : prev.filter((x) => x !== o.id)))}
                    className="size-4 accent-[var(--primary)]"
                  />
                  <span className="flex-1">{o.label}</span>
                  <span className="text-xs text-muted-foreground tabular-nums">{o.count}</span>
                </label>
              ))}
            </div>
          ) : null}
          <p className={help} data-testid="audience-count">
            {audienceCount == null ? "Counting…" : `${audienceCount} ${audienceCount === 1 ? "person" : "people"}.`} Board members are
            excluded automatically.
          </p>
        </fieldset>

        <fieldset>
          <legend className={fieldLabel}>Acknowledgement</legend>
          <label className="mt-2 flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="requiresAcknowledgement"
              checked={requiresAck}
              onChange={(e) => setRequiresAck(e.target.checked)}
              className="size-4 accent-[var(--primary)]"
            />
            Ask people to confirm “I have read and understood”
          </label>
          {requiresAck ? (
            <div className="mt-2">
              <label htmlFor="acknowledgeBy" className="text-xs font-medium">
                Acknowledge by (optional)
              </label>
              <Input id="acknowledgeBy" name="acknowledgeBy" type="date" defaultValue={initial.acknowledgeBy ?? ""} className="mt-1 w-48" />
              <p className={help}>Reminders go out 3 days and 1 day before the deadline to anyone who hasn’t acknowledged.</p>
            </div>
          ) : null}
        </fieldset>
      </div>

      <div className="grid gap-5 md:grid-cols-2">
        {initial.canSchedule && !isRepublish ? (
          <fieldset>
            <legend className={fieldLabel}>Publish</legend>
            <select
              name="publishWhen"
              value={when}
              onChange={(e) => setWhen(e.target.value as "now" | "schedule")}
              className={selectClass}
              aria-label="When to publish"
            >
              <option value="now">Now</option>
              <option value="schedule">At a set time</option>
            </select>
            {when === "schedule" ? (
              <div className="mt-2">
                <label htmlFor="publishAt" className="text-xs font-medium">
                  Publish at (Trinidad time)
                </label>
                <Input id="publishAt" name="publishAt" type="datetime-local" className="mt-1 w-60" required />
              </div>
            ) : null}
          </fieldset>
        ) : (
          <input type="hidden" name="publishWhen" value="now" />
        )}
        <fieldset>
          <legend className={fieldLabel}>Placement</legend>
          <label className="mt-2 flex items-center gap-2 text-sm">
            <input type="checkbox" name="pinned" defaultChecked={initial.pinned} className="size-4 accent-[var(--primary)]" />
            Pin to the top of the dashboard panel
          </label>
          <p className={help}>Everyone in the audience also sees a banner until they acknowledge.</p>
        </fieldset>
      </div>

      {isRepublish ? (
        <div className="rounded-xl border border-info/30 bg-info-bg p-4 text-sm text-foreground" role="note">
          <p>
            Publishing now creates <strong>version {initial.nextVersion}</strong>. People who acknowledged an earlier version are asked to
            acknowledge again only if you mark the change as material.
          </p>
          <label className="mt-2 flex items-center gap-2 font-medium">
            <input type="checkbox" name="materialChange" className="size-4 accent-[var(--primary)]" data-testid="material-change" />
            Material change: ask everyone to acknowledge again
          </label>
        </div>
      ) : null}

      <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
        <Button type="submit" variant="outline" disabled={pending} formAction={saveAction} data-intent="save">
          {saving ? "Saving…" : "Save draft"}
        </Button>
        {initial.canPublish ? (
          <Button type="submit" disabled={pending} formAction={publishAction} data-intent="publish" data-testid="publish-announcement">
            <Send />
            {publishing ? "Publishing…" : when === "schedule" ? "Schedule…" : "Publish…"}
          </Button>
        ) : null}
      </div>
    </form>
  );
}
