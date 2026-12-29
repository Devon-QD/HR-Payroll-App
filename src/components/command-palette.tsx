"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Command } from "cmdk";
import {
  BookMarked,
  BookOpen,
  Briefcase,
  CalendarDays,
  CalendarRange,
  ClipboardList,
  FilePen,
  Clock,
  FileSignature,
  LayoutDashboard,
  Package,
  Plus,
  Settings,
  ShieldAlert,
  UserRound,
  Users,
  Wallet,
  Wrench,
  type LucideIcon,
  ShieldCheck,
} from "lucide-react";

import "@/components/ui/nx-icon-badge.css";
import { cn } from "@/lib/utils";
import { glossaryAlphabetical } from "@/src/lib/glossary";
import { useOptionalShell } from "@/src/components/shell/shell-context";
import type { AppModuleId } from "@/src/config/app-modules";
import { guideSectionsFor } from "@/src/config/guides";
import { filterSettingsGroups } from "@/src/config/settings-nav.config";
import { SETTING_WORDS } from "@/src/config/settings-search";
import {
  readPaletteRecents,
  recordPaletteRecent,
  type PaletteRecentItem,
} from "@/src/lib/command-palette-recents";
import { useAuth } from "@/src/modules/auth/context/auth-provider";
import { useApplicationChrome } from "@/src/core/providers/application-chrome-provider";
import {
  ASSET_SEARCH_MIN_LENGTH,
  PAY_RUN_SEARCH_MIN_LENGTH,
  PEOPLE_SEARCH_MIN_LENGTH,
} from "@/src/lib/command-palette-search";
import { PAYROLL_VIEW_CAPABILITIES } from "@/src/modules/auth/lib/capability-check";
import { PhotoOrInitials } from "@/src/components/app/photo-or-initials";
import { profilePhotoSizedSrc } from "@/src/modules/hr/lib/profile-photo-shared";

type PaletteCommand = {
  id: string;
  label: string;
  href: string;
  group: string;
  keywords?: string;
  anyOf?: readonly string[];
  icon: LucideIcon;
  /** Secondary line (entity meta). */
  detail?: string;
  /** Registry app the destination opens in (shared pages pick this app). */
  appId?: AppModuleId;
  /** People results: their photo, or initials, in place of the icon. */
  person?: { photoSrc: string | null; initials: string };
};

type PeopleHit = {
  id: string;
  employeeNumber: string;
  firstName: string;
  lastName: string;
  preferredName: string | null;
  department: { name: string } | null;
  position: { title: string } | null;
  /** Only for viewers who may see photos. */
  photoSrc?: string | null;
};

type AssetHit = {
  id: string;
  assetNumber: string;
  assetTag: string | null;
  modelName: string | null;
  manufacturer: string | null;
  status: string;
};

type PayRunHit = {
  id: string;
  runNumber: string;
  status: string;
  periodName: string;
  periodKey: string;
};

type ReferenceHit = {
  id: string;
  referenceNumber: string;
  subject: string;
  typeName: string;
};

const REFERENCE_SEARCH_MIN_LENGTH = 2;
const REFERENCE_SEARCH_PERMS = [
  "registry.generate",
  "registry.view_department",
  "registry.view",
] as const;

const SEARCH_DEBOUNCE_MS = 200;
const PEOPLE_SEARCH_PERMS = [
  "people.directory.view",
  "people.manage",
  "payroll.view",
  "payroll.manage",
] as const;
const ASSET_SEARCH_PERMS = ["assets.view", "assets.manage"] as const;

