"use client";

import { useRecordDeletionAllowed } from "@/src/core/providers/application-chrome-provider";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Save, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useDeleteRunner } from "@/src/components/app/collection/delete-menu-item";
import { submitKeepingValues } from "@/src/lib/use-keep-values-form-action";
import { deleteTemplateAction, saveTemplateAction, type TemplateState } from "@/src/modules/registry/actions/registry-template-actions";
import { AREA, CONTROL, HINT, LABEL, useToastAction } from "@/src/modules/registry/components/ui";
import { TEMPLATE_PLACEHOLDERS, placeholdersIn } from "@/src/modules/registry/lib/document-templates";

const IDLE: TemplateState = { status: "idle", message: "" };

export function TemplateForm({
  value,
  types,
}: {
  value: { id: string; name: string; referenceTypeId: string; body: string; requiredFields: string[]; isActive: boolean };
  types: { id: string; name: string }[];
}) {
  const router = useRouter();
  const area = useRef<HTMLTextAreaElement>(null);
  const [body, setBody] = useState(value.body);
  const [, action, pending] = useToastAction(saveTemplateAction, IDLE, (result) => {
    if (result.status === "success") router.push("/settings/registry/templates");
  });
  // The one shared Delete window (v0.215.0).
  const [runDelete, deleteDialog, removing] = useDeleteRunner();
  const used = placeholdersIn(body);
  // Settings → Security switches: no Delete while deleting is off.
  const deletionAllowed = useRecordDeletionAllowed();

  function insert(key: string) {
    const element = area.current;
    const token = `{{${key}}}`;
    if (!element) return setBody((now) => now + token);
    const start = element.selectionStart ?? body.length;
    const end = element.selectionEnd ?? body.length;
    setBody(body.slice(0, start) + token + body.slice(end));
    requestAnimationFrame(() => {
      element.focus();
      element.setSelectionRange(start + token.length, start + token.length);
    });
  }

  return (
    <div className="space-y-4">
      <form onSubmit={submitKeepingValues(action)} className="space-y-4" data-testid="template-form">
        <input type="hidden" name="id" value={value.id} />
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={LABEL}>
            Name
            <Input name="name" required maxLength={80} defaultValue={value.name} className="mt-1.5" placeholder="e.g. Internal memo" />
          </label>
          <label className={LABEL}>
            Offered on
            <select name="referenceTypeId" defaultValue={value.referenceTypeId} className={CONTROL}>
              <option value="">Every reference type</option>
              {types.map((type) => (
                <option key={type.id} value={type.id}>
                  {type.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="grid gap-4 lg:grid-cols-[1fr_16rem]">
          <label className={LABEL}>
            Text
            <Textarea
              ref={area}
              name="body"
              required
              rows={18}
              value={body}
              onChange={(event) => setBody(event.target.value)}
              className={`${AREA} font-mono text-xs`}
            />
            <span className={HINT}>Plain text. Line breaks are kept. The organisation logo is printed at the top.</span>
          </label>
          <div>
            <p className={LABEL}>Insert a field</p>
            <ul className="mt-1.5 max-h-96 space-y-0.5 overflow-auto rounded-lg border p-1 text-xs">
              {TEMPLATE_PLACEHOLDERS.map((row) => (
                <li key={row.key}>
                  <button type="button" onClick={() => insert(row.key)} className="w-full rounded px-2 py-1 text-left hover:bg-muted" title={row.label}>
                    <span className="font-mono">{`{{${row.key}}}`}</span>
                    <span className="block text-muted-foreground">{row.label}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
        {used.length > 0 ? (
          <fieldset>
            <legend className={LABEL}>Must have a value before printing</legend>
            <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
              {used
                .filter((key) => TEMPLATE_PLACEHOLDERS.some((row) => row.key === key))
                .map((key) => (
                  <label key={key} className="flex items-center gap-1.5 text-sm">
                    <input type="checkbox" name="required" value={key} defaultChecked={value.requiredFields.includes(key)} />
                    <span className="font-mono text-xs">{key}</span>
                  </label>
                ))}
            </div>
          </fieldset>
        ) : null}
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="isActive" defaultChecked={value.isActive} />
          Offer this template on references
        </label>
        <Button type="submit" disabled={pending}>
          <Save />
          {pending ? "Saving…" : "Save template"}
        </Button>
      </form>
      {value.id && deletionAllowed ? (
        <>
          <Button
            type="button"
            variant="ghost"
            className="text-destructive hover:bg-destructive/10 hover:text-destructive"
            disabled={removing}
            onClick={() =>
              void runDelete({
                noun: "template",
                name: value.name,
                redirectTo: "/settings/registry/templates",
                onConfirm: () => {
                  const formData = new FormData();
                  formData.set("id", value.id);
                  return deleteTemplateAction(IDLE, formData);
                },
              })
            }
          >
            <Trash2 />
            {removing ? "Deleting…" : "Delete template"}
          </Button>
          {deleteDialog}
        </>
      ) : null}
    </div>
  );
}
