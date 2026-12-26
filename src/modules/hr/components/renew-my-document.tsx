"use client";

import { useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { Check } from "lucide-react";

import { Button } from "@/components/ui/button";
import { FormBottomBar } from "@/src/components/layout/form-bottom-bar";
import { renewMyDocument, type ExpiringDocumentState } from "@/src/modules/hr/actions/expiring-documents";
import { RenewDocumentFields } from "@/src/modules/hr/components/renew-document-fields";
import type { DocumentKind } from "@/src/modules/hr/lib/document-expiry";

const IDLE: ExpiringDocumentState = { status: "idle", message: "" };
const TALL = "h-12 px-5";

export function RenewMyDocument({
  document,
  today,
  title,
  intro,
}: {
  document: { kind: DocumentKind; id: string; name: string; number: string | null; replaced: boolean };
  today: string;
  title: string;
  intro: string;
}) {
  const [state, setState] = useState(IDLE);
  const [pending, start] = useTransition();
  const saved = state.status === "success";
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    start(async () => setState(await renewMyDocument(IDLE, formData)));
  };

  if (saved || document.replaced) {
    return (
      <>
        <section role="status" className="flex flex-col items-center gap-3 rounded-xl border border-border bg-card px-5 py-7 text-center" data-testid="renew-done">
          <span aria-hidden className="flex size-13 items-center justify-center rounded-full bg-success text-card">
            <Check className="size-7" strokeWidth={2.5} />
          </span>
          <h1 className="text-xl font-semibold text-heading">
            {saved ? `Your new ${document.name} is saved` : `Your new ${document.name} is already in your file`}
          </h1>
          <p className="text-sm text-muted-foreground">
            {saved ? `${state.message.split(". ").at(-1)} ` : ""}HR can see it, and this has left your To do. You&rsquo;ll be reminded again before it runs out.
          </p>
        </section>
        <div className="flex-1" />
        <FormBottomBar>
          <Button variant="outline" className={`${TALL} max-sm:flex-1`} nativeButton={false} render={<Link href="/me/documents" />}>
            Open my file
          </Button>
        </FormBottomBar>
      </>
    );
  }

  return (
    <form noValidate onSubmit={submit} className="flex flex-1 flex-col gap-4" data-testid="renew-my-document">
      <input type="hidden" name="kind" value={document.kind} />
      <input type="hidden" name="id" value={document.id} />
      <div>
        <h1 className="text-[1.375rem] leading-tight font-semibold text-heading">{title}</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">{intro}</p>
      </div>
      <section className="rounded-xl border border-border bg-card p-4">
        <RenewDocumentFields
          kind={document.kind}
          number={document.number}
          numberLabel="Number on it"
          copyLabel="Copy of the new one"
          today={today}
          errors={state.fieldErrors ?? {}}
          big
        />
      </section>
      <p className="text-[0.8125rem] text-muted-foreground">Your old one stays in your file. HR can see both.</p>
      <div className="flex-1" />
      <FormBottomBar note={state.status === "error" ? state.message : undefined} tone="destructive">
        <Button variant="outline" className={TALL} nativeButton={false} render={<Link href="/notifications" />}>
          Later
        </Button>
        <Button type="submit" className={`${TALL} max-sm:flex-1`} disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </Button>
      </FormBottomBar>
    </form>
  );
}
