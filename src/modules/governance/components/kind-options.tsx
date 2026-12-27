import { ACTION_LABEL, type StageAction } from "@/src/modules/governance/lib/model";

export type Kind = { code: string; name: string; leaveType?: boolean | { isActive: boolean } };

/** Kinds of request or relationship, with single leave types listed apart. */
export function KindOptions({ kinds }: { kinds: readonly Kind[] }) {
  const option = (c: Kind) => <option key={c.code} value={c.code}>{c.name}</option>;
  const types = kinds.filter((c) => c.leaveType);
  return <>{kinds.filter((c) => !c.leaveType).map(option)}{types.length ? <optgroup label="One leave type">{types.map(option)}</optgroup> : null}</>;
}

const ACTION_GROUPS: readonly [string, readonly StageAction[]][] = [
  ["Decides", ["APPROVE", "CERTIFY"]],
  ["Advises or checks", ["RECOMMEND", "REVIEW", "VERIFY", "CONSULT", "EVALUATE", "MODERATE"]],
  ["Confirms it was read", ["ACKNOWLEDGE"]],
  ["Done by the employee", ["SELF_ASSESS", "RESPOND"]],
  ["Work to complete", ["PROCESS", "PLAN", "RECORD"]],
  ["Only told", ["NOTIFY"]],
];
export function ActionOptions() {
  return <>{ACTION_GROUPS.map(([label, actions]) => <optgroup key={label} label={label}>{actions.map((a) => <option key={a} value={a}>{ACTION_LABEL[a]}</option>)}</optgroup>)}</>;
}
