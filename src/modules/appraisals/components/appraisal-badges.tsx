import { Badge } from "@/components/ui/badge";
import { STAGE_LABEL, STAGE_TONE, type AppraisalStageValue } from "@/src/modules/appraisals/lib/appraisal-flow";
import { BAND_LABEL, BAND_TONE, formatScore, type Band } from "@/src/modules/appraisals/lib/appraisal-scoring";

export function AppraisalStageBadge({ stage }: { stage: AppraisalStageValue }) {
  return (
    <Badge variant={STAGE_TONE[stage]} data-testid="appraisal-stage">
      {STAGE_LABEL[stage]}
    </Badge>
  );
}

export function AppraisalBandBadge({ overall }: { overall: { score: number; band: Band } | null }) {
  if (!overall) return <span className="text-sm text-muted-foreground">—</span>;
  return (
    <span className="inline-flex items-center gap-2" data-testid="appraisal-overall">
      <span className="font-semibold tabular-nums">{formatScore(overall.score)}</span>
      <Badge variant={BAND_TONE[overall.band]}>{BAND_LABEL[overall.band]}</Badge>
    </span>
  );
}
