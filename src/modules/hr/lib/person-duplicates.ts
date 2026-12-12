/**
 * Is this new person the same as someone already entered or on file?
 * Stops one person going through "New people to review" twice.
 *
 * Client-safe and pure. A Board payee may also be on staff, so Board and
 * non-Board entries are never duplicates of each other.
 */

export type PersonIdentity = {
  firstName?: string | null;
  middleName?: string | null;
  lastName?: string | null;
  personalEmail?: string | null;
  nisNumber?: string | null;
  birNumber?: string | null;
  idType?: string | null;
  idNumber?: string | null;
  /** YYYY-MM-DD */
  dateOfBirth?: string | null;
  /** YYYY-MM-DD */
  hireDate?: string | null;
  workforceCategory?: string | null;
};

const text = (value: string | null | undefined) => (value ?? "").trim().replace(/\s+/g, " ").toLowerCase();

/** Letters and digits only; null for blanks and placeholders ("N/A", "00000"). */
function numberKey(value: string | null | undefined): string | null {
  const key = (value ?? "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  return key.length >= 4 && /\d/.test(key) && !/^(.)\1*$/.test(key) ? key : null;
}

const sameNumber = (a: string | null | undefined, b: string | null | undefined) => {
  const key = numberKey(a);
  return key !== null && key === numberKey(b);
};

export function isSamePerson(a: PersonIdentity, b: PersonIdentity): boolean {
  if ((a.workforceCategory === "BOARD") !== (b.workforceCategory === "BOARD")) return false;

  const email = text(a.personalEmail);
  if (email && email === text(b.personalEmail)) return true;
  if (sameNumber(a.nisNumber, b.nisNumber) || sameNumber(a.birNumber, b.birNumber)) return true;
  if (text(a.idType) === text(b.idType) && sameNumber(a.idNumber, b.idNumber)) return true;

  const sameName =
    text(a.firstName) !== "" && text(a.firstName) === text(b.firstName) && text(a.lastName) === text(b.lastName);
  if (!sameName) return false;
  const born = text(a.dateOfBirth);
  if (born && born === text(b.dateOfBirth)) return true;
  // Nothing on either entry tells them apart. Adding a date of birth, a
  // personal email or a middle name does, for two people who share a name.
  return (
    !born &&
    !text(b.dateOfBirth) &&
    !email &&
    !text(b.personalEmail) &&
    text(a.middleName) === text(b.middleName) &&
    text(a.hireDate) !== "" &&
    text(a.hireDate) === text(b.hireDate)
  );
}
