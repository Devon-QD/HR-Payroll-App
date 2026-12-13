import { REQUIREMENT_CATALOGUE } from "@/src/core/lifecycle/requirement-catalogue";

/** Tick what is still missing. Each becomes one task that closes by itself. */
export function RequirementPicker({ ticked = [], onChange }: { ticked?: readonly string[]; onChange?: (keys: string[]) => void }) {
  return (
    <div className="grid gap-x-6 gap-y-2 sm:grid-cols-2" data-testid="requirement-picker">
      {REQUIREMENT_CATALOGUE.onboarding.map((item) => (
        <label key={item.key} className="flex items-start gap-2.5 text-sm">
          <input
            type="checkbox"
            name="requirementKeys"
            value={item.key}
            data-review-label="Missing"
            data-review-value={item.label}
            className="mt-0.5 size-4 shrink-0 accent-primary"
            {...(onChange
              ? { checked: ticked.includes(item.key), onChange: (e) => onChange(e.target.checked ? [...ticked, item.key] : ticked.filter((k) => k !== item.key)) }
              : { defaultChecked: ticked.includes(item.key) })}
          />
          {item.label}
        </label>
      ))}
    </div>
  );
}
