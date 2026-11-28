import {
  LEAVE_CATEGORY_COLORS,
  resolveLeaveBandColor,
  type LeaveSpanCategory,
} from "@/src/modules/hr/lib/employee-employment-span";

export { LEAVE_CATEGORY_COLORS };

/**
 * Resolve the accent colour for leave calendar / who’s-out surfaces.
 * Same order as the employment-span timeline palette:
 * category (VACATION/SICK/PERSONAL) → fixed palette;
 * OTHER → type colour when valid hex, else amber.
 */
export function resolveLeaveDisplayColour(input: {
  leaveTypeCategory?: string | null;
  leaveTypeColour?: string | null;
  leaveTypeCode?: string;
  leaveTypeName?: string;
}): string {
  return resolveLeaveBandColor({
    leaveTypeCategory: input.leaveTypeCategory,
    leaveTypeColour: input.leaveTypeColour ?? null,
    leaveTypeCode: input.leaveTypeCode ?? "",
    leaveTypeName: input.leaveTypeName ?? "",
  }).color;
}

export function resolveLeaveDisplayToken(input: {
  leaveTypeCategory?: string | null;
  leaveTypeColour?: string | null;
  leaveTypeCode?: string;
  leaveTypeName?: string;
}): LeaveSpanCategory {
  return resolveLeaveBandColor({
    leaveTypeCategory: input.leaveTypeCategory,
    leaveTypeColour: input.leaveTypeColour ?? null,
    leaveTypeCode: input.leaveTypeCode ?? "",
    leaveTypeName: input.leaveTypeName ?? "",
  }).token;
}
