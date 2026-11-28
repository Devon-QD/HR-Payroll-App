"use client";

import { useMemo, useState } from "react";
import { Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { UI_TYPOGRAPHY } from "@/src/config/ui-typography";
import { CreateModal } from "@/src/components/create-modal";
import {
  LoadProgressDialog,
  idleLoad,
  useLoadProgressTick,
} from "@/src/components/load-progress-dialog";
import { OverflowMenu } from "@/src/components/overflow-menu";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import {
  HubMetricGrid,
  HubMetricTile,
  HubPanel,
  HubQueuePanel,
} from "@/src/components/layout/hub-ui";
import { ProgressFill } from "@/src/components/progress-fill";
import { UI_ELEVATION } from "@/src/config/ui-elevation";

type LoadPhase = "prepare" | "write" | "done";

const LOAD_CAPS: Record<LoadPhase, number> = {
  prepare: 35,
  write: 85,
  done: 100,
};

const MOCK_ROWS = [
  { id: "1", code: "EMP-1042", name: "A. Persad", meta: "Leave · Pending" },
  { id: "2", code: "EMP-1088", name: "J. Mohammed", meta: "Contract · 28d" },
  { id: "3", code: "EMP-1101", name: "S. Khan", meta: "Probation · 12d" },
];

/**
 * Unlinked chrome catalog — real shared components in the AppShell visual language.
 * Visit `/design/shell-mock` while signed in.
 */
export default function ShellMockPage() {
  const [createOpen, setCreateOpen] = useState(false);
  const [load, setLoad] = useState(() => idleLoad<LoadPhase>("prepare"));
  const caps = useMemo(() => LOAD_CAPS, []);
  useLoadProgressTick(load, caps, setLoad);

  function startLoadDemo() {
    setLoad({
      open: true,
      phase: "prepare",
      pct: 4,
      status: "Preparing…",
      canCancel: true,
    });
    window.setTimeout(() => {
      setLoad((cur) =>
        cur.open
          ? {
              ...cur,
              phase: "write",
              status: "Writing…",
              canCancel: false,
              pct: Math.max(cur.pct, 36),
            }
          : cur,
      );
    }, 1600);
    window.setTimeout(() => {
      setLoad((cur) =>
        cur.open
          ? {
              ...cur,
              phase: "done",
              status: "Done",
              pct: 100,
              canCancel: false,
            }
          : cur,
      );
    }, 3200);
    window.setTimeout(() => {
      setLoad(idleLoad<LoadPhase>("prepare"));
    }, 4200);
  }

  return (
    <PageShell size="lg">
      <PageHeader
        code="ORG"
        title="Design catalog"
        section="Shell mock"
        description="Shared chrome preview — identity row, modal create, ⋮ menu, ProgressFill. See docs/ia-chrome.md. Not linked from nav."
        status={<Badge variant="secondary">Dev</Badge>}
        actions={
          <Button type="button" onClick={() => setCreateOpen(true)}>
            <Plus className="size-4" aria-hidden />
            New sample
          </Button>
        }
      />

      <HubPanel className="space-y-2 text-sm text-muted-foreground">
        <p className="text-sm font-semibold tracking-wide uppercase text-foreground">
          Chrome contract
        </p>
        <ul className="list-inside list-disc space-y-1">
          <li>
            Identity row <code className="text-xs">[code] [name] / [section]</code>{" "}
            on entity pages — never a second bold title.
          </li>
          <li>
            One crumb source: AppHeader trail <em>or</em> frosted page Back, not
            both restating the same labels.
          </li>
          <li>
            Short creates → CreateModal; hire / contract / pay-run stay full
            pages.
          </li>
          <li>Settings hub is catalog SoT — no AdministrationNav strip.</li>
        </ul>
      </HubPanel>

      <HubMetricGrid columns={3}>
        <HubMetricTile label="Open items" value={12} hint="Sample KPI" />
        <HubMetricTile
          label="At risk"
          value={3}
          hint="Warning tone"
          emphasize
        />
        <HubMetricTile label="Complete" value={41} hint="Neutral" />
      </HubMetricGrid>

      <div className="grid gap-5 lg:grid-cols-2">
        <HubQueuePanel
          title="Sample queue"
          href="/design/shell-mock"
          linkLabel="Refresh"
          count={MOCK_ROWS.length}
          empty="No rows"
        >
          <ul className="divide-y divide-border/70">
            {MOCK_ROWS.map((row) => (
              <li
                key={row.id}
                className="flex items-center justify-between gap-3 py-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">
                    <span className="text-muted-foreground mr-2 font-mono text-xs">
                      {row.code}
                    </span>
                    {row.name}
                  </p>
                  <p className="text-xs text-muted-foreground">{row.meta}</p>
                </div>
                <OverflowMenu
                  label={`Actions for ${row.name}`}
                  testId={`mock-row-${row.id}`}
                  items={[
                    {
                      key: "edit",
                      label: "Edit",
                      onSelect: () => undefined,
                    },
                    {
                      key: "delete",
                      label: "Delete",
                      destructive: true,
                      separatorBefore: true,
                      onSelect: () => undefined,
                    },
                  ]}
                />
              </li>
            ))}
          </ul>
        </HubQueuePanel>

        <HubPanel className="space-y-4">
          <p className="text-sm font-semibold tracking-wide uppercase">
            ProgressFill
          </p>
          <ProgressFill value={72} label="On track" tone="success" />
          <ProgressFill
            value={48}
            label="At risk"
            tone="warning"
            layout="inline"
          />
          <ProgressFill value={18} tone="danger" layout="inline" />
          <div className="flex flex-wrap gap-2 pt-2">
            <Button type="button" variant="outline" onClick={startLoadDemo}>
              Demo load modal
            </Button>
          </div>
        </HubPanel>
      </div>

      <section className={`space-y-3 p-4 ${UI_ELEVATION.surface}`}>
        <p className="text-sm font-semibold tracking-wide uppercase">
          Field chrome
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label htmlFor="mock-input" className={UI_TYPOGRAPHY.fieldLabel}>
              Input
            </label>
            <Input id="mock-input" placeholder="Square border + focus ring" />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="mock-select" className={UI_TYPOGRAPHY.fieldLabel}>
              Select
            </label>
            <select id="mock-select" className="w-full" defaultValue="">
              <option value="" disabled>
                Choose…
              </option>
              <option value="a">Option A</option>
              <option value="b">Option B</option>
            </select>
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <label htmlFor="mock-ta" className={UI_TYPOGRAPHY.fieldLabel}>
              Textarea
            </label>
            <Textarea id="mock-ta" placeholder="Shared control chrome" rows={3} />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" defaultChecked />
            Checkbox (native accent)
          </label>
        </div>
      </section>

      <PageHeader
        backHref="/"
        backLabel="Dashboard"
        crumbs={[
          { label: "Home", href: "/" },
          { label: "Design" },
          { label: "Shell mock" },
        ]}
        title="Sub-page breadcrumbs"
        description="Frosted back arrow + themed crumbs for nested routes."
      />

      <CreateModal
        open={createOpen}
        onOpenChange={setCreateOpen}
        title="New sample"
        description="Shared create-modal pattern (demo only — no persistence)."
        confirmLabel="Create"
        onConfirm={() => setCreateOpen(false)}
      >
        <div className="space-y-1.5">
          <label htmlFor="create-name" className={UI_TYPOGRAPHY.fieldLabel}>
            Name
          </label>
          <Input id="create-name" placeholder="Sample name" />
        </div>
      </CreateModal>

      <LoadProgressDialog
        open={load.open}
        status={load.status}
        description="Determinate blocking progress — cancel locks after write starts."
        pct={load.pct}
        canCancel={load.canCancel}
        onCancel={() => setLoad(idleLoad<LoadPhase>("prepare"))}
        label="Load progress"
      />
    </PageShell>
  );
}
