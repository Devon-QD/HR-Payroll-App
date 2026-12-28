import type { PolicyVersionKind } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { formatDisplayDate } from "@/src/lib/format";
import { listRules } from "@/src/modules/governance/data/authority-view";
import { getEmploymentProfile, getEmploymentProfileList, getProfileJobClasses } from "@/src/modules/hr/data/get-employment-profiles";
import { getLeaveEventRules } from "@/src/modules/hr/data/get-leave-event-rules";
import { getLeaveRules } from "@/src/modules/hr/data/get-leave-rules";
import { getLeaveTypes } from "@/src/modules/hr/data/get-leave-types";
import { getSickPolicyList, getSickPolicyOptions } from "@/src/modules/hr/data/get-sick-policies";
import { PROFILE_VERSION_STATE_LABELS, profileVersionState } from "@/src/modules/hr/lib/employment-profile";
import { summariseLeaveDocumentRules } from "@/src/modules/hr/lib/leave-document-rules";
import { describeLeaveEvent } from "@/src/modules/hr/lib/leave-event";
import type { StudioContent, StudioRow, StudioSectionKey } from "@/src/modules/hr/lib/leave-policy-studio";
import { versionTone } from "@/src/modules/hr/lib/leave-policy-studio";
import { ABSENCE_GAP_BASIS_LABELS, PERSONAL_FROM_VACATION_LABELS, SHORT_NOTICE_LABELS, SICK_LEAVE_ENTRY_LABELS } from "@/src/modules/hr/lib/leave-rules";
import { describeProfileAmount } from "@/src/modules/hr/lib/profile-amount";
import { describeSickStage } from "@/src/modules/hr/lib/sick-policy";
import { leavePayStepsText } from "@/src/modules/payroll/lib/leave-pay-steps";

type Ask = { organizationId: string; today: string; /** May open the governance pages. */ seesRoutes: boolean };

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const lines = (...all: (string | null | undefined | false)[]) => all.filter((line): line is string => Boolean(line));

async function loadProfiles(organizationId: string, today: string) {
  const list = (await getEmploymentProfileList(organizationId, today)).filter((row) => !row.isArchived);
  const full = await Promise.all(list.map((row) => getEmploymentProfile(organizationId, row.id)));
  return full.flatMap((profile) => {
    if (!profile) return [];
    const states = profile.versions.map((version) => ({ version, state: profileVersionState(version, profile.versions, today) }));
    return [{ profile, inForce: states.find((row) => row.state === "IN_FORCE")?.version ?? null }];
  });
}

