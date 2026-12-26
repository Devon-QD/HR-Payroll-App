/**
 * Paying people after a run is posted, in three steps: Prepare, Send, Match.
 * Downloading the payment list is part of Send. The First Citizens file is
 * another way to do Send, never a step of its own.
 *
 * Client-safe: pure.
 */

const WORKSHEET_BATCH_STATUSES = new Set([
  "GENERATED",
  "EXPORTED",
  "RELEASED",
  "RECONCILED",
]);

const SENT_BATCH_STATUSES = new Set(["RELEASED", "RECONCILED"]);

/** Batch statuses that count as “worksheet ready” for close/disburse signals. */
export function batchStatusCountsAsBankWorksheet(status: string): boolean {
  return WORKSHEET_BATCH_STATUSES.has(status);
}

/** Batch statuses that count as “marked sent to bank”. */
export function batchStatusCountsAsMarkedSent(status: string): boolean {
  return SENT_BATCH_STATUSES.has(status);
}

export type PayRunBankStepId = "prepare" | "send" | "match";
export type PayRunBankStep = { id: PayRunBankStepId; state: "done" | "current" | "todo" };

export function payRunBankSteps(input: {
  status: string;
  prepared: boolean;
  /** A payment batch was marked sent to the bank. */
  markedSent: boolean;
  /** A payment batch was matched to the bank statement. */
  matched: boolean;
}): PayRunBankStep[] {
  const reconciled = input.status === "RECONCILED";
  const sent = input.markedSent || reconciled;
  const done: [PayRunBankStepId, boolean][] = [
    ["prepare", input.prepared || sent],
    ["send", sent],
    ["match", sent && (input.matched || reconciled)],
  ];
  // Nothing waits on a closed run, even one closed with a step left out.
  const current = input.status === "CLOSED" ? undefined : done.find(([, isDone]) => !isDone)?.[0];
  return done.map(([id, isDone]) => ({ id, state: isDone ? "done" : id === current ? "current" : "todo" }));
}

/** Entered on the bank's website by hand, so no second approval is needed. */
export function isPaidByHand(adapterKind: string): boolean {
  return adapterKind === "MANUAL_REGISTER" || adapterKind === "FIRST_CITIZENS_MANUAL_WORKSHEET";
}

const FINISHED_OR_GONE = new Set(["RELEASED", "RECONCILED", "CANCELLED", "INVALIDATED"]);

/** A bank upload file made for this run that has not been sent yet: finish or cancel it first. */
export function unsentBankFile<T extends { status: string; adapterKind: string }>(batches: readonly T[]): T | null {
  return batches.find((batch) => !isPaidByHand(batch.adapterKind) && !FINISHED_OR_GONE.has(batch.status)) ?? null;
}
