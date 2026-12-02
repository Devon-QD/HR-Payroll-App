import { Badge } from "@/components/ui/badge";
import { isBoardHolder } from "@/src/modules/assets/lib/asset-holder";

/** "Board" chip beside an asset holder's name (Board members hold assets too). */
export function BoardHolderChip({
  holder,
  className,
}: {
  holder: { workforceCategory?: string | null } | null | undefined;
  className?: string;
}) {
  if (!isBoardHolder(holder)) {
    return null;
  }
  return (
    <Badge variant="outline" className={className} data-testid="board-holder-chip">
      Board
    </Badge>
  );
}
