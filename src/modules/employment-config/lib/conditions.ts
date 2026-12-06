/**
 * Conditional visibility. Conditions are data (field key + operator +
 * value), evaluated by this one function on the client and the server.
 * Administrators never supply code.
 */
import type { Condition } from "./config-document";

export type ConditionValue = string | number | boolean | string[] | null | undefined;
export type ConditionValues = Readonly<Record<string, ConditionValue>>;

function isSet(value: ConditionValue): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === "string") return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

function asStrings(value: ConditionValue): string[] {
  if (value === null || value === undefined) return [];
  if (Array.isArray(value)) return value;
  return [String(value)];
}

export function conditionHolds(condition: Condition, values: ConditionValues): boolean {
  const value = values[condition.field];
  switch (condition.op) {
    case "isSet":
      return isSet(value);
    case "isNotSet":
      return !isSet(value);
    case "isTrue":
      return value === true || value === "true";
    case "isFalse":
      return value === false || value === "false";
    case "equals": {
      const expected = Array.isArray(condition.value) ? condition.value[0] : condition.value;
      return expected !== undefined && asStrings(value).includes(expected);
    }
    case "notEquals": {
      const expected = Array.isArray(condition.value) ? condition.value[0] : condition.value;
      return expected === undefined || !asStrings(value).includes(expected);
    }
    case "in": {
      const expected = Array.isArray(condition.value)
        ? condition.value
        : condition.value !== undefined
          ? [condition.value]
          : [];
      return asStrings(value).some((item) => expected.includes(item));
    }
  }
}

/** Every condition must hold; no conditions means true. */
export function allConditionsHold(
  conditions: readonly Condition[] | undefined,
  values: ConditionValues,
): boolean {
  return (conditions ?? []).every((condition) => conditionHolds(condition, values));
}
