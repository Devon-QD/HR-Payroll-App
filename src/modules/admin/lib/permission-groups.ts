/**
 * Display grouping for the role permission picker.
 * Maps Permission.moduleKey (and a few self-service codes) into admin-facing
 * sections. A module missing here lands in Other; a test keeps that empty.
 */

export type PermissionGroupKey =
  | "self-service"
  | "hr"
  | "leave"
  | "payroll"
  | "assets"
  | "inventory"
  | "registry"
  | "communication"
  | "admin"
  | "other";

export const PERMISSION_GROUP_ORDER: PermissionGroupKey[] = [
  "self-service",
  "hr",
  "leave",
  "payroll",
  "assets",
  "inventory",
  "registry",
  "communication",
  "admin",
  "other",
];

export const PERMISSION_GROUP_LABELS: Record<PermissionGroupKey, string> = {
  "self-service": "Self-service",
  hr: "HR",
  leave: "Leave",
  payroll: "Payroll",
  assets: "Assets",
  inventory: "Stock",
  registry: "Registry",
  communication: "Announcements and help requests",
  admin: "Settings and accounts",
  other: "Other",
};

const SELF_SERVICE_CODES = new Set([
  "notification.view_own",
  "people.profile.view_own",
  "leave.request",
  "messages.use",
]);

const MODULE_TO_GROUP: Record<string, PermissionGroupKey> = {
  notifications: "self-service",
  people: "hr",
  contracts: "hr",
  documents: "hr",
  reports: "hr",
  hr: "hr",
  announcements: "communication",
  desk: "communication",
  registry: "registry",
  leave: "leave",
  payroll: "payroll",
  administration: "admin",
  identity: "admin",
  audit: "admin",
  governance: "admin",
};

export function permissionGroupKey(input: {
  code: string;
  moduleKey: string;
}): PermissionGroupKey {
  if (SELF_SERVICE_CODES.has(input.code)) {
    return "self-service";
  }

  // Stock and medical permissions are stored under a wider module.
  if (input.code.startsWith("inventory.")) return "inventory";
  if (input.code.startsWith("assets.")) return "assets";
  if (input.code.startsWith("leave.")) return "leave";

  return MODULE_TO_GROUP[input.moduleKey] ?? "other";
}

export function permissionGroupLabel(key: PermissionGroupKey): string {
  return PERMISSION_GROUP_LABELS[key];
}
