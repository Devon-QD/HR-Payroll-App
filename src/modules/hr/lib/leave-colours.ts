/**
 * The one set of leave colours. Every page that colours leave (Home, Who's
 * Out, the profile timeline, the leave register and its Excel file) takes it
 * from here, by the leave type's category, so sick leave is the same colour
 * everywhere and never looks like the red of an overdue item.
 *
 * The values are tokens in app/globals.css, with their own dark steps. They
 * were checked for colour-blind readers in both; the type's name always goes
 * beside the colour.
 */
export type LeaveColourKey = "vacation" | "sick" | "personal" | "other";

export const LEAVE_COLOURS: Record<LeaveColourKey, string> = {
  vacation: "var(--leave-vacation)",
  sick: "var(--leave-sick)",
  personal: "var(--leave-personal)",
  other: "var(--leave-other)",
};

/** The light values, for files that cannot read tokens (Excel). Kept in step with globals.css by a test. */
export const LEAVE_COLOUR_HEX: Record<LeaveColourKey, string> = {
  vacation: "#00a182",
  sick: "#b5338a",
  personal: "#1f66c4",
  other: "#7a8496",
};

const HEX_OF_TOKEN = new Map(
  (Object.keys(LEAVE_COLOURS) as LeaveColourKey[]).map((key) => [LEAVE_COLOURS[key], LEAVE_COLOUR_HEX[key]]),
);

/** A leave colour as hex: a token's light value, or the colour the type was given itself. */
export function leaveColourHex(colour: string | undefined): string {
  return HEX_OF_TOKEN.get(colour ?? "") ?? colour ?? LEAVE_COLOUR_HEX.other;
}
