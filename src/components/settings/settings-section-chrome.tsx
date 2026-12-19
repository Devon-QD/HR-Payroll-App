import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { SettingsPageTabs } from "@/src/components/settings/settings-page-tabs";
import {
  SETTINGS_HEADER_ACTIONS_SLOT_CLASS,
  SETTINGS_SHELL_SIZE,
} from "@/src/components/settings/settings-shell";

type SettingsSectionChromeProps = {
  title: string;
  description?: ReactNode;
  icon?: LucideIcon;
  code?: string;
  section?: string;
  status?: ReactNode;
  badge?: ReactNode;
  avatar?: ReactNode | string;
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
  actions,
  children,
  className,
}: SettingsSectionChromeProps) {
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
        actions={
          <div className={SETTINGS_HEADER_ACTIONS_SLOT_CLASS}>{actions}</div>
        }
      />
      <SettingsPageTabs />
      {children}
    </PageShell>
  );
}
