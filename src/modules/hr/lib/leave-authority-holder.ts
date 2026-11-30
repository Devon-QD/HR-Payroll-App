/**
 * Pure rules for who may authorize leave on a reporting-line seat.
 * Prefer acting holders; ACTIVE + linked user only; skip governance seats.
 */

import { isGovernanceChartGroup } from "@/src/modules/hr/lib/position-chart-group";

export type LeaveAuthorityEmploymentStatus =
  | "ACTIVE"
  | "ON_LEAVE"
  | "SUSPENDED"
  | "TERMINATED"
  | string;

export type LeaveAuthorityCandidate = {
  isActing: boolean;
  employeeId: string;
  employeeName: string;
  employeeNumber?: string | null;
  employmentStatus: LeaveAuthorityEmploymentStatus | null | undefined;
  userId: string | null;
  userEmail: string | null;
  userName: string | null;
};

export type LeaveAuthoritySeat = {
  positionId: string;
  positionTitle: string;
  reportsToPositionId: string | null;
  chartGroup: string | null;
  candidates: LeaveAuthorityCandidate[];
};

export type LeaveAuthorityResolution =
  | {
      ok: true;
      seat: LeaveAuthoritySeat;
      holder: LeaveAuthorityCandidate;
      escalated: boolean;
      hopsEscalated: number;
      usedActing: boolean;
    }
  | {
      ok: false;
      reason:
        | "NO_REPORTING_LINE"
        | "NO_USABLE_AUTHORITY"
        | "GOVERNANCE_ONLY";
      lastSeat: LeaveAuthoritySeat | null;
      hopsEscalated: number;
    };

export function isLeaveAuthorityEmploymentUsable(
  status: LeaveAuthorityEmploymentStatus | null | undefined,
): boolean {
  return status === "ACTIVE" || status == null;
}

export function isLeaveAuthorityCandidateUsable(
  candidate: LeaveAuthorityCandidate,
): boolean {
  if (!candidate.userId) {
    return false;
  }
  if (!isLeaveAuthorityEmploymentUsable(candidate.employmentStatus)) {
    return false;
  }
  return true;
}

/**
 * Prefer acting, then any usable ACTIVE holder with a linked user.
 */
export function pickLeaveAuthorityHolder(
  candidates: LeaveAuthorityCandidate[],
): LeaveAuthorityCandidate | null {
  const usable = candidates.filter(isLeaveAuthorityCandidateUsable);
  if (usable.length === 0) {
    return null;
  }
  const acting = usable.find((item) => item.isActing);
  return acting ?? usable[0] ?? null;
}

export function seatIsSkippedForLeaveAuthority(
  seat: Pick<LeaveAuthoritySeat, "chartGroup">,
): boolean {
  return isGovernanceChartGroup(seat.chartGroup);
}

/**
 * Walk from the first supervisory seat upward until a usable leave authorizer
 * is found. Skips governance seats and unusable incumbents.
 */
export function resolveLeaveAuthorityAlongReportingLine(input: {
  /** First seat to try (usually immediate reportsTo). */
  startSeatId: string | null;
  seatsById: Map<string, LeaveAuthoritySeat>;
  maxHops?: number;
}): LeaveAuthorityResolution {
  const maxHops = input.maxHops ?? 50;

  if (!input.startSeatId) {
    return {
      ok: false,
      reason: "NO_REPORTING_LINE",
      lastSeat: null,
      hopsEscalated: 0,
    };
  }

  let currentId: string | null = input.startSeatId;
  let hopsEscalated = 0;
  let visitedGovernanceOnly = false;
  let lastSeat: LeaveAuthoritySeat | null = null;
  const visited = new Set<string>();

  while (currentId && hopsEscalated < maxHops) {
    if (visited.has(currentId)) {
      break;
    }
    visited.add(currentId);

    const seat = input.seatsById.get(currentId);
    if (!seat) {
      break;
    }
    lastSeat = seat;

    if (seatIsSkippedForLeaveAuthority(seat)) {
      visitedGovernanceOnly = true;
      currentId = seat.reportsToPositionId;
      hopsEscalated += 1;
      continue;
    }

    const holder = pickLeaveAuthorityHolder(seat.candidates);
    if (holder) {
      return {
        ok: true,
        seat,
        holder,
        escalated: hopsEscalated > 0,
        hopsEscalated,
        usedActing: holder.isActing,
      };
    }

    currentId = seat.reportsToPositionId;
    hopsEscalated += 1;
  }

  if (visitedGovernanceOnly && !lastSeat) {
    return {
      ok: false,
      reason: "GOVERNANCE_ONLY",
      lastSeat: null,
      hopsEscalated,
    };
  }

  return {
    ok: false,
    reason: "NO_USABLE_AUTHORITY",
    lastSeat,
    hopsEscalated,
  };
}