const ACTION_COMMANDS: PaletteCommand[] = [
  {
    id: "calendar",
    label: "Calendar",
    href: "/people/leave/calendar",
    group: "Actions",
    keywords:
      "who's out whos out leave vacation sick birthdays anniversaries probation holidays",
    detail: "Who’s out, birthdays, anniversaries, probation and holidays",
    anyOf: [
      "leave.manage",
      "people.manage",
      "leave.approve",
      "people.directory.view",
      "leave.request",
    ],
    icon: CalendarDays,
  },
  {
    id: "plan-leave",
    label: "Plan my leave",
    href: "/people/leave/calendar?plan=1",
    group: "Actions",
    keywords: "plan holiday vacation time off draft save later who's out",
    detail: "Pick days on Who’s Out, see the cost and cover, send or save for later",
    anyOf: ["leave.request", "leave.manage", "leave.approve"],
    icon: CalendarRange,
  },
  {
    id: "request-leave",
    label: "Request leave",
    href: "/me/leave/new",
    group: "Actions",
    keywords: "time off vacation",
    anyOf: ["leave.request"],
    icon: CalendarDays,
  },
  {
    id: "change-requests",
    label: "Details changes to review",
    href: "/people/change-requests",
    group: "Actions",
    keywords: "change requests personal details address phone approve",
    anyOf: ["people.manage"],
    icon: FilePen,
  },
  {
    id: "leave-approvals",
    label: "Leave awaiting decision",
    href: "/people/leave#approvals",
    group: "Actions",
    keywords: "approve pending",
    anyOf: ["leave.approve", "leave.manage"],
    icon: ClipboardList,
  },
  {
    id: "sick-cases",
    label: "Sick leave cases",
    href: "/people/leave/sick-cases",
    group: "Actions",
    keywords: "sick leave cases extended medical register pay held decide review",
    detail: "Every sick leave case and what it needs next",
    anyOf: ["leave.medical.view", "leave.manage", "payroll.view"],
    icon: ClipboardList,
  },
  {
    id: "new-employee",
    label: "Hire employee",
    href: "/people/employees/new",
    group: "Actions",
    keywords: "create person",
    anyOf: ["people.manage"],
    icon: Users,
  },
  {
    id: "contracts-expiring",
    label: "Contracts expiring soon",
    href: "/contracts?within=90",
    group: "Actions",
    keywords: "renew expire",
    anyOf: ["contracts.view", "contracts.manage"],
    icon: FileSignature,
  },
  {
    id: "my-profile",
    label: "My profile",
    href: "/me",
    group: "Actions",
    anyOf: ["people.profile.view_own"],
    icon: UserRound,
  },
  {
    id: "account-security",
    label: "Security & two-step verification",
    href: "/account/security",
    group: "Actions",
    keywords: "mfa 2fa authenticator totp recovery codes verify",
    anyOf: [],
    icon: ShieldCheck,
  },
  {
    id: "my-payslips",
    label: "My payslips",
    href: "/me/payslips",
    group: "Actions",
    anyOf: ["people.profile.view_own"],
    icon: Wallet,
  },
  {
    id: "add-anything",
    label: "Add equipment or supplies",
    href: "/assets/add",
    group: "Actions",
    keywords: "what came in receive delivery stock asset new",
    anyOf: ["assets.manage", "assets.scoped_register", "inventory.receive"],
    icon: Plus,
  },
  {
    id: "new-asset",
    label: "New asset",
    href: "/assets/new",
    group: "Actions",
    keywords: "create hardware receive register",
    anyOf: ["assets.manage", "assets.scoped_register"],
    icon: Plus,
  },
  {
    id: "ask-for-stock",
    label: "Ask for stock",
    href: "/assets/inventory/requests/new",
    group: "Actions",
    keywords: "request toner stationery supplies consumables inventory",
    anyOf: ["inventory.request"],
    icon: ClipboardList,
  },
  {
    id: "resource-spending",
    label: "Resource spending report",
    href: "/reports/assets/spending",
    group: "Actions",
    keywords: "cost of ownership maintenance consumables purchase expenditure",
    anyOf: ["assets.view", "assets.manage"],
    icon: Wallet,
  },
  {
    id: "asset-lifetimes",
    label: "How long things last report",
    href: "/reports/assets/lifetimes",
    group: "Actions",
    keywords: "retired disposed replace age lifetime lost stolen likely next",
    anyOf: ["assets.view", "assets.manage"],
    icon: Package,
  },
  {
    id: "stock-consumption",
    label: "Stock consumption report",
    href: "/reports/assets/consumption",
    group: "Actions",
    keywords: "inventory usage issued toner by department",
    anyOf: ["inventory.view"],
    icon: Package,
  },
  {
    id: "deploy-assets",
    label: "Deploy assets from store",
    href: "/assets/deploy",
    group: "Actions",
    keywords: "hand out issue printers several bulk assign",
    anyOf: ["assets.manage"],
    icon: Package,
  },
  {
    id: "bulk-receive-assets",
    label: "Bulk receive assets",
    href: "/assets/receive",
    group: "Actions",
    keywords: "intake shipment hardware",
    anyOf: ["assets.manage"],
    icon: Package,
  },
  {
    id: "assets-warranty",
    label: "Assets · warranty within 90 days",
    href: "/assets?warranty=90",
    group: "Actions",
    keywords: "expire coverage filter",
    anyOf: ["assets.view", "assets.manage"],
    icon: ShieldAlert,
  },
  {
    id: "assets-in-repair",
    label: "Assets in repair",
    href: "/assets?status=IN_REPAIR",
    group: "Actions",
    keywords: "fix service hardware",
    anyOf: ["assets.view", "assets.manage"],
    icon: Wrench,
  },
  {
    id: "assets-available",
    label: "Available assets",
    href: "/assets?status=AVAILABLE",
    group: "Actions",
    keywords: "unassigned pool issue",
    anyOf: ["assets.view", "assets.manage"],
    icon: Package,
  },
  {
    id: "my-assets",
    label: "My assets",
    href: "/me/assets",
    group: "Actions",
    keywords: "equipment hardware assigned to me",
    anyOf: ["people.profile.view_own"],
    icon: Package,
  },
  {
    id: "find-asset-by-tag",
    label: "Find asset by tag / number",
    href: "/assets/by-tag",
    group: "Actions",
    keywords: "scan lookup qr barcode",
    anyOf: ["assets.view", "assets.manage"],
    icon: Package,
  },
  {
    id: "scan-assign-asset",
    label: "Scan → assign asset",
    href: "/assets/by-tag?mode=assign",
    group: "Actions",
    keywords: "scan assign qr custody issue transfer",
    anyOf: ["assets.manage"],
    icon: Package,
  },
  {
    id: "scan-verify-asset",
    label: "Scan → verify asset",
    href: "/assets/by-tag?mode=verify",
    group: "Actions",
    keywords: "scan verify cycle count physical audit",
    anyOf: ["assets.manage"],
    icon: Package,
  },
  {
    id: "asset-verifications",
    label: "Asset verification campaigns",
    href: "/assets/verifications",
    group: "Actions",
    keywords: "cycle count physical verification campaign variance",
    anyOf: ["assets.view", "assets.manage"],
    icon: Package,
  },
];

