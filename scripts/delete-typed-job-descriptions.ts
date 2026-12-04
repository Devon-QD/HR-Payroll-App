/**
 * One-off, owner-approved (Dec 2026): permanently delete the typed-in job
 * descriptions (hr.position_job_descriptions) and their criteria
 * (hr.job_description_criteria). Job descriptions are uploaded documents per
 * position from v0.47.0.
 *
 * Safe by default. Without --apply it only reports what it would delete and
 * what still points at those rows. It refuses to delete when:
 *   - the counts differ from what the owner approved (--expect-descriptions,
 *     --expect-criteria; defaults 10 and 402), or
 *   - anything other than the criteria references a job description (every
 *     foreign key to position_job_descriptions is checked, found from the
 *     database catalogue, not a fixed list), unless --allow-unlink is given.
 *     --allow-unlink needs the owner's separate approval: the database then
 *     clears those links (ON DELETE SET NULL) and the audit entry lists them.
 *
 * Before deleting it writes one audit entry with counts and ids only.
 *
 * Run: npx tsx scripts/delete-typed-job-descriptions.ts [--apply] [--allow-unlink]
 *        [--expect-descriptions 10] [--expect-criteria 402]
 */
import "dotenv/config";

import { prisma } from "../lib/prisma";

function arg(name: string): string | null {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? (process.argv[i + 1] ?? null) : null;
}
const flag = (name: string) => process.argv.includes(`--${name}`);

type Reference = { table: string; column: string; onDelete: string; rows: { id: string; jobDescriptionId: string }[] };

const ON_DELETE: Record<string, string> = { a: "NO ACTION", r: "RESTRICT", c: "CASCADE", n: "SET NULL", d: "SET DEFAULT" };

