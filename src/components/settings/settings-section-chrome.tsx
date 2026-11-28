import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import {
  SETTINGS_BACK_LABEL,
  SETTINGS_HEADER_ACTIONS_SLOT_CLASS,
  SETTINGS_HUB_HREF,
  SETTINGS_SHELL_SIZE,
} from "@/src/components/settings/settings-shell";

type SettingsSectionChromeProps = {
  title: string;
  description?: string;
  icon?: LucideIcon;
  code?: string;
  section?: string;
  status?: ReactNode;
  badge?: ReactNode;
  avatar?: ReactNode | string;
  /**
   * Rare escape hatch: frosted Settings back when AppHeader crumbs cannot show.
   * Settings destinations normally use AppHeader crumbs only — never both
   * (crumbs XOR back). Prefer omitting this.
   */
  backToSettings?: boolean;
  /** Optional override when back should target a non-hub parent (rare). */
  backHref?: string;
  backLabel?: string;
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
};

/**
 * Shared Settings page chrome: fixed `xl` shell + reserved actions slot so
 * navigating between Settings destinations does not shift the title column.
 * Match frost AppShell — one `h1` via PageHeader only.
 */
export function SettingsSectionChrome({
  title,
  description,
  icon,
  code,
  section,
  status,
  badge,
  avatar,
  backToSettings = false,
  backHref,
  backLabel,
  actions,
  children,
  className,
}: SettingsSectionChromeProps) {
  const resolvedBackHref = backToSettings
    ? SETTINGS_HUB_HREF
    : backHref;
  const resolvedBackLabel = backToSettings
    ? SETTINGS_BACK_LABEL
    : backLabel;

  return (
    <PageShell size={SETTINGS_SHELL_SIZE} className={className}>
      <PageHeader
        title={title}
        description={description}
        icon={icon}
        code={code}
        section={section}
        status={status}
        badge={badge}
        avatar={avatar}
        backHref={resolvedBackHref}
        backLabel={resolvedBackLabel}
        actions={
          <div className={SETTINGS_HEADER_ACTIONS_SLOT_CLASS}>{actions}</div>
        }
      />
      {children}
    </PageShell>
  );
}
