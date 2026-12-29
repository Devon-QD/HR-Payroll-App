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
    name: "Furniture & Appliances",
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
export type StarterCategory = {
  code: string;
  name: string;
  /** Top-level categories stand for a built-in category; the ones under them don't. */
  legacyCategory: AssetCategoryValue | null;
  groupCode: string | null;
  /** The category it sits under (a top-level code above). */
  parentCode?: string;
  /** Ready-made details added when the category is first created. */
  templateCode?: string;
};

const TOP: StarterCategory[] = [
  { code: "COMPUTER_EQUIPMENT", name: "Computer equipment", legacyCategory: "COMPUTER_EQUIPMENT", groupCode: "ICT" },
  { code: "MOBILE_DEVICES", name: "Mobile devices", legacyCategory: "MOBILE_DEVICES", groupCode: "ICT" },
  { code: "FURNITURE", name: "Furniture", legacyCategory: "FURNITURE", groupCode: "FURNITURE", templateCode: "FURNITURE" },
  { code: "OFFICE_EQUIPMENT", name: "Office equipment", legacyCategory: "OFFICE_EQUIPMENT", groupCode: null },
  { code: "OTHER", name: "Other", legacyCategory: "OTHER", groupCode: null },
];

const under = (parentCode: string, groupCode: string | null, rows: [code: string, name: string, templateCode?: string][]): StarterCategory[] =>
  rows.map(([code, name, templateCode]) => ({ code, name, legacyCategory: null, groupCode, parentCode, ...(templateCode ? { templateCode } : {}) }));

/**
 * The suggested categories: the five above, and under them what a typical
 * office has (v0.237.0). Anything else is added by hand in Assets → Setup.
 */
export const STARTER_CATEGORIES: ReadonlyArray<StarterCategory> = [
  ...TOP,
  ...under("COMPUTER_EQUIPMENT", "ICT", [
    ["LAPTOPS", "Laptops", "COMPUTER"],
    ["DESKTOPS", "Desktops", "COMPUTER"],
    ["MONITORS", "Monitors"],
    ["DOCKING_STATIONS", "Docking stations"],
    ["KEYBOARDS_MICE", "Keyboards and mice"],
    ["SERVERS", "Servers", "COMPUTER"],
    ["NETWORK_EQUIPMENT", "Network equipment (routers, switches, Wi-Fi)"],
    ["UPS_BACKUP", "UPS and battery backup"],
    ["DESK_PHONES", "Desk phones"],
  ]),
  ...under("MOBILE_DEVICES", "ICT", [
    ["MOBILE_PHONES", "Mobile phones", "MOBILE"],
    ["TABLETS", "Tablets", "MOBILE"],
  ]),
  ...under("OFFICE_EQUIPMENT", "ICT", [
    ["PRINTERS", "Printers", "PRINTER"],
    ["COPIERS", "Copiers and multifunction machines", "PRINTER"],
    ["SCANNERS", "Scanners"],
    ["PROJECTORS", "Projectors and screens"],
    ["TVS_DISPLAYS", "TVs and displays"],
    ["CONFERENCE_EQUIPMENT", "Conference equipment (webcams, speakerphones)"],
  ]),
  ...under("OFFICE_EQUIPMENT", "FURNITURE", [
    ["SHREDDERS", "Shredders"],
    ["LAMINATORS_BINDERS", "Laminators and binders"],
    ["KITCHEN_APPLIANCES", "Kitchen appliances (fridge, microwave, water dispenser)"],
  ]),
  ...under("FURNITURE", "FURNITURE", [
    ["DESKS", "Desks"],
    ["OFFICE_CHAIRS", "Office chairs"],
    ["MEETING_TABLES", "Meeting tables"],
    ["FILING_CABINETS", "Filing cabinets"],
    ["SHELVING", "Shelving and bookcases"],
    ["SAFES_LOCKERS", "Safes and lockers"],
  ]),
  ...under("OTHER", "FURNITURE", [["AIR_CONDITIONERS", "Air conditioners", "AIR_CONDITIONING"]]),
  ...under("OTHER", "FACILITIES", [["GENERATORS", "Generators"]]),
  ...under("OTHER", "HSE", [
    ["FIRE_SAFETY", "Fire extinguishers and safety equipment"],
    ["FIRST_AID", "First aid kits"],
  ]),
  ...under("OTHER", "FLEET", [["VEHICLES", "Vehicles", "VEHICLE"]]),
  ...under("OTHER", "ICT", [["SOFTWARE_LICENCES", "Software licences and subscriptions", "SOFTWARE_LICENCE"]]),
];
