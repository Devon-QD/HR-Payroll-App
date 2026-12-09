"use client";

import { useRef, useState } from "react";
import { ArrowUp, Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  emergencyFieldKey,
  MAX_EMERGENCY_CONTACTS,
  type EmergencyContact,
} from "@/src/modules/hr/lib/emergency-contacts";

type Row = { key: number; name: string; relationship: string; phone: string };

function toRows(contacts: ReadonlyArray<EmergencyContact>): Row[] {
  const rows = contacts.map((contact, index) => ({
    key: index,
    name: contact.name ?? "",
    relationship: contact.relationship ?? "",
    phone: contact.phone ?? "",
  }));
  return rows.length > 0 ? rows : [{ key: 0, name: "", relationship: "", phone: "" }];
}

/**
 * Emergency contacts as a short list, primary first. Each row repeats the
 * `emergencyContactName` / `emergencyContactRelationship` /
 * `emergencyContactPhone` inputs; the server reads them with `getAll`.
 * Blank rows are ignored on save.
 */
export function EmergencyContactsFieldset({
  contacts,
  fieldErrors,
  className,
}: {
  contacts: ReadonlyArray<EmergencyContact>;
  fieldErrors?: Record<string, string | undefined>;
  className?: string;
}) {
  const [rows, setRows] = useState<Row[]>(() => toRows(contacts));
  const nextKey = useRef(Math.max(contacts.length, 1));
  const blankRow = (): Row => ({ key: nextKey.current++, name: "", relationship: "", phone: "" });

  const update = (key: number, field: keyof Omit<Row, "key">, value: string) =>
    setRows((current) => current.map((row) => (row.key === key ? { ...row, [field]: value } : row)));

  const add = () => {
    const row = blankRow();
    setRows((current) => [...current, row]);
  };

  const remove = (key: number) => {
    const replacement = blankRow();
    setRows((current) => {
      const left = current.filter((row) => row.key !== key);
      return left.length > 0 ? left : [replacement];
    });
  };

  const moveUp = (index: number) =>
    setRows((current) => {
      if (index <= 0) return current;
      const copy = [...current];
      [copy[index - 1], copy[index]] = [copy[index], copy[index - 1]];
      return copy;
    });

  const listError = fieldErrors?.emergencyContacts;

  return (
    <fieldset className={className} data-testid="emergency-contacts-fieldset">
      <legend className="text-sm font-medium">Emergency contacts</legend>
      <p className="mt-1 text-xs text-muted-foreground">
        In the order to call them. The first is the primary contact. Up to {MAX_EMERGENCY_CONTACTS}.
      </p>

      <ol className="mt-3 space-y-3">
        {rows.map((row, index) => {
          const nameId = index === 0 ? "emergencyContactName" : `emergencyContactName-${row.key}`;
          const relationshipId = index === 0 ? "emergencyContactRelationship" : `emergencyContactRelationship-${row.key}`;
          const phoneId = index === 0 ? "emergencyContactPhone" : `emergencyContactPhone-${row.key}`;
          const nameError = fieldErrors?.[emergencyFieldKey("name", index)];
          const relationshipError = fieldErrors?.[emergencyFieldKey("relationship", index)];
          const phoneError = fieldErrors?.[emergencyFieldKey("phone", index)];
          const empty = !row.name && !row.relationship && !row.phone;
          return (
            <li
              key={row.key}
              className="rounded-lg border border-border p-3"
              data-testid="emergency-contact-row"
            >
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">
                  {index === 0 ? "Primary contact" : `Contact ${index + 1}`}
                </span>
                <div className="flex items-center gap-1">
                  {index > 0 ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => moveUp(index)}
                      aria-label={`Move contact ${index + 1} up`}
                    >
                      <ArrowUp className="size-4" aria-hidden />
                      {index === 1 ? "Make primary" : "Move up"}
                    </Button>
                  ) : null}
                  {rows.length > 1 || !empty ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => remove(row.key)}
                      aria-label={index === 0 ? "Remove primary contact" : `Remove contact ${index + 1}`}
                    >
                      <Trash2 className="size-4" aria-hidden />
                      Remove
                    </Button>
                  ) : null}
                </div>
              </div>
              <div className="grid gap-3 md:grid-cols-3">
                <div>
                  <label htmlFor={nameId} className="text-sm font-medium">
                    Name
                  </label>
                  <Input
                    id={nameId}
                    name="emergencyContactName"
                    value={row.name}
                    onChange={(event) => update(row.key, "name", event.target.value)}
                    className="mt-2"
                    autoComplete="off"
                    aria-invalid={nameError ? true : undefined}
                  />
                  {nameError ? <p className="mt-1 text-xs text-destructive">{nameError}</p> : null}
                </div>
                <div>
                  <label htmlFor={relationshipId} className="text-sm font-medium">
                    Relationship
                  </label>
                  <Input
                    id={relationshipId}
                    name="emergencyContactRelationship"
                    value={row.relationship}
                    onChange={(event) => update(row.key, "relationship", event.target.value)}
                    placeholder="e.g. Spouse, Parent"
                    className="mt-2"
                    aria-invalid={relationshipError ? true : undefined}
                  />
                  {relationshipError ? (
                    <p className="mt-1 text-xs text-destructive">{relationshipError}</p>
                  ) : null}
                </div>
                <div>
                  <label htmlFor={phoneId} className="text-sm font-medium">
                    Phone
                  </label>
                  <Input
                    id={phoneId}
                    name="emergencyContactPhone"
                    type="tel"
                    value={row.phone}
                    onChange={(event) => update(row.key, "phone", event.target.value)}
                    className="mt-2"
                    autoComplete="off"
                    aria-invalid={phoneError ? true : undefined}
                  />
                  {phoneError ? <p className="mt-1 text-xs text-destructive">{phoneError}</p> : null}
                </div>
              </div>
            </li>
          );
        })}
      </ol>

      {listError ? <p className="mt-2 text-sm text-destructive">{listError}</p> : null}

      {rows.length < MAX_EMERGENCY_CONTACTS ? (
        <Button type="button" size="sm" variant="outline" className="mt-3" onClick={add}>
          <Plus className="size-4" aria-hidden />
          Add another contact
        </Button>
      ) : null}
    </fieldset>
  );
}