const SECTIONS: Record<StudioSectionKey, (ask: Ask) => Promise<StudioContent>> = {
  async profiles({ organizationId, today }) {
    const list = await getEmploymentProfileList(organizationId, today);
    return {
      links: [{ label: "Add or copy a profile", href: "/people/leave/profiles" }, { label: "Try a leave policy", href: "/people/leave/simulator" }],
      empty: "No profiles yet, so everyone is offered the same leave.",
      rows: list.map((profile) => {
        const states = profile.versions.map((version) => ({ version, state: profileVersionState(version, profile.versions, today) }));
        const now = states.find((row) => row.state === "IN_FORCE");
        const next = states.find((row) => row.state === "DRAFT") ?? states.find((row) => row.state === "SCHEDULED");
        const shown = profile.isArchived ? null : (now ?? next);
        return {
          id: profile.id,
          title: profile.name,
          href: `/people/leave/profiles/${profile.id}`,
          status: { label: profile.isArchived ? "Archived" : shown ? PROFILE_VERSION_STATE_LABELS[shown.state] : "Not in force", tone: shown ? versionTone(shown.state) : "off" },
          lines: lines(plural(profile.peopleNow, "person", "people"), now && `Version ${now.version.version} in force`, now && next && `Version ${next.version.version}: ${PROFILE_VERSION_STATE_LABELS[next.state].toLowerCase()}`),
        };
      }),
    };
  },

  async catalogue({ organizationId, today }) {
    const [types, profiles] = await Promise.all([getLeaveTypes(), loadProfiles(organizationId, today)]);
    return {
      links: [{ label: "All leave types", href: "/people/leave/types" }],
      empty: "No leave types yet.",
      rows: types.map((type) => {
        const offered = profiles.flatMap(({ profile, inForce }) => {
          const row = inForce?.leave.find((leave) => leave.leaveTypeId === type.id);
          return row?.isOffered ? [row.displayName && row.displayName !== type.name ? `${row.displayName} for ${profile.name}` : profile.name] : [];
        });
        return {
          id: type.id,
          title: type.name,
          href: `/people/leave/types/${type.id}`,
          status: type.isActive ? { label: "Active", tone: "good" } : { label: "Switched off", tone: "off" },
          lines: lines(type.description, type.requiresBalance ? "Uses a balance of days" : "No balance", offered.length > 0 && `Offered under: ${offered.join(", ")}`),
        };
      }),
    };
  },

  async entitlements({ organizationId, today }) {
    const [types, profiles, jobClasses] = await Promise.all([getLeaveTypes(), loadProfiles(organizationId, today), getProfileJobClasses(organizationId)]);
    const className = new Map(jobClasses.map((row) => [row.id, row.name]));
    const rows: StudioRow[] = types
      .filter((type) => type.isActive && type.requiresBalance)
      .map((type) => ({
        id: type.id,
        title: type.name,
        href: `/people/leave/types/${type.id}`,
        lines: lines(
          type.entitlementRuleCount > 0 && `${plural(type.entitlementRuleCount, "rule")} on the leave type`,
          type.waitBeforeUseMonths != null && type.waitBeforeUseMonths > 0 && `Can be taken after ${plural(type.waitBeforeUseMonths, "month")}${type.waitCountsEachYear ? " of each contract year" : " of the contract"}`,
          type.carryForwardAllowed ? `Unused days carry over${type.carryForwardLimit ? `, up to ${Number(type.carryForwardLimit)}` : ""}` : "Unused days don't carry over",
        ),
      }));
    for (const { profile, inForce } of profiles) {
      if (!inForce || inForce.amounts.length === 0) continue;
      rows.push({
        id: profile.id,
        title: profile.name,
        href: `/people/leave/profiles/${profile.id}`,
        status: { label: "Employment profile", tone: "good" },
        lines: inForce.amounts.map((row) => `${types.find((type) => type.id === row.leaveTypeId)?.name ?? "A removed leave type"}: ${describeProfileAmount(row, row.jobClassificationId ? className.get(row.jobClassificationId) : null)}`),
      });
    }
    return {
      links: [{ label: "Leave year", href: "/people/leave/year" }, { label: "Leave balances", href: "/people/leave/balances" }],
      empty: "No leave uses a balance of days.",
      rows,
    };
  },

  async rules({ organizationId, today }) {
    const [rules, types, sick] = await Promise.all([getLeaveRules(organizationId), getLeaveTypes(), getSickPolicyList(organizationId)]);
    const events = await Promise.all(types.filter((type) => type.isActive).map((type) => getLeaveEventRules(organizationId, type.id, today)));
    return {
      links: [{ label: "Leave rules", href: "/people/leave/rules" }, { label: "Leave cover limits", href: "/people/leave/cover" }, { label: "Public holidays", href: "/people/leave/holidays" }],
      empty: "No rules yet.",
      rows: [
        {
          id: "organisation",
          title: "Rules for everyone",
          href: "/people/leave/rules",
          lines: [
            `Personal leave taken from vacation: ${PERSONAL_FROM_VACATION_LABELS[rules.personalFromVacation]}`,
            `Short notice: ${SHORT_NOTICE_LABELS[rules.shortNotice]}`,
            `Sick leave can be entered: ${SICK_LEAVE_ENTRY_LABELS[rules.sickLeaveEntry]}`,
            `One absence when back at work for ${plural(rules.absenceGapDays, "day")} or less. ${ABSENCE_GAP_BASIS_LABELS[rules.absenceGapBasis]}`,
          ],
        },
        ...types.filter((type) => type.isActive).map((type) => ({
          id: type.id,
          title: type.name,
          href: `/people/leave/types/${type.id}`,
          lines: lines(
            type.minimumNoticeDays > 0 ? `${plural(type.minimumNoticeDays, "day")} notice` : "No notice needed",
            type.maximumConsecutiveDays && `At most ${Number(type.maximumConsecutiveDays)} days at a time`,
            type.linkedLeaveTypeName && `Linked to ${type.linkedLeaveTypeName}`,
            type.countsCalendarDays && "Weekends and holidays count",
          ),
        })),
        ...events.flatMap((type) => {
          const inForce = type?.versions.find((version) => profileVersionState(version, type.versions, today) === "IN_FORCE");
          return type && inForce ? [{ id: `events-${type.id}`, title: `${type.name} events`, href: `/people/leave/types/${type.id}/events`, status: { label: "In force", tone: "good" as const }, lines: inForce.kinds.map((kind) => `${kind.name}: ${describeLeaveEvent(kind).join(". ")}`) }] : [];
        }),
        ...sick.filter((policy) => !policy.isArchived).map((policy) => {
          const state = policy.versions.some((version) => profileVersionState(version, policy.versions, today) === "IN_FORCE");
          return { id: policy.id, title: policy.name, href: `/people/leave/sick-policies/${policy.id}`, status: { label: state ? "In force" : "Not in force", tone: state ? ("good" as const) : ("off" as const) }, lines: lines("Sick leave policy", policy.description) };
        }),
      ],
    };
  },

  async documentation({ organizationId }) {
    const [types, rules] = await Promise.all([getLeaveTypes(), getLeaveRules(organizationId)]);
    return {
      links: [{ label: "Kinds of document", href: "/people/leave/document-kinds" }, { label: "Policy sources", href: "/people/leave/sources" }],
      empty: "No leave types yet.",
      rows: [
        {
          id: "access",
          title: "Who can open sick leave documents",
          href: "/people/leave/rules",
          lines: [rules.officersSeeSickDocuments ? "The employee, HR and the officers deciding the request" : "The employee and HR only"],
        },
        ...types.filter((type) => type.isActive).map((type) => ({ id: type.id, title: type.name, href: `/people/leave/types/${type.id}`, lines: lines(summariseLeaveDocumentRules({ match: type.documentRulesMatch, rules: type.documentRules }), type.allowsDocumentWaiver && "HR can waive it") })),
      ],
    };
  },

  async approvals({ organizationId, seesRoutes }) {
    const options = { label: "Leave approval options", href: "/people/leave/workflow" };
    if (!seesRoutes) return { links: [options], empty: "Approval workflows are kept in Workflow Studio. You need permission to view approvals to see them here.", rows: [] };
    const routes = (await listRules(organizationId, "WORKFLOW")).filter((row) => row.contextCode === "leave" || row.contextCode.startsWith("leave."));
    return {
      links: [{ label: "Workflow Studio", href: "/governance/studio" }, options],
      empty: "No workflow is set for leave yet. Set one in Workflow Studio.",
      rows: routes.map((row) => ({
        id: row.id,
        title: `${row.context}: ${row.scope}`,
        href: row.templateId ? `/governance/studio/${row.templateId}` : "/governance/studio",
        status: row.mandatory ? { label: "Always applies", tone: "good" } : undefined,
        lines: lines(row.target, `From ${row.from}${row.to ? ` to ${row.to}` : ""}`, row.reason),
      })),
    };
  },

  async payroll({ organizationId, today }) {
    const [types, sick, options] = await Promise.all([getLeaveTypes(), getSickPolicyList(organizationId), getSickPolicyOptions(organizationId)]);
    const payClass = new Map(options.payClasses.map((row) => [row.id, row.name]));
    return {
      links: [{ label: "Sick pay classes", href: "/people/leave/sick-pay-classes" }],
      empty: "No leave types yet.",
      rows: [
        ...types.filter((type) => type.isActive).map((type): StudioRow => ({
          id: type.id,
          title: type.name,
          href: `/people/leave/types/${type.id}`,
          status: !type.isPaid ? { label: "Unpaid", tone: "off" } : type.paySteps ? { label: "Paid in steps", tone: "wait" } : { label: "Paid", tone: "good" },
          lines: lines(type.isPaid ? leavePayStepsText(type.paySteps) : "No pay for these days", type.offsetsNisBenefit && (type.nisBenefitTopsUp ? "Made up to full pay with the NIS benefit" : "The NIS benefit comes off pay"), type.countsFullyForGratuity && "Counts in full for gratuity", type.payOutAtContractEnd && "Unused days are paid when the contract ends"),
        })),
        ...sick.filter((policy) => !policy.isArchived).flatMap((policy): StudioRow[] => {
          const inForce = policy.versions.find((version) => profileVersionState(version, policy.versions, today) === "IN_FORCE");
          return inForce ? [{ id: policy.id, title: `${policy.name} (sick leave policy)`, href: `/people/leave/sick-policies/${policy.id}`, status: { label: "In force", tone: "good" }, lines: inForce.stages.map((stage) => describeSickStage(stage, payClass.get(stage.payClassId) ?? "a removed pay class")) }] : [];
        }),
      ],
    };
  },

  async history({ organizationId, today }) {
    const select = { id: true, version: true, status: true, effectiveFrom: true, changeNote: true, activatedAt: true, activatedByUserId: true, createdAt: true } as const;
    const [profiles, events, sick, checks] = await Promise.all([
      prisma.employmentProfile.findMany({ where: { organizationId }, select: { id: true, name: true, versions: { select } } }),
      prisma.leaveType.findMany({ where: { organizationId, eventVersions: { some: {} } }, select: { id: true, name: true, eventVersions: { select } } }),
      prisma.sickPolicy.findMany({ where: { organizationId }, select: { id: true, name: true, versions: { select } } }),
      prisma.policyVersionCheck.findMany({ where: { organizationId, status: { not: "WAITING" } }, orderBy: { requestedAt: "asc" }, select: { kind: true, versionId: true, status: true, decidedByUserId: true, decidedAt: true } }),
    ]);
    const all = [
      ...profiles.map((row) => ({ kind: "EMPLOYMENT_PROFILE" as PolicyVersionKind, name: row.name, href: `/people/leave/profiles/${row.id}`, versions: row.versions })),
      ...events.map((row) => ({ kind: "LEAVE_EVENTS" as PolicyVersionKind, name: `${row.name} events`, href: `/people/leave/types/${row.id}/events`, versions: row.eventVersions })),
      ...sick.map((row) => ({ kind: "SICK_POLICY" as PolicyVersionKind, name: row.name, href: `/people/leave/sick-policies/${row.id}`, versions: row.versions })),
    ];
    const ids = [...new Set([...all.flatMap((row) => row.versions.map((version) => version.activatedByUserId)), ...checks.map((row) => row.decidedByUserId)].filter((id): id is string => id != null))];
    const users = new Map((await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, firstName: true, lastName: true } })).map((user) => [user.id, `${user.firstName} ${user.lastName}`.trim()]));
    const by = (id: string | null) => (id && users.has(id) ? ` by ${users.get(id)}` : "");
    const rows = all.flatMap((policy) => {
      const versions = policy.versions.map((version) => ({ ...version, effectiveFrom: version.effectiveFrom?.toISOString().slice(0, 10) ?? null }));
      return versions.map((version) => {
        const state = profileVersionState(version, versions, today);
        const check = checks.filter((row) => row.kind === policy.kind && row.versionId === version.id).at(-1);
        return {
          at: (version.activatedAt ?? version.createdAt).getTime(),
          row: {
            id: version.id,
            title: `${policy.name}, version ${version.version}`,
            href: policy.href,
            status: { label: PROFILE_VERSION_STATE_LABELS[state], tone: versionTone(state) },
            lines: lines(
              version.effectiveFrom && `From ${formatDisplayDate(version.effectiveFrom)}`,
              version.activatedAt && `Activated ${formatDisplayDate(version.activatedAt.toISOString())}${by(version.activatedByUserId)}`,
              check?.decidedAt && `${check.status === "APPROVED" ? "Checked" : "Sent back"} ${formatDisplayDate(check.decidedAt.toISOString())}${by(check.decidedByUserId)}`,
              version.changeNote,
            ),
          },
        };
      });
    });
    return { links: [], empty: "No versions yet.", rows: rows.sort((a, b) => b.at - a.at).map((entry) => entry.row) };
  },
};

/** One section of the studio, read from the settings it shows. Nothing is stored for the studio itself. */
export function getLeavePolicyStudio(section: StudioSectionKey, ask: Ask): Promise<StudioContent> {
  return SECTIONS[section](ask);
}
