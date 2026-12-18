/** Supply order rules (client-safe). */

export const ORDER_STATUSES = ["DRAFT", "SUBMITTED", "APPROVED", "REJECTED", "ORDERED", "RECEIVED", "CANCELLED"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  DRAFT: "Draft",
  SUBMITTED: "Waiting for approval",
  APPROVED: "Approved, not sent",
  REJECTED: "Not approved",
  ORDERED: "Ordered",
  RECEIVED: "Received",
  CANCELLED: "Cancelled",
};

export const ORDER_STATUS_TONE: Record<OrderStatus, "default" | "secondary" | "success" | "warning" | "destructive" | "info" | "outline"> = {
  DRAFT: "secondary",
  SUBMITTED: "warning",
  APPROVED: "info",
  REJECTED: "destructive",
  ORDERED: "info",
  RECEIVED: "success",
  CANCELLED: "secondary",
};

export const OPEN_ORDER_STATUSES: readonly OrderStatus[] = ["SUBMITTED", "APPROVED", "ORDERED"];

export function isOrderStatus(value: string): value is OrderStatus {
  return (ORDER_STATUSES as readonly string[]).includes(value);
}

/** Sum of quantity × price; lines without a price count as nothing. Rounded to the cent. */
export function orderTotal(lines: readonly { quantity: number; unitPrice: number | null }[]): number {
  const cents = lines.reduce((sum, l) => sum + (l.unitPrice === null ? 0 : Math.round(l.unitPrice * 100) * l.quantity), 0);
  return cents / 100;
}

/** An order is late when it was placed, has a date, and the date has passed (Trinidad day, YYYY-MM-DD). */
export function isOrderLate(status: string, expectedOn: string | null, today: string): boolean {
  return status === "ORDERED" && expectedOn !== null && expectedOn < today;
}