/** Every foreign key pointing at hr.position_job_descriptions, with the rows that use it. */
async function references(ids: string[]): Promise<Reference[]> {
  const keys = await prisma.$queryRawUnsafe<{ table_name: string; column_name: string; confdeltype: string }[]>(`
    SELECT (c.conrelid::regclass)::text AS table_name, a.attname AS column_name, c.confdeltype::text AS confdeltype
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
    WHERE c.contype = 'f' AND c.confrelid = 'hr.position_job_descriptions'::regclass
    ORDER BY 1, 2`);
  const out: Reference[] = [];
  for (const key of keys) {
    if (!/^[a-z_."]+$/i.test(key.table_name) || !/^[a-z_]+$/i.test(key.column_name)) throw new Error(`Unexpected name ${key.table_name}.${key.column_name}`);
    const rows = ids.length
      ? await prisma.$queryRawUnsafe<{ id: string; jobDescriptionId: string }[]>(
          `SELECT id::text AS id, "${key.column_name}"::text AS "jobDescriptionId" FROM ${key.table_name} WHERE "${key.column_name}" = ANY ($1::text[]) ORDER BY 1`,
          ids,
        )
      : [];
    out.push({ table: key.table_name, column: key.column_name, onDelete: ON_DELETE[key.confdeltype] ?? key.confdeltype, rows });
  }
  return out;
}

async function main() {
  const apply = flag("apply");
  const allowUnlink = flag("allow-unlink");
  const expectDescriptions = Number(arg("expect-descriptions") ?? 10);
  const expectCriteria = Number(arg("expect-criteria") ?? 402);

  const descriptions = await prisma.positionJobDescription.findMany({
    select: { id: true, positionId: true, position: { select: { department: { select: { organizationId: true } } } } },
    orderBy: { id: "asc" },
  });
  const ids = descriptions.map((d) => d.id);
  const criteria = await prisma.jobDescriptionCriterion.findMany({ where: { jobDescriptionId: { in: ids } }, select: { id: true }, orderBy: { id: "asc" } });
  const refs = await references(ids);
  const criteriaKey = refs.find((r) => r.table.endsWith("job_description_criteria"));
  const others = refs.filter((r) => r !== criteriaKey);
  const blocking = others.filter((r) => r.rows.length > 0);

  console.log(`Typed job descriptions: ${descriptions.length} (approved: ${expectDescriptions})`);
  console.log(`Criteria rows:          ${criteria.length} (approved: ${expectCriteria})`);
  console.log("Foreign keys to hr.position_job_descriptions:");
  for (const r of refs) console.log(`  ${r.table}.${r.column} (on delete ${r.onDelete}): ${r.rows.length} row(s)`);

  const problems: string[] = [];
  if (descriptions.length !== expectDescriptions) problems.push(`There are ${descriptions.length} job descriptions, not the ${expectDescriptions} approved.`);
  if (criteria.length !== expectCriteria) problems.push(`There are ${criteria.length} criteria rows, not the ${expectCriteria} approved.`);
  if (!criteriaKey || criteriaKey.onDelete !== "CASCADE") problems.push("The criteria foreign key is not ON DELETE CASCADE as expected.");
  const restrictive = others.filter((r) => r.rows.length > 0 && r.onDelete !== "SET NULL");
  if (restrictive.length) problems.push(`Rows reference job descriptions through a key that would block or cascade: ${restrictive.map((r) => r.table).join(", ")}.`);
  if (blocking.length && !allowUnlink) {
    problems.push(
      `Still referenced: ${blocking.map((r) => `${r.rows.length} in ${r.table}.${r.column}`).join(", ")}. Stopped as instructed. ` +
        "Deleting would clear those links (ON DELETE SET NULL); rerun with --allow-unlink only with the owner's approval.",
    );
  }
  if (problems.length) {
    for (const p of problems) console.error(`STOP: ${p}`);
    process.exitCode = 2;
    return;
  }
  if (!apply) {
    console.log("Dry run: nothing changed. Add --apply to delete.");
    return;
  }

  const organizationIds = [...new Set(descriptions.map((d) => d.position.department.organizationId))];
  await prisma.$transaction(async (tx) => {
    // The audit entry is written first, with counts and ids only.
    for (const organizationId of organizationIds) {
      const mine = descriptions.filter((d) => d.position.department.organizationId === organizationId).map((d) => d.id);
      const mineCriteria = await tx.jobDescriptionCriterion.findMany({ where: { jobDescriptionId: { in: mine } }, select: { id: true }, orderBy: { id: "asc" } });
      await tx.auditEvent.create({
        data: {
          organizationId,
          moduleKey: "hr",
          action: "job_description.typed.delete_all",
          entityType: "PositionJobDescription",
          entityId: null,
          description: `Owner-approved permanent deletion of ${mine.length} typed job descriptions and ${mineCriteria.length} criteria rows (replaced by uploaded documents, v0.47.0).`,
          oldValues: {
            jobDescriptionCount: mine.length,
            criteriaCount: mineCriteria.length,
            jobDescriptionIds: mine,
            criteriaIds: mineCriteria.map((c) => c.id),
            unlinked: others
              .filter((r) => r.rows.length)
              .map((r) => ({ table: r.table, column: r.column, ids: r.rows.filter((row) => mine.includes(row.jobDescriptionId)).map((row) => row.id) })),
          },
        },
      });
    }
    const deletedCriteria = await tx.jobDescriptionCriterion.deleteMany({ where: { jobDescriptionId: { in: ids } } });
    const deleted = await tx.positionJobDescription.deleteMany({ where: { id: { in: ids } } });
    if (deleted.count !== expectDescriptions || deletedCriteria.count !== expectCriteria) {
      throw new Error(`Deleted ${deleted.count} / ${deletedCriteria.count}, expected ${expectDescriptions} / ${expectCriteria}: rolled back.`);
    }
    console.log(`Deleted ${deleted.count} job descriptions and ${deletedCriteria.count} criteria rows.`);
  });
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
