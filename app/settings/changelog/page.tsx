import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Sparkles } from "lucide-react";

import { NotFoundState } from "@/src/components/app/states/states";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { appConfig } from "@/src/config/app.config";
import { SETTINGS_ACCESS_PERMISSIONS } from "@/src/config/settings-nav.config";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { ChangelogView } from "@/src/modules/admin/components/changelog-view";
import { visibleChangelog, type ChangelogEntry } from "@/src/modules/admin/lib/changelog";
import changelog from "@/src/modules/admin/data/changelog.generated.json";

export const metadata: Metadata = {
  title: "What's new",
};

/** Anyone who can open Settings sees what changed in each version. */
export default async function ChangelogPage() {
  const capabilities = await getUserCapabilities();
  if (!capabilities) redirect("/login");
  if (!capabilities.canAny(...SETTINGS_ACCESS_PERMISSIONS)) {
    return <NotFoundState description="What's new is part of Settings." />;
  }
  const running = appConfig.version === "dev" ? null : appConfig.version;
  const entries = visibleChangelog(changelog as ChangelogEntry[], running);
  return (
    <SettingsSectionChrome
      title="What's new"
      section="Changelog"
      description="What changed in each version of the app, newest first. A version appears here once it is live."
      icon={Sparkles}
    >
      <ChangelogView entries={entries} currentVersion={running} />
    </SettingsSectionChrome>
  );
}
