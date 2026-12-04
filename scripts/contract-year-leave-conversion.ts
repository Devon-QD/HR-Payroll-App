import "dotenv/config";

import { writeFileSync } from "node:fs";

import type {
  ContractConversionPlan,
  ConversionPlanSet,
  LeaveTypeConversion,
} from "../src/modules/hr/services/contract-year-conversion";

/**
 * Split running fixed-term contracts' whole-contract leave balances into
 * contract years.
 *
 *   Dry run (default, read-only; prints a before/after report):
 *     npx tsx scripts/contract-year-leave-conversion.ts [--as-of YYYY-MM-DD]
 *        [--contract CON-00011 ...] [--out report.md]
 *
 *   Apply (only after the owner has approved the dry-run report):
 *     npx tsx scripts/contract-year-leave-conversion.ts --apply \
 *        --approved-by "Owner, 2026-12-10, email ref" [--as-of ...] [--contract ...]
 *
 * Apply writes one transaction per contract with an audit event. It never
 * deletes or rewrites history: the whole-contract row is marked superseded
 * and kept. Running it again changes nothing.
 */

function args(name: string): string[] {
  const values: string[] = [];
  process.argv.forEach((arg, i) => {
    if (arg === name && process.argv[i + 1]) values.push(process.argv[i + 1]);
  });
  return values;
}

function parseAsOf(): Date | undefined {
  const value = args("--as-of")[0];
  if (!value) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error("--as-of needs a date like 2027-01-01");
  }
  return new Date(`${value}T00:00:00.000Z`);
}

const fmtDate = (value: Date) => value.toISOString().slice(0, 10);

function days(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/0$/, "");
}

function yearEndText(lt: LeaveTypeConversion, i: number, plan: ContractConversionPlan): string {
  const year = lt.plan.years[i];
  if (year.ended) {
    if (year.heldForReserved) return "ended; waits for HR (leave still booked)";
    const parts = [];
    if (year.carriedOut > 0) parts.push(`${days(year.carriedOut)} carried to year ${year.index + 1}`);
    parts.push(year.isLast ? `${days(year.lost)} lost (contract ended)` : `${days(year.lost)} lost`);
    return parts.join(", ");
  }
  if (!year.open) return `opens ${fmtDate(year.start)}`;
  if (year.isLast) return `unused lost on ${fmtDate(plan.contractEnd)} (contract end)`;
  if (lt.rules.carryForwardAllowed) {
    const cap = lt.rules.carryForwardLimit;
    return cap == null
      ? `unused rolls into year ${year.index + 1}; anything unused by ${fmtDate(plan.contractEnd)} is lost`
      : `up to ${days(cap)} roll into year ${year.index + 1}, the rest lost on ${fmtDate(year.end)}`;
  }
  return `unused lost on ${fmtDate(year.end)}`;
}

