/**
 * @deprecated Settings hub (`/settings`) is the catalog SoT.
 * Do not render a second admin strip on `/administration/*` pages —
 * use AppHeader crumbs (Settings › …); omit frosted backHref (see docs/ia-chrome.md).
 *
 * Kept as a no-op export so any leftover callers compile during migration.
 */
export function AdministrationNav(): null {
  return null;
}