function iconForHref(href: string): LucideIcon {
  if (href === "/") return LayoutDashboard;
  if (href.startsWith("/people")) return Users;
  if (href.startsWith("/payroll")) return Wallet;
  if (href.startsWith("/contracts")) return Briefcase;
  if (href.startsWith("/assets")) return Package;
  if (href.startsWith("/reports")) return ClipboardList;
  if (href.startsWith("/settings") || href.startsWith("/administration")) {
    return Settings;
  }
  if (href.startsWith("/me")) return UserRound;
  return LayoutDashboard;
}

function personDisplayName(person: PeopleHit): string {
  return [person.preferredName ?? person.firstName, person.lastName].join(" ");
}

function assetDisplayLabel(asset: AssetHit): string {
  const tag = asset.assetTag ? ` · ${asset.assetTag}` : "";
  return `${asset.assetNumber}${tag}`;
}

function assetDetail(asset: AssetHit): string {
  const parts = [
    asset.manufacturer,
    asset.modelName,
    asset.status.replaceAll("_", " ").toLowerCase(),
  ].filter(Boolean);
  return parts.join(" · ");
}

function statusLabel(status: string): string {
  return status.replaceAll("_", " ").toLowerCase();
}

/** Dispatch on `window` to open the command palette from anywhere. */
export const OPEN_COMMAND_PALETTE_EVENT = "nx:open-command-palette";

