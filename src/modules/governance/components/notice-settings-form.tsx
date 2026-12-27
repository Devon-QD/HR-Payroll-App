"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CalmCard } from "@/src/components/record/detail";
import { saveWorkflowNotices } from "@/src/modules/governance/actions/workspace";
import { useChange } from "@/src/modules/governance/components/use-change";
import { NOTICES, type NoticeSettings, type NoticeTopic } from "@/src/modules/governance/lib/notices";

export function NoticeSettingsForm({ settings, canEdit }: { settings: NoticeSettings; canEdit: boolean }) {
  const [s, set] = useState(settings);
  const change = useChange();
  const flip = (topic: NoticeTopic, channel: "app" | "email", on: boolean) => set({ ...s, topics: { ...s.topics, [topic]: { ...s.topics[topic], [channel]: on } } });
  return (
    <CalmCard title="Notices">
      <fieldset disabled={!canEdit || change.pending} className="space-y-4 text-sm" data-testid="notice-settings">
        <p className="text-muted-foreground">Each person can also switch off notices they do not want in their own preferences. Some always show in the app, because the work would stop without them.</p>
        <table className="phone-cards w-full">
          <caption className="sr-only">Which workflow notices are sent</caption>
          <thead className="text-left text-xs text-muted-foreground"><tr><th scope="col" className="py-2 font-medium">Notice</th><th scope="col" className="w-24 text-center font-medium">In the app</th><th scope="col" className="w-24 text-center font-medium">Email</th></tr></thead>
          <tbody className="divide-y divide-border">
            {NOTICES.map((n) => (
              <tr key={n.topic}>
                <th scope="row" className="py-2.5 pr-3 text-left font-normal"><span className="block font-medium">{n.label}</span><span className="block text-xs text-muted-foreground">{n.about}</span></th>
                <td data-label="In the app" className="text-center">{n.always ? <span className="text-xs text-muted-foreground">Always</span> : <input type="checkbox" checked={s.topics[n.topic].app} onChange={(e) => flip(n.topic, "app", e.target.checked)} aria-label={`${n.label}: in the app`} />}</td>
                <td data-label="Email" className="text-center"><input type="checkbox" checked={s.topics[n.topic].email} onChange={(e) => flip(n.topic, "email", e.target.checked)} aria-label={`${n.label}: email`} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="grid gap-4 sm:grid-cols-2">
          <div><label htmlFor="notice-warn" className="block font-medium">Warn before a deadline (hours)</label><Input id="notice-warn" type="number" min={1} max={240} className="mt-1.5 w-28" value={s.warnHours || ""} onChange={(e) => set({ ...s, warnHours: Number(e.target.value) })} /></div>
          <div><label htmlFor="notice-max" className="block font-medium">Most reminders for one piece of work</label><Input id="notice-max" type="number" min={1} max={50} placeholder="No limit" className="mt-1.5 w-28" value={s.maxReminders ?? ""} onChange={(e) => set({ ...s, maxReminders: e.target.value === "" ? null : Number(e.target.value) })} /></div>
        </div>
        <p className="text-xs text-muted-foreground">How long a stage has, and how often it reminds, is set on the stage in Workflow Studio. Several reminders for one person are sent as one.</p>
        {canEdit ? <div className="flex items-center gap-3"><Button type="button" onClick={() => change.run(() => saveWorkflowNotices(s))} data-testid="notice-save">{change.pending ? "Saving…" : "Save notices"}</Button>{change.error ? <p role="alert" className="text-destructive">{change.error}</p> : null}</div> : null}
      </fieldset>
    </CalmCard>
  );
}
