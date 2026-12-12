import type { UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import {
  canViewProfilePhoto,
  getProfilePhotoSrcMap,
} from "@/src/modules/hr/data/profile-photo";

type PersonRow = {
  employeeId?: string;
  photoUrl?: string | null;
};

/** Fills photoUrl for people this viewer is allowed to see. One query. */
export async function attachPersonPhotos<T extends PersonRow>(
  rows: T[],
  capabilities: UserCapabilities | null,
): Promise<T[]> {
  if (!capabilities) return rows;
  const ids = [
    ...new Set(
      rows
        .map((row) => row.employeeId)
        .filter((id): id is string => {
          if (!id) return false;
          return canViewProfilePhoto(capabilities, id);
        }),
    ),
  ];
  if (ids.length === 0) return rows;
  const photos = await getProfilePhotoSrcMap(ids);
  return rows.map((row) =>
    row.employeeId && photos.has(row.employeeId)
      ? { ...row, photoUrl: photos.get(row.employeeId) ?? null }
      : row,
  );
}
