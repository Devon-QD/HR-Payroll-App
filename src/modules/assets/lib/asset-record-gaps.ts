/**
 * Blank details the register can actually store.
 * Asset tag is the physical identifier; a blank value means it was not recorded.
 * Location is the stored place. It does not apply once a person holds the asset
 * (custody is the person) or after disposal. Warranty, cost, supplier, and serial
 * are optional and are not counted.
 */

const DISPOSED_STATUSES = new Set(["RETIRED", "LOST", "STOLEN"]);

export type AssetRecordGap = {
  key: "assetTag" | "location";
  label: string;
};

export function assetRecordGaps(input: {
  assetTag: string | null | undefined;
  locationId: string | null | undefined;
  status: string;
  assignedEmployeeId: string | null | undefined;
}): AssetRecordGap[] {
  const gaps: AssetRecordGap[] = [];

  if (!input.assetTag?.trim()) {
    gaps.push({ key: "assetTag", label: "Asset tag" });
  }

  const heldByPerson = Boolean(input.assignedEmployeeId);
  if (
    !heldByPerson &&
    !DISPOSED_STATUSES.has(input.status) &&
    !input.locationId
  ) {
    gaps.push({ key: "location", label: "Location" });
  }

  return gaps;
}
