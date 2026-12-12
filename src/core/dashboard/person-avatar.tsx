import { profilePhotoSizedSrc } from "@/src/modules/hr/lib/profile-photo-shared";

/** A small portrait, or initials when the person has no photo. */
export function PersonAvatar({
  name,
  photoUrl,
}: {
  name: string;
  photoUrl?: string | null;
}) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <span className="nx-person-avatar" aria-hidden>
      {photoUrl ? (
        // The photo route checks who may see it. Size 64 is the avatar variant.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={profilePhotoSizedSrc(photoUrl, 64)} alt="" />
      ) : (
        <span>{initials}</span>
      )}
    </span>
  );
}
