"use client";

import { DEFAULT_HOURS_PER_DAY, type PayBasis } from "@/src/modules/payroll/lib/pay-basis";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { flushSync } from "react-dom";
import { ArrowRight, FileSignature, Plus, Save } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { PeoplePageHeader } from "@/src/modules/hr/components/people-page-header";
import { FormSaveBar } from "@/src/components/layout/form-save-bar";
import { PageShell } from "@/src/components/layout/page-shell";
import { OverflowMenu } from "@/src/components/overflow-menu";
import { FieldError, FieldHint, FieldLabel } from "@/src/components/ui/field";
import {
  calculateContractEndDate,
  earliestRenewalStartDate,
  inferContractPeriod,
  type ContractLengthPreset,
  type ContractPeriodOption,
} from "@/src/lib/contract-dates";
import { MoneyAmount } from "@/src/components/money-amount";
import { formatDisplayDate } from "@/src/lib/format";
import {
  createEmploymentContract,
  type EmploymentContractFormState,
} from "@/src/modules/hr/actions/create-employment-contract";
import {
  calculateProbationEndFromDays,
  calculateProbationEndFromPreset,
  inferProbationPreset,
  type ProbationDurationPreset,
} from "@/src/modules/hr/lib/contract-probation";
import { daysInWords, profileAmountForContract, type ContractProfileAmounts } from "@/src/modules/hr/lib/profile-amount";
import type { ContractLeaveEntitlementDefault } from "@/src/modules/hr/data/get-contract-leave-entitlement-defaults";
import type { EmployeeFormDepartment } from "@/src/modules/hr/data/get-employee-form-data";
import type {
  EmployeeContractHistory,
  EmploymentContractProfile,
  AllowanceCategoryRecord,
} from "@/src/modules/hr/data/get-employment-contracts";
import {
  calculateContractGratuity,
  type GratuityPolicyInput,
} from "@/src/modules/payroll/lib/calculate-gratuity";
import { calculateContractLeaveEntitlementDays } from "@/src/modules/hr/lib/contract-leave-entitlement";
import {
  appendDepartmentOption,
  appendPositionToDepartments,
  toStructureDepartments,
  type CreatedDepartmentEntity,
  type CreatedPositionEntity,
} from "@/src/modules/hr/lib/department-position-options";
import {
  isNonEmployeePayee,
  suggestedContractTypeForCategory,
  workforceCategoryBadgeLabel,
} from "@/src/modules/hr/lib/workforce-category";
import {
  DepartmentStructureDialog,
  PositionStructureDialog,
} from "@/src/modules/hr/components/organization-structure-dialogs";
import { ContractCheck, ContractFormPart, ContractStepBar } from "@/src/modules/hr/components/contract-form-steps";
import { contractSteps, stepForField, type ContractStep } from "@/src/modules/hr/lib/contract-form-steps";
import {
  ContractAllowanceEditor,
  type ContractAllowanceInput,
} from "./contract-allowance-editor";
import {
  ContractLeaveEntitlementSection,
  ContractLeaveMilestoneFields,
} from "@/src/modules/hr/components/contract-leave-entitlement-section";
import {
  ContractLeaveYearGrid,
  type ContractLeaveYearGridRow,
} from "@/src/modules/hr/components/contract-leave-year-grid";
import { splitContractIntoLeaveYears } from "@/src/modules/hr/lib/contract-leave-years";
import { formatLeaveOverrideDays } from "@/src/modules/hr/lib/contract-leave-overrides";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";
import type { EmploymentFormSetup } from "@/src/modules/employment-config/data/get-employment-form-setup";
import {
  EmploymentCustomFields,
  EmploymentModelSelect,
  useEmploymentCapture,
} from "@/src/modules/employment-config/components/employment-capture-fields";

const initialState: EmploymentContractFormState = {
  status: "idle",
  message: "",
};

export type EmploymentContractFormMode = "create" | "amend" | "renew" | "edit";

type StartDateMode = "hire" | "specific";

function resolveInitialPeriod(
  startDate: string,
  endDate: string,
): ContractPeriodOption {
  if (!startDate || !endDate) {
    return "1Y";
  }

  return inferContractPeriod(startDate, endDate);
}

function resolveCreateDefaults(hireDate: string | null | undefined): {
  startDate: string;
  endDate: string;
  period: ContractPeriodOption;
} {
  const period: ContractPeriodOption = "1Y";
  const startDate = hireDate?.trim() || "";
  const endDate = startDate
    ? (calculateContractEndDate(startDate, "1Y") ?? "")
    : "";

  return { startDate, endDate, period };
}

function resolveRenewalDefaults(sourceContract: EmploymentContractProfile): {
  startDate: string;
  endDate: string;
  period: ContractPeriodOption;
} {
  const startDate =
    earliestRenewalStartDate({
      endDate: sourceContract.endDate,
      terminationDate: sourceContract.terminationDate,
      status: sourceContract.status,
    }) ?? "";

  const period: ContractPeriodOption = "1Y";
  const endDate = startDate
    ? (calculateContractEndDate(startDate, "1Y") ?? "")
    : "";

  return { startDate, endDate, period };
}

function formatLeaveDays(value: number): string {
  if (Number.isInteger(value)) {
    return String(value);
  }

  return String(Number(value.toFixed(2)));
}

