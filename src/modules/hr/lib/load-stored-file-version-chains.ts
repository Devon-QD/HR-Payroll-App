import {
  getStoredFileVersionChain,
  type StoredFileVersionEntry,
} from "@/src/modules/hr/lib/stored-file-version-chain";

/**
 * Load version chains for a set of current StoredFile pointers in parallel.
 * Missing / null ids map to empty arrays.
 */
export async function loadStoredFileVersionChains(
  storedFileIds: Array<string | null | undefined>,
): Promise<Map<string, StoredFileVersionEntry[]>> {
  const unique = [
    ...new Set(
      storedFileIds.filter((id): id is string => typeof id === "string" && id.length > 0),
    ),
  ];

  const entries = await Promise.all(
    unique.map(async (id) => {
      const chain = await getStoredFileVersionChain(id);
      return [id, chain] as const;
    }),
  );

  return new Map(entries);
}