export function openCommandPalette(): void {
  window.dispatchEvent(new Event(OPEN_COMMAND_PALETTE_EVENT));
}

export function CommandPalette() {
  const router = useRouter();
  const { user, capabilities, canAny } = useAuth();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [recents, setRecents] = useState<PaletteRecentItem[]>([]);
  const [people, setPeople] = useState<PeopleHit[]>([]);
  const [assets, setAssets] = useState<AssetHit[]>([]);
  const [payRuns, setPayRuns] = useState<PayRunHit[]>([]);
  const [references, setReferences] = useState<ReferenceHit[]>([]);
  const chrome = useApplicationChrome();
  const [searching, setSearching] = useState(false);
  const requestIdRef = useRef(0);

  const canSearchPeople = canAny(...PEOPLE_SEARCH_PERMS);
  const canSearchAssets = canAny(...ASSET_SEARCH_PERMS);
  const canSearchPayRuns = canAny(...PAYROLL_VIEW_CAPABILITIES);
  const canSearchReferences =
    chrome.registry.enabled && canAny(...REFERENCE_SEARCH_PERMS);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((current) => !current);
      }
      if (event.key === "Escape") {
        setOpen(false);
      }
    }

    // The header search button opens the palette without a keyboard shortcut.
    function onOpenRequest() {
      setOpen(true);
    }

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener(OPEN_COMMAND_PALETTE_EVENT, onOpenRequest);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener(OPEN_COMMAND_PALETTE_EVENT, onOpenRequest);
    };
  }, []);

  useEffect(() => {
    if (!open || !user?.id) return;
    setRecents(readPaletteRecents(user.id));
    setQuery("");
    setPeople([]);
    setAssets([]);
    setPayRuns([]);
    setReferences([]);
  }, [open, user?.id]);

  useEffect(() => {
    if (!open) return;

    const trimmed = query.trim();
    const wantPeople =
      canSearchPeople && trimmed.length >= PEOPLE_SEARCH_MIN_LENGTH;
    const wantAssets =
      canSearchAssets && trimmed.length >= ASSET_SEARCH_MIN_LENGTH;
    const wantPayRuns =
      canSearchPayRuns && trimmed.length >= PAY_RUN_SEARCH_MIN_LENGTH;
    const wantReferences =
      canSearchReferences && trimmed.length >= REFERENCE_SEARCH_MIN_LENGTH;

    if (!wantPeople && !wantAssets && !wantPayRuns && !wantReferences) {
      requestIdRef.current += 1;
      setPeople([]);
      setAssets([]);
      setPayRuns([]);
      setReferences([]);
      setSearching(false);
      return;
    }

    const requestId = ++requestIdRef.current;
    setSearching(true);

    const timeoutId = window.setTimeout(() => {
      void (async () => {
        try {
          const fetches: Promise<void>[] = [];

          if (wantPeople) {
            fetches.push(
              fetch(
                `/api/people/search?query=${encodeURIComponent(trimmed)}`,
                { credentials: "same-origin", cache: "no-store" },
              )
                .then(async (response) => {
                  if (!response.ok) return;
                  const payload = (await response.json()) as {
                    employees?: PeopleHit[];
                  };
                  if (requestId !== requestIdRef.current) return;
                  setPeople(
                    Array.isArray(payload.employees) ? payload.employees : [],
                  );
                })
                .catch(() => {
                  if (requestId === requestIdRef.current) setPeople([]);
                }),
            );
          } else {
            setPeople([]);
          }

          if (wantAssets) {
            fetches.push(
              fetch(
                `/api/assets/search?query=${encodeURIComponent(trimmed)}`,
                { credentials: "same-origin", cache: "no-store" },
              )
                .then(async (response) => {
                  if (!response.ok) return;
                  const payload = (await response.json()) as {
                    assets?: AssetHit[];
                  };
                  if (requestId !== requestIdRef.current) return;
                  setAssets(
                    Array.isArray(payload.assets) ? payload.assets : [],
                  );
                })
                .catch(() => {
                  if (requestId === requestIdRef.current) setAssets([]);
                }),
            );
          } else {
            setAssets([]);
          }

          if (wantPayRuns) {
            fetches.push(
              fetch(
                `/api/payroll/runs/search?query=${encodeURIComponent(trimmed)}`,
                { credentials: "same-origin", cache: "no-store" },
              )
                .then(async (response) => {
                  if (!response.ok) return;
                  const payload = (await response.json()) as {
                    runs?: PayRunHit[];
                  };
                  if (requestId !== requestIdRef.current) return;
                  setPayRuns(Array.isArray(payload.runs) ? payload.runs : []);
                })
                .catch(() => {
                  if (requestId === requestIdRef.current) setPayRuns([]);
                }),
            );
          } else {
            setPayRuns([]);
          }

          if (wantReferences) {
            fetches.push(
              fetch(
                `/api/registry/search?query=${encodeURIComponent(trimmed)}`,
                { credentials: "same-origin", cache: "no-store" },
              )
                .then(async (response) => {
                  if (!response.ok) return;
                  const payload = (await response.json()) as {
                    references?: ReferenceHit[];
                  };
                  if (requestId !== requestIdRef.current) return;
                  setReferences(
                    Array.isArray(payload.references) ? payload.references : [],
                  );
                })
                .catch(() => {
                  if (requestId === requestIdRef.current) setReferences([]);
                }),
            );
          } else {
            setReferences([]);
          }

          await Promise.all(fetches);
        } finally {
          if (requestId === requestIdRef.current) {
            setSearching(false);
          }
        }
      })();
    }, SEARCH_DEBOUNCE_MS);

    return () => window.clearTimeout(timeoutId);
  }, [
    open,
    query,
    canSearchPeople,
    canSearchAssets,
    canSearchPayRuns,
    canSearchReferences,
  ]);

  // Applications and their destinations come from the application registry
  // (already filtered for this person), so the palette and the rail agree.
  const shell = useOptionalShell();
  const shellModules = shell?.modules;
  const hrefFor = shell?.hrefFor;
  const enterApp = shell?.enterApp;
  const navCommands = useMemo(() => {
    const items: PaletteCommand[] = [];
    for (const app of shellModules ?? []) {
      items.push({
        id: `app-${app.id}`,
        label: app.name,
        href: hrefFor?.(app) ?? app.defaultHref,
        appId: app.id,
        group: "Applications",
        keywords: `app open ${app.label} ${app.description}`,
        icon: app.icon,
        detail: app.description,
      });
      // Settings destinations are listed in their own group below.
      if (app.id === "settings") continue;
      for (const group of app.groups) {
        for (const item of group.items) {
          items.push({
            id: `nav-${item.id}`,
            label: item.label,
            href: item.href,
            appId: app.id,
            group: "Navigate",
            keywords: `${app.name} ${group.label ?? ""}`,
            icon: item.icon ?? iconForHref(item.href),
            detail: group.label ? `${app.name} · ${group.label}` : app.name,
          });
        }
      }
    }
    return items;
  }, [shellModules, hrefFor]);

  const settingsCommands = useMemo(() => {
    const groups = filterSettingsGroups({
      canAny,
      isSystemAdmin: capabilities?.isSystemAdmin ?? false,
      // The Assets app is only listed while assets are switched on.
      assetsEnabled: shellModules ? shellModules.some((app) => app.id === "assets") : undefined,
    });
    const items: PaletteCommand[] = [];
    for (const group of groups) {
      for (const item of group.items) {
        items.push({
          id: `settings-${item.href}`,
          label: item.label,
          href: item.href,
          group: "Settings",
          keywords: `${group.label} ${item.description} ${SETTING_WORDS[item.href] ?? ""}`,
          anyOf: item.anyOf,
          icon: item.icon,
          detail: group.label,
        });
        // Pages that share a link stay findable by their own name.
        for (const tab of item.tabs ?? []) {
          if (tab.href === item.href) continue;
          items.push({
            id: `settings-${tab.href}`,
            label: tab.label,
            href: tab.href,
            group: "Settings",
            keywords: `${group.label} ${item.label} ${SETTING_WORDS[tab.href] ?? ""}`,
            anyOf: item.anyOf,
            icon: item.icon,
            detail: `${group.label} · ${item.label}`,
          });
        }
      }
    }
    return items;
  }, [canAny, capabilities?.isSystemAdmin, shellModules]);

  const staticCommands = useMemo(() => {
    const allowed = (command: PaletteCommand) => {
      if (!command.anyOf || command.anyOf.length === 0) return true;
      return canAny(...command.anyOf);
    };
    return [...ACTION_COMMANDS, ...navCommands, ...settingsCommands].filter(
      allowed,
    );
  }, [canAny, navCommands, settingsCommands]);

  // How-tos and word meanings, only while searching: they answer a question,
  // they are not places to go every day.
  const helpCommands = useMemo((): PaletteCommand[] => {
    if (!query.trim()) return [];
    const guides = guideSectionsFor({ hasEmployee: Boolean(user?.employeeId), canAny }).flatMap((section) =>
      section.topics.map((topic) => ({
        id: `guide-${topic.id}`,
        label: topic.title,
        href: `/guides#${topic.id}`,
        group: "Guides",
        keywords: `guide help how to ${section.title}`,
        icon: BookOpen,
        detail: "How to",
      })),
    );
    const words = glossaryAlphabetical().map((entry) => ({
      id: `word-${entry.anchor}`,
      label: entry.fullName ? `${entry.term} (${entry.fullName})` : entry.term,
      href: `/guides#${entry.anchor}`,
      group: "What words mean",
      keywords: "meaning what is",
      icon: BookOpen,
      detail: entry.meaning,
    }));
    return [...guides, ...words];
  }, [query, user?.employeeId, canAny]);

  const recentCommands = useMemo(() => {
    return recents
      .filter((item) => {
        if (!item.anyOf || item.anyOf.length === 0) return true;
        return canAny(...item.anyOf);
      })
      .map(
        (item): PaletteCommand => {
          // A page renamed since it was visited shows (and is found by) its
          // current name, not the one saved with the visit.
          const current = staticCommands.find(
            (command) => command.href === item.href,
          );
          return {
            id: `recent-${item.id}`,
            label: current?.label ?? item.label,
            href: item.href,
            group: "Recents",
            keywords: current?.keywords ?? item.keywords,
            anyOf: item.anyOf,
            icon: iconForHref(item.href),
          };
        },
      );
  }, [recents, canAny, staticCommands]);

  const peopleCommands = useMemo((): PaletteCommand[] => {
    return people.map((person) => {
      const name = personDisplayName(person);
      const detail = [
        person.employeeNumber,
        person.position?.title,
        person.department?.name,
      ]
        .filter(Boolean)
        .join(" · ");
      return {
        id: `person-${person.id}`,
        label: name,
        href: `/people/employees/${person.id}`,
        group: "People",
        keywords: `${person.employeeNumber} ${person.firstName} ${person.lastName}`,
        anyOf: [...PEOPLE_SEARCH_PERMS],
        icon: Users,
        detail,
        person: {
          photoSrc: person.photoSrc ?? null,
          initials: `${(person.preferredName ?? person.firstName)[0] ?? ""}${person.lastName[0] ?? ""}`.toUpperCase(),
        },
      };
    });
  }, [people]);

  const assetCommands = useMemo((): PaletteCommand[] => {
    return assets.map((asset) => ({
      id: `asset-${asset.id}`,
      label: assetDisplayLabel(asset),
      href: `/assets/${asset.id}`,
      group: "Assets",
      keywords: `${asset.assetNumber} ${asset.assetTag ?? ""} ${asset.modelName ?? ""} ${asset.manufacturer ?? ""}`,
      anyOf: [...ASSET_SEARCH_PERMS],
      icon: Package,
      detail: assetDetail(asset),
    }));
  }, [assets]);

  const payRunCommands = useMemo((): PaletteCommand[] => {
    return payRuns.map((run) => ({
      id: `payrun-${run.id}`,
      label: run.runNumber,
      href: `/payroll/runs/${run.id}`,
      group: "Pay runs",
      keywords: `${run.periodName} ${run.periodKey} ${run.status}`,
      anyOf: [...PAYROLL_VIEW_CAPABILITIES],
      icon: Wallet,
      detail: `${run.periodName} · ${statusLabel(run.status)}`,
    }));
  }, [payRuns]);

  const referenceCommands = useMemo((): PaletteCommand[] => {
    return references.map((reference) => ({
      id: `reference-${reference.id}`,
      label: reference.referenceNumber,
      href: `/registry/${reference.id}`,
      group: "References",
      keywords: `${reference.subject} ${reference.typeName}`,
      anyOf: [...REFERENCE_SEARCH_PERMS],
      icon: BookMarked,
      detail: `${reference.typeName} · ${reference.subject}`,
    }));
  }, [references]);

  const userId = user?.id ?? null;

  const run = useCallback(
    (command: PaletteCommand) => {
      if (userId) {
        const next = recordPaletteRecent(userId, {
          id: command.id.replace(/^(recent-|person-|asset-|payrun-|reference-)/, ""),
          label: command.label,
          href: command.href,
          anyOf: command.anyOf ? [...command.anyOf] : undefined,
          keywords: command.keywords,
        });
        setRecents(next);
      }
      setOpen(false);
      if (command.appId) enterApp?.(command.appId);
      router.push(command.href);
    },
    [router, userId, enterApp],
  );

  if (!user || !open) {
    return null;
  }

  const trimmed = query.trim();
  const showEntityHint =
    searching ||
    (trimmed.length > 0 &&
      trimmed.length < PEOPLE_SEARCH_MIN_LENGTH &&
      canSearchPeople);

  const groups = [
    "Recents",
    "Applications",
    "People",
    "Assets",
    "Pay runs",
    "References",
    "Actions",
    "Navigate",
    "Settings",
    "Guides",
    "What words mean",
  ] as const;

  const allCommands: PaletteCommand[] = [
    ...recentCommands,
    ...peopleCommands,
    ...assetCommands,
    ...payRunCommands,
    ...referenceCommands,
    ...staticCommands,
    ...helpCommands,
  ];

  // Avoid duplicate hrefs when a Recent also appears in Navigate/Actions.
  const seenHrefs = new Set<string>();
  const commandsByGroup = new Map<string, PaletteCommand[]>();
  for (const command of allCommands) {
    const key = `${command.group}:${command.href}`;
    if (seenHrefs.has(key)) continue;
    // Within Recents vs static, allow same href only once overall when query empty
    // so Recents stay unique; when searching, entity ids differ from nav.
    if (
      command.group !== "People" &&
      command.group !== "Assets" &&
      command.group !== "Pay runs" &&
      command.group !== "References" &&
      command.group !== "Applications" &&
      seenHrefs.has(`href:${command.href}`)
    ) {
      continue;
    }
    seenHrefs.add(key);
    seenHrefs.add(`href:${command.href}`);
    const list = commandsByGroup.get(command.group) ?? [];
    list.push(command);
    commandsByGroup.set(command.group, list);
  }

  return (
    <div
      className="fixed inset-0 z-[80] flex items-start justify-center bg-[var(--scrim)] px-4 pt-[12vh] supports-backdrop-filter:backdrop-blur-xs"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) setOpen(false);
      }}
    >
      <Command
        label="Command palette"
        shouldFilter
        // Substring match — cmdk's default fuzzy letter-skipping drowns entity
        // hits under unrelated Settings rows (e.g. "smith" → "permissions").
        filter={(value, search) => {
          const q = search.trim().toLowerCase();
          if (!q) return 1;
          return value.toLowerCase().includes(q) ? 1 : 0;
        }}
        className={cn(
          "w-full max-w-xl nx-acrylic overflow-hidden rounded-2xl border border-[var(--acrylic-border)] bg-popover text-popover-foreground shadow-overlay",
        )}
      >
        <Command.Input
          autoFocus
          value={query}
          onValueChange={setQuery}
          placeholder="Search people, pages, settings and how-tos…"
          className="w-full border-b border-border bg-transparent px-4 py-3 text-sm outline-none placeholder:text-placeholder"
        />
        <Command.List className="max-h-80 overflow-y-auto p-2">
          <Command.Empty className="px-3 py-6 text-sm text-muted-foreground">
            {searching ? "Searching…" : "Nothing found. Try another word, or use New, then Ask for help."}
          </Command.Empty>
          {showEntityHint && !searching && people.length === 0 ? (
            <p className="px-3 py-2 text-xs text-muted-foreground">
              Type at least {PEOPLE_SEARCH_MIN_LENGTH} characters to search
              people
              {canSearchAssets
                ? `; ${ASSET_SEARCH_MIN_LENGTH}+ for assets`
                : ""}
              {canSearchPayRuns ? ` or pay runs` : ""}.
            </p>
          ) : null}
          {groups.map((group) => {
            const items = commandsByGroup.get(group) ?? [];
            if (items.length === 0) return null;
            return (
              <Command.Group
                key={group}
                heading={group}
                className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground"
              >
                {items.map((command) => {
                  const Icon =
                    group === "Recents" ? Clock : command.icon;
                  return (
                    <Command.Item
                      key={command.id}
                      value={`${command.label} ${command.keywords ?? ""} ${command.detail ?? ""} ${command.href}`}
                      onSelect={() => run(command)}
                      className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-sm aria-selected:bg-tint aria-selected:text-heading"
                    >
                      {command.person && group !== "Recents" ? (
                        <span
                          className="inline-grid size-6 shrink-0 place-items-center overflow-hidden rounded-full bg-tint text-[0.625rem] font-semibold text-primary [&_img]:size-full [&_img]:object-cover"
                          aria-hidden
                          data-testid="palette-person-photo"
                        >
                          {command.person.photoSrc ? (
                            <PhotoOrInitials
                              key={command.person.photoSrc}
                              src={profilePhotoSizedSrc(command.person.photoSrc, 64)}
                              initials={command.person.initials}
                              size={24}
                            />
                          ) : (
                            command.person.initials
                          )}
                        </span>
                      ) : (
                        <span
                          className="nx-icon-badge size-6 shrink-0"
                          data-tone="neutral"
                          aria-hidden
                        >
                          <Icon className="size-3.5" />
                        </span>
                      )}
                      <span className="min-w-0 flex-1 truncate">
                        <span className="block truncate">{command.label}</span>
                        {command.detail ? (
                          <span className="block truncate text-xs text-muted-foreground">
                            {command.detail}
                          </span>
                        ) : null}
                      </span>
                      <span className="ml-auto max-w-[40%] truncate text-xs text-muted-foreground">
                        {command.href}
                      </span>
                    </Command.Item>
                  );
                })}
              </Command.Group>
            );
          })}
        </Command.List>
        <div className="border-t border-border px-3 py-2 text-xs text-muted-foreground">
          <kbd className="rounded-[5px] border border-border px-1">⌘</kbd>
          <span className="mx-1">/</span>
          <kbd className="rounded-[5px] border border-border px-1">Ctrl</kbd>
          <span className="ml-1">+ K · Esc to close</span>
        </div>
      </Command>
    </div>
  );
}