function labelContractChangeType(value: string): string {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function previewLeaveDays(
  rule: ContractLeaveEntitlementDefault | undefined,
  startDate: string,
  endDate: string,
): string {
  if (!rule || !startDate || !endDate) {
    return "";
  }

  try {
    return formatLeaveDays(
      calculateContractLeaveEntitlementDays({
        annualEntitlement: rule.annualEntitlement,
        contractStart: new Date(`${startDate}T00:00:00.000Z`),
        contractEnd: new Date(`${endDate}T00:00:00.000Z`),
        prorate: rule.prorateFirstYear,
        partMonths: rule.partMonths,
      }),
    );
  } catch {
    return "";
  }
}

function buildLeaveYearGridRows(
  startDate: string,
  endDate: string,
  previous?: ContractLeaveYearGridRow[],
  stored?: EmploymentContractProfile["leaveYears"],
): ContractLeaveYearGridRow[] {
  if (!startDate) {
    return [];
  }

  const periods = splitContractIntoLeaveYears(
    new Date(`${startDate}T00:00:00.000Z`),
    endDate ? new Date(`${endDate}T00:00:00.000Z`) : null,
  );
  const previousByIndex = new Map(
    (previous ?? []).map((row) => [row.yearIndex, row]),
  );
  const storedByIndex = new Map(
    (stored ?? []).map((row) => [row.yearIndex, row]),
  );

  return periods.map((period) => {
    const prior = previousByIndex.get(period.yearIndex);
    const fromStore = storedByIndex.get(period.yearIndex);
    return {
      yearIndex: period.yearIndex,
      periodStart: period.periodStart.toISOString().slice(0, 10),
      periodEnd: period.periodEnd?.toISOString().slice(0, 10) ?? null,
      vacationDays:
        prior?.vacationDays ??
        (fromStore?.vacationDays != null
          ? formatLeaveOverrideDays(fromStore.vacationDays)
          : ""),
      personalDays:
        prior?.personalDays ??
        (fromStore?.personalDays != null
          ? formatLeaveOverrideDays(fromStore.personalDays)
          : ""),
      additionalVacationDays:
        prior?.additionalVacationDays ??
        (fromStore?.additionalVacationDays != null
          ? formatLeaveOverrideDays(fromStore.additionalVacationDays)
          : ""),
      sickDays:
        prior?.sickDays ??
        (fromStore?.sickDays != null
          ? formatLeaveOverrideDays(fromStore.sickDays)
          : ""),
    };
  });
}

function departmentIdForPosition(
  departments: EmployeeFormDepartment[],
  nextPositionId: string,
) {
  return resolveInitialDepartmentId(departments, null, nextPositionId);
}

function resolveInitialDepartmentId(
  departments: EmployeeFormDepartment[],
  departmentId: string | null,
  positionId: string | null,
  preferBoardDepartment = false,
): string {
  if (departmentId) {
    return departmentId;
  }

  if (!positionId) {
    if (preferBoardDepartment) {
      const boardDepartment = departments.find((department) =>
        /board/i.test(department.name),
      );
      if (boardDepartment) {
        return boardDepartment.id;
      }
    }
    return "";
  }

  for (const department of departments) {
    if (department.positions.some((position) => position.id === positionId)) {
      return department.id;
    }
  }

  return "";
}

export function EmploymentContractForm({
  history,
  sourceContract,
  allowanceCategories,
  leaveEntitlementDefaults = [],
  profileAmounts = null,
  departments: initialDepartments = [],
  mode = "create",
  gratuityPolicy,
  employment,
  collectiveAgreements = [],
}: {
  history: EmployeeContractHistory;
  sourceContract?: EmploymentContractProfile | null;
  allowanceCategories: AllowanceCategoryRecord[];
  leaveEntitlementDefaults?: ContractLeaveEntitlementDefault[];
  /** Days a year from the person's employment profile. Null: no profile sets any. */
  profileAmounts?: ContractProfileAmounts | null;
  departments?: EmployeeFormDepartment[];
  mode?: EmploymentContractFormMode;
  /** Org policy from Settings → Gratuity policy (rate + tax). */
  gratuityPolicy: GratuityPolicyInput;
  /** Published employment configuration (model, capture rules, custom fields). */
  employment?: EmploymentFormSetup;
  /** Settings → People & HR → Collective agreements. None set up: the field is not shown. */
  collectiveAgreements?: { id: string; name: string; isActive: boolean }[];
}) {
  const router = useRouter();
  const resolvedMode: EmploymentContractFormMode =
    mode === "create" && sourceContract ? "amend" : mode;

  const isAmendment = resolvedMode === "amend";
  const isRenewal = resolvedMode === "renew";
  const isEdit = resolvedMode === "edit";
  const isFollowOn = isAmendment || isRenewal;
  const isInPlaceEdit = isEdit;

  const renewalDefaults =
    isRenewal && sourceContract ? resolveRenewalDefaults(sourceContract) : null;
  const employeeHireDate = history.employee.hireDate?.trim() || "";
  const hasHireDate = employeeHireDate.length > 0;
  const createDefaults =
    !isFollowOn && !sourceContract
      ? resolveCreateDefaults(employeeHireDate || null)
      : null;
  const isCreateMode = !isFollowOn && !sourceContract;
  const nonEmployeePayee = isNonEmployeePayee(
    history.employee.workforceCategory,
  );
  const suggestedContractType = suggestedContractTypeForCategory(
    history.employee.workforceCategory,
  );
  const categoryLabel = workforceCategoryBadgeLabel(
    history.employee.workforceCategory,
  );
  const isBoardMember = history.employee.workforceCategory === "BOARD";

  const [state, action, pending] = useKeepValuesFormAction(
    createEmploymentContract,
    initialState,
  );
  const [saveIntent, setSaveIntent] = useState<"draft" | "submit" | "activate">(
    "activate",
  );
  const formRef = useRef<HTMLFormElement>(null);
  const saveIntentInputRef = useRef<HTMLInputElement>(null);

  function submitWithIntent(intent: "draft" | "submit" | "activate") {
    setSaveIntent(intent);
    if (saveIntentInputRef.current) {
      saveIntentInputRef.current.value = intent;
    }
    if (!complete()) return;
    formRef.current?.requestSubmit();
  }

  // --- one part at a time
  const steps = contractSteps(isInPlaceEdit);
  const [step, setStep] = useState<ContractStep>("job");
  const showStep = (next: ContractStep) => {
    setStep(next);
    window.scrollTo({ top: 0 });
  };
  /**
   * Opens the part with the first box that is not right and points at it.
   * The browser can't point at a box that is out of sight.
   */
  function complete(within?: ContractStep): boolean {
    const scope = within ? formRef.current?.querySelector(`[data-contract-step="${within}"]`) : formRef.current;
    const bad = [...(scope?.querySelectorAll<HTMLInputElement>("input, select, textarea") ?? [])].find((box) => !box.checkValidity());
    if (!bad) return true;
    const part = bad.closest<HTMLElement>("[data-contract-step]")?.dataset.contractStep as ContractStep | undefined;
    if (part) flushSync(() => setStep(part));
    bad.reportValidity();
    return false;
  }
  // Refused: open the part that holds the first problem.
  const [shownState, setShownState] = useState(state);
  if (state !== shownState) {
    setShownState(state);
    const refused = Object.keys(state.fieldErrors ?? {})[0];
    if (refused) setStep(stepForField(refused));
  }

  const [departments, setDepartments] = useState(initialDepartments);
  const [departmentDialogOpen, setDepartmentDialogOpen] = useState(false);
  const [positionDialogOpen, setPositionDialogOpen] = useState(false);

  const [departmentId, setDepartmentId] = useState(() =>
    resolveInitialDepartmentId(
      initialDepartments,
      isInPlaceEdit || isFollowOn
        ? null
        : history.employee.departmentId,
      isInPlaceEdit || isFollowOn
        ? (sourceContract?.positionId ?? history.employee.positionId)
        : history.employee.positionId,
      isBoardMember,
    ),
  );
  const [positionId, setPositionId] = useState(
    isInPlaceEdit || isFollowOn
      ? (sourceContract?.positionId ?? history.employee.positionId ?? "")
      : (history.employee.positionId ?? ""),
  );
  const [manualJobTitle, setManualJobTitle] = useState(
    sourceContract?.jobTitle ?? history.employee.positionTitle ?? "",
  );

  useEffect(() => {
    setDepartments(initialDepartments);
  }, [initialDepartments]);

  const [gratuityEligible, setGratuityEligible] = useState(
    sourceContract?.gratuityEligible ?? false,
  );
  // A model without an end date (permanent, indefinite) never gets an
  // invented one on a new record; edits keep what is stored.
  const keepsStoredEnd = isInPlaceEdit || isAmendment;
  const endHiddenFor = (code: string) =>
    employment?.layouts[code]?.capture.end_date?.visibility === "HIDDEN" &&
    !nonEmployeePayee;
  const initialEndHidden =
    !keepsStoredEnd && Boolean(employment) && endHiddenFor(employment!.initialModelCode);
  const [startDateMode, setStartDateMode] = useState<StartDateMode>(() =>
    isCreateMode && hasHireDate ? "hire" : "specific",
  );
  const [startDate, setStartDate] = useState(
    renewalDefaults?.startDate ??
      sourceContract?.startDate ??
      createDefaults?.startDate ??
      "",
  );
  const [endDate, setEndDate] = useState(
    initialEndHidden
      ? ""
      : (renewalDefaults?.endDate ??
          sourceContract?.endDate ??
          createDefaults?.endDate ??
          ""),
  );
  const [contractPeriod, setContractPeriod] = useState<ContractPeriodOption>(
    () => {
      if (initialEndHidden) {
        return "custom";
      }

      if (renewalDefaults) {
        return renewalDefaults.period;
      }

      if (createDefaults) {
        return createDefaults.period;
      }

      return resolveInitialPeriod(
        sourceContract?.startDate ?? "",
        sourceContract?.endDate ?? "",
      );
    },
  );
  // Renew starts a new term — do not copy the prior probation end.
  const initialProbationEnd =
    isInPlaceEdit || isAmendment
      ? (sourceContract?.probationEndDate ?? "")
      : "";
  const [probationPreset, setProbationPreset] = useState<ProbationDurationPreset>(
    () =>
      inferProbationPreset(
        renewalDefaults?.startDate ??
          sourceContract?.startDate ??
          createDefaults?.startDate ??
          "",
        initialProbationEnd || null,
      ),
  );
  const [probationEndDate, setProbationEndDate] = useState(initialProbationEnd);
  const [probationCustomDays, setProbationCustomDays] = useState("");

  const [baseSalary, setBaseSalary] = useState(
    sourceContract?.baseSalary ?? "",
  );
  const [salaryUnknown, setSalaryUnknown] = useState(
    sourceContract?.baseSalary === "",
  );
  // Pay engine step 5: the rate is per month, per day or per hour.
  const [payBasis, setPayBasis] = useState<PayBasis>(sourceContract?.payBasis ?? "SALARIED");
  const [gratuityRate, setGratuityRate] = useState(
    sourceContract?.gratuityRate ??
      String(gratuityPolicy.defaultRatePercent ?? ""),
  );

  const [allowances, setAllowances] = useState<ContractAllowanceInput[]>(
    sourceContract?.allowances.map((allowance) => ({
      rowId: allowance.id,
      categoryId: allowance.categoryId,
      customCategoryName: "",
      amount: allowance.amount,
      frequency: allowance.frequency as ContractAllowanceInput["frequency"],
      isTaxable: allowance.isTaxable,
      includedInGratuity: allowance.includedInGratuity,
      notes: allowance.notes ?? "",
    })) ?? [],
  );

  const vacationRule = leaveEntitlementDefaults.find(
    (rule) => rule.leaveTypeCode === "VAC",
  );
  const sickRule = leaveEntitlementDefaults.find(
    (rule) => rule.leaveTypeCode === "SICK",
  );

  const initialStart =
    renewalDefaults?.startDate ??
    sourceContract?.startDate ??
    createDefaults?.startDate ??
    "";
  const initialEnd =
    renewalDefaults?.endDate ??
    sourceContract?.endDate ??
    createDefaults?.endDate ??
    "";

  // A renewal is a new contract: where the profile sets the days, the old
  // contract's own days are not carried onto it.
  const initialFromProfile = (kind: "VAC" | "SICK" | "PERSONAL") =>
    profileAmountForContract(profileAmounts, kind, {
      startDate: initialStart,
      salary: String(sourceContract?.baseSalary ?? ""),
      salaried: (sourceContract?.payBasis ?? "SALARIED") === "SALARIED",
      positionId: sourceContract?.positionId ?? history.employee.positionId ?? "",
      changeType: isRenewal ? "RENEWAL" : isAmendment ? "AMENDMENT" : (sourceContract?.changeType ?? "INITIAL"),
    }) != null;
  const sourceVacationOverride = isRenewal && initialFromProfile("VAC") ? null : sourceContract?.vacationLeaveDaysOverride;
  const sourceSickOverride = isRenewal && initialFromProfile("SICK") ? null : sourceContract?.sickLeaveDaysOverride;
  const [sourceLeaveYears] = useState(() => {
    if (!isRenewal || !sourceContract?.leaveYears) return sourceContract?.leaveYears;
    const [vacation, sick, personal] = [initialFromProfile("VAC"), initialFromProfile("SICK"), initialFromProfile("PERSONAL")];
    return sourceContract.leaveYears.map((row) => ({
      ...row,
      ...(vacation ? { vacationDays: null, additionalVacationDays: null } : {}),
      ...(sick ? { sickDays: null } : {}),
      ...(personal ? { personalDays: null } : {}),
    }));
  });
  const hasSourceVacationOverride = sourceVacationOverride != null;
  const hasSourceSickOverride = sourceSickOverride != null;

  const [vacationLeaveDays, setVacationLeaveDays] = useState(() => {
    if (hasSourceVacationOverride) {
      return formatLeaveDays(Number(sourceVacationOverride));
    }

    return previewLeaveDays(vacationRule, initialStart, initialEnd);
  });
  const [sickLeaveDays, setSickLeaveDays] = useState(() => {
    if (hasSourceSickOverride) {
      return formatLeaveDays(Number(sourceSickOverride));
    }

    return previewLeaveDays(sickRule, initialStart, initialEnd);
  });
  const [vacationLeaveEnabled, setVacationLeaveEnabled] = useState(() => {
    if (hasSourceVacationOverride) {
      return Number(sourceVacationOverride) > 0;
    }

    return true;
  });
  const [sickLeaveEnabled, setSickLeaveEnabled] = useState(() => {
    if (hasSourceSickOverride) {
      return Number(sourceSickOverride) > 0;
    }

    return true;
  });
  const [vacationLeaveTouched, setVacationLeaveTouched] = useState(
    hasSourceVacationOverride,
  );
  const [sickLeaveTouched, setSickLeaveTouched] = useState(
    hasSourceSickOverride,
  );
  const [leaveYears, setLeaveYears] = useState<ContractLeaveYearGridRow[]>(() =>
    buildLeaveYearGridRows(
      initialStart,
      initialEnd,
      undefined,
      sourceLeaveYears,
    ),
  );
  const [milestoneCompletedYears, setMilestoneCompletedYears] = useState(
    sourceContract?.leaveMilestoneCompletedYears != null
      ? String(sourceContract.leaveMilestoneCompletedYears)
      : "",
  );
  const [milestoneAdditionalDays, setMilestoneAdditionalDays] = useState(
    sourceContract?.leaveMilestoneAdditionalDays != null
      ? formatLeaveOverrideDays(sourceContract.leaveMilestoneAdditionalDays)
      : "",
  );

  const typed = { startDate, salary: baseSalary, salaried: payBasis === "SALARIED", positionId, changeType: isRenewal ? "RENEWAL" : isAmendment ? "AMENDMENT" : (sourceContract?.changeType ?? "INITIAL") };
  const vacationProfile = profileAmountForContract(profileAmounts, "VAC", typed);
  const sickProfile = profileAmountForContract(profileAmounts, "SICK", typed);
  const personalProfile = profileAmountForContract(profileAmounts, "PERSONAL", typed);
  // Left empty, the balance takes the profile's days, and follows it as service grows.
  const vacationBox = vacationProfile && !vacationLeaveTouched ? "" : vacationLeaveDays;
  const sickBox = sickProfile && !sickLeaveTouched ? "" : sickLeaveDays;
  const profileHint = (from: NonNullable<typeof vacationProfile>) =>
    `Leave this empty: the "${from.profileName}" employment profile gives ${daysInWords(from.amount.daysPerYear)} a year. Type a number only if this contract is different.`;

  const isCustomPeriod = contractPeriod === "custom";

  const employmentConditionValues = useMemo(
    () => ({
      end_date: endDate || null,
      gratuity_eligible: gratuityEligible,
      probation_end_date: probationEndDate || null,
    }),
    [endDate, gratuityEligible, probationEndDate],
  );
  const employmentCapture = useEmploymentCapture(
    employment,
    employmentConditionValues,
  );
  const showsField = employmentCapture.shows;
  const showEndDate = showsField("end_date") || nonEmployeePayee;
  const employmentModel = employmentCapture.model;
  const freeClassification =
    !employment ||
    !employmentModel ||
    !employmentModel.legacyContractType ||
    employment.freeClassificationCodes.includes(employmentModel.code);
  const derivedContractType =
    keepsStoredEnd &&
    sourceContract &&
    employment &&
    employmentCapture.modelCode === employment.initialModelCode
      ? sourceContract.contractType
      : (employmentModel?.legacyContractType ?? "OTHER");

  function handleEmploymentModelChange(code: string) {
    employmentCapture.setModelCode(code);
    if (keepsStoredEnd) {
      return;
    }
    if (endHiddenFor(code)) {
      setContractPeriod("custom");
      setEndDate("");
      syncLeaveDayDefaults(startDate, "");
      return;
    }
    if (!endDate && startDate) {
      const restored = calculateContractEndDate(startDate, "1Y") ?? "";
      setContractPeriod("1Y");
      setEndDate(restored);
      syncLeaveDayDefaults(startDate, restored);
    }
  }
  const sourceWasCollected = Boolean(sourceContract?.collectedAt);

  function syncLeaveDayDefaults(nextStartDate: string, nextEndDate: string) {
    if (vacationLeaveEnabled && !vacationLeaveTouched) {
      setVacationLeaveDays(
        previewLeaveDays(vacationRule, nextStartDate, nextEndDate),
      );
    }

    if (sickLeaveEnabled && !sickLeaveTouched) {
      setSickLeaveDays(previewLeaveDays(sickRule, nextStartDate, nextEndDate));
    }

    setLeaveYears((previous) =>
      buildLeaveYearGridRows(
        nextStartDate,
        nextEndDate,
        previous,
        sourceLeaveYears,
      ),
    );
  }

  function applyProbationFromPreset(
    nextStartDate: string,
    preset: ProbationDurationPreset,
    customDays = probationCustomDays,
  ) {
    if (preset === "none" || !nextStartDate) {
      setProbationEndDate("");
      return;
    }

    if (preset === "custom") {
      const days = Number.parseInt(customDays, 10);
      if (Number.isInteger(days) && days > 0) {
        setProbationEndDate(
          calculateProbationEndFromDays(nextStartDate, days) ?? "",
        );
      }
      return;
    }

    setProbationEndDate(
      calculateProbationEndFromPreset(nextStartDate, preset) ?? "",
    );
  }

  function handleProbationPresetChange(value: string) {
    const preset = value as ProbationDurationPreset;
    setProbationPreset(preset);
    if (preset === "none") {
      setProbationCustomDays("");
      setProbationEndDate("");
      return;
    }
    applyProbationFromPreset(startDate, preset);
  }

  function handleProbationCustomDaysChange(value: string) {
    setProbationCustomDays(value);
    applyProbationFromPreset(startDate, "custom", value);
  }

  function handleStartDateChange(value: string) {
    setStartDate(value);
    applyProbationFromPreset(value, probationPreset);

    if (contractPeriod === "custom" || !value) {
      syncLeaveDayDefaults(value, endDate);
      return;
    }

    const calculated = calculateContractEndDate(value, contractPeriod);

    if (calculated) {
      setEndDate(calculated);
      syncLeaveDayDefaults(value, calculated);
      return;
    }

    syncLeaveDayDefaults(value, endDate);
  }

  function handleStartDateModeChange(mode: StartDateMode) {
    setStartDateMode(mode);

    if (mode === "hire" && hasHireDate) {
      handleStartDateChange(employeeHireDate);
    }
  }

  function handleContractPeriodChange(value: string) {
    const period =
      value === "custom" ? "custom" : (value as ContractLengthPreset);

    setContractPeriod(period);

    if (period === "custom" || !startDate) {
      return;
    }

    const calculated = calculateContractEndDate(startDate, period);

    if (calculated) {
      setEndDate(calculated);
      syncLeaveDayDefaults(startDate, calculated);
    }
  }

  function handleEndDateChange(value: string) {
    setEndDate(value);
    syncLeaveDayDefaults(startDate, value);
  }

  const gratuityEstimate = useMemo(() => {
    if (!gratuityEligible || !startDate || !endDate || !baseSalary) {
      return null;
    }

    try {
      return calculateContractGratuity({
        startDate: new Date(`${startDate}T00:00:00.000Z`),
        endDate: new Date(`${endDate}T00:00:00.000Z`),
        baseSalary,
        allowances,
        ratePercent:
          gratuityRate !== ""
            ? gratuityRate
            : gratuityPolicy.defaultRatePercent,
        policy: gratuityPolicy,
      });
    } catch {
      return null;
    }
  }, [
    gratuityEligible,
    startDate,
    endDate,
    baseSalary,
    allowances,
    gratuityRate,
    gratuityPolicy,
  ]);

  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message);
    }

    if (state.status === "conflict") {
      toast.warning(state.message);
    }
    if (state.fieldErrors) window.scrollTo({ top: 0 });
  }, [state]);

  const employee = history.employee;
  const currency = sourceContract?.currency ?? "TTD";
  const lockedChangeType = isRenewal
    ? "RENEWAL"
    : isAmendment
      ? "AMENDMENT"
      : isInPlaceEdit
        ? (sourceContract?.changeType ?? "INITIAL")
        : null;

  const positionsForDepartment = useMemo(
    () =>
      departments.find((department) => department.id === departmentId)
        ?.positions ?? [],
    [departmentId, departments],
  );

  const structureDepartments = useMemo(
    () => toStructureDepartments(departments),
    [departments],
  );

  const selectedPosition = positionsForDepartment.find(
    (position) => position.id === positionId,
  );
  function handleDepartmentCreated(
    entityId?: string,
    createdEntity?: CreatedDepartmentEntity | { id: string; name?: string },
  ) {
    if (!entityId || !createdEntity?.name) {
      return;
    }

    setDepartments((current) =>
      appendDepartmentOption(current, {
        id: createdEntity.id,
        name: createdEntity.name!,
      }),
    );
    setDepartmentId(entityId);
    setPositionId("");
    setManualJobTitle("");
    router.refresh();
  }

  function handlePositionCreated(
    entityId?: string,
    createdEntity?: CreatedPositionEntity | {
      id: string;
      title?: string;
      departmentId?: string;
    },
  ) {
    if (
      !entityId ||
      !createdEntity?.title ||
      !createdEntity.departmentId
    ) {
      return;
    }

    const created = {
      id: createdEntity.id,
      title: createdEntity.title,
      departmentId: createdEntity.departmentId,
    };

    setDepartments((current) => appendPositionToDepartments(current, created));
    setDepartmentId(created.departmentId);
    setPositionId(entityId);
    setManualJobTitle(created.title);
    router.refresh();
  }

  const pageTitle = isRenewal
    ? "Renew Employment Contract"
    : isAmendment
      ? "Amend Employment Contract"
      : isInPlaceEdit
        ? "Edit Employment Contract"
        : "New Employment Contract";

  const cancelHref = sourceContract
    ? `/people/employees/${employee.id}/contracts/${sourceContract.id}`
    : `/people/employees/${employee.id}/contracts`;

  const earliestRenewal = sourceContract
    ? earliestRenewalStartDate({
        endDate: sourceContract.endDate,
        terminationDate: sourceContract.terminationDate,
        status: sourceContract.status,
      })
    : null;

  const lockedChangeTypeLabel = isRenewal
    ? "Renewal"
    : isAmendment
      ? "Amendment"
      : isInPlaceEdit
        ? labelContractChangeType(sourceContract?.changeType ?? "INITIAL")
        : null;

  return (
    <>
    <form ref={formRef} onSubmit={action}>
      <PageShell>
      <input type="hidden" name="employeeId" value={employee.id} />
      <input type="hidden" name="employeeUpdatedAt" value={employee.updatedAt} />
      <input type="hidden" name="positionId" value={positionId} />

      {sourceContract && (
        <input
          type="hidden"
          name="sourceContractId"
          value={sourceContract.id}
        />
      )}

      {isInPlaceEdit && sourceContract?.updatedAt ? (
        <input
          type="hidden"
          name="expectedUpdatedAt"
          value={sourceContract.updatedAt}
        />
      ) : null}

      {isInPlaceEdit ? (
        <input type="hidden" name="formMode" value="edit" />
      ) : null}

      {lockedChangeType ? (
        <input type="hidden" name="changeType" value={lockedChangeType} />
      ) : null}
      <input
        ref={saveIntentInputRef}
        type="hidden"
        name="saveIntent"
        value={saveIntent}
      />

      <PeoplePageHeader
        title={pageTitle}
        description={`${employee.firstName} ${employee.lastName} · ${employee.employeeNumber}`}
        
      />

      {state.status !== "idle" && (
        <div className="border-y border-destructive/40 bg-destructive/5 py-3 text-sm text-destructive">
          {state.message}
        </div>
      )}

      {isAmendment && sourceWasCollected ? (
        <div className="border-y border-warning/40 bg-warning/10 py-3 text-sm text-warning-ink">
          The employee already collected the previous version of this contract.
          This amendment creates a new version after collection.
        </div>
      ) : null}

      {isInPlaceEdit ? (
        <div className="border-y border-border/70 bg-muted/20 py-3 text-sm text-muted-foreground">
          You are changing this contract itself. Its status, collection and
          signatures stay as they are.
        </div>
      ) : null}

      {isRenewal && earliestRenewal ? (
        <div className="text-sm text-muted-foreground">
          Renewal dates must not overlap the previous contract. Earliest allowed
          start date:{" "}
          <span className="font-medium text-foreground">{earliestRenewal}</span>
          .
        </div>
      ) : null}

      <ContractStepBar steps={steps} step={step} onStep={showStep} />

      <ContractFormPart name="job" step={step}>
      <section>
        <div className="mb-4 flex items-center gap-2">
          <FileSignature className="size-4 text-muted-foreground" />
          <h2 className="text-[0.9375rem] font-semibold text-heading">
            Contract details
          </h2>
        </div>

        <div className="grid gap-5 md:grid-cols-2">
          {employment ? (
            <EmploymentModelSelect
              state={employmentCapture}
              error={state.fieldErrors?.employmentModelCode}
              onChange={handleEmploymentModelChange}
            />
          ) : null}

          {showsField("official_contract_number") ? (
            <div>
              <label htmlFor="contractNumber" className="text-sm font-medium">
                {employmentCapture.label("official_contract_number", "Contract number")}
                {employmentCapture.requires("official_contract_number") ? (
                  <span className="text-destructive"> *</span>
                ) : null}
              </label>
              <Input
                id="contractNumber"
                name="contractNumber"
                defaultValue={
                  isInPlaceEdit ? (sourceContract?.contractNumber ?? "") : ""
                }
                className="mt-2 font-mono"
                required={employmentCapture.requires("official_contract_number")}
              />
              {state.fieldErrors?.contractNumber ? (
                <FieldError>{state.fieldErrors.contractNumber}</FieldError>
              ) : employment?.identificationMode === "AUTOMATIC" &&
                !isInPlaceEdit ? (
                <FieldHint>Leave blank to number it automatically.</FieldHint>
              ) : null}
            </div>
          ) : (
            <input
              type="hidden"
              name="contractNumber"
              value={isInPlaceEdit ? (sourceContract?.contractNumber ?? "") : ""}
            />
          )}

          {!freeClassification ? (
            <input type="hidden" name="contractType" value={derivedContractType} />
          ) : (
          <div>
            <label htmlFor="contractType" className="text-sm font-medium">
              {employment ? "Contract classification" : "Contract type"}
            </label>
            <select
              id="contractType"
              name="contractType"
              defaultValue={
                sourceContract?.contractType ??
                (nonEmployeePayee ? suggestedContractType : "FIXED_TERM")
              }
              className="mt-2 flex h-9 w-full rounded-lg border border-input bg-card px-3 text-sm"
              required
            >
              <option value="PERMANENT">Permanent</option>
              <option value="FIXED_TERM">Fixed term</option>
              <option value="TEMPORARY">Temporary</option>
              <option value="PART_TIME">Part time</option>
              <option value="INTERNSHIP">Internship</option>
              <option value="CONSULTANCY">Consultancy</option>
              <option value="ACTING">Acting</option>
              <option value="SECONDMENT">Secondment</option>
              <option value="OTHER">Other</option>
            </select>
            {nonEmployeePayee && categoryLabel ? (
              <p className="mt-1 text-xs text-muted-foreground">
                {categoryLabel} engagements are typically Fixed term,
                Consultancy, or Other — an end date is required.
              </p>
            ) : null}
          </div>
          )}

          {!lockedChangeType ? (
            <div>
              <label htmlFor="changeType" className="text-sm font-medium">
                Contract action
              </label>
              <select
                id="changeType"
                name="changeType"
                defaultValue="INITIAL"
                className="mt-2 flex h-9 w-full rounded-lg border border-input bg-card px-3 text-sm"
                required
              >
                <option value="INITIAL">Initial contract</option>
                <option value="RENEWAL">Renewal</option>
                <option value="EXTENSION">Extension</option>
                <option value="AMENDMENT">Amendment</option>
                <option value="SALARY_ADJUSTMENT">Salary adjustment</option>
                <option value="POSITION_CHANGE">Position change</option>
                <option value="OTHER">Other</option>
              </select>
            </div>
          ) : (
            <div>
              <p className="text-sm font-medium">Contract action</p>
              <p className="mt-2 text-sm">
                {lockedChangeTypeLabel ?? (isRenewal ? "Renewal" : "Amendment")}
              </p>
            </div>
          )}

          <div>
            <div className="flex items-center justify-between gap-3">
              <label htmlFor="departmentId" className="text-sm font-medium">
                {isBoardMember ? "Board body" : "Department"}
              </label>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-auto px-2 py-1 text-xs"
                onClick={() => setDepartmentDialogOpen(true)}
              >
                <Plus />
                Add department
              </Button>
            </div>
            <select
              id="departmentId"
              value={departmentId}
              onChange={(event) => {
                const nextDepartmentId = event.target.value;
                setDepartmentId(nextDepartmentId);

                const nextPositions =
                  departments.find(
                    (department) => department.id === nextDepartmentId,
                  )?.positions ?? [];

                setPositionId(
                  nextPositions.some((position) => position.id === positionId)
                    ? positionId
                    : (nextPositions[0]?.id ?? ""),
                );
                if (
                  !nextPositions.some((position) => position.id === positionId)
                ) {
                  setManualJobTitle(nextPositions[0]?.title ?? "");
                }
              }}
              className="mt-2 flex h-9 w-full rounded-lg border border-input bg-card px-3 text-sm"
              required
            >
              <option value="">
                {departments.length === 0
                  ? "No departments yet — add one"
                  : isBoardMember
                    ? "Select Board of Directors"
                    : "Select department"}
              </option>
              {departments.map((department) => (
                <option key={department.id} value={department.id}>
                  {department.name}
                </option>
              ))}
            </select>
            {isBoardMember ? (
              <p className="mt-1 text-xs text-muted-foreground">
                Use Board of Directors (or create it), then choose Chairman,
                Deputy Chairman, or Director.
              </p>
            ) : null}
          </div>

          <div>
            <div className="flex items-center justify-between gap-3">
              <label htmlFor="positionSelect" className="text-sm font-medium">
                {isBoardMember ? "Board role" : "Position"}
              </label>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-auto px-2 py-1 text-xs"
                disabled={!departmentId}
                onClick={() => setPositionDialogOpen(true)}
              >
                <Plus />
                Add new position
              </Button>
            </div>
            <select
              id="positionSelect"
              value={positionId}
              onChange={(event) => {
                const nextPositionId = event.target.value;
                setPositionId(nextPositionId);
                const nextPosition = positionsForDepartment.find(
                  (position) => position.id === nextPositionId,
                );
                setManualJobTitle(nextPosition?.title ?? "");
              }}
              className="mt-2 flex h-9 w-full rounded-lg border border-input bg-card px-3 text-sm"
              required
              disabled={!departmentId || positionsForDepartment.length === 0}
            >
              <option value="">
                {!departmentId
                  ? "Select a department first"
                  : positionsForDepartment.length === 0
                    ? "No positions — add one"
                    : isBoardMember
                      ? "Select board role"
                      : "Select position"}
              </option>
              {positionsForDepartment.map((position) => (
                <option key={position.id} value={position.id}>
                  {position.title}
                </option>
              ))}
            </select>
            <p className="mt-1 text-xs text-muted-foreground">
              {selectedPosition
                ? positionId === employee.positionId
                  ? isBoardMember
                    ? "Uses the current board role assignment."
                    : "Uses the employee’s current organizational assignment."
                  : isBoardMember
                    ? "Saving will assign this board role on activation."
                    : "Saving moves the employee to this position."
                : isBoardMember
                  ? "Choose Chairman, Deputy Chairman, Director — or add a new board role."
                  : "Choose the catalog position. The job title below starts as the position's title."}
            </p>
            {state.fieldErrors?.positionId ? (
              <FieldError>{state.fieldErrors.positionId}</FieldError>
            ) : null}
            {state.fieldErrors?.jobTitle ? (
              <FieldError>{state.fieldErrors.jobTitle}</FieldError>
            ) : null}
          </div>

          <div>
            <FieldLabel htmlFor="jobTitle">Job title</FieldLabel>
            <Input
              id="jobTitle"
              name="jobTitle"
              value={manualJobTitle}
              onChange={(event) => setManualJobTitle(event.target.value)}
              placeholder={selectedPosition?.title || "Enter the job title"}
              className="mt-2"
            />
            <FieldHint>
              The employee&apos;s title for this contract. The job description is the document uploaded on the position.
            </FieldHint>
          </div>

          <div>
            <p className="text-sm font-medium" id="startDateLabel">
              Start date
            </p>
            {isCreateMode ? (
              <>
                <div
                  className="mt-2 flex flex-wrap gap-3"
                  role="radiogroup"
                  aria-labelledby="startDateLabel"
                >
                  <label className="flex cursor-pointer items-center gap-2 text-sm">
                    <input
                      type="radio"
                      name="startDateMode"
                      value="hire"
                      checked={startDateMode === "hire"}
                      disabled={!hasHireDate}
                      onChange={() => handleStartDateModeChange("hire")}
                    />
                    Use hire date
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 text-sm">
                    <input
                      type="radio"
                      name="startDateMode"
                      value="specific"
                      checked={startDateMode === "specific"}
                      onChange={() => handleStartDateModeChange("specific")}
                    />
                    Specific date
                  </label>
                </div>
                {startDateMode === "hire" && hasHireDate ? (
                  <>
                    <input
                      type="hidden"
                      name="startDate"
                      value={employeeHireDate}
                    />
                    <p className="mt-2 text-sm">
                      {formatDisplayDate(employeeHireDate)}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Uses the employee’s hire date as the contract start.
                    </p>
                  </>
                ) : (
                  <Input
                    id="startDate"
                    name="startDate"
                    type="date"
                    className="mt-2"
                    value={startDate}
                    onChange={(event) =>
                      handleStartDateChange(event.target.value)
                    }
                    required
                    aria-labelledby="startDateLabel"
                  />
                )}
              </>
            ) : (
              <Input
                id="startDate"
                name="startDate"
                type="date"
                className="mt-2"
                value={startDate}
                min={isRenewal && earliestRenewal ? earliestRenewal : undefined}
                onChange={(event) => handleStartDateChange(event.target.value)}
                required
                aria-labelledby="startDateLabel"
              />
            )}
            {state.fieldErrors?.startDate ? (
              <FieldError>{state.fieldErrors.startDate}</FieldError>
            ) : null}
          </div>

          {showEndDate ? (
          <>
          <div>
            <label htmlFor="contractPeriod" className="text-sm font-medium">
              Contract length
            </label>
            <select
              id="contractPeriod"
              className="mt-2 flex h-9 w-full rounded-lg border border-input bg-card px-3 text-sm"
              value={contractPeriod}
              onChange={(event) =>
                handleContractPeriodChange(event.target.value)
              }
            >
              <option value="6M">6 months</option>
              <option value="1Y">1 year</option>
              <option value="3Y">3 years</option>
              <option value="custom">Custom</option>
            </select>
            <p className="mt-1 text-xs text-muted-foreground">
              End date is set to the day before the period anniversary of the
              start date.
            </p>
          </div>

          <div>
            <label htmlFor="endDate" className="text-sm font-medium">
              End date{nonEmployeePayee ? " (engagement period)" : ""}
            </label>
            <Input
              id="endDate"
              name="endDate"
              type="date"
              className="mt-2"
              value={endDate}
              onChange={(event) => handleEndDateChange(event.target.value)}
              readOnly={!isCustomPeriod}
              required={
                nonEmployeePayee || employmentCapture.requires("end_date")
              }
            />
            {state.fieldErrors?.endDate ? (
              <FieldError>{state.fieldErrors.endDate}</FieldError>
            ) : (
              <p className="mt-1 text-xs text-muted-foreground">
                {nonEmployeePayee
                  ? "Required engagement end. Closing the contract drops the payee from active payroll."
                  : isCustomPeriod
                    ? "Optional for open-ended contracts. Leave balances generate only when an end date is set. If the end date is already in the past, Save & activate records it as expired history without becoming current."
                    : "Auto-calculated from the start date and period. Choose Custom to clear or edit for an open-ended contract."}
              </p>
            )}
          </div>
          </>
          ) : (
            <>
              <input type="hidden" name="endDate" value={endDate} />
              <div>
                <p className="text-sm font-medium">End date</p>
                <p className="mt-2 text-sm text-muted-foreground">
                  {endDate
                    ? `${formatDisplayDate(endDate)} (kept as recorded)`
                    : `No end date: ${employmentModel?.name.toLowerCase() ?? "this arrangement"} is open-ended.`}
                </p>
              </div>
            </>
          )}
        </div>
      </section>

      <EmploymentCustomFields
        state={employmentCapture}
        fieldErrors={state.fieldErrors}
      />
      </ContractFormPart>

      <ContractFormPart name="leave" step={step}>
      <ContractLeaveEntitlementSection
        description={
          !startDate ? (
            <p>Enter a contract start date to edit per-year leave figures.</p>
          ) : !endDate ? (
            <p>
              Open-ended contracts show a single anniversary year. Leave balances
              generate when an end date is set.
            </p>
          ) : null
        }
      >
        <div className="grid max-w-4xl gap-4">
          <div className="space-y-3">
            <label className="flex items-start gap-3">
              <input
                type="checkbox"
                checked={vacationLeaveEnabled}
                onChange={(event) => {
                  const enabled = event.target.checked;
                  setVacationLeaveEnabled(enabled);

                  if (!enabled) {
                    setVacationLeaveTouched(true);
                    return;
                  }

                  if (!vacationLeaveTouched || vacationLeaveDays === "") {
                    setVacationLeaveTouched(false);
                    setVacationLeaveDays(
                      previewLeaveDays(vacationRule, startDate, endDate),
                    );
                  }
                }}
                className="mt-0.5 size-4"
              />
              <span>
                <span className="block text-sm font-medium">
                  Include vacation leave
                </span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  Used for any year left empty below.
                </span>
              </span>
            </label>

            {vacationLeaveEnabled ? (
              <div>
                <FieldLabel htmlFor="vacationLeaveDays">
                  Vacation leave (days)
                </FieldLabel>
                <Input
                  id="vacationLeaveDays"
                  name="vacationLeaveDays"
                  type="number"
                  min="0"
                  step="0.01"
                  className="mt-2 max-w-xs"
                  value={vacationBox}
                  placeholder={vacationProfile ? String(vacationProfile.amount.daysPerYear) : undefined}
                  onChange={(event) => {
                    setVacationLeaveTouched(true);
                    setVacationLeaveDays(event.target.value);
                  }}
                />
                {state.fieldErrors?.vacationLeaveDays ? (
                  <FieldError>{state.fieldErrors.vacationLeaveDays}</FieldError>
                ) : (
                  <FieldHint>
                    {vacationProfile
                      ? profileHint(vacationProfile)
                      : vacationRule
                      ? `For this contract period${
                          startDate && endDate
                            ? ` (${formatDisplayDate(startDate)} to ${formatDisplayDate(endDate)})`
                            : ""
                        }. Filled in from the ${vacationRule.leaveTypeName} rules (${vacationRule.annualEntitlement} days a year${vacationRule.prorateFirstYear ? ", less for part of a year" : ""}). You can change it.`
                      : "There is no vacation rule yet. Enter the days for this contract, or leave it empty."}
                  </FieldHint>
                )}
              </div>
            ) : (
              <input type="hidden" name="vacationLeaveDays" value="0" />
            )}
          </div>

          <div className="space-y-3">
            <label className="flex items-start gap-3">
              <input
                type="checkbox"
                checked={sickLeaveEnabled}
                onChange={(event) => {
                  const enabled = event.target.checked;
                  setSickLeaveEnabled(enabled);

                  if (!enabled) {
                    setSickLeaveTouched(true);
                    return;
                  }

                  if (!sickLeaveTouched || sickLeaveDays === "") {
                    setSickLeaveTouched(false);
                    setSickLeaveDays(
                      previewLeaveDays(sickRule, startDate, endDate),
                    );
                  }
                }}
                className="mt-0.5 size-4"
              />
              <span>
                <span className="block text-sm font-medium">
                  Include sick leave
                </span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  Used for any year left empty below.
                </span>
              </span>
            </label>

            {sickLeaveEnabled ? (
              <div>
                <FieldLabel htmlFor="sickLeaveDays">
                  Sick leave (days)
                </FieldLabel>
                <Input
                  id="sickLeaveDays"
                  name="sickLeaveDays"
                  type="number"
                  min="0"
                  step="0.01"
                  className="mt-2 max-w-xs"
                  value={sickBox}
                  placeholder={sickProfile ? String(sickProfile.amount.daysPerYear) : undefined}
                  onChange={(event) => {
                    setSickLeaveTouched(true);
                    setSickLeaveDays(event.target.value);
                  }}
                />
                {state.fieldErrors?.sickLeaveDays ? (
                  <FieldError>{state.fieldErrors.sickLeaveDays}</FieldError>
                ) : (
                  <FieldHint>
                    {sickProfile
                      ? profileHint(sickProfile)
                      : sickRule
                      ? `For this contract period${
                          startDate && endDate
                            ? ` (${formatDisplayDate(startDate)} to ${formatDisplayDate(endDate)})`
                            : ""
                        }. Filled in from the ${sickRule.leaveTypeName} rules (${sickRule.annualEntitlement} days a year${sickRule.prorateFirstYear ? ", less for part of a year" : ""}). You can change it.`
                      : "There is no sick leave rule yet. Enter the days for this contract, or leave it empty."}
                  </FieldHint>
                )}
              </div>
            ) : (
              <input type="hidden" name="sickLeaveDays" value="0" />
            )}
          </div>

          <ContractLeaveMilestoneFields>
            <div className="grid gap-3 sm:grid-cols-2 max-w-xl">
              <div>
                <FieldLabel htmlFor="leaveMilestoneCompletedYears">
                  After completed years
                </FieldLabel>
                <Input
                  id="leaveMilestoneCompletedYears"
                  name="leaveMilestoneCompletedYears"
                  type="number"
                  min="0"
                  step="1"
                  className="mt-2"
                  value={milestoneCompletedYears}
                  onChange={(event) =>
                    setMilestoneCompletedYears(event.target.value)
                  }
                />
                {state.fieldErrors?.leaveMilestoneCompletedYears ? (
                  <FieldError>
                    {state.fieldErrors.leaveMilestoneCompletedYears}
                  </FieldError>
                ) : null}
              </div>
              <div>
                <FieldLabel htmlFor="leaveMilestoneAdditionalDays">
                  Add additional days
                </FieldLabel>
                <Input
                  id="leaveMilestoneAdditionalDays"
                  name="leaveMilestoneAdditionalDays"
                  type="number"
                  min="0"
                  step="0.01"
                  className="mt-2"
                  value={milestoneAdditionalDays}
                  onChange={(event) =>
                    setMilestoneAdditionalDays(event.target.value)
                  }
                />
                {state.fieldErrors?.leaveMilestoneAdditionalDays ? (
                  <FieldError>
                    {state.fieldErrors.leaveMilestoneAdditionalDays}
                  </FieldError>
                ) : null}
              </div>
            </div>
          </ContractLeaveMilestoneFields>

          {personalProfile ? (
            <p className="text-xs text-muted-foreground">
              Personal leave: the &quot;{personalProfile.profileName}&quot; employment profile gives {daysInWords(personalProfile.amount.daysPerYear)} a year. Leave the boxes below empty unless this contract is different.
            </p>
          ) : null}
          {leaveYears.length > 0 ? (
            <ContractLeaveYearGrid
              rows={leaveYears}
              onChange={setLeaveYears}
              hireDate={employeeHireDate || null}
              milestoneCompletedYears={milestoneCompletedYears}
              milestoneAdditionalDays={milestoneAdditionalDays}
              fieldErrors={state.fieldErrors}
            />
          ) : (
            <p className="text-xs text-muted-foreground">
              Enter a start date to edit per-year leave figures. Open-ended
              contracts show a single year row.
            </p>
          )}
        </div>
      </ContractLeaveEntitlementSection>
      </ContractFormPart>

      <ContractFormPart name="pay" step={step}>
      <section>
        <div className="mb-4 flex items-center gap-2">
          <FileSignature className="size-4 text-muted-foreground" />
          <h2 className="text-[0.9375rem] font-semibold text-heading">
            Pay and terms
          </h2>
        </div>

        <div className="grid gap-5 md:grid-cols-2">
          {collectiveAgreements.length > 0 ? (
            <div>
              <label htmlFor="collectiveAgreementId" className="text-sm font-medium">
                Collective agreement
              </label>
              <select
                id="collectiveAgreementId"
                name="collectiveAgreementId"
                defaultValue={isInPlaceEdit || isFollowOn ? (sourceContract?.collectiveAgreementId ?? "") : ""}
                className="mt-2 h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
              >
                <option value="">None</option>
                {collectiveAgreements.map((agreement) => (
                  <option key={agreement.id} value={agreement.id}>
                    {agreement.name}
                    {agreement.isActive ? "" : " (no longer offered)"}
                  </option>
                ))}
              </select>
              <FieldHint>Sick leave policies can be set for the people under an agreement.</FieldHint>
            </div>
          ) : null}
          {showsField("fte") ? (
          <div>
            <label htmlFor="fte" className="text-sm font-medium">
              FTE
            </label>
            <Input
              id="fte"
              name="fte"
              type="number"
              min="0.01"
              max="2"
              step="0.01"
              defaultValue={
                isInPlaceEdit || isFollowOn
                  ? (sourceContract?.fte ?? "1")
                  : "1"
              }
              className="mt-2"
            />
            <FieldHint>Full-time equivalent (1.0 = full time).</FieldHint>
          </div>
          ) : (
            <input type="hidden" name="fte" value={isInPlaceEdit || isFollowOn ? (sourceContract?.fte ?? "") : ""} />
          )}

          {showsField("standard_hours") ? (
          <div>
            <label htmlFor="standardHoursPerWeek" className="text-sm font-medium">
              Standard hours / week
            </label>
            <Input
              id="standardHoursPerWeek"
              name="standardHoursPerWeek"
              type="number"
              min="0"
              max="168"
              step="0.25"
              defaultValue={
                isInPlaceEdit || isFollowOn
                  ? (sourceContract?.standardHoursPerWeek ?? "")
                  : ""
              }
              className="mt-2"
            />
          </div>
          ) : (
            <input type="hidden" name="standardHoursPerWeek" value={isInPlaceEdit || isFollowOn ? (sourceContract?.standardHoursPerWeek ?? "") : ""} />
          )}

          {showsField("probation_end_date") ? (
          <div className="md:col-span-2">
            <label htmlFor="probationPreset" className="text-sm font-medium">
              Probation period
            </label>
            <select
              id="probationPreset"
              className="mt-2 flex h-9 w-full max-w-md rounded-lg border border-input bg-card px-3 text-sm"
              value={probationPreset}
              onChange={(event) =>
                handleProbationPresetChange(event.target.value)
              }
            >
              <option value="none">No probation</option>
              <option value="1M">1 month</option>
              <option value="3M">3 months</option>
              <option value="6M">6 months</option>
              <option value="custom">Custom</option>
            </select>
            <p className="mt-1 text-xs text-muted-foreground">
              Optional. When probation ends the contract continues unless you
              close it. Alerts notify HR before the end date.
            </p>
            {probationPreset === "custom" ? (
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="probationCustomDays"
                    className="text-sm font-medium"
                  >
                    Custom length (days)
                  </label>
                  <Input
                    id="probationCustomDays"
                    type="number"
                    min="1"
                    step="1"
                    value={probationCustomDays}
                    onChange={(event) =>
                      handleProbationCustomDaysChange(event.target.value)
                    }
                    className="mt-2"
                    placeholder="e.g. 90"
                  />
                </div>
                <div>
                  <label
                    htmlFor="probationEndDate"
                    className="text-sm font-medium"
                  >
                    Probation end date
                  </label>
                  <Input
                    id="probationEndDate"
                    name="probationEndDate"
                    type="date"
                    value={probationEndDate}
                    min={startDate || undefined}
                    max={endDate || undefined}
                    onChange={(event) => {
                      setProbationEndDate(event.target.value);
                      setProbationPreset(
                        event.target.value
                          ? inferProbationPreset(startDate, event.target.value)
                          : "none",
                      );
                    }}
                    className="mt-2"
                  />
                </div>
              </div>
            ) : probationPreset !== "none" ? (
              <div className="mt-3 max-w-md">
                <label
                  htmlFor="probationEndDate"
                  className="text-sm font-medium"
                >
                  Probation end date
                </label>
                <Input
                  id="probationEndDate"
                  name="probationEndDate"
                  type="date"
                  value={probationEndDate}
                  min={startDate || undefined}
                  max={endDate || undefined}
                  onChange={(event) => {
                    setProbationEndDate(event.target.value);
                    setProbationPreset(
                      event.target.value
                        ? inferProbationPreset(startDate, event.target.value)
                        : "none",
                    );
                  }}
                  className="mt-2"
                />
              </div>
            ) : (
              <input type="hidden" name="probationEndDate" value="" />
            )}
            {state.fieldErrors?.probationEndDate ? (
              <FieldError>{state.fieldErrors.probationEndDate}</FieldError>
            ) : null}
          </div>
          ) : (
            <input type="hidden" name="probationEndDate" value={probationEndDate} />
          )}

          {showsField("notice_period") ? (
          <div>
            <label htmlFor="noticePeriodDays" className="text-sm font-medium">
              Notice period (days)
            </label>
            <Input
              id="noticePeriodDays"
              name="noticePeriodDays"
              type="number"
              min="0"
              step="1"
              defaultValue={
                isInPlaceEdit || isFollowOn
                  ? (sourceContract?.noticePeriodDays != null
                      ? String(sourceContract.noticePeriodDays)
                      : "")
                  : ""
              }
              className="mt-2"
            />
          </div>
          ) : (
            <input type="hidden" name="noticePeriodDays" value={(isInPlaceEdit || isFollowOn) && sourceContract?.noticePeriodDays != null ? String(sourceContract.noticePeriodDays) : ""} />
          )}

          {showsField("signed_date") ? (
          <div>
            <label htmlFor="signedDate" className="text-sm font-medium">
              Signed date
            </label>
            <Input
              id="signedDate"
              name="signedDate"
              type="date"
              defaultValue={
                isInPlaceEdit
                  ? (sourceContract?.signedDate?.slice(0, 10) ?? "")
                  : ""
              }
              className="mt-2"
            />
          </div>
          ) : (
            <input type="hidden" name="signedDate" value={isInPlaceEdit ? (sourceContract?.signedDate?.slice(0, 10) ?? "") : ""} />
          )}

          {showsField("document_reference") ? (
          <div>
            <label htmlFor="documentReference" className="text-sm font-medium">
              Document reference
            </label>
            <Input
              id="documentReference"
              name="documentReference"
              defaultValue={
                isInPlaceEdit || isFollowOn
                  ? (sourceContract?.documentReference ?? "")
                  : ""
              }
              className="mt-2"
            />
          </div>
          ) : (
            <input type="hidden" name="documentReference" value={isInPlaceEdit || isFollowOn ? (sourceContract?.documentReference ?? "") : ""} />
          )}

          <div>
            <label htmlFor="payBasis" className="text-sm font-medium">
              Paid
            </label>
            <select
              id="payBasis"
              name="payBasis"
              value={payBasis}
              onChange={(event) => {
                const next = event.target.value as PayBasis;
                setPayBasis(next);
                if (next !== "SALARIED") setGratuityEligible(false);
                // A rate in another unit is never carried over: a monthly
                // 4,700 must not become 4,700 an hour.
                const original = sourceContract?.payBasis ?? "SALARIED";
                setBaseSalary(next === original ? (sourceContract?.baseSalary ?? "") : "");
              }}
              className="mt-2 flex h-9 w-full rounded-lg border border-input bg-card px-3 text-sm"
              data-testid="contract-pay-basis"
            >
              <option value="SALARIED">By the month (salary)</option>
              <option value="DAILY">By the day</option>
              <option value="HOURLY">By the hour</option>
            </select>
            {payBasis !== "SALARIED" ? (
              <FieldHint>
                Their pay comes from the hours approved each month in Payroll → Hours.
              </FieldHint>
            ) : null}
          </div>

          {payBasis !== "SALARIED" ? (
            <div>
              <label htmlFor="standardHoursPerDay" className="text-sm font-medium">
                Hours in a normal day
              </label>
              <Input
                id="standardHoursPerDay"
                name="standardHoursPerDay"
                type="number"
                min="0.25"
                max="24"
                step="0.25"
                placeholder={String(DEFAULT_HOURS_PER_DAY)}
                defaultValue={sourceContract?.standardHoursPerDay ?? ""}
                className="mt-2"
              />
              <FieldHint>Used for the minimum wage check and to fill in hours. Empty means {DEFAULT_HOURS_PER_DAY}.</FieldHint>
              {state.fieldErrors?.standardHoursPerDay ? (
                <p className="mt-1 text-xs text-destructive">{state.fieldErrors.standardHoursPerDay}</p>
              ) : null}
              <label className="mt-3 flex items-start gap-2 text-sm" data-testid="contract-overtime-paid">
                <input
                  type="checkbox"
                  name="overtimePaid"
                  className="mt-0.5 shrink-0"
                  defaultChecked={sourceContract?.overtimePaid ?? true}
                />
                <span>
                  <span className="font-medium">Pays overtime</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    Untick when this contract pays every hour at the normal rate, with no overtime.
                  </span>
                </span>
              </label>
            </div>
          ) : null}

          <div>
            <label htmlFor="baseSalary" className="text-sm font-medium">
              {payBasis === "SALARIED" ? "Base salary" : payBasis === "DAILY" ? "Rate per day" : "Rate per hour"}
            </label>
            <Input
              id="baseSalary"
              name="baseSalary"
              type="number"
              min="0"
              step="0.01"
              value={baseSalary}
              onChange={(event) => setBaseSalary(event.target.value)}
              className="mt-2"
              required={!salaryUnknown}
              disabled={salaryUnknown}
            />
            {sourceContract?.baseSalary && isInPlaceEdit ? null : (
              <label className="mt-2 flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  name="salaryUnknown"
                  checked={salaryUnknown}
                  onChange={(event) => {
                    setSalaryUnknown(event.target.checked);
                    if (event.target.checked) setBaseSalary("");
                  }}
                  className="mt-0.5 size-4"
                />
                <span>
                  Not known yet
                  <span className="block text-xs text-muted-foreground">
                    Leave and everything else still works. Payroll is asked to
                    enter it, and nobody is paid until then.
                  </span>
                </span>
              </label>
            )}
            {state.fieldErrors?.baseSalary ? (
              <p className="mt-1 text-xs text-destructive">
                {state.fieldErrors.baseSalary}
              </p>
            ) : null}
          </div>

          <div>
            <label htmlFor="currency" className="text-sm font-medium">
              Currency
            </label>
            <Input
              id="currency"
              name="currency"
              maxLength={3}
              defaultValue={sourceContract?.currency ?? "TTD"}
              className="mt-2 uppercase"
              required
            />
          </div>

          {showsField("gratuity_eligible") ? (
          <>
          <label className="flex items-center gap-3 md:col-span-2">
            <input
              type="checkbox"
              name="gratuityEligible"
              checked={gratuityEligible}
              disabled={payBasis !== "SALARIED"}
              onChange={(event) => setGratuityEligible(event.target.checked)}
              className="size-4"
            />
            <span className="text-sm font-medium">
              Employee is eligible for gratuity under this contract
              {payBasis !== "SALARIED" ? (
                <span className="block text-xs font-normal text-muted-foreground">
                  Gratuity is worked out from a monthly salary, so it isn&apos;t available for daily or hourly pay yet.
                </span>
              ) : null}
            </span>
          </label>
          {state.fieldErrors?.gratuityEligible ? (
            <p className="text-xs text-destructive md:col-span-2">{state.fieldErrors.gratuityEligible}</p>
          ) : null}

          {gratuityEligible && (
            <>
              <div>
                <label htmlFor="gratuityRate" className="text-sm font-medium">
                  Gratuity rate
                </label>
                <Input
                  id="gratuityRate"
                  name="gratuityRate"
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  value={gratuityRate}
                  onChange={(event) => setGratuityRate(event.target.value)}
                  className="mt-2"
                  required
                />
                <p className="mt-1 text-xs text-muted-foreground">
                  Percentage of base salary over the contract term. Defaults from
                  org policy ({Number(gratuityPolicy.defaultRatePercent)}%) —
                  change under Settings → Gratuity policy. Allowances count only
                  when the policy says so and the allowance is marked
                  &ldquo;Counts towards gratuity&rdquo;.
                </p>
              </div>

              {/* Flat tax rate removed from UI — tax comes from org GratuityPolicy. */}
              <input type="hidden" name="gratuityTaxRate" value="" />

              <div className="md:col-span-2 border-t border-border pt-5">
                <p className="text-sm font-medium">Gratuity breakdown</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Eligible earnings = base salary × contract months. Gross =
                  eligible × rate. Tax and net use the org gratuity policy.
                </p>
                {gratuityEstimate ? (
                  <div className="mt-3 grid gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5">
                    <div>
                      <p className="text-xs text-muted-foreground">
                        Contract months
                      </p>
                      <p className="mt-1 text-sm font-semibold">
                        {gratuityEstimate.contractMonths}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">
                        Eligible gross earnings
                      </p>
                      <div className="mt-1.5">
                        <MoneyAmount
                          value={gratuityEstimate.estimatedGrossEarnings}
                          currency={currency}
                          size="card"
                        />
                      </div>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">
                        Gross gratuity ({gratuityEstimate.ratePercent}%)
                      </p>
                      <div className="mt-1.5">
                        <MoneyAmount
                          value={gratuityEstimate.estimatedGrossGratuity}
                          currency={currency}
                          size="card"
                        />
                      </div>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">
                        Government tax
                      </p>
                      <div className="mt-1.5">
                        <MoneyAmount
                          value={gratuityEstimate.estimatedTax}
                          currency={currency}
                          size="card"
                        />
                      </div>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">
                        Employee receives (after tax)
                      </p>
                      <div className="mt-1.5">
                        <MoneyAmount
                          value={gratuityEstimate.estimatedNetGratuity}
                          currency={currency}
                          size="card"
                        />
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-muted-foreground">
                    Enter start date, end date, salary, and rate to preview the
                    estimate. Gratuity is on base salary, plus allowances marked to count
                    when the gratuity policy says so.
                  </p>
                )}
              </div>
            </>
          )}
          </>
          ) : (
            gratuityEligible ? (
              <>
                <input type="hidden" name="gratuityEligible" value="on" />
                <input type="hidden" name="gratuityRate" value={gratuityRate} />
                <input type="hidden" name="gratuityTaxRate" value="" />
              </>
            ) : null
          )}

          {showsField("notes") ? (
          <div className="md:col-span-2">
            <label htmlFor="notes" className="text-sm font-medium">
              Notes
            </label>
            <Textarea
              id="notes"
              name="notes"
              defaultValue={
                isFollowOn || isInPlaceEdit
                  ? (sourceContract?.notes ?? "")
                  : ""
              }
              rows={4}
              className="mt-2"
            />
          </div>
          ) : (
            <input type="hidden" name="notes" value={isInPlaceEdit || isFollowOn ? (sourceContract?.notes ?? "") : ""} />
          )}
        </div>
      </section>

      <ContractAllowanceEditor
        categories={allowanceCategories}
        allowances={allowances}
        onChange={setAllowances}
      />

      </ContractFormPart>

      {step === "check" ? (
        <ContractCheck
          onStep={showStep}
          rows={[
            { label: "Department", value: departments.find((department) => department.id === departmentId)?.name ?? "Not chosen", step: "job" },
            { label: "Job title", value: manualJobTitle.trim() || selectedPosition?.title || "Not entered", step: "job" },
            { label: "Starts", value: startDate ? formatDisplayDate(startDate) : "Not entered", step: "job" },
            { label: "Ends", value: endDate ? formatDisplayDate(endDate) : "No end date", step: "job" },
            { label: "Probation ends", value: probationEndDate ? formatDisplayDate(probationEndDate) : "No probation", step: "pay" },
            {
              label: payBasis === "SALARIED" ? "Base salary" : payBasis === "DAILY" ? "Rate per day" : "Rate per hour",
              value: salaryUnknown ? "Not known yet" : baseSalary ? <MoneyAmount value={baseSalary} currency={currency} size="sm" /> : "Not entered",
              step: "pay",
            },
            { label: "Allowances", value: allowances.length === 0 ? "None" : allowances.length === 1 ? "1 allowance" : `${allowances.length} allowances`, step: "pay" },
            { label: "Gratuity", value: gratuityEligible ? `Yes, ${gratuityRate || Number(gratuityPolicy.defaultRatePercent)}%` : "No", step: "pay" },
            { label: "Vacation leave", value: vacationLeaveEnabled ? (vacationBox ? `${vacationBox} days` : vacationProfile ? `${daysInWords(vacationProfile.amount.daysPerYear)} a year, from the employment profile` : "As set for each year") : "Not included", step: "leave" },
            { label: "Sick leave", value: sickLeaveEnabled ? (sickBox ? `${sickBox} days` : sickProfile ? `${daysInWords(sickProfile.amount.daysPerYear)} a year, from the employment profile` : "As set for each year") : "Not included", step: "leave" },
          ]}
        />
      ) : null}
      <FormSaveBar state={state} cancelHref={cancelHref}>
            {isInPlaceEdit ? (
              <Button
                type="submit"
                disabled={pending}
                onClick={(event) => {
                  setSaveIntent("activate");
                  if (!complete()) event.preventDefault();
                }}
              >
                <Save />
                {pending ? "Saving…" : "Save changes"}
              </Button>
            ) : (
              <>
                {step !== "check" ? (
                <Button
                  key="next"
                  type="button"
                  onClick={() => {
                    if (complete(step)) showStep(steps[steps.indexOf(step) + 1] ?? "check");
                  }}
                >
                  Next
                  <ArrowRight />
                </Button>
                ) : (
                <Button
                  key="save"
                  type="button"
                  disabled={pending}
                  onClick={() => submitWithIntent("activate")}
                >
                  <Save />
                  {pending && saveIntent === "activate"
                    ? "Activating…"
                    : isRenewal
                      ? "Save & activate renewal"
                      : isAmendment
                        ? "Save & activate amendment"
                        : "Save & activate"}
                </Button>
                )}
                <OverflowMenu
                  label="Contract form actions"
                  items={[
                    {
                      key: "draft",
                      label:
                        pending && saveIntent === "draft"
                          ? "Saving…"
                          : "Save draft",
                      disabled: pending,
                      onSelect: () => submitWithIntent("draft"),
                    },
                    {
                      key: "submit",
                      label:
                        pending && saveIntent === "submit"
                          ? "Submitting…"
                          : "Submit for approval",
                      disabled: pending,
                      onSelect: () => submitWithIntent("submit"),
                    },
                  ]}
                />
              </>
            )}
          </FormSaveBar>
</PageShell>
    </form>

    <DepartmentStructureDialog
      open={departmentDialogOpen}
      onOpenChange={setDepartmentDialogOpen}
      onSuccess={handleDepartmentCreated}
    />

    <PositionStructureDialog
      open={positionDialogOpen}
      onOpenChange={setPositionDialogOpen}
      departments={structureDepartments}
      defaultDepartmentId={departmentId}
      onSuccess={handlePositionCreated}
    />
    </>
  );
}
