/**
 * Five starting sick leave policies (extended sick leave, step 8b, Q8). Each
 * is the shape of a policy only: every length, window and limit is empty, so
 * a template can never be mistaken for a verified rule. They are imported as
 * drafts through the same path as a policy file, and a draft from one cannot
 * be activated until each section is ticked as reviewed.
 *
 * No day counts or percentages from any regulation or agreement are written
 * here. When the owner sends the policy text, fill them in from it and name
 * the source in the description.
 */

import {
  SICK_POLICY_FILE_FORMAT,
  SICK_POLICY_FILE_VERSION,
  type SickPolicyFile,
  type SickPolicyFileDocumentKind,
  type SickPolicyFilePayClass,
  type SickPolicyFileStage,
} from "@/src/modules/hr/lib/sick-policy-file";
import type { SickPolicyCounting, SickPolicyModel } from "@/src/modules/hr/lib/sick-policy";

// The starting pay classes and document kinds every organisation is given
// (migration 20270315090000). Full, half and no pay are what their names say.
const FULL: SickPolicyFilePayClass = { name: "Full pay", colour: "#16a34a", payPercent: 100, nisSupported: false, topUpToPercent: null, countsAsService: true };
const HALF: SickPolicyFilePayClass = { name: "Half pay", colour: "#d97706", payPercent: 50, nisSupported: false, topUpToPercent: null, countsAsService: true };
const NONE: SickPolicyFilePayClass = { name: "No pay", colour: "#dc2626", payPercent: 0, nisSupported: false, topUpToPercent: null, countsAsService: true };
const NIS_TOP_UP: SickPolicyFilePayClass = { name: "NIS + top-up to full pay", colour: "#2563eb", payPercent: 0, nisSupported: true, topUpToPercent: 100, countsAsService: true };

const CONTINUING: SickPolicyFileDocumentKind = { name: "Continuing medical certificate", description: "For an illness that carries on past the first certificate." };
const FITNESS: SickPolicyFileDocumentKind = { name: "Fitness to work certificate", description: "Confirms the person is fit to return." };

function stage(name: string, payClass: SickPolicyFilePayClass, documents: SickPolicyFileDocumentKind[] = [CONTINUING]): SickPolicyFileStage {
  return { name, length: null, unit: "DAYS", dayBasis: "WORKING", payClass: payClass.name, decisionNeeded: true, reviewEveryDays: null, documentKinds: documents.map((row) => row.name) };
}

function template(input: {
  name: string;
  basis: string;
  model: SickPolicyModel;
  counting: SickPolicyCounting;
  stages: SickPolicyFileStage[];
  allowed?: SickPolicyFilePayClass[];
}): SickPolicyFile {
  const used = new Set([...input.stages.map((row) => row.payClass), ...(input.allowed ?? []).map((row) => row.name)]);
  const kinds = new Set(input.stages.flatMap((row) => row.documentKinds));
  return {
    format: SICK_POLICY_FILE_FORMAT,
    formatVersion: SICK_POLICY_FILE_VERSION,
    exportedAt: null,
    policy: {
      name: input.name,
      description: `Template, shape only. Fill in every length and limit from ${input.basis}, choose who it covers, and name the source here.`,
    },
    version: {
      rank: 0,
      model: input.model,
      counting: input.counting,
      windowMonths: null,
      minimumServiceMonths: null,
      maxPeriodDays: null,
      allowedPayClasses: (input.allowed ?? []).map((row) => row.name),
      officerMayChange: true,
      allowsExceptions: true,
      scopes: [],
      stages: input.stages,
    },
    payClasses: [FULL, HALF, NONE, NIS_TOP_UP].filter((row) => used.has(row.name)),
    documentKinds: [CONTINUING, FITNESS].filter((row) => kinds.has(row.name)),
  };
}

export type SickPolicyTemplate = { key: string; label: string; summary: string; file: SickPolicyFile };

export const SICK_POLICY_TEMPLATES: readonly SickPolicyTemplate[] = [
  {
    key: "civil-service",
    label: "Civil Service",
    summary: "Stages at full, half and no pay, each needing a decision.",
    file: template({
      name: "Civil Service (template)",
      basis: "the Civil Service regulations that apply",
      model: "STRUCTURED",
      counting: "CONTINUOUS",
      stages: [stage("Full pay", FULL), stage("Half pay", HALF), stage("No pay", NONE, [CONTINUING, FITNESS])],
    }),
  },
  {
    key: "government-contract",
    label: "Government contract",
    summary: "Stages at full and half pay for the length of the contract.",
    file: template({
      name: "Government contract (template)",
      basis: "the contract's sick leave clause",
      model: "STRUCTURED",
      counting: "CONTINUOUS",
      stages: [stage("Full pay", FULL), stage("Half pay", HALF, [CONTINUING, FITNESS])],
    }),
  },
  {
    key: "statutory-authority",
    label: "Statutory authority or state enterprise",
    summary: "Stages give the default; an authorised officer may change them.",
    file: template({
      name: "Statutory authority / state enterprise (template)",
      basis: "the authority's or enterprise's own staff rules",
      model: "HYBRID",
      counting: "CONTINUOUS",
      stages: [stage("Full pay", FULL), stage("Half pay", HALF), stage("No pay", NONE, [CONTINUING, FITNESS])],
      allowed: [FULL, HALF, NONE],
    }),
  },
  {
    key: "private-sector",
    label: "Private sector",
    summary: "NIS with a top-up, then no pay, counted over a rolling window.",
    file: template({
      name: "Private sector (template)",
      basis: "your staff handbook or contracts",
      model: "STRUCTURED",
      counting: "CUMULATIVE",
      stages: [stage("NIS with top-up", NIS_TOP_UP), stage("No pay", NONE, [CONTINUING, FITNESS])],
    }),
  },
  {
    key: "collective-agreement",
    label: "Collective agreement",
    summary: "Stages at full and half pay; choose the agreement under who it covers.",
    file: template({
      name: "Collective agreement (template)",
      basis: "the collective agreement (choose it under Who it covers)",
      model: "STRUCTURED",
      counting: "CONTINUOUS",
      stages: [stage("Full pay", FULL), stage("Half pay", HALF), stage("No pay", NONE, [CONTINUING, FITNESS])],
    }),
  },
];

export function findSickPolicyTemplate(key: string): SickPolicyTemplate | null {
  return SICK_POLICY_TEMPLATES.find((row) => row.key === key) ?? null;
}
