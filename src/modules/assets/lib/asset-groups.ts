/**
 * Management groups (slice 1b): catalogue and the optional starter set.
 * Client-safe.
 */
import type { AssetCategoryValue } from "@/src/modules/assets/lib/asset-enums";

export const ASSET_GROUP_MEMBER_ROLES = ["PRIMARY", "ALTERNATE", "OFFICER", "VIEWER"] as const;
export type AssetGroupMemberRole = (typeof ASSET_GROUP_MEMBER_ROLES)[number];

export const ASSET_GROUP_MEMBER_ROLE_LABELS: Record<AssetGroupMemberRole, string> = {
  PRIMARY: "Primary officer",
  ALTERNATE: "Alternate",
  OFFICER: "Officer",
  VIEWER: "Viewer",
};

export function isAssetGroupMemberRole(value: string): value is AssetGroupMemberRole {
  return (ASSET_GROUP_MEMBER_ROLES as readonly string[]).includes(value);
}

export const STARTER_GROUPS: ReadonlyArray<{ code: string; name: string; description: string }> = [
  { code: "ICT", name: "ICT", description: "Computers, phones, network and audio-visual equipment." },
  {
    code: "FURNITURE",
    name: "Furniture & Office Equipment",
    description: "Desks, chairs, cabinets and general office equipment.",
  },
  { code: "FACILITIES", name: "Facilities", description: "Building plant: air conditioning, generators, fixtures." },
  { code: "FLEET", name: "Fleet", description: "Vehicles and their equipment." },
  { code: "HSE", name: "Health & Safety", description: "Fire, first-aid and safety equipment." },
];

/**
 * One category per built-in category, so every existing asset belongs to a
 * category from the start. Office equipment and Other are left without a
 * group: what they hold varies, so an administrator decides (design §8, M2).
 */
export const STARTER_CATEGORIES: ReadonlyArray<{
  code: string;
  name: string;
  legacyCategory: AssetCategoryValue;
  groupCode: string | null;
}> = [
  { code: "COMPUTER_EQUIPMENT", name: "Computer equipment", legacyCategory: "COMPUTER_EQUIPMENT", groupCode: "ICT" },
  { code: "MOBILE_DEVICES", name: "Mobile devices", legacyCategory: "MOBILE_DEVICES", groupCode: "ICT" },
  { code: "FURNITURE", name: "Furniture", legacyCategory: "FURNITURE", groupCode: "FURNITURE" },
  { code: "OFFICE_EQUIPMENT", name: "Office equipment", legacyCategory: "OFFICE_EQUIPMENT", groupCode: null },
  { code: "OTHER", name: "Other", legacyCategory: "OTHER", groupCode: null },
];
