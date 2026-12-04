import { formatSequenceReference } from "@/src/modules/admin/lib/numbering-sequence";
import { WorkforceCategory } from "@/src/modules/hr/lib/workforce-category";

/**
 * Which numbering sequence a new person draws from (owner decision,
 * 4 Dec 2026): Board members have their own BOARD_MEMBER counter (BRD-0030,
 * BRD-0031, …); staff, agents and contractors keep the EMPLOYEE counter, so
 * staff numbers no longer skip the numbers given to the Board.
 */
export const EMPLOYEE_SEQUENCE_CODE = "EMPLOYEE";
export const BOARD_MEMBER_SEQUENCE_CODE = "BOARD_MEMBER";
export const BOARD_NUMBER_PREFIX = "BRD-";

export function employeeSequenceCodeFor(
  category: WorkforceCategory | string | null | undefined,
): typeof EMPLOYEE_SEQUENCE_CODE | typeof BOARD_MEMBER_SEQUENCE_CODE {
  return category === WorkforceCategory.BOARD
    ? BOARD_MEMBER_SEQUENCE_CODE
    : EMPLOYEE_SEQUENCE_CODE;
}

export type AllocatedSequence = {
  currentNumber: bigint | number;
  minimumLength: number;
  prefix: string | null;
  suffix: string | null;
};

/**
 * The number for a new person from the value just taken from their sequence.
 * A Board number always keeps a BRD- prefix (even if the prefix is cleared in
 * Settings) so it can never collide with a staff number.
 */
export function formatNewEmployeeNumber(
  category: WorkforceCategory | string | null | undefined,
  sequence: AllocatedSequence,
): string {
  const board = employeeSequenceCodeFor(category) === BOARD_MEMBER_SEQUENCE_CODE;
  const prefix = sequence.prefix?.trim() ? sequence.prefix : null;
  return formatSequenceReference({
    value: sequence.currentNumber,
    minimumLength: board ? Math.max(4, sequence.minimumLength) : sequence.minimumLength,
    prefix: board ? (prefix ?? BOARD_NUMBER_PREFIX) : prefix,
    suffix: sequence.suffix,
  });
}

/** Settings → Numbering sequences: what each person counter is for. */
export function numberingSequenceDescription(sequenceCode: string): string | null {
  switch (sequenceCode) {
    case EMPLOYEE_SEQUENCE_CODE:
      return "Staff, agents and contractors. Board members have their own sequence.";
    case BOARD_MEMBER_SEQUENCE_CODE:
      return "Board members (BRD-…). Separate from staff numbers.";
    default:
      return null;
  }
}
