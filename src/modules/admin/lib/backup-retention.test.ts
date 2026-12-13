import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

const LIB = resolve(process.cwd(), "deploy/backup/hr-backup-lib.sh");
const name = (stamp: string) => `hr-payroll-${stamp}Z.tar.gpg`;

/** Which of these backups the server's scripts would delete. */
function expired(tier: string, keep: string, names: string[], recent?: number): string[] {
  const out = execFileSync("bash", ["-c", `set -Eeuo pipefail; . "$1"; expired_backups "$2" "$3"`, "_", LIB, tier, keep], {
    input: names.join("\n") + "\n",
    encoding: "utf8",
    env: { ...process.env, ...(recent === undefined ? {} : { KEEP_RECENT: String(recent) }) },
  });
  return out.split("\n").filter(Boolean);
}

const days = (count: number) => Array.from({ length: count }, (_, i) => `202612${String(i + 1).padStart(2, "0")}`);

describe("which backups the server deletes", () => {
  it("keeps 14 days however many backups one day has", () => {
    const nightly = days(14).map((day) => name(`${day}T060000`));
    const busyDay = Array.from({ length: 30 }, (_, i) => name(`20261214T1200${String(i).padStart(2, "0")}`));
    const gone = expired("daily", "14", [...nightly, ...busyDay]);
    expect(gone.filter((file) => !file.includes("20261214"))).toEqual([]);
    // The newest 14 of the busy day stay; the rest of that day goes.
    expect(gone).toHaveLength(17);
    expect(gone).not.toContain(name("20261214T120029"));
  });

  it("keeps the last backup of a day, and drops the 15th day", () => {
    const names = days(15).flatMap((day) => [name(`${day}T060000`), name(`${day}T180000`)]);
    const gone = expired("daily", "14", names, 0);
    expect(gone).toContain(name("20261201T180000"));
    expect(gone).toContain(name("20261202T060000"));
    expect(gone).not.toContain(name("20261202T180000"));
    expect(gone).toHaveLength(16);
  });

  it("keeps one per Sunday and one per month", () => {
    expect(expired("weekly", "8", [name("20261206T060000"), name("20261213T060000"), name("20261213T112502")])).toEqual([name("20261213T060000")]);
    expect(expired("monthly", "2", [name("20261001T060000"), name("20261101T060000"), name("20261201T060000"), name("20261201T090000")])).toEqual([
      name("20261201T060000"),
      name("20261001T060000"),
    ]);
  });

  it("never names other files, an empty folder, or the only backup", () => {
    expect(expired("daily", "1", ["notes.txt", "hr-payroll-old.tar.gpg"], 0)).toEqual([]);
    expect(expired("daily", "14", [])).toEqual([]);
    expect(expired("daily", "oops", [name("20261213T060000")], 0)).toEqual([]);
    expect(expired("daily", "0", [name("20261213T060000")], 0)).toEqual([]);
  });
});
