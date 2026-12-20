"use client";

import { useId, useMemo, useState } from "react";

import { Input } from "@/components/ui/input";
import { matchName, type KnownName, type NameMatch } from "@/src/modules/assets/lib/model-names";
import { normalizeModel } from "@/src/modules/inventory/lib/fits";
import type { ModelNameOptions } from "@/src/modules/assets/data/get-model-names";

const onRegister = (count: number) => `${count} on the register`;

/**
 * Make and model, suggested from the names already on the register, so a
 * second printer of a model joins the first instead of starting a new
 * spelling. Leaving a box: the same name (case, spaces, dashes ignored)
 * becomes the register's spelling; a near miss asks "Did you mean …?"; a
 * new name says so. Both are plain inputs, so drafts and prefills fill them.
 */
export function ModelNameFields({
  options,
  makeName = "manufacturer",
  modelName = "modelName",
  makeLabel = "Manufacturer / brand",
  modelLabel = "Model",
  defaultMake = "",
  defaultModel = "",
  makePlaceholder = "e.g. Dell",
  modelPlaceholder = "e.g. Latitude 5540",
  testIdPrefix = "model-names",
}: {
  options: ModelNameOptions;
  makeName?: string;
  modelName?: string;
  makeLabel?: string;
  modelLabel?: string;
  defaultMake?: string;
  defaultModel?: string;
  makePlaceholder?: string;
  modelPlaceholder?: string;
  testIdPrefix?: string;
}) {
  const id = useId();
  const [make, setMake] = useState(defaultMake);
  const [model, setModel] = useState(defaultModel);
  // Hints show once a box has been left, not on every key press.
  const [makeLeft, setMakeLeft] = useState(false);
  const [modelLeft, setModelLeft] = useState(false);

  const makeMatch = useMemo(() => matchName(make, options.makes), [make, options.makes]);
  const modelMatch = useMemo(() => matchName(model, options.models, make), [model, options.models, make]);
  const modelChoices = useMemo(() => {
    const maker = normalizeModel(make);
    return options.models.filter((m) => !maker || !m.manufacturer || normalizeModel(m.manufacturer) === maker);
  }, [make, options.models]);

  const settle = (match: NameMatch, set: (value: string) => void) => {
    if (match.kind === "same" && !match.exact) set(match.name);
  };

  return (
    <>
      <label className="grid gap-1.5 text-sm">
        <span className="font-medium">{makeLabel}</span>
        <Input
          name={makeName}
          value={make}
          list={`${id}-makes`}
          autoComplete="off"
          placeholder={makePlaceholder}
          onChange={(event) => setMake(event.target.value)}
          onBlur={() => {
            setMakeLeft(true);
            settle(makeMatch, setMake);
          }}
          data-testid={`${testIdPrefix}-make`}
        />
        <datalist id={`${id}-makes`}>
          {options.makes.map((m) => (
            <option key={m.name} value={m.name}>
              {onRegister(m.count)}
            </option>
          ))}
        </datalist>
        {makeLeft ? <NameHint match={makeMatch} what="make" onUse={(name) => setMake(name)} testId={`${testIdPrefix}-make-hint`} /> : null}
      </label>

      <label className="grid gap-1.5 text-sm">
        <span className="font-medium">{modelLabel}</span>
        <Input
          name={modelName}
          value={model}
          list={`${id}-models`}
          autoComplete="off"
          placeholder={modelPlaceholder}
          onChange={(event) => setModel(event.target.value)}
          onBlur={() => {
            setModelLeft(true);
            settle(modelMatch, setModel);
          }}
          data-testid={`${testIdPrefix}-model`}
        />
        <datalist id={`${id}-models`}>
          {modelChoices.map((m) => (
            <option key={`${m.manufacturer ?? ""}|${m.name}`} value={m.name}>
              {[m.manufacturer, onRegister(m.count)].filter(Boolean).join(" · ")}
            </option>
          ))}
        </datalist>
        {modelLeft ? <NameHint match={modelMatch} what="model" onUse={(name) => setModel(name)} testId={`${testIdPrefix}-model-hint`} /> : null}
      </label>
    </>
  );
}

function NameHint({ match, what, onUse, testId }: { match: NameMatch; what: "make" | "model"; onUse: (name: string) => void; testId: string }) {
  if (match.kind === "empty") return null;
  if (match.kind === "same") {
    return (
      <span className="text-xs text-muted-foreground" data-testid={testId} data-kind="same">
        Matches the {what} already in use · {onRegister(match.count)}
      </span>
    );
  }
  if (match.kind === "close") {
    return (
      <span role="status" className="text-xs text-warning-ink" data-testid={testId} data-kind="close">
        Did you mean{" "}
        {match.candidates.map((c: KnownName, index) => (
          <span key={c.name}>
            {index > 0 ? " or " : null}
            <button type="button" className="font-medium underline" onClick={() => onUse(c.name)}>
              {c.name}
            </button>{" "}
            ({onRegister(c.count)})
          </span>
        ))}
        ? Keep yours only if it really is a different {what}.
      </span>
    );
  }
  return (
    <span className="text-xs text-muted-foreground" data-testid={testId} data-kind="new">
      New {what}: nothing like it on the register yet.
    </span>
  );
}
