/** What every Inventory form action returns (shared with client forms; keep it free of server code). */
export type InventoryFormState = {
  status: "idle" | "error" | "success";
  message: string;
  fieldErrors?: Record<string, string>;
  /** Where to go next (the client navigates), e.g. a new item's page. */
  redirectTo?: string;
};

export const IDLE: InventoryFormState = { status: "idle", message: "" };
