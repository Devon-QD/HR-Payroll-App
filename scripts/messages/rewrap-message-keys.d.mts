export function deriveMasterKey(material: string): { id: string; kek: Buffer };
export function unwrap(wrappedKey: string, kek: Buffer, conversationId: string, keyVersion: number): Buffer;
export function wrap(dataKey: Buffer, kek: Buffer, conversationId: string, keyVersion: number): string;
