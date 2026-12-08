import { WorkspaceEntityTabs } from "@/src/components/layout/workspace-entity-tabs";
import {
  assetSections,
  assetSetupLinks,
  type AssetNavAccess,
  type AssetSectionKey,
  type AssetSetupKey,
} from "@/src/modules/assets/lib/asset-sections";

/** The Assets module's tabs, shown under the title of each Assets hub page. */
export function AssetSectionTabs({ access, current }: { access: AssetNavAccess; current: AssetSectionKey }) {
  return (
    <WorkspaceEntityTabs
      ariaLabel="Assets sections"
      shellDuplicate
      tabs={assetSections(access).map((section) => ({
        id: section.key,
        href: section.href,
        label: section.label,
        current: section.key === current,
      }))}
    />
  );
}

/** Setup's own pages, under the Assets tabs. Hidden when there is only one. */
export function AssetSetupTabs({ access, current }: { access: AssetNavAccess; current: AssetSetupKey }) {
  const links = assetSetupLinks(access);
  if (links.length < 2) return null;
  return (
    <WorkspaceEntityTabs
      ariaLabel="Assets setup pages"
      className="-mt-3 border-b-0 pb-0 sm:-mt-5"
      tabs={links.map((link) => ({ id: link.key, href: link.href, label: link.label, current: link.key === current }))}
    />
  );
}
