import { EdgeConnectLockup } from "@/src/components/brand/edgeconnect-lockup";
import { Skeleton } from "@/components/ui/skeleton";
import { productBrand } from "@/src/config/brand";

/**
 * Sign-in routes suspend on branding. This is that wait: a card, not the
 * home-page metric skeleton the root loading file uses for the rest of the app.
 */
export function SignInLoading() {
  return (
    <div
      className="flex min-h-svh w-full items-center justify-center px-4 py-10"
      role="status"
      aria-label={`Loading ${productBrand.name}`}
      data-testid="sign-in-loading"
    >
      <div className="w-full max-w-[420px] rounded-2xl border border-border/80 bg-card px-6 py-7 shadow-[0_24px_64px_-16px_rgba(11,18,32,0.45)] sm:px-8 sm:py-8">
        <div className="mb-7 flex justify-center">
          <EdgeConnectLockup size="lg" />
        </div>
        <div className="space-y-4">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      </div>
    </div>
  );
}
