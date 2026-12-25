// The portrait's own look, so it is right on every page that shows one.
import "./dashboard-spotlight.css";

import { PhotoOrInitials } from "@/src/components/app/photo-or-initials";
import { profilePhotoSizedSrc } from "@/src/modules/hr/lib/profile-photo-shared";
import { PersonPreview } from "@/src/core/dashboard/person-preview";

/**
 * A small portrait, or initials when the person has no photo. With an
 * employee id, resting on it shows who they are (PersonPreview).
 */
export function PersonAvatar({
  name,
  photoUrl,
  size,
  employeeId,
}: {
  name: string;
  photoUrl?: string | null;
  size?: "small" | "medium" | "large";
  employeeId?: string;
}) {
  const avatar = <Avatar name={name} photoUrl={photoUrl} size={size} />;
  // The wrapper never shrinks: squeezed beside a long name, the photo would spill
  // past it and the gap to the words would close.
  return employeeId ? (
    <PersonPreview employeeId={employeeId} className="shrink-0">
      {avatar}
    </PersonPreview>
  ) : (
    avatar
  );
}

function Avatar({
  name,
  photoUrl,
  size,
}: {
  name: string;
  photoUrl?: string | null;
  size?: "small" | "medium" | "large";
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
          src={profilePhotoSizedSrc(photoUrl, size === "large" || size === "medium" ? 256 : 64)}
          initials={initials}
          size={size === "large" ? 88 : size === "medium" ? 56 : 36}
        />
      ) : (
        <span>{initials}</span>
      )}
    </span>
  );
}
