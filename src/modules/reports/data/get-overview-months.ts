import "server-only";

import { prisma } from "@/lib/prisma";
import { getInsights } from "@/src/modules/reports/data/get-insights";
import type { MonthKey } from "@/src/modules/reports/lib/insights-math";
import { openAtMonthEnd, usuallyWithin } from "@/src/modules/reports/lib/overview-words";

export type OverviewMonths = {
  /** Six months, oldest first; the last one is this month. */
  months: MonthKey[];
  headcount: number[];
  joined: number;
  left: number;
  /** Days of approved leave that started in each month. */
  leaveDays: number[];
  contractsEnding: { name: string; date: string }[];
  help: { openBefore: number; closedThisMonth: number; usually: string | null };
  overdueLoansBefore: number | null;
};

/**
 * The organisation overview beside the month before. People and leave come
 * from Insights, so both pages always agree.
 */
export async function getOverviewMonths(
  organizationId: string,
  options: { includeAssets: boolean },
  now = new Date(),
): Promise<OverviewMonths> {
  const insights = await getInsights(organizationId, { includePayroll: false, includeExpenses: false, months: 6 }, now);
  const { months } = insights;
  const thisMonth = months[months.length - 1]!;
  const lastMonth = months[months.length - 2]!;
  const from = new Date(`${thisMonth}-01T00:00:00.000Z`);
  const [tickets, loans] = await Promise.all([
    prisma.helpDeskTicket.findMany({
      where: { organizationId, deletedAt: null, createdAt: { lte: now }, OR: [{ resolvedAt: null, closedAt: null }, { resolvedAt: { gte: from } }, { closedAt: { gte: from } }] },
      select: { createdAt: true, resolvedAt: true, closedAt: true },
    }),
    options.includeAssets
      ? prisma.assetAssignment.findMany({
          where: { organizationId, expectedReturnAt: { lt: from }, OR: [{ returnedAt: null }, { returnedAt: { gte: from } }] },
          select: { expectedReturnAt: true, returnedAt: true },
        })
      : null,
  ]);
  const spans = tickets.map((ticket) => ({ from: ticket.createdAt, to: ticket.resolvedAt ?? ticket.closedAt }));
  const closed = spans.flatMap((span) => (span.to && span.to >= from ? [{ from: span.from, to: span.to }] : []));
  return {
    months,
    headcount: insights.people.headcountByMonth,
    joined: insights.people.startersByMonth.at(-1) ?? 0,
    left: insights.people.leaversByMonth.at(-1) ?? 0,
    leaveDays: insights.leave.daysByMonth,
    contractsEnding: insights.endingSoon.filter((row) => row.kind === "Contract").map(({ name, date }) => ({ name, date })),
    help: { openBefore: openAtMonthEnd(spans, lastMonth), closedThisMonth: closed.length, usually: usuallyWithin(closed) },
    overdueLoansBefore: loans ? openAtMonthEnd(loans.map((loan) => ({ from: loan.expectedReturnAt!, to: loan.returnedAt })), lastMonth) : null,
  };
}