function renderContract(plan: ContractConversionPlan): string {
  const lines: string[] = [];
  lines.push(
    `### ${plan.contractNumber ?? "(no number)"} · ${plan.employeeName} · ${fmtDate(plan.contractStart)} to ${fmtDate(plan.contractEnd)}`,
    "",
  );
  for (const blocker of plan.blockers) lines.push(`- **Not converted:** ${blocker}`);
  lines.push(
    "| Leave | | Dates | Allowance | Carried in | Taken | Booked | Left | Year end |",
    "|---|---|---|---:|---:|---:|---:|---:|---|",
  );
  for (const lt of plan.leaveTypes) {
    const old = lt.oldRow;
    const oldOther = old.openingBalance + old.carriedForward + old.adjustments + old.accrued - old.expired;
    lines.push(
      `| **${lt.name}** | **now: one balance** | ${fmtDate(old.cycleStart)} to ${fmtDate(old.cycleEnd)} | ${days(old.entitlement)}${oldOther ? ` (+${days(oldOther)} other)` : ""} | | ${days(old.taken)} | ${days(old.reserved)} | **${days(old.availableBalance)}** | for the whole contract |`,
    );
    lt.plan.years.forEach((year, i) => {
      const leftText = year.open
        ? year.ended && !year.heldForReserved
          ? "0"
          : `**${days(year.left)}**`
        : "";
      lines.push(
        `| | year ${year.index}${year.partial ? " (part)" : ""} | ${fmtDate(year.start)} to ${fmtDate(year.end)} | ${days(year.grant)}${year.grantSource ? "" : " (none set)"}${year.other ? ` (+${days(year.other)} other)` : ""} | ${year.carriedIn ? days(year.carriedIn) : ""} | ${year.taken ? days(year.taken) : ""} | ${year.reserved ? days(year.reserved) : ""} | ${leftText} | ${yearEndText(lt, i, plan)} |`,
      );
    });
    if (lt.relabelOnly) {
      lines.push(`| | | | | | | | | one contract year: balance kept as it is, marked as a contract year |`);
    }
  }
  const notes = plan.leaveTypes.flatMap((lt) =>
    [
      ...lt.plan.warnings.map((w) => `${lt.name}: ${w}`),
      ...lt.requests
        .filter((r) => r.daysByYear.size > 1)
        .map((r) => `${lt.name}: request ${r.requestNumber ?? r.requestId} spans two contract years; its days are split between them.`),
    ],
  );
  if (notes.length) {
    lines.push("", ...notes.map((note) => `- ${note}`));
  }
  lines.push("");
  return lines.join("\n");
}

function renderReport(set: ConversionPlanSet): string {
  const lines: string[] = [];
  const contracts = set.contracts;
  lines.push(
    `# Contract-year leave: dry run as of ${fmtDate(set.asOf)}`,
    "",
    "Read-only. Nothing has been changed. For each running fixed-term contract: the one balance per leave type it has today (covering the whole contract), and the contract-year balances it would get instead.",
    "",
    "- **Allowance**: that contract year's days (from the contract's leave-year table; a part last year is pro-rated).",
    "- **Taken / Booked**: leave already taken or waiting for approval, placed in the contract year its days fall in.",
    "- **Left**: left now in the current contract year (or at the end of a year that has already ended).",
    "- Vacation rolls into the next contract year; sick and personal leave do not. Anything unused when the contract ends is lost.",
    "",
  );

  const byType = new Map<string, { before: number; after: number; name: string }>();
  for (const plan of contracts) {
    for (const lt of plan.leaveTypes) {
      const entry = byType.get(lt.code) ?? { before: 0, after: 0, name: lt.name };
      entry.before += lt.oldRow.availableBalance;
      entry.after += lt.plan.years
        .filter((y) => y.open && !(y.ended && !y.heldForReserved))
        .reduce((sum, y) => sum + y.left, 0);
      byType.set(lt.code, entry);
    }
  }

  lines.push(
    "## Summary",
    "",
    `- Contracts: **${contracts.length}** (${contracts.filter((c) => c.blockers.length === 0).length} can be converted; ${contracts.filter((c) => c.blockers.length > 0).length} have something to check first).`,
    `- Organisation leave year setting: ${Object.values(set.organizationLeaveYear).join(", ") || "not set (contract period)"}. Converted contracts keep contract years whatever this says; choose "Contract year" in Settings → Leave year so new fixed-term contracts start on contract years too.`,
    "",
    "| Leave | Days left today (all contracts, whole-contract balances) | Days left after (current contract years) |",
    "|---|---:|---:|",
    ...[...byType.values()].map((t) => `| ${t.name} | ${days(t.before)} | ${days(t.after)} |`),
    "",
  );

  const mismatches = new Map<string, string[]>();
  for (const plan of contracts) {
    for (const lt of plan.leaveTypes) {
      if (lt.ruleMismatches.length) mismatches.set(lt.name, lt.ruleMismatches);
    }
  }
  if (mismatches.size) {
    lines.push(
      "## Leave type settings to change before converting",
      "",
      "The conversion will not run until these match the owner's rules (Settings → Leave → Leave types → edit, under \"Leave year and year end\"). The figures below already assume the owner's rules.",
      "",
      ...[...mismatches.entries()].map(([name, list]) => `- **${name}**: ${list.join("; ")}`),
      "",
    );
  }

  lines.push("## Contracts", "");
  for (const plan of contracts) lines.push(renderContract(plan));
  return lines.join("\n");
}

