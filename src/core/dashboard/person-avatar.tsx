import { PhotoOrInitials } from "@/src/components/app/photo-or-initials";
import { profilePhotoSizedSrc } from "@/src/modules/hr/lib/profile-photo-shared";

/** A small portrait, or initials when the person has no photo. */
export function PersonAvatar({
  name,
  photoUrl,
  size,
}: {
  name: string;
  photoUrl?: string | null;
  size?: "small" | "large";
}) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <span className="nx-person-avatar" data-size={size} aria-hidden>
      {photoUrl ? (
        // The photo route checks who may see it. Size 64 is the avatar variant, 256 the large one.
        <PhotoOrInitials
          key={photoUrl}
          src={profilePhotoSizedSrc(photoUrl, size === "large" ? 256 : 64)}
          initials={initials}
          size={size === "large" ? 88 : 36}
        />
      ) : (
        <span>{initials}</span>
      )}
    </span>
  );
}
