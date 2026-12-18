/** Key for one item in one store (client-safe). */
export const stockKey = (itemId: string, locationId: string) => `${itemId}:${locationId}`;