async function main() {
  const { planContractYearConversions, applyContractYearConversion } = await import(
    "../src/modules/hr/services/contract-year-conversion"
  );
  const { ownerContractYearCarryRules, planContractYearLeave } = await import(
    "../src/modules/hr/lib/contract-year-leave"
  );

  const asOf = parseAsOf() ?? new Date();
  const contractNumbers = args("--contract");
  const apply = process.argv.includes("--apply");
  const approvedBy = args("--approved-by")[0] ?? "";

  const set = await planContractYearConversions({ asOf, contractNumbers });

  if (!apply) {
    // The report shows the owner's rules; where a leave type differs today,
    // re-plan that type with the owner's rules (and list the setting).
    for (const plan of set.contracts) {
      for (const lt of plan.leaveTypes) {
        const owner = ownerContractYearCarryRules(lt.kind);
        if (!owner || lt.ruleMismatches.length === 0) continue;
        const usage = lt.requests.flatMap((r) =>
          [...r.daysByYear.entries()].map(([index, quantity]) => ({
            date: lt.plan.years.find((y) => y.index === index)!.start,
            quantity,
            bucket: r.bucket,
          })),
        );
        lt.plan = planContractYearLeave({
          kind: lt.kind,
          cycles: lt.plan.years.map((y) => ({
            start: y.start,
            end: y.end,
            yearStart: y.start,
            yearEnd: y.end,
            partialStart: false,
            partialEnd: y.partial,
            index: y.index,
            isLast: y.isLast,
          })),
          grants: lt.plan.years.map((y) => (y.grantSource ? { days: y.grant, source: y.grantSource } : null)),
          rules: owner,
          usage,
          openingAndCarried: lt.oldRow.openingBalance + lt.oldRow.carriedForward,
          dated: lt.plan.years
            .map((y, i) => ({ date: y.start, quantity: y.other - (i === 0 ? lt.oldRow.openingBalance + lt.oldRow.carriedForward : 0) }))
            .filter((d) => d.quantity !== 0),
          ledgerTaken: lt.oldRow.taken,
          ledgerReserved: lt.oldRow.reserved,
          asOf: set.asOf,
        });
        lt.rules = owner;
      }
    }
    const report = renderReport(set);
    const out = args("--out")[0];
    if (out) {
      writeFileSync(out, report);
      console.log(`dry run: ${set.contracts.length} contract(s); report written to ${out}`);
    } else {
      console.log(report);
    }
    return;
  }

  if (approvedBy.trim().length < 3) {
    throw new Error('--apply needs --approved-by "<who approved, when, reference>"');
  }

  const results = [];
  for (const plan of set.contracts) {
    try {
      results.push(
        await applyContractYearConversion({ contractId: plan.contractId, asOf: set.asOf, approvedBy }),
      );
    } catch (error) {
      results.push({
        contractId: plan.contractId,
        converted: false,
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  }
  const converted = results.filter((r) => r.converted).length;
  console.log(JSON.stringify({ asOf: fmtDate(set.asOf), approvedBy, contracts: set.contracts.length, converted, results }, null, 2));
  if (results.some((r) => !r.converted && r.reason && r.reason !== "nothing to convert")) {
    process.exitCode = 1;
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    const { prisma } = await import("../lib/prisma");
    await prisma.$disconnect();
  });
