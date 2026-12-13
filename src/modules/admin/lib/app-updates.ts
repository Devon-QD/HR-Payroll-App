/**
 * Settings → Updates: compares the running version with the newest released
 * one on GitHub. The released version is whatever the branch every install
 * deploys from holds: `release.json` for the number, and the generated
 * changelog for what each version brought.
 */
import { compareVersionsDesc } from "./changelog";

const RELEASES = "https://raw.githubusercontent.com/Devon-QD/HR-Payroll-App/deploy/ubuntu-portainer";
export const LATEST_RELEASE_URL = `${RELEASES}/release.json`;
export const RELEASED_CHANGELOG_URL = `${RELEASES}/src/modules/admin/data/changelog.generated.json`;

const VERSION = /^v\d+\.\d+\.\d+$/;

export type MissingVersion = { version: string; title: string };

export type UpdateCheck =
  | { status: "current"; running: string; latest: string }
  /** Running something newer than the released version, e.g. a test build. */
  | { status: "ahead"; running: string; latest: string }
  | { status: "available"; running: string; latest: string; missing: MissingVersion[] }
  | { status: "unknown"; message: string };

/** "v1.2.3" from release.json's content, or null when it isn't one. */
export function readReleaseTag(value: unknown): string | null {
  const tag = value && typeof value === "object" ? (value as { tag?: unknown }).tag : null;
  return typeof tag === "string" && VERSION.test(tag.trim()) ? tag.trim() : null;
}

/** Versions after the running one, up to the latest, newest first. */
export function readMissingVersions(changelog: unknown, running: string, latest: string): MissingVersion[] {
  if (!Array.isArray(changelog)) return [];
  return changelog
    .flatMap((entry: unknown) => {
      const { version, title } = (entry ?? {}) as { version?: unknown; title?: unknown };
      if (typeof version !== "string" || !VERSION.test(version)) return [];
      return [{ version, title: typeof title === "string" ? title.slice(0, 200) : "" }];
    })
    .filter((entry) => compareVersionsDesc(running, entry.version) > 0 && compareVersionsDesc(entry.version, latest) >= 0)
    .sort((a, b) => compareVersionsDesc(a.version, b.version));
}

export type FetchJson = (url: string) => Promise<unknown>;

export async function checkForNewVersion(runningVersion: string, fetchJson: FetchJson): Promise<UpdateCheck> {
  const running = `v${runningVersion}`;
  if (!VERSION.test(running)) return { status: "unknown", message: "This copy of the app doesn't have a version number, so it can't be compared." };
  let latest: string | null;
  try {
    latest = readReleaseTag(await fetchJson(LATEST_RELEASE_URL));
  } catch {
    return { status: "unknown", message: "Couldn't reach GitHub. Check that the server has internet access, then try again." };
  }
  if (!latest) return { status: "unknown", message: "GitHub answered, but not with a version number. Try again later." };
  const order = compareVersionsDesc(running, latest);
  if (order === 0) return { status: "current", running, latest };
  if (order < 0) return { status: "ahead", running, latest };
  // The notes are extra: an update is still reported when they can't be read.
  const changelog = await fetchJson(RELEASED_CHANGELOG_URL).catch(() => null);
  return { status: "available", running, latest, missing: readMissingVersions(changelog, running, latest) };
}
